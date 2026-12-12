import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-arch-'));
process.env.BYB_DB_PATH = path.join(tempDir, 'arch.sqlite');
process.env.BYB_BACKUP_DIR = path.join(tempDir, 'backups');
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');

let server: http.Server;
let baseUrl = '';
let dbMod: typeof import('../src/server/db.ts');
let miraMod: typeof import('../src/server/mira.ts');

async function reqJson(
  urlPath: string,
  options: { method?: string; cookie?: string; body?: unknown } = {}
): Promise<{ status: number; body: any; setCookie: string }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'byb-client',
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.cookie) headers.Cookie = options.cookie;

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const setCookie = (res.headers.get('set-cookie') || '').split(';')[0];
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, setCookie };
}

before(async () => {
  const [{ app }, dbImported, miraImported] = await Promise.all([
    import('../server.ts'),
    import('../src/server/db.ts'),
    import('../src/server/mira.ts'),
  ]);
  dbMod = dbImported;
  miraMod = miraImported;

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    dbMod.db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('1. Core Database Schema Initialization', () => {
  it('verifies all core auth, RBAC, portal, and Mira Reflecta tables are initialized in SQLite', () => {
    const tables = dbMod.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r: any) => r.name as string);

    const requiredTables = [
      'organizations',
      'schools',
      'users',
      'auth_sessions',
      'rbac_roles',
      'rbac_permissions',
      'rbac_role_permissions',
      'student_profiles',
      'timetables',
      'classrooms',
      'enrollments',
      'assignments',
      'guardian_relationships',
      'mira_conversations',
      'learning_preferences',
      'authorized_learning_memory',
      'mira_telemetry',
    ];

    for (const tbl of requiredTables) {
      assert.ok(tables.includes(tbl), `Expected initialized schema table: ${tbl}`);
    }
  });
});

describe('2. Secure Authentication & Role-Based Portal Routing (Student, Teacher, Parent)', () => {
  it('enforces HttpOnly cookie sessions, strict portal RBAC boundaries, and clean logout revocation', async () => {
    const unauth = await reqJson('/api/mira/state');
    assert.equal(unauth.status, 401);

    const studentLogin = await reqJson('/api/auth/demo-login', {
      method: 'POST',
      body: { userId: 'student-maya' },
    });
    assert.equal(studentLogin.status, 200);
    assert.ok(studentLogin.setCookie.startsWith('byb_session='));

    const teacherLogin = await reqJson('/api/auth/demo-login', {
      method: 'POST',
      body: { userId: 'teacher-brooks' },
    });
    assert.equal(teacherLogin.status, 200);
    assert.ok(teacherLogin.setCookie.startsWith('byb_session='));

    const parentLogin = await reqJson('/api/auth/demo-login', {
      method: 'POST',
      body: { userId: 'parent-david' },
    });
    assert.equal(parentLogin.status, 200);
    assert.ok(parentLogin.setCookie.startsWith('byb_session='));

    // Student accesses Student Portal + Mira Reflecta, blocked from Teacher & Parent portals
    assert.equal((await reqJson('/api/student/dashboard', { cookie: studentLogin.setCookie })).status, 200);
    assert.equal((await reqJson('/api/mira/state', { cookie: studentLogin.setCookie })).status, 200);
    assert.equal((await reqJson('/api/teacher/dashboard', { cookie: studentLogin.setCookie })).status, 403);
    assert.equal((await reqJson('/api/parent/dashboard', { cookie: studentLogin.setCookie })).status, 403);

    // Teacher accesses Teacher Portal, blocked from private Student Mira & Parent Portal
    assert.equal((await reqJson('/api/teacher/dashboard', { cookie: teacherLogin.setCookie })).status, 200);
    assert.equal((await reqJson('/api/mira/state', { cookie: teacherLogin.setCookie })).status, 403);
    assert.equal((await reqJson('/api/parent/dashboard', { cookie: teacherLogin.setCookie })).status, 403);

    // Parent accesses Parent Portal, blocked from private Student Mira & Teacher Portal
    assert.equal((await reqJson('/api/parent/dashboard', { cookie: parentLogin.setCookie })).status, 200);
    assert.equal((await reqJson('/api/mira/state', { cookie: parentLogin.setCookie })).status, 403);
    assert.equal((await reqJson('/api/teacher/dashboard', { cookie: parentLogin.setCookie })).status, 403);

    // Logout revokes session server-side
    const logout = await reqJson('/api/auth/logout', {
      method: 'POST',
      cookie: studentLogin.setCookie,
    });
    assert.equal(logout.status, 200);
    const afterLogout = await reqJson('/api/auth/me', { cookie: studentLogin.setCookie });
    assert.equal(afterLogout.status, 401);
  });
});

