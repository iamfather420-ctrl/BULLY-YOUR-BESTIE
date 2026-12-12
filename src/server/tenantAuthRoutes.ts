import crypto from 'node:crypto';
import express from 'express';
import { db, logAudit, logDevActivity } from './db.ts';
import {
  clearSessionCookie,
  hashPassword,
  hashToken,
  issueSessionForUser,
  requireApiKeyOrPermission,
  requireAuth,
  revokeAllUserSessions,
  revokeSessionByJti,
  setSessionCookie,
  verifyPassword,
  type AuthedRequest,
} from './auth.ts';
import {
  assertSameSchool,
  createTenantScopedDb,
  requireLinkedStudentAccess,
  requirePermission,
  requireTenantContext,
} from './rbac.ts';
import { appendTamperEvidentAudit } from './safetySecurity.ts';
import type {
  AuthSessionRecord,
  PermissionKey,
  RbacRoleInfo,
  SchoolApiKeyRecord,
  TenantPolicySummary,
  TenantUserSummary,
  UserRole,
} from '../shared/types.ts';

const ALLOWED_API_KEY_SCOPES: PermissionKey[] = [
  'tenant:api_read',
  'teacher:classrooms',
  'teacher:proximity_attendance',
  'admin:audit_read',
];

function verifyStepUpPassword(userId: string, password: unknown): boolean {
  if (typeof password !== 'string' || password.length < 4) return false;
  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ? AND is_active = 1')
    .get(userId) as { password_hash: string } | undefined;
  if (!row) return false;
  return verifyPassword(password, row.password_hash);
}

