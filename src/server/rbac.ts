import type { NextFunction, Response } from 'express';
import { db, logAudit } from './db.ts';
import { appendTamperEvidentAudit } from './safetySecurity.ts';
import type { AuthedRequest } from './auth.ts';
import type { PermissionKey, UserRole } from '../shared/types.ts';

export interface TenantContext {
  schoolId: string;
  orgId: string;
  role: UserRole;
  userId: string;
  permissions: PermissionKey[];
  isolationMode: 'strict' | 'federated';
  viaApiKey?: boolean;
}

export const ROLE_PERMISSION_DEFAULTS: Record<UserRole, PermissionKey[]> = {
  student: [
    'student:dashboard',
    'student:attendance',
    'student:goals',
    'student:mira',
    'student:worlds',
    'student:privacy',
    'student:location_report',
  ],
  guest: [
    'student:dashboard',
    'student:goals',
    'student:mira',
    'student:worlds',
  ],
  parent: [
    'parent:linked_students',
    'parent:gps_visibility',
    'parent:consent_manage',
  ],
  teacher: [
    'teacher:classrooms',
    'teacher:assignments',
    'teacher:grading',
    'teacher:proximity_attendance',
    'teacher:devices',
    'emergency:activate',
    'emergency:manage_incidents',
    'tenant:api_read',
  ],
  school: [
    'school:manage',
    'teacher:classrooms',
    'teacher:assignments',
    'teacher:grading',
    'teacher:proximity_attendance',
    'teacher:devices',
    'emergency:activate',
    'emergency:manage_incidents',
    'tenant:api_read',
    'admin:audit_read',
  ],
  admin: [
    'app_admin:edit',
    'school:manage',
    'admin:control_center',
    'admin:audit_read',
    'admin:tests_run',
    'rbac:manage',
    'tenant:manage',
    'api_keys:manage',
    'tenant:api_read',
    'teacher:classrooms',
    'teacher:proximity_attendance',
    'emergency:manage_incidents',
  ],
};

/**
 * Loads effective RBAC permissions from SQLite (`user_role_assignments` -> `rbac_role_permissions`).
 * Falls back strictly to the user's verified database `role` in `rbac_role_permissions` if no explicit
 * assignment row exists yet, ensuring least privilege and strict tenant binding (`school_id`).
 */
