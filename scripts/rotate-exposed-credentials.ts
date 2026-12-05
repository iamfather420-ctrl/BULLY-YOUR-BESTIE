/**
 * BULLY YOUR BESTIE — Production Credential, Session & Device Security Closure Utility
 *
 * Hardened incident-response utility that safely remediates exposed SQLite artifacts without
 * inventing undisclosed passwords, silently breaking physical teacher devices, or exposing
 * secrets in stdout, logs, or version control.
 *
 * Safeguards enforced:
 *   1. Explicit database path validation (refuses default local SQLite path in production mode).
 *   2. Schema & migration preflight (requires Migration v9 tables/columns; fails closed if missing).
 *   3. Pre-modification `PRAGMA integrity_check`.
 *   4. Consistent recoverable SQLite backup (`db.backup`) verified read-only before mutation.
 *   5. Atomic SQLite transaction with automatic full rollback on error:
 *      - Revokes all active sessions in `auth_sessions` and verifies 0 active remain.
 *      - Compares exposed password hashes (from `--exposed-db` or `--exposed-hashes-file`) via
 *        constant-time comparison without logging or displaying any hash.
 *      - Flags matched accounts (`password_reset_required = 1`) so normal login is blocked until
 *        recovered via an expiring, single-use SHA-256-hashed recovery token.
 *      - Flags active `teacher_devices` for secure re-enrollment (`is_active = 0`, `revoked_at`,
 *        `reenrollment_required = 1`), closes open proximity sessions, and issues expiring,
 *        single-use SHA-256-hashed re-enrollment tokens (never silently mutating `secret_hmac`
 *        without a recovery/re-enrollment path).
 *      - Preserves all legitimate users, tenant records, encrypted `device_location_records`,
 *        and append-only `tamper_evident_audit` history.
 *   6. Post-modification `PRAGMA integrity_check` and WAL checkpoint.
 *   7. Out-of-band token delivery envelope is written ONLY when `--recovery-output <path>` is
 *      explicitly specified (file mode 0600, never printed to stdout/stderr).
 *
 * Usage:
 *   bun x tsx scripts/rotate-exposed-credentials.ts \
 *     --db /var/lib/byb/production.sqlite \
 *     --backup-dir /var/backups/byb \
 *     --production \
 *     [--exposed-db /secure/snapshot.sqlite] \
 *     [--issue-recovery-tokens --recovery-output /root/byb-recovery-envelope.json]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const REQUIRED_TABLES = [
  'schema_migrations',
  'organizations',
  'schools',
  'users',
  'auth_sessions',
  'teacher_devices',
  'proximity_sessions',
  'device_location_records',
  'tamper_evident_audit',
  'password_reset_tokens',
  'teacher_device_reenroll_tokens',
] as const;

export const MIN_REQUIRED_SCHEMA_VERSION = 9;

export interface RotationOptions {
  dbPath?: string;
  backupDir?: string;
  production?: boolean;
  exposedDbPath?: string;
  exposedHashesFile?: string;
  blockUserIds?: string[];
  flagTeacherDevices?: boolean;
  issueRecoveryTokens?: boolean;
  tokenTtlMinutes?: number;
  recoveryOutputPath?: string;
  actorId?: string;
  /** Internal test hook used strictly by automated rollback tests */
  simulateFailureAfterRevoke?: boolean;
}

export interface RotationResult {
  ok: boolean;
  dbPath: string;
  backupPath: string;
  backupVerified: boolean;
  rotatedAt: string;
  schemaVersion: number;
  preIntegrity: string[];
  postIntegrity: string[];
  sessionsRevoked: number;
  activeSessionsRemaining: number;
  matchedExposedAccountCount: number;
  accountsBlockedForRecovery: number;
  passwordRecoveryTokensIssued: number;
  teacherDevicesFlaggedForReenrollment: number;
  closedProximitySessions: number;
  deviceReenrollTokensIssued: number;
  recoveryEnvelopeWritten: boolean;
  preservedUsers: number;
  preservedSchools: number;
  preservedEncryptedLocationRecords: number;
  preservedAuditRows: number;
}

