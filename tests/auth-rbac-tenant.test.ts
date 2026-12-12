/**
 * BULLY YOUR BESTIE — CORE AUTH, RBAC, PRIVACY BOUNDARY & MULTI-TENANT ISOLATION TEST SUITE
 *
 * Verifies against a real isolated SQLite database and real Express HTTP server:
 * 1. Persistent revocable auth sessions (logout, logout-all, refresh rotation, role/disable invalidation)
 * 2. Database-backed RBAC permission enforcement across Student, Teacher, Parent, and Admin
 * 3. Strict private student journal & Mira Reflecta isolation (teachers, parents, admins & peers blocked)
 * 4. Strict parent-to-student verification (unrelated same-school & cross-school students blocked)
 * 5. Multi-tenant school isolation (API header spoof blocking, join-code onboarding, SQLite triggers)
 * 6. Scoped, SHA-256-hashed, revocable School API Keys & /api/v1/tenant/directory isolation
 * 7. Idempotent Migration v8 behavior
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-rbac-test-'));
const tempDbPath = path.join(tempDir, 'byb-rbac.sqlite');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = path.join(tempDir, 'backups');
process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
process.env.LOCATION_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.LOCATION_ENCRYPTION_KEY_VERSION = 'v1';

const { db, applyMigrationV8 } = await import('../src/server/db.ts');
const {
  hashPassword,
  verifyPassword,
  issueSessionForUser,
  requireAuth,
} = await import('../src/server/auth.ts');
const {
  requirePermission,
  requirePrivateStudentDataAccess,
  requireTenantContext,
} = await import('../src/server/rbac.ts');
const { createTenantAuthRouter } = await import('../src/server/tenantAuthRoutes.ts');
const { verifyTamperEvidentAuditChain } = await import('../src/server/safetySecurity.ts');

let server: http.Server;
let baseUrl = '';

async function reqJson<T = any>(
  method: string,
  routePath: string,
  opts: { token?: string; apiKey?: string; headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.apiKey) headers['X-API-Key'] = opts.apiKey;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

function loginAs(userId: string): { token: string; jti: string } {
  const user = db
    .prepare('SELECT id, email, role, school_id, org_id FROM users WHERE id = ?')
    .get(userId) as { id: string; email: string; role: 'student' | 'teacher' | 'parent' | 'admin'; school_id: string; org_id: string };
  assert.ok(user, `Expected seeded user ${userId} to exist`);
  const session = issueSessionForUser({
    id: user.id,
    email: user.email,
    role: user.role,
    schoolId: user.school_id,
    orgId: user.org_id,
  });
  return { token: session.token, jti: session.jti };
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(createTenantAuthRouter());

  // Mount representative protected routes mirroring server.ts to test end-to-end RBAC & privacy walls
  app.post('/api/auth/register', (req, res) => {
    const { email, password, displayName, role, schoolJoinCode, guardianEmail, guardianConsent } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || typeof displayName !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Invalid input' });
      return;
    }
    if (role === 'admin') {
      res.status(403).json({ error: 'Administrator accounts cannot be self-registered.' });
      return;
    }
    const safeRole: 'student' | 'teacher' | 'parent' = role === 'teacher' || role === 'parent' ? role : 'student';
    if (safeRole === 'student' && !guardianConsent) {
      res.status(400).json({ error: 'Guardian consent required' });
      return;
    }
    let targetSchoolId = 'school-horizon';
    let targetOrgId = 'org-horizon';
    if (typeof schoolJoinCode === 'string' && schoolJoinCode.trim()) {
      const policy = db
        .prepare('SELECT school_id, org_id FROM school_tenant_policies WHERE upper(join_code) = upper(?)')
        .get(schoolJoinCode.trim()) as { school_id: string; org_id: string } | undefined;
      if (!policy) {
        res.status(404).json({ error: 'Invalid school join code.' });
        return;
      }
      targetSchoolId = policy.school_id;
      targetOrgId = policy.org_id;
    }
    const id = `${safeRole}-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(id, targetOrgId, targetSchoolId, email.trim().toLowerCase(), hashPassword(password), displayName.trim(), safeRole, now);
    db.prepare(
      `INSERT OR IGNORE INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 'self-registration', 1, ?)`
    ).run(`ura-${id}-${safeRole}`, id, targetSchoolId, targetOrgId, safeRole, now);

    let guardianLinked = false;
    if (safeRole === 'student' && typeof guardianEmail === 'string' && guardianEmail.trim()) {
      const gUser = db
        .prepare("SELECT id FROM users WHERE lower(email) = lower(?) AND role = 'parent' AND school_id = ? AND is_active = 1")
        .get(guardianEmail.trim(), targetSchoolId) as { id: string } | undefined;
      if (gUser) {
        db.prepare(
          `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, created_at)
           VALUES (?, ?, ?, 'Guardian', 1, ?)`
        ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, gUser.id, id, now);
        guardianLinked = true;
      }
    }
    const session = issueSessionForUser({
      id,
      email: email.trim().toLowerCase(),
      role: safeRole,
      schoolId: targetSchoolId,
      orgId: targetOrgId,
    });
    res.status(201).json({ token: session.token, userId: id, schoolId: targetSchoolId, orgId: targetOrgId, guardianLinked });
  });

  app.get(
    '/api/personal-dev/state',
    requireAuth,
    requireTenantContext(),
    requirePrivateStudentDataAccess(),
    requirePermission('student:dashboard'),
    (req: any, res) => {
      const reflections = db.prepare('SELECT * FROM personal_reflections WHERE student_id = ?').all(req.user.sub);
      res.json({ studentId: req.user.sub, reflections });
    }
  );

  app.get(
    '/api/mira/state',
    requireAuth,
    requireTenantContext(),
    requirePrivateStudentDataAccess(),
    requirePermission('student:mira'),
    (req: any, res) => {
      res.json({ studentId: req.user.sub, private: true });
    }
  );

  app.get(
    '/api/teacher/dashboard',
    requireAuth,
    requireTenantContext(),
    requirePermission('teacher:classrooms'),
    (req: any, res) => {
      const classrooms = db.prepare('SELECT id, school_id, name FROM classrooms WHERE school_id = ?').all(req.tenant.schoolId);
      res.json({ schoolId: req.tenant.schoolId, classrooms });
    }
  );

  app.get(
    '/api/parent/dashboard',
    requireAuth,
    requireTenantContext(),
    requirePermission('parent:linked_students'),
    (req: any, res) => {
      const links = db
        .prepare(
          `SELECT gr.student_id, u.display_name, u.school_id
           FROM guardian_relationships gr
           JOIN users u ON u.id = gr.student_id
           WHERE gr.guardian_id = ? AND gr.consent_verified = 1 AND u.school_id = ? AND u.is_active = 1`
        )
        .all(req.user.sub, req.tenant.schoolId);
      res.json({ children: links });
    }
  );

  server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Set known password hash for admin-owner in isolated test DB so step-up tests work deterministically
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword('AdminStepUp2026!'), 'admin-owner');
  assert.equal(verifyPassword('AdminStepUp2026!', (db.prepare("SELECT password_hash FROM users WHERE id = 'admin-owner'").get() as any).password_hash), true);
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Suite 1 — Persistent Auth Sessions & Immediate Revocation', () => {
  test('1.1 Issued session is stored hashed (never plaintext) and revoked immediately on /api/auth/logout', async () => {
    const { token, jti } = loginAs('student-maya');

    // Verify DB stores hash, not raw token
    const row = db.prepare('SELECT token_hash, revoked_at FROM auth_sessions WHERE jti = ?').get(jti) as any;
    assert.ok(row);
    assert.notEqual(row.token_hash, token);
    assert.equal(row.revoked_at, null);

    // Valid before logout
    const beforeLogout = await reqJson('GET', '/api/auth/permissions', { token });
    assert.equal(beforeLogout.status, 200);
    assert.equal(beforeLogout.data.role, 'student');

    // Logout revokes immediately
    const logoutRes = await reqJson('POST', '/api/auth/logout', { token });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.data.revoked, true);

    // Reusing logged-out token fails with 401
    const afterLogout = await reqJson('GET', '/api/auth/permissions', { token });
    assert.equal(afterLogout.status, 401);
  });

  test('1.2 /api/auth/refresh rotates token and immediately invalidates the old token; /api/auth/logout-all revokes all sessions', async () => {
    const s1 = loginAs('teacher-brooks');
    const s2 = loginAs('teacher-brooks');

    const refreshed = await reqJson<{ token: string; jti: string }>('POST', '/api/auth/refresh', { token: s1.token });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.data.token && refreshed.data.token !== s1.token);

    // Old s1 token must be rejected
    const oldUse = await reqJson('GET', '/api/auth/sessions', { token: s1.token });
    assert.equal(oldUse.status, 401);

    // New token works and lists sessions without exposing token_hash
    const sessList = await reqJson<{ sessions: any[] }>('GET', '/api/auth/sessions', { token: refreshed.data.token });
    assert.equal(sessList.status, 200);
    assert.ok(sessList.data.sessions.length >= 2);
    assert.equal('token_hash' in sessList.data.sessions[0], false);

    // Logout-all revokes both refreshed token and s2
    const logoutAll = await reqJson('POST', '/api/auth/logout-all', { token: refreshed.data.token });
    assert.equal(logoutAll.status, 200);
    assert.ok(logoutAll.data.revokedCount >= 2);

    assert.equal((await reqJson('GET', '/api/auth/permissions', { token: refreshed.data.token })).status, 401);
    assert.equal((await reqJson('GET', '/api/auth/permissions', { token: s2.token })).status, 401);
  });

  test('1.3 Admin deactivating a user or changing their role immediately revokes active sessions', async () => {
    const admin = loginAs('admin-owner');
    const leo = loginAs('student-leo');

    assert.equal((await reqJson('GET', '/api/auth/permissions', { token: leo.token })).status, 200);

    // Disable student-leo with admin step-up password
    const disableRes = await reqJson('PATCH', '/api/rbac/users/student-leo/status', {
      token: admin.token,
      body: { isActive: false, reason: 'Testing immediate revocation', password: 'AdminStepUp2026!' },
    });
    assert.equal(disableRes.status, 200);
    assert.ok(disableRes.data.revokedSessions >= 1);

    // Leo's token immediately returns 401
    assert.equal((await reqJson('GET', '/api/auth/permissions', { token: leo.token })).status, 401);

    // Re-activate student-leo cleanly
    const reactivateRes = await reqJson('PATCH', '/api/rbac/users/student-leo/status', {
      token: admin.token,
      body: { isActive: true, reason: 'Restore test fixture', password: 'AdminStepUp2026!' },
    });
    assert.equal(reactivateRes.status, 200);
  });
});

describe('Suite 2 — RBAC Matrix & Role-Specific Permission Enforcement', () => {
  test('2.1 Self-registration as admin is blocked (403); each role receives least-privilege permissions', async () => {
    const regAdmin = await reqJson('POST', '/api/auth/register', {
      body: {
        email: 'fakeadmin@horizon.edu',
        password: 'Password123!',
        displayName: 'Unauthorized Admin',
        role: 'admin',
      },
    });
    assert.equal(regAdmin.status, 403);

    const student = loginAs('student-maya');
    const teacher = loginAs('teacher-brooks');
    const parent = loginAs('parent-david');
    const admin = loginAs('admin-owner');

    // Cross-role endpoint blocks
    assert.equal((await reqJson('GET', '/api/teacher/dashboard', { token: student.token })).status, 403);
    assert.equal((await reqJson('GET', '/api/parent/dashboard', { token: student.token })).status, 403);
    assert.equal((await reqJson('GET', '/api/rbac/matrix', { token: student.token })).status, 403);

    assert.equal((await reqJson('GET', '/api/rbac/matrix', { token: teacher.token })).status, 403);
    assert.equal((await reqJson('GET', '/api/tenants/schools', { token: teacher.token })).status, 403);
    assert.equal((await reqJson('GET', '/api/parent/dashboard', { token: teacher.token })).status, 403);

    assert.equal((await reqJson('GET', '/api/teacher/dashboard', { token: parent.token })).status, 403);
    assert.equal((await reqJson('GET', '/api/rbac/matrix', { token: parent.token })).status, 403);

    // Admin matrix succeeds and includes all 6 streamlined roles
    const matrixRes = await reqJson<{ roles: any[] }>('GET', '/api/rbac/matrix', { token: admin.token });
    assert.equal(matrixRes.status, 200);
    assert.deepEqual(
      matrixRes.data.roles.map((r) => r.roleKey).sort(),
      ['admin', 'guest', 'parent', 'school', 'student', 'teacher']
    );
  });
});

describe('Suite 3 — Strict Privacy Boundaries (Private Journals & Unrelated Students)', () => {
  test('3.1 Teachers, Parents, and Admins are strictly blocked (403) from private student journals & Mira chats', async () => {
    const teacher = loginAs('teacher-brooks');
    const parent = loginAs('parent-david');
    const admin = loginAs('admin-owner');
    const maya = loginAs('student-maya');

    // Non-student roles blocked from private student journal/reflection state & Mira
    for (const actor of [teacher, parent, admin]) {
      const refRes = await reqJson('GET', '/api/personal-dev/state', { token: actor.token });
      assert.equal(refRes.status, 403);
      const miraRes = await reqJson('GET', '/api/mira/state', { token: actor.token });
      assert.equal(miraRes.status, 403);
    }

    // Student Maya can access her own private reflections
    const mayaOwn = await reqJson('GET', '/api/personal-dev/state', { token: maya.token });
    assert.equal(mayaOwn.status, 200);
    assert.equal(mayaOwn.data.studentId, 'student-maya');

    // Student Maya attempting to pass another student's studentId query param is blocked (403)
    const mayaOther = await reqJson('GET', '/api/personal-dev/state?studentId=student-leo', { token: maya.token });
    assert.equal(mayaOther.status, 403);

    // Tamper-evident audit recorded the denied privacy attempts and hash chain remains valid
    const deniedCount = (
      db.prepare("SELECT COUNT(*) as c FROM tamper_evident_audit WHERE action = 'PRIVATE_STUDENT_DATA_DENIED'").get() as any
    ).c;
    assert.ok(deniedCount >= 7);
    assert.equal(verifyTamperEvidentAuditChain().valid, true);
  });

  test('3.2 Parents can access ONLY verified linked children and are blocked (403) from unrelated students', async () => {
    const david = loginAs('parent-david');

    // Linked child Maya succeeds
    const mayaOverview = await reqJson('GET', '/api/parent/students/student-maya/overview', { token: david.token });
    assert.equal(mayaOverview.status, 200);
    assert.equal(mayaOverview.data.student.id, 'student-maya');

    // Unrelated same-school student Leo is blocked (403)
    const leoOverview = await reqJson('GET', '/api/parent/students/student-leo/overview', { token: david.token });
    assert.equal(leoOverview.status, 403);

    // Unrelated cross-school student Sam is blocked (403)
    const samOverview = await reqJson('GET', '/api/parent/students/student-sam/overview', { token: david.token });
    assert.equal(samOverview.status, 403);

    // Parent dashboard returns ONLY verified linked children in same school
    const dash = await reqJson<{ children: any[] }>('GET', '/api/parent/dashboard', { token: david.token });
    assert.equal(dash.status, 200);
    assert.deepEqual(
      dash.data.children.map((c) => c.student_id),
      ['student-maya']
    );

    const auditCount = (
      db.prepare("SELECT COUNT(*) as c FROM tamper_evident_audit WHERE action = 'UNRELATED_STUDENT_ACCESS_DENIED'").get() as any
    ).c;
    assert.ok(auditCount >= 2);
  });
});

describe('Suite 4 — Multi-Tenant School Isolation (API & SQLite Triggers)', () => {
  test('4.1 Spoofed X-School-Id / X-Tenant-Id headers are rejected (403) and audited', async () => {
    const teacher = loginAs('teacher-brooks');
    const spoofed = await reqJson('GET', '/api/teacher/dashboard', {
      token: teacher.token,
      headers: { 'X-School-Id': 'school-willow' },
    });
    assert.equal(spoofed.status, 403);

    const spoofed2 = await reqJson('GET', '/api/tenants/current', {
      token: teacher.token,
      headers: { 'X-Tenant-Id': 'school-willow' },
    });
    assert.equal(spoofed2.status, 403);

    const spoofAudits = (
      db.prepare("SELECT COUNT(*) as c FROM tamper_evident_audit WHERE action = 'TENANT_SPOOF_BLOCKED'").get() as any
    ).c;
    assert.ok(spoofAudits >= 2);
  });

  test('4.2 Horizon Crest Admin cannot list or mutate Willowbrook users; new tenant join-code isolates registration', async () => {
    const admin = loginAs('admin-owner');

    // /api/rbac/users strictly returns Horizon Crest users only (never student-sam from school-willow)
    const usersRes = await reqJson<{ users: any[] }>('GET', '/api/rbac/users', { token: admin.token });
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.data.users.every((u) => u.schoolId === 'school-horizon'));
    assert.equal(
      usersRes.data.users.some((u) => u.id === 'student-sam'),
      false
    );

    // Attempting to mutate Willowbrook user student-sam fails with 403
    const crossMutate = await reqJson('PATCH', '/api/rbac/users/student-sam/role', {
      token: admin.token,
      body: { role: 'teacher', password: 'AdminStepUp2026!' },
    });
    assert.equal(crossMutate.status, 403);

    // Provision a brand-new isolated school tenant: Cedar Creek Academy
    const prov = await reqJson('POST', '/api/tenants/schools', {
      token: admin.token,
      body: {
        schoolName: 'Cedar Creek Academy',
        orgName: 'Cedar Creek District',
        tenantSlug: 'cedar-creek',
        joinCode: 'CEDAR-2026',
        sessionTtlHours: 8,
        password: 'AdminStepUp2026!',
      },
    });
    assert.equal(prov.status, 201);
    const cedarSchoolId = prov.data.tenant.schoolId;
    assert.ok(cedarSchoolId.startsWith('school-cedar-creek'));

    // Invalid join code is rejected (404)
    const badJoin = await reqJson('POST', '/api/auth/register', {
      body: {
        email: 'badjoin@cedar.edu',
        password: 'Password123!',
        displayName: 'Bad Join',
        role: 'student',
        schoolJoinCode: 'DOES-NOT-EXIST',
        guardianConsent: true,
      },
    });
    assert.equal(badJoin.status, 404);

    // Registering with CEDAR-2026 places student strictly in Cedar Creek and ignores Horizon guardianEmail
    const regCedar = await reqJson('POST', '/api/auth/register', {
      body: {
        email: 'nina@cedarcreek.edu',
        password: 'Password123!',
        displayName: 'Nina Cedar',
        role: 'student',
        schoolJoinCode: 'CEDAR-2026',
        guardianEmail: 'dlin@family.local', // parent-david is in school-horizon -> MUST NOT link!
        guardianConsent: true,
      },
    });
    assert.equal(regCedar.status, 201);
    assert.equal(regCedar.data.schoolId, cedarSchoolId);
    assert.equal(regCedar.data.guardianLinked, false);
  });

  test('4.3 SQLite triggers abort cross-school enrollments, classrooms, guardian links, assignments, and role assignments', () => {
    const now = new Date().toISOString();

    // 1. Cross-school enrollment (Willowbrook student-sam into Horizon classroom class-math-5a)
    assert.throws(
      () =>
        db
          .prepare('INSERT INTO enrollments (id, classroom_id, student_id, enrolled_at) VALUES (?, ?, ?, ?)')
          .run('enr-xtenant', 'class-math-5a', 'student-sam', now),
      /Multi-tenant school isolation violation/
    );

    // 2. Cross-school classroom teacher binding (Horizon teacher-brooks in Willowbrook school-willow)
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO classrooms (id, school_id, teacher_id, name, subject, room_code, academy_zone, description, materials_json, created_at)
             VALUES (?, 'school-willow', 'teacher-brooks', 'Rogue Class', 'Math', 'W-101', 'East Wing', 'Cross-school test', '[]', ?)`
          )
          .run('cls-xtenant', now),
      /Multi-tenant school isolation violation/
    );

    // 3. Cross-school guardian link (Horizon parent-david linked to Willowbrook student-sam)
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, created_at)
             VALUES (?, 'parent-david', 'student-sam', 'Guardian', 1, ?)`
          )
          .run('gr-xtenant', now),
      /Multi-tenant school isolation violation/
    );

    // 4. Cross-school assignment (Horizon classroom assigned under school-willow)
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO assignments (id, classroom_id, school_id, teacher_id, title, instructions, subject, due_date, created_at)
             VALUES (?, 'class-math-5a', 'school-willow', 'teacher-brooks', 'Rogue Asg', 'None', 'Math', '2026-12-31', ?)`
          )
          .run('asg-xtenant', now),
      /Multi-tenant school isolation violation/
    );

    // 5. Cross-school role assignment (Horizon user assigned under school-willow)
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO user_role_assignments (id, user_id, school_id, org_id, role_key, is_active, created_at)
             VALUES (?, 'student-maya', 'school-willow', 'org-willow', 'student', 1, ?)`
          )
          .run('ura-xtenant', now),
      /Multi-tenant school isolation violation/
    );
  });
});

describe('Suite 5 — Scoped School API Keys & Integration Endpoint Isolation', () => {
  test('5.1 Scoped API key is hashed at rest, returns only its school directory, enforces scopes, blocks spoofed headers, and revokes cleanly', async () => {
    const admin = loginAs('admin-owner');

    // Issue read-scoped API key for school-horizon
    const issueRes = await reqJson('POST', '/api/rbac/api-keys', {
      token: admin.token,
      body: {
        name: 'Horizon SIS Directory Connector',
        scopes: ['tenant:api_read'],
        expiresInDays: 30,
        password: 'AdminStepUp2026!',
      },
    });
    assert.equal(issueRes.status, 201);
    const rawKey: string = issueRes.data.apiKey;
    const keyId: string = issueRes.data.id;
    assert.ok(rawKey.startsWith('byb_sk_'));

    // Confirm raw plaintext key is NOT persisted in DB
    const dbKey = db.prepare('SELECT key_hash FROM school_api_keys WHERE id = ?').get(keyId) as { key_hash: string };
    assert.ok(dbKey && dbKey.key_hash !== rawKey);

    // Valid API key accesses /api/v1/tenant/directory -> returns strictly school-horizon
    const dirRes = await reqJson('GET', '/api/v1/tenant/directory', { apiKey: rawKey });
    assert.equal(dirRes.status, 200);
    assert.equal(dirRes.data.tenant.schoolId, 'school-horizon');
    assert.ok(dirRes.data.classrooms.every((c: any) => c.school_id === 'school-horizon'));

    // Spoofed X-School-Id with API key -> 403
    const spoofKeyRes = await reqJson('GET', '/api/v1/tenant/directory', {
      apiKey: rawKey,
      headers: { 'X-School-Id': 'school-willow' },
    });
    assert.equal(spoofKeyRes.status, 403);

    // Issue key WITHOUT tenant:api_read scope -> 403 on directory endpoint
    const limitedKeyRes = await reqJson('POST', '/api/rbac/api-keys', {
      token: admin.token,
      body: {
        name: 'Audit Only Key',
        scopes: ['admin:audit_read'],
        password: 'AdminStepUp2026!',
      },
    });
    assert.equal(limitedKeyRes.status, 201);
    const missingScopeRes = await reqJson('GET', '/api/v1/tenant/directory', { apiKey: limitedKeyRes.data.apiKey });
    assert.equal(missingScopeRes.status, 403);

    // Revoke primary API key -> immediately returns 401
    const revokeRes = await reqJson('POST', `/api/rbac/api-keys/${keyId}/revoke`, { token: admin.token });
    assert.equal(revokeRes.status, 200);
    const afterRevoke = await reqJson('GET', '/api/v1/tenant/directory', { apiKey: rawKey });
    assert.equal(afterRevoke.status, 401);
  });
});

describe('Suite 6 — Migration v8 Idempotency & Audit Integrity', () => {
  test('6.1 Re-running applyMigrationV8() is strictly idempotent and tamper-evident audit chain remains valid', () => {
    const beforeUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any).c;
    applyMigrationV8(db);
    const afterUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any).c;
    assert.equal(afterUsers, beforeUsers);

    const mig8 = db.prepare('SELECT version, name FROM schema_migrations WHERE version = 8').get() as any;
    assert.equal(mig8?.version, 8);

    const tenantTriggers = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%tenant_isolation%'")
      .all() as Array<{ name: string }>;
    assert.equal(tenantTriggers.length, 7);

    const chain = verifyTamperEvidentAuditChain();
    assert.equal(chain.valid, true);
  });
});
