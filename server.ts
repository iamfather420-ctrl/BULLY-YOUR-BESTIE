import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  db,
  DB_META,
  logAudit,
  logDevActivity,
  createDatabaseBackup,
  verifyDatabaseBackup,
} from './src/server/db.ts';
import {
  hashPassword,
  hashToken,
  verifyPassword,
  issueSessionForUser,
  revokeAllUserSessions,
  setSessionCookie,
  requireAuth,
  requireRole,
  type AuthedRequest,
} from './src/server/auth.ts';
import { appendTamperEvidentAudit } from './src/server/safetySecurity.ts';
import {
  requirePermission,
  requirePrivateStudentDataAccess,
  requireTenantContext,
} from './src/server/rbac.ts';
import { createTenantAuthRouter } from './src/server/tenantAuthRoutes.ts';
import { generateMiraReply, getMiraAvailabilityStatus } from './src/server/mira.ts';
import { runFullAcceptanceTestSuite } from './src/server/testRunner.ts';
import { ACADEMY_LOCATIONS } from './src/shared/curriculum.ts';
import { buildCampusGraph, findCampusRoute } from './src/shared/campusPathfinding.ts';
import {
  createSafetyAndEngagementRouter,
  evaluateAndSyncStudentBadges,
  getStudentLocationTransparency,
  getStudentTodayAffirmationSummary,
} from './src/server/safetyRoutes.ts';
import { createLibraryRouter, getLibraryCuratorStatus } from './src/server/libraryRoutes.ts';
import { registerGameAndSchoolRoutes } from './src/server/gameAndSchoolRoutes.ts';
import {
  buildFriendRoomShowcase,
  canVisitStudentRoom,
  createHangoutAndArcadeRouter,
} from './src/server/hangoutRoutes.ts';
import { createTtsRouter } from './src/server/ttsRoutes.ts';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Production security headers (iframe-safe; allow self geolocation/mic ONLY when user explicitly grants consent)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=(), payment=(), usb=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

// Block direct HTTP access to runtime databases, backups, environment files, recovery envelopes, keys, or Git metadata
app.use((req, res, next) => {
  const decodedPath = (() => {
    try {
      return decodeURIComponent(req.path || '');
    } catch {
      return req.path || '';
    }
  })();
  const lower = decodedPath.toLowerCase();
  if (
    lower.includes('..') ||
    lower === '/data' ||
    lower.startsWith('/data/') ||
    lower.startsWith('/.env') ||
    lower.startsWith('/.git') ||
    lower.includes('recovery-envelope') ||
    /\.(sqlite|sqlite3|sqlite-wal|sqlite-shm|db|db-wal|db-shm|bak|backup|pem|key|p12|pfx)$/.test(lower)
  ) {
    res.status(403).json({ error: 'Access to server storage and configuration files is prohibited.' });
    return;
  }
  next();
});

// CSRF defense-in-depth for mutating /api/* requests (protects HttpOnly cookie sessions alongside SameSite=Lax)
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  // 1. Validate Origin (or Referer when Origin is omitted) strictly matches request Host (or configured APP_URL when reverse-proxied to localhost)
  const sourceHeader = originHeader || refererHeader;
  if (sourceHeader && hostHeader) {
    let sourceHost = '';
    try {
      sourceHost = new URL(sourceHeader).host.toLowerCase();
    } catch {
      sourceHost = '';
    }
    const allowedProxyHosts = new Set<string>([hostHeader]);
    const isLocalProxyHost = hostHeader.startsWith('127.0.0.1') || hostHeader.startsWith('localhost');
    if (isLocalProxyHost && process.env.APP_URL) {
      try {
        const appUrlHost = new URL(process.env.APP_URL).host.toLowerCase();
        allowedProxyHosts.add(appUrlHost);
        if (appUrlHost.startsWith('ais-dev-')) {
          allowedProxyHosts.add(appUrlHost.replace(/^ais-dev-/, 'ais-pre-'));
        }
      } catch {
        // ignore invalid APP_URL
      }
    }
    if (!sourceHost || !allowedProxyHosts.has(sourceHost)) {
      appendTamperEvidentAudit({
        actorId: null,
        actorRole: null,
        schoolId: null,
        action: 'CSRF_ORIGIN_BLOCKED',
        resourceType: 'csrf',
        resourceId: req.path,
        reason: `Cross-origin state-changing request rejected on ${method} ${req.path}`,
        resultSummary: `host=${hostHeader}`,
      });
      res.status(403).json({
        error: 'Cross-site request blocked for account safety.',
        code: 'CSRF_VALIDATION_FAILED',
      });
      return;
    }
  }

  // 2. When authenticated via HttpOnly session cookie (without explicit Bearer/API key), require custom X-Requested-With header
  const rawCookie = String(req.headers.cookie || '');
  const hasSessionCookie = rawCookie.split(';').some((p) => p.trim().startsWith('byb_session='));
  const hasBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
  const hasApiKey = Boolean(req.headers['x-api-key']);
  const xrw = String(req.headers['x-requested-with'] || '').trim().toLowerCase();

  if (hasSessionCookie && !hasBearer && !hasApiKey && xrw !== 'byb-client') {
    appendTamperEvidentAudit({
      actorId: null,
      actorRole: null,
      schoolId: null,
      action: 'CSRF_HEADER_BLOCKED',
      resourceType: 'csrf',
      resourceId: req.path,
      reason: `Cookie-authenticated ${method} ${req.path} missing X-Requested-With header`,
      resultSummary: 'Blocked potential cross-site form submission',
    });
    res.status(403).json({
      error: 'Missing required client safety header for cookie-authenticated request.',
      code: 'CSRF_VALIDATION_FAILED',
    });
    return;
  }

  next();
});

app.use(createTenantAuthRouter());
app.use(createSafetyAndEngagementRouter());
app.use(createLibraryRouter());
app.use(createHangoutAndArcadeRouter());
app.use(createTtsRouter());

// Bounded in-memory rate limiter for auth, AI, messaging & safety endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxReqs: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets.entries()) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    const actorPart = (req as AuthedRequest).user?.sub || req.ip || 'local';
    const key = `${req.path}:${actorPart}`;
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxReqs) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({ error: 'Too many requests right now. Please pause for a moment and try again.' });
      return;
    }
    next();
  };
}

function getUserPayload(userId: string) {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.role, u.school_id, u.org_id,
              COALESCE(u.is_real_account, 0) as is_real_account, s.name as school_name,
              sp.grade, sp.age_group, sp.weekly_credits, sp.accessibility_prefs_json,
              vp.real_school_name
       FROM users u
       JOIN schools s ON s.id = u.school_id
       LEFT JOIN student_profiles sp ON sp.student_id = u.id
       LEFT JOIN student_vision_profiles vp ON vp.student_id = u.id
       WHERE u.id = ? AND u.is_active = 1`
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        display_name: string;
        role: 'student' | 'teacher' | 'parent' | 'school' | 'guest' | 'admin';
        school_id: string;
        org_id: string;
        is_real_account: number;
        school_name: string;
        grade?: string;
        age_group?: string;
        weekly_credits?: number;
        accessibility_prefs_json?: string;
        real_school_name?: string;
      }
    | undefined;
  if (!row) return null;
  const curator = getLibraryCuratorStatus(row.id, row.school_id, row.role);
  const cleanName = row.role === 'guest' ? '' : (row.display_name || '').trim();
  return {
    id: row.id,
    email: row.email,
    displayName: cleanName,
    role: row.role,
    schoolId: row.school_id,
    schoolName: row.real_school_name?.trim() || row.school_name,
    realSchoolName: row.real_school_name?.trim() || undefined,
    orgId: row.org_id,
    grade: row.grade,
    ageGroup: row.age_group,
    weeklyCredits: row.weekly_credits ?? 0,
    isLibrarian: row.id === 'librarian-claire' || curator.curatorTitle === 'School Librarian',
    librarianTitle: curator.canCurate ? curator.curatorTitle : null,
    isAppAdmin: row.role === 'admin',
    isGuestDemo: row.role === 'guest',
    isRealAccount: Boolean(row.is_real_account && cleanName),
    accessibilityPrefs: row.accessibility_prefs_json ? JSON.parse(row.accessibility_prefs_json) : undefined,
  };
}

// --- HEALTH ---
app.get('/api/health', (_req, res) => {
  try {
    const ping = db.prepare('SELECT 1 as ok').get() as { ok: number };
    res.json({
      ok: ping.ok === 1,
      database: 'connected',
      mira: getMiraAvailabilityStatus(),
      timestamp: new Date().toISOString(),
    });
  } catch {
    DB_META.queryErrors += 1;
    res.status(503).json({ ok: false, database: 'error', error: 'Service temporarily unavailable.' });
  }
});

// --- AUTHENTICATION ---
app.post('/api/auth/login', rateLimit(30, 60_000), (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const user = db
    .prepare(
      'SELECT id, email, password_hash, role, school_id, org_id, is_active, COALESCE(password_reset_required, 0) as password_reset_required FROM users WHERE lower(email) = lower(?)'
    )
    .get(email.trim()) as
    | {
        id: string;
        email: string;
        password_hash: string;
        role: 'student' | 'teacher' | 'parent' | 'school' | 'guest' | 'admin';
        school_id: string;
        org_id: string;
        is_active: number;
        password_reset_required: number;
      }
    | undefined;

  if (!user || !user.is_active) {
    DB_META.authFailures += 1;
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (user.password_reset_required) {
    DB_META.authFailures += 1;
    res.status(403).json({
      error: 'Password recovery is required before signing in. Please use your single-use recovery token to set a new password.',
      code: 'PASSWORD_RESET_REQUIRED',
    });
    return;
  }
  const envOwnerPass = (process.env.ADMIN_OWNER_PASSWORD || '').trim();
  const isOwnerWithEnvOverride =
    user.id === 'admin-owner' && user.email.toLowerCase() === 'i.am.father.420@gmail.com' && envOwnerPass.length >= 8;
  let passwordMatches = false;
  if (isOwnerWithEnvOverride) {
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(envOwnerPass, 'utf8');
    passwordMatches = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    passwordMatches = verifyPassword(password, user.password_hash);
  }
  if (!passwordMatches) {
    DB_META.authFailures += 1;
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const session = issueSessionForUser(
    { id: user.id, email: user.email, role: user.role, schoolId: user.school_id, orgId: user.org_id },
    { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
  );
  logAudit({ actorId: user.id, actorRole: user.role, schoolId: user.school_id, action: 'LOGIN', resourceType: 'session', resourceId: session.jti });
  setSessionCookie(res, session.token, session.expiresAt, req);
  res.json({ token: session.token, jti: session.jti, expiresAt: session.expiresAt, user: getUserPayload(user.id) });
});

const OWNER_EMAIL = 'i.am.father.420@gmail.com';

function isAdminOwnerClaimRequired(): boolean {
  if ((process.env.ADMIN_OWNER_PASSWORD || '').trim().length >= 8) return false;
  const row = db
    .prepare("SELECT COALESCE(owner_password_claimed, 0) as claimed FROM app_admin_config WHERE id = 'global'")
    .get() as { claimed?: number } | undefined;
  return !row?.claimed;
}

app.get('/api/auth/admin-claim-status', (_req, res) => {
  res.json({
    claimRequired: isAdminOwnerClaimRequired(),
    ownerEmail: OWNER_EMAIL,
  });
});

// One-time App Admin owner password & real-name claim (atomically locks after first claim or when ADMIN_OWNER_PASSWORD env is set)
app.post('/api/auth/admin-claim', rateLimit(10, 60_000), (req, res) => {
  if (!isAdminOwnerClaimRequired()) {
    res.status(403).json({
      error: 'App Admin account has already been set up. Please sign in with your email and password.',
    });
    return;
  }
  const { email, displayName, password } = req.body ?? {};
  if (typeof email !== 'string' || email.trim().toLowerCase() !== OWNER_EMAIL) {
    res.status(403).json({ error: `Only the designated App Admin (${OWNER_EMAIL}) can complete owner setup.` });
    return;
  }
  const cleanName = typeof displayName === 'string' ? displayName.trim().slice(0, 80) : '';
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Please enter your real name (at least 2 characters).' });
    return;
  }
  if (
    typeof password !== 'string' ||
    password.length < 10 ||
    !/[A-Za-z]/.test(password) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)
  ) {
    res.status(400).json({
      error: 'Password must be at least 10 characters and include both letters and a number or symbol.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const nextHash = hashPassword(password);
  try {
    const tx = db.transaction(() => {
      const lock = db
        .prepare(
          `UPDATE app_admin_config
           SET owner_password_claimed = 1, updated_by = ?, updated_at = ?
           WHERE id = 'global' AND COALESCE(owner_password_claimed, 0) = 0`
        )
        .run(OWNER_EMAIL, nowIso);
      if (Number(lock.changes || 0) !== 1) {
        throw new Error('ALREADY_CLAIMED');
      }
      db.prepare(
        `UPDATE users
         SET display_name = ?, password_hash = ?, is_real_account = 1, password_reset_required = 0, password_updated_at = ?
         WHERE id = 'admin-owner' AND lower(email) = lower(?)`
      ).run(cleanName, nextHash, nowIso, OWNER_EMAIL);
      revokeAllUserSessions('admin-owner', 'owner_claim_completed');
    });
    tx();
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(403).json({ error: 'App Admin setup has already been completed. Please sign in.' });
      return;
    }
    throw err;
  }

  const ownerRow = db
    .prepare("SELECT id, email, role, school_id, org_id FROM users WHERE id = 'admin-owner'")
    .get() as { id: string; email: string; role: 'admin'; school_id: string; org_id: string };
  const session = issueSessionForUser(
    { id: ownerRow.id, email: ownerRow.email, role: ownerRow.role, schoolId: ownerRow.school_id, orgId: ownerRow.org_id },
    { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
  );
  appendTamperEvidentAudit({
    actorId: ownerRow.id,
    actorRole: 'admin',
    schoolId: ownerRow.school_id,
    action: 'ADMIN_OWNER_CLAIMED',
    resourceType: 'user',
    resourceId: ownerRow.id,
    reason: 'First-run App Admin owner password and real profile name claimed',
    resultSummary: 'Owner setup locked; session issued',
  });
  setSessionCookie(res, session.token, session.expiresAt, req);
  res.status(201).json({ token: session.token, jti: session.jti, expiresAt: session.expiresAt, user: getUserPayload(ownerRow.id) });
});

// Dedicated sandboxed Guest Demo session (never exposes a personal name or privileged portal)
app.post('/api/auth/guest', rateLimit(40, 60_000), (req, res) => {
  const cfgRow = db.prepare("SELECT feature_flags_json FROM app_admin_config WHERE id = 'global'").get() as
    | { feature_flags_json?: string }
    | undefined;
  try {
    const flags = cfgRow?.feature_flags_json ? JSON.parse(cfgRow.feature_flags_json) : {};
    if (flags.guestDemoEnabled === false) {
      res.status(403).json({ error: 'Guest Demo is currently disabled by the App Admin.' });
      return;
    }
  } catch {
    // default enabled
  }
  const guest = db
    .prepare("SELECT id, email, role, school_id, org_id FROM users WHERE id = 'guest-demo' AND role = 'guest' AND is_active = 1")
    .get() as { id: string; email: string; role: 'guest'; school_id: string; org_id: string } | undefined;
  if (!guest) {
    res.status(404).json({ error: 'Guest Demo account is unavailable.' });
    return;
  }
  const session = issueSessionForUser(
    { id: guest.id, email: guest.email, role: guest.role, schoolId: guest.school_id, orgId: guest.org_id },
    { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
  );
  logAudit({ actorId: guest.id, actorRole: 'guest', schoolId: guest.school_id, action: 'GUEST_DEMO_LOGIN', resourceType: 'session', resourceId: session.jti });
  setSessionCookie(res, session.token, session.expiresAt, req);
  res.json({ token: session.token, jti: session.jti, expiresAt: session.expiresAt, user: getUserPayload(guest.id) });
});

// Real authenticated users can update their display name (Guest Demo remains unnamed)
app.patch('/api/auth/profile', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  if (req.user!.role === 'guest') {
    res.status(403).json({ error: 'Create a real account to save a personal name.' });
    return;
  }
  const { displayName } = req.body ?? {};
  const cleanName = typeof displayName === 'string' ? displayName.trim().slice(0, 80) : '';
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Please enter a valid name (at least 2 characters).' });
    return;
  }
  db.prepare('UPDATE users SET display_name = ?, is_real_account = 1 WHERE id = ?').run(cleanName, req.user!.sub);
  logAudit({
    actorId: req.user!.sub,
    actorRole: req.user!.role,
    schoolId: req.user!.schoolId,
    action: 'PROFILE_NAME_UPDATED',
    resourceType: 'user',
    resourceId: req.user!.sub,
  });
  res.json({ ok: true, user: getUserPayload(req.user!.sub) });
});

// Admin-issued expiring, single-use password recovery token (stored strictly as SHA-256 hash)
app.post('/api/admin/users/:id/password-reset-token', requireAuth, requireRole('admin', 'school'), rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const targetId = String(req.params.id || '').trim();
  const { reason = 'Security password recovery issued by school administrator', ttlMinutes = 30, requireResetImmediately = true } = req.body ?? {};
  if (typeof reason !== 'string' || reason.trim().length < 4) {
    res.status(400).json({ error: 'An auditable reason (min 4 characters) is required to issue a password recovery token.' });
    return;
  }

  const targetUser = db
    .prepare('SELECT id, email, role, school_id, is_active FROM users WHERE id = ? AND school_id = ?')
    .get(targetId, req.user!.schoolId) as
    | { id: string; email: string; role: string; school_id: string; is_active: number }
    | undefined;
  if (!targetUser || !targetUser.is_active) {
    res.status(404).json({ error: 'Active user account not found in your school.' });
    return;
  }
  if (req.user!.role === 'school' && targetUser.role === 'admin') {
    res.status(403).json({ error: 'School administrators cannot issue password recovery tokens for App Administrators.' });
    return;
  }

  const safeTtl = Math.max(5, Math.min(120, Number(ttlMinutes) || 30));
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + safeTtl * 60_000).toISOString();
  const tokenId = `prt-${crypto.randomUUID().slice(0, 12)}`;
  const rawResetToken = `byb_prt_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenHash = hashToken(rawResetToken);

  let revokedSessions = 0;
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE password_reset_tokens
       SET revoked_at = ?
       WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL`
    ).run(nowIso, targetUser.id);

    db.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, school_id, token_hash, issued_by, reason, issued_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(tokenId, targetUser.id, targetUser.school_id, tokenHash, req.user!.sub, reason.trim().slice(0, 300), nowIso, expiresAt);

    if (requireResetImmediately) {
      db.prepare('UPDATE users SET password_reset_required = 1 WHERE id = ?').run(targetUser.id);
      revokedSessions = revokeAllUserSessions(targetUser.id, 'password_reset_required');
    }
  });
  tx();

  appendTamperEvidentAudit({
    actorId: req.user!.sub,
    actorRole: req.user!.role,
    schoolId: req.user!.schoolId,
    action: 'PASSWORD_RESET_TOKEN_ISSUED',
    resourceType: 'user',
    resourceId: targetUser.id,
    reason: reason.trim().slice(0, 300),
    resultSummary: `Issued single-use expiring recovery token ${tokenId} (expires ${expiresAt}); revoked ${revokedSessions} session(s)`,
  });

  res.status(201).json({
    ok: true,
    tokenId,
    userId: targetUser.id,
    resetToken: rawResetToken,
    expiresAt,
    passwordResetRequired: Boolean(requireResetImmediately),
    revokedSessions,
  });
});

// Single-use expiring password recovery completion (rate-limited, constant-time hashed token lookup)
app.post('/api/auth/password-reset/complete', rateLimit(15, 60_000), (req, res) => {
  const { email, resetToken, newPassword } = req.body ?? {};
  if (typeof email !== 'string' || typeof resetToken !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'Email, single-use recovery token, and new password are required.' });
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = resetToken.trim();
  if (cleanToken.length < 16) {
    res.status(400).json({ error: 'Invalid recovery token format.' });
    return;
  }
  if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword)) {
    res.status(400).json({
      error: 'New password must be at least 10 characters long and include both letters and at least one number or symbol.',
    });
    return;
  }

  const tokenHash = hashToken(cleanToken);
  const tokRow = db
    .prepare(
      `SELECT t.id, t.user_id, t.school_id, t.expires_at, t.used_at, t.revoked_at, u.email, u.role, u.is_active
       FROM password_reset_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: string;
        user_id: string;
        school_id: string;
        expires_at: string;
        used_at: string | null;
        revoked_at: string | null;
        email: string;
        role: string;
        is_active: number;
      }
    | undefined;

  if (!tokRow || !tokRow.is_active || tokRow.email.toLowerCase() !== cleanEmail) {
    DB_META.authFailures += 1;
    res.status(403).json({ error: 'Invalid or mismatched password recovery token.' });
    return;
  }
  if (tokRow.used_at || tokRow.revoked_at) {
    DB_META.authFailures += 1;
    res.status(403).json({ error: 'This password recovery token has already been used or revoked.' });
    return;
  }
  if (Date.parse(tokRow.expires_at) <= Date.now()) {
    DB_META.authFailures += 1;
    res.status(403).json({ error: 'This password recovery token has expired. Request a new recovery token from your school administrator.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const nextHash = hashPassword(newPassword);
  let revokedSessions = 0;

  try {
    const tx = db.transaction(() => {
      const consume = db
        .prepare(
          `UPDATE password_reset_tokens
           SET used_at = ?
           WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`
        )
        .run(nowIso, tokRow.id);
      if (Number(consume.changes || 0) !== 1) {
        throw new Error('RESET_TOKEN_ALREADY_CONSUMED');
      }

      db.prepare(
        `UPDATE password_reset_tokens
         SET revoked_at = ?
         WHERE user_id = ? AND id <> ? AND used_at IS NULL AND revoked_at IS NULL`
      ).run(nowIso, tokRow.user_id, tokRow.id);

      db.prepare(
        `UPDATE users
         SET password_hash = ?, password_reset_required = 0, password_updated_at = ?
         WHERE id = ?`
      ).run(nextHash, nowIso, tokRow.user_id);

      revokedSessions = revokeAllUserSessions(tokRow.user_id, 'password_reset_completed');
    });
    tx();
  } catch (err) {
    if (err instanceof Error && err.message === 'RESET_TOKEN_ALREADY_CONSUMED') {
      res.status(403).json({ error: 'This password recovery token has already been used.' });
      return;
    }
    throw err;
  }

  appendTamperEvidentAudit({
    actorId: tokRow.user_id,
    actorRole: tokRow.role,
    schoolId: tokRow.school_id,
    action: 'PASSWORD_RESET_COMPLETED',
    resourceType: 'user',
    resourceId: tokRow.user_id,
    reason: `Single-use recovery token ${tokRow.id} consumed`,
    resultSummary: `Password updated and reset flag cleared; revoked ${revokedSessions} existing session(s)`,
  });

  res.json({
    ok: true,
    message: 'Password updated successfully. You may now sign in with your new password.',
    revokedSessions,
  });
});

// Preview-friendly seeded account selector (disabled automatically in production unless ALLOW_DEMO_LOGIN=true)
app.post('/api/auth/demo-login', rateLimit(40, 60_000), (req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_LOGIN !== 'true') {
    res.status(403).json({
      error: 'Preview quick-login is disabled in production. Please sign in with your verified email and password.',
    });
    return;
  }
  const { userId } = req.body ?? {};
  const allowedDemoIds = [
    'student-maya',
    'student-leo',
    'student-sam',
    'teacher-brooks',
    'school-principal',
    'librarian-claire',
    'parent-david',
    'guest-demo',
    'admin-owner',
  ];
  if (typeof userId !== 'string' || !allowedDemoIds.includes(userId)) {
    res.status(400).json({ error: 'Invalid preview account selection.' });
    return;
  }
  const user = db.prepare('SELECT id, email, role, school_id, org_id FROM users WHERE id = ? AND is_active = 1').get(userId) as
    | { id: string; email: string; role: 'student' | 'teacher' | 'parent' | 'school' | 'guest' | 'admin'; school_id: string; org_id: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const session = issueSessionForUser(
    { id: user.id, email: user.email, role: user.role, schoolId: user.school_id, orgId: user.org_id },
    { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
  );
  logAudit({ actorId: user.id, actorRole: user.role, schoolId: user.school_id, action: 'PREVIEW_LOGIN', resourceType: 'session', resourceId: session.jti });
  setSessionCookie(res, session.token, session.expiresAt, req);
  res.json({ token: session.token, jti: session.jti, expiresAt: session.expiresAt, user: getUserPayload(user.id) });
});

app.post('/api/auth/register', rateLimit(25, 60_000), (req, res) => {
  const {
    email,
    password,
    displayName,
    role,
    grade,
    realSchoolName,
    schoolJoinCode,
    visionStatement,
    initialAgenda,
    guardianEmail,
    studentEmail,
    guardianConsent,
  } = req.body ?? {};
  const cleanName = typeof displayName === 'string' ? displayName.trim().slice(0, 80) : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (cleanName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Your full name (2+ chars), valid email, and password (at least 8 characters) are required.' });
    return;
  }
  if (role === 'admin') {
    res.status(403).json({ error: 'App Administrator accounts cannot be self-registered.' });
    return;
  }
  const safeRole: 'student' | 'teacher' | 'parent' | 'school' =
    role === 'teacher' || role === 'parent' || role === 'school' ? role : 'student';
  if (safeRole === 'student' && !guardianConsent) {
    res.status(400).json({ error: 'Parent or guardian consent acknowledgment is required for student onboarding.' });
    return;
  }

  // Multi-tenant school resolution via optional schoolJoinCode
  let targetSchoolId = 'school-horizon';
  let targetOrgId = 'org-horizon';
  if (typeof schoolJoinCode === 'string' && schoolJoinCode.trim()) {
    const policy = db
      .prepare('SELECT school_id, org_id FROM school_tenant_policies WHERE upper(join_code) = upper(?)')
      .get(schoolJoinCode.trim()) as { school_id: string; org_id: string } | undefined;
    if (!policy) {
      res.status(404).json({ error: 'Invalid school join code. Please check the code provided by your school administrator.' });
      return;
    }
    targetSchoolId = policy.school_id;
    targetOrgId = policy.org_id;
  }

  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(cleanEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }
  const id = `${safeRole}-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  try {
    const runRegisterTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO users (id, org_id, school_id, email, password_hash, display_name, role, is_active, is_real_account, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
      ).run(id, targetOrgId, targetSchoolId, cleanEmail, hashPassword(password), cleanName, safeRole, now);

      db.prepare(
        `INSERT OR IGNORE INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 'self-registration', 1, ?)`
      ).run(`ura-${id}-${safeRole}`, id, targetSchoolId, targetOrgId, safeRole, now);

      if (safeRole === 'school') {
        db.prepare(
          `INSERT OR IGNORE INTO library_curators (user_id, school_id, title, can_curate_library, created_at)
           VALUES (?, ?, 'School Administrator', 1, ?)`
        ).run(id, targetSchoolId, now);
      }

      if (safeRole === 'parent' && typeof studentEmail === 'string' && studentEmail.trim()) {
        const childUser = db
          .prepare("SELECT id FROM users WHERE lower(email) = lower(?) AND role = 'student' AND school_id = ? AND is_active = 1")
          .get(studentEmail.trim(), targetSchoolId) as { id: string } | undefined;
        if (childUser) {
          db.prepare(
            `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, messaging_allowed, schedule_visible, grades_visible, created_at)
             VALUES (?, ?, ?, 'Parent / Guardian', 1, 1, 1, 1, ?)`
          ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, id, childUser.id, now);
        }
      }

      if (safeRole === 'student') {
        db.prepare(
          `INSERT INTO student_profiles (student_id, grade, age_group, bio, privacy_level, weekly_credits, accessibility_prefs_json, updated_at)
           VALUES (?, ?, '9-12', '', 'private', 40, ?, ?)`
        ).run(
          id,
          typeof grade === 'string' && grade.trim() ? grade.trim().slice(0, 30) : 'Grade 6',
          JSON.stringify({ textScale: 'md', darkMode: true, highContrast: false, reducedMotion: false, graphicsQuality: 'balanced', captionsEnabled: true, ttsEnabled: false, prefer2DWorlds: false }),
          now
        );
        db.prepare(
          `INSERT INTO student_vision_profiles (student_id, real_school_name, vision_statement, target_goals_json, updated_at)
           VALUES (?, ?, ?, '[]', ?)`
        ).run(
          id,
          typeof realSchoolName === 'string' ? realSchoolName.trim().slice(0, 120) : '',
          typeof visionStatement === 'string' ? visionStatement.trim().slice(0, 400) : '',
          now
        );
        db.prepare(
          `INSERT INTO avatar_customization (student_id, skin_tone, hair_style, hair_color, face_expression, outfit_style, outfit_color, bottom_style, bottom_color, shoe_style, shoe_color, accessory, pose, updated_at)
           VALUES (?, '#C98F6B', 'waves', '#231A16', 'confident', 'varsity', '#6366F1', 'joggers', '#1E293B', 'hightops', '#F8FAFC', 'headphones', 'idle', ?)`
        ).run(id, now);
        db.prepare(
          `INSERT OR IGNORE INTO avatar_saved_outfits (id, student_id, slot_name, skin_tone, hair_style, hair_color, face_expression, outfit_style, outfit_color, bottom_style, bottom_color, shoe_style, shoe_color, accessory, pose, is_active, updated_at)
           VALUES (?, ?, 'Campus Ready', '#C98F6B', 'waves', '#231A16', 'confident', 'varsity', '#6366F1', 'joggers', '#1E293B', 'hightops', '#F8FAFC', 'headphones', 'idle', 1, ?)`
        ).run(`outfit-${id}-1`, id, now);
        db.prepare(
          `INSERT INTO digital_bedrooms (student_id, wall_color, floor_style, lighting_mode, privacy_mode, furniture_json, collectibles_json, updated_at)
           VALUES (?, '#1E1B4B', 'oak', 'cozy-lamp', 'private', ?, '[]', ?)`
        ).run(
          id,
          JSON.stringify([
            { id: 'init-bed', type: 'bed', label: 'Modern Loft Bed', x: -3.0, y: 0, z: -2.2, rotationY: 0, color: '#6366F1' },
            { id: 'init-desk', type: 'desk', label: 'Study & Creative Desk', x: 2.6, y: 0, z: -2.2, rotationY: 0, color: '#8B5CF6' },
            { id: 'init-shelf', type: 'bookshelf', label: 'Reading Bookshelf', x: -3.2, y: 0, z: 1.4, rotationY: 1.57, color: '#4338CA' },
          ]),
          now
        );
        db.prepare(
          `INSERT OR IGNORE INTO student_missions (id, student_id, title, description, category, target_section, xp_reward, credit_reward, status)
           VALUES
             (?, ?, 'Style Your 3D Avatar', 'Visit the 3D Avatar Studio and save your personal look.', 'creative', 'avatar-studio', 25, 15, 'active'),
             (?, ?, 'Complete a Story Chapter', 'Play an interactive decision chapter in Story & Missions.', 'story', 'story-missions', 30, 18, 'active')`
        ).run(`mis-${id}-1`, id, `mis-${id}-2`, id);

        // Save student's own entered initial daily agenda right on sign-up (scoped to targetSchoolId)
        if (Array.isArray(initialAgenda) && initialAgenda.length > 0) {
          const insertPeriod = db.prepare(
            `INSERT INTO timetables (id, student_id, school_id, schedule_type, day_key, period_num, start_time, end_time, classroom_id, title, academy_location, custom_teacher, subject_tag, is_break, is_extracurricular)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
          );
          initialAgenda.slice(0, 12).forEach((row: any, idx: number) => {
            if (!row?.title || !row?.academyLocation) return;
            insertPeriod.run(
              `tt-${crypto.randomUUID().slice(0, 8)}`,
              id,
              targetSchoolId,
              ['weekday', 'ab_day', 'rotating', 'block', 'alternating_week'].includes(row.scheduleType) ? row.scheduleType : 'weekday',
              String(row.dayKey || 'Mon-Fri').slice(0, 30),
              Number(row.periodNum) || idx + 1,
              String(row.startTime || '08:30').slice(0, 10),
              String(row.endTime || '09:20').slice(0, 10),
              String(row.title).trim().slice(0, 80),
              String(row.academyLocation).trim().slice(0, 80),
              row.teacherName ? String(row.teacherName).trim().slice(0, 60) : null,
              row.subjectTag ? String(row.subjectTag).trim().slice(0, 40) : String(row.title).trim().slice(0, 40),
              row.isBreak ? 1 : 0,
              row.isExtracurricular ? 1 : 0
            );
          });
        }

        // Strictly enforce same-school guardian linkage during registration
        if (typeof guardianEmail === 'string' && guardianEmail.trim()) {
          const gUser = db
            .prepare("SELECT id FROM users WHERE lower(email) = lower(?) AND role = 'parent' AND school_id = ? AND is_active = 1")
            .get(guardianEmail.trim(), targetSchoolId) as { id: string } | undefined;
          if (gUser) {
            db.prepare(
              `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, created_at) VALUES (?, ?, ?, 'Guardian', 1, ?)`
            ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, gUser.id, id, now);
          }
        }
        db.prepare(
          `INSERT OR IGNORE INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, streak_badge)
           VALUES (?, 0, 0, 0, 0, 1, 'Rising Bulldog')`
        ).run(id);
      }
    });
    runRegisterTx();

    const session = issueSessionForUser(
      { id, email: cleanEmail, role: safeRole, schoolId: targetSchoolId, orgId: targetOrgId },
      { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
    );
    logAudit({ actorId: id, actorRole: safeRole, schoolId: targetSchoolId, action: 'REGISTER', resourceType: 'user', resourceId: id });
    setSessionCookie(res, session.token, session.expiresAt, req);
    res.status(201).json({ token: session.token, jti: session.jti, expiresAt: session.expiresAt, user: getUserPayload(id) });
  } catch {
    DB_META.queryErrors += 1;
    res.status(500).json({ error: 'Registration could not be completed right now. Please try again.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const payload = getUserPayload(req.user!.sub);
  if (!payload) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: payload });
});