interface RecoveryEnvelope {
  generatedAt: string;
  warning: string;
  passwordRecoveryTokens: Array<{
    tokenId: string;
    userId: string;
    email: string;
    schoolId: string;
    expiresAt: string;
    resetToken: string;
  }>;
  teacherDeviceReenrollTokens: Array<{
    tokenId: string;
    oldDeviceId: string;
    teacherId: string;
    schoolId: string;
    deviceLabel: string;
    expiresAt: string;
    reenrollToken: string;
  }>;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function constantTimeHashMatch(candidateHash: string, exposedHashes: string[]): boolean {
  const candBuf = Buffer.from(candidateHash, 'utf8');
  let matched = false;
  for (const exp of exposedHashes) {
    const expBuf = Buffer.from(exp, 'utf8');
    if (candBuf.length === expBuf.length && candBuf.length > 0 && crypto.timingSafeEqual(candBuf, expBuf)) {
      matched = true;
    }
  }
  return matched;
}

function loadExposedPasswordHashes(opts: RotationOptions): string[] {
  const hashes = new Set<string>();

  if (opts.exposedDbPath) {
    const resolved = path.resolve(opts.exposedDbPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Exposed snapshot database not found: ${resolved}`);
    }
    const expDb = new Database(resolved, { readonly: true });
    try {
      const hasUsers = expDb
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'")
        .get();
      if (!hasUsers) {
        throw new Error('Exposed snapshot database does not contain a users table.');
      }
      const rows = expDb.prepare('SELECT password_hash FROM users WHERE password_hash IS NOT NULL').all() as Array<{
        password_hash: string;
      }>;
      for (const r of rows) {
        if (typeof r.password_hash === 'string' && r.password_hash.trim().length > 0) {
          hashes.add(r.password_hash.trim());
        }
      }
    } finally {
      expDb.close();
    }
  }

  if (opts.exposedHashesFile) {
    const resolved = path.resolve(opts.exposedHashesFile);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Exposed hashes file not found: ${resolved}`);
    }
    const lines = fs.readFileSync(resolved, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        hashes.add(trimmed);
      }
    }
  }

  return [...hashes];
}

function resolveTargetDatabasePath(opts: RotationOptions): string {
  const isProdMode = Boolean(opts.production) || process.env.NODE_ENV === 'production';
  const explicitPath = opts.dbPath?.trim() || process.env.BYB_DB_PATH?.trim();

  if (isProdMode && !explicitPath) {
    throw new Error(
      'Production mode requires an explicit database path (--db <path> or BYB_DB_PATH). Refusing to default to a local development SQLite file.'
    );
  }

  const targetPath = explicitPath
    ? path.resolve(explicitPath)
    : path.resolve(process.cwd(), 'data', 'bully_your_bestie.sqlite');

  if (!fs.existsSync(targetPath)) {
    throw new Error(`Target SQLite database file does not exist: ${targetPath}`);
  }
  const stat = fs.statSync(targetPath);
  if (!stat.isFile() || stat.size < 100) {
    throw new Error(`Target path is not a valid SQLite database file: ${targetPath}`);
  }
  return targetPath;
}

