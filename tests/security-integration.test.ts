import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

// Configure isolated temporary SQLite DB and disable auto-listen BEFORE importing server/db modules.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-sec-int-'));
const tempDbPath = path.join(tempDir, 'test.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
delete process.env.LOCATION_ENCRYPTION_KEY;
delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;

// Dynamic imports after setting isolated environment variables
const { db, applyMigrationV7, verifyDatabaseBackup } = await import('../src/server/db.ts');
const { hashPassword } = await import('../src/server/auth.ts');
const {
  decryptLocationPayload,
  getLocationEncryptionStatus,
  verifyTamperEvidentAuditChain,
} = await import('../src/server/safetySecurity.ts');
const { computeStudentBoundBleProof, buildSignedBeaconPacket } = await import('../src/server/teacherBleService.ts');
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

async function loginDemo(userId: string): Promise<string> {
  const res = await api('POST', '/api/auth/demo-login', { body: { userId } });
  assert.equal(res.status, 200, `Demo login failed for ${userId}: ${res.text}`);
  return res.json.token;
}

async function loginEmail(email: string, password: string): Promise<string> {
  const res = await api('POST', '/api/auth/login', { body: { email, password } });
  assert.equal(res.status, 200, `Email login failed for ${email}: ${res.text}`);
  return res.json.token;
}

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/* ============================================================================
 * SUITE 1 — AUTHENTICATED BLE ATTENDANCE
 * ========================================================================== */
describe('Workstream 1 — Authenticated BLE Attendance', () => {
  let teacherToken = '';
  let mayaToken = '';
  let leoToken = '';
  let samToken = '';
  let adminToken = '';

  before(async () => {
    teacherToken = await loginDemo('teacher-brooks');
    mayaToken = await loginDemo('student-maya');
    leoToken = await loginDemo('student-leo');
    samToken = await loginDemo('student-sam');
    adminToken = await loginDemo('admin-owner');
  });

  test('1.1 Student sessions endpoint never exposes beacon tokens or teacher device secrets', async () => {
    const devRow = db
      .prepare("SELECT id, secret_hmac FROM teacher_devices WHERE teacher_id = 'teacher-brooks' AND is_active = 1 LIMIT 1")
      .get() as { id: string; secret_hmac: string };
    assert.ok(devRow);

    const openRes = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: {
        classroomId: 'class-math-5a',
        teacherDeviceId: devRow.id,
        rssiThreshold: -72,
        verificationWindowMins: 15,
      },
    });
    assert.equal(openRes.status, 201, openRes.text);
    assert.ok(openRes.json.signedPacket?.signature, 'Teacher receives signed packet for hardware advertiser');
    const sessionBeaconToken = openRes.json.session.beaconToken;
    assert.ok(sessionBeaconToken);

    const studentRes = await api('GET', '/api/proximity/student/sessions', { token: mayaToken });
    assert.equal(studentRes.status, 200);
    assert.equal(studentRes.text.includes(sessionBeaconToken), false, 'Student response must NEVER contain beaconToken');
    assert.equal(studentRes.text.includes(devRow.secret_hmac), false, 'Student response must NEVER contain secret_hmac');
    assert.equal('beaconToken' in (studentRes.json.sessions[0] || {}), false, 'beaconToken property must not exist');

    // Clean up session
    await api('POST', `/api/proximity/sessions/${openRes.json.session.id}/close`, { token: teacherToken });
  });

  test('1.2 Signed BLE packet verification, untrusted RSSI fail-closed review, forged/altered/expired/replay/wrong-device/wrong-school rejection', async () => {
    // Register two teacher devices for Brooks to test device mismatch & revocation/replacement
    const regA = await api('POST', '/api/proximity/teacher/devices', {
      token: teacherToken,
      body: { deviceLabel: 'Room 204 Primary Tablet' },
    });
    assert.equal(regA.status, 201);
    const devAId = regA.json.id as string;
    const devASecret = (db.prepare('SELECT secret_hmac FROM teacher_devices WHERE id = ?').get(devAId) as { secret_hmac: string }).secret_hmac;

    const regB = await api('POST', '/api/proximity/teacher/devices', {
      token: teacherToken,
      body: { deviceLabel: 'Room 204 Secondary Tablet' },
    });
    assert.equal(regB.status, 201);
    const devBId = regB.json.id as string;
    const devBSecret = (db.prepare('SELECT secret_hmac FROM teacher_devices WHERE id = ?').get(devBId) as { secret_hmac: string }).secret_hmac;

    const openRes = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: {
        classroomId: 'class-math-5a',
        teacherDeviceId: devAId,
        rssiThreshold: -72,
        verificationWindowMins: 15,
      },
    });
    assert.equal(openRes.status, 201);
    const sessId = openRes.json.session.id as string;
    const validPacket = openRes.json.signedPacket;

    // (a) Missing/malformed packet -> 400
    const missingPkt = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: { method: 'ble_proximity', nonce: 'n-missing-1', rssiDbm: -55 },
    });
    assert.equal(missingPkt.status, 400);

    // (b) Forged signature -> 403
    const forgedSig = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: {
        method: 'ble_proximity',
        signedPacket: { ...validPacket, signature: 'f'.repeat(64) },
        nonce: 'n-forged-1',
        rssiDbm: -55,
      },
    });
    assert.equal(forgedSig.status, 403);

    // (c) Altered packet field (roomCode tampered) -> 403
    const alteredPkt = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: {
        method: 'ble_proximity',
        signedPacket: { ...validPacket, roomCode: 'HACK-999' },
        nonce: 'n-altered-1',
        rssiDbm: -55,
      },
    });
    assert.equal(alteredPkt.status, 403);

    // (d) Wrong teacher device signed packet -> 403
    const wrongDevPkt = buildSignedBeaconPacket({
      sessionId: sessId,
      schoolId: 'school-horizon',
      classroomId: 'class-math-5a',
      teacherDeviceId: devBId,
      roomCode: validPacket.roomCode,
      beaconToken: validPacket.beaconToken,
      teacherDeviceSecret: devBSecret,
      expiresAt: validPacket.expiresAt,
      serviceUuid: validPacket.serviceUuid,
    });
    const wrongDevRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: { method: 'ble_proximity', signedPacket: wrongDevPkt, nonce: 'n-wrongdev-1', rssiDbm: -55 },
    });
    assert.equal(wrongDevRes.status, 403);

    // (e) Expired packet timestamp -> 403
    const expiredPkt = buildSignedBeaconPacket({
      sessionId: sessId,
      schoolId: 'school-horizon',
      classroomId: 'class-math-5a',
      teacherDeviceId: devAId,
      roomCode: validPacket.roomCode,
      beaconToken: validPacket.beaconToken,
      teacherDeviceSecret: devASecret,
      expiresAt: new Date(Date.now() - 60000).toISOString(),
      serviceUuid: validPacket.serviceUuid,
    });
    const expRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: { method: 'ble_proximity', signedPacket: expiredPkt, nonce: 'n-expired-1', rssiDbm: -55 },
    });
    assert.equal(expRes.status, 403);

    // (f) Cross-school / unenrolled student (Sam from Willowbrook) -> 403/404 blocked
    const samRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: samToken,
      body: { method: 'ble_proximity', signedPacket: validPacket, nonce: 'n-sam-1', rssiDbm: -55 },
    });
    assert.ok(samRes.status === 403 || samRes.status === 404, `Expected 403/404 for cross-school student, got ${samRes.status}`);

    // (g) Untrusted client-submitted RSSI WITHOUT hardware-attested student proof -> MUST stay needs_teacher_review (never verified!)
    const unattestedRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: leoToken,
      body: {
        method: 'ble_proximity',
        signedPacket: validPacket,
        nonce: 'n-leo-unattested-1',
        rssiDbm: -48, // very strong client-claimed RSSI, still untrusted without hardware attestation
      },
    });
    assert.equal(unattestedRes.status, 201, unattestedRes.text);
    assert.equal(unattestedRes.json.verificationStatus, 'needs_teacher_review');
    assert.equal(unattestedRes.json.hardwareAttested, false);

    // (h) Valid signed packet + valid student-bound hardware proof -> verified!
    const mayaNonce = `n-maya-attested-${crypto.randomUUID()}`;
    const studentProofSignature = computeStudentBoundBleProof(devASecret, {
      sessionId: sessId,
      schoolId: 'school-horizon',
      classroomId: 'class-math-5a',
      teacherDeviceId: devAId,
      studentId: 'student-maya',
      beaconToken: validPacket.beaconToken,
      nonce: mayaNonce,
      expiresAt: validPacket.expiresAt,
    });
    const validRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: {
        method: 'ble_proximity',
        signedPacket: validPacket,
        studentProofSignature,
        nonce: mayaNonce,
        rssiDbm: -58,
      },
    });
    assert.equal(validRes.status, 201, validRes.text);
    assert.equal(validRes.json.verificationStatus, 'verified');
    assert.equal(validRes.json.hardwareAttested, true);

    // (i) Replayed nonce -> 409
    const replayRes = await api('POST', `/api/proximity/sessions/${sessId}/checkin`, {
      token: mayaToken,
      body: {
        method: 'ble_proximity',
        signedPacket: validPacket,
        studentProofSignature,
        nonce: mayaNonce,
        rssiDbm: -58,
      },
    });
    assert.equal(replayRes.status, 409);

    // (j) Teacher correction requires auditable reason (short reason -> 400, valid reason -> 200 + audit)
    const badCorr = await api('PATCH', `/api/proximity/attendance/${unattestedRes.json.id}/correct`, {
      token: teacherToken,
      body: { verificationStatus: 'verified', reason: 'ok' },
    });
    assert.equal(badCorr.status, 400);

    const goodCorr = await api('PATCH', `/api/proximity/attendance/${unattestedRes.json.id}/correct`, {
      token: teacherToken,
      body: { verificationStatus: 'verified', reason: 'Teacher visually verified Leo seated in Room M-204.' },
    });
    assert.equal(goodCorr.status, 200);

    // (k) Revoke teacher device -> closes active session immediately & blocks new sessions
    const revRes = await api('POST', `/api/proximity/teacher/devices/${devAId}/revoke`, {
      token: teacherToken,
      body: { reason: 'Tablet misplaced in hallway; revoking immediately.' },
    });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.closedSessionsCount, 1);

    const openWithRevoked = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: { classroomId: 'class-math-5a', teacherDeviceId: devAId },
    });
    assert.equal(openWithRevoked.status, 400);

    // (l) Replace teacher device -> revokes old device & provisions active replacement
    const repRes = await api('POST', `/api/proximity/teacher/devices/${devBId}/replace`, {
      token: teacherToken,
      body: { newDeviceLabel: 'Room 204 Replacement iPad', reason: 'Scheduled hardware upgrade.' },
    });
    assert.equal(repRes.status, 201, repRes.text);
    assert.equal(repRes.json.revokedDeviceId, devBId);
    assert.ok(repRes.json.replacementDevice?.id);

    const openWithReplacement = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: { classroomId: 'class-math-5a', teacherDeviceId: repRes.json.replacementDevice.id },
    });
    assert.equal(openWithReplacement.status, 201);
    await api('POST', `/api/proximity/sessions/${openWithReplacement.json.session.id}/close`, { token: teacherToken });

    // Confirm rejected BLE proofs were audited
    const rejAudit = db
      .prepare("SELECT COUNT(*) as c FROM tamper_evident_audit WHERE action = 'PROXIMITY_BLE_PROOF_REJECTED'")
      .get() as { c: number };
    assert.ok(rejAudit.c >= 4, `Expected >=4 rejected BLE proof audits, got ${rejAudit.c}`);
    assert.ok(adminToken);
  });
});