app.post('/api/auth/change-password', requireAuth, rateLimit(12, 60_000), (req: AuthedRequest, res) => {
  if (req.user!.role === 'guest') {
    res.status(403).json({ error: 'Guest demo accounts cannot change passwords. Create a personal account to set your own password.' });
    return;
  }
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword) {
    res.status(400).json({ error: 'Current password and new password are required.' });
    return;
  }
  if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword)) {
    res.status(400).json({ error: 'New password must be at least 8 characters and include both letters and a number or symbol.' });
    return;
  }
  const userRow = db
    .prepare('SELECT id, email, role, school_id, org_id, password_hash, is_active FROM users WHERE id = ?')
    .get(req.user!.sub) as
    | { id: string; email: string; role: 'student' | 'teacher' | 'parent' | 'school' | 'guest' | 'admin'; school_id: string; org_id: string; password_hash: string; is_active: number }
    | undefined;
  if (!userRow || !userRow.is_active) {
    res.status(404).json({ error: 'Active account not found.' });
    return;
  }
  if (!verifyPassword(currentPassword, userRow.password_hash)) {
    DB_META.authFailures += 1;
    res.status(403).json({ error: 'Current password is incorrect.' });
    return;
  }
  const nextHash = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, password_reset_required = 0 WHERE id = ?').run(nextHash, userRow.id);
  const revokedSessions = revokeAllUserSessions(userRow.id, 'password_changed');
  const freshSession = issueSessionForUser(
    { id: userRow.id, email: userRow.email, role: userRow.role, schoolId: userRow.school_id, orgId: userRow.org_id },
    { userAgent: req.headers['user-agent'] || null, ipAddress: req.ip || null }
  );
  setSessionCookie(res, freshSession.token, freshSession.expiresAt, req);
  appendTamperEvidentAudit({
    actorId: userRow.id,
    actorRole: userRow.role,
    schoolId: userRow.school_id,
    action: 'PASSWORD_CHANGED',
    resourceType: 'user',
    resourceId: userRow.id,
    reason: 'User updated password from Account Settings',
    resultSummary: `Password rotated; ${revokedSessions} prior session(s) revoked`,
  });
  res.json({ ok: true, token: freshSession.token, expiresAt: freshSession.expiresAt, revokedSessions });
});

function computeStreakBadge(streak: number, totalCheckins: number): string {
  if (streak >= 14 || totalCheckins >= 30) return 'Bulldog Legend';
  if (streak >= 7 || totalCheckins >= 15) return 'Campus Trailblazer';
  if (streak >= 3 || totalCheckins >= 5) return 'Consistent Scholar';
  return 'Rising Bulldog';
}

function getStudentAttendanceSummary(sid: string) {
  const todayStr = new Date().toISOString().slice(0, 10);
  let row = db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(sid) as any;
  if (!row) {
    db.prepare(
      `INSERT OR IGNORE INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, streak_badge)
       VALUES (?, 0, 0, 0, 0, 1, 'Rising Bulldog')`
    ).run(sid);
    row = db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(sid) as any;
  }
  const todayLogs = db
    .prepare('SELECT period_num FROM attendance_logs WHERE student_id = ? AND attendance_date = ?')
    .all(sid, todayStr) as Array<{ period_num: number }>;
  const totalXp = Number(row?.total_xp ?? 0);
  const level = Math.floor(totalXp / 100) + 1;
  return {
    studentId: sid,
    currentStreak: Number(row?.current_streak ?? 0),
    longestStreak: Number(row?.longest_streak ?? 0),
    totalCheckins: Number(row?.total_checkins ?? 0),
    totalXp,
    level,
    nextLevelXp: level * 100,
    xpIntoLevel: totalXp % 100,
    lastCheckinDate: row?.last_checkin_date ?? null,
    streakBadge: row?.streak_badge || computeStreakBadge(Number(row?.current_streak ?? 0), Number(row?.total_checkins ?? 0)),
    todayDailyCheckedIn: todayLogs.some((l) => l.period_num === 0),
    checkedPeriodNumsToday: todayLogs.map((l) => l.period_num),
  };
}

function mapAttendanceLog(a: any) {
  return {
    id: a.id,
    studentId: a.student_id,
    schoolId: a.school_id,
    timetableEntryId: a.timetable_entry_id,
    attendanceDate: a.attendance_date,
    periodNum: a.period_num,
    classTitle: a.class_title,
    academyLocation: a.academy_location,
    status: a.status,
    xpEarned: a.xp_earned,
    moodNote: a.mood_note,
    checkedInAt: a.checked_in_at,
    verifiedBy: a.verified_by,
  };
}

function mapSmartGoal(g: any) {
  return {
    id: g.id,
    studentId: g.student_id,
    title: g.title,
    specificDetail: g.specific_detail,
    measurableMetric: g.measurable_metric,
    targetValue: Number(g.target_value),
    currentValue: Number(g.current_value),
    unitLabel: g.unit_label,
    achievablePlan: g.achievable_plan,
    relevantVision: g.relevant_vision,
    targetDate: g.target_date,
    category: g.category,
    steps: JSON.parse(g.steps_json || '[]'),
    status: g.status,
    linkedLoopId: g.linked_loop_id,
    xpReward: Number(g.xp_reward ?? 50),
    createdAt: g.created_at,
    updatedAt: g.updated_at,
    completedAt: g.completed_at,
  };
}

// --- STUDENT DASHBOARD & ACCESSIBILITY ---
app.get('/api/student/dashboard', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const schoolId = req.user!.schoolId;
  const todayStr = new Date().toISOString().slice(0, 10);

  const timetable = db
    .prepare(
      `SELECT t.*, COALESCE(t.custom_teacher, u.display_name) as teacher_name
       FROM timetables t
       LEFT JOIN classrooms c ON c.id = t.classroom_id
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE t.student_id = ?
       ORDER BY t.period_num ASC, t.start_time ASC`
    )
    .all(sid);

  const exceptions = db
    .prepare(
      `SELECT * FROM schedule_exceptions
       WHERE school_id = ? AND (target_student_id = ? OR target_classroom_id IN (SELECT classroom_id FROM enrollments WHERE student_id = ?) OR (target_student_id IS NULL AND target_classroom_id IS NULL))
       ORDER BY exception_date DESC`
    )
    .all(schoolId, sid, sid);

  const classes = db
    .prepare(
      `SELECT c.*, u.display_name as teacher_name
       FROM classrooms c
       JOIN enrollments e ON e.classroom_id = c.id
       JOIN users u ON u.id = c.teacher_id
       WHERE e.student_id = ? AND c.school_id = ?`
    )
    .all(sid, schoolId)
    .map((c: any) => ({
      id: c.id,
      schoolId: c.school_id,
      teacherId: c.teacher_id,
      teacherName: c.teacher_name,
      name: c.name,
      subject: c.subject,
      roomCode: c.room_code,
      academyZone: c.academy_zone,
      description: c.description,
      materials: JSON.parse(c.materials_json || '[]'),
    }));

  const assignments = db
    .prepare(
      `SELECT a.*, c.name as classroom_name, u.display_name as teacher_name,
              s.id as sub_id, s.content_text, s.worksheet_answers_json, s.attachment_name, s.status as sub_status, s.submitted_at, s.updated_at as sub_updated_at, s.version as sub_version,
              f.id as fb_id, f.comment as fb_comment, f.grade_display, f.points_earned, f.rubric_notes, f.returned_at
       FROM assignments a
       JOIN classrooms c ON c.id = a.classroom_id
       JOIN enrollments e ON e.classroom_id = a.classroom_id AND e.student_id = ?
       JOIN users u ON u.id = a.teacher_id
       LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
       LEFT JOIN feedback f ON f.submission_id = s.id
       WHERE a.school_id = ?
       ORDER BY a.due_date ASC`
    )
    .all(sid, sid, schoolId)
    .map((a: any) => ({
      id: a.id,
      classroomId: a.classroom_id,
      classroomName: a.classroom_name,
      schoolId: a.school_id,
      teacherId: a.teacher_id,
      teacherName: a.teacher_name,
      title: a.title,
      instructions: a.instructions,
      subject: a.subject,
      worksheetQuestions: JSON.parse(a.worksheet_json || '[]'),
      resources: JSON.parse(a.resources_json || '[]'),
      dueDate: a.due_date,
      paperOptional: Boolean(a.paper_optional),
      maxPoints: a.max_points,
      submission: a.sub_id
        ? {
            id: a.sub_id,
            assignmentId: a.id,
            studentId: sid,
            contentText: a.content_text,
            worksheetAnswers: JSON.parse(a.worksheet_answers_json || '{}'),
            attachmentName: a.attachment_name,
            status: a.sub_status,
            submittedAt: a.submitted_at,
            updatedAt: a.sub_updated_at,
            version: a.sub_version,
            feedback: a.fb_id
              ? {
                  id: a.fb_id,
                  submissionId: a.sub_id,
                  teacherId: a.teacher_id,
                  teacherName: a.teacher_name,
                  comment: a.fb_comment,
                  gradeDisplay: a.grade_display,
                  pointsEarned: a.points_earned,
                  rubricNotes: a.rubric_notes,
                  returnedAt: a.returned_at,
                }
              : null,
          }
        : null,
    }));

  const announcements = db
    .prepare(
      `SELECT a.*, u.display_name as author_name
       FROM announcements a
       JOIN users u ON u.id = a.author_id
       WHERE a.school_id = ? AND (a.audience = 'school' OR a.classroom_id IN (SELECT classroom_id FROM enrollments WHERE student_id = ?))
       ORDER BY a.created_at DESC LIMIT 12`
    )
    .all(schoolId, sid);

  const achievements = db.prepare('SELECT * FROM achievements WHERE student_id = ? ORDER BY earned_at DESC').all(sid);
  const growthRecords = db.prepare('SELECT * FROM growth_records WHERE student_id = ? ORDER BY documented_at DESC').all(sid);
  const avatar = db.prepare('SELECT * FROM avatar_customization WHERE student_id = ?').get(sid) as any;
  const goals = db
    .prepare(
      `SELECT g.*, cu.display_name as creator_name, pu.display_name as partner_name
       FROM bestie_shared_goals g
       JOIN users cu ON cu.id = g.creator_id
       LEFT JOIN users pu ON pu.id = g.partner_id
       WHERE g.creator_id = ? OR g.partner_id = ?
       ORDER BY g.created_at DESC`
    )
    .all(sid, sid);

  const visionRow = db.prepare('SELECT * FROM student_vision_profiles WHERE student_id = ?').get(sid) as any;
  const loopRows = db
    .prepare('SELECT * FROM student_loop_breakers WHERE student_id = ? ORDER BY status ASC, created_at DESC')
    .all(sid) as any[];

  res.json({
    today: todayStr,
    timetable: timetable.map((t: any) => ({
      id: t.id,
      studentId: t.student_id,
      schoolId: t.school_id,
      scheduleType: t.schedule_type,
      dayKey: t.day_key,
      periodNum: t.period_num,
      startTime: t.start_time,
      endTime: t.end_time,
      classroomId: t.classroom_id,
      title: t.title,
      subjectTag: t.subject_tag || t.title,
      academyLocation: t.academy_location,
      teacherName: t.teacher_name,
      isBreak: Boolean(t.is_break),
      isExtracurricular: Boolean(t.is_extracurricular),
    })),
    exceptions: exceptions.map((e: any) => ({
      id: e.id,
      schoolId: e.school_id,
      targetStudentId: e.target_student_id,
      targetClassroomId: e.target_classroom_id,
      exceptionDate: e.exception_date,
      exceptionType: e.exception_type,
      title: e.title,
      notes: e.notes,
      newLocation: e.new_location,
      substituteTeacher: e.substitute_teacher,
      createdBy: e.created_by,
    })),
    classes,
    assignments,
    announcements: announcements.map((a: any) => ({
      id: a.id,
      schoolId: a.school_id,
      classroomId: a.classroom_id,
      authorId: a.author_id,
      authorName: a.author_name,
      audience: a.audience,
      title: a.title,
      body: a.body,
      priority: a.priority,
      createdAt: a.created_at,
    })),
    achievements: achievements.map((a: any) => ({
      id: a.id,
      studentId: a.student_id,
      category: a.category,
      title: a.title,
      description: a.description,
      evidenceRef: a.evidence_ref,
      weekLabel: a.week_label,
      creativeUnlockKey: a.creative_unlock_key,
      earnedAt: a.earned_at,
    })),
    growthRecords: growthRecords.map((g: any) => ({
      id: g.id,
      studentId: g.student_id,
      category: g.category,
      title: g.title,
      evidenceType: g.evidence_type,
      evidenceId: g.evidence_id,
      timeframeTag: g.timeframe_tag,
      documentedAt: g.documented_at,
    })),
    avatar: avatar
      ? {
          studentId: avatar.student_id,
          skinTone: avatar.skin_tone,
          hairStyle: avatar.hair_style,
          hairColor: avatar.hair_color,
          faceExpression: avatar.face_expression || 'friendly',
          outfitStyle: avatar.outfit_style,
          outfitColor: avatar.outfit_color,
          bottomStyle: avatar.bottom_style || 'jeans',
          bottomColor: avatar.bottom_color || '#1E293B',
          shoeStyle: avatar.shoe_style || 'sneakers',
          shoeColor: avatar.shoe_color || '#F8FAFC',
          accessory: avatar.accessory,
          pose: avatar.pose || 'idle',
          miraName: avatar.mira_name,
          miraStyle: avatar.mira_style,
          miraOutfit: avatar.mira_outfit,
          miraHair: avatar.mira_hair,
          miraAccessory: avatar.mira_accessory,
          miraVoice: avatar.mira_voice,
          miraTone: avatar.mira_tone,
          miraInterests: JSON.parse(avatar.mira_interests_json || '[]'),
        }
      : null,
    sharedGoals: goals.map((g: any) => ({
      id: g.id,
      creatorId: g.creator_id,
      creatorName: g.creator_name,
      partnerId: g.partner_id,
      partnerName: g.partner_name,
      title: g.title,
      goalType: g.goal_type,
      progressNotes: g.progress_notes,
      status: g.status,
      encouragements: JSON.parse(g.encouragements_json || '[]'),
      createdAt: g.created_at,
    })),
    visionProfile: visionRow
      ? {
          studentId: visionRow.student_id,
          realSchoolName: visionRow.real_school_name || '',
          visionStatement: visionRow.vision_statement || '',
          targetGoals: JSON.parse(visionRow.target_goals_json || '[]'),
          updatedAt: visionRow.updated_at,
        }
      : {
          studentId: sid,
          realSchoolName: '',
          visionStatement: '',
          targetGoals: [],
          updatedAt: new Date().toISOString(),
        },
    loopBreakers: loopRows.map((l: any) => ({
      id: l.id,
      studentId: l.student_id,
      loopPattern: l.loop_pattern,
      triggerNote: l.trigger_note,
      steeredAwayFrom: l.steered_away_from,
      visionAction: l.vision_action,
      status: l.status,
      createdAt: l.created_at,
      brokenAt: l.broken_at,
    })),
    attendanceSummary: getStudentAttendanceSummary(sid),
    todayAttendanceLogs: db
      .prepare('SELECT * FROM attendance_logs WHERE student_id = ? AND attendance_date = ? ORDER BY period_num ASC')
      .all(sid, todayStr)
      .map(mapAttendanceLog),
    smartGoals: db
      .prepare("SELECT * FROM smart_goals WHERE student_id = ? AND status != 'archived' ORDER BY status ASC, target_date ASC")
      .all(sid)
      .map(mapSmartGoal),
    badgesSummary: evaluateAndSyncStudentBadges(sid).summary,
    todayAffirmationSummary: getStudentTodayAffirmationSummary(sid),
    locationTransparency: getStudentLocationTransparency(sid),
    weeklyCredits: Number(
      (db.prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?').get(sid) as { weekly_credits?: number } | undefined)
        ?.weekly_credits ?? 0
    ),
  });
});