function verifySchemaPreflight(db: Database.Database): number {
  const existingTables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
      (row) => row.name
    )
  );
  const missingTables = REQUIRED_TABLES.filter((table) => !existingTables.has(table));
  if (missingTables.length > 0) {
    throw new Error(`Schema preflight failed: missing required table(s): ${missingTables.join(', ')}`);
  }

  const maxVersionRow = db.prepare('SELECT MAX(version) as v FROM schema_migrations').get() as
    | { v: number | null }
    | undefined;
  const schemaVersion = Number(maxVersionRow?.v || 0);
  if (schemaVersion < MIN_REQUIRED_SCHEMA_VERSION) {
    throw new Error(
      `Schema preflight failed: database schema version is v${schemaVersion}, but v${MIN_REQUIRED_SCHEMA_VERSION}+ is required for password recovery and device re-enrollment.`
    );
  }

  const userCols = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!userCols.has('password_reset_required')) {
    throw new Error('Schema preflight failed: users.password_reset_required column is missing.');
  }

  const devCols = new Set(
    (db.prepare('PRAGMA table_info(teacher_devices)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!devCols.has('reenrollment_required')) {
    throw new Error('Schema preflight failed: teacher_devices.reenrollment_required column is missing.');
  }

  return schemaVersion;
}

function verifyIntegrity(db: Database.Database): string[] {
  const rows = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
  const results = rows.map((r) => r.integrity_check);
  if (results.length === 0 || !results.every((status) => status === 'ok')) {
    throw new Error(`SQLite integrity check failed: ${results.join('; ')}`);
  }
  return results;
}

async function createAndVerifyBackup(
  db: Database.Database,
  dbPath: string,
  backupDirOverride?: string
): Promise<{ backupPath: string; backupVerified: boolean }> {
  const backupDir = backupDirOverride
    ? path.resolve(backupDirOverride)
    : path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `byb-pre-rotation-${stamp}-${crypto.randomBytes(3).toString('hex')}.sqlite`);

  const expectedUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const expectedDevices = (db.prepare('SELECT COUNT(*) as c FROM teacher_devices').get() as { c: number }).c;
  const expectedLocations = (db.prepare('SELECT COUNT(*) as c FROM device_location_records').get() as { c: number }).c;
  const expectedAudits = (db.prepare('SELECT COUNT(*) as c FROM tamper_evident_audit').get() as { c: number }).c;

  await db.backup(backupPath);

  const verifyDb = new Database(backupPath, { readonly: true });
  try {
    verifyIntegrity(verifyDb);
    const bUsers = (verifyDb.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const bDevices = (verifyDb.prepare('SELECT COUNT(*) as c FROM teacher_devices').get() as { c: number }).c;
    const bLocations = (verifyDb.prepare('SELECT COUNT(*) as c FROM device_location_records').get() as { c: number }).c;
    const bAudits = (verifyDb.prepare('SELECT COUNT(*) as c FROM tamper_evident_audit').get() as { c: number }).c;
    if (
      bUsers !== expectedUsers ||
      bDevices !== expectedDevices ||
      bLocations !== expectedLocations ||
      bAudits !== expectedAudits
    ) {
      throw new Error('Backup verification failed: row counts in backup do not match primary database.');
    }
  } finally {
    verifyDb.close();
  }

  return { backupPath, backupVerified: true };
}

export async function runCredentialRotation(options: RotationOptions = {}): Promise<RotationResult> {
  const isProdMode = Boolean(options.production) || process.env.NODE_ENV === 'production';
  if (isProdMode && process.env.ALLOW_DEMO_LOGIN === 'true') {
    throw new Error('Production safety preflight failed: ALLOW_DEMO_LOGIN must remain unset in production.');
  }
  if (options.issueRecoveryTokens && !options.recoveryOutputPath) {
    throw new Error(
      'Refusing to issue raw recovery/re-enrollment tokens without an explicit --recovery-output <path> file (tokens are never printed to stdout).'
    );
  }

  const dbPath = resolveTargetDatabasePath(options);
  const exposedHashes = loadExposedPasswordHashes(options);
  const db = new Database(dbPath);

  try {
    db.pragma('foreign_keys = ON');
    const schemaVersion = verifySchemaPreflight(db);
    const preIntegrity = verifyIntegrity(db);
    const { backupPath, backupVerified } = await createAndVerifyBackup(db, dbPath, options.backupDir);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const ttlMinutes = Math.max(5, Math.min(240, Number(options.tokenTtlMinutes ?? 60)));
    const expiresAt = new Date(nowMs + ttlMinutes * 60_000).toISOString();
    const actorId = options.actorId?.trim() || 'system-incident-rotation';
    const explicitBlockIds = new Set((options.blockUserIds || []).map((id) => id.trim()).filter(Boolean));
    const flagTeacherDevices = options.flagTeacherDevices !== false;

    const envelope: RecoveryEnvelope = {
      generatedAt: nowIso,
      warning: 'CONFIDENTIAL ONE-TIME RECOVERY TOKENS — Deliver out-of-band, never commit to Git, and securely delete after delivery.',
      passwordRecoveryTokens: [],
      teacherDeviceReenrollTokens: [],
    };

    const txSummary = db.transaction(() => {
      // 1. Revoke all active sessions
      const revokeRes = db
        .prepare(
          `UPDATE auth_sessions
           SET revoked_at = ?, revoked_reason = 'security_incident_rotation'
           WHERE revoked_at IS NULL`
        )
        .run(nowIso);

      if (options.simulateFailureAfterRevoke) {
        throw new Error('SIMULATED_TRANSACTION_FAILURE_FOR_ROLLBACK_TEST');
      }

      // 2. Compare exposed password hashes in constant time (never logging/printing hashes)
      const allUsers = db
        .prepare('SELECT id, email, school_id, password_hash, is_active FROM users')
        .all() as Array<{
        id: string;
        email: string;
        school_id: string;
        password_hash: string;
        is_active: number;
      }>;

      const matchedUsers: Array<{ id: string; email: string; school_id: string }> = [];
      for (const user of allUsers) {
        const hashMatched = exposedHashes.length > 0 && constantTimeHashMatch(user.password_hash, exposedHashes);
        if (hashMatched || explicitBlockIds.has(user.id)) {
          matchedUsers.push({ id: user.id, email: user.email, school_id: user.school_id });
        }
      }

      const flagUserReset = db.prepare('UPDATE users SET password_reset_required = 1 WHERE id = ?');
      const revokePriorResetTokens = db.prepare(
        `UPDATE password_reset_tokens SET revoked_at = ? WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL`
      );
      const insertResetToken = db.prepare(
        `INSERT INTO password_reset_tokens (id, user_id, school_id, token_hash, issued_by, reason, issued_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let accountsBlockedForRecovery = 0;
      let passwordRecoveryTokensIssued = 0;

      for (const target of matchedUsers) {
        const upd = flagUserReset.run(target.id);
        accountsBlockedForRecovery += Number(upd.changes || 0);
        revokePriorResetTokens.run(nowIso, target.id);

        if (options.issueRecoveryTokens) {
          const tokenId = `prt-${crypto.randomUUID().slice(0, 12)}`;
          const rawToken = `byb_prt_${crypto.randomBytes(24).toString('base64url')}`;
          insertResetToken.run(
            tokenId,
            target.id,
            target.school_id,
            sha256Hex(rawToken),
            actorId,
            'Security incident exposure: mandatory single-use password recovery',
            nowIso,
            expiresAt
          );
          envelope.passwordRecoveryTokens.push({
            tokenId,
            userId: target.id,
            email: target.email,
            schoolId: target.school_id,
            expiresAt,
            resetToken: rawToken,
          });
          passwordRecoveryTokensIssued++;
        }
      }

      // 3. Flag active teacher devices for secure re-enrollment instead of silently mutating secret_hmac
      let teacherDevicesFlaggedForReenrollment = 0;
      let closedProximitySessions = 0;
      let deviceReenrollTokensIssued = 0;

      if (flagTeacherDevices) {
        const activeDevices = db
          .prepare(
            `SELECT id, teacher_id, school_id, device_label
             FROM teacher_devices
             WHERE is_active = 1 AND revoked_at IS NULL`
          )
          .all() as Array<{ id: string; teacher_id: string; school_id: string; device_label: string }>;

        const flagDevice = db.prepare(
          `UPDATE teacher_devices
           SET is_active = 0, revoked_at = ?, reenrollment_required = 1
           WHERE id = ?`
        );
        const closeSessions = db.prepare(
          `UPDATE proximity_sessions
           SET status = 'closed', closed_at = ?
           WHERE teacher_device_id = ? AND status = 'open'`
        );
        const revokePriorReenroll = db.prepare(
          `UPDATE teacher_device_reenroll_tokens
           SET revoked_at = ?
           WHERE old_device_id = ? AND used_at IS NULL AND revoked_at IS NULL`
        );
        const insertReenroll = db.prepare(
          `INSERT INTO teacher_device_reenroll_tokens
           (id, old_device_id, teacher_id, school_id, token_hash, issued_by, reason, issued_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );

        for (const dev of activeDevices) {
          flagDevice.run(nowIso, dev.id);
          teacherDevicesFlaggedForReenrollment++;
          const closed = closeSessions.run(nowIso, dev.id);
          closedProximitySessions += Number(closed.changes || 0);
          revokePriorReenroll.run(nowIso, dev.id);

          if (options.issueRecoveryTokens) {
            const tokenId = `tdre-${crypto.randomUUID().slice(0, 12)}`;
            const rawToken = `byb_tdre_${crypto.randomBytes(24).toString('base64url')}`;
            insertReenroll.run(
              tokenId,
              dev.id,
              dev.teacher_id,
              dev.school_id,
              sha256Hex(rawToken),
              actorId,
              'Security incident exposure: teacher BLE device re-enrollment required',
              nowIso,
              expiresAt
            );
            envelope.teacherDeviceReenrollTokens.push({
              tokenId,
              oldDeviceId: dev.id,
              teacherId: dev.teacher_id,
              schoolId: dev.school_id,
              deviceLabel: dev.device_label,
              expiresAt,
              reenrollToken: rawToken,
            });
            deviceReenrollTokensIssued++;
          }
        }
      }

      const activeSessionsRemaining = (
        db.prepare('SELECT COUNT(*) as c FROM auth_sessions WHERE revoked_at IS NULL').get() as { c: number }
      ).c;
      if (activeSessionsRemaining !== 0) {
        throw new Error(`Post-revocation invariant violated: ${activeSessionsRemaining} active sessions remain.`);
      }

      const preservedUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      const preservedSchools = (db.prepare('SELECT COUNT(*) as c FROM schools').get() as { c: number }).c;
      const preservedEncryptedLocationRecords = (
        db.prepare('SELECT COUNT(*) as c FROM device_location_records').get() as { c: number }
      ).c;
      const preservedAuditRows = (
        db.prepare('SELECT COUNT(*) as c FROM tamper_evident_audit').get() as { c: number }
      ).c;

      return {
        sessionsRevoked: Number(revokeRes.changes || 0),
        activeSessionsRemaining,
        matchedExposedAccountCount: matchedUsers.length,
        accountsBlockedForRecovery,
        passwordRecoveryTokensIssued,
        teacherDevicesFlaggedForReenrollment,
        closedProximitySessions,
        deviceReenrollTokensIssued,
        preservedUsers,
        preservedSchools,
        preservedEncryptedLocationRecords,
        preservedAuditRows,
      };
    })();

    let recoveryEnvelopeWritten = false;
    if (options.issueRecoveryTokens && options.recoveryOutputPath) {
      const outPath = path.resolve(options.recoveryOutputPath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2), { mode: 0o600 });
      fs.chmodSync(outPath, 0o600);
      recoveryEnvelopeWritten = true;
    }

    const postIntegrity = verifyIntegrity(db);
    db.pragma('wal_checkpoint(TRUNCATE)');

    return {
      ok: true,
      dbPath,
      backupPath,
      backupVerified,
      rotatedAt: nowIso,
      schemaVersion,
      preIntegrity,
      postIntegrity,
      recoveryEnvelopeWritten,
      ...txSummary,
    };
  } finally {
    db.close();
  }
}