/* ============================================================================
 * SUITE 2 — GPS ENCRYPTION KEY LIFECYCLE & ROTATION
 * ========================================================================== */
describe('Workstream 2 — GPS Encryption Key Lifecycle & Rotation', () => {
  let parentToken = '';
  let mayaToken = '';
  const keyV1 = crypto.randomBytes(32).toString('hex');
  const keyV2 = crypto.randomBytes(32).toString('hex');
  const wrongKey = crypto.randomBytes(32).toString('hex');

  before(async () => {
    parentToken = await loginDemo('parent-david');
    mayaToken = await loginDemo('student-maya');

    // Enable parent GPS sharing with step-up auth
    const enRes = await api('PUT', '/api/location/parent/settings/student-maya', {
      token: parentToken,
      body: {
        locationSharingEnabled: true,
        retentionHours: 24,
        notifyOnEmergency: true,
        notifyOnAttendance: true,
        confirmPassword: 'BestieWorld2026!',
      },
    });
    assert.equal(enRes.status, 200, enRes.text);
  });

  after(() => {
    delete process.env.LOCATION_ENCRYPTION_KEY;
    delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;
  });

  test('2.1 Missing or invalid LOCATION_ENCRYPTION_KEY fails closed (no ephemeral key)', async () => {
    delete process.env.LOCATION_ENCRYPTION_KEY;
    delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;
    assert.equal(getLocationEncryptionStatus().configured, false);
    assert.equal(getLocationEncryptionStatus().source, 'unconfigured');

    const failCheckin = await api('POST', '/api/location/student/checkin', {
      token: mayaToken,
      body: { latitude: 37.4221, longitude: -122.0842, accuracyMeters: 12 },
    });
    assert.equal(failCheckin.status, 503);

    const failZone = await api('POST', '/api/location/parent/safe-zones/student-maya', {
      token: parentToken,
      body: { zoneName: 'Home', latitude: 37.4221, longitude: -122.0842, radiusMeters: 150, confirmPassword: 'BestieWorld2026!' },
    });
    assert.equal(failZone.status, 503);

    // Invalid keys: short, wrong length, all-zeros
    for (const bad of ['short-key', 'z'.repeat(64), '0'.repeat(64), 'v1:notvalidbase64']) {
      process.env.LOCATION_ENCRYPTION_KEY = bad;
      assert.equal(getLocationEncryptionStatus().configured, false, `Key "${bad}" must be rejected`);
      assert.equal(getLocationEncryptionStatus().source, 'invalid');
      const r = await api('POST', '/api/location/student/checkin', {
        token: mayaToken,
        body: { latitude: 37.4221, longitude: -122.0842, accuracyMeters: 12 },
      });
      assert.equal(r.status, 503);
    }
  });

  test('2.2 Valid key encrypts at rest without plaintext leakage, rejects wrong key & tampered ciphertext/tag, survives restart & rotates keys cleanly', async () => {
    process.env.LOCATION_ENCRYPTION_KEY = `v1:${keyV1}`;
    delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;

    const checkin1 = await api('POST', '/api/location/student/checkin', {
      token: mayaToken,
      body: { latitude: 37.4221, longitude: -122.0842, accuracyMeters: 14, batteryLevel: 88 },
    });
    assert.equal(checkin1.status, 201, checkin1.text);
    const rec1Id = checkin1.json.id as string;

    // Verify zero plaintext coordinates in raw DB row or audit rows
    const rawRow = db.prepare('SELECT * FROM device_location_records WHERE id = ?').get(rec1Id) as any;
    assert.equal(rawRow.key_version, 'v1');
    assert.equal(JSON.stringify(rawRow).includes('37.4221'), false, 'Ciphertext row must never contain plaintext latitude');
    assert.equal(JSON.stringify(rawRow).includes('-122.0842'), false, 'Ciphertext row must never contain plaintext longitude');

    const auditDump = JSON.stringify(db.prepare('SELECT * FROM tamper_evident_audit').all());
    assert.equal(auditDump.includes('37.4221'), false, 'Audit log must never contain plaintext coordinates');
    assert.equal(auditDump.includes(keyV1), false, 'Audit log must never contain encryption key');

    // Guardian reads decrypted coordinates cleanly (also verifies restart-safe decryption directly from env)
    const view1 = await api('GET', '/api/location/parent/children', { token: parentToken });
    assert.equal(view1.status, 200);
    const maya1 = view1.json.children.find((c: any) => c.studentId === 'student-maya');
    assert.equal(maya1.location.status, 'CURRENT');
    assert.equal(maya1.location.latitude, 37.4221);
    assert.equal(maya1.location.longitude, -122.0842);
    assert.equal(maya1.location.keyVersion, 'v1');

    // Wrong key fails closed
    process.env.LOCATION_ENCRYPTION_KEY = `v1:${wrongKey}`;
    const viewWrong = await api('GET', '/api/location/parent/children', { token: parentToken });
    const mayaWrong = viewWrong.json.children.find((c: any) => c.studentId === 'student-maya');
    assert.equal(mayaWrong.location.status, 'UNAVAILABLE');
    assert.equal(mayaWrong.location.latitude, null);

    // Restore v1 key and test tampered ciphertext + tampered auth tag + unknown key version
    process.env.LOCATION_ENCRYPTION_KEY = `v1:${keyV1}`;
    const tamperedCipher = Buffer.from(rawRow.encrypted_payload, 'base64');
    tamperedCipher[0] ^= 0xff;
    assert.equal(decryptLocationPayload(tamperedCipher.toString('base64'), rawRow.iv, rawRow.auth_tag, 'v1'), null);

    const tamperedTag = Buffer.from(rawRow.auth_tag, 'base64');
    tamperedTag[0] ^= 0xff;
    assert.equal(decryptLocationPayload(rawRow.encrypted_payload, rawRow.iv, tamperedTag.toString('base64'), 'v1'), null);

    assert.equal(decryptLocationPayload(rawRow.encrypted_payload, rawRow.iv, rawRow.auth_tag, 'k99-unknown'), null);

    // Controlled key rotation: active = k2, previous = v1
    process.env.LOCATION_ENCRYPTION_KEY = `k2:${keyV2}`;
    process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS = `v1:${keyV1}`;

    // Historical v1 record still decrypts after rotation
    const viewHistorical = await api('GET', '/api/location/parent/children', { token: parentToken });
    const mayaHist = viewHistorical.json.children.find((c: any) => c.studentId === 'student-maya');
    assert.equal(mayaHist.location.latitude, 37.4221);
    assert.equal(mayaHist.location.keyVersion, 'v1');

    // New check-in encrypts under k2
    const checkin2 = await api('POST', '/api/location/student/checkin', {
      token: mayaToken,
      body: { latitude: 37.4299, longitude: -122.0811, accuracyMeters: 9, batteryLevel: 85 },
    });
    assert.equal(checkin2.status, 201);
    const rawRow2 = db.prepare('SELECT key_version FROM device_location_records WHERE id = ?').get(checkin2.json.id) as { key_version: string };
    assert.equal(rawRow2.key_version, 'k2');

    const viewAfterRotate = await api('GET', '/api/location/parent/children', { token: parentToken });
    const mayaRot = viewAfterRotate.json.children.find((c: any) => c.studentId === 'student-maya');
    assert.equal(mayaRot.location.latitude, 37.4299);
    assert.equal(mayaRot.location.keyVersion, 'k2');
  });
});

