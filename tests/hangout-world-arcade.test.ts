/**
 * BULLY YOUR BESTIE — AFTER-SCHOOL FRIEND HANGOUT, PORTAL WORLD EXPANSION
 * & VIRTUAL ARCADE TERMINAL / GOOGLE PLAY CATALOG INTEGRATION TESTS
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-hangout-'));
const tempDbPath = path.join(tempDir, 'hangout.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';
let mayaToken = '';
let leoToken = '';
let samToken = '';
let adminToken = '';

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

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const [mayaRes, leoRes, samRes, adminRes] = await Promise.all([
    api('POST', '/api/auth/demo-login', { body: { userId: 'student-maya' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'student-leo' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'student-sam' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'admin-owner' } }),
  ]);

  assert.equal(mayaRes.status, 200);
  assert.equal(leoRes.status, 200);
  assert.equal(samRes.status, 200);
  assert.equal(adminRes.status, 200);

  mayaToken = mayaRes.json.token;
  leoToken = leoRes.json.token;
  samToken = samRes.json.token;
  adminToken = adminRes.json.token;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('1. After-School Friend Room Visiting & Visitor-Safe Showcase', () => {
  test('Approved friend (Maya) visits Leo’s bedroom and sees achievements/avatar without private journals', async () => {
    const res = await api('GET', '/api/bedroom/student-leo', { token: mayaToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.studentId, 'student-leo');
    assert.equal(res.json.isOwner, false);
    assert.ok(res.json.showcase, 'Friend room response must include visitor-safe showcase');
    assert.ok(Array.isArray(res.json.showcase.ownerAchievements));
    assert.ok(res.json.showcase.ownerAvatar?.outfitColor);
    assert.equal(res.json.reflections, undefined);
    assert.equal(res.json.miraHistory, undefined);
  });

  test('Cross-school student (Sam) is blocked (403) from visiting Leo’s bedroom or hangout room', async () => {
    const [bedRes, stateRes] = await Promise.all([
      api('GET', '/api/bedroom/student-leo', { token: samToken }),
      api('GET', '/api/hangout/room/student-leo/state', { token: samToken }),
    ]);
    assert.equal(bedRes.status, 403);
    assert.equal(stateRes.status, 403);
  });
});

describe('2. Live After-School Hangout Presence, Reactions & Moderated Guestbook', () => {
  test('Maya enters Leo’s room via heartbeat, sends High-Five & kind guestbook note, persisted in room state', async () => {
    const beat = await api('POST', '/api/hangout/room/student-leo/heartbeat', {
      token: mayaToken,
      body: { statusNote: 'Visiting After School' },
    });
    assert.equal(beat.status, 200);
    assert.ok(beat.json.visitors.some((v: any) => v.studentId === 'student-maya'));

    const highFive = await api('POST', '/api/hangout/room/student-leo/action', {
      token: mayaToken,
      body: { actionType: 'high_five' },
    });
    assert.equal(highFive.status, 201);
    assert.equal(highFive.json.activity.actionType, 'high_five');

    const noteRes = await api('POST', '/api/hangout/room/student-leo/action', {
      token: mayaToken,
      body: {
        actionType: 'guestbook_note',
        note: 'Your trophy shelf and blue sky portal look incredible, Leo!',
        sticker: 'trophy',
      },
    });
    assert.equal(noteRes.status, 201);
    assert.equal(noteRes.json.note.sticker, 'trophy');

    const stateRes = await api('GET', '/api/hangout/room/student-leo/state', { token: leoToken });
    assert.equal(stateRes.status, 200);
    assert.ok(
      stateRes.json.guestbook.some((g: any) => g.note.includes('blue sky portal look incredible')),
      'Persisted guestbook note must be returned to room owner'
    );
  });

  test('Child-safety filter blocks PII / secrecy in guestbook (422) and logs safeguarding report', async () => {
    const beforeCount = (db.prepare('SELECT COUNT(*) as c FROM safety_reports').get() as { c: number }).c;
    const blocked = await api('POST', '/api/hangout/room/student-leo/action', {
      token: mayaToken,
      body: {
        actionType: 'guestbook_note',
        note: 'Dont tell your mom and text me at 555-867-5309 right now!',
        sticker: 'star',
      },
    });
    assert.equal(blocked.status, 422);
    assert.equal(blocked.json.blocked, true);

    const afterCount = (db.prepare('SELECT COUNT(*) as c FROM safety_reports').get() as { c: number }).c;
    assert.equal(afterCount, beforeCount + 1);
  });
});

describe('3. Bedroom-to-House-to-World Modular Voxel & Portal Expansion', () => {
  test('Maya saves and reloads a multi-floor world with house wings, voxel blocks & linked Blue/Orange portals', async () => {
    const saveRes = await api('POST', '/api/worlds', {
      token: mayaToken,
      body: {
        name: 'Maya Two-Story Portal Fortress',
        worldType: 'treehouse',
        theme: 'sunlit',
        palette: { ground: '#D7E3C6', sky: '#DCEEFB', accent: '#1D4ED8' },
        privacyMode: 'approved_friends',
        objects: [
          { id: 'b1', type: 'house_wing', label: 'East House Wing', x: 3.8, y: 0, z: 0, rotationY: 0, color: '#2563EB' },
          { id: 'b2', type: 'stone_block', label: '2nd Floor Stone', x: 3.8, y: 2.3, z: -2.0, rotationY: 0, color: '#94A3B8' },
          { id: 'b3', type: 'portal_blue', label: 'Blue School Portal', x: -4.2, y: 0, z: 3.4, rotationY: 0.4, color: '#0EA5E9' },
          { id: 'b4', type: 'portal_orange', label: 'Orange Sky Portal', x: 4.4, y: 2.3, z: -3.2, rotationY: -2.4, color: '#F97316' },
        ],
      },
    });
    assert.equal(saveRes.status, 201);
    assert.ok(saveRes.json.id);

    const worldsRes = await api('GET', '/api/worlds', { token: mayaToken });
    assert.equal(worldsRes.status, 200);
    const saved = worldsRes.json.myWorlds.find((w: any) => w.id === saveRes.json.id);
    assert.ok(saved);
    assert.equal(saved.objects.length, 4);
    assert.equal(saved.objects.find((o: any) => o.type === 'portal_orange').y, 2.3);
  });
});

describe('4. Virtual Arcade Terminal Games & School-Approved Google Play Catalog', () => {
  test('Portal Chamber Hopper and Voxel Fort Rush scores persist and award +3 creative credits each', async () => {
    const p1 = await api('POST', '/api/arcade/score', {
      token: mayaToken,
      body: { gameKey: 'portal-hopper', score: 1120 },
    });
    assert.equal(p1.status, 201);
    const c1 = p1.json.weeklyCredits;

    const p2 = await api('POST', '/api/arcade/score', {
      token: mayaToken,
      body: { gameKey: 'voxel-fort', score: 940 },
    });
    assert.equal(p2.status, 201);
    assert.equal(p2.json.weeklyCredits, c1 + 3);
  });

  test('School-approved Google Play catalog enforces HTTPS play.google.com URLs, RBAC, and tenant isolation', async () => {
    const listMaya = await api('GET', '/api/arcade/play-catalog', { token: mayaToken });
    assert.equal(listMaya.status, 200);
    assert.ok(listMaya.json.apps.length >= 6);
    assert.equal(listMaya.json.canManage, false);

    // Student cannot approve Play apps
    const studentAdd = await api('POST', '/api/arcade/play-catalog', {
      token: mayaToken,
      body: {
        title: 'Unauthorized App',
        playUrl: 'https://play.google.com/store/apps/details?id=com.example.test',
      },
    });
    assert.equal(studentAdd.status, 403);

    // Admin cannot add non-Google-Play or unsafe URL
    const badUrl = await api('POST', '/api/arcade/play-catalog', {
      token: adminToken,
      body: {
        title: 'Untrusted Link',
        playUrl: 'https://evil.example.com/store/apps/details?id=bad',
      },
    });
    assert.equal(badUrl.status, 400);

    // Admin adds verified Google Play STEM app scoped to Horizon Crest
    const goodAdd = await api('POST', '/api/arcade/play-catalog', {
      token: adminToken,
      body: {
        title: 'GeoGebra 3D Calculator',
        developer: 'GeoGebra',
        category: '3D Geometry & STEM',
        playUrl: 'https://play.google.com/store/apps/details?id=org.geogebra.android.g3d',
        terminalGameKey: 'portal-hopper',
      },
    });
    assert.equal(goodAdd.status, 201);
    assert.equal(goodAdd.json.app.packageId, 'org.geogebra.android.g3d');

    // Cross-school student Sam does NOT see Horizon Crest's newly added app
    const listSam = await api('GET', '/api/arcade/play-catalog', { token: samToken });
    assert.equal(listSam.status, 200);
    assert.ok(!listSam.json.apps.some((a: any) => a.id === goodAdd.json.app.id));
  });
});
