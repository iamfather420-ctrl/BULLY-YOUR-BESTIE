/**
 * BULLY YOUR BESTIE — CAMPUS GRAPH PATHFINDING & DYNAMIC SCHEDULE NAVIGATION TESTS
 *
 * Verifies:
 * 1. Real connected walkway graph construction & A* shortest-path calculation
 * 2. Automatic detour rerouting around blocked walkways / maintenance closures
 * 3. Honest unreachable destination reporting (cut edges & closed/cancelled rooms)
 * 4. Live HTTP /api/academy/map and /api/academy/route dynamic schedule updates & schedule exceptions
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-pathfinding-'));
const tempDbPath = path.join(tempDir, 'pathfinding.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');
const { buildCampusGraph, findCampusRoute } = await import('../src/shared/campusPathfinding.ts');
import type { CampusMapNode } from '../src/shared/types.ts';

let server: http.Server;
let baseUrl = '';
let studentToken = '';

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

  const login = await api('POST', '/api/auth/demo-login', { body: { userId: 'student-maya' } });
  assert.equal(login.status, 200);
  studentToken = login.json.token;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function makeFixtureGraph(opts?: { blockedEdgeIds?: string[]; blockedNodeIds?: string[] }) {
  const roomNodes: CampusMapNode[] = [
    { id: 'room-1', kind: 'agenda_room', periodNum: 1, title: 'Mathematics', locationName: 'West Hall 101', x: 165, y: 310, accentColor: '#2563EB', isCurrentPeriod: true, isNextPeriod: false, checkedInToday: false, hasException: false },
    { id: 'room-2', kind: 'agenda_room', periodNum: 2, title: 'Science Lab', locationName: 'North Lab 201', x: 310, y: 120, accentColor: '#0D9488', isCurrentPeriod: false, isNextPeriod: true, checkedInToday: false, hasException: false },
    { id: 'room-3', kind: 'agenda_room', periodNum: 3, title: 'English Workshop', locationName: 'East Wing 105', x: 520, y: 130, accentColor: '#D97706', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
    { id: 'room-4', kind: 'agenda_room', periodNum: 4, title: 'Art Studio', locationName: 'East Annex 112', x: 635, y: 300, accentColor: '#7C3AED', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
  ];
  const landmarkNodes: CampusMapNode[] = [
    { id: 'zone-quad', kind: 'campus_zone', title: 'Main Compass Quad', locationName: 'Central Plaza', x: 400, y: 270, accentColor: '#38BDF8', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
    { id: 'zone-gardens', kind: 'campus_zone', title: 'Botanical Gardens', locationName: 'Terrace B', x: 110, y: 440, accentColor: '#16A34A', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
    { id: 'zone-library', kind: 'campus_zone', title: 'Reflection Library', locationName: 'Quiet Study Dome', x: 690, y: 440, accentColor: '#D97706', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
    { id: 'zone-pavilion', kind: 'campus_zone', title: 'Sports Pavilion', locationName: 'Teamwork Court', x: 400, y: 455, accentColor: '#0EA5E9', isCurrentPeriod: false, isNextPeriod: false, checkedInToday: false, hasException: false },
  ];
  return buildCampusGraph({
    roomNodes,
    landmarkNodes,
    blockedEdgeIds: opts?.blockedEdgeIds,
    blockedNodeIds: opts?.blockedNodeIds,
  });
}

describe('Campus Graph Pathfinding Engine', () => {
  test('1. Computes valid shortest multi-hop walkway path across campus (no straight-line teleporting)', () => {
    const graph = makeFixtureGraph();
    const route = findCampusRoute(graph, 'room-1', 'room-4');
    assert.equal(route.reachable, true);
    assert.equal(route.pathNodeIds[0], 'room-1');
    assert.equal(route.pathNodeIds[route.pathNodeIds.length - 1], 'room-4');
    // Must traverse intermediate connected walkways/buildings (at least 3 nodes / 2 edges)
    assert.ok(route.pathNodeIds.length >= 3, `Expected multi-hop route, got ${route.pathNodeIds.join(' -> ')}`);
    assert.equal(route.pathEdgeIds.length, route.pathNodeIds.length - 1);
    assert.equal(route.steps.length, route.pathEdgeIds.length);
    assert.ok(route.totalDistanceMeters > 0);
    assert.ok(route.estimatedWalkSeconds >= 15);
    assert.equal(route.detourActive, false);

    // Every consecutive pair in pathNodeIds must correspond to an actual open graph edge
    const edgeSet = new Set(graph.edges.filter((e) => !e.blocked).map((e) => e.id));
    for (const edgeId of route.pathEdgeIds) {
      assert.ok(edgeSet.has(edgeId), `Route edge ${edgeId} missing from open campus graph`);
    }
  });

  test('2. Automatically detours around blocked walkways without traversing closed edges', () => {
    const baseGraph = makeFixtureGraph();
    const initial = findCampusRoute(baseGraph, 'room-1', 'room-4');
    assert.equal(initial.reachable, true);
    assert.ok(initial.pathEdgeIds.length >= 2);

    // Block the first edge of the optimal path
    const blockedEdge = initial.pathEdgeIds[0];
    const detouredGraph = makeFixtureGraph({ blockedEdgeIds: [blockedEdge] });
    const detoured = findCampusRoute(detouredGraph, 'room-1', 'room-4');

    assert.equal(detoured.reachable, true, 'Expected an alternate open walkway detour to exist');
    assert.ok(!detoured.pathEdgeIds.includes(blockedEdge), 'Detour route must never traverse blocked edge');
    assert.equal(detoured.detourActive, true, 'Detour flag must be active when primary route is blocked');
    assert.ok(detoured.totalDistanceMeters >= initial.totalDistanceMeters);
  });

  test('3. Honestly reports unreachable destination when all incident walkways are blocked or destination is closed', () => {
    const graph = makeFixtureGraph();
    // Case A: Block every edge touching room-4
    const incidentToRoom4 = graph.edges
      .filter((e) => e.from === 'room-4' || e.to === 'room-4')
      .map((e) => e.id);
    assert.ok(incidentToRoom4.length >= 2);

    const cutGraph = makeFixtureGraph({ blockedEdgeIds: incidentToRoom4 });
    const unreachableByEdges = findCampusRoute(cutGraph, 'room-1', 'room-4');
    assert.equal(unreachableByEdges.reachable, false);
    assert.equal(unreachableByEdges.pathNodeIds.length, 0);
    assert.equal(unreachableByEdges.waypoints.length, 0);
    assert.ok(
      unreachableByEdges.unreachableReason && unreachableByEdges.unreachableReason.includes('blocked'),
      'Expected clear unreachable reason when walkways are blocked'
    );

    // Case B: Destination node itself closed/cancelled
    const closedNodeGraph = makeFixtureGraph({ blockedNodeIds: ['room-2'] });
    const unreachableByClosure = findCampusRoute(closedNodeGraph, 'room-1', 'room-2');
    assert.equal(unreachableByClosure.reachable, false);
    assert.equal(unreachableByClosure.pathNodeIds.length, 0);
    assert.ok(unreachableByClosure.unreachableReason);
  });

  test('4. Live /api/academy/map & /api/academy/route reflect schedule changes, walkway closures, and cancelled classes', async () => {
    // Morning period route
    const mapMorning = await api('GET', '/api/academy/map?nowTime=08:35', { token: studentToken });
    assert.equal(mapMorning.status, 200);
    assert.ok(Array.isArray(mapMorning.json.edges) && mapMorning.json.edges.length >= 10);
    assert.ok(mapMorning.json.activeRoute, 'Expected activeRoute in /api/academy/map response');
    assert.equal(mapMorning.json.activeRoute.reachable, true);
    const morningCurrent = mapMorning.json.currentPeriodId;
    const morningNext = mapMorning.json.nextPeriodId;
    assert.ok(morningCurrent && morningNext && morningCurrent !== morningNext);

    // Later schedule period dynamically shifts active current & next class destination
    const mapMidday = await api('GET', '/api/academy/map?nowTime=11:15', { token: studentToken });
    assert.equal(mapMidday.status, 200);
    assert.notEqual(
      mapMidday.json.currentPeriodId,
      morningCurrent,
      'Changing time of day must update active currentPeriodId and route destination'
    );
    assert.equal(mapMidday.json.activeRoute.reachable, true);

    // Live /api/academy/route with blocked edge triggers detour
    const routeBaseline = await api(
      'GET',
      `/api/academy/route?from=${encodeURIComponent(morningCurrent)}&to=zone-library`,
      { token: studentToken }
    );
    assert.equal(routeBaseline.status, 200);
    assert.equal(routeBaseline.json.route.reachable, true);
    const primaryEdge = routeBaseline.json.route.pathEdgeIds[0];
    assert.ok(primaryEdge);

    const routeDetour = await api(
      'GET',
      `/api/academy/route?from=${encodeURIComponent(morningCurrent)}&to=zone-library&blockedEdges=${encodeURIComponent(primaryEdge)}`,
      { token: studentToken }
    );
    assert.equal(routeDetour.status, 200);
    assert.equal(routeDetour.json.route.reachable, true);
    assert.equal(routeDetour.json.route.detourActive, true);
    assert.ok(!routeDetour.json.route.pathEdgeIds.includes(primaryEdge));

    // Insert a real today schedule_exception cancelling Period 2's classroom and verify map skips it
    const nextNodeObj = mapMorning.json.nodes.find((n: any) => n.id === morningNext);
    const timetableRow = db
      .prepare('SELECT classroom_id, school_id FROM timetables WHERE id = ?')
      .get(morningNext) as { classroom_id: string | null; school_id: string } | undefined;

    if (timetableRow?.classroom_id) {
      const todayStr = new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO schedule_exceptions (id, school_id, target_student_id, target_classroom_id, exception_date, exception_type, title, notes, created_by, created_at)
         VALUES (?, ?, NULL, ?, ?, 'cancel', 'Room Maintenance Closure', 'Room closed for lab filter check', 'teacher-brooks', ?)`
      ).run(`exc-path-${crypto.randomUUID().slice(0, 6)}`, timetableRow.school_id, timetableRow.classroom_id, todayStr, new Date().toISOString());

      const mapAfterCancel = await api('GET', '/api/academy/map?nowTime=08:35', { token: studentToken });
      assert.equal(mapAfterCancel.status, 200);
      assert.notEqual(
        mapAfterCancel.json.nextPeriodId,
        morningNext,
        'Cancelled class must be skipped when selecting nextPeriodId'
      );
      const routeToCancelled = await api(
        'GET',
        `/api/academy/route?from=${encodeURIComponent(morningCurrent)}&to=${encodeURIComponent(nextNodeObj.id)}`,
        { token: studentToken }
      );
      assert.equal(routeToCancelled.status, 200);
      assert.equal(
        routeToCancelled.json.route.reachable,
        false,
        'Routing directly to a cancelled classroom must report reachable: false'
      );
    }
  });
});
