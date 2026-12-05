import crypto from 'node:crypto';
import { db, DB_META } from './db.ts';

/**
 * Custom fail-closed configuration error for GPS encryption key lifecycle.
 * Error messages NEVER contain raw key material or plaintext coordinates.
 */
export class LocationEncryptionConfigError extends Error {
  public readonly code: 'KEY_MISSING' | 'KEY_INVALID' | 'KEY_VERSION_UNKNOWN';

  constructor(code: 'KEY_MISSING' | 'KEY_INVALID' | 'KEY_VERSION_UNKNOWN', message: string) {
    super(message);
    this.name = 'LocationEncryptionConfigError';
    this.code = code;
  }
}

const KEY_ID_PATTERN = /^[a-zA-Z0-9._-]{1,32}$/;
const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;
const ZERO_KEY = Buffer.alloc(32, 0);

function decodeExact32ByteKey(material: string): Buffer | null {
  const trimmed = material.trim();
  if (!trimmed) return null;

  let keyBuf: Buffer | null = null;
  if (HEX_64_PATTERN.test(trimmed)) {
    keyBuf = Buffer.from(trimmed, 'hex');
  } else {
    // Strict base64 check: must round-trip cleanly and decode to exactly 32 bytes (256 bits)
    if (!/^[A-Za-z0-9+/]{43}=?$|^[A-Za-z0-9+/]{44}$/.test(trimmed)) {
      return null;
    }
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === 32 && decoded.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '')) {
      keyBuf = decoded;
    }
  }

  if (!keyBuf || keyBuf.length !== 32) return null;
  // Reject degenerate all-zero keys
  if (crypto.timingSafeEqual(keyBuf, ZERO_KEY)) return null;
  return keyBuf;
}

function parseVersionedKeySpec(rawSpec: string, defaultKeyId: string): { keyVersion: string; key: Buffer } {
  const trimmed = rawSpec.trim();
  if (!trimmed) {
    throw new LocationEncryptionConfigError(
      'KEY_MISSING',
      'LOCATION_ENCRYPTION_KEY is not configured. GPS location storage and retrieval are disabled (fail-closed).'
    );
  }

  let keyVersion = defaultKeyId;
  let material = trimmed;

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx !== -1) {
    keyVersion = trimmed.slice(0, colonIdx).trim();
    material = trimmed.slice(colonIdx + 1).trim();
    if (!KEY_ID_PATTERN.test(keyVersion)) {
      throw new LocationEncryptionConfigError(
        'KEY_INVALID',
        'Invalid LOCATION_ENCRYPTION_KEY version identifier format. Expected alphanumeric key ID (1-32 chars).'
      );
    }
  }

  const key = decodeExact32ByteKey(material);
  if (!key) {
    throw new LocationEncryptionConfigError(
      'KEY_INVALID',
      'Invalid LOCATION_ENCRYPTION_KEY format or length. Must be an exact 32-byte (256-bit) non-zero key encoded as 64 hex chars or 44-char base64, optionally prefixed with "<keyId>:".'
    );
  }

  return { keyVersion, key };
}

export interface LocationKeyRing {
  activeKeyVersion: string;
  activeKey: Buffer;
  keys: Map<string, Buffer>;
}

/**
 * Strictly parses and validates LOCATION_ENCRYPTION_KEY (required) and optional
 * LOCATION_ENCRYPTION_PREVIOUS_KEYS (comma-separated "<keyId>:<keyMaterial>" entries for rotation).
 * Fails closed whenever the active key is missing, malformed, or wrong length.
 * Never generates an ephemeral in-memory fallback key.
 */
export function getLocationKeyRing(): LocationKeyRing {
  const activeRaw = process.env.LOCATION_ENCRYPTION_KEY?.trim() ?? '';
  if (!activeRaw) {
    throw new LocationEncryptionConfigError(
      'KEY_MISSING',
      'LOCATION_ENCRYPTION_KEY is not configured. GPS storage and retrieval are disabled (fail-closed).'
    );
  }

  const primary = parseVersionedKeySpec(activeRaw, 'v1');
  const keys = new Map<string, Buffer>();
  keys.set(primary.keyVersion, primary.key);

  const prevRaw = process.env.LOCATION_ENCRYPTION_PREVIOUS_KEYS?.trim() ?? '';
  if (prevRaw) {
    const entries = prevRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry.includes(':')) {
        throw new LocationEncryptionConfigError(
          'KEY_INVALID',
          'Each entry in LOCATION_ENCRYPTION_PREVIOUS_KEYS must include an explicit "<keyId>:<keyMaterial>" version identifier.'
        );
      }
      const parsed = parseVersionedKeySpec(entry, `prev-${i + 1}`);
      if (!keys.has(parsed.keyVersion)) {
        keys.set(parsed.keyVersion, parsed.key);
      }
    }
  }

  return {
    activeKeyVersion: primary.keyVersion,
    activeKey: primary.key,
    keys,
  };
}