export function getUserEffectivePermissions(
  userId: string,
  schoolId: string,
  fallbackRole?: UserRole
): PermissionKey[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT rp.permission_key
       FROM user_role_assignments ura
       JOIN rbac_role_permissions rp ON rp.role_key = ura.role_key
       WHERE ura.user_id = ? AND ura.school_id = ? AND ura.is_active = 1 AND ura.revoked_at IS NULL`
    )
    .all(userId, schoolId) as Array<{ permission_key: PermissionKey }>;

  if (rows.length > 0) {
    return rows.map((r) => r.permission_key);
  }

  if (fallbackRole) {
    const roleRows = db
      .prepare('SELECT permission_key FROM rbac_role_permissions WHERE role_key = ?')
      .all(fallbackRole) as Array<{ permission_key: PermissionKey }>;
    if (roleRows.length > 0) {
      return roleRows.map((r) => r.permission_key);
    }
    return [...(ROLE_PERMISSION_DEFAULTS[fallbackRole] || [])];
  }

  return [];
}

export function getSchoolIsolationMode(schoolId: string): 'strict' | 'federated' {
  const row = db
    .prepare('SELECT isolation_mode FROM school_tenant_policies WHERE school_id = ?')
    .get(schoolId) as { isolation_mode?: string } | undefined;
  return row?.isolation_mode === 'federated' ? 'federated' : 'strict';
}

export function hasPermission(
  permissions: readonly string[] | undefined,
  required: PermissionKey
): boolean {
  return Boolean(permissions && permissions.includes(required));
}

/**
 * Express middleware requiring ALL specified RBAC permissions (derived server-side from DB).
 */
export function requirePermission(...required: PermissionKey[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !req.tenant) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const missing = required.filter((perm) => !hasPermission(req.tenant?.permissions, perm));
    if (missing.length > 0) {
      logAudit({
        actorId: req.user.sub,
        actorRole: req.user.role,
        schoolId: req.user.schoolId,
        action: 'RBAC_PERMISSION_DENIED',
        resourceType: 'rbac',
        resourceId: req.path,
        details: { missing, method: req.method },
      });
      res.status(403).json({
        error: `Access denied. Missing required permission: ${missing.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

/**
 * Express middleware requiring AT LEAST ONE of the specified RBAC permissions.
 */
export function requireAnyPermission(...accepted: PermissionKey[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !req.tenant) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const ok = accepted.some((perm) => hasPermission(req.tenant?.permissions, perm));
    if (!ok) {
      logAudit({
        actorId: req.user.sub,
        actorRole: req.user.role,
        schoolId: req.user.schoolId,
        action: 'RBAC_PERMISSION_DENIED',
        resourceType: 'rbac',
        resourceId: req.path,
        details: { accepted, method: req.method },
      });
      res.status(403).json({
        error: `Access denied. Requires one of: ${accepted.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

/**
 * Enforces that a verified tenant context exists and rejects any spoofed tenant headers
 * (`X-School-Id` / `X-Tenant-Id`).
 */
export function requireTenantContext() {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.tenant || !req.tenant.schoolId || !req.tenant.orgId) {
      res.status(401).json({ error: 'Verified school tenant context is required.' });
      return;
    }

    const headerSchool = String(req.headers['x-school-id'] || req.headers['x-tenant-id'] || '').trim();
    if (headerSchool && headerSchool !== req.tenant.schoolId) {
      appendTamperEvidentAudit({
        actorId: req.user?.sub ?? null,
        actorRole: req.user?.role ?? 'api_key',
        schoolId: req.tenant.schoolId,
        action: 'TENANT_SPOOF_BLOCKED',
        resourceType: 'tenant_isolation',
        resourceId: headerSchool,
        reason: `Blocked cross-tenant header override attempt on ${req.method} ${req.path}`,
        resultSummary: `Authenticated tenant=${req.tenant.schoolId}, spoofed=${headerSchool}`,
      });
      res.status(403).json({
        error: 'Multi-tenant isolation violation: requested school context does not match your authenticated school.',
      });
      return;
    }

    next();
  };
}

/**
 * Verifies a target resource's school_id strictly matches the authenticated caller's school_id.
 */
export function assertSameSchool(
  req: AuthedRequest,
  targetSchoolId: string | null | undefined,
  resourceLabel = 'resource'
): { ok: true } | { ok: false; status: 403; error: string } {
  const actorSchool = req.tenant?.schoolId || req.user?.schoolId;
  if (!actorSchool || !targetSchoolId || actorSchool !== targetSchoolId) {
    appendTamperEvidentAudit({
      actorId: req.user?.sub ?? null,
      actorRole: req.user?.role ?? null,
      schoolId: actorSchool ?? null,
      action: 'CROSS_TENANT_ACCESS_DENIED',
      resourceType: resourceLabel,
      resourceId: targetSchoolId ?? 'unknown',
      reason: `Blocked cross-school access attempt on ${req.method} ${req.path}`,
      resultSummary: `Actor school=${actorSchool ?? 'none'}, target school=${targetSchoolId ?? 'none'}`,
    });
    return {
      ok: false,
      status: 403,
      error: `School tenant isolation violation: you cannot access ${resourceLabel} belonging to another school.`,
    };
  }
  return { ok: true };
}

/**
 * STRICT PRIVACY BOUNDARY MIDDLEWARE:
 * Protects private student journals, reflections, and Mira Reflecta conversations.
 * Explicitly blocks teachers, parents, administrators, and other students from accessing
 * another student's private reflection/journal/Mira records, even within the same school.
 */
export function requirePrivateStudentDataAccess(
  studentIdResolver?: (req: AuthedRequest) => string | undefined | null
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !req.tenant) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (req.user.role !== 'student' && req.user.role !== 'guest') {
      appendTamperEvidentAudit({
        actorId: req.user.sub,
        actorRole: req.user.role,
        schoolId: req.user.schoolId,
        action: 'PRIVATE_STUDENT_DATA_DENIED',
        resourceType: 'student_private_journal',
        resourceId: studentIdResolver?.(req) || req.path,
        reason: `Blocked non-student role (${req.user.role}) from accessing private student journal/Mira data`,
        resultSummary: `Endpoint=${req.method} ${req.path}`,
      });
      res.status(403).json({
        error:
          'Student privacy boundary enforced: teachers, parents, and administrators cannot access private student journals, reflections, or Mira Reflecta conversations.',
      });
      return;
    }

    const requestedStudentId =
      studentIdResolver?.(req) ||
      (typeof req.params?.studentId === 'string' ? req.params.studentId : undefined) ||
      (typeof req.query?.studentId === 'string' ? req.query.studentId : undefined);

    if (requestedStudentId && requestedStudentId !== req.user.sub) {
      appendTamperEvidentAudit({
        actorId: req.user.sub,
        actorRole: req.user.role,
        schoolId: req.user.schoolId,
        action: 'PRIVATE_STUDENT_DATA_DENIED',
        resourceType: 'student_private_journal',
        resourceId: requestedStudentId,
        reason: 'Blocked student attempt to access another student’s private journal/Mira data',
        resultSummary: `Requester=${req.user.sub}, target=${requestedStudentId}`,
      });
      res.status(403).json({
        error: 'Student privacy boundary enforced: you may only access your own private journal and reflections.',
      });
      return;
    }

    next();
  };
}

/**
 * STRICT GUARDIAN-STUDENT RELATIONSHIP BOUNDARY:
 * Verifies that an authenticated parent/guardian has an active, verified guardian_relationships link
 * to the target student AND that both belong to the exact same school tenant.
 * Prevents parents from viewing or modifying unrelated student accounts.
 */
export function verifyVerifiedGuardianLink(
  guardianId: string,
  guardianSchoolId: string,
  studentId: string
):
  | {
      ok: true;
      relationshipId: string;
      studentSchoolId: string;
    }
  | {
      ok: false;
      error: string;
    } {
  const row = db
    .prepare(
      `SELECT gr.id as relationship_id, u.school_id as student_school_id, u.is_active as student_active
       FROM guardian_relationships gr
       JOIN users u ON u.id = gr.student_id
       WHERE gr.guardian_id = ?
         AND gr.student_id = ?
         AND gr.consent_verified = 1
         AND u.role = 'student'
         AND u.is_active = 1`
    )
    .get(guardianId, studentId) as
    | { relationship_id: string; student_school_id: string; student_active: number }
    | undefined;

  if (!row) {
    return {
      ok: false,
      error: 'Guardian access denied: you are not a verified linked parent or guardian for this student account.',
    };
  }

  if (row.student_school_id !== guardianSchoolId) {
    return {
      ok: false,
      error: 'Multi-tenant isolation violation: linked student belongs to a different school organization.',
    };
  }

  return {
    ok: true,
    relationshipId: row.relationship_id,
    studentSchoolId: row.student_school_id,
  };
}

export function requireLinkedStudentAccess(
  studentIdResolver: (req: AuthedRequest) => string | undefined | null
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !req.tenant) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role !== 'parent') {
      res.status(403).json({ error: 'Parent or guardian role is required for this endpoint.' });
      return;
    }
    const targetStudentId = String(studentIdResolver(req) || '').trim();
    if (!targetStudentId) {
      res.status(400).json({ error: 'Target student ID is required.' });
      return;
    }
    const check = verifyVerifiedGuardianLink(req.user.sub, req.tenant.schoolId, targetStudentId);
    if (!check.ok) {
      appendTamperEvidentAudit({
        actorId: req.user.sub,
        actorRole: req.user.role,
        schoolId: req.tenant.schoolId,
        action: 'UNRELATED_STUDENT_ACCESS_DENIED',
        resourceType: 'guardian_access',
        resourceId: targetStudentId,
        reason: check.error,
        resultSummary: `Blocked guardian ${req.user.sub} on ${req.method} ${req.path}`,
      });
      res.status(403).json({ error: check.error });
      return;
    }
    next();
  };
}

/**
 * Tenant-scoped database query helper guaranteeing every school query binds `school_id`
 * strictly from the authenticated tenant context (never caller-supplied input).
 */
export function createTenantScopedDb(schoolId: string, orgId: string) {
  return {
    schoolId,
    orgId,
    listUsers() {
      return db
        .prepare(
          `SELECT id, email, display_name, role, school_id, org_id, is_active, created_at
           FROM users
           WHERE school_id = ? AND org_id = ?
           ORDER BY role ASC, display_name ASC`
        )
        .all(schoolId, orgId) as Array<{
        id: string;
        email: string;
        display_name: string;
        role: UserRole;
        school_id: string;
        org_id: string;
        is_active: number;
        created_at: string;
      }>;
    },
    getUserById(userId: string) {
      return db
        .prepare(
          `SELECT id, email, display_name, role, school_id, org_id, is_active, created_at
           FROM users
           WHERE id = ? AND school_id = ? AND org_id = ?`
        )
        .get(userId, schoolId, orgId) as
        | {
            id: string;
            email: string;
            display_name: string;
            role: UserRole;
            school_id: string;
            org_id: string;
            is_active: number;
            created_at: string;
          }
        | undefined;
    },
    listClassrooms() {
      return db
        .prepare(
          `SELECT c.id, c.school_id, c.teacher_id, u.display_name as teacher_name,
                  c.name, c.subject, c.room_code, c.academy_zone, c.description, c.created_at,
                  (SELECT COUNT(*) FROM enrollments e WHERE e.classroom_id = c.id) as student_count
           FROM classrooms c
           JOIN users u ON u.id = c.teacher_id
           WHERE c.school_id = ?
           ORDER BY c.name ASC`
        )
        .all(schoolId) as Array<Record<string, unknown>>;
    },
    getClassroomById(classroomId: string) {
      return db
        .prepare('SELECT * FROM classrooms WHERE id = ? AND school_id = ?')
        .get(classroomId, schoolId) as Record<string, unknown> | undefined;
    },
    getTenantSummaryCounts() {
      const usersRow = db
        .prepare('SELECT COUNT(*) as c FROM users WHERE school_id = ? AND is_active = 1')
        .get(schoolId) as { c: number };
      const classroomsRow = db
        .prepare('SELECT COUNT(*) as c FROM classrooms WHERE school_id = ?')
        .get(schoolId) as { c: number };
      const keysRow = db
        .prepare('SELECT COUNT(*) as c FROM school_api_keys WHERE school_id = ? AND revoked_at IS NULL')
        .get(schoolId) as { c: number };
      return {
        activeUsers: usersRow.c,
        activeClassrooms: classroomsRow.c,
        activeApiKeys: keysRow.c,
      };
    },
  };
}