function buildTenantPolicySummary(schoolId: string): TenantPolicySummary | null {
  const row = db
    .prepare(
      `SELECT s.id as school_id, s.org_id, s.name as school_name, o.name as org_name,
              p.tenant_slug, p.join_code, p.allowed_email_domains_json, p.isolation_mode,
              p.api_access_enabled, p.session_ttl_hours, p.updated_at
       FROM schools s
       JOIN organizations o ON o.id = s.org_id
       LEFT JOIN school_tenant_policies p ON p.school_id = s.id
       WHERE s.id = ?`
    )
    .get(schoolId) as
    | {
        school_id: string;
        org_id: string;
        school_name: string;
        org_name: string;
        tenant_slug: string | null;
        join_code: string | null;
        allowed_email_domains_json: string | null;
        isolation_mode: 'strict' | 'federated' | null;
        api_access_enabled: number | null;
        session_ttl_hours: number | null;
        updated_at: string | null;
      }
    | undefined;

  if (!row) return null;
  const scopedDb = createTenantScopedDb(row.school_id, row.org_id);
  const counts = scopedDb.getTenantSummaryCounts();
  let domains: string[] = [];
  try {
    const parsed = JSON.parse(row.allowed_email_domains_json || '[]');
    if (Array.isArray(parsed)) domains = parsed.map(String);
  } catch {
    domains = [];
  }

  return {
    schoolId: row.school_id,
    orgId: row.org_id,
    schoolName: row.school_name,
    orgName: row.org_name,
    tenantSlug: row.tenant_slug || row.school_id,
    joinCode: row.join_code || 'UNCONFIGURED',
    isolationMode: row.isolation_mode === 'federated' ? 'federated' : 'strict',
    apiAccessEnabled: row.api_access_enabled !== 0,
    sessionTtlHours: row.session_ttl_hours || 12,
    allowedEmailDomains: domains,
    activeUsers: counts.activeUsers,
    activeClassrooms: counts.activeClassrooms,
    activeApiKeys: counts.activeApiKeys,
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

export function createTenantAuthRouter(): express.Router {
  const router = express.Router();

  // ============================================================================
  // 1. PERSISTENT SESSION LIFECYCLE (LOGOUT, LOGOUT-ALL, REFRESH ROTATION, LIST)
  // ============================================================================

  router.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    let revoked = false;
    if (user.jti) {
      revoked = revokeSessionByJti(user.jti, 'user_logout');
    }
    logAudit({
      actorId: user.sub,
      actorRole: user.role,
      schoolId: user.schoolId,
      action: 'LOGOUT',
      resourceType: 'session',
      resourceId: user.jti ?? user.sub,
      details: { revoked },
    });
    clearSessionCookie(res, req);
    res.json({ ok: true, revoked });
  });

  router.post('/api/auth/logout-all', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const revokedCount = revokeAllUserSessions(user.sub, 'user_logout_all');
    logAudit({
      actorId: user.sub,
      actorRole: user.role,
      schoolId: user.schoolId,
      action: 'LOGOUT_ALL_SESSIONS',
      resourceType: 'session',
      resourceId: user.sub,
      details: { revokedCount },
    });
    clearSessionCookie(res, req);
    res.json({ ok: true, revokedCount });
  });

  router.post('/api/auth/refresh', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.jti) {
      revokeSessionByJti(user.jti, 'session_rotated');
    }
    const issued = issueSessionForUser(
      {
        id: user.sub,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
        orgId: user.orgId,
      },
      {
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
      }
    );
    logAudit({
      actorId: user.sub,
      actorRole: user.role,
      schoolId: user.schoolId,
      action: 'SESSION_REFRESHED',
      resourceType: 'session',
      resourceId: issued.jti,
      details: { previousJti: user.jti ?? null },
    });
    setSessionCookie(res, issued.token, issued.expiresAt, req);
    res.json({
      token: issued.token,
      jti: issued.jti,
      expiresAt: issued.expiresAt,
    });
  });

  router.get('/api/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const rows = db
      .prepare(
        `SELECT jti, user_id, school_id, role_at_issue, user_agent, ip_address,
                issued_at, expires_at, last_seen_at, revoked_at, revoked_reason
         FROM auth_sessions
         WHERE user_id = ?
         ORDER BY issued_at DESC
         LIMIT 25`
      )
      .all(user.sub) as Array<any>;

    const sessions: AuthSessionRecord[] = rows.map((r) => ({
      jti: r.jti,
      userId: r.user_id,
      schoolId: r.school_id,
      roleAtIssue: r.role_at_issue,
      userAgent: r.user_agent,
      ipAddress: r.ip_address,
      issuedAt: r.issued_at,
      expiresAt: r.expires_at,
      lastSeenAt: r.last_seen_at,
      revokedAt: r.revoked_at,
      revokedReason: r.revoked_reason,
      isCurrent: Boolean(user.jti && r.jti === user.jti),
    }));

    res.json({ sessions });
  });

  router.get('/api/auth/permissions', requireAuth, requireTenantContext(), (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    res.json({
      userId: tenant.userId,
      role: tenant.role,
      schoolId: tenant.schoolId,
      orgId: tenant.orgId,
      isolationMode: tenant.isolationMode,
      permissions: tenant.permissions,
    });
  });

  // ============================================================================
  // 2. MULTI-TENANT SCHOOL POLICY & ISOLATED TENANT PROVISIONING
  // ============================================================================

  router.get('/api/tenants/current', requireAuth, requireTenantContext(), (req: AuthedRequest, res) => {
    const summary = buildTenantPolicySummary(req.tenant!.schoolId);
    if (!summary) {
      res.status(404).json({ error: 'Current school tenant record not found.' });
      return;
    }
    res.json({ tenant: summary });
  });

  router.get(
    '/api/tenants/schools',
    requireAuth,
    requireTenantContext(),
    requirePermission('tenant:manage'),
    (_req: AuthedRequest, res) => {
      const schoolIds = db
        .prepare('SELECT id FROM schools ORDER BY created_at ASC')
        .all() as Array<{ id: string }>;
      const tenants = schoolIds
        .map((s) => buildTenantPolicySummary(s.id))
        .filter((t): t is TenantPolicySummary => Boolean(t));
      res.json({ tenants });
    }
  );

  router.post(
    '/api/tenants/schools',
    requireAuth,
    requireTenantContext(),
    requirePermission('tenant:manage'),
    (req: AuthedRequest, res) => {
      const { schoolName, orgName, tenantSlug, joinCode, sessionTtlHours, password } = req.body ?? {};
      if (!verifyStepUpPassword(req.user!.sub, password)) {
        res.status(403).json({ error: 'Administrator password verification is required to provision a new school tenant.' });
        return;
      }

      const cleanSchool = typeof schoolName === 'string' ? schoolName.trim().slice(0, 100) : '';
      const cleanOrg = typeof orgName === 'string' && orgName.trim() ? orgName.trim().slice(0, 100) : cleanSchool;
      const cleanSlug =
        typeof tenantSlug === 'string'
          ? tenantSlug
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 40)
          : '';
      const cleanJoinCode =
        typeof joinCode === 'string'
          ? joinCode
              .trim()
              .toUpperCase()
              .replace(/[^A-Z0-9-]+/g, '')
              .slice(0, 24)
          : '';

      if (cleanSchool.length < 3 || cleanSlug.length < 3 || cleanJoinCode.length < 4) {
        res.status(400).json({
          error: 'Valid schoolName (3+ chars), tenantSlug (3+ chars), and joinCode (4+ chars) are required.',
        });
        return;
      }

      const existingPolicy = db
        .prepare('SELECT school_id FROM school_tenant_policies WHERE tenant_slug = ? OR join_code = ?')
        .get(cleanSlug, cleanJoinCode);
      if (existingPolicy) {
        res.status(409).json({ error: 'A school tenant with that slug or join code already exists.' });
        return;
      }

      const ttl = Math.max(1, Math.min(168, Number(sessionTtlHours || 12)));
      const now = new Date().toISOString();
      const suffix = crypto.randomUUID().slice(0, 8);
      const orgId = `org-${cleanSlug.slice(0, 14)}-${suffix}`;
      const schoolId = `school-${cleanSlug.slice(0, 14)}-${suffix}`;

      try {
        const tx = db.transaction(() => {
          db.prepare(
            `INSERT INTO organizations (id, name, retention_days, school_integration_enabled, external_data_sharing_enabled, guardian_dm_enabled, mira_memory_policy, created_at)
             VALUES (?, ?, 365, 0, 0, 1, 'consent_required', ?)`
          ).run(orgId, cleanOrg, now);

          db.prepare(
            `INSERT INTO schools (id, org_id, name, is_fictional, calendar_name, policy_summary, created_at)
             VALUES (?, ?, ?, 1, '2026-2027 School Calendar', 'Multi-tenant isolated school organization.', ?)`
          ).run(schoolId, orgId, cleanSchool, now);

          db.prepare(
            `INSERT INTO school_tenant_policies
             (school_id, org_id, tenant_slug, join_code, allowed_email_domains_json, isolation_mode, api_access_enabled, session_ttl_hours, updated_at)
             VALUES (?, ?, ?, ?, '[]', 'strict', 1, ?, ?)`
          ).run(schoolId, orgId, cleanSlug, cleanJoinCode, ttl, now);

          db.prepare(
            `INSERT OR IGNORE INTO school_proximity_config
             (school_id, default_rssi_threshold, default_window_mins, require_teacher_confirmation_for_weak_ble, location_retention_hours, emergency_access_expiry_mins, updated_by, updated_at)
             VALUES (?, -72, 15, 1, 24, 60, ?, ?)`
          ).run(schoolId, req.user!.sub, now);
        });
        tx();

        appendTamperEvidentAudit({
          actorId: req.user!.sub,
          actorRole: req.user!.role,
          schoolId: req.tenant!.schoolId,
          action: 'SCHOOL_TENANT_PROVISIONED',
          resourceType: 'school_tenant',
          resourceId: schoolId,
          reason: `Provisioned isolated tenant ${cleanSchool} (${cleanSlug})`,
          resultSummary: `joinCode=${cleanJoinCode}, isolationMode=strict`,
        });
        logDevActivity('TENANT_PROVISIONED', `Provisioned isolated school tenant ${cleanSchool} (${schoolId}).`, req.user!.email, schoolId);

        res.status(201).json({ tenant: buildTenantPolicySummary(schoolId) });
      } catch {
        res.status(500).json({ error: 'Unable to provision school tenant right now. Please try again.' });
      }
    }
  );

  // ============================================================================
  // 3. RBAC MATRIX & SAME-SCHOOL USER ROLE / STATUS GOVERNANCE
  // ============================================================================

  router.get(
    '/api/rbac/matrix',
    requireAuth,
    requireTenantContext(),
    requirePermission('rbac:manage'),
    (_req: AuthedRequest, res) => {
      const roles = db
        .prepare('SELECT role_key, display_name, description, hierarchy_level FROM rbac_roles ORDER BY hierarchy_level ASC')
        .all() as Array<{ role_key: UserRole; display_name: string; description: string; hierarchy_level: number }>;

      const permStmt = db.prepare(
        `SELECT p.permission_key, p.resource, p.action, p.description
         FROM rbac_role_permissions rp
         JOIN rbac_permissions p ON p.permission_key = rp.permission_key
         WHERE rp.role_key = ?
         ORDER BY p.permission_key ASC`
      );

      const matrix: RbacRoleInfo[] = roles.map((r) => ({
        roleKey: r.role_key,
        displayName: r.display_name,
        description: r.description,
        hierarchyLevel: r.hierarchy_level,
        permissions: (permStmt.all(r.role_key) as Array<any>).map((p) => ({
          permissionKey: p.permission_key as PermissionKey,
          resource: p.resource,
          action: p.action,
          description: p.description,
        })),
      }));

      res.json({ roles: matrix });
    }
  );

  router.get(
    '/api/rbac/users',
    requireAuth,
    requireTenantContext(),
    requirePermission('rbac:manage'),
    (req: AuthedRequest, res) => {
      const scopedDb = createTenantScopedDb(req.tenant!.schoolId, req.tenant!.orgId);
      const users = scopedDb.listUsers();

      const sessCountStmt = db.prepare(
        `SELECT COUNT(*) as c FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?`
      );
      const roleAssignStmt = db.prepare(
        `SELECT role_key FROM user_role_assignments WHERE user_id = ? AND school_id = ? AND is_active = 1 AND revoked_at IS NULL`
      );
      const nowIso = new Date().toISOString();

      const items: TenantUserSummary[] = users.map((u) => {
        const sessCount = (sessCountStmt.get(u.id, nowIso) as { c: number }).c;
        const assigned = (roleAssignStmt.all(u.id, u.school_id) as Array<{ role_key: UserRole }>).map((r) => r.role_key);
        return {
          id: u.id,
          email: u.email,
          displayName: u.display_name,
          role: u.role,
          schoolId: u.school_id,
          orgId: u.org_id,
          isActive: Boolean(u.is_active),
          createdAt: u.created_at,
          activeSessions: sessCount,
          assignedRoles: assigned.length > 0 ? assigned : [u.role],
        };
      });

      res.json({ schoolId: req.tenant!.schoolId, users: items });
    }
  );

  router.patch(
    '/api/rbac/users/:id/role',
    requireAuth,
    requireTenantContext(),
    requirePermission('rbac:manage'),
    (req: AuthedRequest, res) => {
      const targetUserId = String(req.params.id || '').trim();
      const { role, reason, password } = req.body ?? {};
      const validRoles: UserRole[] = ['student', 'teacher', 'parent', 'school', 'admin'];

      if (!validRoles.includes(role)) {
        res.status(400).json({ error: 'Valid target role (student, teacher, parent, school, admin) is required.' });
        return;
      }
      if (!verifyStepUpPassword(req.user!.sub, password)) {
        res.status(403).json({ error: 'Administrator password verification is required to change user roles.' });
        return;
      }

      const target = db
        .prepare('SELECT id, email, role, school_id, org_id, is_active FROM users WHERE id = ?')
        .get(targetUserId) as
        | { id: string; email: string; role: UserRole; school_id: string; org_id: string; is_active: number }
        | undefined;

      if (!target) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }

      const sameSchool = assertSameSchool(req, target.school_id, 'user account');
      if (!sameSchool.ok) {
        res.status(sameSchool.status).json({ error: sameSchool.error });
        return;
      }

      if (target.id === req.user!.sub && role !== 'admin') {
        res.status(400).json({ error: 'Administrators cannot demote their own active account.' });
        return;
      }

      const now = new Date().toISOString();
      const tx = db.transaction(() => {
        db.prepare('UPDATE users SET role = ? WHERE id = ? AND school_id = ?').run(role, target.id, target.school_id);
        db.prepare(
          `UPDATE user_role_assignments
           SET is_active = 0, revoked_at = ?
           WHERE user_id = ? AND school_id = ? AND is_active = 1`
        ).run(now, target.id, target.school_id);
        db.prepare(
          `INSERT INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL)
           ON CONFLICT(user_id, school_id, role_key)
           DO UPDATE SET is_active = 1, revoked_at = NULL, granted_by = excluded.granted_by`
        ).run(`ura-${target.id}-${role}`, target.id, target.school_id, target.org_id, role, req.user!.sub, now);
      });
      tx();

      const revokedSessions = revokeAllUserSessions(target.id, 'role_changed_by_admin');
      appendTamperEvidentAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.tenant!.schoolId,
        action: 'RBAC_ROLE_UPDATED',
        resourceType: 'user',
        resourceId: target.id,
        reason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 200) : 'Admin role governance update',
        resultSummary: `${target.role} -> ${role}; revokedSessions=${revokedSessions}`,
      });

      res.json({ ok: true, userId: target.id, previousRole: target.role, newRole: role, revokedSessions });
    }
  );

  router.patch(
    '/api/rbac/users/:id/status',
    requireAuth,
    requireTenantContext(),
    requirePermission('rbac:manage'),
    (req: AuthedRequest, res) => {
      const targetUserId = String(req.params.id || '').trim();
      const { isActive, reason, password } = req.body ?? {};
      if (typeof isActive !== 'boolean') {
        res.status(400).json({ error: 'Boolean isActive field is required.' });
        return;
      }
      if (!verifyStepUpPassword(req.user!.sub, password)) {
        res.status(403).json({ error: 'Administrator password verification is required to change user activation status.' });
        return;
      }

      const target = db
        .prepare('SELECT id, email, role, school_id, org_id, is_active FROM users WHERE id = ?')
        .get(targetUserId) as
        | { id: string; email: string; role: UserRole; school_id: string; org_id: string; is_active: number }
        | undefined;

      if (!target) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }

      const sameSchool = assertSameSchool(req, target.school_id, 'user account');
      if (!sameSchool.ok) {
        res.status(sameSchool.status).json({ error: sameSchool.error });
        return;
      }

      if (target.id === req.user!.sub && !isActive) {
        res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
        return;
      }

      const activeInt = isActive ? 1 : 0;
      db.prepare('UPDATE users SET is_active = ? WHERE id = ? AND school_id = ?').run(
        activeInt,
        target.id,
        target.school_id
      );
      db.prepare('UPDATE user_role_assignments SET is_active = ? WHERE user_id = ? AND school_id = ? AND role_key = ?').run(
        activeInt,
        target.id,
        target.school_id,
        target.role
      );

      let revokedSessions = 0;
      if (!isActive) {
        revokedSessions = revokeAllUserSessions(target.id, 'account_deactivated_by_admin');
      }

      appendTamperEvidentAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.tenant!.schoolId,
        action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        resourceType: 'user',
        resourceId: target.id,
        reason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 200) : 'Admin account status change',
        resultSummary: `isActive=${isActive}; revokedSessions=${revokedSessions}`,
      });

      res.json({ ok: true, userId: target.id, isActive, revokedSessions });
    }
  );

  // ============================================================================
  // 4. SCOPED, HASHED, REVOCABLE SCHOOL API KEYS & SECURE INTEGRATION API
  // ============================================================================

  router.get(
    '/api/rbac/api-keys',
    requireAuth,
    requireTenantContext(),
    requirePermission('api_keys:manage'),
    (req: AuthedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT id, school_id, name, key_prefix, scopes_json, created_by, created_at, last_used_at, expires_at, revoked_at
           FROM school_api_keys
           WHERE school_id = ?
           ORDER BY created_at DESC`
        )
        .all(req.tenant!.schoolId) as Array<any>;

      const keys: SchoolApiKeyRecord[] = rows.map((r) => {
        let scopes: string[] = [];
        try {
          scopes = JSON.parse(r.scopes_json || '[]');
        } catch {
          scopes = [];
        }
        const expired = Boolean(r.expires_at && Date.parse(r.expires_at) <= Date.now());
        return {
          id: r.id,
          schoolId: r.school_id,
          name: r.name,
          keyPrefix: r.key_prefix,
          scopes,
          createdBy: r.created_by,
          createdAt: r.created_at,
          lastUsedAt: r.last_used_at,
          expiresAt: r.expires_at,
          revokedAt: r.revoked_at,
          isActive: r.revoked_at === null && !expired,
        };
      });

      res.json({ apiKeys: keys, allowedScopes: ALLOWED_API_KEY_SCOPES });
    }
  );

  router.post(
    '/api/rbac/api-keys',
    requireAuth,
    requireTenantContext(),
    requirePermission('api_keys:manage'),
    (req: AuthedRequest, res) => {
      const { name, scopes, expiresInDays, password } = req.body ?? {};
      if (!verifyStepUpPassword(req.user!.sub, password)) {
        res.status(403).json({ error: 'Administrator password verification is required to issue a school API key.' });
        return;
      }

      const cleanName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
      if (cleanName.length < 3) {
        res.status(400).json({ error: 'API key name (3+ characters) is required.' });
        return;
      }

      const requestedScopes: string[] = Array.isArray(scopes) && scopes.length > 0 ? scopes.map(String) : ['tenant:api_read'];
      const invalidScopes = requestedScopes.filter((s) => !ALLOWED_API_KEY_SCOPES.includes(s as PermissionKey));
      if (invalidScopes.length > 0) {
        res.status(400).json({
          error: `Unsupported API key scope(s): ${invalidScopes.join(', ')}. Allowed scopes: ${ALLOWED_API_KEY_SCOPES.join(', ')}.`,
        });
        return;
      }

      const prefix = crypto.randomBytes(4).toString('hex');
      const secretPart = crypto.randomBytes(24).toString('hex');
      const plaintextKey = `byb_sk_${prefix}_${secretPart}`;
      const keyHash = hashToken(plaintextKey);
      const id = `apikey-${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      const days = Math.max(1, Math.min(365, Number(expiresInDays || 90)));
      const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

      db.prepare(
        `INSERT INTO school_api_keys
         (id, school_id, org_id, name, key_prefix, key_hash, scopes_json, created_by, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        req.tenant!.schoolId,
        req.tenant!.orgId,
        cleanName,
        `byb_sk_${prefix}`,
        keyHash,
        JSON.stringify(requestedScopes),
        req.user!.sub,
        now,
        expiresAt
      );

      appendTamperEvidentAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.tenant!.schoolId,
        action: 'SCHOOL_API_KEY_CREATED',
        resourceType: 'school_api_key',
        resourceId: id,
        reason: `Issued scoped API key "${cleanName}"`,
        resultSummary: `prefix=byb_sk_${prefix}; scopes=${requestedScopes.join(',')}`,
      });

      res.status(201).json({
        id,
        name: cleanName,
        keyPrefix: `byb_sk_${prefix}`,
        apiKey: plaintextKey, // Returned ONCE; only SHA-256 hash is stored in SQLite
        scopes: requestedScopes,
        schoolId: req.tenant!.schoolId,
        expiresAt,
        warning: 'Store this API key securely now. For security, it will never be shown again.',
      });
    }
  );

  router.post(
    '/api/rbac/api-keys/:id/revoke',
    requireAuth,
    requireTenantContext(),
    requirePermission('api_keys:manage'),
    (req: AuthedRequest, res) => {
      const keyId = String(req.params.id || '').trim();
      const row = db
        .prepare('SELECT id, school_id, name, key_prefix, revoked_at FROM school_api_keys WHERE id = ?')
        .get(keyId) as
        | { id: string; school_id: string; name: string; key_prefix: string; revoked_at: string | null }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'API key not found.' });
        return;
      }

      const sameSchool = assertSameSchool(req, row.school_id, 'school API key');
      if (!sameSchool.ok) {
        res.status(sameSchool.status).json({ error: sameSchool.error });
        return;
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE school_api_keys SET revoked_at = ? WHERE id = ? AND school_id = ?').run(
        now,
        row.id,
        row.school_id
      );

      appendTamperEvidentAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.tenant!.schoolId,
        action: 'SCHOOL_API_KEY_REVOKED',
        resourceType: 'school_api_key',
        resourceId: row.id,
        reason: `Revoked school API key "${row.name}" (${row.key_prefix})`,
        resultSummary: 'revoked_at set immediately',
      });

      res.json({ ok: true, id: row.id, revokedAt: now });
    }
  );

  // Scoped, Tenant-Partitioned External Integration Endpoint
  router.get(
    '/api/v1/tenant/directory',
    requireApiKeyOrPermission('tenant:api_read'),
    requireTenantContext(),
    (req: AuthedRequest, res) => {
      const tenant = req.tenant!;
      const scopedDb = createTenantScopedDb(tenant.schoolId, tenant.orgId);
      const policy = buildTenantPolicySummary(tenant.schoolId);
      const classrooms = scopedDb.listClassrooms();
      const users = scopedDb.listUsers();

      const roleCounts = users.reduce(
        (acc, u) => {
          if (u.is_active) acc[u.role] = (acc[u.role] || 0) + 1;
          return acc;
        },
        { student: 0, teacher: 0, parent: 0, admin: 0 } as Record<UserRole, number>
      );

      res.json({
        tenant: {
          schoolId: tenant.schoolId,
          orgId: tenant.orgId,
          schoolName: policy?.schoolName || tenant.schoolId,
          tenantSlug: policy?.tenantSlug || tenant.schoolId,
          isolationMode: tenant.isolationMode,
          authenticatedVia: tenant.viaApiKey ? `api_key:${req.apiKey?.keyPrefix}` : `session:${tenant.role}`,
        },
        roleCounts,
        classrooms,
        privacyGuarantee:
          'Strictly partitioned to the authenticated school tenant. Private student journals, Mira Reflecta chats, and GPS records are never exposed on directory endpoints.',
      });
    }
  );

  // ============================================================================
  // 5. DIRECT PARENT-TO-LINKED-STUDENT OVERVIEW (STRICT UNRELATED-STUDENT GUARD)
  // ============================================================================

  router.get(
    '/api/parent/students/:studentId/overview',
    requireAuth,
    requireTenantContext(),
    requirePermission('parent:linked_students'),
    requireLinkedStudentAccess((req) => req.params.studentId),
    (req: AuthedRequest, res) => {
      const studentId = String(req.params.studentId || '').trim();
      const student = db
        .prepare(
          `SELECT u.id, u.display_name, u.school_id, sp.grade
           FROM users u
           LEFT JOIN student_profiles sp ON sp.student_id = u.id
           WHERE u.id = ? AND u.school_id = ? AND u.role = 'student' AND u.is_active = 1`
        )
        .get(studentId, req.tenant!.schoolId) as
        | { id: string; display_name: string; school_id: string; grade: string | null }
        | undefined;

      if (!student) {
        res.status(404).json({ error: 'Student account not found in your school.' });
        return;
      }

      const growthCount = (
        db.prepare('SELECT COUNT(*) as c FROM growth_records WHERE student_id = ?').get(studentId) as { c: number }
      ).c;
      const streak = db
        .prepare(
          'SELECT current_streak, longest_streak, total_checkins, level, streak_badge FROM attendance_streaks WHERE student_id = ?'
        )
        .get(studentId) as Record<string, unknown> | undefined;

      res.json({
        student: {
          id: student.id,
          displayName: student.display_name,
          schoolId: student.school_id,
          grade: student.grade || 'Student',
        },
        documentedGrowthCount: growthCount,
        attendanceSummary: streak || null,
        privacyBoundaryNotice:
          'Verified guardian view only. Private student journals, reflections, and Mira Reflecta conversations remain strictly protected.',
      });
    }
  );

  return router;
}