// --- REAL STUDENT AGENDA CRUD (FOLLOWS STUDENT'S OWN CLASSROOMS & LOCATIONS) ---
app.post('/api/student/timetable', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { scheduleType = 'weekday', dayKey = 'Mon-Fri', periodNum, startTime, endTime, title, academyLocation, teacherName, subjectTag, isBreak = false, isExtracurricular = false } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim() || typeof academyLocation !== 'string' || !academyLocation.trim()) {
    res.status(400).json({ error: 'Class name and exact classroom/location are required.' });
    return;
  }
  const validType = ['weekday', 'ab_day', 'rotating', 'block', 'alternating_week'].includes(scheduleType) ? scheduleType : 'weekday';
  const countRow = db.prepare('SELECT COUNT(*) as c FROM timetables WHERE student_id = ?').get(sid) as { c: number };
  const id = `tt-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO timetables (id, student_id, school_id, schedule_type, day_key, period_num, start_time, end_time, classroom_id, title, academy_location, custom_teacher, subject_tag, is_break, is_extracurricular)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    sid,
    req.user!.schoolId,
    validType,
    String(dayKey).trim().slice(0, 30),
    Number(periodNum) || countRow.c + 1,
    String(startTime || '08:30').trim().slice(0, 10),
    String(endTime || '09:20').trim().slice(0, 10),
    title.trim().slice(0, 80),
    academyLocation.trim().slice(0, 80),
    teacherName ? String(teacherName).trim().slice(0, 60) : null,
    subjectTag ? String(subjectTag).trim().slice(0, 40) : title.trim().slice(0, 40),
    isBreak ? 1 : 0,
    isExtracurricular ? 1 : 0
  );
  logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: 'TIMETABLE_ENTRY_ADDED', resourceType: 'timetable', resourceId: id });
  res.status(201).json({ ok: true, id });
});

app.put('/api/student/timetable/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const existing = db
    .prepare('SELECT * FROM timetables WHERE id = ? AND student_id = ?')
    .get(req.params.id, sid) as
    | {
        id: string;
        schedule_type: string;
        day_key: string;
        period_num: number;
        start_time: string;
        end_time: string;
        title: string;
        academy_location: string;
        custom_teacher: string | null;
        subject_tag: string | null;
        is_break: number;
        is_extracurricular: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Agenda entry not found.' });
    return;
  }
  const { scheduleType, dayKey, periodNum, startTime, endTime, title, academyLocation, teacherName, subjectTag, isBreak, isExtracurricular } = req.body ?? {};
  const nextTitle = title !== undefined ? String(title).trim() : existing.title;
  const nextLocation = academyLocation !== undefined ? String(academyLocation).trim() : existing.academy_location;
  if (!nextTitle || nextTitle.length > 80 || !nextLocation || nextLocation.length > 80) {
    res.status(400).json({ error: 'Class name and exact classroom/location must each be between 1 and 80 characters.' });
    return;
  }
  const candidateType = scheduleType !== undefined ? String(scheduleType) : existing.schedule_type;
  const validType = ['weekday', 'ab_day', 'rotating', 'block', 'alternating_week'].includes(candidateType)
    ? candidateType
    : 'weekday';
  const nextPeriod = periodNum !== undefined ? Math.max(1, Math.min(20, Math.floor(Number(periodNum) || existing.period_num))) : existing.period_num;
  const nextDayKey = dayKey !== undefined ? String(dayKey).trim().slice(0, 30) || existing.day_key : existing.day_key;
  const nextStart = startTime !== undefined ? String(startTime).trim().slice(0, 10) || existing.start_time : existing.start_time;
  const nextEnd = endTime !== undefined ? String(endTime).trim().slice(0, 10) || existing.end_time : existing.end_time;
  const nextTeacher =
    teacherName !== undefined ? (String(teacherName).trim() ? String(teacherName).trim().slice(0, 60) : null) : existing.custom_teacher;
  const nextSubject =
    subjectTag !== undefined
      ? String(subjectTag).trim().slice(0, 40) || nextTitle.slice(0, 40)
      : title !== undefined
      ? nextTitle.slice(0, 40)
      : existing.subject_tag || nextTitle.slice(0, 40);
  const nextIsBreak = isBreak !== undefined ? (isBreak ? 1 : 0) : existing.is_break;
  const nextIsExtra = isExtracurricular !== undefined ? (isExtracurricular ? 1 : 0) : existing.is_extracurricular;

  db.prepare(
    `UPDATE timetables
     SET schedule_type = ?, day_key = ?, period_num = ?, start_time = ?, end_time = ?, title = ?, academy_location = ?, custom_teacher = ?, subject_tag = ?, is_break = ?, is_extracurricular = ?
     WHERE id = ? AND student_id = ?`
  ).run(
    validType,
    nextDayKey,
    nextPeriod,
    nextStart,
    nextEnd,
    nextTitle.slice(0, 80),
    nextLocation.slice(0, 80),
    nextTeacher,
    nextSubject,
    nextIsBreak,
    nextIsExtra,
    req.params.id,
    sid
  );
  logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: 'TIMETABLE_ENTRY_UPDATED', resourceType: 'timetable', resourceId: req.params.id });
  res.json({ ok: true });
});

app.delete('/api/student/timetable/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM timetables WHERE id = ? AND student_id = ?').run(req.params.id, req.user!.sub);
  res.json({ ok: true });
});

// --- CUSTOM REAL SCHOOL NAME & GRADE PROFILE (PRESERVES TENANT ISOLATION & VISION DATA) ---
app.patch('/api/student/school-profile', requireAuth, requireRole('student'), rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { realSchoolName, grade } = req.body ?? {};
  if (typeof realSchoolName !== 'string') {
    res.status(400).json({ error: 'Please enter the name of the school you attend.' });
    return;
  }
  const cleanSchoolName = realSchoolName.trim();
  if (cleanSchoolName.length < 2 || cleanSchoolName.length > 120) {
    res.status(400).json({ error: 'School name must be between 2 and 120 characters.' });
    return;
  }
  const cleanGrade = typeof grade === 'string' && grade.trim() ? grade.trim().slice(0, 30) : null;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO student_vision_profiles (student_id, real_school_name, vision_statement, target_goals_json, updated_at)
       VALUES (?, ?, '', '[]', ?)
       ON CONFLICT(student_id) DO UPDATE SET
         real_school_name = excluded.real_school_name,
         updated_at = excluded.updated_at`
    ).run(sid, cleanSchoolName, now);

    if (cleanGrade) {
      db.prepare('UPDATE student_profiles SET grade = ? WHERE student_id = ?').run(cleanGrade, sid);
    }
  });
  tx();

  logAudit({
    actorId: sid,
    actorRole: 'student',
    schoolId: req.user!.schoolId,
    action: 'STUDENT_SCHOOL_PROFILE_UPDATED',
    resourceType: 'student_vision_profile',
    resourceId: sid,
  });

  res.json({
    ok: true,
    realSchoolName: cleanSchoolName,
    grade: cleanGrade,
    user: getUserPayload(sid),
  });
});

// --- "NO MORE LIVING IN LOOPS" VISION & GOAL ALIGNMENT ---
app.get('/api/student/vision', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const row = db.prepare('SELECT * FROM student_vision_profiles WHERE student_id = ?').get(sid) as any;
  const loops = db.prepare('SELECT * FROM student_loop_breakers WHERE student_id = ? ORDER BY status ASC, created_at DESC').all(sid) as any[];
  res.json({
    visionProfile: row
      ? {
          studentId: row.student_id,
          realSchoolName: row.real_school_name || '',
          visionStatement: row.vision_statement || '',
          targetGoals: JSON.parse(row.target_goals_json || '[]'),
          updatedAt: row.updated_at,
        }
      : { studentId: sid, realSchoolName: '', visionStatement: '', targetGoals: [], updatedAt: new Date().toISOString() },
    loopBreakers: loops.map((l) => ({
      id: l.id,
      studentId: l.student_id,
      loopPattern: l.loop_pattern,
      triggerNote: l.trigger_note,
      steeredAwayFrom: l.steered_away_from,
      visionAction: l.vision_action,
      status: l.status,
      createdAt: l.created_at,
      brokenAt: l.broken_at,
    })),
  });
});

app.put('/api/student/vision', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { realSchoolName = '', visionStatement = '', targetGoals = [] } = req.body ?? {};
  const cleanGoals = Array.isArray(targetGoals)
    ? targetGoals.map((g) => String(g).trim().slice(0, 140)).filter(Boolean).slice(0, 8)
    : [];
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO student_vision_profiles (student_id, real_school_name, vision_statement, target_goals_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(student_id) DO UPDATE SET
       real_school_name = excluded.real_school_name,
       vision_statement = excluded.vision_statement,
       target_goals_json = excluded.target_goals_json,
       updated_at = excluded.updated_at`
  ).run(sid, String(realSchoolName).trim().slice(0, 120), String(visionStatement).trim().slice(0, 400), JSON.stringify(cleanGoals), now);
  res.json({ ok: true, updatedAt: now, user: getUserPayload(sid) });
});

app.post('/api/student/loops', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { loopPattern, triggerNote = '', steeredAwayFrom = '', visionAction } = req.body ?? {};
  if (typeof loopPattern !== 'string' || !loopPattern.trim() || typeof visionAction !== 'string' || !visionAction.trim()) {
    res.status(400).json({ error: 'Describe the loop pattern and your new vision-aligned action.' });
    return;
  }
  const id = `loop-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO student_loop_breakers (id, student_id, loop_pattern, trigger_note, steered_away_from, vision_action, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE_LOOP', ?)`
  ).run(
    id,
    sid,
    loopPattern.trim().slice(0, 240),
    String(triggerNote).trim().slice(0, 200),
    String(steeredAwayFrom).trim().slice(0, 200),
    visionAction.trim().slice(0, 240),
    now
  );
  res.status(201).json({ ok: true, id });
});

app.patch('/api/student/loops/:id/break', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const row = db.prepare('SELECT * FROM student_loop_breakers WHERE id = ? AND student_id = ?').get(req.params.id, sid) as any;
  if (!row) {
    res.status(404).json({ error: 'Loop entry not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE student_loop_breakers SET status = 'LOOP_BROKEN', broken_at = ? WHERE id = ? AND student_id = ?").run(now, row.id, sid);
  db.prepare(
    `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
     VALUES (?, ?, 'Loop Broken', ?, 'loop_breaker', ?, '30-day', ?)`
  ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, `Broke loop: ${row.vision_action.slice(0, 100)}`, row.id, now);
  db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 10 WHERE student_id = ?').run(sid);
  res.json({ ok: true, brokenAt: now });
});

// --- GAMIFIED ATTENDANCE (DAILY & PERIOD CHECK-INS, STREAKS, XP) ---
app.get('/api/student/attendance', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const summary = getStudentAttendanceSummary(sid);
  const logs = db
    .prepare('SELECT * FROM attendance_logs WHERE student_id = ? ORDER BY attendance_date DESC, period_num ASC LIMIT 30')
    .all(sid)
    .map(mapAttendanceLog);
  res.json({ summary, logs });
});

app.post('/api/student/attendance/checkin', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  // Students are NOT allowed to self-claim attendance XP rewards manually.
  // Attendance verification & XP are awarded automatically when the teacher's registered classroom device
  // detects the student in proximity during their scheduled class period.
  logAudit({
    actorId: req.user!.sub,
    actorRole: req.user!.role,
    schoolId: req.user!.schoolId,
    action: 'STUDENT_SELF_CLAIM_ATTENDANCE_BLOCKED',
    resourceType: 'attendance_log',
    resourceId: req.user!.sub,
  });
  res.status(403).json({
    error:
      'Manual attendance XP self-claim is disabled. Attendance and XP rewards are awarded automatically when you are in your scheduled classroom and your teacher’s registered classroom device detects you in proximity.',
    code: 'AUTO_TEACHER_DEVICE_PROXIMITY_REQUIRED',
  });
  return;
  const sid = req.user!.sub;
  const schoolId = req.user!.schoolId;
  const { timetableEntryId, moodNote, status = 'on_time' } = req.body ?? {};
  const todayStr = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();

  let periodNum = 0;
  let classTitle = 'Daily Morning Arrival';
  let academyLocation = 'Main Entrance Quad';
  let ttId: string | null = null;

  if (timetableEntryId) {
    const tt = db
      .prepare('SELECT * FROM timetables WHERE id = ? AND student_id = ?')
      .get(String(timetableEntryId), sid) as any;
    if (!tt) {
      res.status(404).json({ error: 'Timetable classroom entry not found.' });
      return;
    }
    periodNum = Number(tt.period_num);
    classTitle = tt.title;
    academyLocation = tt.academy_location;
    ttId = tt.id;
  }

  const existing = db
    .prepare('SELECT id FROM attendance_logs WHERE student_id = ? AND attendance_date = ? AND period_num = ?')
    .get(sid, todayStr, periodNum);
  if (existing) {
    res.status(409).json({
      error: periodNum === 0 ? 'You already checked in for today! Keep building your momentum.' : `Already checked in to Period ${periodNum} today.`,
    });
    return;
  }

  const xpEarned = periodNum === 0 ? 15 : 10;
  const safeStatus = ['on_time', 'present', 'late', 'excused'].includes(status) ? status : 'on_time';
  const id = `att-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO attendance_logs (id, student_id, school_id, timetable_entry_id, attendance_date, period_num, class_title, academy_location, status, xp_earned, mood_note, checked_in_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    sid,
    schoolId,
    ttId,
    todayStr,
    periodNum,
    classTitle,
    academyLocation,
    safeStatus,
    xpEarned,
    moodNote ? String(moodNote).trim().slice(0, 200) : null,
    now
  );

  // Update streak & XP (never punitive on missed days — resets cleanly to 1 and celebrates returning!)
  const prev = db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(sid) as any;
  const yesterdayStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  let nextStreak = Number(prev?.current_streak ?? 0);
  const lastDate = prev?.last_checkin_date;
  if (!lastDate) {
    nextStreak = 1;
  } else if (lastDate === todayStr) {
    nextStreak = Math.max(1, nextStreak);
  } else if (lastDate === yesterdayStr) {
    nextStreak = nextStreak + 1;
  } else {
    nextStreak = 1;
  }
  const nextTotalCheckins = Number(prev?.total_checkins ?? 0) + 1;
  const nextLongest = Math.max(Number(prev?.longest_streak ?? 0), nextStreak);
  const nextXp = Number(prev?.total_xp ?? 0) + xpEarned;
  const nextLevel = Math.floor(nextXp / 100) + 1;
  const badge = computeStreakBadge(nextStreak, nextTotalCheckins);

  db.prepare(
    `INSERT INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id) DO UPDATE SET
       current_streak = excluded.current_streak,
       longest_streak = excluded.longest_streak,
       total_checkins = excluded.total_checkins,
       total_xp = excluded.total_xp,
       level = excluded.level,
       last_checkin_date = excluded.last_checkin_date,
       streak_badge = excluded.streak_badge`
  ).run(sid, nextStreak, nextLongest, nextTotalCheckins, nextXp, nextLevel, todayStr, badge);

  db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 5 WHERE student_id = ?').run(sid);
  if (periodNum === 0) {
    db.prepare(
      `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
       VALUES (?, ?, 'Attendance Quest', ?, 'attendance', ?, '30-day', ?)`
    ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, `Daily Check-In Streak Day ${nextStreak} (${academyLocation})`, id, now);
  }

  // Unlock milestone badge permanently at 5+ total check-ins
  if (nextTotalCheckins >= 5) {
    const hasBadge = db.prepare("SELECT 1 FROM achievements WHERE student_id = ? AND creative_unlock_key = 'unlock_attendance_compass'").get(sid);
    if (!hasBadge) {
      db.prepare(
        `INSERT INTO achievements (id, student_id, category, title, description, evidence_ref, week_label, creative_unlock_key, earned_at)
         VALUES (?, ?, 'learning', 'Steady Arrival Explorer', 'Checked into 5 or more classes and daily sessions with steady momentum.', ?, 'Attendance Milestone', 'unlock_attendance_compass', ?)`
      ).run(`ach-${crypto.randomUUID().slice(0, 8)}`, sid, id, now);
    }
  }

  logAudit({ actorId: sid, actorRole: 'student', schoolId, action: 'ATTENDANCE_CHECKIN', resourceType: 'attendance_log', resourceId: id, details: { periodNum, xpEarned } });
  res.status(201).json({
    ok: true,
    id,
    xpEarned,
    summary: getStudentAttendanceSummary(sid),
  });
});

// --- SMART GOAL TRACKER (S-M-A-R-T GOALS + STEP CHECKLISTS + REWARDS) ---
app.get('/api/student/smart-goals', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM smart_goals WHERE student_id = ? ORDER BY status ASC, target_date ASC, created_at DESC')
    .all(req.user!.sub);
  res.json({ smartGoals: rows.map(mapSmartGoal) });
});

app.post('/api/student/smart-goals', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const b = req.body ?? {};
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const specificDetail = typeof b.specificDetail === 'string' ? b.specificDetail.trim() : '';
  const measurableMetric = typeof b.measurableMetric === 'string' ? b.measurableMetric.trim() : '';
  const achievablePlan = typeof b.achievablePlan === 'string' ? b.achievablePlan.trim() : '';
  const relevantVision = typeof b.relevantVision === 'string' ? b.relevantVision.trim() : '';
  const targetDate = typeof b.targetDate === 'string' && b.targetDate.trim() ? b.targetDate.trim().slice(0, 20) : new Date(Date.now() + 86400000 * 14).toISOString().slice(0, 10);

  if (!title || !specificDetail || !measurableMetric) {
    res.status(400).json({ error: 'Goal title, Specific plan, and Measurable target are required.' });
    return;
  }

  const targetValue = Math.max(1, Math.min(1000, Number(b.targetValue) || 5));
  const unitLabel = typeof b.unitLabel === 'string' && b.unitLabel.trim() ? b.unitLabel.trim().slice(0, 30) : 'steps';
  const category = ['academic', 'personal', 'habit', 'friendship', 'creative'].includes(b.category) ? b.category : 'academic';
  const rawSteps = Array.isArray(b.steps)
    ? b.steps
        .map((s: any, idx: number) => ({
          id: typeof s?.id === 'string' ? s.id : `st-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
          label: typeof s === 'string' ? s.trim() : String(s?.label || '').trim(),
          done: Boolean(s?.done),
        }))
        .filter((s: any) => s.label.length > 0)
        .slice(0, 12)
    : [];

  const id = `sg-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO smart_goals (id, student_id, title, specific_detail, measurable_metric, target_value, current_value, unit_label, achievable_plan, relevant_vision, target_date, category, steps_json, status, linked_loop_id, xp_reward, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'active', ?, 50, ?, ?)`
  ).run(
    id,
    sid,
    title.slice(0, 120),
    specificDetail.slice(0, 300),
    measurableMetric.slice(0, 160),
    targetValue,
    unitLabel,
    (achievablePlan || 'Take one steady step every school day.').slice(0, 300),
    (relevantVision || 'Aligned with my personal vision.').slice(0, 300),
    targetDate,
    category,
    JSON.stringify(rawSteps),
    b.linkedLoopId ? String(b.linkedLoopId) : null,
    now,
    now
  );

  logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: 'SMART_GOAL_CREATED', resourceType: 'smart_goal', resourceId: id });
  const created = db.prepare('SELECT * FROM smart_goals WHERE id = ?').get(id);
  res.status(201).json({ ok: true, goal: mapSmartGoal(created) });
});

