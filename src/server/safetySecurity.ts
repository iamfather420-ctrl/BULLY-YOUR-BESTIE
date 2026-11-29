import crypto from 'node:crypto';
import { db, DB_META } from './db.ts';

// AES-256-GCM encryption key for sensitive location records at rest.
// Uses server-side LOCATION_ENCRYPTION_KEY when configured; falls back to ephemeral in-memory key.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

export function getLocationEncryptionKeyInfo(): { key: Buffer; source: 'env' | 'ephemeral' } {
  const envVal = process.env.LOCATION_ENCRYPTION_KEY?.trim();
  if (envVal && envVal.length >= 16) {
    return {
      key: crypto.createHash('sha256').update(envVal).digest(),
      source: 'env',
    };
  }
  return {
    key: EPHEMERAL_FALLBACK_KEY,
    source: 'ephemeral',
  };
}

export interface RawLocationPayload {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  deviceLabel?: string | null;
}

export function encryptLocationPayload(payload: RawLocationPayload): {
  encryptedPayload: string;
  iv: string;
  authTag: string;
} {
  const { key } = getLocationEncryptionKeyInfo();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedPayload: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptLocationPayload(
  encryptedPayload: string,
  ivB64: string,
  authTagB64: string
): RawLocationPayload | null {
  try {
    const { key } = getLocationEncryptionKeyInfo();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(authTagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedPayload, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as RawLocationPayload;
  } catch {
    return null;
  }
}

// Cryptographic proximity beacon signature & nonce hashing (anti-impersonation & anti-replay)
export function computeBeaconProof(deviceSecret: string, sessionId: string, beaconToken: string, nonce: string): string {
  return crypto
    .createHmac('sha256', deviceSecret)
    .update(`${sessionId}|${beaconToken}|${nonce}`)
    .digest('hex');
}

export function hashProximityNonce(sessionId: string, studentId: string, nonce: string): string {
  return crypto
    .createHash('sha256')
    .update(`${sessionId}|${studentId}|${nonce}`)
    .digest('hex');
}

export function generateFallbackCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

// Short-lived Step-Up authentication token (5-minute validity) for sensitive operations
const STEP_UP_SECRET =
  process.env.STEP_UP_SECRET?.trim() ||
  process.env.SESSION_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');

export function signStepUpToken(userId: string, purpose: string): { token: string; expiresAt: string } {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ sub: userId, purpose, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', STEP_UP_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyStepUpToken(token: string | undefined, expectedUserId: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', STEP_UP_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub: string;
      exp: number;
    };
    return parsed.sub === expectedUserId && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

// Tamper-evident hash-chained audit logging for location, proximity, and emergency access
export function appendTamperEvidentAudit(params: {
  actorId?: string | null;
  actorRole?: string | null;
  schoolId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  reason?: string | null;
  resultSummary?: string | null;
}): { id: string; eventHash: string } {
  const id = `teaud-${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  try {
    const last = db
      .prepare('SELECT event_hash FROM tamper_evident_audit ORDER BY seq DESC LIMIT 1')
      .get() as { event_hash: string } | undefined;
    const prevHash = last?.event_hash || 'GENESIS_BYB_AUDIT_CHAIN_V1';
    const canonical = [
      prevHash,
      id,
      params.actorId ?? '',
      params.actorRole ?? '',
      params.schoolId ?? '',
      params.action,
      params.resourceType,
      params.resourceId ?? '',
      params.reason ?? '',
      params.resultSummary ?? '',
      createdAt,
    ].join('|');
    const eventHash = crypto.createHash('sha256').update(canonical).digest('hex');

    db.prepare(
      `INSERT INTO tamper_evident_audit (id, actor_id, actor_role, school_id, action, resource_type, resource_id, reason, result_summary, prev_hash, event_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.actorId ?? null,
      params.actorRole ?? null,
      params.schoolId ?? null,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      params.reason ? String(params.reason).slice(0, 400) : null,
      params.resultSummary ? String(params.resultSummary).slice(0, 400) : null,
      prevHash,
      eventHash,
      createdAt
    );
    return { id, eventHash };
  } catch {
    DB_META.queryErrors += 1;
    return { id, eventHash: '' };
  }
}

export function verifyTamperEvidentAuditChain(): {
  valid: boolean;
  totalRecords: number;
  brokenAtSeq: number | null;
} {
  const rows = db.prepare('SELECT * FROM tamper_evident_audit ORDER BY seq ASC').all() as any[];
  let expectedPrev = 'GENESIS_BYB_AUDIT_CHAIN_V1';
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return { valid: false, totalRecords: rows.length, brokenAtSeq: row.seq };
    }
    const canonical = [
      row.prev_hash,
      row.id,
      row.actor_id ?? '',
      row.actor_role ?? '',
      row.school_id ?? '',
      row.action,
      row.resource_type,
      row.resource_id ?? '',
      row.reason ?? '',
      row.result_summary ?? '',
      row.created_at,
    ].join('|');
    const recomputed = crypto.createHash('sha256').update(canonical).digest('hex');
    if (recomputed !== row.event_hash) {
      return { valid: false, totalRecords: rows.length, brokenAtSeq: row.seq };
    }
    expectedPrev = row.event_hash;
  }
  return { valid: true, totalRecords: rows.length, brokenAtSeq: null };
}

export type LocationFreshnessStatus = 'CURRENT' | 'LAST_KNOWN' | 'STALE' | 'UNAVAILABLE';

export function classifyLocationFreshness(capturedAtIso: string | null | undefined): {
  status: LocationFreshnessStatus;
  ageMinutes: number | null;
} {
  if (!capturedAtIso) return { status: 'UNAVAILABLE', ageMinutes: null };
  const capturedMs = Date.parse(capturedAtIso);
  if (Number.isNaN(capturedMs)) return { status: 'UNAVAILABLE', ageMinutes: null };
  const ageMinutes = Math.max(0, Math.round((Date.now() - capturedMs) / 60000));
  if (ageMinutes <= 5) return { status: 'CURRENT', ageMinutes };
  if (ageMinutes <= 60) return { status: 'LAST_KNOWN', ageMinutes };
  return { status: 'STALE', ageMinutes };
}

export function purgeExpiredLocationRecords(): number {
  const now = new Date().toISOString();
  const info = db.prepare('DELETE FROM device_location_records WHERE expires_at <= ?').run(now);
  return Number(info.changes || 0);
}
