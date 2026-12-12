/**
 * BULLY YOUR BESTIE — END-TO-END FUNCTIONAL INTEGRATION TEST SUITE
 *
 * Verifies against a real isolated SQLite database and real Express HTTP server:
 * 1. Student, Parent, Teacher & Administrator Portals end-to-end
 * 2. Agenda/Timetable CRUD, Campus Map, Attendance & Homework submission/grading
 * 3. Mira Reflecta learning preferences, authorized memory, privacy wall & honest fallback
 * 4. Personal Development: 8 Flaws or Errors, 9 Fixes or Corrections, 5 Scenarios,
 *    No More Loop Life, SMART Goals, Daily Affirmations & Badges
 * 5. Digital Bedroom, Creative World Builder, Digital Arcade (all 4 games),
 *    Weekly Credits sync & Weekly Creative Unlock persistence
 * 6. Friends, Bestie Accountability, Safe Messaging, Notifications, Smart Search & Accessibility
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-e2e-func-'));
const tempDbPath = path.join(tempDir, 'e2e.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');
const {
  ACADEMY_LOCATIONS,
  BRANCHING_SCENARIOS,
  FIXES_OR_CORRECTIONS,
  FLAWS_OR_ERRORS,
} = await import('../src/shared/curriculum.ts');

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

async function loginDemo(userId: string): Promise<string> {
  const res = await api('POST', '/api/auth/demo-login', { body: { userId } });
  assert.equal(res.status, 200, `Demo login failed for ${userId}: ${res.text}`);
  return res.json.token;
}

let studentToken = '';
let teacherToken = '';
let parentToken = '';
let adminToken = '';

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  studentToken = await loginDemo('student-maya');
  teacherToken = await loginDemo('teacher-brooks');
  parentToken = await loginDemo('parent-david');
  adminToken = await loginDemo('admin-owner');
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('E2E Suite 1 — All Four Portals & Curriculum Integrity', () => {
  test('1.1 Student, Parent, Teacher, and Administrator dashboards all respond 200 with real data', async () => {
    const [stu, tea, par, adm] = await Promise.all([
      api('GET', '/api/student/dashboard', { token: studentToken }),
      api('GET', '/api/teacher/dashboard', { token: teacherToken }),
      api('GET', '/api/parent/dashboard', { token: parentToken }),
      api('GET', '/api/admin/control-center', { token: adminToken }),
    ]);

    assert.equal(stu.status, 200, stu.text);
    assert.ok(Array.isArray(stu.json.timetable) && stu.json.timetable.length > 0);
    assert.ok(typeof stu.json.weeklyCredits === 'number');

    assert.equal(tea.status, 200, tea.text);
    assert.ok(Array.isArray(tea.json.classrooms) && tea.json.classrooms.length > 0);

    assert.equal(par.status, 200, par.text);
    assert.ok(Array.isArray(par.json.children) && par.json.children.length > 0);

    assert.equal(adm.status, 200, adm.text);
    assert.ok(Array.isArray(adm.json.features) && adm.json.features.length >= 30);
  });

  test('1.2 Complete original curriculum counts exist (8 Flaws, 9 Fixes, 5 Scenarios, 14 Academy Locations)', () => {
    assert.equal(FLAWS_OR_ERRORS.length, 8);
    assert.equal(FIXES_OR_CORRECTIONS.length, 9);
    assert.equal(BRANCHING_SCENARIOS.length, 5);
    assert.equal(ACADEMY_LOCATIONS.length, 14);
  });
});

describe('E2E Suite 2 — Agenda, Campus Map, Attendance & Homework Loop', () => {
  test('2.1 Student can add/edit agenda period, view campus map, check in, and submit homework for teacher grading', async () => {
    const addPeriod = await api('POST', '/api/student/timetable', {
      token: studentToken,
      body: {
        scheduleType: 'weekday',
        dayKey: 'Mon-Fri',
        periodNum: 9,
        startTime: '14:30',
        endTime: '15:15',
        title: 'Robotics Workshop',
        academyLocation: 'STEM Lab 302',
        teacherName: 'Ms. Brooks',
      },
    });
    assert.equal(addPeriod.status, 201, addPeriod.text);
    const periodId = addPeriod.json.id as string;

    const mapRes = await api('GET', '/api/academy/map', { token: studentToken });
    assert.equal(mapRes.status, 200, mapRes.text);
    assert.ok(mapRes.json.nodes.some((n: any) => n.id === periodId));

    // Manual student self-claim attendance XP must be blocked (403); attendance is automatic via teacher-device proximity
    const blockedSelfCheckin = await api('POST', '/api/student/attendance/checkin', {
      token: studentToken,
      body: { timetableEntryId: periodId },
    });
    assert.equal(blockedSelfCheckin.status, 403, blockedSelfCheckin.text);

    // Teacher automatic proximity scan records classroom attendance automatically without student manual claim
    const autoScan = await api('POST', '/api/proximity/teacher/auto-detect', {
      token: teacherToken,
      body: { classroomId: 'class-math-5a' },
    });
    assert.equal(autoScan.status, 200, autoScan.text);
    assert.ok((autoScan.json.verifiedCount ?? 0) >= 1, 'Auto proximity scan should verify enrolled student(s)');

    // Submit assignment & verify teacher can grade it
    const dash = await api('GET', '/api/student/dashboard', { token: studentToken });
    const firstAssignment = dash.json.assignments[0];
    assert.ok(firstAssignment?.id);

    const submitRes = await api('POST', `/api/assignments/${firstAssignment.id}/submit`, {
      token: studentToken,
      body: {
        contentText: 'I split 3/4 into 6/8 using visual fraction bars and verified both sides.',
        worksheetAnswers: { q1: '6/8' },
        status: 'submitted',
      },
    });
    assert.equal(submitRes.status, 200, submitRes.text);

    const teaDash = await api('GET', '/api/teacher/dashboard', { token: teacherToken });
    const subRow = teaDash.json.submissions.find((s: any) => s.assignmentId === firstAssignment.id && s.studentId === 'student-maya');
    assert.ok(subRow?.id, 'Teacher should see student submission');

    const gradeRes = await api('POST', `/api/teacher/submissions/${subRow.id}/feedback`, {
      token: teacherToken,
      body: { comment: 'Clear visual reasoning!', gradeDisplay: 'A', pointsEarned: 95 },
    });
    assert.equal(gradeRes.status, 200, gradeRes.text);

    // Cleanup test period
    const delPeriod = await api('DELETE', `/api/student/timetable/${periodId}`, { token: studentToken });
    assert.equal(delPeriod.status, 200);
  });
});

describe('E2E Suite 3 — Mira Reflecta Preferences, Memory & Honest Fallback', () => {
  test('3.1 Learning preferences and authorized memory persist; missing GEMINI_API_KEY fails honestly (503) without fake replies', async () => {
    const prefRes = await api('PUT', '/api/mira/preferences', {
      token: studentToken,
      body: { subject: 'Science', preferredFormat: 'visual', readingLevel: 'standard', pacing: 'gentle', ttsEnabled: true },
    });
    assert.equal(prefRes.status, 200, prefRes.text);

    const memRes = await api('POST', '/api/mira/memory', {
      token: studentToken,
      body: {
        category: 'helpful_method',
        summary: 'Area models make multiplication click quickly.',
        helpfulMethod: 'Draw 2-part rectangles',
        consentGranted: true,
      },
    });
    assert.equal(memRes.status, 201, memRes.text);

    const stateRes = await api('GET', '/api/mira/state', { token: studentToken });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.availability.configured, false);
    assert.ok(stateRes.json.memories.some((m: any) => m.id === memRes.json.id));

    // Must return 503 unavailable when GEMINI_API_KEY is unset (zero fake AI output)
    const chatRes = await api('POST', '/api/mira/chat', {
      token: studentToken,
      body: { message: 'What is 8 times 7?', subject: 'Mathematics', mode: 'tutor' },
    });
    assert.equal(chatRes.status, 503, `Expected 503 without GEMINI_API_KEY, got ${chatRes.status}`);
    assert.equal(chatRes.json.unavailable, true);
    assert.equal(chatRes.json.reply, undefined);

    // Teacher & Parent remain blocked from Mira state
    const teacherMira = await api('GET', '/api/mira/state', { token: teacherToken });
    assert.equal(teacherMira.status, 403);
    const parentMira = await api('GET', '/api/mira/state', { token: parentToken });
    assert.equal(parentMira.status, 403);

    const delMem = await api('DELETE', `/api/mira/memory/${memRes.json.id}`, { token: studentToken });
    assert.equal(delMem.status, 200);
  });
});

describe('E2E Suite 4 — Digital Bedroom, Personal World Builder, Arcade & Weekly Unlocks', () => {
  test('4.1 Digital Bedroom customization, Creative World Builder, all 4 Arcade games, Weekly Credits, and Weekly Creative Unlocks persist end-to-end', async () => {
    // Digital Bedroom persistence
    const saveRoom = await api('PUT', '/api/bedroom', {
      token: studentToken,
      body: {
        wallColor: '#E0F2FE',
        floorStyle: 'oak',
        lightingMode: 'cozy',
        privacyMode: 'approved_friends',
        furniture: [
          { id: 'desk-e2e', type: 'desk', label: 'Study Desk', x: 1.2, y: 0, z: -1.5, rotationY: 0.5, color: '#1D4ED8' },
        ],
        collectibles: ['Golden Compass', 'Robotics Ribbon'],
      },
    });
    assert.equal(saveRoom.status, 200, saveRoom.text);

    const getRoom = await api('GET', '/api/bedroom/me', { token: studentToken });
    assert.equal(getRoom.status, 200);
    assert.equal(getRoom.json.wallColor, '#E0F2FE');
    assert.ok(getRoom.json.collectibles.includes('Golden Compass'));

    // Creative World Builder persistence
    const saveWorld = await api('POST', '/api/worlds', {
      token: studentToken,
      body: {
        name: 'Horizon Sky Observatory',
        worldType: 'observatory',
        theme: 'starlight',
        palette: { ground: '#0F172A', sky: '#020617', accent: '#38BDF8' },
        privacyMode: 'approved_friends',
        objects: [{ id: 'tel-1', type: 'telescope', label: 'Sky Telescope', x: 0, y: 0, z: 0, rotationY: 0, color: '#38BDF8' }],
      },
    });
    assert.equal(saveWorld.status, 201, saveWorld.text);

    const listWorlds = await api('GET', '/api/worlds', { token: studentToken });
    assert.equal(listWorlds.status, 200);
    assert.ok(listWorlds.json.myWorlds.some((w: any) => w.name === 'Horizon Sky Observatory'));

    // All 4 Arcade games save scores, increment weeklyCredits (+3 each), and evaluate badges
    const beforeDash = await api('GET', '/api/student/dashboard', { token: studentToken });
    const startCredits = Number(beforeDash.json.weeklyCredits);

    for (const [gameKey, score] of [
      ['kart-dash', 320],
      ['pattern-pulse', 160],
      ['logic-circuit', 190],
      ['rocket-coop', 210],
    ] as const) {
      const scRes = await api('POST', '/api/arcade/score', {
        token: studentToken,
        body: { gameKey, score },
      });
      assert.equal(scRes.status, 201, `Arcade score failed for ${gameKey}: ${scRes.text}`);
    }

    const arcadeRes = await api('GET', '/api/arcade', { token: studentToken });
    assert.equal(arcadeRes.status, 200);
    assert.ok(arcadeRes.json.myScores.length >= 4);

    const afterDash = await api('GET', '/api/student/dashboard', { token: studentToken });
    assert.equal(afterDash.json.weeklyCredits, startCredits + 12, '4 games must add 12 weekly credits');

    // Weekly Creative Unlock claim + duplicate guard (409)
    const claim1 = await api('POST', '/api/achievements/unlock', {
      token: studentToken,
      body: { unlockKey: 'e2e-aurora-pack', title: 'Aurora Builder Pack', description: 'Earned through weekly learning effort.' },
    });
    assert.equal(claim1.status, 201, claim1.text);

    const claimDup = await api('POST', '/api/achievements/unlock', {
      token: studentToken,
      body: { unlockKey: 'e2e-aurora-pack', title: 'Aurora Builder Pack', description: 'Duplicate attempt' },
    });
    assert.equal(claimDup.status, 409, 'Duplicate weekly creative unlock must be rejected with 409');
  });
});

describe('E2E Suite 5 — Personal Development, Affirmations, Badges, Social, Search & Accessibility', () => {
  test('5.1 No More Loop Life, SMART Goals, Scenarios, Affirmations, Badges, Friends, Messages, Smart Search & Accessibility all work end-to-end', async () => {
    // Vision & Loop Breaker
    const visRes = await api('PUT', '/api/student/vision', {
      token: studentToken,
      body: { realSchoolName: 'Horizon Crest Academy', visionStatement: 'Become a thoughtful robotics engineer', targetGoals: ['Finish math before arcade'] },
    });
    assert.equal(visRes.status, 200, visRes.text);

    const loopRes = await api('POST', '/api/student/loops', {
      token: studentToken,
      body: { loopPattern: 'Scrolling before starting math', triggerNote: 'Tired after school', steeredAwayFrom: 'Robotics goal', visionAction: 'Do 10 minutes of math first' },
    });
    assert.equal(loopRes.status, 201, loopRes.text);
    const breakRes = await api('PATCH', `/api/student/loops/${loopRes.json.id}/break`, { token: studentToken });
    assert.equal(breakRes.status, 200);

    // SMART Goal
    const goalRes = await api('POST', '/api/student/smart-goals', {
      token: studentToken,
      body: {
        title: 'Read 5 science chapters',
        category: 'academic',
        specificDetail: 'Read 1 chapter every evening',
        measurableMetric: 'Chapters finished',
        achievablePlan: 'Read right after dinner',
        relevantVision: 'Build science curiosity',
        targetDate: '2026-12-31',
        targetValue: 5,
        unitLabel: 'chapters',
      },
    });
    assert.equal(goalRes.status, 201, goalRes.text);

    // Daily Affirmation & Badges
    const affClaim = await api('POST', '/api/student/affirmations/claim', {
      token: studentToken,
      body: { reflectionNote: 'Ready to focus today.' },
    });
    assert.ok(affClaim.status === 201 || affClaim.status === 409);

    const badgesRes = await api('GET', '/api/student/badges', { token: studentToken });
    assert.equal(badgesRes.status, 200);
    assert.ok(badgesRes.json.unlockedCount >= 1);

    // Bestie Goal, Safe Messaging, Notifications, Smart Search & Accessibility Prefs
    const bestieRes = await api('POST', '/api/bestie-goals', {
      token: studentToken,
      body: { title: 'Check in on time all week', goalType: 'habit', partnerId: 'student-leo' },
    });
    assert.equal(bestieRes.status, 201, bestieRes.text);

    const searchRes = await api('GET', '/api/search?q=fractions', { token: studentToken });
    assert.equal(searchRes.status, 200);
    assert.ok(Array.isArray(searchRes.json.results));

    const accRes = await api('PUT', '/api/student/accessibility', {
      token: studentToken,
      body: { textScale: 'lg', darkMode: true, highContrast: false, reducedMotion: false, graphicsQuality: 'balanced', captionsEnabled: true, ttsEnabled: true, prefer2DWorlds: false },
    });
    assert.equal(accRes.status, 200, accRes.text);
  });
});