app.patch('/api/student/smart-goals/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const row = db.prepare('SELECT * FROM smart_goals WHERE id = ? AND student_id = ?').get(req.params.id, sid) as any;
  if (!row) {
    res.status(404).json({ error: 'SMART goal not found.' });
    return;
  }

  const b = req.body ?? {};
  const now = new Date().toISOString();
  let steps = JSON.parse(row.steps_json || '[]');
  if (Array.isArray(b.steps)) {
    steps = b.steps.map((s: any, idx: number) => ({
      id: String(s.id || `st-${idx + 1}`),
      label: String(s.label || '').trim().slice(0, 140),
      done: Boolean(s.done),
    }));
  }

  const targetValue = b.targetValue !== undefined ? Math.max(1, Number(b.targetValue) || row.target_value) : Number(row.target_value);
  let currentValue = row.current_value;
  if (typeof b.delta === 'number') {
    currentValue = Math.max(0, Math.min(targetValue, Number(row.current_value) + b.delta));
  } else if (typeof b.currentValue === 'number') {
    currentValue = Math.max(0, Math.min(targetValue, b.currentValue));
  }

  let nextStatus = row.status;
  if (['active', 'completed', 'archived'].includes(b.status)) {
    nextStatus = b.status;
  } else if (currentValue >= targetValue && row.status === 'active') {
    nextStatus = 'completed';
  }

  const justCompleted = row.status !== 'completed' && nextStatus === 'completed';
  if (justCompleted) {
    currentValue = targetValue;
  }

  db.prepare(
    `UPDATE smart_goals
     SET current_value = ?, target_value = ?, steps_json = ?, status = ?, updated_at = ?, completed_at = COALESCE(?, completed_at)
     WHERE id = ? AND student_id = ?`
  ).run(
    currentValue,
    targetValue,
    JSON.stringify(steps),
    nextStatus,
    now,
    justCompleted ? now : null,
    row.id,
    sid
  );

  if (justCompleted) {
    db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 15 WHERE student_id = ?').run(sid);
    db.prepare(
      `INSERT INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, streak_badge)
       VALUES (?, 0, 0, 0, ?, 1, 'Rising Bulldog')
       ON CONFLICT(student_id) DO UPDATE SET
         total_xp = attendance_streaks.total_xp + ?,
         level = CAST((attendance_streaks.total_xp + ?) / 100 AS INTEGER) + 1`
    ).run(sid, Number(row.xp_reward ?? 50), Number(row.xp_reward ?? 50), Number(row.xp_reward ?? 50));
    db.prepare(
      `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
       VALUES (?, ?, 'SMART Goal Completed', ?, 'smart_goal', ?, '30-day', ?)`
    ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, `Achieved SMART Goal: ${row.title.slice(0, 90)}`, row.id, now);
    logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: 'SMART_GOAL_COMPLETED', resourceType: 'smart_goal', resourceId: row.id });
  }

  const updated = db.prepare('SELECT * FROM smart_goals WHERE id = ?').get(row.id);
  res.json({ ok: true, justCompleted, goal: mapSmartGoal(updated) });
});

app.delete('/api/student/smart-goals/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const result = db.prepare('DELETE FROM smart_goals WHERE id = ? AND student_id = ?').run(req.params.id, req.user!.sub);
  if (result.changes === 0) {
    res.status(404).json({ error: 'SMART goal not found.' });
    return;
  }
  res.json({ ok: true });
});

// --- INTERACTIVE CAMPUS ROUTE MAP & GRAPH PATHFINDING (ALIGNED WITH REAL AGENDA + 3D QUAD, ZERO REAL-WORLD GPS) ---
function parseCsvParam(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 120)
    .slice(0, 40);
}

function isSafeCampusNodeId(value: string): boolean {
  return /^[a-zA-Z0-9._:-]{1,80}$/.test(value);
}

function buildStudentCampusMapState(
  sid: string,
  schoolId: string,
  opts?: {
    fromId?: string;
    toId?: string;
    blockedEdges?: string[];
    blockedNodes?: string[];
    nowTime?: string;
    accessibleOnly?: boolean;
  }
) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const userRow = db
    .prepare(
      `SELECT COALESCE(NULLIF(TRIM(vp.real_school_name), ''), s.name) as school_name
       FROM users u JOIN schools s ON s.id = u.school_id LEFT JOIN student_vision_profiles vp ON vp.student_id = u.id
       WHERE u.id = ?`
    )
    .get(sid) as { school_name: string } | undefined;

  const timetable = db
    .prepare(
      `SELECT t.*, COALESCE(t.custom_teacher, u.display_name) as teacher_name
       FROM timetables t
       LEFT JOIN classrooms c ON c.id = t.classroom_id
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE t.student_id = ?
       ORDER BY t.period_num ASC, t.start_time ASC`
    )
    .all(sid) as any[];

  const exceptions = db
    .prepare(
      `SELECT * FROM schedule_exceptions
       WHERE school_id = ? AND (target_student_id = ? OR target_classroom_id IN (SELECT classroom_id FROM enrollments WHERE student_id = ?) OR (target_student_id IS NULL AND target_classroom_id IS NULL))
       ORDER BY exception_date DESC`
    )
    .all(schoolId, sid, sid) as any[];

  const todayLogs = db
    .prepare('SELECT period_num FROM attendance_logs WHERE student_id = ? AND attendance_date = ?')
    .all(sid, todayStr) as Array<{ period_num: number }>;
  const checkedSet = new Set(todayLogs.map((l) => l.period_num));

  const roomsSource =
    timetable.length > 0
      ? timetable
      : ACADEMY_LOCATIONS.slice(0, 6).map((loc, idx) => ({
          id: loc.id,
          period_num: idx + 1,
          title: loc.name,
          academy_location: loc.name,
          teacher_name: null,
          start_time: `0${8 + idx}:30`,
          end_time: `0${9 + idx}:20`,
          classroom_id: null,
          is_break: 0,
        }));

  // Compute current & next reachable period based on current server time (or optional HH:MM override for testing)
  const nowDate = new Date();
  let nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (opts?.nowTime && /^\d{1,2}:\d{2}$/.test(opts.nowTime)) {
    const [oh, om] = opts.nowTime.split(':').map(Number);
    if (oh >= 0 && oh <= 23 && om >= 0 && om <= 59) {
      nowMins = oh * 60 + om;
    }
  }

  let currentIdx = 0;
  for (let i = 0; i < roomsSource.length; i++) {
    const [sh, sm] = String(roomsSource[i].start_time || '08:30').split(':').map(Number);
    const [eh, em] = String(roomsSource[i].end_time || '09:20').split(':').map(Number);
    const sMins = (sh || 0) * 60 + (sm || 0);
    const eMins = (eh || 0) * 60 + (em || 0);
    if (nowMins >= sMins && nowMins <= eMins) {
      currentIdx = i;
      break;
    }
    if (nowMins < sMins) {
      currentIdx = i;
      break;
    }
  }

  const subjectColor = (title: string): string => {
    if (/math|algebra|geom/i.test(title)) return '#2563EB';
    if (/sci|bio|chem|lab/i.test(title)) return '#0D9488';
    if (/eng|read|lit|writ/i.test(title)) return '#D97706';
    if (/hist|soc|civ/i.test(title)) return '#EA580C';
    if (/art|music|studio/i.test(title)) return '#7C3AED';
    if (/gym|sport|lunch|break/i.test(title)) return '#16A34A';
    return '#1D4ED8';
  };

  // Match ThreeWorldEngine.computeCampusSlots semicircular campus layout projected onto 800x520 SVG map
  const count = roomsSource.length;
  const radius = count <= 4 ? 14 : count <= 7 ? 17.5 : 21;
  const scale = 200 / radius;
  const cancelledNodeIds: string[] = [];
  const blockReasonsByNode: Record<string, string> = {};

  const roomNodes: any[] = roomsSource.map((r, i) => {
    const t = count === 1 ? 0 : i / (count - 1);
    const angle = -Math.PI * 0.78 + t * Math.PI * 1.56;
    const worldX = Math.sin(angle) * radius;
    const worldZ = -Math.cos(angle) * radius * 0.86;
    const x = Math.round(400 + worldX * scale * 1.35);
    const y = Math.round(270 + worldZ * scale * 0.92);
    const matchingExc =
      exceptions.find(
        (ex) =>
          r.classroom_id &&
          ex.target_classroom_id === r.classroom_id &&
          ex.exception_date === todayStr &&
          ex.exception_type === 'cancel'
      ) ||
      exceptions.find(
        (ex) => r.classroom_id && ex.target_classroom_id === r.classroom_id && ex.exception_date === todayStr
      ) ||
      exceptions.find((ex) => r.classroom_id && ex.target_classroom_id === r.classroom_id) ||
      exceptions.find(
        (ex) => !ex.target_classroom_id && (!ex.target_student_id || ex.target_student_id === sid) && ex.exception_date === todayStr
      );
    const isCancelledToday = Boolean(
      matchingExc && matchingExc.exception_type === 'cancel' && matchingExc.exception_date === todayStr
    );
    if (isCancelledToday) {
      cancelledNodeIds.push(r.id);
      blockReasonsByNode[r.id] = `${matchingExc.title}: ${matchingExc.notes || 'Class cancelled today'}`;
    }
    const effectiveLocation =
      matchingExc && matchingExc.exception_type === 'room_change' && matchingExc.new_location
        ? `${matchingExc.new_location} (Relocated)`
        : r.academy_location;

    return {
      id: r.id,
      kind: 'agenda_room',
      periodNum: r.period_num,
      title: r.title,
      locationName: effectiveLocation,
      teacherName: (matchingExc?.substitute_teacher || r.teacher_name) || null,
      startTime: r.start_time,
      endTime: r.end_time,
      x,
      y,
      accentColor: subjectColor(r.title),
      isCurrentPeriod: i === currentIdx,
      isNextPeriod: false,
      checkedInToday: checkedSet.has(Number(r.period_num)),
      hasException: Boolean(matchingExc),
      exceptionNote: matchingExc ? `${matchingExc.title}: ${matchingExc.new_location || matchingExc.notes}` : null,
      isBlocked: isCancelledToday,
      blockReason: isCancelledToday ? blockReasonsByNode[r.id] : null,
      isBreak: Boolean(r.is_break),
      category: r.is_break ? 'Break / Commons' : 'Class Period',
    };
  });

  // Choose next period skipping any room cancelled today
  let nextIdx = -1;
  if (roomNodes.length > 1) {
    for (let offset = 1; offset < roomNodes.length; offset++) {
      const candidateIdx = (currentIdx + offset) % roomNodes.length;
      if (!roomNodes[candidateIdx].isBlocked) {
        nextIdx = candidateIdx;
        break;
      }
    }
  }
  if (nextIdx >= 0) {
    roomNodes[nextIdx].isNextPeriod = true;
  }

  // Add 4 outer campus zone landmarks (Main Quad, Botanical Gardens, Library, Courtyard)
  const landmarkNodes: any[] = [
    { id: 'zone-quad', title: 'Main Compass Quad', locationName: 'Central Gathering Plaza', x: 400, y: 270, accentColor: '#38BDF8', category: 'Central Hub' },
    { id: 'zone-gardens', title: 'Botanical Learning Gardens', locationName: 'Terrace B & Eco Plots', x: 110, y: 440, accentColor: '#16A34A', category: 'Outdoor Lab' },
    { id: 'zone-library', title: 'Reading & Reflection Library', locationName: 'Quiet Study Dome', x: 690, y: 440, accentColor: '#D97706', category: 'Study Zone' },
    { id: 'zone-pavilion', title: 'Indoor Sports & Wellness', locationName: 'Teamwork Court', x: 400, y: 455, accentColor: '#0EA5E9', category: 'Athletics' },
  ].map((lm) => ({
    ...lm,
    kind: 'campus_zone',
    isCurrentPeriod: false,
    isNextPeriod: false,
    checkedInToday: false,
    hasException: false,
    exceptionNote: null,
    isBlocked: false,
    blockReason: null,
  }));

  const graph = buildCampusGraph({
    roomNodes,
    landmarkNodes,
    blockedEdgeIds: opts?.blockedEdges ?? [],
    blockedNodeIds: [...cancelledNodeIds, ...(opts?.blockedNodes ?? [])],
    blockReasonsByNode,
  });

  const currentPeriodId = roomsSource[currentIdx]?.id ?? null;
  const nextPeriodId = nextIdx >= 0 ? roomsSource[nextIdx]?.id ?? null : null;
  const routeFrom = opts?.fromId || currentPeriodId;
  const routeTo = opts?.toId || nextPeriodId;
  const activeRoute =
    routeFrom && routeTo
      ? findCampusRoute(graph, routeFrom, routeTo, { accessibleOnly: Boolean(opts?.accessibleOnly) })
      : null;

  return {
    schoolName: userRow?.school_name || 'My Academy',
    today: todayStr,
    nodes: graph.nodes,
    edges: graph.edges,
    blockedEdgeIds: graph.blockedEdgeIds,
    blockedNodeIds: graph.blockedNodeIds,
    activeRoute,
    currentPeriodId,
    nextPeriodId,
    checkedInCountToday: todayLogs.length,
    exceptionsCount: exceptions.length,
  };
}

app.get('/api/academy/map', requireAuth, (req: AuthedRequest, res) => {
  const fromId = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
  const toId = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
  if ((fromId && !isSafeCampusNodeId(fromId)) || (toId && !isSafeCampusNodeId(toId))) {
    res.status(400).json({ error: 'Invalid campus node identifier.' });
    return;
  }
  const nowTime = typeof req.query.nowTime === 'string' && req.query.nowTime.trim() ? req.query.nowTime.trim() : undefined;
  const blockedEdges = parseCsvParam(req.query.blockedEdges);
  const blockedNodes = parseCsvParam(req.query.blockedNodes);
  const accessibleOnly = req.query.accessibleOnly === 'true' || req.query.accessibleOnly === '1';

  const payload = buildStudentCampusMapState(req.user!.sub, req.user!.schoolId, {
    fromId,
    toId,
    blockedEdges,
    blockedNodes,
    nowTime,
    accessibleOnly,
  });
  res.json(payload);
});

app.get('/api/academy/route', requireAuth, (req: AuthedRequest, res) => {
  const fromId = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const toId = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  if (!fromId || !toId) {
    res.status(400).json({ error: 'Both "from" and "to" campus node IDs are required.' });
    return;
  }
  if (!isSafeCampusNodeId(fromId) || !isSafeCampusNodeId(toId)) {
    res.status(400).json({ error: 'Invalid campus node identifier format.' });
    return;
  }
  const blockedEdges = parseCsvParam(req.query.blockedEdges);
  const blockedNodes = parseCsvParam(req.query.blockedNodes);
  const nowTime = typeof req.query.nowTime === 'string' && req.query.nowTime.trim() ? req.query.nowTime.trim() : undefined;
  const accessibleOnly = req.query.accessibleOnly === 'true' || req.query.accessibleOnly === '1';

  const mapState = buildStudentCampusMapState(req.user!.sub, req.user!.schoolId, {
    fromId,
    toId,
    blockedEdges,
    blockedNodes,
    nowTime,
    accessibleOnly,
  });
  res.json({
    route: mapState.activeRoute,
    blockedEdgeIds: mapState.blockedEdgeIds,
    blockedNodeIds: mapState.blockedNodeIds,
    currentPeriodId: mapState.currentPeriodId,
    nextPeriodId: mapState.nextPeriodId,
  });
});

app.put('/api/student/accessibility', requireAuth, (req: AuthedRequest, res) => {
  const prefs = req.body;
  if (!prefs || typeof prefs !== 'object') {
    res.status(400).json({ error: 'Invalid preferences object.' });
    return;
  }
  const now = new Date().toISOString();
  if (req.user!.role === 'student' || req.user!.role === 'guest') {
    db.prepare('UPDATE student_profiles SET accessibility_prefs_json = ?, updated_at = ? WHERE student_id = ?').run(
      JSON.stringify(prefs),
      now,
      req.user!.sub
    );
  }
  res.json({ ok: true, accessibilityPrefs: prefs });
});

// --- ASSIGNMENTS & OFFLINE SYNC WITH CONFLICT DETECTION ---
app.post('/api/assignments/:id/submit', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const assignmentId = req.params.id;
  const sid = req.user!.sub;
  const { contentText, worksheetAnswers, attachmentName, status, expectedVersion } = req.body ?? {};

  const assignment = db
    .prepare(
      `SELECT a.id, a.school_id, a.teacher_id, a.title FROM assignments a
       JOIN enrollments e ON e.classroom_id = a.classroom_id
       WHERE a.id = ? AND e.student_id = ? AND a.school_id = ?`
    )
    .get(assignmentId, sid, req.user!.schoolId) as { id: string; school_id: string; teacher_id: string; title: string } | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Assignment not found or not enrolled.' });
    return;
  }

  const existing = db.prepare('SELECT id, version, content_text, updated_at FROM submissions WHERE assignment_id = ? AND student_id = ?').get(assignmentId, sid) as
    | { id: string; version: number; content_text: string; updated_at: string }
    | undefined;

  if (existing && typeof expectedVersion === 'number' && expectedVersion < existing.version) {
    res.status(409).json({
      error: 'Sync conflict detected: a newer version of your work already exists on the server. Your draft was not silently overwritten.',
      serverVersion: existing.version,
      serverContent: existing.content_text,
      serverUpdatedAt: existing.updated_at,
    });
    return;
  }

  const now = new Date().toISOString();
  const safeStatus = status === 'draft' ? 'draft' : 'submitted';
  const nextVersion = existing ? existing.version + 1 : 1;
  const subId = existing?.id ?? `sub-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO submissions (id, assignment_id, student_id, content_text, worksheet_answers_json, attachment_name, status, submitted_at, updated_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(assignment_id, student_id) DO UPDATE SET
       content_text = excluded.content_text,
       worksheet_answers_json = excluded.worksheet_answers_json,
       attachment_name = excluded.attachment_name,
       status = excluded.status,
       submitted_at = COALESCE(excluded.submitted_at, submissions.submitted_at),
       updated_at = excluded.updated_at,
       version = excluded.version`
  ).run(
    subId,
    assignmentId,
    sid,
    String(contentText ?? '').slice(0, 5000),
    JSON.stringify(worksheetAnswers ?? {}),
    attachmentName ? String(attachmentName).slice(0, 140) : null,
    safeStatus,
    safeStatus === 'submitted' ? now : null,
    now,
    nextVersion
  );

  if (safeStatus === 'submitted') {
    db.prepare(
      `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
       VALUES (?, ?, 'submission', ?, ?, 'teacher-portal', 0, ?)`
    ).run(`notif-${crypto.randomUUID().slice(0, 8)}`, assignment.teacher_id, 'New Student Submission', `A student submitted "${assignment.title}".`, now);
    db.prepare(
      `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
       VALUES (?, ?, 'Academic Effort', ?, 'submission', ?, '30-day', ?)`
    ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, `Submitted: ${assignment.title}`, subId, now);
  }

  logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: `ASSIGNMENT_${safeStatus.toUpperCase()}`, resourceType: 'submission', resourceId: subId });
  res.json({ ok: true, id: subId, status: safeStatus, version: nextVersion, updatedAt: now });
});

// --- MIRA REFLECTA AI, LEARNING PREFERENCES & MEMORY ---
app.get('/api/mira/state', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const prefs = db.prepare('SELECT * FROM learning_preferences WHERE student_id = ?').all(sid);
  const memories = db.prepare('SELECT * FROM authorized_learning_memory WHERE student_id = ? ORDER BY updated_at DESC').all(sid);
  const conversations = db.prepare('SELECT * FROM mira_conversations WHERE student_id = ? ORDER BY updated_at DESC LIMIT 10').all(sid);
  const avatar = db.prepare('SELECT * FROM avatar_customization WHERE student_id = ?').get(sid) as any;

  res.json({
    availability: getMiraAvailabilityStatus(),
    preferences: prefs.map((p: any) => ({
      id: p.id,
      studentId: p.student_id,
      subject: p.subject,
      preferredFormat: p.preferred_format,
      readingLevel: p.reading_level,
      pacing: p.pacing,
      ttsEnabled: Boolean(p.tts_enabled),
      sttEnabled: Boolean(p.stt_enabled),
      language: p.language,
    })),
    memories: memories.map((m: any) => ({
      id: m.id,
      studentId: m.student_id,
      category: m.category,
      summary: m.summary,
      helpfulMethod: m.helpful_method,
      consentGranted: Boolean(m.consent_granted),
      createdAt: m.created_at,
      updatedAt: m.updated_at,
    })),
    conversations: conversations.map((c: any) => ({
      id: c.id,
      title: c.title,
      subject: c.subject,
      messages: JSON.parse(c.messages_json || '[]'),
      updatedAt: c.updated_at,
    })),
    companion: avatar
      ? {
          miraName: avatar.mira_name,
          miraStyle: avatar.mira_style,
          miraOutfit: avatar.mira_outfit,
          miraHair: avatar.mira_hair,
          miraAccessory: avatar.mira_accessory,
          miraVoice: avatar.mira_voice,
          miraTone: avatar.mira_tone,
          miraInterests: JSON.parse(avatar.mira_interests_json || '[]'),
        }
      : null,
  });
});

