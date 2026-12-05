/**
 * BULLY YOUR BESTIE — Production Credential, Session & Device Secret Rotation Tool
 *
 * Safely remediates exposed SQLite artifacts without destroying legitimate user data
 * or encrypted historical GPS records:
 *   1. Revokes all active sessions in `auth_sessions`.
 *   2. Rotates `secret_hmac` on every `teacher_devices` record using 32-byte CSPRNG hex.
 *   3. Optionally rotates password hashes for accounts whose hashes were exposed
 *      (`--reset-exposed-passwords`), forcing password resets without printing secrets.
 *   4. Verifies SQLite integrity and flushes WAL checkpoint cleanly.
 *
 * Usage:
 *   bun x tsx scripts/rotate-exposed-credentials.ts [--db data/bully_your_bestie.sqlite] [--reset-exposed-passwords]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

function parseArgs(argv: string[]) {
  let dbPath = process.env.BYB_DB_PATH || path.resolve(process.cwd(), 'data', 'bully_your_bestie.sqlite');
  let resetExposedPasswords = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--db' && argv[i + 1]) {
      dbPath = path.resolve(argv[++i]);
    } else if (arg === '--reset-exposed-passwords') {
      resetExposedPasswords = true;
    }
  }
  return { dbPath, resetExposedPasswords };
}

function hashScryptPassword(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function main() {
  const { dbPath, resetExposedPasswords } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found: ${dbPath}`);
    process.exit(1);
  }

  const db = new Database(dbPath);
  const nowIso = new Date().toISOString();

  const summary = db.transaction(() => {
    const revokeResult = db
      .prepare(
        `UPDATE auth_sessions
         SET revoked_at = ?, revoked_reason = 'security_incident_rotation'
         WHERE revoked_at IS NULL`
      )
      .run(nowIso);

    const devices = db.prepare('SELECT id FROM teacher_devices').all() as Array<{ id: string }>;
    const updateDevice = db.prepare('UPDATE teacher_devices SET secret_hmac = ? WHERE id = ?');
    for (const device of devices) {
      const freshSecret = crypto.randomBytes(32).toString('hex');
      updateDevice.run(freshSecret, device.id);
    }

    let passwordsRotated = 0;
    if (resetExposedPasswords) {
      const users = db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
      const updatePwd = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
      for (const user of users) {
        // Assign an unguessable CSPRNG password hash so previously exposed hashes are invalidated immediately.
        const randomPassword = crypto.randomBytes(32).toString('base64url');
        updatePwd.run(hashScryptPassword(randomPassword), user.id);
        passwordsRotated++;
      }
    }

    const activeSessionsRemaining = (
      db.prepare('SELECT COUNT(*) as c FROM auth_sessions WHERE revoked_at IS NULL').get() as { c: number }
    ).c;

    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const locationRecordsCount = (
      db.prepare('SELECT COUNT(*) as c FROM device_location_records').get() as { c: number }
    ).c;

    return {
      dbPath,
      rotatedAt: nowIso,
      sessionsRevoked: revokeResult.changes,
      activeSessionsRemaining,
      teacherDevicesRotated: devices.length,
      passwordsRotated,
      preservedUsers: userCount,
      preservedEncryptedLocationRecords: locationRecordsCount,
    };
  })();

  const integrity = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();

  console.log(
    JSON.stringify(
      {
        ok: integrity.every((row) => row.integrity_check === 'ok') && summary.activeSessionsRemaining === 0,
        ...summary,
        integrity: integrity.map((row) => row.integrity_check),
      },
      null,
      2
    )
  );
}

main();
