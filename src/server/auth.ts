import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import { appendTamperEvidentAudit } from './safetySecurity.ts';
import {
  getSchoolIsolationMode,
  getUserEffectivePermissions,
  type TenantContext,
} from './rbac.ts';
import type { PermissionKey, UserRole } from '../shared/types.ts';

let cachedFallbackSecret: string | null = null;

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (cachedFallbackSecret) {
    return cachedFallbackSecret;
  }
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS system_runtime_secrets (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    const existing = db
      .prepare("SELECT value FROM system_runtime_secrets WHERE key = 'session_hmac_secret'")
      .get() as { value: string } | undefined;
    if (existing?.value && existing.value.length >= 32) {
      cachedFallbackSecret = existing.value;
      return cachedFallbackSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(
      `INSERT OR IGNORE INTO system_runtime_secrets (key, value, created_at)
       VALUES ('session_hmac_secret', ?, ?)`
    ).run(generated, new Date().toISOString());
    const stored = db
      .prepare("SELECT value FROM system_runtime_secrets WHERE key = 'session_hmac_secret'")
      .get() as { value: string } | undefined;
    cachedFallbackSecret = stored?.value || generated;
    return cachedFallbackSecret;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface SessionPayload {
  sub: string;
  email: string;
  role: UserRole;
  schoolId: string;
  orgId: string;
  jti?: string;
  exp: number;
}

export interface ApiKeyContext {
  keyId: string;
  name: string;
  keyPrefix: string;
  schoolId: string;
  orgId: string;
  scopes: string[];
}

export interface AuthedRequest extends Request {
  user?: SessionPayload;
  tenant?: TenantContext;
  apiKey?: ApiKeyContext;
}

export function signSessionToken(
  payload: Omit<SessionPayload, 'exp'>,
  ttlMs = 1000 * 60 * 60 * 12
): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.sub || !parsed.role || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Issues a signed session token AND persists a revocable SHA-256-hashed record in `auth_sessions`,
 * honoring the school's configured `session_ttl_hours` policy.
 */
export function issueSessionForUser(
  user: { id: string; email: string; role: UserRole; schoolId: string; orgId: string },
  meta?: { userAgent?: string | null; ipAddress?: string | null }
): { token: string; jti: string; expiresAt: string } {
  const policy = db
    .prepare('SELECT session_ttl_hours FROM school_tenant_policies WHERE school_id = ?')
    .get(user.schoolId) as { session_ttl_hours?: number } | undefined;
  const ttlHours = Math.max(1, Math.min(168, Number(policy?.session_ttl_hours || 12)));
  const ttlMs = ttlHours * 60 * 60 * 1000;
  const jti = `sess-${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + ttlMs).toISOString();

  const token = signSessionToken(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
      orgId: user.orgId,
      jti,
    },
    ttlMs
  );

  db.prepare(
    `INSERT INTO auth_sessions
     (jti, user_id, school_id, org_id, role_at_issue, token_hash, user_agent, ip_address, issued_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    jti,
    user.id,
    user.schoolId,
    user.orgId,
    user.role,
    hashToken(token),
    meta?.userAgent ? String(meta.userAgent).slice(0, 240) : null,
    meta?.ipAddress ? String(meta.ipAddress).slice(0, 80) : null,
    nowIso,
    expiresAtIso,
    nowIso
  );

  return { token, jti, expiresAt: expiresAtIso };
}

export function revokeSessionByJti(jti: string, reason = 'user_logout'): boolean {
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      `UPDATE auth_sessions
       SET revoked_at = ?, revoked_reason = ?
       WHERE jti = ? AND revoked_at IS NULL`
    )
    .run(nowIso, reason, jti);
  return Number(info.changes || 0) > 0;
}

export function revokeAllUserSessions(userId: string, reason = 'logout_all'): number {
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      `UPDATE auth_sessions
       SET revoked_at = ?, revoked_reason = ?
       WHERE user_id = ? AND revoked_at IS NULL`
    )
    .run(nowIso, reason, userId);
  return Number(info.changes || 0);
}

export const SESSION_COOKIE_NAME = 'byb_session';