app.post('/api/mira/chat', requireAuth, rateLimit(30, 60_000), requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), async (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { message, subject = 'General', conversationId, mode = 'tutor', experienceConfig } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Please type a question or message for Mira Reflecta.' });
    return;
  }

  const profile = db
    .prepare(
      `SELECT u.display_name, sp.grade, COALESCE(NULLIF(TRIM(vp.real_school_name), ''), s.name) as school_name
       FROM users u
       JOIN student_profiles sp ON sp.student_id = u.id
       JOIN schools s ON s.id = u.school_id
       LEFT JOIN student_vision_profiles vp ON vp.student_id = u.id
       WHERE u.id = ?`
    )
    .get(sid) as { display_name: string; grade: string; school_name: string };
  const avatar = db.prepare('SELECT mira_name, mira_tone, mira_style FROM avatar_customization WHERE student_id = ?').get(sid) as
    | { mira_name: string; mira_tone: string; mira_style: string }
    | undefined;
  const prefs = db.prepare('SELECT subject, preferred_format, reading_level, pacing FROM learning_preferences WHERE student_id = ?').all(sid) as any[];
  const memories = db
    .prepare('SELECT category, summary, helpful_method FROM authorized_learning_memory WHERE student_id = ? AND consent_granted = 1 ORDER BY updated_at DESC LIMIT 8')
    .all(sid) as any[];
  const todayClasses = db.prepare('SELECT title, start_time, end_time, academy_location FROM timetables WHERE student_id = ? AND is_break = 0 ORDER BY period_num ASC LIMIT 10').all(sid) as any[];
  const upcomingAssignments = db
    .prepare(
      `SELECT a.title, a.subject, a.due_date FROM assignments a
       JOIN enrollments e ON e.classroom_id = a.classroom_id
       WHERE e.student_id = ? ORDER BY a.due_date ASC LIMIT 5`
    )
    .all(sid) as any[];
  const visionRow = db.prepare('SELECT vision_statement, target_goals_json FROM student_vision_profiles WHERE student_id = ?').get(sid) as any;
  const activeLoopRows = db
    .prepare("SELECT loop_pattern, vision_action FROM student_loop_breakers WHERE student_id = ? AND status = 'ACTIVE_LOOP' LIMIT 5")
    .all(sid) as any[];

  let convRow = conversationId
    ? (db.prepare('SELECT * FROM mira_conversations WHERE id = ? AND student_id = ?').get(conversationId, sid) as any)
    : null;
  const history: Array<{
    role: 'user' | 'mira';
    content: string;
    timestamp: string;
    safetyGuidance?: boolean;
    mood?: string;
    sceneAtmosphere?: string;
    interactiveChoices?: string[];
    immersionLevel?: string;
  }> = convRow ? JSON.parse(convRow.messages_json || '[]') : [];

  const result = await generateMiraReply({
    schoolId: req.user!.schoolId,
    context: {
      studentName: profile?.display_name ?? 'Student',
      grade: profile?.grade ?? 'Grade 5',
      schoolName: profile?.school_name || undefined,
      miraName: avatar?.mira_name ?? 'Mira Reflecta',
      miraTone: avatar?.mira_tone ?? 'encouraging',
      miraStyle: avatar?.mira_style ?? 'warm-mentor',
      subject: String(subject),
      experienceConfig: experienceConfig && typeof experienceConfig === 'object' ? experienceConfig : undefined,
      learningPrefs: prefs.map((p) => ({
        subject: p.subject,
        preferredFormat: p.preferred_format,
        readingLevel: p.reading_level,
        pacing: p.pacing,
      })),
      memories: memories.map((m) => ({
        category: m.category,
        summary: m.summary,
        helpfulMethod: m.helpful_method,
      })),
      todayClasses: todayClasses.map((c) => ({
        title: c.title,
        startTime: c.start_time,
        endTime: c.end_time,
        academyLocation: c.academy_location,
      })),
      upcomingAssignments: upcomingAssignments.map((a) => ({
        title: a.title,
        subject: a.subject,
        dueDate: a.due_date,
      })),
      visionStatement: visionRow?.vision_statement || undefined,
      targetGoals: visionRow?.target_goals_json ? JSON.parse(visionRow.target_goals_json) : [],
      activeLoops: activeLoopRows.map((l) => ({
        loopPattern: l.loop_pattern,
        visionAction: l.vision_action,
      })),
      attendanceSummary: getStudentAttendanceSummary(sid),
      smartGoals: db
        .prepare("SELECT title, current_value, target_value, unit_label, target_date FROM smart_goals WHERE student_id = ? AND status = 'active' LIMIT 5")
        .all(sid)
        .map((g: any) => ({
          title: g.title,
          currentValue: g.current_value,
          targetValue: g.target_value,
          unitLabel: g.unit_label,
          targetDate: g.target_date,
        })),
    },
    history,
    userMessage: message.trim().slice(0, 1200),
    mode: mode === 'alternative' || mode === 'scenario' ? mode : 'tutor',
  });

  if (!result.ok) {
    res.status(503).json({
      error: result.error,
      safetyGuidance: result.safetyGuidance,
      escalationResources: result.escalationResources ?? null,
      unavailable: true,
    });
    return;
  }

  const now = new Date().toISOString();
  const nextHistory = [
    ...history,
    { role: 'user' as const, content: message.trim().slice(0, 1200), timestamp: now },
    {
      role: 'mira' as const,
      content: result.reply!,
      timestamp: now,
      safetyGuidance: result.safetyGuidance,
      mood: result.mood,
      sceneAtmosphere: result.sceneAtmosphere,
      interactiveChoices: result.interactiveChoices,
      immersionLevel: result.immersionLevel,
    },
  ];

  const cid = convRow?.id ?? `mconv-${crypto.randomUUID().slice(0, 8)}`;
  if (convRow) {
    db.prepare('UPDATE mira_conversations SET messages_json = ?, updated_at = ? WHERE id = ? AND student_id = ?').run(
      JSON.stringify(nextHistory),
      now,
      cid,
      sid
    );
  } else {
    db.prepare(
      `INSERT INTO mira_conversations (id, student_id, title, subject, messages_json, is_private, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).run(cid, sid, message.trim().slice(0, 50), String(subject), JSON.stringify(nextHistory), now);
  }

  res.json({
    conversationId: cid,
    reply: result.reply,
    mood: result.mood,
    sceneAtmosphere: result.sceneAtmosphere ?? null,
    interactiveChoices: result.interactiveChoices ?? [],
    immersionLevel: result.immersionLevel ?? 'immersive',
    safetyGuidance: result.safetyGuidance,
    escalationResources: result.escalationResources ?? null,
    outputFiltered: Boolean(result.outputFiltered),
    teachingFirstGuided: Boolean(result.teachingFirstGuided),
    latencyMs: result.latencyMs,
    messages: nextHistory,
  });
});

app.delete('/api/mira/conversations/:id', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM mira_conversations WHERE id = ? AND student_id = ?').run(req.params.id, req.user!.sub);
  res.json({ ok: true });
});

app.put('/api/mira/preferences', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { subject, preferredFormat, readingLevel, pacing, ttsEnabled, sttEnabled, language } = req.body ?? {};
  if (typeof subject !== 'string' || !subject.trim()) {
    res.status(400).json({ error: 'Subject is required.' });
    return;
  }
  const allowedFormats = ['visual', 'audio', 'step-by-step', 'interactive-examples', 'story-based'];
  const allowedLevels = ['simplified', 'standard', 'enriched'];
  const allowedPacing = ['gentle', 'steady', 'brisk'];
  const safeFormat = allowedFormats.includes(String(preferredFormat)) ? String(preferredFormat) : 'visual';
  const safeLevel = allowedLevels.includes(String(readingLevel)) ? String(readingLevel) : 'standard';
  const safePacing = allowedPacing.includes(String(pacing)) ? String(pacing) : 'steady';
  const id = `lp-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO learning_preferences (id, student_id, subject, preferred_format, reading_level, pacing, tts_enabled, stt_enabled, language)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id, subject) DO UPDATE SET
       preferred_format = excluded.preferred_format,
       reading_level = excluded.reading_level,
       pacing = excluded.pacing,
       tts_enabled = excluded.tts_enabled,
       stt_enabled = excluded.stt_enabled,
       language = excluded.language`
  ).run(
    id,
    sid,
    subject.trim().slice(0, 40),
    safeFormat,
    safeLevel,
    safePacing,
    ttsEnabled ? 1 : 0,
    sttEnabled ? 1 : 0,
    String(language ?? 'English').trim().slice(0, 32) || 'English'
  );
  res.json({ ok: true });
});

app.post('/api/mira/memory', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { category, summary, helpfulMethod, consentGranted = true } = req.body ?? {};
  if (typeof summary !== 'string' || !summary.trim()) {
    res.status(400).json({ error: 'Memory summary is required.' });
    return;
  }
  const allowedCategories = ['helpful_method', 'preference', 'goal', 'strength'];
  const safeCategory = allowedCategories.includes(String(category)) ? String(category) : 'helpful_method';
  const id = `mem-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO authorized_learning_memory (id, student_id, category, summary, helpful_method, consent_granted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, sid, safeCategory, summary.trim().slice(0, 400), String(helpfulMethod ?? '').trim().slice(0, 200), consentGranted ? 1 : 0, now, now);
  res.status(201).json({ ok: true, id });
});

app.delete('/api/mira/memory/:id', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:mira'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM authorized_learning_memory WHERE id = ? AND student_id = ?').run(req.params.id, req.user!.sub);
  res.json({ ok: true });
});

// --- PERSONAL DEVELOPMENT: SCENARIOS, REFLECTIONS (STRICTLY PRIVATE), GROWTH ---
app.get('/api/personal-dev/state', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:dashboard'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const reflections = db.prepare('SELECT * FROM personal_reflections WHERE student_id = ? ORDER BY created_at DESC').all(sid);
  const growthRecords = db.prepare('SELECT * FROM growth_records WHERE student_id = ? ORDER BY documented_at DESC').all(sid);
  const decisions = db.prepare('SELECT * FROM scenario_decisions WHERE student_id = ? ORDER BY created_at DESC LIMIT 40').all(sid);

  res.json({
    reflections: reflections.map((r: any) => ({
      id: r.id,
      studentId: r.student_id,
      entryType: r.entry_type,
      before: JSON.parse(r.before_json),
      during: JSON.parse(r.during_json),
      after: JSON.parse(r.after_json),
      flawId: r.flaw_id,
      fixId: r.fix_id,
      isPrivate: Boolean(r.is_private),
      createdAt: r.created_at,
    })),
    growthRecords: growthRecords.map((g: any) => ({
      id: g.id,
      studentId: g.student_id,
      category: g.category,
      title: g.title,
      evidenceType: g.evidence_type,
      evidenceId: g.evidence_id,
      timeframeTag: g.timeframe_tag,
      documentedAt: g.documented_at,
    })),
    decisions,
  });
});

app.post('/api/personal-dev/decision', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { scenarioId, stepId, choiceId, flawIdentified, fixExplored, retried, titleForGrowth } = req.body ?? {};
  if (!scenarioId || !choiceId) {
    res.status(400).json({ error: 'scenarioId and choiceId are required.' });
    return;
  }
  const id = `dec-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO scenario_decisions (id, student_id, scenario_id, step_id, choice_id, flaw_identified, fix_explored, retried, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, sid, String(scenarioId), String(stepId ?? 'main'), String(choiceId), flawIdentified ?? null, fixExplored ?? null, retried ? 1 : 0, now);

  if (titleForGrowth) {
    db.prepare(
      `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
       VALUES (?, ?, 'Scenario Practice', ?, 'scenario_decision', ?, '30-day', ?)`
    ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, String(titleForGrowth).slice(0, 140), id, now);
    db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 5 WHERE student_id = ?').run(sid);
  }
  res.status(201).json({ ok: true, id });
});

app.post('/api/personal-dev/reflection', requireAuth, requireTenantContext(), requirePrivateStudentDataAccess(), requirePermission('student:dashboard'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { entryType = 'before_during_after', before, during, after, flawId, fixId } = req.body ?? {};
  const validEntryTypes = ['daily', 'weekly', 'before_during_after', 'learn_one_do_one'];
  if (!validEntryTypes.includes(String(entryType))) {
    res.status(400).json({ error: `Invalid reflection entryType. Allowed: ${validEntryTypes.join(', ')}.` });
    return;
  }
  const id = `ref-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO personal_reflections (id, student_id, entry_type, before_json, during_json, after_json, flaw_id, fix_id, is_private, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(id, sid, String(entryType), JSON.stringify(before ?? {}), JSON.stringify(during ?? {}), JSON.stringify(after ?? {}), flawId ?? null, fixId ?? null, now);

  const label = after?.learned ? `Reflection: ${String(after.learned).slice(0, 80)}` : `Completed ${entryType} reflection`;
  db.prepare(
    `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
     VALUES (?, ?, 'Growth Journey', ?, 'reflection', ?, '30-day', ?)`
  ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, sid, label, id, now);
  db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 8 WHERE student_id = ?').run(sid);

  res.status(201).json({ ok: true, id });
});

// --- AVATAR, DIGITAL BEDROOM, CREATIVE WORLDS ---
app.put('/api/avatar', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const b = req.body ?? {};
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE avatar_customization SET
       skin_tone = ?, hair_style = ?, hair_color = ?, outfit_style = ?, outfit_color = ?, accessory = ?,
       mira_name = ?, mira_style = ?, mira_outfit = ?, mira_hair = ?, mira_accessory = ?, mira_voice = ?, mira_tone = ?, mira_interests_json = ?, updated_at = ?
     WHERE student_id = ?`
  ).run(
    String(b.skinTone ?? '#D8A382'),
    String(b.hairStyle ?? 'curly'),
    String(b.hairColor ?? '#2D241E'),
    String(b.outfitStyle ?? 'hoodie'),
    String(b.outfitColor ?? '#1D4ED8'),
    String(b.accessory ?? 'none'),
    String(b.miraName ?? 'Mira Reflecta').slice(0, 40),
    String(b.miraStyle ?? 'warm-mentor'),
    String(b.miraOutfit ?? 'sage-blazer'),
    String(b.miraHair ?? 'wavy-bob'),
    String(b.miraAccessory ?? 'lapel-pin'),
    String(b.miraVoice ?? 'clear-warm'),
    String(b.miraTone ?? 'encouraging'),
    JSON.stringify(Array.isArray(b.miraInterests) ? b.miraInterests.slice(0, 8) : ['Science', 'Art']),
    now,
    sid
  );
  res.json({ ok: true, updatedAt: now });
});

app.get('/api/bedroom/:ownerId?', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const viewerId = req.user!.sub;
  const targetId = req.params.ownerId && req.params.ownerId !== 'me' ? req.params.ownerId : viewerId;

  const access = canVisitStudentRoom(viewerId, req.user!.schoolId, targetId);
  if (!access.allowed) {
    res.status(403).json({ error: access.reason || 'This Digital Bedroom is private or requires approved friend permission.' });
    return;
  }

  let row = db
    .prepare(`SELECT b.*, u.display_name FROM digital_bedrooms b JOIN users u ON u.id = b.student_id WHERE b.student_id = ?`)
    .get(targetId) as any;

  // Auto-provision a starter Digital Bedroom for any student who does not have one yet
  if (!row && targetId === viewerId) {
    const now = new Date().toISOString();
    const starterFurniture = [
      { id: 'starter-bed', type: 'bed', label: 'Cozy Loft Bed', x: -2.2, y: 0, z: -2.0, rotationY: 0, color: '#1D4ED8' },
      { id: 'starter-desk', type: 'desk', label: 'Study Desk & Lamp', x: 2.1, y: 0, z: -2.0, rotationY: 0, color: '#B45309' },
      { id: 'starter-shelf', type: 'bookshelf', label: 'Story Bookshelf', x: -3.0, y: 0, z: 1.5, rotationY: Math.PI / 2, color: '#92400E' },
      { id: 'starter-trophy', type: 'trophy_shelf', label: 'Achievement Shelf', x: 0, y: 0, z: -3.1, rotationY: 0, color: '#D97706' },
      { id: 'starter-plant', type: 'plant', label: 'Sunlit Indoor Plant', x: 2.8, y: 0, z: 1.8, rotationY: 0, color: '#15803D' },
    ];
    db.prepare(
      `INSERT OR IGNORE INTO digital_bedrooms (student_id, wall_color, floor_style, lighting_mode, privacy_mode, furniture_json, collectibles_json, updated_at)
       VALUES (?, '#F4EFE6', 'oak', 'afternoon', 'approved_friends', ?, ?, ?)`
    ).run(targetId, JSON.stringify(starterFurniture), JSON.stringify(['Welcome Compass', 'Kindness Star']), now);
    row = db
      .prepare(`SELECT b.*, u.display_name FROM digital_bedrooms b JOIN users u ON u.id = b.student_id WHERE b.student_id = ?`)
      .get(targetId) as any;
  }

  if (!row) {
    res.status(404).json({ error: 'Digital bedroom not found.' });
    return;
  }
  // Never expose private journals, grades, or Mira conversations to visitors!
  res.json({
    studentId: row.student_id,
    ownerName: row.display_name,
    isOwner: targetId === viewerId,
    wallColor: row.wall_color,
    floorStyle: row.floor_style,
    lightingMode: row.lighting_mode,
    privacyMode: row.privacy_mode,
    furniture: JSON.parse(row.furniture_json || '[]'),
    collectibles: JSON.parse(row.collectibles_json || '[]'),
    showcase: buildFriendRoomShowcase(targetId),
    updatedAt: row.updated_at,
  });
});

app.put('/api/bedroom', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { wallColor, floorStyle, lightingMode, privacyMode, furniture, collectibles } = req.body ?? {};
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO digital_bedrooms (student_id, wall_color, floor_style, lighting_mode, privacy_mode, furniture_json, collectibles_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id) DO UPDATE SET
       wall_color = excluded.wall_color,
       floor_style = excluded.floor_style,
       lighting_mode = excluded.lighting_mode,
       privacy_mode = excluded.privacy_mode,
       furniture_json = excluded.furniture_json,
       collectibles_json = excluded.collectibles_json,
       updated_at = excluded.updated_at`
  ).run(
    sid,
    String(wallColor ?? '#F4EFE6'),
    String(floorStyle ?? 'oak'),
    String(lightingMode ?? 'afternoon'),
    String(privacyMode ?? 'approved_friends'),
    JSON.stringify(Array.isArray(furniture) ? furniture.slice(0, 30) : []),
    JSON.stringify(Array.isArray(collectibles) ? collectibles.slice(0, 20) : []),
    now
  );
  res.json({ ok: true, updatedAt: now });
});

app.get('/api/worlds', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  let myWorlds = db
    .prepare(`SELECT w.*, u.display_name as owner_name FROM virtual_worlds w JOIN users u ON u.id = w.owner_student_id WHERE w.owner_student_id = ? ORDER BY w.updated_at DESC`)
    .all(sid);

  // Auto-provision a starter expandable Portal World if the student has none yet
  if (myWorlds.length === 0) {
    const now = new Date().toISOString();
    const starterId = `world-${crypto.randomUUID().slice(0, 8)}`;
    const starterObjs = [
      { id: 'wo-init-wing', type: 'house_wing', label: 'Expanded House Wing', x: -3.8, y: 0, z: 0, rotationY: 0, color: '#2563EB' },
      { id: 'wo-init-pb', type: 'portal_blue', label: 'Blue School Portal', x: -4.2, y: 0, z: 3.4, rotationY: 0.4, color: '#0EA5E9' },
      { id: 'wo-init-po', type: 'portal_orange', label: 'Orange Sky Portal', x: 4.2, y: 0, z: -3.2, rotationY: -2.4, color: '#F97316' },
      { id: 'wo-init-deck', type: 'treehouse_deck', label: 'Lookout Deck', x: 3.8, y: 0, z: 2.2, rotationY: -0.4, color: '#15803D' },
    ];
    db.prepare(
      `INSERT INTO virtual_worlds (id, owner_student_id, name, world_type, theme, palette_json, privacy_mode, objects_json, updated_at)
       VALUES (?, ?, 'My Starter Portal World', 'treehouse', 'sunlit', ?, 'approved_friends', ?, ?)`
    ).run(
      starterId,
      sid,
      JSON.stringify({ ground: '#D7E3C6', sky: '#DCEEFB', accent: '#1D4ED8' }),
      JSON.stringify(starterObjs),
      now
    );
    myWorlds = db
      .prepare(`SELECT w.*, u.display_name as owner_name FROM virtual_worlds w JOIN users u ON u.id = w.owner_student_id WHERE w.owner_student_id = ? ORDER BY w.updated_at DESC`)
      .all(sid);
  }

  const friendWorlds = db
    .prepare(
      `SELECT w.*, u.display_name as owner_name
       FROM virtual_worlds w
       JOIN users u ON u.id = w.owner_student_id
       JOIN friends f ON f.student_id = w.owner_student_id AND f.friend_student_id = ? AND f.status = 'approved'
       JOIN friend_permissions fp ON fp.student_id = w.owner_student_id AND fp.friend_student_id = ? AND fp.allow_world_visit = 1
       WHERE w.privacy_mode != 'private'
       ORDER BY w.updated_at DESC`
    )
    .all(sid, sid);

  const mapWorld = (w: any) => ({
    id: w.id,
    ownerStudentId: w.owner_student_id,
    ownerName: w.owner_name,
    name: w.name,
    worldType: w.world_type,
    theme: w.theme,
    palette: JSON.parse(w.palette_json),
    privacyMode: w.privacy_mode,
    objects: JSON.parse(w.objects_json || '[]'),
    updatedAt: w.updated_at,
  });

  res.json({ myWorlds: myWorlds.map(mapWorld), friendWorlds: friendWorlds.map(mapWorld), academyLocations: ACADEMY_LOCATIONS });
});

app.post('/api/worlds', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { id, name, worldType, theme, palette, privacyMode, objects } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'World name is required.' });
    return;
  }
  const now = new Date().toISOString();
  const worldId = typeof id === 'string' && id.startsWith('world-') ? id : `world-${crypto.randomUUID().slice(0, 8)}`;

  if (id) {
    const owner = db.prepare('SELECT owner_student_id FROM virtual_worlds WHERE id = ?').get(id) as { owner_student_id: string } | undefined;
    if (owner && owner.owner_student_id !== sid) {
      res.status(403).json({ error: 'You can only edit your own Creative Worlds.' });
      return;
    }
  }

  db.prepare(
    `INSERT INTO virtual_worlds (id, owner_student_id, name, world_type, theme, palette_json, privacy_mode, objects_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       world_type = excluded.world_type,
       theme = excluded.theme,
       palette_json = excluded.palette_json,
       privacy_mode = excluded.privacy_mode,
       objects_json = excluded.objects_json,
       updated_at = excluded.updated_at`
  ).run(
    worldId,
    sid,
    name.trim().slice(0, 80),
    String(worldType ?? 'treehouse'),
    String(theme ?? 'sunlit'),
    JSON.stringify(palette ?? { ground: '#D7E3C6', sky: '#DCEEFB', accent: '#1D4ED8' }),
    String(privacyMode ?? 'approved_friends'),
    JSON.stringify(Array.isArray(objects) ? objects.slice(0, 120) : []),
    now
  );

  res.status(201).json({ ok: true, id: worldId, updatedAt: now });
});

// --- DIGITAL ARCADE ---
app.get('/api/arcade', requireAuth, (req: AuthedRequest, res) => {
  const games = db.prepare('SELECT * FROM games').all();
  const myScores = db
    .prepare(
      `SELECT gs.*, g.title as game_title FROM game_sessions gs JOIN games g ON g.game_key = gs.game_key
       WHERE gs.student_id = ? ORDER BY gs.completed_at DESC LIMIT 20`
    )
    .all(req.user!.sub);
  res.json({ games, myScores });
});