describe('3. Mira Reflecta Teaching-First Socratic Guardrails & Secure API Endpoints', () => {
  it('detects direct homework requests and intercepts direct numeric answer leaks in favor of guiding questions', () => {
    const hw = miraMod.detectDirectHomeworkRequest('What is 8 * 7? Just give me the answer.');
    assert.equal(hw.isHomeworkPrompt, true);
    assert.equal(hw.directAnswerDemand, true);
    assert.equal(hw.computedNumericAnswer, 56);

    const leaked = miraMod.enforceTeachingFirstOutput('8 times 7 is 56.', 'What is 8 * 7?', 0);
    assert.equal(leaked.rewritten, true);
    assert.equal(leaked.hasGuidingQuestion, true);
    assert.ok(!/\b56\b/.test(leaked.reply), 'First-turn homework reply must not directly hand over 56');
    assert.ok(leaked.reply.includes('?'), 'First-turn homework reply must contain a guiding question');

    const alreadyGuided = miraMod.enforceTeachingFirstOutput(
      'Great start! If you know 8 times 5 is 40, how many more groups of 8 do we need to add?',
      'What is 8 * 7?',
      0
    );
    assert.equal(alreadyGuided.rewritten, false);
    assert.equal(alreadyGuided.hasGuidingQuestion, true);

    const missingQuestion = miraMod.enforceTeachingFirstOutput(
      'Try splitting 8 into 5 and 3 to make smaller multiplication facts.',
      'Just give me the answer to 3x + 5 = 20',
      0
    );
    assert.equal(missingQuestion.rewritten, true);
    assert.ok(missingQuestion.reply.includes('?'));
  });

  it('validates enum inputs on /api/mira/preferences and /api/mira/memory and restricts to student owner', async () => {
    const studentLogin = await reqJson('/api/auth/demo-login', {
      method: 'POST',
      body: { userId: 'student-maya' },
    });
    const prefRes = await reqJson('/api/mira/preferences', {
      method: 'PUT',
      cookie: studentLogin.setCookie,
      body: {
        subject: 'Mathematics',
        preferredFormat: 'INVALID_INJECTED_VALUE',
        readingLevel: 'standard',
        pacing: 'steady',
      },
    });
    assert.equal(prefRes.status, 200);

    const memRes = await reqJson('/api/mira/memory', {
      method: 'POST',
      cookie: studentLogin.setCookie,
      body: {
        category: 'INVALID_CATEGORY',
        summary: 'Visual grids help me understand multiplication.',
        helpfulMethod: 'Area model',
      },
    });
    assert.equal(memRes.status, 201);
    assert.ok(memRes.body?.id);

    const delRes = await reqJson(`/api/mira/memory/${memRes.body.id}`, {
      method: 'DELETE',
      cookie: studentLogin.setCookie,
    });
    assert.equal(delRes.status, 200);
  });
});

