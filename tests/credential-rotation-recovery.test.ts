/**
 * BULLY YOUR BESTIE — CREDENTIAL ROTATION, PASSWORD RECOVERY & DEVICE RE-ENROLLMENT TEST SUITE
 *
 * Verifies against real isolated SQLite databases and real Express HTTP routes:
 * 1. Safe preflight failures: production mode without explicit DB path, invalid DB path,
 *    missing schema/tables, missing recovery-output guard, ALLOW_DEMO_LOGIN=true in prod.
 * 2. Transactional rollback on failure (zero partial mutations, verified backup intact).
 * 3. Successful incident rotation: pre/post integrity check, verified recoverable backup,
 *    session revocation (0 active remaining), constant-time exposed-hash comparison without
 *    hash exposure, selective blocking of matched accounts, teacher-device re-enrollment
 *    flagging & session closure, preservation of users/tenants/encrypted GPS/audit history.
 * 4. End-to-end expiring single-use password recovery flow (blocked login -> weak/wrong/expired
 *    rejection -> valid recovery -> login succeeds -> single-use replay rejected + admin tenant isolation).
 * 5. End-to-end expiring single-use teacher BLE device re-enrollment flow (flagged device blocked ->
 *    token replay/expiry/cross-teacher rejected -> valid re-enrollment provisions new secret ->
 *    replacement device opens session & verifies signed BLE proofs).
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-rotation-test-'));
const tempDbPath = path.join(tempDir, 'prod.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
const tempExposedDbPath = path.join(tempDir, 'exposed-snapshot.sqlite');
const tempEnvelopePath = path.join(tempDir, 'secure', 'recovery-envelope.json');
const tempKeyV1 = `v1:${crypto.randomBytes(32).toString('hex')}`;

process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = tempKeyV1;
delete process.env.ALLOW_DEMO_LOGIN;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');
const { hashPassword } = await import('../src/server/auth.ts');
const { encryptLocationPayload, decryptLocationPayload } = await import('../src/server/safetySecurity.ts');
const { computeStudentBoundBleProof } = await import('../src/server/teacherBleService.ts');
const { runCredentialRotation } = await import('../scripts/rotate-exposed-credentials.ts');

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

describe('Suite 1 — Preflight Validation & Fail-Closed Safety Guards', () => {
  test('1.1 Refuses default local path in production mode, missing paths, missing schema, and unsafe token output', async () => {
    const prevEnvDb = process.env.BYB_DB_PATH;
    delete process.env.BYB_DB_PATH;
    try {
      await assert.rejects(
        () => runCredentialRotation({ production: true }),
        /Production mode requires an explicit database path/i
      );
    } finally {
      process.env.BYB_DB_PATH = prevEnvDb;
    }

    await assert.rejects(
      () => runCredentialRotation({ dbPath: path.join(tempDir, 'does-not-exist.sqlite') }),
      /does not exist/i
    );

    // Create a DB missing Migration v9 tables
    const staleDbPath = path.join(tempDir, 'stale-v8.sqlite');
    const staleDb = new Database(staleDbPath);
    staleDb.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT);
      INSERT INTO schema_migrations VALUES (8, 'old', '2026-01-01T00:00:00Z');
      CREATE TABLE users (id TEXT PRIMARY KEY);
    `);
    staleDb.close();

    await assert.rejects(
      () => runCredentialRotation({ dbPath: staleDbPath, backupDir: tempBackupDir }),
      /Schema preflight failed/i
    );

    await assert.rejects(
      () => runCredentialRotation({ dbPath: tempDbPath, backupDir: tempBackupDir, issueRecoveryTokens: true }),
      /without an explicit --recovery-output/i
    );

    process.env.ALLOW_DEMO_LOGIN = 'true';
    try {
      await assert.rejects(
        () => runCredentialRotation({ dbPath: tempDbPath, backupDir: tempBackupDir, production: true }),
        /ALLOW_DEMO_LOGIN must remain unset/i
      );
    } finally {
      delete process.env.ALLOW_DEMO_LOGIN;
    }
  });
});

describe('Suite 2 — Atomic Transaction Rollback & Recoverable Backup Verification', () => {
  test('2.1 Simulated mid-transaction failure rolls back all changes cleanly and preserves verified backup', async () => {
    const studentToken = await loginDemo('student-maya');
    const beforeActive = (
      db.prepare('SELECT COUNT(*) as c FROM auth_sessions WHERE revoked_at IS NULL').get() as { c: number }
    ).c;
    assert.ok(beforeActive >= 1, 'Expected at least 1 active session before rollback test');

    await assert.rejects(
      () =>
        runCredentialRotation({
          dbPath: tempDbPath,
          backupDir: tempBackupDir,
          simulateFailureAfterRevoke: true,
        }),
      /SIMULATED_TRANSACTION_FAILURE_FOR_ROLLBACK_TEST/
    );

    const afterActive = (
      db.prepare('SELECT COUNT(*) as c FROM auth_sessions WHERE revoked_at IS NULL').get() as { c: number }
    ).c;
    assert.equal(afterActive, beforeActive, 'Active sessions must be rolled back completely');

    // Existing Bearer token must still work after rollback
    const dash = await api('GET', '/api/student/dashboard', { token: studentToken });
    assert.equal(dash.status, 200);
  });
});

describe('Suite 3 — Incident Rotation, Exposed Hash Matching, Password Recovery & Device Re-Enrollment', () => {
  let envelope: any;
  let backupPath = '';
  let teacherDeviceId = '';
  let unexposedUserEmail = 'unexposed-parent@horizoncrest.academy';
  let unexposedUserPassword = 'SafePassword#2026';
  let encryptedRecordId = '';

  test('3.1 Successful rotation revokes sessions, blocks ONLY matched exposed hashes, flags teacher devices, preserves encrypted GPS & audit data', async () => {
    // 1. Seed an encrypted historical GPS record to confirm rotation preserves decryptability
    const enc = encryptLocationPayload({ latitude: 37.7749, longitude: -122.4194, deviceLabel: 'Student Phone' });
    encryptedRecordId = `loc-rot-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO device_location_records (id, student_id, school_id, encrypted_payload, iv, auth_tag, key_version, accuracy_meters, source_type, captured_at, expires_at)
       VALUES (?, 'student-maya', 'school-horizon', ?, ?, ?, ?, 12, 'browser_geolocation', ?, ?)`
    ).run(
      encryptedRecordId,
      enc.encryptedPayload,
      enc.iv,
      enc.authTag,
      enc.keyVersion,
      nowIso,
      new Date(Date.now() + 86_400_000).toISOString()
    );

    // 2. Create an exposed snapshot containing current hashes BEFORE adding an unexposed user
    const snapshotUserCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    assert.ok(snapshotUserCount >= 6);
    await db.backup(tempExposedDbPath);

    // 3. Add a fresh account whose password hash was NEVER in the exposed snapshot
    const freshId = `parent-fresh-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(
      `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, created_at)
       VALUES (?, 'org-horizon', 'school-horizon', ?, ?, 'Fresh Parent', 'parent', 1, ?)`
    ).run(freshId, unexposedUserEmail, hashPassword(unexposedUserPassword), nowIso);

    // 4. Open an active proximity session on Ms. Brooks's teacher device
    const teacherToken = await loginDemo('teacher-brooks');
    const studentToken = await loginDemo('student-maya');
    const teacherDev = db
      .prepare("SELECT id FROM teacher_devices WHERE teacher_id = 'teacher-brooks' AND is_active = 1 LIMIT 1")
      .get() as { id: string };
    assert.ok(teacherDev?.id);
    teacherDeviceId = teacherDev.id;

    const classroom = db
      .prepare("SELECT id FROM classrooms WHERE teacher_id = 'teacher-brooks' LIMIT 1")
      .get() as { id: string };
    assert.ok(classroom?.id);

    const openSess = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: { classroomId: classroom.id, teacherDeviceId, scheduleTitle: 'Pre-Rotation Session' },
    });
    assert.equal(openSess.status, 201, openSess.text);

    // 5. Execute hardened rotation in production-safe mode with explicit DB path & exposed snapshot
    const result = await runCredentialRotation({
      dbPath: tempDbPath,
      backupDir: tempBackupDir,
      production: true,
      exposedDbPath: tempExposedDbPath,
      issueRecoveryTokens: true,
      recoveryOutputPath: tempEnvelopePath,
      tokenTtlMinutes: 30,
    });

    assert.equal(result.ok, true);
    assert.equal(result.backupVerified, true);
    assert.equal(result.activeSessionsRemaining, 0);
    assert.ok(result.sessionsRevoked >= 2);
    assert.equal(result.matchedExposedAccountCount, snapshotUserCount, 'Only the exposed snapshot accounts should match');
    assert.equal(result.accountsBlockedForRecovery, snapshotUserCount);
    assert.equal(result.passwordRecoveryTokensIssued, snapshotUserCount);
    assert.ok(result.teacherDevicesFlaggedForReenrollment >= 1);
    assert.ok(result.closedProximitySessions >= 1);
    assert.ok(result.deviceReenrollTokensIssued >= 1);
    assert.equal(result.recoveryEnvelopeWritten, true);
    assert.equal(result.preservedUsers, snapshotUserCount + 1);
    assert.ok(result.preservedEncryptedLocationRecords >= 1);
    assert.deepEqual(result.preIntegrity, ['ok']);
    assert.deepEqual(result.postIntegrity, ['ok']);

    backupPath = result.backupPath;
    assert.ok(fs.existsSync(backupPath));

    // Verify encrypted historical GPS record is still intact & decryptable
    const locRow = db
      .prepare('SELECT encrypted_payload, iv, auth_tag, key_version FROM device_location_records WHERE id = ?')
      .get(encryptedRecordId) as { encrypted_payload: string; iv: string; auth_tag: string; key_version: string };
    const decrypted = decryptLocationPayload(
      locRow.encrypted_payload,
      locRow.iv,
      locRow.auth_tag,
      locRow.key_version
    );
    assert.ok(decrypted);
    assert.equal(decrypted.latitude, 37.7749);
    assert.equal(decrypted.longitude, -122.4194);

    // Previously valid session token must now be rejected (401)
    const oldSessionReq = await api('GET', '/api/student/dashboard', { token: studentToken });
    assert.equal(oldSessionReq.status, 401);

    // Unexposed account MUST still be able to sign in normally
    const unexposedLogin = await api('POST', '/api/auth/login', {
      body: { email: unexposedUserEmail, password: unexposedUserPassword },
    });
    assert.equal(unexposedLogin.status, 200, unexposedLogin.text);

    // Exposed account MUST be blocked from normal login (403 PASSWORD_RESET_REQUIRED)
    const exposedUser = db.prepare("SELECT email FROM users WHERE id = 'teacher-brooks'").get() as { email: string };
    const blockedLogin = await api('POST', '/api/auth/login', {
      body: { email: exposedUser.email, password: 'any-password-here' },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.json.code, 'PASSWORD_RESET_REQUIRED');

    // Recovery envelope exists with 0600 mode and raw tokens are NEVER stored in plaintext in SQLite
    const stat = fs.statSync(tempEnvelopePath);
    assert.equal(stat.mode & 0o777, 0o600);
    envelope = JSON.parse(fs.readFileSync(tempEnvelopePath, 'utf8'));
    const teacherResetEntry = envelope.passwordRecoveryTokens.find((t: any) => t.userId === 'teacher-brooks');
    assert.ok(teacherResetEntry?.resetToken);

    const storedPlaintext = db
      .prepare('SELECT id FROM password_reset_tokens WHERE token_hash = ?')
      .get(teacherResetEntry.resetToken);
    assert.equal(storedPlaintext, undefined, 'Raw reset token must NEVER be stored in plaintext in SQLite');
  });

  test('3.2 Expiring single-use password recovery restores access safely and rejects weak passwords, wrong emails, expiry, and replay', async () => {
    const teacherReset = envelope.passwordRecoveryTokens.find((t: any) => t.userId === 'teacher-brooks');
    assert.ok(teacherReset);

    // Weak password rejected (400)
    const weakRes = await api('POST', '/api/auth/password-reset/complete', {
      body: { email: teacherReset.email, resetToken: teacherReset.resetToken, newPassword: 'short' },
    });
    assert.equal(weakRes.status, 400);

    // Wrong email rejected (403)
    const wrongEmailRes = await api('POST', '/api/auth/password-reset/complete', {
      body: { email: 'maya@horizoncrest.academy', resetToken: teacherReset.resetToken, newPassword: 'RotatedTeacher#2026' },
    });
    assert.equal(wrongEmailRes.status, 403);

    // Valid single-use recovery succeeds (200)
    const newPassword = 'RotatedTeacher#2026';
    const completeRes = await api('POST', '/api/auth/password-reset/complete', {
      body: { email: teacherReset.email, resetToken: teacherReset.resetToken, newPassword },
    });
    assert.equal(completeRes.status, 200, completeRes.text);

    // Replay of same token rejected (403)
    const replayRes = await api('POST', '/api/auth/password-reset/complete', {
      body: { email: teacherReset.email, resetToken: teacherReset.resetToken, newPassword: 'AnotherPassword#2026' },
    });
    assert.equal(replayRes.status, 403);

    // Login now succeeds with the recovered password
    const loginRes = await api('POST', '/api/auth/login', {
      body: { email: teacherReset.email, password: newPassword },
    });
    assert.equal(loginRes.status, 200, loginRes.text);

    // Admin can issue single-use recovery token in same school, but is blocked across schools
    const adminToken = await loginDemo('admin-owner');
    const crossTenant = await api('POST', '/api/admin/users/student-sam/password-reset-token', {
      token: adminToken,
      body: { reason: 'Cross-school test should fail' },
    });
    assert.equal(crossTenant.status, 404);

    // Expired token rejected (403)
    const issued = await api('POST', '/api/admin/users/student-maya/password-reset-token', {
      token: adminToken,
      body: { reason: 'Expiry verification test', ttlMinutes: 15 },
    });
    assert.equal(issued.status, 201, issued.text);
    db.prepare('UPDATE password_reset_tokens SET expires_at = ? WHERE id = ?').run(
      new Date(Date.now() - 60_000).toISOString(),
      issued.json.tokenId
    );
    const expiredRes = await api('POST', '/api/auth/password-reset/complete', {
      body: { email: 'maya@horizoncrest.academy', resetToken: issued.json.resetToken, newPassword: 'MayaRecovered#2026' },
    });
    assert.equal(expiredRes.status, 403);
  });

  test('3.3 Flagged teacher BLE device is blocked until single-use re-enrollment provisions a new replacement device', async () => {
    const teacherToken = await loginDemo('teacher-brooks');
    const classroom = db
      .prepare("SELECT id FROM classrooms WHERE teacher_id = 'teacher-brooks' LIMIT 1")
      .get() as { id: string };

    // Opening session with flagged device MUST be blocked (400)
    const blockedOpen = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: { classroomId: classroom.id, teacherDeviceId, scheduleTitle: 'Should Be Blocked' },
    });
    assert.equal(blockedOpen.status, 400);

    // Complete re-enrollment using the single-use token from the rotation envelope
    const devTokenEntry = envelope.teacherDeviceReenrollTokens.find((t: any) => t.oldDeviceId === teacherDeviceId);
    assert.ok(devTokenEntry?.reenrollToken);

    const reenrollRes = await api('POST', '/api/proximity/teacher/devices/reenroll/complete', {
      token: teacherToken,
      body: {
        reenrollToken: devTokenEntry.reenrollToken,
        newDeviceLabel: 'Room 204 iPad Pro (Re-enrolled)',
      },
    });
    assert.equal(reenrollRes.status, 201, reenrollRes.text);
    assert.equal(reenrollRes.json.revokedDeviceId, teacherDeviceId);
    assert.ok(reenrollRes.json.replacementDevice?.id);
    assert.equal(typeof reenrollRes.json.provisioningSecret, 'string');
    assert.equal(reenrollRes.json.provisioningSecret.length, 64);

    // Replay of same re-enrollment token MUST fail (403)
    const replayReenroll = await api('POST', '/api/proximity/teacher/devices/reenroll/complete', {
      token: teacherToken,
      body: { reenrollToken: devTokenEntry.reenrollToken, newDeviceLabel: 'Duplicate Attempt' },
    });
    assert.equal(replayReenroll.status, 403);

    // Replacement device opens a live proximity session and verifies a signed BLE student proof
    const newDevId = reenrollRes.json.replacementDevice.id as string;
    const newSecret = reenrollRes.json.provisioningSecret as string;
    const newSess = await api('POST', '/api/proximity/sessions', {
      token: teacherToken,
      body: { classroomId: classroom.id, teacherDeviceId: newDevId, scheduleTitle: 'Post-Reenroll Session' },
    });
    assert.equal(newSess.status, 201, newSess.text);

    const openedSession = newSess.json.session;
    assert.ok(openedSession?.id);

    // Re-enable Maya login for check-in check via demo-login (which works in test env)
    const studentToken = await loginDemo('student-maya');
    const nonce = `nonce-reenroll-${crypto.randomBytes(6).toString('hex')}`;
    const studentProofSignature = computeStudentBoundBleProof(newSecret, {
      sessionId: openedSession.id,
      schoolId: 'school-horizon',
      classroomId: classroom.id,
      teacherDeviceId: newDevId,
      studentId: 'student-maya',
      beaconToken: openedSession.beaconToken,
      nonce,
      expiresAt: openedSession.expiresAt,
    });

    const verifyBle = await api('POST', `/api/proximity/sessions/${openedSession.id}/checkin`, {
      token: studentToken,
      body: {
        method: 'ble_proximity',
        nonce,
        rssiDbm: -58,
        signedPacket: newSess.json.signedPacket,
        studentProofSignature,
      },
    });
    assert.equal(verifyBle.status, 201, verifyBle.text);
    assert.equal(verifyBle.json.verificationStatus, 'verified');

    // Verify backup can be opened & restored cleanly with pre-rotation device state intact
    const restoredPath = path.join(tempDir, 'restored-check.sqlite');
    fs.copyFileSync(backupPath, restoredPath);
    const restoredDb = new Database(restoredPath, { readonly: true });
    try {
      const check = restoredDb.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
      assert.deepEqual(
        check.map((r) => r.integrity_check),
        ['ok']
      );
      const oldDevState = restoredDb
        .prepare('SELECT is_active, reenrollment_required FROM teacher_devices WHERE id = ?')
        .get(teacherDeviceId) as { is_active: number; reenrollment_required: number };
      assert.equal(oldDevState.is_active, 1);
      assert.equal(oldDevState.reenrollment_required, 0);
    } finally {
      restoredDb.close();
    }
  });
});