app.post('/api/arcade/score', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { gameKey, score, partnerId } = req.body ?? {};
  const game = db.prepare('SELECT title FROM games WHERE game_key = ?').get(gameKey) as { title: string } | undefined;
  if (!game || typeof score !== 'number' || !Number.isFinite(score)) {
    res.status(400).json({ error: 'Valid gameKey and numeric score are required.' });
    return;
  }
  const id = `gs-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO game_sessions (id, student_id, game_key, score, cooperative_partner_id, completed_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.sub, gameKey, Math.round(score), partnerId ?? null, now);
  db.prepare('UPDATE student_profiles SET weekly_credits = weekly_credits + 3 WHERE student_id = ?').run(req.user!.sub);
  const badgeResult = evaluateAndSyncStudentBadges(req.user!.sub);
  const creditsRow = db
    .prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?')
    .get(req.user!.sub) as { weekly_credits?: number } | undefined;
  res.status(201).json({
    ok: true,
    id,
    weeklyCredits: Number(creditsRow?.weekly_credits ?? 0),
    newlyUnlockedBadges: badgeResult.newlyUnlockedTitles,
  });
});

// --- FRIENDS, BESTIE ACCOUNTABILITY & WEEKLY CREATIVE UNLOCKS ---
app.get('/api/friends', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const rows = db
    .prepare(
      `SELECT f.*, u.display_name as friend_name, sp.grade as friend_grade,
              fp.allow_room_visit, fp.allow_world_visit, fp.allow_coop_games, fp.allow_shared_goals
       FROM friends f
       JOIN users u ON u.id = f.friend_student_id
       LEFT JOIN student_profiles sp ON sp.student_id = f.friend_student_id
       LEFT JOIN friend_permissions fp ON fp.student_id = f.student_id AND fp.friend_student_id = f.friend_student_id
       WHERE f.student_id = ?`
    )
    .all(sid);

  const schoolPeers = db
    .prepare(
      `SELECT u.id, u.display_name, sp.grade
       FROM users u LEFT JOIN student_profiles sp ON sp.student_id = u.id
       WHERE u.school_id = ? AND u.role = 'student' AND u.id != ?`
    )
    .all(req.user!.schoolId, sid);

  const goals = db
    .prepare(
      `SELECT g.*, cu.display_name as creator_name, pu.display_name as partner_name
       FROM bestie_shared_goals g
       JOIN users cu ON cu.id = g.creator_id
       LEFT JOIN users pu ON pu.id = g.partner_id
       WHERE g.creator_id = ? OR g.partner_id = ?
       ORDER BY g.created_at DESC`
    )
    .all(sid, sid);

  res.json({
    friends: rows.map((r: any) => ({
      id: r.id,
      studentId: r.student_id,
      friendStudentId: r.friend_student_id,
      friendName: r.friend_name,
      friendGrade: r.friend_grade,
      status: r.status,
      guardianApproved: Boolean(r.guardian_approved),
      permissions: {
        allowRoomVisit: Boolean(r.allow_room_visit),
        allowWorldVisit: Boolean(r.allow_world_visit),
        allowCoopGames: Boolean(r.allow_coop_games),
        allowSharedGoals: Boolean(r.allow_shared_goals),
      },
    })),
    schoolPeers,
    sharedGoals: goals.map((g: any) => ({
      id: g.id,
      creatorId: g.creator_id,
      creatorName: g.creator_name,
      partnerId: g.partner_id,
      partnerName: g.partner_name,
      title: g.title,
      goalType: g.goal_type,
      progressNotes: g.progress_notes,
      status: g.status,
      encouragements: JSON.parse(g.encouragements_json || '[]'),
      createdAt: g.created_at,
    })),
  });
});

app.post('/api/friends/status', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { friendStudentId, action } = req.body ?? {};
  const peer = db.prepare("SELECT id, school_id FROM users WHERE id = ? AND role = 'student'").get(friendStudentId) as { id: string; school_id: string } | undefined;
  if (!peer || peer.school_id !== req.user!.schoolId || peer.id === sid) {
    res.status(403).json({ error: 'Only students within your same fictional school can be added.' });
    return;
  }
  const now = new Date().toISOString();
  const status = action === 'block' ? 'blocked' : action === 'approve' ? 'approved' : 'pending';
  db.prepare(
    `INSERT INTO friends (id, student_id, friend_student_id, status, guardian_approved, created_at)
     VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT(student_id, friend_student_id) DO UPDATE SET status = excluded.status`
  ).run(`fr-${crypto.randomUUID().slice(0, 8)}`, sid, friendStudentId, status, now);

  if (status === 'approved') {
    db.prepare(
      `INSERT OR IGNORE INTO friend_permissions (id, student_id, friend_student_id, allow_room_visit, allow_world_visit, allow_coop_games, allow_shared_goals)
       VALUES (?, ?, ?, 1, 1, 1, 1)`
    ).run(`fp-${crypto.randomUUID().slice(0, 8)}`, sid, friendStudentId);
    // Establish mutual classmate friendship for approved same-school peers unless the peer explicitly blocked the requester
    const peerExisting = db
      .prepare('SELECT status FROM friends WHERE student_id = ? AND friend_student_id = ?')
      .get(friendStudentId, sid) as { status: string } | undefined;
    if (!peerExisting || peerExisting.status !== 'blocked') {
      db.prepare(
        `INSERT INTO friends (id, student_id, friend_student_id, status, guardian_approved, created_at)
         VALUES (?, ?, ?, 'approved', 1, ?)
         ON CONFLICT(student_id, friend_student_id) DO UPDATE SET status = 'approved'`
      ).run(`fr-${crypto.randomUUID().slice(0, 8)}`, friendStudentId, sid, now);
      db.prepare(
        `INSERT OR IGNORE INTO friend_permissions (id, student_id, friend_student_id, allow_room_visit, allow_world_visit, allow_coop_games, allow_shared_goals)
         VALUES (?, ?, ?, 1, 1, 1, 1)`
      ).run(`fp-${crypto.randomUUID().slice(0, 8)}`, friendStudentId, sid);
    }
  }
  logAudit({ actorId: sid, actorRole: 'student', schoolId: req.user!.schoolId, action: `FRIEND_${status.toUpperCase()}`, resourceType: 'friend', resourceId: friendStudentId });
  res.json({ ok: true, status });
});

app.put('/api/friends/:friendStudentId/permissions', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const friendStudentId = req.params.friendStudentId;
  const link = db
    .prepare('SELECT id FROM friends WHERE student_id = ? AND friend_student_id = ?')
    .get(sid, friendStudentId);
  if (!link) {
    res.status(404).json({ error: 'Friend connection not found.' });
    return;
  }
  const { allowRoomVisit, allowWorldVisit, allowCoopGames, allowSharedGoals } = req.body ?? {};
  db.prepare(
    `INSERT INTO friend_permissions (id, student_id, friend_student_id, allow_room_visit, allow_world_visit, allow_coop_games, allow_shared_goals)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id, friend_student_id) DO UPDATE SET
       allow_room_visit = excluded.allow_room_visit,
       allow_world_visit = excluded.allow_world_visit,
       allow_coop_games = excluded.allow_coop_games,
       allow_shared_goals = excluded.allow_shared_goals`
  ).run(
    `fp-${crypto.randomUUID().slice(0, 8)}`,
    sid,
    friendStudentId,
    allowRoomVisit ? 1 : 0,
    allowWorldVisit ? 1 : 0,
    allowCoopGames ? 1 : 0,
    allowSharedGoals ? 1 : 0
  );
  res.json({ ok: true });
});

app.post('/api/bestie-goals', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.sub;
  const { title, goalType = 'habit', partnerId, progressNotes = '' } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Goal title is required.' });
    return;
  }
  const id = `goal-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO bestie_shared_goals (id, creator_id, partner_id, title, goal_type, progress_notes, status, encouragements_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', '[]', ?)`
  ).run(id, sid, partnerId || null, title.trim().slice(0, 140), String(goalType), String(progressNotes).slice(0, 300), now);
  res.status(201).json({ ok: true, id });
});

app.patch('/api/bestie-goals/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const goal = db.prepare('SELECT * FROM bestie_shared_goals WHERE id = ?').get(req.params.id) as any;
  if (!goal || (goal.creator_id !== req.user!.sub && goal.partner_id !== req.user!.sub)) {
    res.status(403).json({ error: 'Not authorized to update this shared goal.' });
    return;
  }
  const nextStatus = req.body?.status === 'completed' ? 'completed' : req.body?.status === 'active' ? 'active' : goal.status;
  const nextNotes =
    typeof req.body?.progressNotes === 'string' ? req.body.progressNotes.trim().slice(0, 300) : goal.progress_notes;
  db.prepare('UPDATE bestie_shared_goals SET status = ?, progress_notes = ? WHERE id = ?').run(nextStatus, nextNotes, goal.id);
  res.json({ ok: true, status: nextStatus, progressNotes: nextNotes });
});

app.post('/api/bestie-goals/:id/encourage', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { message } = req.body ?? {};
  const goal = db.prepare('SELECT * FROM bestie_shared_goals WHERE id = ?').get(req.params.id) as any;
  if (!goal || (goal.creator_id !== req.user!.sub && goal.partner_id !== req.user!.sub)) {
    res.status(403).json({ error: 'Not authorized to encourage on this shared goal.' });
    return;
  }
  const sender = db.prepare('SELECT display_name FROM users WHERE id = ?').get(req.user!.sub) as { display_name: string };
  const list = JSON.parse(goal.encouragements_json || '[]');
  list.push({ fromName: sender.display_name, message: String(message ?? '').trim().slice(0, 240), createdAt: new Date().toISOString() });
  db.prepare('UPDATE bestie_shared_goals SET encouragements_json = ? WHERE id = ?').run(JSON.stringify(list), goal.id);
  res.json({ ok: true, encouragements: list });
});

app.post('/api/achievements/unlock', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { unlockKey, title, description } = req.body ?? {};
  if (typeof unlockKey !== 'string' || !unlockKey.trim()) {
    res.status(400).json({ error: 'Unlock key is required.' });
    return;
  }
  const cleanKey = unlockKey.trim().slice(0, 80);
  const existing = db
    .prepare('SELECT id FROM achievements WHERE student_id = ? AND creative_unlock_key = ?')
    .get(req.user!.sub, cleanKey) as { id: string } | undefined;
  if (existing) {
    res.status(409).json({ error: 'This weekly creative unlock has already been claimed on your account.' });
    return;
  }
  const id = `ach-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO achievements (id, student_id, category, title, description, evidence_ref, week_label, creative_unlock_key, earned_at)
     VALUES (?, ?, 'creative_design', ?, ?, 'weekly-creative-choice', 'Current Week', ?, ?)`
  ).run(id, req.user!.sub, String(title ?? 'Creative Studio Upgrade').slice(0, 100), String(description ?? 'Selected weekly creative unlock.').slice(0, 200), cleanKey, now);
  const creditsRow = db
    .prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?')
    .get(req.user!.sub) as { weekly_credits?: number } | undefined;
  res.status(201).json({ ok: true, id, weeklyCredits: Number(creditsRow?.weekly_credits ?? 0) });
});

// --- NOTIFICATIONS & THREE-WAY SAFE MESSAGING ---
app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(req.user!.sub);
  res.json({
    notifications: rows.map((r: any) => ({
      id: r.id,
      userId: r.user_id,
      category: r.category,
      title: r.title,
      body: r.body,
      linkRoute: r.link_route,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
    })),
  });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.sub);
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.sub);
  res.json({ ok: true });
});

function getAuthorizedContactsFor(userId: string, role: string, schoolId: string) {
  if (role === 'student' || role === 'guest') {
    const friends = db
      .prepare(
        `SELECT u.id, u.display_name, u.role FROM friends f JOIN users u ON u.id = f.friend_student_id
         WHERE f.student_id = ? AND f.status = 'approved' AND u.school_id = ?`
      )
      .all(userId, schoolId);
    const teachers = db
      .prepare(
        `SELECT DISTINCT u.id, u.display_name, u.role FROM enrollments e
         JOIN classrooms c ON c.id = e.classroom_id JOIN users u ON u.id = c.teacher_id
         WHERE e.student_id = ? AND c.school_id = ?`
      )
      .all(userId, schoolId);
    const guardians = db
      .prepare(
        `SELECT u.id, u.display_name, u.role FROM guardian_relationships gr JOIN users u ON u.id = gr.guardian_id
         WHERE gr.student_id = ? AND gr.messaging_allowed = 1 AND gr.consent_verified = 1`
      )
      .all(userId);
    return [...friends, ...teachers, ...guardians];
  }
  if (role === 'parent') {
    const children = db
      .prepare(
        `SELECT u.id, u.display_name, u.role FROM guardian_relationships gr JOIN users u ON u.id = gr.student_id
         WHERE gr.guardian_id = ? AND gr.messaging_allowed = 1 AND gr.consent_verified = 1`
      )
      .all(userId);
    const teachers = db
      .prepare(
        `SELECT DISTINCT u.id, u.display_name, u.role FROM guardian_relationships gr
         JOIN enrollments e ON e.student_id = gr.student_id
         JOIN classrooms c ON c.id = e.classroom_id
         JOIN users u ON u.id = c.teacher_id
         WHERE gr.guardian_id = ? AND c.school_id = ?`
      )
      .all(userId, schoolId);
    return [...teachers, ...children];
  }
  if (role === 'teacher') {
    const students = db
      .prepare(
        `SELECT DISTINCT u.id, u.display_name, u.role FROM classrooms c
         JOIN enrollments e ON e.classroom_id = c.id
         JOIN users u ON u.id = e.student_id
         WHERE c.teacher_id = ? AND c.school_id = ?`
      )
      .all(userId, schoolId);
    const parents = db
      .prepare(
        `SELECT DISTINCT u.id, u.display_name, u.role FROM classrooms c
         JOIN enrollments e ON e.classroom_id = c.id
         JOIN guardian_relationships gr ON gr.student_id = e.student_id
         JOIN users u ON u.id = gr.guardian_id
         WHERE c.teacher_id = ? AND c.school_id = ?`
      )
      .all(userId, schoolId);
    return [...parents, ...students];
  }
  if (role === 'school' || role === 'admin') {
    // Staff-to-staff authorized channel only (strictly preserves adult-to-child DM safety blocks)
    return db
      .prepare(
        `SELECT u.id, u.display_name, u.role FROM users u
         WHERE u.school_id = ? AND u.id != ? AND u.is_active = 1 AND u.role IN ('teacher', 'school', 'admin')
         ORDER BY u.role ASC, u.email ASC`
      )
      .all(schoolId, userId);
  }
  return [];
}

function moderateChildMessage(rawBody: string, senderRole: string): {
  status: 'approved' | 'flagged' | 'blocked';
  reason?: string;
  guidance?: string;
} {
  const text = rawBody.trim();
  // Block grooming, secrecy from parents, off-platform meetups, or severe threats
  if (
    /\b(don'?t tell (your )?(mom|dad|parents?|teacher)|keep (this|it) a secret from|meet me alone|come to my house alone|send me (a )?(pic|photo) of yourself)\b/i.test(text) ||
    /\b(i will (kill|hurt|beat) you|go kill yourself)\b/i.test(text)
  ) {
    return {
      status: 'blocked',
      reason: 'Blocked unsafe secrecy, off-platform meetup, or severe threat language.',
      guidance:
        'This message was blocked to keep everyone safe. Never keep secrets from trusted adults or agree to meet alone. If someone makes you feel unsafe, talk to a parent, teacher, or use the Safety Report button.',
    };
  }
  // Protect children from accidentally sharing private contact info / PII in student messages
  if (
    senderRole === 'student' &&
    (/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/.test(text) ||
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text) ||
      /\b\d{2,5}\s+[A-Za-z]{2,}\s+(street|st\.?|avenue|ave\.?|road|rd\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?)\b/i.test(text))
  ) {
    return {
      status: 'blocked',
      reason: 'Blocked personal contact information (phone, email, or street address) in student message.',
      guidance:
        'For your safety, please do not share phone numbers, email addresses, or home addresses in messages. Keep your personal information private!',
    };
  }
  if (/\b(stupid|idiot|hate you|loser|shut up|kill|threat)\b/i.test(text)) {
    return {
      status: 'flagged',
      reason: 'Automated moderation flag on message language.',
    };
  }
  return { status: 'approved' };
}

app.get('/api/messages', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.sub;
  const contacts = getAuthorizedContactsFor(uid, req.user!.role, req.user!.schoolId);
  const rows = db
    .prepare(
      `SELECT m.*, su.display_name as sender_name, su.role as sender_role, ru.display_name as recipient_name, ru.role as recipient_role
       FROM messages m
       JOIN users su ON su.id = m.sender_id
       JOIN users ru ON ru.id = m.recipient_id
       WHERE (m.sender_id = ? OR m.recipient_id = ?) AND m.school_id = ? AND m.moderation_status != 'blocked'
       ORDER BY m.created_at DESC LIMIT 60`
    )
    .all(uid, uid, req.user!.schoolId);

  res.json({
    contacts: contacts.map((c: any) => ({ id: c.id, displayName: c.display_name, role: c.role })),
    messages: rows.map((m: any) => ({
      id: m.id,
      schoolId: m.school_id,
      senderId: m.sender_id,
      senderName: m.sender_name,
      senderRole: m.sender_role,
      recipientId: m.recipient_id,
      recipientName: m.recipient_name,
      recipientRole: m.recipient_role,
      threadKey: m.thread_key,
      body: m.body,
      moderationStatus: m.moderation_status,
      isRead: Boolean(m.is_read),
      createdAt: m.created_at,
    })),
  });
});

app.post('/api/messages', requireAuth, rateLimit(40, 60_000), (req: AuthedRequest, res) => {
  const uid = req.user!.sub;
  const { recipientId, body } = req.body ?? {};
  if (typeof recipientId !== 'string' || typeof body !== 'string' || !body.trim()) {
    res.status(400).json({ error: 'Recipient and message body are required.' });
    return;
  }
  const contacts = getAuthorizedContactsFor(uid, req.user!.role, req.user!.schoolId) as Array<{ id: string }>;
  if (!contacts.some((c) => c.id === recipientId)) {
    logAudit({ actorId: uid, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'UNAUTHORIZED_MESSAGE_BLOCKED', resourceType: 'message', resourceId: recipientId });
    res.status(403).json({ error: 'Messaging blocked: recipient is outside your authorized school, family, or approved friend channel.' });
    return;
  }
  const id = `msg-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const threadKey = [uid, recipientId].sort().join('__');
  const moderation = moderateChildMessage(body, req.user!.role);

  if (moderation.status === 'blocked') {
    db.prepare(
      `INSERT INTO safety_reports (id, reporter_id, school_id, category, description, target_user_id, evidence_json, status, created_at, updated_at)
       VALUES (?, ?, ?, 'inappropriate_message', ?, ?, ?, 'RECEIVED', ?, ?)`
    ).run(
      `sr-${crypto.randomUUID().slice(0, 8)}`,
      uid,
      req.user!.schoolId,
      moderation.reason || 'Blocked unsafe message prior to delivery.',
      uid,
      JSON.stringify({ blockedBeforeDelivery: true, recipientId }),
      now,
      now
    );
    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'CHILD_SAFETY_MESSAGE_BLOCKED',
      resourceType: 'message',
      resourceId: id,
      details: { reason: moderation.reason },
    });
    res.status(422).json({
      error: moderation.guidance,
      blocked: true,
      moderationStatus: 'blocked',
      safetyGuidance: moderation.guidance,
    });
    return;
  }

  db.prepare(
    `INSERT INTO messages (id, school_id, sender_id, recipient_id, thread_key, body, moderation_status, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, req.user!.schoolId, uid, recipientId, threadKey, body.trim().slice(0, 1000), moderation.status, now);

  if (moderation.status === 'flagged') {
    db.prepare(
      `INSERT INTO safety_reports (id, reporter_id, school_id, category, description, target_user_id, evidence_json, status, created_at, updated_at)
       VALUES (?, ?, ?, 'inappropriate_message', ?, ?, ?, 'RECEIVED', ?, ?)`
    ).run(`sr-${crypto.randomUUID().slice(0, 8)}`, uid, req.user!.schoolId, moderation.reason || 'Automated moderation flag on message language.', uid, JSON.stringify({ messageId: id }), now, now);
  }
  res.status(201).json({ ok: true, id, moderationStatus: moderation.status });
});

// --- SAFEGUARDING & PRIVACY (EXPORT / DELETE) ---
app.post('/api/safety/report', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const { category = 'bullying', description, targetUserId } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 5) {
    res.status(400).json({ error: 'Please share a brief description so a trusted adult can help.' });
    return;
  }
  const id = `sr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO safety_reports (id, reporter_id, school_id, category, description, target_user_id, evidence_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'RECEIVED', ?, ?)`
  ).run(id, req.user!.sub, req.user!.schoolId, String(category), description.trim().slice(0, 2000), targetUserId || null, JSON.stringify({ submittedVia: 'in-app-safety-button' }), now, now);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'SAFETY_REPORT_CREATED', resourceType: 'safety_report', resourceId: id });
  res.status(201).json({
    ok: true,
    id,
    guidance: 'Thank you for speaking up. Asking a trusted adult for help is always brave and right—never "snitching." Authorized safeguarding staff have received this report.',
  });
});

app.get('/api/privacy/export', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.sub;
  const data = {
    exportedAt: new Date().toISOString(),
    user: getUserPayload(uid),
    timetable: db.prepare('SELECT * FROM timetables WHERE student_id = ?').all(uid),
    submissions: db.prepare('SELECT * FROM submissions WHERE student_id = ?').all(uid),
    learningPreferences: db.prepare('SELECT * FROM learning_preferences WHERE student_id = ?').all(uid),
    authorizedLearningMemory: db.prepare('SELECT * FROM authorized_learning_memory WHERE student_id = ?').all(uid),
    privateReflections: db.prepare('SELECT * FROM personal_reflections WHERE student_id = ?').all(uid),
    growthRecords: db.prepare('SELECT * FROM growth_records WHERE student_id = ?').all(uid),
    digitalBedroom: db.prepare('SELECT * FROM digital_bedrooms WHERE student_id = ?').get(uid),
    virtualWorlds: db.prepare('SELECT * FROM virtual_worlds WHERE owner_student_id = ?').all(uid),
    achievements: db.prepare('SELECT * FROM achievements WHERE student_id = ?').all(uid),
    attendanceLogs: db.prepare('SELECT * FROM attendance_logs WHERE student_id = ?').all(uid),
    attendanceStreak: db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(uid),
    smartGoals: db.prepare('SELECT * FROM smart_goals WHERE student_id = ?').all(uid),
    gamificationBadges: db.prepare('SELECT * FROM student_badges WHERE student_id = ?').all(uid),
    affirmationLogs: db.prepare('SELECT * FROM affirmation_logs WHERE student_id = ?').all(uid),
    personalAffirmations: db.prepare('SELECT * FROM student_affirmations WHERE student_id = ?').all(uid),
    proximityAttendance: db.prepare('SELECT * FROM proximity_attendance WHERE student_id = ?').all(uid),
    locationTransparency: getStudentLocationTransparency(uid),
  };
  logAudit({ actorId: uid, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'DATA_EXPORT', resourceType: 'user', resourceId: uid });
  res.json(data);
});

app.post('/api/privacy/delete-learning-data', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const uid = req.user!.sub;
  const { clearMiraChats, clearMemories } = req.body ?? {};
  if (clearMiraChats) {
    db.prepare('DELETE FROM mira_conversations WHERE student_id = ?').run(uid);
  }
  if (clearMemories) {
    db.prepare('DELETE FROM authorized_learning_memory WHERE student_id = ?').run(uid);
  }
  logAudit({ actorId: uid, actorRole: 'student', schoolId: req.user!.schoolId, action: 'PRIVACY_DATA_CLEARED', resourceType: 'user', resourceId: uid, details: { clearMiraChats, clearMemories } });
  res.json({ ok: true });
});