export interface LocationEncryptionStatus {
  configured: boolean;
  source: 'env' | 'unconfigured' | 'invalid';
  activeKeyVersion: string | null;
  keyVersionsLoaded: string[];
  error: string | null;
}

/**
 * Non-throwing diagnostic status check for health, governance, and fail-closed UI messaging.
 * Never exposes key material.
 */
export function getLocationEncryptionStatus(): LocationEncryptionStatus {
  try {
    const ring = getLocationKeyRing();
    return {
      configured: true,
      source: 'env',
      activeKeyVersion: ring.activeKeyVersion,
      keyVersionsLoaded: Array.from(ring.keys.keys()),
      error: null,
    };
  } catch (err) {
    if (err instanceof LocationEncryptionConfigError) {
      return {
        configured: false,
        source: err.code === 'KEY_MISSING' ? 'unconfigured' : 'invalid',
        activeKeyVersion: null,
        keyVersionsLoaded: [],
        error: err.message,
      };
    }
    return {
      configured: false,
      source: 'invalid',
      activeKeyVersion: null,
      keyVersionsLoaded: [],
      error: 'Location encryption configuration is unavailable (fail-closed).',
    };
  }
}

export interface RawLocationPayload {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  deviceLabel?: string | null;
}

function buildLocationAad(keyVersion: string): Buffer {
  return Buffer.from(`byb-location-aes256gcm:${keyVersion}`, 'utf8');
}

export function encryptLocationPayload(payload: RawLocationPayload): {
  encryptedPayload: string;
  iv: string;
  authTag: string;
  keyVersion: string;
} {
  if (
    typeof payload.latitude !== 'number' ||
    typeof payload.longitude !== 'number' ||
    !Number.isFinite(payload.latitude) ||
    !Number.isFinite(payload.longitude) ||
    payload.latitude < -90 ||
    payload.latitude > 90 ||
    payload.longitude < -180 ||
    payload.longitude > 180
  ) {
    throw new Error('Valid numeric coordinates are required for encrypted location storage.');
  }

  const ring = getLocationKeyRing();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ring.activeKey, iv, { authTagLength: 16 });
  cipher.setAAD(buildLocationAad(ring.activeKeyVersion));
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedPayload: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion: ring.activeKeyVersion,
  };
}

export function decryptLocationPayload(
  encryptedPayload: string,
  ivB64: string,
  authTagB64: string,
  keyVersion = 'v1'
): RawLocationPayload | null {
  if (
    typeof encryptedPayload !== 'string' ||
    typeof ivB64 !== 'string' ||
    typeof authTagB64 !== 'string' ||
    typeof keyVersion !== 'string' ||
    !keyVersion.trim()
  ) {
    return null;
  }

  let ring: LocationKeyRing;
  try {
    ring = getLocationKeyRing();
  } catch {
    return null;
  }

  const key = ring.keys.get(keyVersion.trim());
  if (!key) {
    return null;
  }

  try {
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(encryptedPayload, 'base64');

    // Enforce exact AES-256-GCM 96-bit IV and 128-bit authentication tag sizes
    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      return null;
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAAD(buildLocationAad(keyVersion.trim()));
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as RawLocationPayload;
    if (
      typeof parsed?.latitude !== 'number' ||
      typeof parsed?.longitude !== 'number' ||
      !Number.isFinite(parsed.latitude) ||
      !Number.isFinite(parsed.longitude)
    ) {
      return null;
    }
    return parsed;
  } catch {
    // Reject tampered ciphertext, altered auth tags, mismatched AAD, or wrong keys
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

export function verifyTamperEvidentAuditChain(targetDb = db): {
  valid: boolean;
  totalRecords: number;
  brokenAtSeq: number | null;
} {
  const rows = targetDb.prepare('SELECT * FROM tamper_evident_audit ORDER BY seq ASC').all() as any[];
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