function parseCliArgs(argv: string[]): RotationOptions {
  const opts: RotationOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--db' && argv[i + 1]) opts.dbPath = argv[++i];
    else if (arg === '--backup-dir' && argv[i + 1]) opts.backupDir = argv[++i];
    else if (arg === '--production') opts.production = true;
    else if (arg === '--exposed-db' && argv[i + 1]) opts.exposedDbPath = argv[++i];
    else if (arg === '--exposed-hashes-file' && argv[i + 1]) opts.exposedHashesFile = argv[++i];
    else if (arg === '--block-user-ids' && argv[i + 1]) opts.blockUserIds = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--skip-teacher-devices') opts.flagTeacherDevices = false;
    else if (arg === '--issue-recovery-tokens') opts.issueRecoveryTokens = true;
    else if (arg === '--recovery-output' && argv[i + 1]) opts.recoveryOutputPath = argv[++i];
    else if (arg === '--ttl-minutes' && argv[i + 1]) opts.tokenTtlMinutes = Number(argv[++i]);
    else if (arg === '--actor-id' && argv[i + 1]) opts.actorId = argv[++i];
  }
  return opts;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCredentialRotation(parseCliArgs(process.argv.slice(2)))
    .then((result) => {
      // Output strictly sanitized operational counts (never prints hashes, tokens, or secrets)
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((err) => {
      console.error(`Rotation aborted safely: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