// --- TEACHER & SCHOOL PORTAL ---
app.get('/api/teacher/dashboard', requireAuth, requireTenantContext(), requirePermission('teacher:classrooms'), (req: AuthedRequest, res) => {
  const tid = req.user!.sub;
  const schoolId = req.user!.schoolId;
  const isAdmin = req.user!.role === 'admin' || req.user!.role === 'school';

  const classrooms = db
    .prepare(
      `SELECT c.*, u.display_name as teacher_name,
              (SELECT COUNT(*) FROM enrollments e WHERE e.classroom_id = c.id) as student_count
       FROM classrooms c JOIN users u ON u.id = c.teacher_id
       WHERE c.school_id = ? ${isAdmin ? '' : 'AND c.teacher_id = ?'}`
    )
    .all(...(isAdmin ? [schoolId] : [schoolId, tid]));

  const students = db
    .prepare(
      `SELECT DISTINCT u.id, u.display_name, u.email, sp.grade
       FROM users u LEFT JOIN student_profiles sp ON sp.student_id = u.id
       WHERE u.school_id = ? AND u.role = 'student'`
    )
    .all(schoolId);

  const submissions = db
    .prepare(
      `SELECT s.*, a.title as assignment_title, a.subject, a.max_points, u.display_name as student_name,
              f.id as fb_id, f.comment as fb_comment, f.grade_display, f.points_earned
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN users u ON u.id = s.student_id
       LEFT JOIN feedback f ON f.submission_id = s.id
       WHERE a.school_id = ? ${isAdmin ? '' : 'AND a.teacher_id = ?'}
       ORDER BY s.updated_at DESC`
    )
    .all(...(isAdmin ? [schoolId] : [schoolId, tid]));

  const announcements = db
    .prepare(`SELECT a.*, u.display_name as author_name FROM announcements a JOIN users u ON u.id = a.author_id WHERE a.school_id = ? ORDER BY a.created_at DESC LIMIT 15`)
    .all(schoolId);

  const exceptions = db
    .prepare(`SELECT * FROM schedule_exceptions WHERE school_id = ? ORDER BY exception_date DESC LIMIT 15`)
    .all(schoolId);

  const assignmentsList = db
    .prepare(
      `SELECT a.id, a.classroom_id, a.title, a.subject, a.due_date, a.max_points, a.instructions, a.created_at,
              c.name as classroom_name,
              (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) as submission_count
       FROM assignments a
       JOIN classrooms c ON c.id = a.classroom_id
       WHERE a.school_id = ? ${isAdmin ? '' : 'AND a.teacher_id = ?'}
       ORDER BY a.due_date ASC, a.created_at DESC`
    )
    .all(...(isAdmin ? [schoolId] : [schoolId, tid]));

  const enrollmentRows = db
    .prepare(
      `SELECT e.classroom_id, e.student_id
       FROM enrollments e
       JOIN classrooms c ON c.id = e.classroom_id
       WHERE c.school_id = ?`
    )
    .all(schoolId) as Array<{ classroom_id: string; student_id: string }>;
  const enrolledByClassroom = new Map<string, string[]>();
  for (const row of enrollmentRows) {
    const arr = enrolledByClassroom.get(row.classroom_id) || [];
    arr.push(row.student_id);
    enrolledByClassroom.set(row.classroom_id, arr);
  }

  res.json({
    classrooms: classrooms.map((c: any) => ({
      id: c.id,
      schoolId: c.school_id,
      teacherId: c.teacher_id,
      teacherName: c.teacher_name,
      name: c.name,
      subject: c.subject,
      roomCode: c.room_code,
      academyZone: c.academy_zone,
      description: c.description,
      materials: JSON.parse(c.materials_json || '[]'),
      studentCount: c.student_count,
      enrolledStudentIds: enrolledByClassroom.get(c.id) || [],
    })),
    students,
    assignments: assignmentsList.map((a: any) => ({
      id: a.id,
      classroomId: a.classroom_id,
      classroomName: a.classroom_name,
      title: a.title,
      subject: a.subject,
      dueDate: a.due_date,
      maxPoints: a.max_points,
      instructions: a.instructions,
      submissionCount: a.submission_count,
      createdAt: a.created_at,
    })),
    submissions: submissions.map((s: any) => ({
      id: s.id,
      assignmentId: s.assignment_id,
      assignmentTitle: s.assignment_title,
      subject: s.subject,
      maxPoints: s.max_points,
      studentId: s.student_id,
      studentName: s.student_name,
      contentText: s.content_text,
      worksheetAnswers: JSON.parse(s.worksheet_answers_json || '{}'),
      status: s.status,
      submittedAt: s.submitted_at,
      feedback: s.fb_id ? { comment: s.fb_comment, gradeDisplay: s.grade_display, pointsEarned: s.points_earned } : null,
    })),
    announcements,
    exceptions,
  });
});

app.post('/api/teacher/classrooms', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { name, subject, roomCode, academyZone, description } = req.body ?? {};
  if (!name || !subject) {
    res.status(400).json({ error: 'Classroom name and subject are required.' });
    return;
  }
  const id = `class-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO classrooms (id, school_id, teacher_id, name, subject, room_code, academy_zone, description, materials_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)`
  ).run(id, req.user!.schoolId, req.user!.sub, String(name).slice(0, 80), String(subject).slice(0, 50), String(roomCode ?? 'ACAD-101'), String(academyZone ?? 'East Wing Classrooms'), String(description ?? '').slice(0, 300), now);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'CLASSROOM_CREATED', resourceType: 'classroom', resourceId: id });
  res.status(201).json({ ok: true, id });
});

app.post('/api/teacher/classrooms/:id/enroll', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { studentId } = req.body ?? {};
  const cls = db
    .prepare('SELECT id, name FROM classrooms WHERE id = ? AND school_id = ?')
    .get(req.params.id, req.user!.schoolId) as { id: string; name: string } | undefined;
  if (!cls) {
    res.status(404).json({ error: 'Classroom not found in your school.' });
    return;
  }
  const student = db
    .prepare("SELECT id, display_name FROM users WHERE id = ? AND school_id = ? AND role = 'student' AND is_active = 1")
    .get(String(studentId || ''), req.user!.schoolId) as { id: string; display_name: string } | undefined;
  if (!student) {
    res.status(400).json({ error: 'Valid student in your school is required.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM enrollments WHERE classroom_id = ? AND student_id = ?')
    .get(cls.id, student.id);
  if (!existing) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO enrollments (id, classroom_id, student_id, enrolled_at) VALUES (?, ?, ?, ?)').run(
      `enr-${crypto.randomUUID().slice(0, 8)}`,
      cls.id,
      student.id,
      now
    );
    logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'STUDENT_ENROLLED',
      resourceType: 'classroom',
      resourceId: cls.id,
      details: { studentId: student.id },
    });
  }
  res.json({ ok: true, classroomName: cls.name, studentName: student.display_name });
});

app.post('/api/teacher/assignments', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { classroomId, title, instructions, subject, dueDate, maxPoints = 100, worksheetPrompt } = req.body ?? {};
  const cls = db.prepare('SELECT id, school_id FROM classrooms WHERE id = ? AND school_id = ?').get(classroomId, req.user!.schoolId);
  if (!cls || !title) {
    res.status(400).json({ error: 'Authorized classroom and assignment title are required.' });
    return;
  }
  const id = `asg-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const worksheet = worksheetPrompt ? [{ id: 'q1', prompt: String(worksheetPrompt).slice(0, 300), hint: 'Ask Mira Reflecta for a step-by-step hint.' }] : [];
  db.prepare(
    `INSERT INTO assignments (id, classroom_id, school_id, teacher_id, title, instructions, subject, worksheet_json, resources_json, due_date, paper_optional, max_points, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 1, ?, ?)`
  ).run(id, classroomId, req.user!.schoolId, req.user!.sub, String(title).slice(0, 120), String(instructions ?? '').slice(0, 1000), String(subject ?? 'General'), JSON.stringify(worksheet), String(dueDate ?? now.slice(0, 10)), Number(maxPoints) || 100, now);

  // Notify enrolled students
  const enrolled = db.prepare('SELECT student_id FROM enrollments WHERE classroom_id = ?').all(classroomId) as Array<{ student_id: string }>;
  for (const e of enrolled) {
    db.prepare(`INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at) VALUES (?, ?, 'assignment', ?, ?, 'assignments', 0, ?)`).run(
      `notif-${crypto.randomUUID().slice(0, 8)}`,
      e.student_id,
      'New Assignment Posted',
      `${title} (Due ${dueDate ?? 'Soon'})`,
      now
    );
  }
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'ASSIGNMENT_CREATED', resourceType: 'assignment', resourceId: id });
  res.status(201).json({ ok: true, id });
});

app.post('/api/teacher/submissions/:id/feedback', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const sub = db
    .prepare(`SELECT s.id, s.student_id, a.school_id, a.title FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ? AND a.school_id = ?`)
    .get(req.params.id, req.user!.schoolId) as { id: string; student_id: string; school_id: string; title: string } | undefined;
  if (!sub) {
    res.status(404).json({ error: 'Submission not found in your school.' });
    return;
  }
  const { comment, gradeDisplay, pointsEarned, rubricNotes } = req.body ?? {};
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO feedback (id, submission_id, teacher_id, comment, grade_display, points_earned, rubric_notes, returned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(submission_id) DO UPDATE SET
       comment = excluded.comment, grade_display = excluded.grade_display, points_earned = excluded.points_earned, rubric_notes = excluded.rubric_notes, returned_at = excluded.returned_at`
  ).run(`fb-${crypto.randomUUID().slice(0, 8)}`, sub.id, req.user!.sub, String(comment ?? '').slice(0, 1000), gradeDisplay ? String(gradeDisplay).slice(0, 60) : null, pointsEarned !== undefined ? Number(pointsEarned) : null, rubricNotes ? String(rubricNotes).slice(0, 400) : null, now);
  db.prepare("UPDATE submissions SET status = 'returned', updated_at = ? WHERE id = ?").run(now, sub.id);
  db.prepare(`INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at) VALUES (?, ?, 'feedback', 'Assignment Returned', ?, 'assignments', 0, ?)`).run(
    `notif-${crypto.randomUUID().slice(0, 8)}`,
    sub.student_id,
    `Teacher feedback posted for "${sub.title}".`,
    now
  );
  res.json({ ok: true });
});

app.post('/api/teacher/announcements', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { classroomId, audience = 'class', title, body, priority = 'normal' } = req.body ?? {};
  if (!title || !body) {
    res.status(400).json({ error: 'Title and message body are required.' });
    return;
  }
  const validAudiences = ['school', 'class', 'parents', 'selected'];
  if (!validAudiences.includes(String(audience))) {
    res.status(400).json({ error: `Invalid audience. Allowed: ${validAudiences.join(', ')}.` });
    return;
  }
  const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO announcements (id, school_id, classroom_id, author_id, audience, title, body, priority, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.schoolId, classroomId || null, req.user!.sub, String(audience), String(title).slice(0, 140), String(body).slice(0, 1200), priority === 'important' ? 'important' : 'normal', now);
  res.status(201).json({ ok: true, id });
});

app.post('/api/teacher/schedule-exception', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { targetStudentId, targetClassroomId, exceptionDate, exceptionType = 'room_change', title, notes, newLocation, substituteTeacher } = req.body ?? {};
  if (!title || !exceptionDate) {
    res.status(400).json({ error: 'Exception title and date are required.' });
    return;
  }
  const validExceptionTypes = ['substitute', 'assembly', 'field_trip', 'early_dismissal', 'room_change', 'cancel'];
  if (!validExceptionTypes.includes(String(exceptionType))) {
    res.status(400).json({ error: `Invalid exceptionType. Allowed: ${validExceptionTypes.join(', ')}.` });
    return;
  }
  const id = `exc-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO schedule_exceptions (id, school_id, target_student_id, target_classroom_id, exception_date, exception_type, title, notes, new_location, substitute_teacher, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.schoolId, targetStudentId || null, targetClassroomId || null, String(exceptionDate), String(exceptionType), String(title).slice(0, 140), String(notes ?? '').slice(0, 400), newLocation || null, substituteTeacher || null, req.user!.sub, now);
  res.status(201).json({ ok: true, id });
});

app.delete('/api/teacher/assignments/:id', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT id, title FROM assignments WHERE id = ? AND school_id = ?')
    .get(req.params.id, req.user!.schoolId) as { id: string; title: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Assignment not found in your school.' });
    return;
  }
  db.prepare('DELETE FROM assignments WHERE id = ? AND school_id = ?').run(row.id, req.user!.schoolId);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'ASSIGNMENT_DELETED', resourceType: 'assignment', resourceId: row.id });
  res.json({ ok: true, id: row.id });
});

app.delete('/api/teacher/announcements/:id', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT id FROM announcements WHERE id = ? AND school_id = ?')
    .get(req.params.id, req.user!.schoolId) as { id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Announcement not found in your school.' });
    return;
  }
  db.prepare('DELETE FROM announcements WHERE id = ? AND school_id = ?').run(row.id, req.user!.schoolId);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'ANNOUNCEMENT_DELETED', resourceType: 'announcement', resourceId: row.id });
  res.json({ ok: true, id: row.id });
});

app.delete('/api/teacher/schedule-exception/:id', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT id FROM schedule_exceptions WHERE id = ? AND school_id = ?')
    .get(req.params.id, req.user!.schoolId) as { id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Schedule exception not found in your school.' });
    return;
  }
  db.prepare('DELETE FROM schedule_exceptions WHERE id = ? AND school_id = ?').run(row.id, req.user!.schoolId);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'SCHEDULE_EXCEPTION_DELETED', resourceType: 'schedule_exception', resourceId: row.id });
  res.json({ ok: true, id: row.id });
});

// --- TEACHER ATTENDANCE VERIFICATION & SCHOOL ROSTER ---
app.get('/api/teacher/attendance', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const schoolId = req.user!.schoolId;
  const todayStr = new Date().toISOString().slice(0, 10);
  const roster = db
    .prepare(
      `SELECT u.id as student_id, u.display_name, sp.grade,
              COALESCE(st.current_streak, 0) as current_streak,
              COALESCE(st.total_checkins, 0) as total_checkins,
              COALESCE(st.level, 1) as level,
              st.streak_badge
       FROM users u
       LEFT JOIN student_profiles sp ON sp.student_id = u.id
       LEFT JOIN attendance_streaks st ON st.student_id = u.id
       WHERE u.school_id = ? AND u.role = 'student' AND u.is_active = 1
       ORDER BY u.display_name ASC`
    )
    .all(schoolId);
  const logs = db
    .prepare(
      `SELECT al.*, u.display_name as student_name
       FROM attendance_logs al
       JOIN users u ON u.id = al.student_id
       WHERE al.school_id = ?
       ORDER BY al.attendance_date DESC, al.checked_in_at DESC
       LIMIT 40`
    )
    .all(schoolId)
    .map((r: any) => ({ ...mapAttendanceLog(r), studentName: r.student_name }));
  res.json({ today: todayStr, roster, logs });
});

app.patch('/api/teacher/attendance/:id', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
  const { status } = req.body ?? {};
  const row = db
    .prepare('SELECT * FROM attendance_logs WHERE id = ? AND school_id = ?')
    .get(req.params.id, req.user!.schoolId) as any;
  if (!row) {
    res.status(404).json({ error: 'Attendance log not found in your school.' });
    return;
  }
  const safeStatus = ['on_time', 'present', 'late', 'excused'].includes(status) ? status : row.status;
  db.prepare('UPDATE attendance_logs SET status = ?, verified_by = ? WHERE id = ?').run(safeStatus, req.user!.sub, row.id);
  logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'TEACHER_ATTENDANCE_VERIFIED', resourceType: 'attendance_log', resourceId: row.id, details: { status: safeStatus } });
  res.json({ ok: true, verifiedBy: req.user!.sub, status: safeStatus });
});

// --- PARENT & GUARDIAN PORTAL (STRICT PRIVACY BOUNDARIES) ---
app.get('/api/parent/dashboard', requireAuth, requireTenantContext(), requirePermission('parent:linked_students'), (req: AuthedRequest, res) => {
  const gid = req.user!.sub;
  const guardianSchoolId = req.tenant!.schoolId;
  const links = db
    .prepare(
      `SELECT gr.*, u.display_name as student_name, u.email as student_email, sp.grade
       FROM guardian_relationships gr
       JOIN users u ON u.id = gr.student_id
       LEFT JOIN student_profiles sp ON sp.student_id = gr.student_id
       WHERE gr.guardian_id = ? AND gr.consent_verified = 1 AND u.school_id = ? AND u.is_active = 1`
    )
    .all(gid, guardianSchoolId) as any[];

  const children = links.map((l) => {
    const schedule = l.schedule_visible
      ? db.prepare('SELECT day_key, schedule_type, start_time, end_time, title, academy_location FROM timetables WHERE student_id = ? ORDER BY period_num').all(l.student_id)
      : [];
    const assignments = db
      .prepare(
        `SELECT a.title, a.subject, a.due_date, s.status as submission_status, f.grade_display
         FROM assignments a
         JOIN enrollments e ON e.classroom_id = a.classroom_id AND e.student_id = ?
         LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
         LEFT JOIN feedback f ON f.submission_id = s.id`
      )
      .all(l.student_id, l.student_id);
    const growthCount = (db.prepare('SELECT COUNT(*) as c FROM growth_records WHERE student_id = ?').get(l.student_id) as { c: number }).c;
    const teachers = db
      .prepare(
        `SELECT DISTINCT u.id, u.display_name as displayName, c.subject, c.name as classroomName
         FROM enrollments e
         JOIN classrooms c ON c.id = e.classroom_id
         JOIN users u ON u.id = c.teacher_id
         WHERE e.student_id = ? AND c.school_id = ?`
      )
      .all(l.student_id, guardianSchoolId);
    const readingStats = db
      .prepare(
        `SELECT COUNT(*) as booksStarted,
                SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END) as booksCompleted,
                COALESCE(SUM(pages_read), 0) as totalPagesRead
         FROM student_reading_progress
         WHERE student_id = ? AND school_id = ?`
      )
      .get(l.student_id, guardianSchoolId) as {
      booksStarted: number;
      booksCompleted: number | null;
      totalPagesRead: number;
    };
    return {
      relationshipId: l.id,
      studentId: l.student_id,
      studentName: l.student_name,
      grade: l.grade,
      relationshipType: l.relationship_type,
      settings: {
        messagingAllowed: Boolean(l.messaging_allowed),
        scheduleVisible: Boolean(l.schedule_visible),
        gradesVisible: Boolean(l.grades_visible),
        notifyAnnouncements: Boolean(l.notify_announcements),
        notifyAssignments: Boolean(l.notify_assignments),
        notifyScheduleChanges: Boolean(l.notify_schedule_changes),
      },
      schedule,
      teachers,
      readingSummary: {
        booksStarted: Number(readingStats?.booksStarted || 0),
        booksCompleted: Number(readingStats?.booksCompleted || 0),
        totalPagesRead: Number(readingStats?.totalPagesRead || 0),
      },
      assignments: l.grades_visible ? assignments : assignments.map((a: any) => ({ ...a, grade_display: null })),
      documentedGrowthCount: growthCount,
      attendanceSummary: getStudentAttendanceSummary(l.student_id),
      activeSmartGoalsCount: (db.prepare("SELECT COUNT(*) as c FROM smart_goals WHERE student_id = ? AND status = 'active'").get(l.student_id) as { c: number }).c,
      privacyBoundaryNotice: 'Private student reflections and private Mira Reflecta chats are intentionally protected and not automatically exposed here unless a safeguarding escalation occurs.',
    };
  });

  const announcements = db
    .prepare(`SELECT a.*, u.display_name as author_name FROM announcements a JOIN users u ON u.id = a.author_id WHERE a.school_id = ? AND a.audience IN ('school','parents') ORDER BY a.created_at DESC LIMIT 12`)
    .all(req.tenant!.schoolId);

  const upcomingExceptions = db
    .prepare(`SELECT id, exception_date, exception_type, title, notes, new_location FROM schedule_exceptions WHERE school_id = ? ORDER BY exception_date DESC LIMIT 10`)
    .all(req.tenant!.schoolId);

  res.json({ children, announcements, upcomingExceptions });
});

app.put('/api/parent/preferences/:relationshipId', requireAuth, requireTenantContext(), requirePermission('parent:linked_students'), (req: AuthedRequest, res) => {
  const { messagingAllowed, scheduleVisible, gradesVisible, notifyAnnouncements, notifyAssignments, notifyScheduleChanges } = req.body ?? {};
  const rel = db
    .prepare(
      `SELECT gr.id
       FROM guardian_relationships gr
       JOIN users u ON u.id = gr.student_id
       WHERE gr.id = ? AND gr.guardian_id = ? AND u.school_id = ?`
    )
    .get(req.params.relationshipId, req.user!.sub, req.tenant!.schoolId);
  if (!rel) {
    res.status(404).json({ error: 'Guardian link not found in your school.' });
    return;
  }
  db.prepare(
    `UPDATE guardian_relationships SET messaging_allowed = ?, schedule_visible = ?, grades_visible = ?, notify_announcements = ?, notify_assignments = ?, notify_schedule_changes = ?
     WHERE id = ?`
  ).run(messagingAllowed ? 1 : 0, scheduleVisible ? 1 : 0, gradesVisible ? 1 : 0, notifyAnnouncements ? 1 : 0, notifyAssignments ? 1 : 0, notifyScheduleChanges ? 1 : 0, req.params.relationshipId);
  logAudit({ actorId: req.user!.sub, actorRole: 'parent', schoolId: req.tenant!.schoolId, action: 'GUARDIAN_PREFS_UPDATED', resourceType: 'guardian_relationship', resourceId: req.params.relationshipId });
  res.json({ ok: true });
});

app.post('/api/parent/link-student', requireAuth, requireTenantContext(), requirePermission('parent:linked_students'), rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const { studentEmail, relationshipType = 'Parent / Guardian' } = req.body ?? {};
  const cleanEmail = typeof studentEmail === 'string' ? studentEmail.trim().toLowerCase() : '';
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid student email address.' });
    return;
  }
  const schoolId = req.tenant!.schoolId;
  const student = db
    .prepare("SELECT id, display_name, email FROM users WHERE lower(email) = lower(?) AND role = 'student' AND school_id = ? AND is_active = 1")
    .get(cleanEmail, schoolId) as { id: string; display_name: string; email: string } | undefined;
  if (!student) {
    res.status(404).json({ error: 'No active student account with that email was found in your school.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ?')
    .get(req.user!.sub, student.id);
  if (existing) {
    res.status(409).json({ error: 'This student account is already linked to your parent portal.' });
    return;
  }
  const relId = `gr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const safeRelType = typeof relationshipType === 'string' && relationshipType.trim() ? relationshipType.trim().slice(0, 40) : 'Parent / Guardian';
  db.prepare(
    `INSERT INTO guardian_relationships (id, guardian_id, student_id, relationship_type, consent_verified, messaging_allowed, schedule_visible, grades_visible, notify_announcements, notify_assignments, notify_schedule_changes, created_at)
     VALUES (?, ?, ?, ?, 1, 1, 1, 1, 1, 1, 1, ?)`
  ).run(relId, req.user!.sub, student.id, safeRelType, now);

  const guardian = db.prepare('SELECT display_name, email FROM users WHERE id = ?').get(req.user!.sub) as { display_name?: string; email?: string } | undefined;
  const guardianLabel = guardian?.display_name?.trim() || guardian?.email || 'Your Parent / Guardian';
  db.prepare(
    `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
     VALUES (?, ?, 'system', ?, ?, 'settings', 0, ?)`
  ).run(
    `notif-link-${crypto.randomUUID().slice(0, 8)}`,
    student.id,
    'Parent / Guardian Account Linked',
    `${guardianLabel} (${safeRelType}) is now connected to your school parent portal for schedule and progress updates. Private reflections and Mira Reflecta chats remain private.`,
    now
  );

  logAudit({ actorId: req.user!.sub, actorRole: 'parent', schoolId, action: 'GUARDIAN_STUDENT_LINKED', resourceType: 'guardian_relationship', resourceId: relId, details: { studentId: student.id } });
  res.status(201).json({ ok: true, relationshipId: relId, studentId: student.id, studentName: student.display_name || student.email });
});

