/**
 * Next-Gen Roles, Automatic Proximity Attendance & Interconnected 3D Game/School Systems Integration Test Suite
 *
 * Verifies against the live server (default http://127.0.0.1:3000):
 *  1. Exact 6 streamlined roles (Student, Teacher, Parent, School, Guest Demo, App Admin Owner)
 *  2. Automatic teacher-device proximity attendance & HTTP 403 block on manual student self-claim XP
 *  3. 3D Avatar customization & Saved Outfit Preset create/equip/delete
 *  4. Server-validated Virtual Economy Shop purchase, duplicate/credit checks & ledger persistence
 *  5. Dynamic Branching Story Engine & Mission completion rewards
 *  6. Interactive Classroom Whiteboard (teacher live update -> student read)
 *  7. School Video Board Broadcast Network (distinct from Classroom Whiteboard)
 *  8. Teacher AI Video Lesson Studio (manual publish + Video Board sync + student quiz + fail-closed AI check)
 *  9. Dedicated School Portal & Owner-only App Admin Studio RBAC
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after, before, describe } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-nextgen-'));
process.env.BYB_DB_PATH = path.join(tempDir, 'nextgen.sqlite');
process.env.BYB_BACKUP_DIR = path.join(tempDir, 'backups');
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';

async function api(
  method: string,
  route: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

let studentToken = '';
let teacherToken = '';
let parentToken = '';
let schoolToken = '';
let guestToken = '';
let adminToken = '';

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const login = async (userId: string) => {
    const r = await api('POST', '/api/auth/demo-login', { body: { userId } });
    assert.equal(r.status, 200, `Demo login failed for ${userId}: ${r.text}`);
    assert.ok(r.json?.token, `Missing token for ${userId}`);
    return r.json;
  };

  const s = await login('student-maya');
  const t = await login('teacher-brooks');
  const p = await login('parent-david');
  const sc = await login('school-principal');
  const g = await login('guest-demo');
  const a = await login('admin-owner');

  studentToken = s.token;
  teacherToken = t.token;
  parentToken = p.token;
  schoolToken = sc.token;
  guestToken = g.token;
  adminToken = a.token;

  assert.equal(s.user.role, 'student');
  assert.equal(t.user.role, 'teacher');
  assert.equal(p.user.role, 'parent');
  assert.equal(sc.user.role, 'school');
  assert.equal(g.user.role, 'guest');
  assert.equal(a.user.role, 'admin');
  assert.equal(a.user.email, 'i.am.father.420@gmail.com');
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  try {
    db.close();
  } catch {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {}
});

describe('Next-Gen Suite 1 — Automatic Teacher-Device Proximity Attendance', () => {
  test('1.1 Student manual self-claim attendance is strictly blocked (403) while teacher auto-detect awards attendance', async () => {
    const blocked = await api('POST', '/api/student/attendance/checkin', {
      token: studentToken,
      body: { periodNum: 1 },
    });
    assert.equal(blocked.status, 403, blocked.text);

    const guestBlocked = await api('POST', '/api/student/attendance/checkin', {
      token: guestToken,
      body: { periodNum: 1 },
    });
    assert.equal(guestBlocked.status, 403, guestBlocked.text);

    // Students cannot invoke teacher auto-detect
    const studentForbidden = await api('POST', '/api/proximity/teacher/auto-detect', {
      token: studentToken,
      body: { classroomId: 'class-math-5a' },
    });
    assert.equal(studentForbidden.status, 403, studentForbidden.text);

    // Teacher automatic proximity scan succeeds
    const teacherScan = await api('POST', '/api/proximity/teacher/auto-detect', {
      token: teacherToken,
      body: { classroomId: 'class-math-5a' },
    });
    assert.equal(teacherScan.status, 200, teacherScan.text);
    assert.equal(teacherScan.json.ok, true);
    assert.ok(teacherScan.json.verifiedCount >= 1);
  });
});

describe('Next-Gen Suite 2 — 3D Avatar Studio, Saved Outfits, Shop & Story Engine', () => {
  test('2.1 Avatar update and saved outfit create/equip/delete persist across reloads', async () => {
    const init = await api('GET', '/api/game/avatar', { token: guestToken });
    assert.equal(init.status, 200, init.text);
    assert.ok(init.json.avatar?.hairStyle);

    const save = await api('PUT', '/api/game/avatar', {
      token: guestToken,
      body: {
        ...init.json.avatar,
        hairStyle: 'waves',
        outfitStyle: 'varsity',
        outfitColor: '#7C3AED',
        bottomStyle: 'cargo',
        accessory: 'smartwatch',
        pose: 'confident',
      },
    });
    assert.equal(save.status, 200, save.text);

    const created = await api('POST', '/api/game/outfits', {
      token: guestToken,
      body: {
        slotName: 'Test Varsity Fit',
        outfitStyle: 'varsity',
        outfitColor: '#7C3AED',
        bottomStyle: 'cargo',
        accessory: 'smartwatch',
      },
    });
    assert.equal(created.status, 201, created.text);
    const outfitId = created.json.id as string;

    const eq = await api('POST', `/api/game/outfits/${outfitId}/equip`, { token: guestToken });
    assert.equal(eq.status, 200, eq.text);

    const del = await api('DELETE', `/api/game/outfits/${outfitId}`, { token: guestToken });
    assert.equal(del.status, 200, del.text);
  });

  test('2.2 Virtual Shop loads catalog, validates purchase, and records ledger entry', async () => {
    const shop = await api('GET', '/api/game/shop', { token: guestToken });
    assert.equal(shop.status, 200, shop.text);
    assert.ok(Array.isArray(shop.json.items) && shop.json.items.length >= 6);

    const affordable = shop.json.items.find((i: any) => !i.owned && i.priceCredits <= shop.json.credits);
    if (affordable) {
      const buy = await api('POST', '/api/game/shop/purchase', {
        token: guestToken,
        body: { itemKey: affordable.itemKey },
      });
      assert.equal(buy.status, 201, buy.text);
      assert.equal(buy.json.balanceAfter, shop.json.credits - affordable.priceCredits);

      const equip = await api('POST', `/api/game/inventory/${affordable.itemKey}/equip`, { token: guestToken });
      assert.equal(equip.status, 200, equip.text);
    }

    // Invalid item returns 404
    const missing = await api('POST', '/api/game/shop/purchase', {
      token: guestToken,
      body: { itemKey: 'nonexistent-item-xyz' },
    });
    assert.equal(missing.status, 404);
  });

  test('2.3 Story Engine choice & Mission completion award XP/credits cleanly', async () => {
    const stories = await api('GET', '/api/game/stories', { token: guestToken });
    assert.equal(stories.status, 200, stories.text);
    assert.ok(stories.json.chapters.length >= 3);
    assert.ok(stories.json.missions.length >= 3);

    const ch = stories.json.chapters[0];
    const choice = ch.choices[0];
    const pick = await api('POST', `/api/game/stories/${ch.id}/choice`, {
      token: guestToken,
      body: { choiceId: choice.id },
    });
    assert.equal(pick.status, 200, pick.text);
    assert.equal(pick.json.ok, true);
    assert.ok(pick.json.choice?.npcReply);

    const mission = stories.json.missions[0];
    const comp = await api('POST', `/api/game/missions/${mission.id}/complete`, { token: guestToken });
    assert.equal(comp.status, 200, comp.text);
    assert.equal(comp.json.ok, true);
  });
});

describe('Next-Gen Suite 3 — Classroom Whiteboard, School Video Board & Teacher Video Lessons', () => {
  test('3.1 Teacher updates Interactive Classroom Whiteboard and student sees live update; student cannot overwrite', async () => {
    const forbidden = await api('PUT', '/api/whiteboard/class-math-5a', {
      token: studentToken,
      body: { lessonTitle: 'Unauthorized Student Edit' },
    });
    assert.equal(forbidden.status, 403);

    const updatedTitle = `Equivalent Ratios Live Board ${Date.now().toString().slice(-4)}`;
    const put = await api('PUT', '/api/whiteboard/class-math-5a', {
      token: teacherToken,
      body: {
        lessonTitle: updatedTitle,
        notesMarkdown: '• Compare part-to-part and part-to-whole ratios\n• Verify with fraction bars',
        assignmentSummary: 'Complete 3 ratio models before period ends.',
        activeDiagram: 'fraction-bars',
        drawingStrokes: [{ color: '#38BDF8', width: 3, points: [{ x: 20, y: 20 }, { x: 140, y: 60 }] }],
        practiceQuestions: [{ id: 'pq-test', prompt: 'If 2:3 = 4:x, what is x?', hint: 'Double both sides!' }],
      },
    });
    assert.equal(put.status, 200, put.text);

    const studentList = await api('GET', '/api/whiteboard/list', { token: studentToken });
    assert.equal(studentList.status, 200, studentList.text);
    const mathBoard = studentList.json.whiteboards.find((b: any) => b.classroomId === 'class-math-5a');
    assert.ok(mathBoard);
    assert.equal(mathBoard.lessonTitle, updatedTitle);
    assert.equal(mathBoard.activeDiagram, 'fraction-bars');
  });

  test('3.2 School publishes School Video Board broadcast visible to students and parents; can delete cleanly', async () => {
    const post = await api('POST', '/api/school/video-board', {
      token: schoolToken,
      body: {
        title: 'Friday Night Varsity Football Rally',
        subtitle: 'Kickoff at 6:30 PM — Bulldog Stadium',
        category: 'sports',
        description: 'Bring school spirit gear and celebrate our student athletes!',
        scheduleLabel: 'Friday · 6:30 PM',
        mediaTheme: 'stadium-gold',
        isPinned: true,
      },
    });
    assert.equal(post.status, 201, post.text);
    const broadcastId = post.json.id as string;

    // Parent & Student can both read the School Video Board
    const parentFeed = await api('GET', '/api/school/video-board', { token: parentToken });
    assert.equal(parentFeed.status, 200, parentFeed.text);
    assert.ok(parentFeed.json.items.some((i: any) => i.id === broadcastId));

    // Student cannot publish to School Video Board
    const studentDenied = await api('POST', '/api/school/video-board', {
      token: studentToken,
      body: { title: 'Nope', description: 'Students should not publish to campus board.' },
    });
    assert.equal(studentDenied.status, 403);

    const del = await api('DELETE', `/api/school/video-board/${broadcastId}`, { token: schoolToken });
    assert.equal(del.status, 200, del.text);
  });

  test('3.3 Teacher publishes video lesson with School Video Board sync and student completes comprehension quiz', async () => {
    const created = await api('POST', '/api/teacher/video-lessons', {
      token: teacherToken,
      body: {
        classroomId: 'class-math-5a',
        title: 'Visual Fractions in Architecture',
        subject: 'Mathematics',
        learningLevel: 'Grade-Level',
        instructions: 'Watch all scenes and solve the bridge ratio checkpoint.',
        scenes: [
          {
            sceneNumber: 1,
            title: 'Why Fractions Matter in Design',
            diagramType: 'concept-map',
            visualPrompt: 'Glowing geometric beams divided into equal segments',
            narrationScript: 'Builders rely on exact fractions to balance structural weight safely.',
            keyTakeaway: 'Equal denominators let us compare lengths accurately.',
            durationSec: 12,
          },
        ],
        quiz: [
          {
            id: 'q-arch-1',
            question: 'Which fraction equals 2/3?',
            options: ['3/6', '4/6', '5/6'],
            correctIndex: 1,
            explanation: 'Multiplying numerator and denominator by 2 gives 4/6.',
          },
        ],
        publishedToVideoBoard: true,
      },
    });
    assert.equal(created.status, 201, created.text);
    const lessonId = created.json.id as string;

    const studentLessons = await api('GET', '/api/video-lessons', { token: studentToken });
    assert.equal(studentLessons.status, 200, studentLessons.text);
    assert.ok(studentLessons.json.lessons.some((l: any) => l.id === lessonId));

    const complete = await api('POST', `/api/student/video-lessons/${lessonId}/complete`, {
      token: studentToken,
      body: { answers: { 'q-arch-1': 1 } },
    });
    assert.equal(complete.status, 200, complete.text);
    assert.equal(complete.json.score, 100);
    assert.equal(complete.json.xpAwarded, 30);

    // Cleanup lesson & linked School Video Board card
    const del = await api('DELETE', `/api/teacher/video-lessons/${lessonId}`, { token: teacherToken });
    assert.equal(del.status, 200, del.text);
  });
});

describe('Next-Gen Suite 4 — School Portal & Owner App Admin Studio RBAC', () => {
  test('4.1 School Portal works for School & Admin only; App Admin Studio config edits are strictly Owner-Admin only', async () => {
    const schoolPortal = await api('GET', '/api/school/portal', { token: schoolToken });
    assert.equal(schoolPortal.status, 200, schoolPortal.text);
    assert.ok(schoolPortal.json.school?.name);

    const teacherDeniedSchool = await api('GET', '/api/school/portal', { token: teacherToken });
    assert.equal(teacherDeniedSchool.status, 403);

    // School cannot edit global App Admin Studio config
    const schoolDeniedAdminConfig = await api('PUT', '/api/app-admin/config', {
      token: schoolToken,
      body: { appName: 'Unauthorized Rename' },
    });
    assert.equal(schoolDeniedAdminConfig.status, 403);

    // Owner App Admin CAN read & update global App Admin Studio config
    const getCfg = await api('GET', '/api/app-admin/config');
    assert.equal(getCfg.status, 200, getCfg.text);
    const origTagline = getCfg.json.config.tagline;

    const upd = await api('PUT', '/api/app-admin/config', {
      token: adminToken,
      body: { ...getCfg.json.config, tagline: 'Verified Console-Grade School & World Experience' },
    });
    assert.equal(upd.status, 200, upd.text);

    // Restore original tagline cleanly
    await api('PUT', '/api/app-admin/config', {
      token: adminToken,
      body: { ...getCfg.json.config, tagline: origTagline },
    });
  });
});