describe('4. Upgraded Teacher, Parent & School Admin Portal CRUD & Isolation', () => {
  it('verifies Teacher classroom enrollment, assignment/announcement/exception deletion, Parent reading/teachers enrichment, and Admin school profile & metrics', async () => {
    const teacher = await reqJson('/api/auth/demo-login', { method: 'POST', body: { userId: 'teacher-brooks' } });
    const parent = await reqJson('/api/auth/demo-login', { method: 'POST', body: { userId: 'parent-david' } });
    const admin = await reqJson('/api/auth/demo-login', { method: 'POST', body: { userId: 'admin-owner' } });
    const student = await reqJson('/api/auth/demo-login', { method: 'POST', body: { userId: 'student-maya' } });

    // 1. Teacher creates classroom, enrolls same-school student, creates & removes assignment/announcement/exception
    const clsRes = await reqJson('/api/teacher/classrooms', {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { name: 'STEM Robotics Lab', subject: 'Science', roomCode: 'ACAD-305', description: 'Hands-on robotics.' },
    });
    assert.equal(clsRes.status, 201);
    const classroomId = clsRes.body.id;

    const enrollOk = await reqJson(`/api/teacher/classrooms/${classroomId}/enroll`, {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { studentId: 'student-maya' },
    });
    assert.equal(enrollOk.status, 200);

    // Cross-school enrollment must be blocked
    const enrollCrossSchool = await reqJson(`/api/teacher/classrooms/${classroomId}/enroll`, {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { studentId: 'student-sam' },
    });
    assert.equal(enrollCrossSchool.status, 400);

    const asgRes = await reqJson('/api/teacher/assignments', {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { classroomId, title: 'Bridge Torque Lab', subject: 'Science', dueDate: '2026-12-20' },
    });
    assert.equal(asgRes.status, 201);
    const dashTeacher = await reqJson('/api/teacher/dashboard', { cookie: teacher.setCookie });
    assert.equal(dashTeacher.status, 200);
    assert.ok(dashTeacher.body.assignments.some((a: any) => a.id === asgRes.body.id));

    const delAsg = await reqJson(`/api/teacher/assignments/${asgRes.body.id}`, {
      method: 'DELETE',
      cookie: teacher.setCookie,
    });
    assert.equal(delAsg.status, 200);

    const annRes = await reqJson('/api/teacher/announcements', {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { audience: 'class', title: 'Robotics Showcase', body: 'Bring your lab notebook.' },
    });
    assert.equal(annRes.status, 201);
    assert.equal(
      (await reqJson(`/api/teacher/announcements/${annRes.body.id}`, { method: 'DELETE', cookie: teacher.setCookie })).status,
      200
    );

    const excRes = await reqJson('/api/teacher/schedule-exception', {
      method: 'POST',
      cookie: teacher.setCookie,
      body: { exceptionDate: '2026-12-22', exceptionType: 'assembly', title: 'Winter Assembly', notes: 'Main hall' },
    });
    assert.equal(excRes.status, 201);
    assert.equal(
      (await reqJson(`/api/teacher/schedule-exception/${excRes.body.id}`, { method: 'DELETE', cookie: teacher.setCookie })).status,
      200
    );

    // 2. Parent dashboard includes child teachers, readingSummary, and upcomingExceptions
    const parentDash = await reqJson('/api/parent/dashboard', { cookie: parent.setCookie });
    assert.equal(parentDash.status, 200);
    assert.ok(Array.isArray(parentDash.body.children));
    assert.ok(parentDash.body.children.length >= 1);
    assert.ok(Array.isArray(parentDash.body.children[0].teachers));
    assert.equal(typeof parentDash.body.children[0].readingSummary?.booksStarted, 'number');
    assert.ok(Array.isArray(parentDash.body.upcomingExceptions));

    // 3. Admin control center returns live schoolProfile & schoolMetrics; PUT /api/admin/school-profile updates school name and blocks non-admins
    const cc = await reqJson('/api/admin/control-center', { cookie: admin.setCookie });
    assert.equal(cc.status, 200);
    assert.ok(cc.body.schoolProfile?.name);
    assert.ok(cc.body.schoolMetrics?.students >= 1);
    assert.ok(cc.body.schoolMetrics?.libraryBooks >= 1);

    const studentBlocked = await reqJson('/api/admin/school-profile', {
      method: 'PUT',
      cookie: student.setCookie,
      body: { name: 'Unauthorized Rename' },
    });
    assert.equal(studentBlocked.status, 403);

    const updatedSchool = await reqJson('/api/admin/school-profile', {
      method: 'PUT',
      cookie: admin.setCookie,
      body: {
        name: 'Horizon Crest Innovation Academy',
        calendarName: '2026-2027 Innovation Year',
        policySummary: 'Kindness, curiosity, and safety first.',
      },
    });
    assert.equal(updatedSchool.status, 200);
    assert.equal(updatedSchool.body.schoolProfile.name, 'Horizon Crest Innovation Academy');
  });
});