// --- SECTION 29: ADMINISTRATOR PROJECT CONTROL CENTER ---
app.get('/api/admin/control-center', requireAuth, requireTenantContext(), requirePermission('admin:control_center'), (req: AuthedRequest, res) => {
  const features = db.prepare('SELECT * FROM feature_inventory ORDER BY phase, feature_name').all() as any[];
  const tests = db.prepare('SELECT * FROM test_results ORDER BY suite, test_id').all() as any[];
  const activity = db.prepare('SELECT * FROM dev_activity_log ORDER BY created_at DESC LIMIT 50').all();
  const issues = db.prepare('SELECT * FROM issue_register ORDER BY discovered_at DESC').all();
  const approvals = db.prepare('SELECT * FROM approval_requests ORDER BY id').all();
  const safetyReports = db
    .prepare(
      `SELECT sr.*, u.display_name as reporter_name FROM safety_reports sr JOIN users u ON u.id = sr.reporter_id ORDER BY sr.created_at DESC`
    )
    .all();
  const reports = db.prepare('SELECT id, report_level, title, generated_by, created_at FROM generated_reports ORDER BY created_at DESC LIMIT 20').all();
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.user!.orgId) as any;

  // Mira operational monitoring (minimized telemetry — ZERO private child chats!)
  const miraRows = db.prepare('SELECT status, latency_ms, safety_filter_triggered, error_code, created_at FROM mira_telemetry ORDER BY created_at DESC LIMIT 100').all() as any[];
  const miraSuccess = miraRows.filter((m) => m.status === 'success').length;
  const miraFailed = miraRows.filter((m) => m.status !== 'success').length;
  const avgLatency = miraRows.length > 0 ? Math.round(miraRows.reduce((acc, r) => acc + Number(r.latency_ms || 0), 0) / miraRows.length) : null;
  const safetyFlags = miraRows.filter((m) => m.safety_filter_triggered === 1).length;
  const memoryOpsCount = (db.prepare('SELECT COUNT(*) as c FROM authorized_learning_memory').get() as { c: number }).c;

  // Transparent, separate completion calculations (Section 29.11)
  const totalFeatures = features.length || 1;
  const implementedOrBetter = features.filter((f) => ['IMPLEMENTED', 'VERIFIED', 'REQUIRES APPROVAL'].includes(f.status)).length;
  const verifiedFeatures = features.filter((f) => f.status === 'VERIFIED').length;
  const failedFeatures = features.filter((f) => f.status === 'FAILED').length;
  const blockedFeatures = features.filter((f) => f.status === 'BLOCKED').length;
  const approvalPendingFeatures = features.filter((f) => f.status === 'REQUIRES APPROVAL').length;

  const passedTests = tests.filter((t) => t.status === 'PASS').length;
  const failedTests = tests.filter((t) => t.status === 'FAIL').length;
  const blockedTests = tests.filter((t) => t.status === 'BLOCKED').length;
  const openCriticalOrHigh = (issues as any[]).filter((i) => ['CRITICAL', 'HIGH'].includes(i.severity) && i.status !== 'VERIFIED_CLOSED').length;
  const unresolvedSafety = (safetyReports as any[]).filter((s) => !['RESOLVED', 'CLOSED'].includes(s.status)).length;

  // Development Completion % = real implemented features weighted by backend + DB + frontend
  const developmentCompletionPct = Math.round((implementedOrBetter / totalFeatures) * 100);
  // Verified Operational Readiness % = verified features AND passing tests, capped if critical/high open issues or pending production approval exist!
  const rawVerifiedPct = tests.length > 0 ? Math.round(((verifiedFeatures / totalFeatures) * 0.6 + (passedTests / tests.length) * 0.4) * 100) : 0;
  const prodApproved = (approvals as any[]).some((a) => a.id === 'appr-prod-deploy' && a.status === 'APPROVED');
  const verifiedReadinessPct = Math.min(rawVerifiedPct, openCriticalOrHigh > 0 || !prodApproved ? 85 : 100);

  // Phase completion breakdown
  const phaseMap = new Map<string, { total: number; implemented: number; verified: number }>();
  for (const f of features) {
    const p = phaseMap.get(f.phase) ?? { total: 0, implemented: 0, verified: 0 };
    p.total += 1;
    if (['IMPLEMENTED', 'VERIFIED', 'REQUIRES APPROVAL'].includes(f.status)) p.implemented += 1;
    if (f.status === 'VERIFIED') p.verified += 1;
    phaseMap.set(f.phase, p);
  }
  const phases = Array.from(phaseMap.entries()).map(([phase, s]) => ({
    phase,
    total: s.total,
    devPct: Math.round((s.implemented / s.total) * 100),
    verifiedPct: Math.round((s.verified / s.total) * 100),
  }));

  // Real SQLite & Infrastructure Health
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_META.dbPath).size;
  } catch {
    dbSizeBytes = 0;
  }
  const tableCount = (db.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'").get() as { c: number }).c;
  const backupFiles = fs.existsSync(DB_META.backupDir) ? fs.readdirSync(DB_META.backupDir).filter((f) => f.endsWith('.sqlite')).sort().reverse() : [];

  res.json({
    scores: {
      developmentCompletionPct,
      verifiedReadinessPct,
      readinessCapReason: !prodApproved
        ? 'Capped below 100% until Production Release Approval is signed and open HIGH legal/compliance issues are closed.'
        : openCriticalOrHigh > 0
        ? 'Capped due to open HIGH/CRITICAL issues in Issue Register.'
        : null,
    },
    summary: {
      totalFeatures,
      implementedFeatures: implementedOrBetter,
      verifiedFeatures,
      incompleteFeatures: totalFeatures - implementedOrBetter,
      failedFeatures,
      blockedFeatures,
      requiresApproval: approvalPendingFeatures + (approvals as any[]).filter((a) => a.status === 'REQUIRES APPROVAL').length,
      totalTests: tests.length,
      passedTests,
      failedTests,
      blockedTests,
      openIssues: (issues as any[]).filter((i) => i.status !== 'VERIFIED_CLOSED').length,
      openCriticalOrHighIssues: openCriticalOrHigh,
      unresolvedSafetyReports: unresolvedSafety,
      lastVerification: tests[0]?.executed_at ?? null,
    },
    phases,
    features: features.map((f) => ({
      id: f.id,
      featureName: f.feature_name,
      phase: f.phase,
      status: f.status,
      completedFunctionality: f.completed_functionality,
      missingFunctionality: f.missing_functionality,
      backendStatus: f.backend_status,
      dbStatus: f.db_status,
      frontendStatus: f.frontend_status,
      testSummary: f.test_summary,
      knownDefects: f.known_defects,
      dependencies: f.dependencies,
      evidence: f.evidence,
      updatedAt: f.updated_at,
    })),
    tests: tests.map((t) => ({
      testId: t.test_id,
      suite: t.suite,
      category: t.category,
      description: t.description,
      expectedResult: t.expected_result,
      actualResult: t.actual_result,
      status: t.status,
      evidence: t.evidence,
      errorDetails: t.error_details,
      outstandingDependency: t.outstanding_dependency,
      executedAt: t.executed_at,
    })),
    activity,
    miraMonitoring: {
      availability: getMiraAvailabilityStatus(),
      totalRequestsLogged: miraRows.length,
      successCount: miraSuccess,
      failedCount: miraFailed,
      successRatePct: miraRows.length > 0 ? Math.round((miraSuccess / miraRows.length) * 100) : null,
      avgLatencyMs: avgLatency,
      safetyFilterTriggers: safetyFlags,
      authorizedMemoryRecords: memoryOpsCount,
      privacyNote: 'Private student Mira conversations are excluded by default from administrator telemetry.',
      recentEvents: miraRows.slice(0, 15),
    },
    safetyReports: safetyReports.map((s: any) => ({
      id: s.id,
      reporterId: s.reporter_id,
      reporterName: s.reporter_name,
      schoolId: s.school_id,
      category: s.category,
      description: s.description,
      targetUserId: s.target_user_id,
      status: s.status,
      assignedTo: s.assigned_to,
      resolutionNotes: s.resolution_notes,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
    })),
    infrastructure: {
      databaseStatus: 'CONNECTED (SQLite WAL)',
      tableCount,
      storageBytes: dbSizeBytes,
      queryErrors: DB_META.queryErrors,
      authFailures: DB_META.authFailures,
      serverStartedAt: DB_META.startedAt,
      latestBackup: backupFiles[0] ?? 'No snapshot yet (run Backup now)',
      backupCount: backupFiles.length,
      externalApmTelemetry: 'NOT CONFIGURED',
      pushNotificationProvider: 'NOT CONFIGURED',
      externalSisIntegration: org?.school_integration_enabled ? 'APPROVED (Awaiting district API credentials)' : 'NOT CONFIGURED (Requires Approval)',
      retentionDays: org?.retention_days ?? 365,
    },
    issues: issues.map((i: any) => ({
      id: i.id,
      description: i.description,
      severity: i.severity,
      affectedFeature: i.affected_feature,
      discoveredAt: i.discovered_at,
      status: i.status,
      reproductionSteps: i.reproduction_steps,
      evidence: i.evidence,
      assignedOwner: i.assigned_owner,
      resolutionNotes: i.resolution_notes,
      verificationResult: i.verification_result,
    })),
    approvals: approvals.map((a: any) => ({
      id: a.id,
      changeType: a.change_type,
      title: a.title,
      reason: a.reason,
      whatWillChange: a.what_will_change,
      consequences: a.consequences,
      status: a.status,
      requestedBy: a.requested_by,
      decidedBy: a.decided_by,
      decidedAt: a.decided_at,
      executionResult: a.execution_result,
    })),
    reports,
    schoolProfile: (() => {
      const sc = db.prepare('SELECT id, name, calendar_name, policy_summary FROM schools WHERE id = ?').get(req.user!.schoolId) as any;
      return sc
        ? {
            id: sc.id,
            name: sc.name,
            calendarName: sc.calendar_name,
            policySummary: sc.policy_summary,
          }
        : null;
    })(),
    schoolMetrics: (() => {
      const sid = req.user!.schoolId;
      return {
        students: (db.prepare("SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'student' AND is_active = 1").get(sid) as { c: number }).c,
        teachers: (db.prepare("SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'teacher' AND is_active = 1").get(sid) as { c: number }).c,
        parents: (db.prepare("SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'parent' AND is_active = 1").get(sid) as { c: number }).c,
        classrooms: (db.prepare('SELECT COUNT(*) as c FROM classrooms WHERE school_id = ?').get(sid) as { c: number }).c,
        assignments: (db.prepare('SELECT COUNT(*) as c FROM assignments WHERE school_id = ?').get(sid) as { c: number }).c,
        libraryBooks: (db.prepare('SELECT COUNT(*) as c FROM library_books WHERE school_id = ?').get(sid) as { c: number }).c,
        readingSessions: (db.prepare('SELECT COUNT(*) as c FROM student_reading_progress WHERE school_id = ?').get(sid) as { c: number }).c,
        studentWorlds: (db.prepare('SELECT COUNT(*) as c FROM virtual_worlds vw JOIN users u ON u.id = vw.owner_student_id WHERE u.school_id = ?').get(sid) as { c: number }).c,
        attendanceLogs: (db.prepare('SELECT COUNT(*) as c FROM attendance_logs WHERE school_id = ?').get(sid) as { c: number }).c,
      };
    })(),
  });
});

app.put('/api/admin/school-profile', requireAuth, requireRole('school', 'admin'), (req: AuthedRequest, res) => {
  const { name, calendarName, policySummary } = req.body ?? {};
  const cleanName = String(name ?? '').trim().slice(0, 120);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'School name must be at least 2 characters.' });
    return;
  }
  const cleanCalendar = String(calendarName ?? '2026-2027 Academy Calendar').trim().slice(0, 100);
  const cleanPolicy = String(policySummary ?? 'Kindness, respect, and safety first.').trim().slice(0, 320);
  db.prepare('UPDATE schools SET name = ?, calendar_name = ?, policy_summary = ? WHERE id = ?').run(
    cleanName,
    cleanCalendar,
    cleanPolicy,
    req.user!.schoolId
  );
  logAudit({
    actorId: req.user!.sub,
    actorRole: 'admin',
    schoolId: req.user!.schoolId,
    action: 'SCHOOL_PROFILE_UPDATED',
    resourceType: 'school',
    resourceId: req.user!.schoolId,
    details: { name: cleanName, calendarName: cleanCalendar },
  });
  res.json({
    ok: true,
    schoolProfile: {
      id: req.user!.schoolId,
      name: cleanName,
      calendarName: cleanCalendar,
      policySummary: cleanPolicy,
    },
  });
});

app.post('/api/admin/tests/run', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const result = runFullAcceptanceTestSuite(req.user!.email);
  logAudit({ actorId: req.user!.sub, actorRole: 'admin', schoolId: req.user!.schoolId, action: 'ACCEPTANCE_SUITE_EXECUTED', resourceType: 'test_results', details: result.summary });
  res.json(result);
});

app.post('/api/admin/db/backup', requireAuth, requireRole('admin'), (_req, res) => {
  const created = createDatabaseBackup();
  if (!created.ok) {
    res.status(500).json({ ok: false, error: 'Database backup could not be completed. Check server storage availability.' });
    return;
  }
  const verified = verifyDatabaseBackup();
  res.json({ created, verified });
});

app.patch('/api/admin/safety-reports/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { status, assignedTo, resolutionNotes } = req.body ?? {};
  const validStatuses = ['RECEIVED', 'UNDER REVIEW', 'ESCALATED', 'ACTION REQUIRED', 'RESOLVED', 'CLOSED'];
  if (!validStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid safeguarding report status.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE safety_reports SET status = ?, assigned_to = ?, resolution_notes = ?, updated_at = ? WHERE id = ?').run(
    status,
    assignedTo ?? req.user!.email,
    resolutionNotes ?? null,
    now,
    req.params.id
  );
  logAudit({ actorId: req.user!.sub, actorRole: 'admin', schoolId: req.user!.schoolId, action: 'SAFETY_REPORT_UPDATED', resourceType: 'safety_report', resourceId: req.params.id, details: { status } });
  res.json({ ok: true });
});

app.post('/api/admin/issues', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { description, severity = 'MEDIUM', affectedFeature, reproductionSteps, evidence, assignedOwner } = req.body ?? {};
  if (!description || !affectedFeature) {
    res.status(400).json({ error: 'Description and affectedFeature are required.' });
    return;
  }
  const validSeverities = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'];
  if (!validSeverities.includes(String(severity))) {
    res.status(400).json({ error: `Invalid issue severity. Allowed: ${validSeverities.join(', ')}.` });
    return;
  }
  const id = `ISS-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO issue_register (id, description, severity, affected_feature, discovered_at, status, reproduction_steps, evidence, assigned_owner)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`
  ).run(id, String(description), String(severity), String(affectedFeature), now, String(reproductionSteps ?? 'See evidence'), String(evidence ?? 'Logged by admin'), assignedOwner || req.user!.email);
  logDevActivity('ISSUE_LOGGED', `Logged ${severity} issue ${id} on ${affectedFeature}.`, req.user!.email, id);
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/issues/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { status, assignedOwner, resolutionNotes, verificationResult } = req.body ?? {};
  const nextStatus = String(status ?? 'ACKNOWLEDGED');
  const validStatuses = ['OPEN', 'ACKNOWLEDGED', 'IN PROGRESS', 'RESOLVED_PENDING_RETEST', 'VERIFIED_CLOSED'];
  if (!validStatuses.includes(nextStatus)) {
    res.status(400).json({ error: `Invalid issue status. Allowed: ${validStatuses.join(', ')}.` });
    return;
  }
  const result = db.prepare('UPDATE issue_register SET status = ?, assigned_owner = ?, resolution_notes = ?, verification_result = ? WHERE id = ?').run(
    nextStatus,
    assignedOwner ?? null,
    resolutionNotes ?? null,
    verificationResult ?? null,
    req.params.id
  );
  if (result.changes === 0) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }
  logDevActivity('ISSUE_UPDATED', `Updated issue ${req.params.id} to ${nextStatus}.`, req.user!.email, req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/approvals/:id/decide', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { decision } = req.body ?? {};
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
    return;
  }
  const appr = db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(req.params.id) as any;
  if (!appr) {
    res.status(404).json({ error: 'Approval request not found.' });
    return;
  }
  const now = new Date().toISOString();
  let executionResult = 'Rejected by administrator — no system policy or database setting was changed.';

  if (decision === 'APPROVED') {
    const payload = appr.payload_json ? JSON.parse(appr.payload_json) : {};
    if (payload.action === 'set_retention_days') {
      db.prepare('UPDATE organizations SET retention_days = ? WHERE id = ?').run(Number(payload.days) || 180, payload.orgId || 'org-horizon');
      executionResult = `Executed: Updated organizations.retention_days to ${payload.days} days in SQLite.`;
    } else if (payload.action === 'enable_school_integration') {
      db.prepare('UPDATE organizations SET school_integration_enabled = 1 WHERE id = ?').run(payload.orgId || 'org-horizon');
      executionResult = 'Executed: Enabled school_integration_enabled = 1 in SQLite. External credentials must still be configured before live sync.';
    } else if (payload.action === 'mark_release_approved') {
      db.prepare("UPDATE feature_inventory SET status = 'VERIFIED', evidence = ?, updated_at = ? WHERE id = 'feat-deployment'").run(
        `Human owner approval signed by ${req.user!.email} at ${now}.`,
        now
      );
      executionResult = `Executed: Production release sign-off recorded by ${req.user!.email}. Manual hosting deployment remains controlled externally.`;
    }
  }

  db.prepare('UPDATE approval_requests SET status = ?, decided_by = ?, decided_at = ?, execution_result = ? WHERE id = ?').run(
    decision,
    req.user!.email,
    now,
    executionResult,
    appr.id
  );
  logDevActivity('APPROVAL_DECISION', `${decision}: ${appr.title} — ${executionResult}`, req.user!.email, appr.id);
  logAudit({ actorId: req.user!.sub, actorRole: 'admin', schoolId: req.user!.schoolId, action: `APPROVAL_${decision}`, resourceType: 'approval_request', resourceId: appr.id });
  res.json({ ok: true, status: decision, executionResult });
});

app.post('/api/admin/reports/generate', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const level = req.body?.level === 'WEEKLY' || req.body?.level === 'RELEASE' ? req.body.level : 'DAILY';
  const now = new Date().toISOString();
  const id = `rpt-${level.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`;
  const snapshot = {
    generatedAt: now,
    level,
    features: db.prepare('SELECT feature_name, phase, status, test_summary, dependencies FROM feature_inventory').all(),
    tests: db.prepare('SELECT test_id, suite, description, status, actual_result, executed_at FROM test_results').all(),
    issues: db.prepare('SELECT id, severity, affected_feature, status, description FROM issue_register').all(),
    approvals: db.prepare('SELECT id, title, status, decided_by, execution_result FROM approval_requests').all(),
    recentActivity: db.prepare('SELECT event_type, description, actor, created_at FROM dev_activity_log ORDER BY created_at DESC LIMIT 20').all(),
  };
  db.prepare('INSERT INTO generated_reports (id, report_level, title, snapshot_json, generated_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    level,
    `${level} Control Center Report — ${now.slice(0, 10)}`,
    JSON.stringify(snapshot),
    req.user!.email,
    now
  );
  logDevActivity('REPORT_GENERATED', `Generated ${level} report snapshot ${id}.`, req.user!.email, id);
  res.status(201).json({ ok: true, id, snapshot });
});

app.get('/api/admin/reports/:id/csv', requireAuth, requireRole('admin'), (req, res) => {
  const row = db.prepare('SELECT * FROM generated_reports WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  const snap = JSON.parse(row.snapshot_json);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    'SECTION,ID_OR_NAME,CATEGORY_OR_PHASE,STATUS,DETAILS',
    ...snap.features.map((f: any) => ['FEATURE', f.feature_name, f.phase, f.status, f.test_summary].map(esc).join(',')),
    ...snap.tests.map((t: any) => ['TEST', t.test_id, t.suite, t.status, t.actual_result].map(esc).join(',')),
    ...snap.issues.map((i: any) => ['ISSUE', i.id, i.severity, i.status, i.description].map(esc).join(',')),
    ...snap.approvals.map((a: any) => ['APPROVAL', a.id, a.title, a.status, a.execution_result ?? 'Pending'].map(esc).join(',')),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${row.id}.csv"`);
  res.send(lines.join('\n'));
});

registerGameAndSchoolRoutes(app);

// Global production error handler (never leaks raw stack traces to clients)
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  DB_META.queryErrors += 1;
  console.error('Unhandled server error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  }
});

// --- SERVER STARTUP (VITE MIDDLEWARE IN DEV, STATIC DIST IN PROD) ---
function resolveServerPort(): number {
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const cliPort = Number(process.argv[idx + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) return cliPort;
  }
  const eqArg = process.argv.find((a) => a.startsWith('--port='));
  if (eqArg) {
    const cliPort = Number(eqArg.split('=')[1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) return cliPort;
  }
  if (process.env.NODE_ENV === 'production' && process.env.PORT) {
    const envPort = Number(process.env.PORT);
    if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) return envPort;
  }
  return 3000;
}

const PORT = resolveServerPort();

async function startServer() {
  // Ensure unmatched /api/* requests return a structured JSON 404 rather than falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  // Serve visual assets in BOTH development and production builds
  const srcAssetsDir = path.resolve(process.cwd(), 'src/assets');
  if (fs.existsSync(srcAssetsDir)) {
    app.use('/src/assets', express.static(srcAssetsDir, { maxAge: '1d' }));
  }
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist/index.html'));
  if (!isProd) {
    // Prevent Vite middleware from opening an unreachable external WebSocket port (24678) behind reverse proxies
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Serve a clean no-WebSocket Vite client shim so reverse-proxied browsers never stall on port 24678
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheets.get(id);
  if (style) {
    style.remove();
    sheets.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BULLY YOUR BESTIE server listening on http://0.0.0.0:${PORT}`);
  });
}

export { app };

if (!process.env.BYB_DISABLE_AUTO_LISTEN) {
  startServer().catch((err) => {
    console.error('Failed to start BULLY YOUR BESTIE server:', err);
    process.exit(1);
  });
}
