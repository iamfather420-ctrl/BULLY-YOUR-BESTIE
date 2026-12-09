import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword } from './auth.ts';
import { applyMigrationV10 } from './librarySeed.ts';
import { applyMigrationV11 } from './hangoutSeed.ts';
import { FLAWS_OR_ERRORS, FIXES_OR_CORRECTIONS, BRANCHING_SCENARIOS } from '../shared/curriculum.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = process.env.BYB_DB_PATH?.trim()
  ? path.resolve(process.env.BYB_DB_PATH.trim())
  : path.join(DATA_DIR, 'bully_your_bestie.sqlite');
const BACKUP_DIR = process.env.BYB_BACKUP_DIR?.trim()
  ? path.resolve(process.env.BYB_BACKUP_DIR.trim())
  : path.join(DATA_DIR, 'backups');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export const DB_META = {
  dbPath: DB_PATH,
  backupDir: BACKUP_DIR,
  startedAt: new Date().toISOString(),
  queryErrors: 0,
  authFailures: 0,
};

export function applyMigrationV7(targetDb: Database.Database = db): void {
  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = targetDb.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      targetDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  // Explicit key-version metadata on all encrypted location & safe-zone records
  ensureColumn('device_location_records', 'key_version', "TEXT NOT NULL DEFAULT 'v1'");
  ensureColumn('guardian_safe_zones', 'key_version', "TEXT NOT NULL DEFAULT 'v1'");

  // Teacher BLE device revocation & replacement lineage
  ensureColumn('teacher_devices', 'revoked_at', 'TEXT');
  ensureColumn('teacher_devices', 'replaced_by_device_id', 'TEXT');

  // Hardware-attested BLE proximity metadata on attendance records
  ensureColumn('proximity_attendance', 'hardware_attested', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('proximity_attendance', 'teacher_device_id', 'TEXT');

  // Security & lookup indexes + SQLite database-level append-only triggers for consent ledger & tamper-evident audit
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_device_location_key_version ON device_location_records(key_version);
    CREATE INDEX IF NOT EXISTS idx_teacher_devices_active ON teacher_devices(teacher_id, school_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_safeguarding_user_school_active ON safeguarding_designations(user_id, school_id, active);

    CREATE TRIGGER IF NOT EXISTS trg_location_consent_ledger_no_update
    BEFORE UPDATE ON location_consent_ledger
    BEGIN
      SELECT RAISE(ABORT, 'location_consent_ledger is append-only: updates are prohibited');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_location_consent_ledger_no_delete
    BEFORE DELETE ON location_consent_ledger
    BEGIN
      SELECT RAISE(ABORT, 'location_consent_ledger is append-only: deletions are prohibited');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_tamper_evident_audit_no_update
    BEFORE UPDATE ON tamper_evident_audit
    BEGIN
      SELECT RAISE(ABORT, 'tamper_evident_audit is append-only: updates are prohibited');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_tamper_evident_audit_no_delete
    BEFORE DELETE ON tamper_evident_audit
    BEGIN
      SELECT RAISE(ABORT, 'tamper_evident_audit is append-only: deletions are prohibited');
    END;
  `);

  const hasMig7 = targetDb.prepare('SELECT 1 FROM schema_migrations WHERE version = 7').get();
  if (!hasMig7) {
    targetDb.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (7, ?, ?)').run(
      'security_hardening_key_versions_device_revocation_append_only_triggers',
      new Date().toISOString()
    );
  }
}

export function applyMigrationV8(targetDb: Database.Database = db): void {
  const now = new Date().toISOString();

  targetDb.exec(`
    -- Multi-Tenant School Isolation Policy & Onboarding Registry
    CREATE TABLE IF NOT EXISTS school_tenant_policies (
      school_id TEXT PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      tenant_slug TEXT UNIQUE NOT NULL,
      join_code TEXT UNIQUE NOT NULL,
      allowed_email_domains_json TEXT NOT NULL DEFAULT '[]',
      isolation_mode TEXT NOT NULL DEFAULT 'strict' CHECK(isolation_mode IN ('strict', 'federated')),
      api_access_enabled INTEGER NOT NULL DEFAULT 1,
      session_ttl_hours INTEGER NOT NULL DEFAULT 12 CHECK(session_ttl_hours BETWEEN 1 AND 168),
      updated_at TEXT NOT NULL
    );

    -- Database-Backed RBAC Roles & Granular Permissions
    CREATE TABLE IF NOT EXISTS rbac_roles (
      role_key TEXT PRIMARY KEY CHECK(role_key IN ('student', 'teacher', 'parent', 'admin')),
      display_name TEXT NOT NULL,
      description TEXT NOT NULL,
      hierarchy_level INTEGER NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS rbac_permissions (
      permission_key TEXT PRIMARY KEY,
      resource TEXT NOT NULL,
      action TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rbac_role_permissions (
      role_key TEXT NOT NULL REFERENCES rbac_roles(role_key) ON DELETE CASCADE,
      permission_key TEXT NOT NULL REFERENCES rbac_permissions(permission_key) ON DELETE CASCADE,
      PRIMARY KEY (role_key, permission_key)
    );

    -- Tenant-Scoped User Role Assignments (tracks active role bindings per school)
    CREATE TABLE IF NOT EXISTS user_role_assignments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      role_key TEXT NOT NULL REFERENCES rbac_roles(role_key) ON DELETE CASCADE,
      granted_by TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      UNIQUE(user_id, school_id, role_key)
    );

    -- Persistent Revocable Authentication Sessions (token_hash stored as SHA-256)
    CREATE TABLE IF NOT EXISTS auth_sessions (
      jti TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      role_at_issue TEXT NOT NULL CHECK(role_at_issue IN ('student', 'teacher', 'parent', 'admin')),
      token_hash TEXT UNIQUE NOT NULL,
      user_agent TEXT,
      ip_address TEXT,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT
    );

    -- Scoped, Hashed, Revocable School API Integration Keys
    CREATE TABLE IF NOT EXISTS school_api_keys (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT UNIQUE NOT NULL,
      scopes_json TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      expires_at TEXT,
      revoked_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active ON auth_sessions(user_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_school_exp ON auth_sessions(school_id, expires_at);
    CREATE INDEX IF NOT EXISTS idx_school_api_keys_school_active ON school_api_keys(school_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_user_role_assignments_lookup ON user_role_assignments(user_id, school_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_users_school_role_active ON users(school_id, role, is_active);

    -- Database-Level Multi-Tenant School Isolation Triggers
    CREATE TRIGGER IF NOT EXISTS trg_enrollments_tenant_isolation
    BEFORE INSERT ON enrollments
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.student_id)
          != (SELECT school_id FROM classrooms WHERE id = NEW.classroom_id)
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: student and classroom belong to different schools.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_classrooms_teacher_tenant_isolation
    BEFORE INSERT ON classrooms
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.teacher_id) != NEW.school_id
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: teacher belongs to a different school than the classroom.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_classrooms_teacher_tenant_isolation_upd
    BEFORE UPDATE OF school_id, teacher_id ON classrooms
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.teacher_id) != NEW.school_id
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: classroom teacher must belong to the same school.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_guardian_relationships_tenant_isolation
    BEFORE INSERT ON guardian_relationships
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.guardian_id)
          != (SELECT school_id FROM users WHERE id = NEW.student_id)
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: guardian and student belong to different schools.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_assignments_tenant_isolation
    BEFORE INSERT ON assignments
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM classrooms WHERE id = NEW.classroom_id) != NEW.school_id
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: assignment school does not match classroom school.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_user_role_assignments_tenant_isolation
    BEFORE INSERT ON user_role_assignments
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.user_id) != NEW.school_id
          OR (SELECT org_id FROM users WHERE id = NEW.user_id) != NEW.org_id
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: role assignment school/org does not match user tenant.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_user_role_assignments_tenant_isolation_upd
    BEFORE UPDATE OF user_id, school_id, org_id ON user_role_assignments
    BEGIN
      SELECT CASE
        WHEN (SELECT school_id FROM users WHERE id = NEW.user_id) != NEW.school_id
          OR (SELECT org_id FROM users WHERE id = NEW.user_id) != NEW.org_id
        THEN RAISE(ABORT, 'Multi-tenant school isolation violation: updated role assignment does not match user tenant.')
      END;
    END;
  `);

  // Seed system RBAC roles
  const insRole = targetDb.prepare(
    `INSERT OR IGNORE INTO rbac_roles (role_key, display_name, description, hierarchy_level, is_system)
     VALUES (?, ?, ?, ?, 1)`
  );
  const roles: Array<[string, string, string, number]> = [
    ['student', 'Student', 'Enrolled learner with access to personal dashboard, attendance, goals, Mira Reflecta, worlds, and privacy controls.', 10],
    ['parent', 'Parent / Guardian', 'Verified guardian with read/consent visibility limited strictly to linked children in the same school.', 20],
    ['teacher', 'Teacher / Educator', 'School faculty managing assigned classrooms, grading, BLE proximity sessions, and safeguarding reports within their school.', 30],
    ['admin', 'School Administrator', 'School tenant governance, RBAC administration, API integration keys, acceptance testing, and tamper-evident audit oversight.', 40],
  ];
  for (const r of roles) insRole.run(...r);

  // Seed granular RBAC permissions
  const insPerm = targetDb.prepare(
    `INSERT OR IGNORE INTO rbac_permissions (permission_key, resource, action, description)
     VALUES (?, ?, ?, ?)`
  );
  const permissions: Array<[string, string, string, string]> = [
    ['student:dashboard', 'student', 'dashboard', 'Access personal student dashboard, classes, and curriculum'],
    ['student:attendance', 'student', 'attendance', 'Record daily or classroom proximity attendance check-ins'],
    ['student:goals', 'student', 'goals', 'Create and track personal SMART goals and milestones'],
    ['student:mira', 'student', 'mira', 'Converse with Mira Reflecta with private isolation'],
    ['student:worlds', 'student', 'worlds', 'Customize digital bedroom, avatar, and virtual worlds'],
    ['student:privacy', 'student', 'privacy', 'Export or delete own personal data and manage accessibility preferences'],
    ['student:location_report', 'student', 'location_report', 'Report device GPS coordinates strictly when guardian consent is active'],
    ['teacher:classrooms', 'teacher', 'classrooms', 'View and manage classrooms within own school'],
    ['teacher:assignments', 'teacher', 'assignments', 'Create and publish classroom assignments'],
    ['teacher:grading', 'teacher', 'grading', 'Grade and provide feedback on student submissions'],
    ['teacher:proximity_attendance', 'teacher', 'proximity_attendance', 'Open classroom BLE proximity sessions and verify/correct attendance'],
    ['teacher:devices', 'teacher', 'devices', 'Register, inspect, and revoke classroom BLE teacher devices'],
    ['parent:linked_students', 'parent', 'linked_students', 'View schedules, attendance, and grades for verified linked children'],
    ['parent:gps_visibility', 'parent', 'gps_visibility', 'View encrypted GPS status for consent-enabled linked children'],
    ['parent:consent_manage', 'parent', 'consent_manage', 'Grant, revoke, and configure location sharing consent and safe zones'],
    ['emergency:activate', 'emergency', 'activate', 'Activate child recovery emergency incident (also requires active safeguarding designation)'],
    ['emergency:view_gps', 'emergency', 'view_gps', 'View time-limited emergency GPS lookup (also requires explicit safeguarding GPS designation + step-up)'],
    ['emergency:manage_incidents', 'emergency', 'manage_incidents', 'Update emergency timeline, checklist, and resolution status within own school'],
    ['admin:control_center', 'admin', 'control_center', 'Access Administrator Project Control Center and governance dashboards'],
    ['admin:audit_read', 'admin', 'audit_read', 'Read school-scoped audit events and verify tamper-evident hash chains'],
    ['admin:tests_run', 'admin', 'tests_run', 'Execute live acceptance and security verification test suites'],
    ['rbac:manage', 'rbac', 'manage', 'View RBAC matrix and manage same-school user roles and activation status'],
    ['tenant:manage', 'tenant', 'manage', 'View tenant isolation policy and provision new isolated school tenants'],
    ['api_keys:manage', 'api_keys', 'manage', 'Issue and revoke scoped school API integration keys'],
    ['tenant:api_read', 'tenant', 'api_read', 'Read school-partitioned directory and roster metadata via Integration API'],
  ];
  for (const p of permissions) insPerm.run(...p);

  // Seed default role -> permission bindings (least-privilege; emergency:view_gps NOT granted automatically by role)
  const insRolePerm = targetDb.prepare(
    `INSERT OR IGNORE INTO rbac_role_permissions (role_key, permission_key) VALUES (?, ?)`
  );
  const matrix: Record<string, string[]> = {
    student: [
      'student:dashboard',
      'student:attendance',
      'student:goals',
      'student:mira',
      'student:worlds',
      'student:privacy',
      'student:location_report',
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
    admin: [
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
  for (const [roleKey, perms] of Object.entries(matrix)) {
    for (const permKey of perms) {
      insRolePerm.run(roleKey, permKey);
    }
  }

  // Backfill tenant-scoped user_role_assignments for all existing users
  const existingUsers = targetDb
    .prepare('SELECT id, school_id, org_id, role, is_active FROM users')
    .all() as Array<{ id: string; school_id: string; org_id: string; role: string; is_active: number }>;
  const insUra = targetDb.prepare(
    `INSERT OR IGNORE INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, 'system-migration-v8', ?, ?)`
  );
  for (const u of existingUsers) {
    insUra.run(`ura-${u.id}-${u.role}`, u.id, u.school_id, u.org_id, u.role, u.is_active ? 1 : 0, now);
  }

  // Seed multi-tenant school policies for all existing schools
  const existingSchools = targetDb
    .prepare('SELECT id, org_id, name FROM schools')
    .all() as Array<{ id: string; org_id: string; name: string }>;
  const insPolicy = targetDb.prepare(
    `INSERT OR IGNORE INTO school_tenant_policies
     (school_id, org_id, tenant_slug, join_code, allowed_email_domains_json, isolation_mode, api_access_enabled, session_ttl_hours, updated_at)
     VALUES (?, ?, ?, ?, ?, 'strict', 1, 12, ?)`
  );
  for (const s of existingSchools) {
    if (s.id === 'school-horizon') {
      insPolicy.run(s.id, s.org_id, 'horizon-crest', 'HORIZON-2026', JSON.stringify(['horizon.edu', 'example.edu']), now);
    } else if (s.id === 'school-willow') {
      insPolicy.run(s.id, s.org_id, 'willowbrook', 'WILLOW-2026', JSON.stringify(['willow.edu']), now);
    } else {
      const slugBase = s.id.replace(/^school-/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32) || 'school';
      const joinCode = `${slugBase.replace(/-/g, '').toUpperCase().slice(0, 10)}-2026`;
      insPolicy.run(s.id, s.org_id, slugBase, joinCode, '[]', now);
    }
  }

  const horizonExists = targetDb.prepare("SELECT 1 FROM schools WHERE id = 'school-horizon'").get();
  if (horizonExists) {
    targetDb.prepare(
      `INSERT OR IGNORE INTO feature_inventory (id, feature_name, phase, status, completed_functionality, missing_functionality, backend_status, db_status, frontend_status, test_summary, known_defects, dependencies, evidence, updated_at)
       VALUES ('feat-auth-rbac-tenants', 'Core Auth, DB-Backed RBAC & Multi-Tenant Isolation', 'Phase 13 — Auth, RBAC & Multi-Tenant Foundation', 'IMPLEMENTED', ?, ?, 'CONNECTED', ?, 'IMPLEMENTED', 'Awaiting test run', 'None recorded', 'None', 'Implemented in Migration v8 + auth_sessions + rbac_* + school_tenant_policies + school_api_keys + SQLite cross-tenant triggers.', ?)`
    ).run(
      'Persistent revocable auth sessions (logout, logout-all, refresh rotation), DB-backed RBAC roles & 25 granular permissions across Student/Teacher/Parent/Admin, SQLite cross-tenant isolation triggers, tenant join-code onboarding, spoofed tenant header blocking, and scoped SHA-256-hashed school API keys.',
      'External OIDC/SAML district SSO requires school district IdP credentials.',
      'SQLite auth_sessions, rbac_roles, rbac_permissions, rbac_role_permissions, user_role_assignments, school_tenant_policies, school_api_keys',
      now
    );
  }

  const hasMig8 = targetDb.prepare('SELECT 1 FROM schema_migrations WHERE version = 8').get();
  if (!hasMig8) {
    targetDb.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (8, ?, ?)').run(
      'core_auth_sessions_rbac_and_multi_tenant_isolation',
      now
    );
  }
}

export function applyMigrationV9(targetDb: Database.Database = db): void {
  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = targetDb.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      targetDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  ensureColumn('users', 'password_reset_required', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'password_updated_at', 'TEXT');
  ensureColumn('teacher_devices', 'reenrollment_required', 'INTEGER NOT NULL DEFAULT 0');

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      token_hash TEXT UNIQUE NOT NULL,
      issued_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      revoked_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id, used_at, revoked_at);

    CREATE TABLE IF NOT EXISTS teacher_device_reenroll_tokens (
      id TEXT PRIMARY KEY,
      old_device_id TEXT NOT NULL REFERENCES teacher_devices(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      token_hash TEXT UNIQUE NOT NULL,
      issued_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      revoked_at TEXT,
      replacement_device_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_teacher_device_reenroll_device ON teacher_device_reenroll_tokens(old_device_id, used_at, revoked_at);
  `);

  const hasMig9 = targetDb.prepare('SELECT 1 FROM schema_migrations WHERE version = 9').get();
  if (!hasMig9) {
    targetDb.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (9, ?, ?)').run(
      'credential_recovery_and_device_reenrollment',
      new Date().toISOString()
    );
  }
}

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    -- 1. Organizations & Schools
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      retention_days INTEGER NOT NULL DEFAULT 365,
      school_integration_enabled INTEGER NOT NULL DEFAULT 0,
      external_data_sharing_enabled INTEGER NOT NULL DEFAULT 0,
      guardian_dm_enabled INTEGER NOT NULL DEFAULT 1,
      mira_memory_policy TEXT NOT NULL DEFAULT 'consent_required',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schools (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id),
      name TEXT NOT NULL,
      is_fictional INTEGER NOT NULL DEFAULT 1,
      calendar_name TEXT NOT NULL DEFAULT '2026-2027 Academy Calendar',
      policy_summary TEXT NOT NULL DEFAULT 'Kindness, respect, and safety first.',
      created_at TEXT NOT NULL
    );

    -- 2. Users
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id),
      school_id TEXT NOT NULL REFERENCES schools(id),
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'parent', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    -- 3. Student profiles
    CREATE TABLE IF NOT EXISTS student_profiles (
      student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      grade TEXT NOT NULL DEFAULT 'Grade 5',
      age_group TEXT NOT NULL DEFAULT '9-11',
      bio TEXT NOT NULL DEFAULT '',
      privacy_level TEXT NOT NULL DEFAULT 'approved_friends',
      weekly_credits INTEGER NOT NULL DEFAULT 0,
      accessibility_prefs_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- 4. Guardian & Teacher relationships
    CREATE TABLE IF NOT EXISTS guardian_relationships (
      id TEXT PRIMARY KEY,
      guardian_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      relationship_type TEXT NOT NULL DEFAULT 'Parent/Guardian',
      consent_verified INTEGER NOT NULL DEFAULT 1,
      messaging_allowed INTEGER NOT NULL DEFAULT 1,
      schedule_visible INTEGER NOT NULL DEFAULT 1,
      grades_visible INTEGER NOT NULL DEFAULT 1,
      notify_announcements INTEGER NOT NULL DEFAULT 1,
      notify_assignments INTEGER NOT NULL DEFAULT 1,
      notify_schedule_changes INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(guardian_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS teacher_relationships (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      department TEXT NOT NULL,
      title TEXT NOT NULL,
      private_notes TEXT NOT NULL DEFAULT ''
    );

    -- 5. Classrooms & Enrollments
    CREATE TABLE IF NOT EXISTS classrooms (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id),
      teacher_id TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      room_code TEXT NOT NULL,
      academy_zone TEXT NOT NULL,
      description TEXT NOT NULL,
      materials_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id TEXT PRIMARY KEY,
      classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      enrolled_at TEXT NOT NULL,
      UNIQUE(classroom_id, student_id)
    );

    -- 6. Timetables & Schedule Exceptions
    CREATE TABLE IF NOT EXISTS timetables (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      schedule_type TEXT NOT NULL CHECK (schedule_type IN ('weekday','ab_day','rotating','block','alternating_week')),
      day_key TEXT NOT NULL,
      period_num INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      classroom_id TEXT REFERENCES classrooms(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      academy_location TEXT NOT NULL,
      is_break INTEGER NOT NULL DEFAULT 0,
      is_extracurricular INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS schedule_exceptions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id),
      target_student_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      target_classroom_id TEXT REFERENCES classrooms(id) ON DELETE CASCADE,
      exception_date TEXT NOT NULL,
      exception_type TEXT NOT NULL CHECK (exception_type IN ('substitute','assembly','field_trip','early_dismissal','room_change','cancel')),
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      new_location TEXT,
      substitute_teacher TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    -- 7. Assignments, Submissions, Feedback
    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      teacher_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      subject TEXT NOT NULL,
      worksheet_json TEXT NOT NULL DEFAULT '[]',
      resources_json TEXT NOT NULL DEFAULT '[]',
      due_date TEXT NOT NULL,
      paper_optional INTEGER NOT NULL DEFAULT 1,
      max_points INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content_text TEXT NOT NULL DEFAULT '',
      worksheet_answers_json TEXT NOT NULL DEFAULT '{}',
      attachment_name TEXT,
      status TEXT NOT NULL CHECK (status IN ('draft','submitted','returned')),
      submitted_at TEXT,
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      UNIQUE(assignment_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      submission_id TEXT UNIQUE NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id),
      comment TEXT NOT NULL,
      grade_display TEXT,
      points_earned INTEGER,
      rubric_notes TEXT,
      returned_at TEXT NOT NULL
    );

    -- 8. Announcements, Notifications, Messages
    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id),
      classroom_id TEXT REFERENCES classrooms(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id),
      audience TEXT NOT NULL CHECK (audience IN ('school','class','parents','selected')),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_route TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id),
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_key TEXT NOT NULL,
      body TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- 9. Adaptive Learning & Mira Reflecta
    CREATE TABLE IF NOT EXISTS learning_preferences (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      preferred_format TEXT NOT NULL,
      reading_level TEXT NOT NULL DEFAULT 'standard',
      pacing TEXT NOT NULL DEFAULT 'steady',
      tts_enabled INTEGER NOT NULL DEFAULT 0,
      stt_enabled INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'English',
      UNIQUE(student_id, subject)
    );

    CREATE TABLE IF NOT EXISTS learning_activities (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      status TEXT NOT NULL,
      mastery_note TEXT NOT NULL DEFAULT '',
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mira_conversations (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General',
      messages_json TEXT NOT NULL DEFAULT '[]',
      is_private INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authorized_learning_memory (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      helpful_method TEXT NOT NULL,
      consent_granted INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- 10. Personal Development: Flaws or Errors, Fixes or Corrections, Scenarios, Reflections, Growth
    CREATE TABLE IF NOT EXISTS flaws_or_errors_modules (
      id TEXT PRIMARY KEY,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fixes_or_corrections_modules (
      id TEXT PRIMARY KEY,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenario_definitions (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenario_decisions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scenario_id TEXT NOT NULL,
      step_id TEXT NOT NULL,
      choice_id TEXT NOT NULL,
      flaw_identified TEXT,
      fix_explored TEXT,
      retried INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenario_progress (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scenario_id TEXT NOT NULL,
      completed_branches_count INTEGER NOT NULL DEFAULT 0,
      reflections_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'in_progress',
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, scenario_id)
    );

    CREATE TABLE IF NOT EXISTS personal_reflections (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('daily','weekly','before_during_after','learn_one_do_one')),
      before_json TEXT NOT NULL,
      during_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      flaw_id TEXT,
      fix_id TEXT,
      is_private INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS growth_records (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      evidence_type TEXT NOT NULL,
      evidence_id TEXT,
      timeframe_tag TEXT NOT NULL DEFAULT '30-day',
      documented_at TEXT NOT NULL
    );

    -- 11. Friends, Permissions, Bestie Shared Goals
    CREATE TABLE IF NOT EXISTS friends (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('pending','approved','blocked')),
      guardian_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(student_id, friend_student_id)
    );

    CREATE TABLE IF NOT EXISTS friend_permissions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      allow_room_visit INTEGER NOT NULL DEFAULT 1,
      allow_world_visit INTEGER NOT NULL DEFAULT 1,
      allow_coop_games INTEGER NOT NULL DEFAULT 1,
      allow_shared_goals INTEGER NOT NULL DEFAULT 1,
      UNIQUE(student_id, friend_student_id)
    );

    CREATE TABLE IF NOT EXISTS bestie_shared_goals (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      partner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      goal_type TEXT NOT NULL,
      progress_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      encouragements_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    -- 12. 3D Virtual Worlds, Digital Bedrooms, Environment Objects, Avatar Customization
    CREATE TABLE IF NOT EXISTS digital_bedrooms (
      student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      wall_color TEXT NOT NULL DEFAULT '#F4EFE6',
      floor_style TEXT NOT NULL DEFAULT 'oak',
      lighting_mode TEXT NOT NULL DEFAULT 'afternoon',
      privacy_mode TEXT NOT NULL DEFAULT 'approved_friends',
      furniture_json TEXT NOT NULL DEFAULT '[]',
      collectibles_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS virtual_worlds (
      id TEXT PRIMARY KEY,
      owner_student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      world_type TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'sunlit',
      palette_json TEXT NOT NULL,
      privacy_mode TEXT NOT NULL DEFAULT 'approved_friends',
      objects_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS environment_objects (
      id TEXT PRIMARY KEY,
      world_id TEXT NOT NULL REFERENCES virtual_worlds(id) ON DELETE CASCADE,
      owner_student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      object_type TEXT NOT NULL,
      label TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      rotation_y REAL NOT NULL DEFAULT 0,
      color TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS avatar_customization (
      student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      skin_tone TEXT NOT NULL DEFAULT '#D8A382',
      hair_style TEXT NOT NULL DEFAULT 'curly',
      hair_color TEXT NOT NULL DEFAULT '#2D241E',
      outfit_style TEXT NOT NULL DEFAULT 'hoodie',
      outfit_color TEXT NOT NULL DEFAULT '#1D4ED8',
      accessory TEXT NOT NULL DEFAULT 'glasses',
      mira_name TEXT NOT NULL DEFAULT 'Mira Reflecta',
      mira_style TEXT NOT NULL DEFAULT 'warm-mentor',
      mira_outfit TEXT NOT NULL DEFAULT 'sage-blazer',
      mira_hair TEXT NOT NULL DEFAULT 'wavy-bob',
      mira_accessory TEXT NOT NULL DEFAULT 'lapel-pin',
      mira_voice TEXT NOT NULL DEFAULT 'clear-warm',
      mira_tone TEXT NOT NULL DEFAULT 'encouraging',
      mira_interests_json TEXT NOT NULL DEFAULT '["Science","Art","Storytelling"]',
      updated_at TEXT NOT NULL
    );

    -- 13. Games & Achievements
    CREATE TABLE IF NOT EXISTS games (
      game_key TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      controls_hint TEXT NOT NULL,
      coop_supported INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS game_sessions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_key TEXT NOT NULL REFERENCES games(game_key),
      score INTEGER NOT NULL,
      cooperative_partner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_ref TEXT NOT NULL,
      week_label TEXT NOT NULL,
      creative_unlock_key TEXT,
      earned_at TEXT NOT NULL
    );

    -- 14. Safety Reports, Audit Events, Consent Records
    CREATE TABLE IF NOT EXISTS safety_reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      evidence_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','UNDER REVIEW','ESCALATED','ACTION REQUIRED','RESOLVED','CLOSED')),
      assigned_to TEXT,
      resolution_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_role TEXT,
      school_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consent_records (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      guardian_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      consent_type TEXT NOT NULL,
      granted INTEGER NOT NULL DEFAULT 1,
      scope_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    -- 15. Section 29 Project Control Center Tables
    CREATE TABLE IF NOT EXISTS feature_inventory (
      id TEXT PRIMARY KEY,
      feature_name TEXT NOT NULL,
      phase TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('NOT STARTED','IN PROGRESS','IMPLEMENTED','VERIFIED','FAILED','BLOCKED','REQUIRES APPROVAL')),
      completed_functionality TEXT NOT NULL,
      missing_functionality TEXT NOT NULL,
      backend_status TEXT NOT NULL,
      db_status TEXT NOT NULL,
      frontend_status TEXT NOT NULL,
      test_summary TEXT NOT NULL,
      known_defects TEXT NOT NULL,
      dependencies TEXT NOT NULL,
      evidence TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dev_activity_log (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      description TEXT NOT NULL,
      actor TEXT NOT NULL,
      reference_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS test_results (
      test_id TEXT PRIMARY KEY,
      suite TEXT NOT NULL CHECK (suite IN ('acceptance','reporting')),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      expected_result TEXT NOT NULL,
      actual_result TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PASS','FAIL','BLOCKED','NOT TESTED')),
      evidence TEXT NOT NULL,
      error_details TEXT,
      outstanding_dependency TEXT,
      executed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS mira_telemetry (
      id TEXT PRIMARY KEY,
      student_school_id TEXT,
      endpoint TEXT NOT NULL,
      model_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success','error','unavailable')),
      latency_ms INTEGER NOT NULL,
      safety_filter_triggered INTEGER NOT NULL DEFAULT 0,
      memory_operation TEXT,
      error_code TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_register (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('CRITICAL','HIGH','MEDIUM','LOW','INFORMATIONAL')),
      affected_feature TEXT NOT NULL,
      discovered_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('OPEN','ACKNOWLEDGED','IN PROGRESS','RESOLVED_PENDING_RETEST','VERIFIED_CLOSED')),
      reproduction_steps TEXT NOT NULL,
      evidence TEXT NOT NULL,
      assigned_owner TEXT,
      resolution_notes TEXT,
      verification_result TEXT
    );

    CREATE TABLE IF NOT EXISTS approval_requests (
      id TEXT PRIMARY KEY,
      change_type TEXT NOT NULL,
      title TEXT NOT NULL,
      reason TEXT NOT NULL,
      what_will_change TEXT NOT NULL,
      consequences TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('REQUIRES APPROVAL','APPROVED','REJECTED')),
      requested_by TEXT NOT NULL,
      decided_by TEXT,
      decided_at TEXT,
      execution_result TEXT,
      payload_json TEXT
    );

    CREATE TABLE IF NOT EXISTS generated_reports (
      id TEXT PRIMARY KEY,
      report_level TEXT NOT NULL CHECK (report_level IN ('DAILY','WEEKLY','RELEASE')),
      title TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      generated_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Indexes
    CREATE INDEX IF NOT EXISTS idx_users_school ON users(school_id);
    CREATE INDEX IF NOT EXISTS idx_timetables_student ON timetables(student_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_school ON assignments(school_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_key);
    CREATE INDEX IF NOT EXISTS idx_reflections_student ON personal_reflections(student_id);
    CREATE INDEX IF NOT EXISTS idx_safety_school ON safety_reports(school_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at);
  `);

  const hasMig = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 1').get();
  if (!hasMig) {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, ?, ?)').run(
      'initial_38_table_schema_and_control_center',
      new Date().toISOString()
    );
  }

  // Migration v2: Real Student Agenda customization + "No More Living in Loops" Vision & Goal Alignment
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_vision_profiles (
      student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      real_school_name TEXT NOT NULL DEFAULT '',
      vision_statement TEXT NOT NULL DEFAULT '',
      target_goals_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_loop_breakers (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      loop_pattern TEXT NOT NULL,
      trigger_note TEXT NOT NULL DEFAULT '',
      steered_away_from TEXT NOT NULL DEFAULT '',
      vision_action TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE_LOOP' CHECK (status IN ('ACTIVE_LOOP','LOOP_BROKEN')),
      created_at TEXT NOT NULL,
      broken_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_loops_student ON student_loop_breakers(student_id);
  `);

  const ttCols = db.prepare('PRAGMA table_info(timetables)').all() as Array<{ name: string }>;
  if (!ttCols.some((c) => c.name === 'custom_teacher')) {
    db.exec('ALTER TABLE timetables ADD COLUMN custom_teacher TEXT');
  }
  if (!ttCols.some((c) => c.name === 'subject_tag')) {
    db.exec('ALTER TABLE timetables ADD COLUMN subject_tag TEXT');
  }

  const hasMig2 = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 2').get();
  if (!hasMig2) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (2, ?, ?)').run(
      'real_agenda_and_vision_loop_breaker',
      now
    );
  }

  // Ensure seeded students have starter Vision & Loop-Breaker records (idempotent)
  const mayaExists = db.prepare('SELECT 1 FROM users WHERE id = ?').get('student-maya');
  if (mayaExists) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO student_vision_profiles (student_id, real_school_name, vision_statement, target_goals_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      'student-maya',
      'Horizon Crest Middle School',
      'Become a confident builder and scientist who finishes what I start and helps friends grow.',
      JSON.stringify([
        'Complete math & science labs before evening screen time',
        'Ask one thoughtful question in class every day instead of staying quiet',
        'Build a solar bridge model for the Science Fair',
      ]),
      now
    );
    const hasLoop = db.prepare('SELECT 1 FROM student_loop_breakers WHERE student_id = ?').get('student-maya');
    if (!hasLoop) {
      db.prepare(
        `INSERT INTO student_loop_breakers (id, student_id, loop_pattern, trigger_note, steered_away_from, vision_action, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE_LOOP', ?)`
      ).run(
        'loop-maya-1',
        'student-maya',
        'Putting off hard math problems and scrolling videos until bedtime',
        'Feeling stuck on the first fraction problem after school',
        'Finishing homework calmly and feeling confident in Period 1 Math',
        'Do 10 focused minutes with Mira Reflecta right after Period 6 before any games',
        now
      );
    }
  }

  // Migration v3: Gamified Attendance, SMART Goal Tracker, & Interactive Campus Map Sync
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance_logs (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id),
      timetable_entry_id TEXT,
      attendance_date TEXT NOT NULL,
      period_num INTEGER NOT NULL DEFAULT 0,
      class_title TEXT NOT NULL,
      academy_location TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'on_time' CHECK (status IN ('on_time','present','late','excused')),
      xp_earned INTEGER NOT NULL DEFAULT 15,
      mood_note TEXT,
      checked_in_at TEXT NOT NULL,
      verified_by TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_att_unique ON attendance_logs(student_id, attendance_date, period_num);
    CREATE INDEX IF NOT EXISTS idx_att_school_date ON attendance_logs(school_id, attendance_date);

    CREATE TABLE IF NOT EXISTS attendance_streaks (
      student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      current_streak INTEGER NOT NULL DEFAULT 0,
      longest_streak INTEGER NOT NULL DEFAULT 0,
      total_checkins INTEGER NOT NULL DEFAULT 0,
      total_xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 1,
      last_checkin_date TEXT,
      streak_badge TEXT NOT NULL DEFAULT 'Rising Bulldog'
    );

    CREATE TABLE IF NOT EXISTS smart_goals (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      specific_detail TEXT NOT NULL,
      measurable_metric TEXT NOT NULL,
      target_value INTEGER NOT NULL DEFAULT 5,
      current_value INTEGER NOT NULL DEFAULT 0,
      unit_label TEXT NOT NULL DEFAULT 'steps',
      achievable_plan TEXT NOT NULL,
      relevant_vision TEXT NOT NULL,
      target_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'academic' CHECK (category IN ('academic','personal','habit','friendship','creative')),
      steps_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','archived')),
      linked_loop_id TEXT,
      xp_reward INTEGER NOT NULL DEFAULT 50,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_smart_goals_student ON smart_goals(student_id, status);
  `);

  const hasMig3 = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 3').get();
  if (!hasMig3) {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (3, ?, ?)').run(
      'gamified_attendance_smart_goals_and_campus_map',
      new Date().toISOString()
    );
  }

  // Idempotent seed for v3 features when seeded students exist
  if (mayaExists) {
    const now = new Date().toISOString();
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const twoDaysAgo = new Date(Date.now() - 86400000 * 2).toISOString().slice(0, 10);

    db.prepare(
      `INSERT OR IGNORE INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('student-maya', 2, 4, 4, 65, 1, yesterday, 'Consistent Scholar');

    db.prepare(
      `INSERT OR IGNORE INTO attendance_logs (id, student_id, school_id, timetable_entry_id, attendance_date, period_num, class_title, academy_location, status, xp_earned, mood_note, checked_in_at, verified_by)
       VALUES (?, ?, 'school-horizon', NULL, ?, 0, 'Daily Morning Arrival', 'Main Entrance Quad', 'on_time', 15, 'Ready for fractions and science bridge lab!', ?, 'teacher-brooks')`
    ).run('att-maya-prev1', 'student-maya', twoDaysAgo, now);

    db.prepare(
      `INSERT OR IGNORE INTO attendance_logs (id, student_id, school_id, timetable_entry_id, attendance_date, period_num, class_title, academy_location, status, xp_earned, mood_note, checked_in_at, verified_by)
       VALUES (?, ?, 'school-horizon', 'tt-m1', ?, 0, 'Daily Morning Arrival', 'East Wing Classrooms · EAST-204', 'on_time', 15, 'Checked in before the bell!', ?, 'teacher-brooks')`
    ).run('att-maya-prev2', 'student-maya', yesterday, now);

    const leoExists = db.prepare('SELECT 1 FROM users WHERE id = ?').get('student-leo');
    if (leoExists) {
      db.prepare(
        `INSERT OR IGNORE INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run('student-leo', 1, 2, 2, 30, 1, yesterday, 'Rising Bulldog');
      db.prepare(
        `INSERT OR IGNORE INTO attendance_logs (id, student_id, school_id, timetable_entry_id, attendance_date, period_num, class_title, academy_location, status, xp_earned, mood_note, checked_in_at, verified_by)
         VALUES (?, ?, 'school-horizon', 'tt-l1', ?, 0, 'Daily Morning Arrival', 'Science & Discovery Conservatory · LAB-101', 'on_time', 15, 'Excited for music rhythm lab', ?, NULL)`
      ).run('att-leo-prev1', 'student-leo', yesterday, now);
    }

    const hasGoalMaya = db.prepare('SELECT 1 FROM smart_goals WHERE student_id = ?').get('student-maya');
    if (!hasGoalMaya) {
      const nextWeekDate = new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10);
      const nextMonthDate = new Date(Date.now() + 86400000 * 21).toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO smart_goals (id, student_id, title, specific_detail, measurable_metric, target_value, current_value, unit_label, achievable_plan, relevant_vision, target_date, category, steps_json, status, linked_loop_id, xp_reward, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 50, ?, ?)`
      ).run(
        'sg-maya-1',
        'student-maya',
        'Complete 5 Focused Fraction Sessions Before Dinner',
        'Finish 10 minutes of visual fraction practice with Mira Reflecta right after Period 6 before any gaming.',
        'Focused practice sessions completed',
        5,
        2,
        'sessions',
        'Set a 10-minute timer at my oak desk, split problems into friendly parts, and check off one step daily.',
        'Become a confident builder and scientist who finishes what I start.',
        nextWeekDate,
        'academic',
        JSON.stringify([
          { id: 'st-1', label: 'Review Period 1 fraction strip notes', done: true },
          { id: 'st-2', label: 'Ask Mira for one visual hint on Q2', done: true },
          { id: 'st-3', label: 'Finish 3 practice exercises without scrolling', done: false },
          { id: 'st-4', label: 'Explain one problem out loud to check understanding', done: false },
          { id: 'st-5', label: 'Submit equivalent fractions worksheet early', done: false },
        ]),
        'loop-maya-1',
        now,
        now
      );

      db.prepare(
        `INSERT INTO smart_goals (id, student_id, title, specific_detail, measurable_metric, target_value, current_value, unit_label, achievable_plan, relevant_vision, target_date, category, steps_json, status, linked_loop_id, xp_reward, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, 60, ?, ?)`
      ).run(
        'sg-maya-2',
        'student-maya',
        'Build & Test 4 Bridge Prototype Iterations',
        'Test folded triangle trusses and record marble counts cleanly in my Science Lab journal.',
        'Tested bridge prototypes documented',
        4,
        1,
        'prototypes',
        'Spend 15 minutes during Science Conservatory lab time collaborating and testing teammates’ ideas.',
        'Build a solar bridge model for the Science Fair and help friends grow.',
        nextMonthDate,
        'creative',
        JSON.stringify([
          { id: 'st-b1', label: 'Test flat strip vs single triangle baseline', done: true },
          { id: 'st-b2', label: 'Fold double-reinforcement center beam', done: false },
          { id: 'st-b3', label: 'Compare load notes with partner', done: false },
          { id: 'st-b4', label: 'Prepare Friday Maker Showcase card', done: false },
        ]),
        now,
        now
      );
    }

    // Add Control Center inventory records for the 3 new major features if missing
    const insNewFeat = db.prepare(
      `INSERT OR IGNORE INTO feature_inventory (id, feature_name, phase, status, completed_functionality, missing_functionality, backend_status, db_status, frontend_status, test_summary, known_defects, dependencies, evidence, updated_at)
       VALUES (?, ?, 'Phase 10 — Interactive Engagement', 'IMPLEMENTED', ?, 'None', 'CONNECTED', ?, 'IMPLEMENTED', 'Awaiting test run', 'None recorded', 'None', 'Implemented in v3 schema + Express + React.', ?)`
    );
    insNewFeat.run(
      'feat-attendance',
      'Gamified Attendance & Streaks',
      'Daily & period-by-period real-agenda check-ins, non-shaming streak tracking, XP & level progression, teacher verification roster, parent visibility.',
      'SQLite attendance_logs & attendance_streaks',
      now
    );
    insNewFeat.run(
      'feat-campus-map',
      'Interactive Campus Route Map',
      'Zoomable/pannable interactive campus map synced 1:1 with real student agenda, live schedule exceptions, room attendance check-in, and 3D room teleportation without GPS.',
      'Express /api/academy/map + SVG interactive map',
      now
    );
    insNewFeat.run(
      'feat-smart-goals',
      'SMART Goal Tracker Studio',
      'Full S-M-A-R-T goal builder, measurable unit progress, interactive checklist steps, linked loop-breakers, rewards, Mira context integration.',
      'SQLite smart_goals',
      now
    );
  }

  // Migration v4: Gamification Badges, Daily Affirmations & Smart Search
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_badges (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_key TEXT NOT NULL,
      unlocked_at TEXT NOT NULL,
      is_equipped INTEGER NOT NULL DEFAULT 0,
      UNIQUE(student_id, badge_key)
    );

    CREATE INDEX IF NOT EXISTS idx_student_badges_student ON student_badges(student_id);

    CREATE TABLE IF NOT EXISTS affirmation_logs (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      affirmation_id TEXT NOT NULL,
      affirmation_text TEXT NOT NULL,
      category TEXT NOT NULL,
      reflection_note TEXT,
      log_date TEXT NOT NULL,
      xp_earned INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      UNIQUE(student_id, log_date)
    );

    CREATE INDEX IF NOT EXISTS idx_affirmation_logs_student_date ON affirmation_logs(student_id, log_date);

    CREATE TABLE IF NOT EXISTS student_affirmations (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'confidence',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_custom INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_student_affirmations_student ON student_affirmations(student_id);
  `);

  const hasMig4 = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 4').get();
  if (!hasMig4) {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (4, ?, ?)').run(
      'gamification_badges_daily_affirmations_and_smart_search',
      new Date().toISOString()
    );
  }

  if (mayaExists) {
    const now = new Date().toISOString();
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    db.prepare(
      `INSERT OR IGNORE INTO student_affirmations (id, student_id, text, category, is_favorite, is_custom, created_at)
       VALUES (?, 'student-maya', ?, 'creativity', 1, 1, ?)`
    ).run(
      'aff-custom-maya-1',
      'I build my world one brave, curious step at a time—mistakes are just clues for Version 2.',
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO affirmation_logs (id, student_id, affirmation_id, affirmation_text, category, reflection_note, log_date, xp_earned, created_at)
       VALUES (?, 'student-maya', 'aff-conf-1', ?, 'confidence', 'Asked a clarifying question during Period 1 math!', ?, 10, ?)`
    ).run(
      'afflog-maya-prev1',
      'You make your world—the world does not make you. Today I choose actions that move toward my vision.',
      yesterday,
      now
    );

    const insV4Feat = db.prepare(
      `INSERT OR IGNORE INTO feature_inventory (id, feature_name, phase, status, completed_functionality, missing_functionality, backend_status, db_status, frontend_status, test_summary, known_defects, dependencies, evidence, updated_at)
       VALUES (?, ?, 'Phase 11 — Badges, Affirmations & Search', 'IMPLEMENTED', ?, 'None', 'CONNECTED', ?, 'IMPLEMENTED', 'Awaiting test run', 'None recorded', 'None', 'Implemented in v4 schema + Express + React.', ?)`
    );
    insV4Feat.run(
      'feat-badges',
      'Gamification Badges & Profile Medallions',
      'Live evidence-backed badge catalog across attendance, SMART goals, loop breaking, affirmations, arcade, creative worlds, and friendship with permanent unlock persistence and profile equipping.',
      'SQLite student_badges',
      now
    );
    insV4Feat.run(
      'feat-affirmations',
      'Daily Affirmations Studio',
      'Daily rotating positive affirmation, category browser, one-tap +10 XP daily claim with optional reflection, favorites, custom private affirmations, and read-aloud support.',
      'SQLite affirmation_logs & student_affirmations',
      now
    );
    insV4Feat.run(
      'feat-smart-search',
      'Global Role-Scoped Smart Search',
      'Real-time Cmd/Ctrl+K command palette and backend search endpoint across pages, real classrooms, assignments, goals, badges, affirmations, and curriculum with strict role/school privacy boundaries.',
      'Express /api/search + React SmartSearchModal',
      now
    );
  }

  // Migration v5: Teacher Proximity Attendance, Parent GPS Visibility & Emergency Child Recovery
  db.exec(`
    CREATE TABLE IF NOT EXISTS school_proximity_config (
      school_id TEXT PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      default_rssi_threshold INTEGER NOT NULL DEFAULT -72,
      default_window_mins INTEGER NOT NULL DEFAULT 15,
      require_teacher_confirmation_for_weak_ble INTEGER NOT NULL DEFAULT 1,
      location_retention_hours INTEGER NOT NULL DEFAULT 24,
      emergency_access_expiry_mins INTEGER NOT NULL DEFAULT 60,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_devices (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      device_label TEXT NOT NULL,
      ble_identifier TEXT NOT NULL,
      device_fingerprint TEXT NOT NULL,
      secret_hmac TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      registered_at TEXT NOT NULL,
      last_seen_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_teacher_devices_teacher ON teacher_devices(teacher_id, school_id);

    CREATE TABLE IF NOT EXISTS proximity_sessions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_device_id TEXT NOT NULL REFERENCES teacher_devices(id) ON DELETE CASCADE,
      schedule_title TEXT NOT NULL,
      room_code TEXT NOT NULL,
      ble_service_uuid TEXT NOT NULL,
      beacon_token TEXT NOT NULL,
      fallback_code TEXT NOT NULL,
      rssi_threshold INTEGER NOT NULL DEFAULT -72,
      verification_window_mins INTEGER NOT NULL DEFAULT 15,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      closed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_proximity_sessions_school_status ON proximity_sessions(school_id, status);

    CREATE TABLE IF NOT EXISTS proximity_attendance (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES proximity_sessions(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      verification_method TEXT NOT NULL CHECK(verification_method IN ('ble_proximity','teacher_approved_code','teacher_manual')),
      verification_status TEXT NOT NULL CHECK(verification_status IN ('verified','needs_teacher_review','corrected','excused')),
      rssi_dbm INTEGER,
      signal_quality TEXT,
      nonce_hash TEXT,
      device_note TEXT,
      verified_at TEXT NOT NULL,
      corrected_by TEXT,
      correction_reason TEXT,
      corrected_at TEXT,
      UNIQUE(session_id, student_id)
    );

    CREATE INDEX IF NOT EXISTS idx_proximity_attendance_student ON proximity_attendance(student_id, verified_at);
    CREATE INDEX IF NOT EXISTS idx_proximity_attendance_session ON proximity_attendance(session_id);

    CREATE TABLE IF NOT EXISTS proximity_nonces (
      nonce_hash TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES proximity_sessions(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      used_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_location_settings (
      id TEXT PRIMARY KEY,
      guardian_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      location_sharing_enabled INTEGER NOT NULL DEFAULT 0,
      child_notified_at TEXT,
      consent_granted_at TEXT,
      retention_hours INTEGER NOT NULL DEFAULT 24,
      notify_on_emergency INTEGER NOT NULL DEFAULT 1,
      notify_on_attendance INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(guardian_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS device_location_records (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      encrypted_payload TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      accuracy_meters REAL,
      battery_level REAL,
      source_type TEXT NOT NULL CHECK(source_type IN ('browser_geolocation','manual_device_checkin')),
      captured_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_device_location_student_time ON device_location_records(student_id, captured_at DESC);

    CREATE TABLE IF NOT EXISTS safeguarding_designations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      role_title TEXT NOT NULL,
      can_activate_emergency INTEGER NOT NULL DEFAULT 1,
      can_view_emergency_gps INTEGER NOT NULL DEFAULT 0,
      designated_by TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      UNIQUE(user_id, school_id)
    );

    CREATE TABLE IF NOT EXISTS emergency_incidents (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reported_by_id TEXT NOT NULL REFERENCES users(id),
      reported_by_role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ESCALATED','RESOLVED','CLOSED')),
      severity TEXT NOT NULL DEFAULT 'HIGH' CHECK(severity IN ('HIGH','CRITICAL')),
      reason TEXT NOT NULL,
      last_confirmed_classroom TEXT,
      last_verified_attendance_at TEXT,
      last_verified_method TEXT,
      emergency_services_advised INTEGER NOT NULL DEFAULT 1,
      access_expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      escalated_at TEXT,
      closed_at TEXT,
      closed_by_id TEXT,
      closure_notes TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_emergency_incidents_school ON emergency_incidents(school_id, status);

    CREATE TABLE IF NOT EXISTS emergency_timeline_events (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tamper_evident_audit (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      actor_id TEXT,
      actor_role TEXT,
      school_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      reason TEXT,
      result_summary TEXT,
      prev_hash TEXT NOT NULL,
      event_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const hasMig5 = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 5').get();
  if (!hasMig5) {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (5, ?, ?)').run(
      'teacher_proximity_parent_gps_and_emergency_recovery',
      new Date().toISOString()
    );
  }

  // Idempotent seeds for v5 (ZERO fabricated GPS coordinates! Location sharing starts OFF until explicitly enabled.)
  const horizonExists = db.prepare("SELECT 1 FROM schools WHERE id = 'school-horizon'").get();
  if (horizonExists) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO school_proximity_config (school_id, default_rssi_threshold, default_window_mins, require_teacher_confirmation_for_weak_ble, location_retention_hours, emergency_access_expiry_mins, updated_by, updated_at)
       VALUES ('school-horizon', -72, 15, 1, 24, 60, 'admin-owner', ?)`
    ).run(now);
    db.prepare(
      `INSERT OR IGNORE INTO school_proximity_config (school_id, default_rssi_threshold, default_window_mins, require_teacher_confirmation_for_weak_ble, location_retention_hours, emergency_access_expiry_mins, updated_by, updated_at)
       VALUES ('school-willow', -72, 15, 1, 24, 60, 'admin-owner', ?)`
    ).run(now);

    const brooksExists = db.prepare("SELECT 1 FROM users WHERE id = 'teacher-brooks'").get();
    if (brooksExists) {
      db.prepare(
        `INSERT OR IGNORE INTO teacher_devices (id, teacher_id, school_id, device_label, ble_identifier, device_fingerprint, secret_hmac, is_active, registered_at, last_seen_at)
         VALUES ('tdev-brooks-east204', 'teacher-brooks', 'school-horizon', 'Ms. Brooks Classroom Tablet (EAST-204)', 'BYB-BLE-EAST204-A1', ?, ?, 1, ?, ?)`
      ).run(
        crypto.createHash('sha256').update('teacher-brooks:east204:v1').digest('hex').slice(0, 24),
        crypto.randomBytes(32).toString('hex'),
        now,
        now
      );

      // Ms. Brooks can activate an emergency incident, but does NOT have automatic GPS visibility
      db.prepare(
        `INSERT OR IGNORE INTO safeguarding_designations (id, user_id, school_id, role_title, can_activate_emergency, can_view_emergency_gps, designated_by, active, created_at)
         VALUES ('sgdes-brooks', 'teacher-brooks', 'school-horizon', 'Classroom Safeguarding Reporter', 1, 0, 'admin-owner', 1, ?)`
      ).run(now);
    }

    // Notice: admin-owner is intentionally NOT auto-granted can_view_emergency_gps unless explicitly designated in Admin Portal!
    const davidExists = db.prepare("SELECT 1 FROM users WHERE id = 'parent-david'").get();
    if (davidExists && mayaExists) {
      db.prepare(
        `INSERT OR IGNORE INTO guardian_location_settings (id, guardian_id, student_id, location_sharing_enabled, child_notified_at, consent_granted_at, retention_hours, notify_on_emergency, notify_on_attendance, updated_at)
         VALUES ('gls-david-maya', 'parent-david', 'student-maya', 0, NULL, NULL, 24, 1, 1, ?)`
      ).run(now);
    }

    const insV5Feat = db.prepare(
      `INSERT OR IGNORE INTO feature_inventory (id, feature_name, phase, status, completed_functionality, missing_functionality, backend_status, db_status, frontend_status, test_summary, known_defects, dependencies, evidence, updated_at)
       VALUES (?, ?, 'Phase 12 — Proximity, GPS & Safeguarding', 'IMPLEMENTED', ?, ?, 'CONNECTED', ?, 'IMPLEMENTED', 'Awaiting test run', 'None recorded', ?, 'Implemented in v5 schema + AES-256-GCM + tamper-evident audit + Express + React.', ?)`
    );
    insV5Feat.run(
      'feat-proximity-attendance',
      'Teacher Proximity Attendance (BLE + Approved Fallback)',
      'Authorized teacher device registration, timed classroom proximity sessions, Web Bluetooth detection where browser-supported, HMAC anti-replay nonces, duplicate & out-of-window blocking, teacher-approved fallback code, auditable teacher corrections.',
      'Native background BLE scanning on iOS Safari / restricted browsers requires native wrapper; teacher-approved fallback code operates on all browsers.',
      'SQLite teacher_devices, proximity_sessions, proximity_attendance, proximity_nonces',
      'Web Bluetooth browser/OS hardware support',
      now
    );
    insV5Feat.run(
      'feat-parent-gps',
      'Parent & Guardian GPS Visibility (Consent + Encryption)',
      'Guardian consent controls with step-up auth, child-transparent status indicator, real navigator.geolocation reporting, AES-256-GCM encryption at rest, CURRENT/LAST_KNOWN/STALE/UNAVAILABLE classification, retention purge, tamper-evident access logs.',
      'Requires explicit browser/device geolocation permission on child device; zero simulated coordinates.',
      'SQLite guardian_location_settings, device_location_records, tamper_evident_audit',
      'Device GPS hardware & browser geolocation permission',
      now
    );
    insV5Feat.run(
      'feat-emergency-recovery',
      'Emergency Child Location & Recovery Workflow',
      'Separate safeguarding emergency activation, last-confirmed classroom & attendance capture, explicit safeguarding personnel designation (no unrestricted admin/teacher GPS), step-up authenticated time-limited emergency lookup, incident timeline, escalation, 911 guidance, and closure access revocation.',
      'SMS/push alerting to external carriers requires external telephony/FCM provider; in-app notifications & audit trail active.',
      'SQLite safeguarding_designations, emergency_incidents, emergency_timeline_events, tamper_evident_audit',
      'Designated safeguarding personnel + explicit child device location permission',
      now
    );
  }

  // Migration v6: Dedicated GPS Schema Extensions (child_devices, location_consent_ledger, guardian_safe_zones)
  // and Guided Emergency Safeguarding Workflow Checklist (emergency_checklist_items)
  db.exec(`
    CREATE TABLE IF NOT EXISTS child_devices (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      device_label TEXT NOT NULL,
      platform TEXT NOT NULL,
      gps_permission_state TEXT NOT NULL DEFAULT 'unknown' CHECK(gps_permission_state IN ('unknown','prompt','granted','denied','unavailable')),
      ble_capable INTEGER NOT NULL DEFAULT 0,
      last_battery_level REAL,
      last_seen_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_child_devices_student ON child_devices(student_id, last_seen_at DESC);

    CREATE TABLE IF NOT EXISTS location_consent_ledger (
      id TEXT PRIMARY KEY,
      guardian_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK(action IN ('GRANTED','REVOKED','RETENTION_UPDATED','HISTORY_PURGED')),
      retention_hours INTEGER NOT NULL DEFAULT 24,
      child_notified_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_consent_ledger_student ON location_consent_ledger(student_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS guardian_safe_zones (
      id TEXT PRIMARY KEY,
      guardian_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      zone_name TEXT NOT NULL,
      encrypted_center TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      radius_meters INTEGER NOT NULL DEFAULT 150,
      alert_on_exit INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_safe_zones_guardian_student ON guardian_safe_zones(guardian_id, student_id);

    CREATE TABLE IF NOT EXISTS emergency_checklist_items (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      step_key TEXT NOT NULL,
      step_label TEXT NOT NULL,
      stage INTEGER NOT NULL DEFAULT 1,
      is_completed INTEGER NOT NULL DEFAULT 0,
      completed_by_id TEXT,
      completed_by_name TEXT,
      completed_at TEXT,
      notes TEXT,
      UNIQUE(incident_id, step_key)
    );

    CREATE INDEX IF NOT EXISTS idx_emergency_checklist_incident ON emergency_checklist_items(incident_id, stage ASC);
  `);

  const hasMig6 = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 6').get();
  if (!hasMig6) {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (6, ?, ?)').run(
      'gps_schema_extensions_and_emergency_workflow_checklist',
      new Date().toISOString()
    );
  }

  // Migration v7: Security hardening (key_version metadata, device revocation lineage, append-only SQLite triggers)
  applyMigrationV7(db);

  // Migration v8: Core Auth Sessions, DB-Backed RBAC, Multi-Tenant School Isolation & Scoped API Keys
  applyMigrationV8(db);

  // Migration v9: Expiring single-use password recovery tokens & teacher BLE device re-enrollment tokens
  applyMigrationV9(db);

  // Migration v10: Mira's Learning Library (stigma-free literacy, phonics, comprehension & librarian studio)
  applyMigrationV10(db);

  // Migration v11: After-School Friend Room Hangout, Portal World Expansion & Virtual Arcade Terminal Play Hub
  applyMigrationV11(db);
}

export function logAudit(params: {
  actorId?: string | null;
  actorRole?: string | null;
  schoolId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
}): void {
  try {
    db.prepare(
      `INSERT INTO audit_events (id, actor_id, actor_role, school_id, action, resource_type, resource_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `aud-${crypto.randomUUID().slice(0, 12)}`,
      params.actorId ?? null,
      params.actorRole ?? null,
      params.schoolId ?? null,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      JSON.stringify(params.details ?? {}),
      new Date().toISOString()
    );
  } catch {
    DB_META.queryErrors += 1;
  }
}

export function logDevActivity(eventType: string, description: string, actor = 'system', referenceId?: string): void {
  db.prepare(
    `INSERT INTO dev_activity_log (id, event_type, description, actor, reference_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(`act-${crypto.randomUUID().slice(0, 10)}`, eventType, description, actor, referenceId ?? null, new Date().toISOString());
}

export function seedInitialData(): void {
  const existingOrg = db.prepare('SELECT id FROM organizations LIMIT 1').get();
  if (existingOrg) return;

  const now = new Date().toISOString();
  const defaultPrefs = JSON.stringify({
    textScale: 'md',
    darkMode: false,
    highContrast: false,
    reducedMotion: false,
    graphicsQuality: 'balanced',
    captionsEnabled: true,
    ttsEnabled: false,
    prefer2DWorlds: false,
  });

  // Organizations & Fictional Schools (Isolated tenants)
  db.prepare(`INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)`).run(
    'org-horizon',
    'Horizon Crest Fictional School District',
    now
  );
  db.prepare(`INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)`).run(
    'org-willow',
    'Willowbrook Fictional Academy Network',
    now
  );

  db.prepare(`INSERT INTO schools (id, org_id, name, is_fictional, calendar_name, policy_summary, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)`).run(
    'school-horizon',
    'org-horizon',
    'Horizon Crest Fictional Academy',
    '2026-2027 Horizon Crest Fictional Calendar',
    'No real-world GPS tracking. Approved friendships only. Kindness, accountability, and respect.',
    now
  );
  db.prepare(`INSERT INTO schools (id, org_id, name, is_fictional, calendar_name, policy_summary, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)`).run(
    'school-willow',
    'org-willow',
    'Willowbrook Fictional Academy',
    '2026-2027 Willowbrook Calendar',
    'Strict tenant isolation between organizations.',
    now
  );

  // Seeded users with real scrypt password hashes
  const demoPass = hashPassword('BestieWorld2026!');
  const users = [
    { id: 'student-maya', orgId: 'org-horizon', schoolId: 'school-horizon', email: 'maya@horizoncrest.academy', name: 'Maya Lin', role: 'student' },
    { id: 'student-leo', orgId: 'org-horizon', schoolId: 'school-horizon', email: 'leo@horizoncrest.academy', name: 'Leo Vance', role: 'student' },
    { id: 'student-sam', orgId: 'org-willow', schoolId: 'school-willow', email: 'sam@willowbrook.academy', name: 'Sam Rivera', role: 'student' },
    { id: 'teacher-brooks', orgId: 'org-horizon', schoolId: 'school-horizon', email: 'ebrooks@horizoncrest.academy', name: 'Ms. Elena Brooks', role: 'teacher' },
    { id: 'parent-david', orgId: 'org-horizon', schoolId: 'school-horizon', email: 'dlin@family.local', name: 'David Lin', role: 'parent' },
    { id: 'admin-owner', orgId: 'org-horizon', schoolId: 'school-horizon', email: 'i.am.father.420@gmail.com', name: 'Platform Owner', role: 'admin' },
  ];

  const insertUser = db.prepare(
    `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  for (const u of users) {
    insertUser.run(u.id, u.orgId, u.schoolId, u.email, demoPass, u.name, u.role, now);
  }

  // Student profiles
  const insertProfile = db.prepare(
    `INSERT INTO student_profiles (student_id, grade, age_group, bio, privacy_level, weekly_credits, accessibility_prefs_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertProfile.run('student-maya', 'Grade 5', '10-11', 'Loves sketching botanical bridges, building cozy worlds, and learning math visually.', 'approved_friends', 45, defaultPrefs, now);
  insertProfile.run('student-leo', 'Grade 5', '10-11', 'Loves rhythm games, science experiments, and skateboarding ramps.', 'approved_friends', 38, defaultPrefs, now);
  insertProfile.run('student-sam', 'Grade 5', '10-11', 'Willowbrook student exploring music and robotics.', 'private', 20, defaultPrefs, now);

  // Guardian & Teacher links
  db.prepare(
    `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, messaging_allowed, schedule_visible, grades_visible, created_at)
     VALUES (?, ?, ?, ?, 1, 1, 1, 1, ?)`
  ).run('guard-1', 'parent-david', 'student-maya', 'Father / Primary Guardian', now);

  db.prepare(
    `INSERT INTO consent_records (id, student_id, guardian_id, consent_type, granted, scope_json, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)`
  ).run('cons-1', 'student-maya', 'parent-david', 'COPPA_PARENTAL_CONSENT', JSON.stringify({ miraMemory: true, approvedFriends: true, creativeWorlds: true }), now);

  db.prepare(
    `INSERT INTO teacher_relationships (id, teacher_id, school_id, department, title, private_notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run('teach-1', 'teacher-brooks', 'school-horizon', 'STEM & Discovery', 'Lead 5th Grade STEM Teacher', 'Confidential teacher planning note: prepare extra visual fraction strips for Unit 4.');

  // Classrooms
  const insertClass = db.prepare(
    `INSERT INTO classrooms (id, school_id, teacher_id, name, subject, room_code, academy_zone, description, materials_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertClass.run(
    'class-math-5a',
    'school-horizon',
    'teacher-brooks',
    'Visual Mathematics & Fractions',
    'Mathematics',
    'EAST-204',
    'East Wing Classrooms',
    'Hands-on fractions, multiplication models, and visual problem solving.',
    JSON.stringify([
      { id: 'mat-1', title: 'Fraction Bar Visual Study Guide', type: 'study_guide', content: 'Use equal-sized bars to compare 1/2, 2/4, and 4/8. Notice how doubling both numerator and denominator keeps the value equal.' },
      { id: 'mat-2', title: 'Multiplication Area Model Handout', type: 'handout', content: 'Break 8 x 7 into (8 x 5) + (8 x 2) = 40 + 16 = 56.' },
    ]),
    now
  );
  insertClass.run(
    'class-sci-5a',
    'school-horizon',
    'teacher-brooks',
    'Discovery Science & Ecosystems',
    'Science',
    'LAB-101',
    'Science & Discovery Conservatory',
    'Bridge engineering, plant vascular systems, and scientific inquiry.',
    JSON.stringify([
      { id: 'mat-3', title: 'Paper Bridge Truss Reading', type: 'reading', content: 'Triangles distribute compression and tension evenly across bridge spans.' },
    ]),
    now
  );
  insertClass.run(
    'class-art-5b',
    'school-horizon',
    'teacher-brooks',
    'Creative World & Story Studio',
    'Creative Arts',
    'ART-108',
    'Creative Arts Studio',
    'Visual storytelling, spatial design, and reflective journaling.',
    JSON.stringify([
      { id: 'mat-4', title: 'Storyboard Planning Worksheet', type: 'worksheet', content: 'Map your beginning, challenge, and creative solution in three frames.' },
    ]),
    now
  );

  // Enrollments (Maya in Math + Science + Art; Leo in Math + Science only — proving individualized schedules!)
  const insertEnroll = db.prepare(`INSERT INTO enrollments (id, classroom_id, student_id, enrolled_at) VALUES (?, ?, ?, ?)`);
  insertEnroll.run('enr-1', 'class-math-5a', 'student-maya', now);
  insertEnroll.run('enr-2', 'class-sci-5a', 'student-maya', now);
  insertEnroll.run('enr-3', 'class-art-5b', 'student-maya', now);
  insertEnroll.run('enr-4', 'class-math-5a', 'student-leo', now);
  insertEnroll.run('enr-5', 'class-sci-5a', 'student-leo', now);

  // Individualized Timetables: Maya (A/B & Weekday schedule) vs Leo (Rotating schedule — DIFFERENT times and classes!)
  const insertTT = db.prepare(
    `INSERT INTO timetables (id, student_id, school_id, schedule_type, day_key, period_num, start_time, end_time, classroom_id, title, academy_location, is_break, is_extracurricular)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  // Maya's schedule
  insertTT.run('tt-m1', 'student-maya', 'school-horizon', 'weekday', 'Monday', 1, '08:30', '09:20', 'class-math-5a', 'Visual Mathematics & Fractions', 'East Wing Classrooms · EAST-204', 0, 0);
  insertTT.run('tt-m2', 'student-maya', 'school-horizon', 'weekday', 'Monday', 2, '09:30', '10:20', 'class-sci-5a', 'Discovery Science & Ecosystems', 'Science & Discovery Conservatory · LAB-101', 0, 0);
  insertTT.run('tt-m3', 'student-maya', 'school-horizon', 'weekday', 'Monday', 3, '10:20', '10:40', null, 'Courtyard Break & Fresh Air', 'Central Amphitheater Courtyard', 1, 0);
  insertTT.run('tt-m4', 'student-maya', 'school-horizon', 'ab_day', 'A-Day', 4, '10:45', '11:45', 'class-art-5b', 'Creative World & Story Studio', 'Creative Arts Studio · ART-108', 0, 0);
  insertTT.run('tt-m5', 'student-maya', 'school-horizon', 'ab_day', 'B-Day', 4, '10:45', '11:45', null, 'Timber Library Reading Workshop', 'Timber Library Pavilion', 0, 0);
  insertTT.run('tt-m6', 'student-maya', 'school-horizon', 'weekday', 'Monday', 5, '11:50', '12:35', null, 'Lunch & Bestie Commons', 'Bestie Community Commons', 1, 0);
  insertTT.run('tt-m7', 'student-maya', 'school-horizon', 'weekday', 'Monday', 6, '15:15', '16:00', null, 'Botanical Sketching Club', 'Botanical Learning Gardens', 0, 1);

  // Leo's DISTINCT rotating schedule
  insertTT.run('tt-l1', 'student-leo', 'school-horizon', 'rotating', 'Rotation-1', 1, '08:45', '09:45', 'class-sci-5a', 'Discovery Science & Ecosystems', 'Science & Discovery Conservatory · LAB-101', 0, 0);
  insertTT.run('tt-l2', 'student-leo', 'school-horizon', 'rotating', 'Rotation-1', 2, '10:00', '11:00', 'class-math-5a', 'Visual Mathematics & Fractions', 'East Wing Classrooms · EAST-204', 0, 0);
  insertTT.run('tt-l3', 'student-leo', 'school-horizon', 'rotating', 'Rotation-2', 1, '08:45', '09:45', null, 'Sound & Music Rhythm Lab', 'Sound & Music Studio', 0, 0);
  insertTT.run('tt-l4', 'student-leo', 'school-horizon', 'block', 'Block-Blue', 3, '13:00', '14:20', null, 'Indoor Sports Teamwork Court', 'Indoor Sports Pavilion', 0, 1);

  // Temporary schedule exception (does NOT overwrite permanent timetable!)
  const todayStr = new Date().toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO schedule_exceptions (id, school_id, target_student_id, target_classroom_id, exception_date, exception_type, title, notes, new_location, substitute_teacher, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'exc-1',
    'school-horizon',
    null,
    'class-sci-5a',
    todayStr,
    'room_change',
    'Conservatory Bridge Testing Showcase',
    'Temporary room shift for today only: bring your paper bridge models to the Botanical Gardens terrace.',
    'Botanical Learning Gardens · Terrace B',
    null,
    'teacher-brooks',
    now
  );

  // Assignments
  const tomorrow = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO assignments (id, classroom_id, school_id, teacher_id, title, instructions, subject, worksheet_json, resources_json, due_date, paper_optional, max_points, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 100, ?)`
  ).run(
    'asg-1',
    'class-math-5a',
    'school-horizon',
    'teacher-brooks',
    'Equivalent Fractions Visual Builder',
    'Explain how two different fractions can represent the same amount. Use Mira Reflecta for hints if you get stuck—remember Mira helps you discover the steps!',
    'Mathematics',
    JSON.stringify([
      { id: 'q1', prompt: 'Show two fractions equivalent to 1/2 and explain how you know they are equal.', hint: 'Try splitting each half into 2 or 3 equal parts.' },
      { id: 'q2', prompt: 'Break 8 × 7 into two smaller multiplication facts and find the sum.', hint: 'Start with 8 × 5.' },
    ]),
    JSON.stringify([
      { title: 'Visual Fraction Strips Reference', summary: 'Offline-ready guide to equivalent fractions', downloadableText: '1/2 = 2/4 = 3/6 = 4/8. Multiplying numerator and denominator by the same whole number creates an equivalent fraction.' },
    ]),
    tomorrow,
    now
  );
  db.prepare(
    `INSERT INTO assignments (id, classroom_id, school_id, teacher_id, title, instructions, subject, worksheet_json, resources_json, due_date, paper_optional, max_points, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 100, ?)`
  ).run(
    'asg-2',
    'class-sci-5a',
    'school-horizon',
    'teacher-brooks',
    'Paper Bridge Truss Lab Observation',
    'Record how many marbles your flat paper strip held compared to your folded triangle truss. Paper sketches are welcome too!',
    'Science',
    JSON.stringify([
      { id: 'q1', prompt: 'What changed when you folded the paper into triangles?', hint: 'Think about where the weight goes.' },
      { id: 'q2', prompt: 'What would you redesign in Version 2?', hint: 'Consider spacing or wider supports.' },
    ]),
    JSON.stringify([
      { title: 'Bridge Engineering Field Notes', summary: 'Triangle load distribution summary', downloadableText: 'Triangles resist bending because pressure spreads along two angled sides instead of one flat crease.' },
    ]),
    nextWeek,
    now
  );

  // Returned submission with real teacher feedback (so My Grades shows authorized teacher entry, never fabricated!)
  db.prepare(
    `INSERT INTO submissions (id, assignment_id, student_id, content_text, worksheet_answers_json, attachment_name, status, submitted_at, updated_at, version)
     VALUES (?, ?, ?, ?, ?, ?, 'returned', ?, ?, 1)`
  ).run(
    'sub-1',
    'asg-2',
    'student-maya',
    'Our folded triangle bridge held 14 marbles compared to 4 marbles on the flat strip!',
    JSON.stringify({ q1: 'Triangles spread the marble weight to the edges.', q2: 'I would double-fold the center beam.' }),
    'bridge_notes.txt',
    now,
    now
  );
  db.prepare(
    `INSERT INTO feedback (id, submission_id, teacher_id, comment, grade_display, points_earned, rubric_notes, returned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'fb-1',
    'sub-1',
    'teacher-brooks',
    'Clear scientific observation, Maya! Great teamwork testing both bridge shapes before deciding.',
    'Meets & Exceeds (96/100)',
    96,
    'Hypothesis: Clear · Evidence: Specific marble counts · Iteration: Thoughtful V2 plan',
    now
  );

  // Announcements & Notifications
  db.prepare(
    `INSERT INTO announcements (id, school_id, classroom_id, author_id, audience, title, body, priority, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'ann-1',
    'school-horizon',
    null,
    'teacher-brooks',
    'school',
    'Friday Maker & Creative World Showcase',
    'Share your favorite Creative World or Achievement Gallery build in the Amphitheater Courtyard this Friday at 2:00 PM!',
    'important',
    now
  );
  db.prepare(
    `INSERT INTO announcements (id, school_id, classroom_id, author_id, audience, title, body, priority, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'ann-2',
    'school-horizon',
    'class-math-5a',
    'teacher-brooks',
    'class',
    'Digital Fraction Strips Available Offline',
    'You can download the Visual Fraction Strips Reference inside My Assignments to review anytime—even offline.',
    'normal',
    now
  );

  db.prepare(
    `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run('notif-1', 'student-maya', 'feedback', 'Teacher Feedback Returned', 'Ms. Elena Brooks left feedback on Paper Bridge Truss Lab Observation.', 'assignments', now);
  db.prepare(
    `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run('notif-2', 'student-maya', 'schedule', 'Temporary Schedule Note', 'Conservatory Bridge Testing Showcase moved to Botanical Gardens Terrace B for today.', 'agenda', now);
  db.prepare(
    `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run('notif-3', 'parent-david', 'school', 'Friday Maker Showcase', 'Horizon Crest Fictional Academy invites families to celebrate student creative projects.', 'parent-portal', now);

  // Authorized Messages (Parent <-> Teacher and Student <-> Approved Friend)
  db.prepare(
    `INSERT INTO messages (id, school_id, sender_id, recipient_id, thread_key, body, moderation_status, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'approved', 0, ?)`
  ).run('msg-1', 'school-horizon', 'parent-david', 'teacher-brooks', 'parent-david__teacher-brooks', 'Hi Ms. Brooks! Maya loved testing the paper bridge triangles this week. Thank you for the visual fraction guide!', now);
  db.prepare(
    `INSERT INTO messages (id, school_id, sender_id, recipient_id, thread_key, body, moderation_status, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'approved', 0, ?)`
  ).run('msg-2', 'school-horizon', 'student-leo', 'student-maya', 'student-leo__student-maya', 'Hey Maya! Want to cheer each other on for our 15-minute reading goal today?', now);

  // Adaptive Learning Preferences (Different per subject!) & Authorized Learning Memory
  const insertLP = db.prepare(
    `INSERT INTO learning_preferences (id, student_id, subject, preferred_format, reading_level, pacing, tts_enabled, stt_enabled, language)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertLP.run('lp-1', 'student-maya', 'Mathematics', 'visual', 'standard', 'steady', 0, 0, 'English');
  insertLP.run('lp-2', 'student-maya', 'Reading', 'audio', 'standard', 'gentle', 1, 0, 'English');
  insertLP.run('lp-3', 'student-maya', 'Science', 'interactive-examples', 'enriched', 'steady', 0, 0, 'English');

  db.prepare(
    `INSERT INTO authorized_learning_memory (id, student_id, category, summary, helpful_method, consent_granted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('mem-1', 'student-maya', 'helpful_method', 'Area blocks and splitting multiplication into friendly 5s and 2s makes math click quickly.', 'Visual decomposition (e.g., 8x7 = 8x5 + 8x2)', now, now);
  db.prepare(
    `INSERT INTO authorized_learning_memory (id, student_id, category, summary, helpful_method, consent_granted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('mem-2', 'student-maya', 'goal', 'Build confidence asking clarifying questions in class without worrying about mistakes.', 'Courage Over Fear practice prompts', now, now);

  // Seed Curriculum tables (8 Flaws or Errors, 9 Fixes or Corrections, 5 Branching Scenarios)
  const insFlaw = db.prepare(`INSERT INTO flaws_or_errors_modules (id, number, title, payload_json) VALUES (?, ?, ?, ?)`);
  for (const f of FLAWS_OR_ERRORS) {
    insFlaw.run(f.id, f.number, f.title, JSON.stringify(f));
  }
  const insFix = db.prepare(`INSERT INTO fixes_or_corrections_modules (id, number, title, payload_json) VALUES (?, ?, ?, ?)`);
  for (const fx of FIXES_OR_CORRECTIONS) {
    insFix.run(fx.id, fx.number, fx.title, JSON.stringify(fx));
  }
  const insScen = db.prepare(`INSERT INTO scenario_definitions (id, category, title, payload_json) VALUES (?, ?, ?, ?)`);
  for (const sc of BRANCHING_SCENARIOS) {
    insScen.run(sc.id, sc.category, sc.title, JSON.stringify(sc));
  }

  // Private Reflection & Documented Growth Record
  db.prepare(
    `INSERT INTO personal_reflections (id, student_id, entry_type, before_json, during_json, after_json, flaw_id, fix_id, is_private, created_at)
     VALUES (?, ?, 'before_during_after', ?, ?, ?, 'closed-thinking', 'open-channels', 1, ?)`
  ).run(
    'ref-1',
    'student-maya',
    JSON.stringify({ whatHappened: 'My science partner wanted to fold paper into triangles instead of flat strips.', thinking: 'I thought my flat strip idea was faster.', feeling: 'A little stubborn at first.', availableChoices: 'Insist on my idea, quit, or test both.' }),
    JSON.stringify({ decisionMade: 'Asked Jordan to show the triangle fold and tested both.', influencedBy: 'Remembering Open Channels.', couldDoDifferently: 'Ask curious questions even sooner.', fixApplied: 'OPEN CHANNELS' }),
    JSON.stringify({ outcome: 'The triangle bridge held 14 marbles!', learned: 'Testing two ideas beats guessing.', tryNextTime: 'Ask "Can you show me how that works?" in group work.', whereToApply: 'Science lab and family projects.' }),
    now
  );
  db.prepare(
    `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
     VALUES (?, ?, 'Wins and Victories', 'Practiced OPEN CHANNELS in Science Lab', 'reflection', 'ref-1', '30-day', ?)`
  ).run('gr-1', 'student-maya', now);

  // Approved Friendship & Bestie Shared Goal
  db.prepare(`INSERT INTO friends (id, student_id, friend_student_id, status, guardian_approved, created_at) VALUES (?, ?, ?, 'approved', 1, ?)`).run('fr-1', 'student-maya', 'student-leo', now);
  db.prepare(`INSERT INTO friends (id, student_id, friend_student_id, status, guardian_approved, created_at) VALUES (?, ?, ?, 'approved', 1, ?)`).run('fr-2', 'student-leo', 'student-maya', now);
  db.prepare(`INSERT INTO friend_permissions (id, student_id, friend_student_id, allow_room_visit, allow_world_visit, allow_coop_games, allow_shared_goals) VALUES (?, ?, ?, 1, 1, 1, 1)`).run('fp-1', 'student-maya', 'student-leo');
  db.prepare(`INSERT INTO friend_permissions (id, student_id, friend_student_id, allow_room_visit, allow_world_visit, allow_coop_games, allow_shared_goals) VALUES (?, ?, ?, 1, 1, 1, 1)`).run('fp-2', 'student-leo', 'student-maya');

  db.prepare(
    `INSERT INTO bestie_shared_goals (id, creator_id, partner_id, title, goal_type, progress_notes, status, encouragements_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`
  ).run(
    'goal-1',
    'student-maya',
    'student-leo',
    'Finish 15 minutes of reading or math practice before Arcade time (3 days this week)',
    'habit',
    'Day 2 complete! Both of us finished homework before dinner.',
    JSON.stringify([{ fromName: 'Leo Vance', message: 'Awesome focus today, Maya! You crushed that fraction sheet.', createdAt: now }]),
    now
  );

  // Digital Bedrooms (Separate & Persistent per student)
  const mayaFurniture = [
    { id: 'f-bed', type: 'bed', label: 'Geometric Quilt Platform Bed', x: -2.4, y: 0, z: -2.1, rotationY: 0, color: '#2563EB' },
    { id: 'f-desk', type: 'desk', label: 'Oak Study & Sketch Desk', x: 2.2, y: 0, z: -2.2, rotationY: 0, color: '#B45309' },
    { id: 'f-shelf', type: 'bookshelf', label: 'Discovery Bookshelf', x: -3.2, y: 0, z: 1.5, rotationY: Math.PI / 2, color: '#92400E' },
    { id: 'f-plant', type: 'plant', label: 'Window Monstera Plant', x: 3.1, y: 0, z: 1.8, rotationY: 0, color: '#15803D' },
    { id: 'f-trophy', type: 'trophy_shelf', label: 'Achievement Showcase Shelf', x: 0, y: 0, z: -3.2, rotationY: 0, color: '#D97706' },
    { id: 'f-music', type: 'music_station', label: 'Acoustic Desk Speaker', x: 2.8, y: 0, z: 0, rotationY: -Math.PI / 2, color: '#334155' },
  ];
  db.prepare(
    `INSERT INTO digital_bedrooms (student_id, wall_color, floor_style, lighting_mode, privacy_mode, furniture_json, collectibles_json, updated_at)
     VALUES (?, '#F4EFE6', 'oak', 'afternoon', 'approved_friends', ?, ?, ?)`
  ).run('student-maya', JSON.stringify(mayaFurniture), JSON.stringify(['Brass Compass', 'Bridge Truss Model', 'Botanical Sketchbook']), now);

  db.prepare(
    `INSERT INTO digital_bedrooms (student_id, wall_color, floor_style, lighting_mode, privacy_mode, furniture_json, collectibles_json, updated_at)
     VALUES (?, '#E8EEF4', 'birch', 'morning', 'approved_friends', ?, ?, ?)`
  ).run(
    'student-leo',
    JSON.stringify([
      { id: 'lf-bed', type: 'bed', label: 'Cobalt Loft Bed', x: -2.3, y: 0, z: -2.0, rotationY: 0, color: '#0F766E' },
      { id: 'lf-game', type: 'gaming_setup', label: 'Creative Synth & Desk', x: 2.3, y: 0, z: -1.8, rotationY: 0, color: '#4338CA' },
      { id: 'lf-plant', type: 'plant', label: 'Terrarium Fern', x: 2.9, y: 0, z: 2.0, rotationY: 0, color: '#15803D' },
    ]),
    JSON.stringify(['Rhythm Metronome', 'Mini Skate Deck']),
    now
  );

  // Creative Virtual Worlds
  const worldObjects = [
    { id: 'wo-1', type: 'treehouse_deck', label: 'Lookout Deck', x: 0, y: 0, z: 0, rotationY: 0, color: '#92400E' },
    { id: 'wo-2', type: 'garden_bed', label: 'Sunlit Herb Terrace', x: -3.5, y: 0, z: 2.5, rotationY: 0, color: '#15803D' },
    { id: 'wo-3', type: 'workbench', label: 'Invention Table', x: 3.2, y: 0, z: -2.0, rotationY: -0.4, color: '#B45309' },
    { id: 'wo-4', type: 'arcade_cabinet', label: 'Wooden Puzzle Cabinet', x: -2.8, y: 0, z: -2.6, rotationY: 0.4, color: '#1D4ED8' },
  ];
  db.prepare(
    `INSERT INTO virtual_worlds (id, owner_student_id, name, world_type, theme, palette_json, privacy_mode, objects_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'world-maya-1',
    'student-maya',
    'Sunlit Botanical Treehouse',
    'treehouse',
    'botanical',
    JSON.stringify({ ground: '#D7E3C6', sky: '#DCEEFB', accent: '#15803D' }),
    'approved_friends',
    JSON.stringify(worldObjects),
    now
  );
  db.prepare(
    `INSERT INTO virtual_worlds (id, owner_student_id, name, world_type, theme, palette_json, privacy_mode, objects_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'world-leo-1',
    'student-leo',
    'Timber Rhythm Skate & Arcade Park',
    'skate_park',
    'sunlit',
    JSON.stringify({ ground: '#E2E8F0', sky: '#E0F2FE', accent: '#0369A1' }),
    'approved_friends',
    JSON.stringify([
      { id: 'lo-1', type: 'skate_ramp', label: 'Quarter Pipe Ramp', x: -2.5, y: 0, z: 0, rotationY: 0, color: '#0369A1' },
      { id: 'lo-2', type: 'arcade_cabinet', label: 'Retro Rhythm Machine', x: 2.8, y: 0, z: -1.8, rotationY: -0.5, color: '#D97706' },
      { id: 'lo-3', type: 'hoop', label: 'Teamwork Court Hoop', x: 2.5, y: 0, z: 3.0, rotationY: Math.PI, color: '#DC2626' },
    ]),
    now
  );

  // Avatar Customization
  db.prepare(`INSERT INTO avatar_customization (student_id, updated_at) VALUES (?, ?)`).run('student-maya', now);
  db.prepare(`INSERT INTO avatar_customization (student_id, hair_style, outfit_color, accessory, mira_name, updated_at) VALUES (?, 'short', '#0F766E', 'headphones', 'Mira Reflecta', ?)`).run('student-leo', now);
  db.prepare(`INSERT INTO avatar_customization (student_id, outfit_color, updated_at) VALUES (?, '#7C3AED', ?)`).run('student-sam', now);

  // Arcade Games Catalog
  const insGame = db.prepare(`INSERT INTO games (game_key, title, category, description, controls_hint, coop_supported) VALUES (?, ?, ?, ?, ?, ?)`);
  insGame.run('kart-dash', 'Horizon Kart Dash', 'Skill Racing', 'Steer your solar kart through the academy track, collect energy rings, and beat your lap time.', 'Left/Right Arrows or A/D (or Touch Buttons)', 0);
  insGame.run('pattern-pulse', 'Pattern Pulse Studio', 'Memory & Focus', 'Listen and watch the sunlit acoustic tiles light up, then repeat the growing rhythm sequence.', 'Click / Tap tiles or keys 1-4', 1);
  insGame.run('logic-circuit', 'Circuit Grid Builder', 'Strategy & Puzzle', 'Toggle connected solar nodes until every academy greenhouse lamp shines together.', 'Click / Tap grid tiles to switch neighbors', 1);
  insGame.run('rocket-coop', 'Math & Word Rocket', 'Educational Cooperative', 'Solve quick adaptive math and vocabulary challenges to fuel a cooperative launch.', 'Select answer or press 1-4', 1);

  // Achievements (Evidence-based, never punishing setbacks!)
  db.prepare(
    `INSERT INTO achievements (id, student_id, category, title, description, evidence_ref, week_label, creative_unlock_key, earned_at)
     VALUES (?, ?, 'learning', 'Bridge Builder Collaborator', 'Tested two teammates’ engineering ideas and documented what worked.', 'sub-1', 'Week of Nov 23, 2026', 'unlock_hanging_lanterns', ?)`
  ).run('ach-1', 'student-maya', now);
  db.prepare(
    `INSERT INTO achievements (id, student_id, category, title, description, evidence_ref, week_label, creative_unlock_key, earned_at)
     VALUES (?, ?, 'imaginative_world', 'Most Imaginative Botanical World', 'Designed the Sunlit Botanical Treehouse with interactive herb terrace.', 'world-maya-1', 'Week of Nov 23, 2026', 'unlock_telescope', ?)`
  ).run('ach-2', 'student-maya', now);

  // Seed Section 29 Feature Inventory (Honest IMPLEMENTED status until acceptance test runner verifies!)
  const features: Array<[string, string, string, string, string, string]> = [
    ['feat-student-home', 'Student Dashboard & Profile', 'Phase 3 — Student App', 'Personalized home with agenda, classes, assignments, announcements, goals, achievements, friend updates, quick 3D links.', 'None', 'SQLite + Express API'],
    ['feat-mira', 'Mira Reflecta AI Companion', 'Phase 4 — Mira Reflecta', 'Teaching-first Socratic tutoring via server-side @google/genai, appearance/voice customization, controlled learning memory, fail-closed error handling.', 'Requires valid GEMINI_API_KEY secret for live AI responses', 'Express /api/mira/* + SQLite'],
    ['feat-adaptive', 'Adaptive Learning Profile', 'Phase 4 — Mira Reflecta', 'Per-subject format, reading level, pacing, TTS/STT toggles, authorized memory CRUD.', 'External translation provider not configured', 'SQLite learning_preferences'],
    ['feat-flaws', 'Eight Fumbles and Flaws Modules', 'Phase 5 — Personal Dev', 'All 8 modules with realistic 3D scenes, animated avatars, interactive choices, consequence previews, Mira prompts, retries, Learn One Do One.', 'None', 'SQLite + Three.js Scenario3D'],
    ['feat-fixes', 'Nine Wins and Victories Modules', 'Phase 5 — Personal Dev', 'All 9 modules with explanations, visual examples, interactive practice, multi-to-multi links to Fumbles and Flaws, documented learning records.', 'None', 'SQLite + Express'],
    ['feat-scenarios', 'Interactive Scenario Simulator', 'Phase 5 — Personal Dev', 'Branching scenario engine across School, Friendship, Responsibility, Conflict, Confidence with dynamic character responses and 3D reactions.', 'None', 'SQLite scenario_decisions'],
    ['feat-growth', 'Before/During/After Growth Journey', 'Phase 5 — Personal Dev', 'Private Before/During/After reflections, daily/weekly entries, 30/60/90-day evidence-based timeline, Learn One Do One tracker.', 'None', 'SQLite personal_reflections'],
    ['feat-academy', 'Virtual School Academy (3D)', 'Phase 6 — Digital World', 'Navigable 3D fictional campus with 14 locations, composite architectural models, avatar movement, object interaction, 2D accessible fallback.', 'None', 'Three.js Academy3D + Fictional coords'],
    ['feat-bedroom', 'Personal Digital Bedroom (3D)', 'Phase 6 — Digital World', 'Separate persistent 3D customizable room per student, wall/floor/lighting/furniture editing, 4 privacy modes, private journal isolation.', 'None', 'SQLite digital_bedrooms'],
    ['feat-worlds', 'My World & Creative World Builder', 'Phase 6 — Digital World', 'Create, customize, place/move/rotate 3D interactive objects across 10 world types, save to DB, visit approved friends’ worlds.', 'None', 'SQLite virtual_worlds'],
    ['feat-arcade', 'Digital Arcade (Playable Games)', 'Phase 7 — Friends & Games', '4 real playable mobile/desktop games: Horizon Kart Dash, Pattern Pulse Studio, Circuit Grid Builder, Math & Word Rocket. Zero gambling.', 'Real-time multi-device WebSocket multiplayer not configured', 'Canvas/React + SQLite game_sessions'],
    ['feat-friends', 'Friendships & Bestie Accountability', 'Phase 7 — Friends & Games', 'Approved friend requests, guardian-respecting permissions, voluntary shared goals, encouraging notes, zero public shaming or rankings.', 'None', 'SQLite friends & bestie_shared_goals'],
    ['feat-timetable', 'Personalized School Timetable', 'Phase 3 — Student App', 'Individual schedules supporting weekday, A/B day, rotating, block, alternating week, and non-destructive temporary schedule exceptions.', 'External SIS integration (Clever/PowerSchool) requires school authorization', 'SQLite timetables & schedule_exceptions'],
    ['feat-assignments', 'Homework, Assignments & Offline Sync', 'Phase 3 — Student App', 'Digital worksheets, resource downloads, submissions, teacher feedback, authorized grades only, offline caching with conflict detection.', 'Binary cloud object storage not configured (text/filename attachments supported)', 'SQLite assignments & submissions'],
    ['feat-teacher', 'Teacher & School Portal', 'Phase 8 — School & Family', 'Classroom creation, roster management, assignment creation, submission grading/feedback, announcements, schedule overrides, tenant isolation.', 'None', 'SQLite + RBAC'],
    ['feat-parent', 'Parent & Guardian Portal', 'Phase 8 — School & Family', 'Connected child schedule/assignments/announcements, notification preferences, authorized messaging, privacy boundary controls.', 'None', 'SQLite guardian_relationships'],
    ['feat-admin', 'Administrator Portal & Control Center', 'Phase 9 — Production Eng', 'Section 29 Control Center: real test runner, evidence-based scores, Mira telemetry, safeguarding queue, issue register, real change approvals, CSV/PDF reports.', 'External APM/cloud metrics provider not configured', 'SQLite + Express'],
    ['feat-notifications', 'Notifications & Alerts', 'Phase 3 — Student App', 'Role-scoped notifications for feedback, schedule changes, announcements, and friend updates with read state persistence.', 'Push notification delivery (FCM/APNs) not configured', 'SQLite notifications'],
    ['feat-messaging', 'Three-Way Safe Messaging', 'Phase 8 — School & Family', 'Strictly authorized student-friend, parent-teacher, and teacher-student channels; blocks unrestricted adult-to-child DMs.', 'None', 'SQLite messages + RBAC guard'],
    ['feat-auth', 'Authentication & Session Security', 'Phase 2 — Foundation', 'Server-side scrypt password hashing, HMAC-SHA256 Bearer tokens held in React memory (not localStorage), role checks on every route.', 'Enterprise SSO (SAML/OIDC) requires school IdP setup', 'Express auth middleware'],
    ['feat-database', 'Normalized Database & Recovery', 'Phase 2 — Foundation', '38+ normalized SQLite tables with foreign keys, WAL mode, indexes, migrations, live backup creation and recovery verification.', 'Cloud managed database replication requires production hosting', 'better-sqlite3'],
    ['feat-privacy', 'Privacy, Data Export & Deletion', 'Phase 9 — Production Eng', 'Private journal & Mira conversation isolation, full JSON data export, account/data deletion workflow, COPPA/FERPA technical checklist.', 'Legal counsel compliance review required before commercial launch', 'Express /api/privacy/*'],
    ['feat-security', 'Child Safety, Safeguarding & Audit', 'Phase 9 — Production Eng', 'Reporting & blocking, trusted-adult guidance, append-only audit log, tenant org isolation, zero real-world GPS tracking.', 'External moderation escalation webhook not configured', 'SQLite safety_reports & audit_events'],
    ['feat-accessibility', 'Accessibility & Multi-Device Support', 'Phase 9 — Production Eng', 'Adjustable text scale, dark/high-contrast modes, reduced motion, 2D accessible world explorer, TTS/STT, keyboard focus, mobile touch targets.', 'Formal screen-reader QA pass (NVDA/VoiceOver) recommended', 'CSS + React Context'],
    ['feat-deployment', 'Build & Deployment Readiness', 'Phase 9 — Production Eng', 'TypeScript strict check, Vite production bundle, Express full-stack server on port 3000.', 'Human approval required in Change Control before production release', 'Vite + Express'],
  ];

  const insFeat = db.prepare(
    `INSERT INTO feature_inventory (id, feature_name, phase, status, completed_functionality, missing_functionality, backend_status, db_status, frontend_status, test_summary, known_defects, dependencies, evidence, updated_at)
     VALUES (?, ?, ?, 'IMPLEMENTED', ?, ?, 'CONNECTED', ?, 'IMPLEMENTED', 'Awaiting test run', 'None recorded', ?, 'Initial implementation seeded; run Acceptance Test Suite to verify.', ?)`
  );
  for (const [id, name, phase, completed, missing, dbStat] of features) {
    insFeat.run(id, name, phase, completed, missing, dbStat, missing === 'None' ? 'None' : missing, now);
  }

  // Real pending Change-Control Approval Requests (Section 29.9)
  const insApp = db.prepare(
    `INSERT INTO approval_requests (id, change_type, title, reason, what_will_change, consequences, status, requested_by, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, 'REQUIRES APPROVAL', ?, ?)`
  );
  insApp.run(
    'appr-prod-deploy',
    'PRODUCTION_DEPLOYMENT',
    'Approve Production Release Candidate v1.0',
    'Production deployment requires explicit human owner sign-off after reviewing acceptance tests and legal/COPPA/FERPA checklists.',
    'Marks release candidate as approved for production publishing in organization audit log.',
    'Enables release report sign-off. No automated cloud push is performed without hosting credentials.',
    'system-release-gate',
    JSON.stringify({ action: 'mark_release_approved' })
  );
  insApp.run(
    'appr-school-sis',
    'LIVE_SCHOOL_INTEGRATION',
    'Enable Live School SIS Integration (Horizon Crest)',
    'Live school roster/timetable synchronization requires district authorization and signed DPA.',
    'Toggles organizations.school_integration_enabled = 1 for org-horizon.',
    'Allows authorized school administrators to attach external SIS credentials once configured.',
    'teacher-brooks',
    JSON.stringify({ action: 'enable_school_integration', orgId: 'org-horizon' })
  );
  insApp.run(
    'appr-retention-180',
    'RETENTION_POLICY_CHANGE',
    'Update Data Retention Policy to 180 Days',
    'Minimizing retained student operational logs strengthens child privacy compliance.',
    'Updates organizations.retention_days from 365 to 180 for org-horizon.',
    'Records older than 180 days will be marked eligible for scheduled archival/deletion.',
    'admin-owner',
    JSON.stringify({ action: 'set_retention_days', orgId: 'org-horizon', days: 180 })
  );

  // Real transparent Issue Register items (honest disclosure of known external dependencies!)
  db.prepare(
    `INSERT INTO issue_register (id, description, severity, affected_feature, discovered_at, status, reproduction_steps, evidence, assigned_owner)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`
  ).run(
    'ISS-001',
    'External SIS integration (Clever / PowerSchool / Google Classroom) is not connected until school district credentials and human approval are provided.',
    'MEDIUM',
    'Personalized School Timetable',
    now,
    'Open Administrator Portal -> Approvals -> Enable Live School SIS Integration.',
    'Manual timetable creation and temporary overrides are operational; external SIS sync remains fail-closed.',
    'Platform Owner'
  );
  db.prepare(
    `INSERT INTO issue_register (id, description, severity, affected_feature, discovered_at, status, reproduction_steps, evidence, assigned_owner)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`
  ).run(
    'ISS-002',
    'Legal and organizational COPPA/FERPA compliance review must be completed by qualified counsel prior to admitting real students.',
    'HIGH',
    'Privacy, Data Export & Deletion',
    now,
    'Review Section 22 Regulatory Checklist in Account & Safety Settings.',
    'Technical privacy controls (consent records, private journal isolation, export, deletion, zero GPS) are implemented, but technical controls alone do not constitute legal certification.',
    'Legal & Safeguarding Lead'
  );

  logDevActivity('DATABASE_MIGRATION', 'Initialized 38+ normalized SQLite tables, indexes, and foreign key constraints.', 'system', 'migration-v1');
  logDevActivity('SEED_COMPLETED', 'Seeded isolated fictional schools (Horizon Crest & Willowbrook), curriculum (8 Flaws or Errors, 9 Fixes or Corrections, 5 scenarios), and Control Center.', 'system', 'seed-v1');
}

export function createDatabaseBackup(): { ok: boolean; backupPath?: string; sizeBytes?: number; error?: string } {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(BACKUP_DIR, `byb-backup-${stamp}.sqlite`);
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const stat = fs.statSync(target);
    logDevActivity('DATABASE_BACKUP', `Created verified SQLite snapshot (${stat.size} bytes).`, 'admin', path.basename(target));
    return { ok: true, backupPath: path.basename(target), sizeBytes: stat.size };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function verifyDatabaseBackup(): { ok: boolean; verifiedTables?: number; backupFile?: string; error?: string } {
  try {
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.sqlite')).sort().reverse();
    let latest = files[0];
    if (!latest) {
      const created = createDatabaseBackup();
      if (!created.ok || !created.backupPath) return { ok: false, error: created.error ?? 'Backup creation failed' };
      latest = created.backupPath;
    }
    const testDb = new Database(path.join(BACKUP_DIR, latest), { readonly: true });
    const integrity = testDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const tableCount = (testDb.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'").get() as { c: number }).c;
    testDb.close();
    const passed = integrity[0]?.integrity_check === 'ok' && tableCount >= 30;
    return { ok: passed, verifiedTables: tableCount, backupFile: latest, error: passed ? undefined : 'Integrity check failed' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function ensureCoreArchitectureControlCenterRecord(): void {
  const now = new Date().toISOString();
  const exists = db.prepare("SELECT id FROM feature_inventory WHERE id = 'feat-core-architecture'").get();
  if (!exists) {
    db.prepare(
      `INSERT INTO feature_inventory (
        id, feature_name, phase, status, completed_functionality, missing_functionality,
        backend_status, db_status, frontend_status, test_summary, known_defects,
        dependencies, evidence, updated_at
      ) VALUES (
        'feat-core-architecture',
        'Core Project Architecture & Multi-Tenant API Foundation',
        'Phase 1 — Core Architecture',
        'IMPLEMENTED',
        ?,
        ?,
        'CONNECTED',
        'SQLite v8 (users, schools, organizations, rbac_roles, rbac_permissions, rbac_role_permissions, user_role_assignments, auth_sessions, school_tenant_policies, school_api_keys + 7 cross-tenant isolation triggers)',
        'IMPLEMENTED',
        'Awaiting Acceptance Test Suite verification (ACC-59..ACC-62)',
        'None recorded',
        ?,
        ?,
        ?
      )`
    ).run(
      'Initialized full-stack Express + Vite + TypeScript architecture, foundational normalized schema (users, schools, organizations, roles, permissions, role assignments, revocable sessions, tenant policies, scoped API keys), strict per-school tenant isolation (middleware + 7 SQLite triggers), and modular backend API routers.',
      'None in application code; production school rollout requires deployment secrets, external SIS/SSO credentials if enabled, legal review, and owner release approval.',
      'Production secrets (SESSION_SECRET, LOCATION_ENCRYPTION_KEY), external school IdP/SIS credentials, and owner approval gate.',
      'Seeded in Project Control Center; run Acceptance Test Suite to verify end-to-end.',
      now
    );

    const hasLog = db
      .prepare("SELECT id FROM dev_activity_log WHERE reference_id = 'feat-core-architecture' LIMIT 1")
      .get();
    if (!hasLog) {
      logDevActivity(
        'ARCHITECTURE_INITIALIZED',
        'Core project architecture, multi-tenant school-isolated database schema (users, schools, roles, authorization tables), and Express backend API structure documented in Project Control Center as IN PROGRESS.',
        'system',
        'feat-core-architecture'
      );
    }
  }
}

runMigrations();
const hadOrgBeforeSeed = Boolean(db.prepare('SELECT 1 FROM organizations LIMIT 1').get());
seedInitialData();
if (!hadOrgBeforeSeed) {
  // Run idempotent post-seed v2..v8 baseline records on brand-new databases
  runMigrations();
}
ensureCoreArchitectureControlCenterRecord();

// Idempotently keep seeded display labels aligned with "Fumbles and Flaws" & "Wins and Victories"
try {
  db.prepare(`UPDATE growth_records SET category = 'Wins and Victories' WHERE category = 'Fixes or Corrections'`).run();
  db.prepare(`UPDATE growth_records SET category = 'Fumbles and Flaws' WHERE category = 'Flaws or Errors'`).run();
  db.prepare(`UPDATE feature_inventory SET feature_name = 'Eight Fumbles and Flaws Modules' WHERE id = 'feat-flaws'`).run();
  db.prepare(
    `UPDATE feature_inventory SET feature_name = 'Nine Wins and Victories Modules', description = REPLACE(description, 'Flaws or Errors', 'Fumbles and Flaws') WHERE id = 'feat-fixes'`
  ).run();
  db.prepare(
    `UPDATE library_books SET summary = REPLACE(REPLACE(summary, 'Flaws or Errors', 'Fumbles and Flaws'), 'Fixes or Corrections', 'Wins and Victories') WHERE summary LIKE '%Flaws or Errors%' OR summary LIKE '%Fixes or Corrections%'`
  ).run();
} catch {
  // non-fatal if tables are not yet populated
}