/* ============================================================================
 * SUITE 3 — EMERGENCY ACTIVATION AUTHORIZATION & LIFECYCLE
 * ========================================================================== */
describe('Workstream 3 — Emergency Activation Authorization', () => {
  let teacherBrooksToken = '';
  let adminOwnerToken = '';
  let undesignatedTeacherToken = '';
  let willowTeacherToken = '';
  let mayaToken = '';
  const encKey = crypto.randomBytes(32).toString('hex');

  before(async () => {
    process.env.LOCATION_ENCRYPTION_KEY = `emg1:${encKey}`;
    delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;

    teacherBrooksToken = await loginDemo('teacher-brooks');
    adminOwnerToken = await loginDemo('admin-owner');
    mayaToken = await loginDemo('student-maya');

    // Seed a fresh encrypted GPS fix for Maya
    await api('POST', '/api/location/student/checkin', {
      token: mayaToken,
      body: { latitude: 37.431, longitude: -122.082, accuracyMeters: 10 },
    });

    // Create an undesignated Horizon Crest teacher
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
       VALUES ('teacher-undesignated', 'org-horizon', 'school-horizon', 'undes@horizoncrest.academy', ?, 'Mr. Undesignated', 'teacher', 1, ?)`
    ).run(hashPassword('BestieWorld2026!'), now);
    undesignatedTeacherToken = await loginEmail('undes@horizoncrest.academy', 'BestieWorld2026!');

    // Create a Willowbrook teacher who has an active designation in Willowbrook (cross-school!)
    db.prepare(
      `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
       VALUES ('teacher-willow', 'org-willow', 'school-willow', 'twillow@willowbrook.academy', ?, 'Ms. Willow', 'teacher', 1, ?)`
    ).run(hashPassword('BestieWorld2026!'), now);
    db.prepare(
      `INSERT INTO safeguarding_designations (id, school_id, user_id, role_title, can_activate_emergency, can_view_emergency_gps, active, designated_by, created_at)
       VALUES ('sgdes-willow', 'school-willow', 'teacher-willow', 'Willowbrook Lead', 1, 1, 1, 'admin-owner', ?)`
    ).run(now);
    willowTeacherToken = await loginEmail('twillow@willowbrook.academy', 'BestieWorld2026!');
  });

  after(() => {
    delete process.env.LOCATION_ENCRYPTION_KEY;
    delete process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS;
  });

  test('3.1 Undesignated teacher, undesignated admin, cross-school staff, and revoked designation are all rejected & audited', async () => {
    // Undesignated teacher -> 403
    const rUndesTeacher = await api('POST', '/api/emergency/incidents', {
      token: undesignatedTeacherToken,
      body: { studentId: 'student-maya', reason: 'Attempt without designation', severity: 'HIGH' },
    });
    assert.equal(rUndesTeacher.status, 403);

    // Undesignated admin (admin role alone is NOT a safeguarding designation!) -> 403
    const rUndesAdmin = await api('POST', '/api/emergency/incidents', {
      token: adminOwnerToken,
      body: { studentId: 'student-maya', reason: 'Admin attempt without designation', severity: 'HIGH' },
    });
    assert.equal(rUndesAdmin.status, 403);

    // Cross-school designated teacher attempting Horizon Crest student -> 403/404 blocked
    const rCrossSchool = await api('POST', '/api/emergency/incidents', {
      token: willowTeacherToken,
      body: { studentId: 'student-maya', reason: 'Cross-school attempt', severity: 'CRITICAL' },
    });
    assert.ok(rCrossSchool.status === 403 || rCrossSchool.status === 404);

    // Audit recorded unauthorized activation attempts
    const unauthCount = (
      db.prepare("SELECT COUNT(*) as c FROM tamper_evident_audit WHERE action = 'UNAUTHORIZED_EMERGENCY_ACTIVATION_ATTEMPT'").get() as {
        c: number;
      }
    ).c;
    assert.ok(unauthCount >= 2, `Expected >=2 UNAUTHORIZED_EMERGENCY_ACTIVATION_ATTEMPT audits, got ${unauthCount}`);
  });

  test('3.2 Designated activation succeeds; unauthorized GPS lookup rejected; designated GPS lookup works; expired & closed incidents block lookup; revoked designation blocked', async () => {
    // Teacher Brooks holds active can_activate_emergency=1, can_view_emergency_gps=0
    const actRes = await api('POST', '/api/emergency/incidents', {
      token: teacherBrooksToken,
      body: {
        studentId: 'student-maya',
        reason: 'Maya did not arrive for Period 4 Science Lab after passing bell.',
        severity: 'HIGH',
      },
    });
    assert.equal(actRes.status, 201, actRes.text);
    const incId = actRes.json.id as string;

    // Brooks lacks can_view_emergency_gps -> 403
    const brooksGpsDenied = await api('POST', `/api/emergency/incidents/${incId}/location-lookup`, {
      token: teacherBrooksToken,
      body: { reason: 'Checking GPS without designation', confirmPassword: 'BestieWorld2026!' },
    });
    assert.equal(brooksGpsDenied.status, 403);

    // Admin grants explicit safeguarding designation (canActivate=false, canViewEmergencyGps=true) to admin-owner via step-up auth
    const desRes = await api('POST', '/api/admin/safeguarding-designations', {
      token: adminOwnerToken,
      body: {
        userId: 'admin-owner',
        roleTitle: 'Designated Safeguarding Officer',
        canActivateEmergency: true,
        canViewEmergencyGps: true,
        active: true,
        confirmPassword: 'BestieWorld2026!',
      },
    });
    assert.equal(desRes.status, 200, desRes.text);

    // Designated GPS lookup with wrong step-up password -> 401 Unauthorized
    const badStepUp = await api('POST', `/api/emergency/incidents/${incId}/location-lookup`, {
      token: adminOwnerToken,
      body: { reason: 'Campus sweep complete; checking device fix.', confirmPassword: 'WrongPassword!' },
    });
    assert.equal(badStepUp.status, 401);

    // Designated GPS lookup with valid reason + step-up password -> 200 + coordinates
    const goodGps = await api('POST', `/api/emergency/incidents/${incId}/location-lookup`, {
      token: adminOwnerToken,
      body: { reason: 'Campus sweep complete; verifying last device fix.', confirmPassword: 'BestieWorld2026!' },
    });
    assert.equal(goodGps.status, 200, goodGps.text);
    assert.equal(goodGps.json.location.latitude, 37.431);
    assert.equal(goodGps.json.location.longitude, -122.082);

    // Expired access window -> 403
    const origExpiry = (db.prepare('SELECT access_expires_at FROM emergency_incidents WHERE id = ?').get(incId) as { access_expires_at: string })
      .access_expires_at;
    db.prepare('UPDATE emergency_incidents SET access_expires_at = ? WHERE id = ?').run(
      new Date(Date.now() - 10000).toISOString(),
      incId
    );
    const expLookup = await api('POST', `/api/emergency/incidents/${incId}/location-lookup`, {
      token: adminOwnerToken,
      body: { reason: 'Attempt after expiry window.', confirmPassword: 'BestieWorld2026!' },
    });
    assert.equal(expLookup.status, 403);
    db.prepare('UPDATE emergency_incidents SET access_expires_at = ? WHERE id = ?').run(origExpiry, incId);

    // Close incident -> immediately revokes emergency GPS lookup (403)
    const closeRes = await api('POST', `/api/emergency/incidents/${incId}/close`, {
      token: teacherBrooksToken,
      body: { closureNotes: 'Maya confirmed safe in Music Room with counselor.' },
    });
    assert.equal(closeRes.status, 200);

    const closedLookup = await api('POST', `/api/emergency/incidents/${incId}/location-lookup`, {
      token: adminOwnerToken,
      body: { reason: 'Attempt after incident closure.', confirmPassword: 'BestieWorld2026!' },
    });
    assert.equal(closedLookup.status, 403);

    // Revoke admin-owner designation -> cannot activate new incident (403)
    const revokeDes = await api('POST', '/api/admin/safeguarding-designations', {
      token: adminOwnerToken,
      body: {
        userId: 'admin-owner',
        roleTitle: 'Revoked Officer',
        canActivateEmergency: true,
        canViewEmergencyGps: true,
        active: false,
        confirmPassword: 'BestieWorld2026!',
      },
    });
    assert.equal(revokeDes.status, 200);

    const revokedAct = await api('POST', '/api/emergency/incidents', {
      token: adminOwnerToken,
      body: { studentId: 'student-maya', reason: 'Attempt after designation revoked.', severity: 'HIGH' },
    });
    assert.equal(revokedAct.status, 403);
  });
});

/* ============================================================================
 * SUITE 4 — APPEND-ONLY CONSENT & AUDIT EVIDENCE
 * ========================================================================== */
describe('Workstream 4 — Append-Only Consent & Audit Evidence', () => {
  let parentToken = '';
  let mayaToken = '';
  const encKey = crypto.randomBytes(32).toString('hex');

  before(async () => {
    process.env.LOCATION_ENCRYPTION_KEY = `con1:${encKey}`;
    parentToken = await loginDemo('parent-david');
    mayaToken = await loginDemo('student-maya');
  });

  after(() => {
    delete process.env.LOCATION_ENCRYPTION_KEY;
  });

  test('4.1 Consent lifecycle appends rows, revocation blocks collection & access, purge deletes coords but preserves consent ledger, and SQLite triggers block UPDATE/DELETE', async () => {
    // Update retention while enabled -> appends RETENTION_UPDATED
    const retRes = await api('PUT', '/api/location/parent/settings/student-maya', {
      token: parentToken,
      body: {
        locationSharingEnabled: true,
        retentionHours: 6,
        notifyOnEmergency: true,
        notifyOnAttendance: true,
        confirmPassword: 'BestieWorld2026!',
      },
    });
    assert.equal(retRes.status, 200);

    // Revoke consent -> appends REVOKED
    const revRes = await api('PUT', '/api/location/parent/settings/student-maya', {
      token: parentToken,
      body: {
        locationSharingEnabled: false,
        retentionHours: 6,
        notifyOnEmergency: true,
        notifyOnAttendance: true,
      },
    });
    assert.equal(revRes.status, 200);

    // Revoked consent blocks student GPS check-in (403)
    const blockedCheckin = await api('POST', '/api/location/student/checkin', {
      token: mayaToken,
      body: { latitude: 37.44, longitude: -122.09, accuracyMeters: 15 },
    });
    assert.equal(blockedCheckin.status, 403);

    // Revoked consent blocks parent coordinate view
    const parentViewRevoked = await api('GET', '/api/location/parent/children', { token: parentToken });
    const mayaRev = parentViewRevoked.json.children.find((c: any) => c.studentId === 'student-maya');
    assert.equal(mayaRev.location.status, 'UNAVAILABLE');
    assert.equal(mayaRev.location.latitude, null);

    // Authorized history purge deletes device_location_records WITHOUT mutating location_consent_ledger, and appends HISTORY_PURGED
    const beforeLedgerCount = (
      db.prepare("SELECT COUNT(*) as c FROM location_consent_ledger WHERE student_id = 'student-maya'").get() as { c: number }
    ).c;
    const purgeRes = await api('DELETE', '/api/location/parent/history/student-maya', { token: parentToken });
    assert.equal(purgeRes.status, 200);
    const remainingLocs = (
      db.prepare("SELECT COUNT(*) as c FROM device_location_records WHERE student_id = 'student-maya'").get() as { c: number }
    ).c;
    assert.equal(remainingLocs, 0);

    const ledgerRows = db
      .prepare("SELECT action FROM location_consent_ledger WHERE student_id = 'student-maya' ORDER BY created_at ASC")
      .all() as Array<{ action: string }>;
    assert.equal(ledgerRows.length, beforeLedgerCount + 1);
    assert.ok(ledgerRows.some((r) => r.action === 'GRANTED'));
    assert.ok(ledgerRows.some((r) => r.action === 'RETENTION_UPDATED'));
    assert.ok(ledgerRows.some((r) => r.action === 'REVOKED'));
    assert.ok(ledgerRows.some((r) => r.action === 'HISTORY_PURGED'));

    // Direct SQL UPDATE & DELETE on location_consent_ledger MUST abort via SQLite trigger
    assert.throws(
      () => db.prepare("UPDATE location_consent_ledger SET action = 'FORGED' WHERE student_id = 'student-maya'").run(),
      /append-only/i
    );
    assert.throws(
      () => db.prepare("DELETE FROM location_consent_ledger WHERE student_id = 'student-maya'").run(),
      /append-only/i
    );

    // Direct SQL UPDATE & DELETE on tamper_evident_audit MUST abort via SQLite trigger
    assert.throws(
      () => db.prepare("UPDATE tamper_evident_audit SET action = 'FORGED' WHERE seq = 1").run(),
      /append-only/i
    );
    assert.throws(
      () => db.prepare('DELETE FROM tamper_evident_audit WHERE seq = 1').run(),
      /append-only/i
    );

    // Live hash chain is valid
    const liveChain = verifyTamperEvidentAuditChain();
    assert.equal(liveChain.valid, true);
    assert.ok(liveChain.totalRecords > 5);

    // Simulate offline DB file tampering on a separate copy (drop trigger in isolated copy, mutate row) -> verifyTamperEvidentAuditChain detects exact broken seq!
    const tamperCopyPath = path.join(tempDir, 'tamper-copy.sqlite');
    db.exec(`VACUUM INTO '${tamperCopyPath.replace(/'/g, "''")}'`);
    const copyDb = new Database(tamperCopyPath);
    try {
      copyDb.exec('DROP TRIGGER IF EXISTS trg_tamper_evident_audit_no_update;');
      copyDb.prepare("UPDATE tamper_evident_audit SET result_summary = 'TAMPERED' WHERE seq = 2").run();
      const broken = verifyTamperEvidentAuditChain(copyDb);
      assert.equal(broken.valid, false);
      assert.equal(broken.brokenAtSeq, 2);
    } finally {
      copyDb.close();
    }
  });
});