function isHttpsRequest(req?: Request): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAtIso?: string,
  req?: Request
): void {
  const maxAgeSec = expiresAtIso
    ? Math.max(60, Math.floor((Date.parse(expiresAtIso) - Date.now()) / 1000))
    : 60 * 60 * 12;
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (https || process.env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  if (https) {
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
    'Max-Age=0',
  ];
  if (https || process.env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  if (https) {
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function readSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const val = part.slice(idx + 1).trim();
      try {
        return val ? decodeURIComponent(val) : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Verifies a Bearer token or HttpOnly session cookie, validates live user status & tenant/role alignment in SQLite,
 * checks persistent session revocation (`auth_sessions`) when `jti` is present,
 * blocks spoofed tenant override headers (`X-School-Id` / `X-Tenant-Id`),
 * and populates `req.user` and `req.tenant` with DB-backed RBAC permissions.
 */
export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  let token: string | null = null;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    token = readSessionCookie(req);
  }
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  if (payload.jti) {
    const sessRow = db
      .prepare(
        `SELECT jti, user_id, token_hash, expires_at, revoked_at
         FROM auth_sessions
         WHERE jti = ?`
      )
      .get(payload.jti) as
      | { jti: string; user_id: string; token_hash: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!sessRow || sessRow.user_id !== payload.sub || sessRow.revoked_at !== null) {
      res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
      return;
    }

    const expectedHash = hashToken(token);
    const a = Buffer.from(sessRow.token_hash, 'utf8');
    const b = Buffer.from(expectedHash, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Session token mismatch. Please sign in again.' });
      return;
    }

    if (Date.parse(sessRow.expires_at) <= Date.now()) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    try {
      db.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE jti = ?').run(
        new Date().toISOString(),
        payload.jti
      );
    } catch {
      // non-critical timestamp update
    }
  }

  const liveUser = db
    .prepare('SELECT id, email, role, school_id, org_id, is_active FROM users WHERE id = ?')
    .get(payload.sub) as
    | { id: string; email: string; role: UserRole; school_id: string; org_id: string; is_active: number }
    | undefined;

  if (!liveUser || !liveUser.is_active) {
    res.status(401).json({ error: 'Account is inactive or unavailable. Please contact your school administrator.' });
    return;
  }

  if (
    liveUser.role !== payload.role ||
    liveUser.school_id !== payload.schoolId ||
    liveUser.org_id !== payload.orgId
  ) {
    res.status(401).json({ error: 'Account role or school assignment changed. Please sign in again.' });
    return;
  }

  const spoofedHeader = String(req.headers['x-school-id'] || req.headers['x-tenant-id'] || '').trim();
  if (spoofedHeader && spoofedHeader !== liveUser.school_id) {
    appendTamperEvidentAudit({
      actorId: liveUser.id,
      actorRole: liveUser.role,
      schoolId: liveUser.school_id,
      action: 'TENANT_SPOOF_BLOCKED',
      resourceType: 'tenant_isolation',
      resourceId: spoofedHeader,
      reason: `Rejected mismatched tenant header on ${req.method} ${req.path}`,
      resultSummary: `Authenticated school=${liveUser.school_id}, header=${spoofedHeader}`,
    });
    res.status(403).json({
      error: 'Multi-tenant school isolation violation: school header does not match your authenticated account.',
    });
    return;
  }

  const permissions = getUserEffectivePermissions(liveUser.id, liveUser.school_id, liveUser.role);
  const isolationMode = getSchoolIsolationMode(liveUser.school_id);

  req.user = payload;
  req.tenant = {
    schoolId: liveUser.school_id,
    orgId: liveUser.org_id,
    role: liveUser.role,
    userId: liveUser.id,
    permissions,
    isolationMode,
    viaApiKey: false,
  };
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const allowed =
      roles.includes(req.user.role) ||
      (req.user.role === 'guest' && roles.includes('student'));
    if (!allowed) {
      res.status(403).json({
        error: `Access denied. This action requires role: ${roles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

/**
 * Authenticates an incoming `X-API-Key` header against SHA-256-hashed `school_api_keys`.
 * Strictly enforces school tenant policy (`api_access_enabled = 1`), expiry, revocation,
 * and spoofed tenant header rejection.
 */
export function authenticateApiKey(
  req: AuthedRequest
):
  | { ok: true; apiKey: ApiKeyContext; tenant: TenantContext }
  | { ok: false; status: 401 | 403; error: string } {
  const rawKey = String(req.headers['x-api-key'] || '').trim();
  if (!rawKey) {
    return { ok: false, status: 401, error: 'Missing X-API-Key header.' };
  }

  const keyHash = hashToken(rawKey);
  const row = db
    .prepare(
      `SELECT k.id, k.school_id, k.org_id, k.name, k.key_prefix, k.scopes_json, k.expires_at, k.revoked_at,
              p.api_access_enabled, p.isolation_mode
       FROM school_api_keys k
       LEFT JOIN school_tenant_policies p ON p.school_id = k.school_id
       WHERE k.key_hash = ?`
    )
    .get(keyHash) as
    | {
        id: string;
        school_id: string;
        org_id: string;
        name: string;
        key_prefix: string;
        scopes_json: string;
        expires_at: string | null;
        revoked_at: string | null;
        api_access_enabled: number | null;
        isolation_mode: string | null;
      }
    | undefined;

  if (!row || row.revoked_at !== null) {
    return { ok: false, status: 401, error: 'Invalid or revoked school API key.' };
  }

  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
    return { ok: false, status: 401, error: 'School API key has expired.' };
  }

  if (row.api_access_enabled === 0) {
    return { ok: false, status: 403, error: 'API integration access is disabled for this school tenant.' };
  }

  const spoofedHeader = String(req.headers['x-school-id'] || req.headers['x-tenant-id'] || '').trim();
  if (spoofedHeader && spoofedHeader !== row.school_id) {
    appendTamperEvidentAudit({
      actorId: row.id,
      actorRole: 'api_key',
      schoolId: row.school_id,
      action: 'TENANT_SPOOF_BLOCKED',
      resourceType: 'school_api_key',
      resourceId: spoofedHeader,
      reason: `API key ${row.key_prefix} attempted mismatched school header on ${req.method} ${req.path}`,
      resultSummary: `Bound school=${row.school_id}, header=${spoofedHeader}`,
    });
    return {
      ok: false,
      status: 403,
      error: 'Multi-tenant isolation violation: API key is bound to a different school.',
    };
  }

  let scopes: string[] = [];
  try {
    const parsed = JSON.parse(row.scopes_json);
    if (Array.isArray(parsed)) scopes = parsed.map(String);
  } catch {
    scopes = [];
  }

  try {
    db.prepare('UPDATE school_api_keys SET last_used_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      row.id
    );
  } catch {
    // non-critical timestamp update
  }

  const apiKey: ApiKeyContext = {
    keyId: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    schoolId: row.school_id,
    orgId: row.org_id,
    scopes,
  };

  const tenant: TenantContext = {
    schoolId: row.school_id,
    orgId: row.org_id,
    role: 'admin',
    userId: row.id,
    permissions: scopes as PermissionKey[],
    isolationMode: row.isolation_mode === 'federated' ? 'federated' : 'strict',
    viaApiKey: true,
  };

  return { ok: true, apiKey, tenant };
}

/**
 * Middleware allowing EITHER a scoped `X-API-Key` containing `requiredPermission`
 * OR an authenticated Bearer user possessing `requiredPermission`.
 */
export function requireApiKeyOrPermission(requiredPermission: PermissionKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (req.headers['x-api-key']) {
      const result = authenticateApiKey(req);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      if (!result.apiKey.scopes.includes(requiredPermission)) {
        res.status(403).json({
          error: `API key lacks required scope: ${requiredPermission}.`,
        });
        return;
      }
      req.apiKey = result.apiKey;
      req.tenant = result.tenant;
      next();
      return;
    }

    requireAuth(req, res, () => {
      if (!req.tenant?.permissions.includes(requiredPermission)) {
        res.status(403).json({
          error: `Access denied. Missing required permission: ${requiredPermission}.`,
        });
        return;
      }
      next();
    });
  };
}