/* ============================================================================
 * SUITE 5 — MIGRATION V6 -> V7 & BACKUP RECOVERY
 * ========================================================================== */
describe('Workstream 6 — Migration & Backward Compatibility', () => {
  test('5.1 Fresh DB has migrations 1..11 and all 4 append-only triggers', () => {
    const versions = (db.prepare('SELECT version FROM schema_migrations ORDER BY version ASC').all() as Array<{ version: number }>).map(
      (r) => r.version
    );
    assert.deepEqual(versions, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const triggers = db
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'trigger'
           AND (name LIKE 'trg_location_consent_ledger_%' OR name LIKE 'trg_tamper_evident_audit_%')`
      )
      .all() as Array<{ name: string }>;
    assert.equal(triggers.length, 4);
  });

  test('5.2 Schema-v6 database upgrades cleanly to v7 via applyMigrationV7() preserving 100% of legacy rows and runs idempotently', () => {
    const v6Path = path.join(tempDir, 'legacy-v6.sqlite');
    const v6Db = new Database(v6Path);
    try {
      v6Db.exec(`
        CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
        INSERT INTO schema_migrations VALUES (6, 'teacher_ble_gps_schema_v6_emergency_workflow', '2026-01-01T00:00:00.000Z');

        CREATE TABLE teacher_devices (
          id TEXT PRIMARY KEY,
          teacher_id TEXT NOT NULL,
          school_id TEXT NOT NULL,
          device_label TEXT NOT NULL,
          ble_identifier TEXT NOT NULL,
          device_fingerprint TEXT NOT NULL,
          secret_hmac TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          registered_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL
        );
        INSERT INTO teacher_devices VALUES ('tdev-legacy', 'teacher-brooks', 'school-horizon', 'Legacy Tablet', 'BYB-LEG-01', 'fp1', 'sec1', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

        CREATE TABLE proximity_attendance (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          school_id TEXT NOT NULL,
          classroom_id TEXT NOT NULL,
          teacher_id TEXT NOT NULL,
          verification_method TEXT NOT NULL,
          verification_status TEXT NOT NULL,
          rssi_dbm INTEGER,
          signal_quality TEXT,
          device_note TEXT,
          verified_at TEXT NOT NULL,
          corrected_by TEXT,
          correction_reason TEXT,
          corrected_at TEXT
        );
        INSERT INTO proximity_attendance VALUES ('pa-legacy', 'ps-1', 'student-maya', 'school-horizon', 'class-math-5a', 'teacher-brooks', 'teacher_approved_code', 'verified', NULL, 'code', NULL, '2026-01-01T00:00:00.000Z', NULL, NULL, NULL);

        CREATE TABLE device_location_records (
          id TEXT PRIMARY KEY,
          student_id TEXT NOT NULL,
          school_id TEXT NOT NULL,
          encrypted_payload TEXT NOT NULL,
          iv TEXT NOT NULL,
          auth_tag TEXT NOT NULL,
          accuracy_meters REAL,
          battery_level INTEGER,
          source_type TEXT NOT NULL,
          captured_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        INSERT INTO device_location_records VALUES ('loc-legacy', 'student-maya', 'school-horizon', 'AAA', 'BBB', 'CCC', 12, 80, 'browser_geolocation', '2026-01-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z');

        CREATE TABLE guardian_safe_zones (
          id TEXT PRIMARY KEY,
          guardian_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          school_id TEXT NOT NULL,
          zone_name TEXT NOT NULL,
          encrypted_center TEXT NOT NULL,
          iv TEXT NOT NULL,
          auth_tag TEXT NOT NULL,
          radius_meters INTEGER NOT NULL DEFAULT 150,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        INSERT INTO guardian_safe_zones VALUES ('gsz-legacy', 'parent-david', 'student-maya', 'school-horizon', 'Home', 'AAA', 'BBB', 'CCC', 150, 1, '2026-01-01T00:00:00.000Z');

        CREATE TABLE safeguarding_designations (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          role_title TEXT NOT NULL,
          can_activate_emergency INTEGER NOT NULL DEFAULT 1,
          can_view_emergency_gps INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          designated_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE location_consent_ledger (
          id TEXT PRIMARY KEY,
          guardian_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          school_id TEXT NOT NULL,
          action TEXT NOT NULL,
          retention_hours INTEGER NOT NULL,
          step_up_verified INTEGER NOT NULL DEFAULT 0,
          note TEXT,
          created_at TEXT NOT NULL
        );
        INSERT INTO location_consent_ledger VALUES ('lcl-legacy', 'parent-david', 'student-maya', 'school-horizon', 'GRANTED', 24, 1, 'Legacy consent', '2026-01-01T00:00:00.000Z');

        CREATE TABLE tamper_evident_audit (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT UNIQUE NOT NULL,
          actor_id TEXT,
          actor_role TEXT,
          school_id TEXT,
          action TEXT NOT NULL,
          resource_type TEXT NOT NULL,
          resource_id TEXT NOT NULL,
          reason TEXT,
          result_summary TEXT,
          prev_hash TEXT NOT NULL,
          event_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO tamper_evident_audit (id, actor_id, actor_role, school_id, action, resource_type, resource_id, prev_hash, event_hash, created_at)
        VALUES ('tea-legacy', 'admin-owner', 'admin', 'school-horizon', 'LEGACY_EVENT', 'system', 'sys', 'GENESIS', 'abc', '2026-01-01T00:00:00.000Z');
      `);

      // Upgrade v6 -> v7 (and run twice to verify strict idempotency)
      applyMigrationV7(v6Db);
      applyMigrationV7(v6Db);

      const mig7 = v6Db.prepare('SELECT version FROM schema_migrations WHERE version = 7').get();
      assert.ok(mig7, 'Migration v7 recorded');

      const loc = v6Db.prepare("SELECT id, key_version FROM device_location_records WHERE id = 'loc-legacy'").get() as any;
      assert.equal(loc.key_version, 'v1');

      const zone = v6Db.prepare("SELECT id, key_version FROM guardian_safe_zones WHERE id = 'gsz-legacy'").get() as any;
      assert.equal(zone.key_version, 'v1');

      const dev = v6Db.prepare("SELECT id, revoked_at FROM teacher_devices WHERE id = 'tdev-legacy'").get() as any;
      assert.equal(dev.revoked_at, null);

      const pa = v6Db.prepare("SELECT id, hardware_attested FROM proximity_attendance WHERE id = 'pa-legacy'").get() as any;
      assert.equal(pa.hardware_attested, 0);

      // Triggers active on upgraded DB
      assert.throws(() => v6Db.prepare("DELETE FROM location_consent_ledger WHERE id = 'lcl-legacy'").run(), /append-only/i);
      assert.throws(() => v6Db.prepare("UPDATE tamper_evident_audit SET action = 'BAD' WHERE id = 'tea-legacy'").run(), /append-only/i);
    } finally {
      v6Db.close();
    }
  });

  test('5.3 Backup and recovery verification succeeds without data loss', () => {
    const check = verifyDatabaseBackup();
    assert.equal(check.ok, true, check.error);
    assert.ok((check.verifiedTables ?? 0) >= 40, `Expected >=40 tables verified in backup, got ${check.verifiedTables}`);
    assert.ok(check.backupFile && fs.existsSync(path.join(tempBackupDir, check.backupFile)));
  });
});

/* ============================================================================
 * SUITE 6 — HTTP SECURITY HEADERS, PRODUCTION AUTH GUARD & AUDIT ISOLATION
 * ========================================================================== */
describe('Workstream 6 — HTTP Security Headers, Production Demo-Login Guard & Governance Tenant Isolation', () => {
  test('6.1 API responses enforce security headers and no-store cache policy without leaking X-Powered-By', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null, 'X-Powered-By must be disabled');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('permissions-policy')?.includes('camera=()'));
    assert.equal(res.headers.get('x-dns-prefetch-control'), 'off');
    assert.equal(res.headers.get('x-permitted-cross-domain-policies'), 'none');
    assert.ok(res.headers.get('strict-transport-security')?.includes('max-age=31536000'));
    assert.ok(res.headers.get('cache-control')?.includes('no-store'));
    assert.equal(res.headers.get('pragma'), 'no-cache');
  });

  test('6.2 /api/auth/demo-login fails closed (403) when NODE_ENV=production and ALLOW_DEMO_LOGIN is not true', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAllow = process.env.ALLOW_DEMO_LOGIN;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOW_DEMO_LOGIN;
      const blocked = await api('POST', '/api/auth/demo-login', { body: { userId: 'admin-owner' } });
      assert.equal(blocked.status, 403, `Expected 403 in production, got ${blocked.status}: ${blocked.text}`);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevAllow === undefined) delete process.env.ALLOW_DEMO_LOGIN;
      else process.env.ALLOW_DEMO_LOGIN = prevAllow;
    }
  });

  test('6.3 Safeguarding governance audit logs are strictly scoped to the authenticated admin school', async () => {
    const now = new Date().toISOString();
    const willowSchool = db
      .prepare("SELECT id, org_id FROM schools WHERE id != 'school-horizon' LIMIT 1")
      .get() as { id: string; org_id: string };
    assert.ok(willowSchool, 'Expected a second seeded school tenant to exist');

    const willowAdminId = 'admin-willow-sec-test';
    const willowEmail = 'admin.willow.sec@willowbrook.edu';
    db.prepare(
      `INSERT OR IGNORE INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 'Willowbrook Principal', 'admin', 1, ?)`
    ).run(willowAdminId, willowSchool.org_id, willowSchool.id, willowEmail, hashPassword('WillowAdminSec2026!'), now);
    db.prepare(
      `INSERT OR IGNORE INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at)
       VALUES (?, ?, ?, ?, 'admin', 'system', 1, ?)`
    ).run(`ura-${willowAdminId}`, willowAdminId, willowSchool.id, willowSchool.org_id, now);

    const willowToken = await loginEmail(willowEmail, 'WillowAdminSec2026!');
    const govRes = await api('GET', '/api/admin/safeguarding-governance', { token: willowToken });
    assert.equal(govRes.status, 200, govRes.text);
    const foreignLogs = (govRes.json.auditLogs || []).filter(
      (entry: { schoolId?: string | null }) => entry.schoolId !== willowSchool.id
    );
    assert.equal(
      foreignLogs.length,
      0,
      `Expected 0 cross-school audit records for Willowbrook admin, found ${foreignLogs.length}`
    );
  });

  test('6.4 Direct HTTP requests to /data, SQLite files, backups, or .env fail closed with 403', async () => {
    for (const p of [
      '/data/bully_your_bestie.sqlite',
      '/data/backups/byb-backup.sqlite',
      '/%64ata/bully_your_bestie.sqlite',
      '/.env',
      '/.git/HEAD',
      '/anything.sqlite-wal',
    ]) {
      const res = await fetch(`${baseUrl}${p}`);
      const body = await res.text();
      assert.equal(res.status, 403, `Expected 403 for ${p}, got ${res.status}`);
      assert.equal(body.startsWith('SQLite format 3'), false, `SQLite bytes must never be served for ${p}`);
    }
  });
});


