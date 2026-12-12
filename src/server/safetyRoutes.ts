import crypto from 'node:crypto';
import express from 'express';
import { db, logAudit, logDevActivity } from './db.ts';
import { requireAuth, requireRole, verifyPassword, type AuthedRequest } from './auth.ts';
import {
  LocationEncryptionConfigError,
  appendTamperEvidentAudit,
  classifyLocationFreshness,
  decryptLocationPayload,
  encryptLocationPayload,
  generateFallbackCode,
  getLocationEncryptionStatus,
  hashProximityNonce,
  purgeExpiredLocationRecords,
  signStepUpToken,
  verifyStepUpToken,
  verifyTamperEvidentAuditChain,
} from './safetySecurity.ts';
import { BADGE_CATALOG, DAILY_AFFIRMATIONS_CATALOG } from '../shared/gamification.ts';
import { BRANCHING_SCENARIOS, FIXES_OR_CORRECTIONS, FLAWS_OR_ERRORS } from '../shared/curriculum.ts';
import {
  BYB_BLE_SERVICE_UUID,
  buildSignedBeaconPacket,
  completeTeacherDeviceReenrollment,
  getTeacherBleSpec,
  issueTeacherDeviceReenrollToken,
  recordTeacherDeviceHeartbeat,
  replaceTeacherDevice,
  revokeTeacherDevice,
  rotateProximitySessionBeacon,
  verifySignedBleAttendanceProof,
} from './teacherBleService.ts';
import {
  createEncryptedSafeZone,
  getGpsSchemaSummary,
  getLatestChildDeviceTelemetry,
  listConsentLedger,
  listGuardianSafeZones,
  recordConsentLedgerEvent,
  registerOrUpdateChildDevice,
} from './gpsSchema.ts';
import type {
  AffirmationCategory,
  BadgesSummary,
  ChildLocationSnapshot,
  DailyAffirmation,
  EmergencyChecklistItem,
  EmergencyHandoffReport,
  GamificationBadge,
  SmartSearchResult,
  TodayAffirmationSummary,
} from '../shared/types.ts';

// --- SHARED HELPERS EXPORTED TO server.ts & testRunner.ts ---

function awardStudentXp(studentId: string, xpDelta: number): void {
  if (xpDelta <= 0) return;
  const row = db
    .prepare('SELECT total_xp FROM attendance_streaks WHERE student_id = ?')
    .get(studentId) as { total_xp: number } | undefined;
  if (!row) {
    const level = Math.floor(xpDelta / 100) + 1;
    db.prepare(
      `INSERT INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
       VALUES (?, 0, 0, 0, ?, ?, NULL, 'Rising Bulldog')`
    ).run(studentId, xpDelta, level);
    return;
  }
  const nextXp = Number(row.total_xp || 0) + xpDelta;
  const nextLevel = Math.floor(nextXp / 100) + 1;
  db.prepare('UPDATE attendance_streaks SET total_xp = ?, level = ? WHERE student_id = ?').run(
    nextXp,
    nextLevel,
    studentId
  );
}

export function evaluateAndSyncStudentBadges(studentId: string): {
  badges: GamificationBadge[];
  newlyUnlockedTitles: string[];
  summary: BadgesSummary;
} {
  const streak = db
    .prepare('SELECT current_streak, longest_streak, total_checkins, total_xp FROM attendance_streaks WHERE student_id = ?')
    .get(studentId) as { current_streak: number; longest_streak: number; total_checkins: number; total_xp: number } | undefined;

  const proxVerified = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM proximity_attendance WHERE student_id = ? AND verification_status IN ('verified','corrected')"
      )
      .get(studentId) as { c: number }
  ).c;
  const totalCheckins = Number(streak?.total_checkins ?? 0) + proxVerified;
  const bestStreak = Number(streak?.longest_streak ?? 0);
  const totalXp = Number(streak?.total_xp ?? 0);

  const smartGoalsTotal = (
    db.prepare("SELECT COUNT(*) as c FROM smart_goals WHERE student_id = ? AND status != 'archived'").get(studentId) as { c: number }
  ).c;
  const smartGoalsCompleted = (
    db.prepare("SELECT COUNT(*) as c FROM smart_goals WHERE student_id = ? AND status = 'completed'").get(studentId) as { c: number }
  ).c;
  const loopsBroken = (
    db.prepare("SELECT COUNT(*) as c FROM student_loop_breakers WHERE student_id = ? AND status = 'LOOP_BROKEN'").get(studentId) as {
      c: number;
    }
  ).c;
  const growthRecords = (
    db.prepare('SELECT COUNT(*) as c FROM growth_records WHERE student_id = ?').get(studentId) as { c: number }
  ).c;
  const affirmationsClaimed = (
    db.prepare('SELECT COUNT(*) as c FROM affirmation_logs WHERE student_id = ?').get(studentId) as { c: number }
  ).c;
  const customAffirmations = (
    db.prepare('SELECT COUNT(*) as c FROM student_affirmations WHERE student_id = ? AND is_custom = 1').get(studentId) as { c: number }
  ).c;
  const worldsCount = (
    db.prepare('SELECT COUNT(*) as c FROM virtual_worlds WHERE owner_student_id = ?').get(studentId) as { c: number }
  ).c;
  const arcadeSessions = (
    db.prepare('SELECT COUNT(*) as c FROM game_sessions WHERE student_id = ?').get(studentId) as { c: number }
  ).c;
  const bestieGoals = (
    db.prepare('SELECT COUNT(*) as c FROM bestie_shared_goals WHERE creator_id = ? OR partner_id = ?').get(studentId, studentId) as {
      c: number;
    }
  ).c;

  const progressMap: Record<string, number> = {
    'first-checkin': totalCheckins,
    'streak-guardian': bestStreak,
    'goal-architect': smartGoalsTotal,
    'smart-finisher': smartGoalsCompleted,
    'loop-breaker': loopsBroken,
    'growth-chronicler': growthRecords,
    'affirmation-spark': affirmationsClaimed,
    'mindful-author': customAffirmations,
    'world-architect': worldsCount,
    'arcade-challenger': arcadeSessions,
    'kind-bestie': bestieGoals,
    'xp-trailblazer': totalXp,
  };

  const existingRows = db
    .prepare('SELECT badge_key, unlocked_at, is_equipped FROM student_badges WHERE student_id = ?')
    .all(studentId) as Array<{ badge_key: string; unlocked_at: string; is_equipped: number }>;
  const existingMap = new Map(existingRows.map((r) => [r.badge_key, r]));

  const now = new Date().toISOString();
  const newlyUnlockedTitles: string[] = [];
  let xpToAward = 0;

  for (const item of BADGE_CATALOG) {
    const current = progressMap[item.key] ?? 0;
    if (current >= item.target && !existingMap.has(item.key)) {
      const id = `sbdg-${crypto.randomUUID().slice(0, 10)}`;
      const shouldEquipFirst = existingMap.size === 0 && newlyUnlockedTitles.length === 0 ? 1 : 0;
      db.prepare(
        `INSERT OR IGNORE INTO student_badges (id, student_id, badge_key, unlocked_at, is_equipped)
         VALUES (?, ?, ?, ?, ?)`
      ).run(id, studentId, item.key, now, shouldEquipFirst);
      existingMap.set(item.key, { badge_key: item.key, unlocked_at: now, is_equipped: shouldEquipFirst });
      newlyUnlockedTitles.push(item.title);
      xpToAward += item.xpReward;
    }
  }

  if (xpToAward > 0) {
    awardStudentXp(studentId, xpToAward);
  }

  // Re-check xp-trailblazer if XP award pushed student past threshold
  const badges: GamificationBadge[] = BADGE_CATALOG.map((item) => {
    const saved = existingMap.get(item.key);
    const current = progressMap[item.key] ?? 0;
    // Earned badges are NEVER revoked (even if later counts change or student has excused absences)
    const unlocked = Boolean(saved);
    return {
      key: item.key,
      title: item.title,
      description: item.description,
      category: item.category,
      tier: item.tier,
      iconKey: item.iconKey,
      xpReward: item.xpReward,
      progressCurrent: unlocked ? Math.max(current, item.target) : current,
      progressTarget: item.target,
      progressLabel: item.metricLabel,
      unlocked,
      unlockedAt: saved?.unlocked_at ?? null,
      equipped: Boolean(saved?.is_equipped),
    };
  });

  const unlockedBadges = badges.filter((b) => b.unlocked);
  const equippedBadge = unlockedBadges.find((b) => b.equipped) ?? unlockedBadges[0] ?? null;

  return {
    badges,
    newlyUnlockedTitles,
    summary: {
      unlockedCount: unlockedBadges.length,
      totalCount: badges.length,
      equippedBadge,
      recentBadges: unlockedBadges.slice(0, 4),
    },
  };
}

function getAffirmationStreak(studentId: string): { streak: number; totalClaimed: number; todayLog: any | null } {
  const logs = db
    .prepare('SELECT * FROM affirmation_logs WHERE student_id = ? ORDER BY log_date DESC')
    .all(studentId) as any[];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayLog = logs.find((l) => l.log_date === todayStr) || null;

  const dateSet = new Set(logs.map((l) => l.log_date));
  let streak = 0;
  let cursor = new Date();
  if (!dateSet.has(todayStr)) {
    cursor = new Date(Date.now() - 86400000);
  }
  while (dateSet.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86400000);
  }
  return { streak, totalClaimed: logs.length, todayLog };
}

export function getStudentAffirmationsPayload(studentId: string) {
  const todayStr = new Date().toISOString().slice(0, 10);
  let dayHash = 0;
  for (let i = 0; i < todayStr.length; i++) {
    dayHash = (dayHash * 31 + todayStr.charCodeAt(i)) % 100000;
  }
  const todayItem = DAILY_AFFIRMATIONS_CATALOG[dayHash % DAILY_AFFIRMATIONS_CATALOG.length];

  const savedRows = db
    .prepare('SELECT * FROM student_affirmations WHERE student_id = ? ORDER BY created_at DESC')
    .all(studentId) as any[];
  const favCatalogIds = new Set(savedRows.filter((r) => !r.is_custom && r.is_favorite).map((r) => r.id.replace(`fav-${studentId}-`, '')));

  const catalog: DailyAffirmation[] = DAILY_AFFIRMATIONS_CATALOG.map((c) => ({
    id: c.id,
    text: c.text,
    category: c.category,
    isCustom: false,
    isFavorite: favCatalogIds.has(c.id),
  }));

  const customAffirmations: DailyAffirmation[] = savedRows
    .filter((r) => Boolean(r.is_custom))
    .map((r) => ({
      id: r.id,
      text: r.text,
      category: (r.category || 'confidence') as AffirmationCategory,
      isCustom: true,
      isFavorite: Boolean(r.is_favorite),
      createdAt: r.created_at,
    }));

  const { streak, totalClaimed, todayLog } = getAffirmationStreak(studentId);
  const todayAffirmation: DailyAffirmation = {
    id: todayItem.id,
    text: todayItem.text,
    category: todayItem.category,
    isCustom: false,
    isFavorite: favCatalogIds.has(todayItem.id),
    claimedToday: Boolean(todayLog),
  };

  return {
    today: todayStr,
    todayAffirmation,
    claimedToday: Boolean(todayLog),
    todayReflectionNote: todayLog?.reflection_note ?? null,
    affirmationStreak: streak,
    totalClaimed,
    catalog,
    customAffirmations,
  };
}

export function getStudentTodayAffirmationSummary(studentId: string): TodayAffirmationSummary {
  const p = getStudentAffirmationsPayload(studentId);
  return {
    todayAffirmation: p.todayAffirmation,
    claimedToday: p.claimedToday,
    affirmationStreak: p.affirmationStreak,
    totalClaimed: p.totalClaimed,
  };
}

export function getStudentLocationTransparency(studentId: string) {
  purgeExpiredLocationRecords();
  const links = db
    .prepare(
      `SELECT gls.*, u.display_name as guardian_name, gr.relationship_type
       FROM guardian_relationships gr
       JOIN users u ON u.id = gr.guardian_id
       LEFT JOIN guardian_location_settings gls ON gls.guardian_id = gr.guardian_id AND gls.student_id = gr.student_id
       WHERE gr.student_id = ? AND gr.consent_verified = 1`
    )
    .all(studentId) as any[];

  const enabledGuardians = links.filter((l) => Boolean(l.location_sharing_enabled));
  const latestRec = db
    .prepare('SELECT accuracy_meters, battery_level, source_type, captured_at, expires_at FROM device_location_records WHERE student_id = ? ORDER BY captured_at DESC LIMIT 1')
    .get(studentId) as any;

  const freshness = classifyLocationFreshness(latestRec?.captured_at);
  return {
    sharingEnabled: enabledGuardians.length > 0,
    authorizedGuardians: links.map((l) => ({
      guardianId: l.guardian_id,
      guardianName: l.guardian_name,
      relationshipType: l.relationship_type,
      sharingEnabled: Boolean(l.location_sharing_enabled),
      retentionHours: Number(l.retention_hours ?? 24),
      consentGrantedAt: l.consent_granted_at ?? null,
    })),
    latestCheckinStatus: freshness.status,
    latestCapturedAt: latestRec?.captured_at ?? null,
    latestAccuracyMeters: latestRec?.accuracy_meters ?? null,
    childFriendlyExplanation:
      enabledGuardians.length > 0
        ? `Family Location Safety is ON for your verified parent/guardian (${enabledGuardians.map((g) => g.guardian_name).join(', ')}). Classmates, strangers, and teachers during normal school cannot see your GPS location.`
        : 'Family Location Safety is currently OFF. No GPS coordinates are being shared right now. Routine classroom attendance uses classroom proximity—never GPS.',
  };
}

function buildChildLocationSnapshot(studentId: string, studentName: string, sharingEnabled: boolean): ChildLocationSnapshot {
  purgeExpiredLocationRecords();
  const encStatus = getLocationEncryptionStatus();
  const encLabel = encStatus.configured
    ? `AES-256-GCM (Key ${encStatus.activeKeyVersion})`
    : 'AES-256-GCM (UNCONFIGURED — FAIL-CLOSED)';

  if (!sharingEnabled) {
    return {
      studentId,
      studentName,
      sharingEnabled: false,
      status: 'UNAVAILABLE',
      ageMinutes: null,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      batteryLevel: null,
      sourceType: null,
      capturedAt: null,
      expiresAt: null,
      reasonIfUnavailable: 'Guardian location sharing is turned OFF. Enable sharing with consent and share from the child’s device when ready.',
      encryptionAtRest: encLabel,
      keyVersion: null,
    };
  }

  if (!encStatus.configured) {
    return {
      studentId,
      studentName,
      sharingEnabled: true,
      status: 'UNAVAILABLE',
      ageMinutes: null,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      batteryLevel: null,
      sourceType: null,
      capturedAt: null,
      expiresAt: null,
      reasonIfUnavailable:
        'GPS storage and retrieval are disabled (fail-closed) because LOCATION_ENCRYPTION_KEY is missing or invalid on the server.',
      encryptionAtRest: encLabel,
      keyVersion: null,
    };
  }

  const latest = db
    .prepare('SELECT * FROM device_location_records WHERE student_id = ? ORDER BY captured_at DESC LIMIT 1')
    .get(studentId) as any;

  if (!latest) {
    return {
      studentId,
      studentName,
      sharingEnabled: true,
      status: 'UNAVAILABLE',
      ageMinutes: null,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      batteryLevel: null,
      sourceType: null,
      capturedAt: null,
      expiresAt: null,
      reasonIfUnavailable:
        'Location sharing is enabled, but no live GPS fix has been sent from the child’s device yet (device may be offline, permission not granted in browser, or battery depleted).',
      encryptionAtRest: encLabel,
      keyVersion: null,
    };
  }

  const recordKeyVersion = String(latest.key_version || 'v1');
  const decoded = decryptLocationPayload(latest.encrypted_payload, latest.iv, latest.auth_tag, recordKeyVersion);
  if (!decoded) {
    return {
      studentId,
      studentName,
      sharingEnabled: true,
      status: 'UNAVAILABLE',
      ageMinutes: null,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      batteryLevel: null,
      sourceType: latest.source_type,
      capturedAt: latest.captured_at,
      expiresAt: latest.expires_at,
      reasonIfUnavailable: `Stored location record (key version "${recordKeyVersion}") failed cryptographic decryption or integrity verification (fail-closed).`,
      encryptionAtRest: encLabel,
      keyVersion: recordKeyVersion,
    };
  }

  const freshness = classifyLocationFreshness(latest.captured_at);
  return {
    studentId,
    studentName,
    sharingEnabled: true,
    status: freshness.status,
    ageMinutes: freshness.ageMinutes,
    latitude: decoded.latitude,
    longitude: decoded.longitude,
    accuracyMeters: latest.accuracy_meters !== null ? Number(latest.accuracy_meters) : null,
    batteryLevel: latest.battery_level !== null ? Number(latest.battery_level) : null,
    sourceType: latest.source_type,
    capturedAt: latest.captured_at,
    expiresAt: latest.expires_at,
    reasonIfUnavailable:
      freshness.status === 'STALE'
        ? `Location fix is ${freshness.ageMinutes} minutes old (stale) and should not be treated as live.`
        : null,
    encryptionAtRest: encLabel,
    keyVersion: recordKeyVersion,
  };
}

function verifySensitiveStepUp(userId: string, body: any): boolean {
  if (verifyStepUpToken(body?.stepUpToken, userId)) return true;
  if (typeof body?.confirmPassword === 'string' && body.confirmPassword.length > 0) {
    const userRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ? AND is_active = 1')
      .get(userId) as { password_hash: string } | undefined;
    if (userRow && verifyPassword(body.confirmPassword, userRow.password_hash)) {
      return true;
    }
  }
  return false;
}

function getLastConfirmedAttendance(studentId: string): {
  classroom: string | null;
  at: string | null;
  method: string | null;
} {
  const prox = db
    .prepare(
      `SELECT pa.verified_at, pa.verification_method, c.name as class_name, c.room_code
       FROM proximity_attendance pa
       JOIN classrooms c ON c.id = pa.classroom_id
       WHERE pa.student_id = ? AND pa.verification_status IN ('verified','corrected')
       ORDER BY pa.verified_at DESC LIMIT 1`
    )
    .get(studentId) as any;

  const att = db
    .prepare(
      `SELECT checked_in_at, class_title, academy_location
       FROM attendance_logs
       WHERE student_id = ?
       ORDER BY checked_in_at DESC LIMIT 1`
    )
    .get(studentId) as any;

  if (prox && (!att || prox.verified_at >= att.checked_in_at)) {
    return {
      classroom: `${prox.class_name} (${prox.room_code})`,
      at: prox.verified_at,
      method: prox.verification_method,
    };
  }
  if (att) {
    return {
      classroom: `${att.class_title || 'Agenda Check-In'} · ${att.academy_location || 'Campus'}`,
      at: att.checked_in_at,
      method: 'agenda_checkin',
    };
  }
  return { classroom: null, at: null, method: null };
}

const DEFAULT_EMERGENCY_CHECKLIST: Array<{ stepKey: string; stepLabel: string; stage: number }> = [
  { stepKey: 'verify_last_classroom', stepLabel: 'Confirm last verified classroom attendance & teacher visual check', stage: 1 },
  { stepKey: 'sweep_campus_zones', stepLabel: 'Sweep restrooms, library, nurse office, cafeteria & outdoor courtyard', stage: 2 },
  { stepKey: 'contact_guardian', stepLabel: 'Call verified parent/guardian directly & confirm dismissal/pickup status', stage: 3 },
  { stepKey: 'check_device_and_designated_gps', stepLabel: 'Review child device status & (if designated) run audited emergency GPS lookup', stage: 4 },
  { stepKey: 'emergency_services_assessment', stepLabel: 'Assess immediate safety risk & contact local emergency services (911) if still unaccounted', stage: 5 },
];

function seedEmergencyChecklist(incidentId: string): void {
  const ins = db.prepare(
    `INSERT OR IGNORE INTO emergency_checklist_items (id, incident_id, step_key, step_label, stage, is_completed)
     VALUES (?, ?, ?, ?, ?, 0)`
  );
  for (const step of DEFAULT_EMERGENCY_CHECKLIST) {
    ins.run(`echk-${crypto.randomUUID().slice(0, 10)}`, incidentId, step.stepKey, step.stepLabel, step.stage);
  }
}

function getEmergencyChecklist(incidentId: string): EmergencyChecklistItem[] {
  const rows = db
    .prepare('SELECT * FROM emergency_checklist_items WHERE incident_id = ? ORDER BY stage ASC, id ASC')
    .all(incidentId) as any[];
  return rows.map((r) => ({
    id: r.id,
    incidentId: r.incident_id,
    stepKey: r.step_key,
    stepLabel: r.step_label,
    stage: Number(r.stage),
    isCompleted: Boolean(r.is_completed),
    completedById: r.completed_by_id ?? null,
    completedByName: r.completed_by_name ?? null,
    completedAt: r.completed_at ?? null,
    notes: r.notes ?? null,
  }));
}

function hydrateEmergencyIncidents(rows: any[]) {
  const getTimeline = db.prepare('SELECT * FROM emergency_timeline_events WHERE incident_id = ? ORDER BY created_at ASC');
  return rows.map((r) => ({
    id: r.id,
    schoolId: r.school_id,
    studentId: r.student_id,
    studentName: r.student_name,
    reportedById: r.reported_by_id,
    reportedByName: r.reported_by_name,
    reportedByRole: r.reported_by_role,
    status: r.status,
    severity: r.severity,
    reason: r.reason,
    lastConfirmedClassroom: r.last_confirmed_classroom,
    lastVerifiedAttendanceAt: r.last_verified_attendance_at,
    lastVerifiedMethod: r.last_verified_method,
    emergencyServicesAdvised: Boolean(r.emergency_services_advised),
    accessExpiresAt: r.access_expires_at,
    createdAt: r.created_at,
    escalatedAt: r.escalated_at,
    closedAt: r.closed_at,
    closedById: r.closed_by_id,
    closureNotes: r.closure_notes,
    childDeviceStatus: getLatestChildDeviceTelemetry(r.student_id),
    checklist: getEmergencyChecklist(r.id),
    timeline: (getTimeline.all(r.id) as any[]).map((ev) => ({
      id: ev.id,
      incidentId: ev.incident_id,
      actorId: ev.actor_id,
      actorName: ev.actor_name,
      actorRole: ev.actor_role,
      eventType: ev.event_type,
      summary: ev.summary,
      details: ev.details_json ? JSON.parse(ev.details_json) : undefined,
      createdAt: ev.created_at,
    })),
  }));
}

export function createSafetyAndEngagementRouter(): express.Router {
  const router = express.Router();

  /* ============================================================================
   * 1. STEP-UP AUTHENTICATION FOR SENSITIVE OPERATIONS
   * ========================================================================== */
  router.post('/api/auth/step-up', requireAuth, (req: AuthedRequest, res) => {
    const { password, purpose = 'sensitive_action' } = req.body ?? {};
    if (typeof password !== 'string' || !password.length) {
      res.status(400).json({ error: 'Account password confirmation is required.' });
      return;
    }
    const row = db
      .prepare('SELECT password_hash FROM users WHERE id = ? AND is_active = 1')
      .get(req.user!.sub) as { password_hash: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      appendTamperEvidentAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.user!.schoolId,
        action: 'STEP_UP_AUTH_FAILED',
        resourceType: 'auth',
        resourceId: req.user!.sub,
        reason: String(purpose).slice(0, 80),
        resultSummary: 'DENIED: Invalid confirmation password',
      });
      res.status(401).json({ error: 'Password verification failed. Step-up authentication denied.' });
      return;
    }
    const signed = signStepUpToken(req.user!.sub, String(purpose).slice(0, 80));
    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'STEP_UP_AUTH_VERIFIED',
      resourceType: 'auth',
      resourceId: req.user!.sub,
      reason: String(purpose).slice(0, 80),
      resultSummary: 'GRANTED (5m expiry)',
    });
    res.json({ ok: true, stepUpToken: signed.token, expiresAt: signed.expiresAt });
  });

  /* ============================================================================
   * 2. GAMIFICATION BADGES
   * ========================================================================== */
  router.get('/api/student/badges', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const evaluated = evaluateAndSyncStudentBadges(req.user!.sub);
    res.json({
      badges: evaluated.badges,
      unlockedCount: evaluated.summary.unlockedCount,
      totalCount: evaluated.summary.totalCount,
      equippedBadge: evaluated.summary.equippedBadge,
      newlyUnlockedTitles: evaluated.newlyUnlockedTitles,
    });
  });

  router.post('/api/student/badges/:badgeKey/equip', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const badgeKey = String(req.params.badgeKey || '').trim();
    evaluateAndSyncStudentBadges(sid);
    const owned = db
      .prepare('SELECT id FROM student_badges WHERE student_id = ? AND badge_key = ?')
      .get(sid, badgeKey) as { id: string } | undefined;
    if (!owned) {
      res.status(400).json({ error: 'Badge must be unlocked before equipping it on your profile.' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare('UPDATE student_badges SET is_equipped = 0 WHERE student_id = ?').run(sid);
      db.prepare('UPDATE student_badges SET is_equipped = 1 WHERE student_id = ? AND badge_key = ?').run(sid, badgeKey);
    });
    tx();
    res.json({ ok: true, equippedBadgeKey: badgeKey });
  });

  /* ============================================================================
   * 3. DAILY AFFIRMATIONS
   * ========================================================================== */
  router.get('/api/student/affirmations', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    res.json(getStudentAffirmationsPayload(req.user!.sub));
  });

  router.post('/api/student/affirmations/claim', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const todayStr = new Date().toISOString().slice(0, 10);
    const existing = db
      .prepare('SELECT id FROM affirmation_logs WHERE student_id = ? AND log_date = ?')
      .get(sid, todayStr);
    if (existing) {
      res.status(409).json({ error: 'You have already claimed today’s Daily Affirmation!' });
      return;
    }
    const payload = getStudentAffirmationsPayload(sid);
    const { affirmationId, affirmationText, category, reflectionNote } = req.body ?? {};
    const validCategories: AffirmationCategory[] = ['confidence', 'focus', 'kindness', 'resilience', 'creativity'];
    const safeCat = validCategories.includes(category) ? category : payload.todayAffirmation.category;
    const safeText =
      typeof affirmationText === 'string' && affirmationText.trim().length >= 6
        ? affirmationText.trim().slice(0, 260)
        : payload.todayAffirmation.text;
    const safeNote = typeof reflectionNote === 'string' && reflectionNote.trim() ? reflectionNote.trim().slice(0, 200) : null;
    const xpEarned = 10;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO affirmation_logs (id, student_id, affirmation_id, affirmation_text, category, reflection_note, log_date, xp_earned, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(`afflog-${crypto.randomUUID().slice(0, 10)}`, sid, String(affirmationId || payload.todayAffirmation.id).slice(0, 60), safeText, safeCat, safeNote, todayStr, xpEarned, now);

    awardStudentXp(sid, xpEarned);
    const { newlyUnlockedTitles } = evaluateAndSyncStudentBadges(sid);
    const { streak } = getAffirmationStreak(sid);

    res.status(201).json({
      ok: true,
      xpEarned,
      affirmationStreak: streak,
      newlyUnlockedBadges: newlyUnlockedTitles,
    });
  });

  router.post('/api/student/affirmations', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const { text, category = 'confidence' } = req.body ?? {};
    if (typeof text !== 'string' || text.trim().length < 6) {
      res.status(400).json({ error: 'Affirmation text must be at least 6 characters.' });
      return;
    }
    const validCategories: AffirmationCategory[] = ['confidence', 'focus', 'kindness', 'resilience', 'creativity'];
    const safeCat = validCategories.includes(category) ? category : 'confidence';
    const id = `aff-custom-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO student_affirmations (id, student_id, text, category, is_favorite, is_custom, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?)`
    ).run(id, sid, text.trim().slice(0, 240), safeCat, now);

    const { newlyUnlockedTitles } = evaluateAndSyncStudentBadges(sid);
    res.status(201).json({ ok: true, id, newlyUnlockedBadges: newlyUnlockedTitles });
  });

  router.post('/api/student/affirmations/:id/favorite', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const affId = String(req.params.id || '').trim();
    const { text, category = 'confidence', isCustom } = req.body ?? {};

    if (isCustom || affId.startsWith('aff-custom-')) {
      const row = db
        .prepare('SELECT id, is_favorite FROM student_affirmations WHERE id = ? AND student_id = ?')
        .get(affId, sid) as { id: string; is_favorite: number } | undefined;
      if (!row) {
        res.status(404).json({ error: 'Personal affirmation not found.' });
        return;
      }
      const nextFav = row.is_favorite ? 0 : 1;
      db.prepare('UPDATE student_affirmations SET is_favorite = ? WHERE id = ? AND student_id = ?').run(nextFav, affId, sid);
      res.json({ ok: true, isFavorite: Boolean(nextFav) });
      return;
    }

    const favRowId = `fav-${sid}-${affId}`;
    const existing = db
      .prepare('SELECT id, is_favorite FROM student_affirmations WHERE id = ? AND student_id = ?')
      .get(favRowId, sid) as { id: string; is_favorite: number } | undefined;
    if (existing) {
      const nextFav = existing.is_favorite ? 0 : 1;
      db.prepare('UPDATE student_affirmations SET is_favorite = ? WHERE id = ?').run(nextFav, favRowId);
      res.json({ ok: true, isFavorite: Boolean(nextFav) });
      return;
    }
    const catalogItem = DAILY_AFFIRMATIONS_CATALOG.find((c) => c.id === affId);
    db.prepare(
      `INSERT INTO student_affirmations (id, student_id, text, category, is_favorite, is_custom, created_at)
       VALUES (?, ?, ?, ?, 1, 0, ?)`
    ).run(
      favRowId,
      sid,
      catalogItem?.text || String(text || '').slice(0, 240),
      catalogItem?.category || String(category || 'confidence'),
      new Date().toISOString()
    );
    res.json({ ok: true, isFavorite: true });
  });

  router.delete('/api/student/affirmations/:id', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const affId = String(req.params.id || '').trim();
    const info = db
      .prepare('DELETE FROM student_affirmations WHERE id = ? AND student_id = ? AND is_custom = 1')
      .run(affId, sid);
    if (!info.changes) {
      res.status(404).json({ error: 'Personal affirmation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  /* ============================================================================
   * 4. SMART SEARCH (STRICT ROLE & SCHOOL ISOLATION; ZERO PRIVATE LEAKS)
   * ========================================================================== */
  router.get('/api/search', requireAuth, (req: AuthedRequest, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!rawQ) {
      res.json({ query: '', results: [] });
      return;
    }
    const qLower = rawQ.toLowerCase();
    const like = `%${rawQ}%`;
    const role = req.user!.role;
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const results: Array<SmartSearchResult & { score: number }> = [];

    const pushMatch = (item: SmartSearchResult) => {
      const t = item.title.toLowerCase();
      const s = item.subtitle.toLowerCase();
      let score = 1;
      if (t === qLower) score = 100;
      else if (t.startsWith(qLower)) score = 70;
      else if (t.includes(qLower)) score = 50;
      else if (s.includes(qLower)) score = 25;
      results.push({ ...item, score });
    };

    if (role === 'student' || role === 'guest') {
      // Timetable / exact classrooms
      const ttRows = db
        .prepare(
          `SELECT id, title, academy_location, day_key, start_time, period_num FROM timetables
           WHERE student_id = ? AND (title LIKE ? OR academy_location LIKE ? OR day_key LIKE ?) LIMIT 8`
        )
        .all(uid, like, like, like) as any[];
      for (const t of ttRows) {
        pushMatch({
          id: `tt-${t.id}`,
          type: 'timetable',
          title: t.title,
          subtitle: `Period ${t.period_num} · ${t.day_key} ${t.start_time} · ${t.academy_location}`,
          categoryLabel: 'My Agenda',
          targetSection: 'agenda',
        });
      }

      // Enrolled classes
      const clsRows = db
        .prepare(
          `SELECT c.id, c.name, c.subject, c.room_code, c.academy_zone
           FROM classrooms c JOIN enrollments e ON e.classroom_id = c.id
           WHERE e.student_id = ? AND c.school_id = ? AND (c.name LIKE ? OR c.subject LIKE ? OR c.room_code LIKE ?) LIMIT 8`
        )
        .all(uid, schoolId, like, like, like) as any[];
      for (const c of clsRows) {
        pushMatch({
          id: `cls-${c.id}`,
          type: 'class',
          title: c.name,
          subtitle: `${c.subject} · Room ${c.room_code} · ${c.academy_zone}`,
          categoryLabel: 'My Classes',
          targetSection: 'classes',
        });
      }

      // Assignments
      const asgRows = db
        .prepare(
          `SELECT a.id, a.title, a.subject, a.due_date
           FROM assignments a JOIN enrollments e ON e.classroom_id = a.classroom_id
           WHERE e.student_id = ? AND a.school_id = ? AND (a.title LIKE ? OR a.subject LIKE ? OR a.instructions LIKE ?) LIMIT 8`
        )
        .all(uid, schoolId, like, like, like) as any[];
      for (const a of asgRows) {
        pushMatch({
          id: `asg-${a.id}`,
          type: 'assignment',
          title: a.title,
          subtitle: `${a.subject} · Due ${a.due_date}`,
          categoryLabel: 'Assignments',
          targetSection: 'assignments',
        });
      }

      // SMART goals
      const sgRows = db
        .prepare(
          `SELECT id, title, category, current_value, target_value, unit_label
           FROM smart_goals WHERE student_id = ? AND status != 'archived' AND (title LIKE ? OR specific_detail LIKE ? OR relevant_vision LIKE ?) LIMIT 8`
        )
        .all(uid, like, like, like) as any[];
      for (const g of sgRows) {
        pushMatch({
          id: `sg-${g.id}`,
          type: 'smart_goal',
          title: g.title,
          subtitle: `${g.category} · ${g.current_value}/${g.target_value} ${g.unit_label}`,
          categoryLabel: 'SMART Goals',
          targetSection: 'growth-journey',
        });
      }

      // Loop Breakers
      const lpRows = db
        .prepare(
          `SELECT id, loop_pattern, vision_action, status
           FROM student_loop_breakers WHERE student_id = ? AND (loop_pattern LIKE ? OR vision_action LIKE ?) LIMIT 6`
        )
        .all(uid, like, like) as any[];
      for (const l of lpRows) {
        pushMatch({
          id: `loop-${l.id}`,
          type: 'loop_breaker',
          title: l.loop_pattern,
          subtitle: `Vision Action: ${l.vision_action}`,
          categoryLabel: 'No More Living in Loops',
          targetSection: 'growth-journey',
        });
      }

      // Virtual Worlds
      const wRows = db
        .prepare(
          `SELECT id, name, world_type, theme FROM virtual_worlds
           WHERE owner_student_id = ? AND (name LIKE ? OR world_type LIKE ? OR theme LIKE ?) LIMIT 6`
        )
        .all(uid, like, like, like) as any[];
      for (const w of wRows) {
        pushMatch({
          id: `world-${w.id}`,
          type: 'world',
          title: w.name,
          subtitle: `${w.world_type} · ${w.theme} theme`,
          categoryLabel: 'My World',
          targetSection: 'my-world',
        });
      }

      // Approved friends
      const frRows = db
        .prepare(
          `SELECT u.id, u.display_name FROM friends f JOIN users u ON u.id = f.friend_student_id
           WHERE f.student_id = ? AND f.status = 'approved' AND u.school_id = ? AND u.display_name LIKE ? LIMIT 5`
        )
        .all(uid, schoolId, like) as any[];
      for (const fr of frRows) {
        pushMatch({
          id: `friend-${fr.id}`,
          type: 'friend',
          title: fr.display_name,
          subtitle: 'Approved Bestie Friend',
          categoryLabel: 'Friends',
          targetSection: 'friends',
        });
      }

      // Badges
      for (const b of BADGE_CATALOG) {
        if (
          b.title.toLowerCase().includes(qLower) ||
          b.description.toLowerCase().includes(qLower) ||
          b.category.toLowerCase().includes(qLower) ||
          qLower.includes('badge')
        ) {
          pushMatch({
            id: `badge-${b.key}`,
            type: 'badge',
            title: b.title,
            subtitle: `${b.tier.toUpperCase()} · ${b.description}`,
            categoryLabel: 'Gamification Badge',
            targetSection: 'achievements',
          });
        }
      }

      // Affirmations (catalog + student's OWN private custom affirmations only)
      for (const af of DAILY_AFFIRMATIONS_CATALOG) {
        if (af.text.toLowerCase().includes(qLower) || af.category.toLowerCase().includes(qLower) || qLower.includes('affirmation')) {
          pushMatch({
            id: `aff-${af.id}`,
            type: 'affirmation',
            title: af.text.slice(0, 72) + (af.text.length > 72 ? '…' : ''),
            subtitle: `Daily Affirmation · ${af.category}`,
            categoryLabel: 'Daily Affirmations',
            targetSection: 'student-home',
          });
        }
      }
      const myAffs = db
        .prepare('SELECT id, text, category FROM student_affirmations WHERE student_id = ? AND is_custom = 1 AND text LIKE ? LIMIT 5')
        .all(uid, like) as any[];
      for (const ma of myAffs) {
        pushMatch({
          id: `myaff-${ma.id}`,
          type: 'affirmation',
          title: ma.text.slice(0, 72) + (ma.text.length > 72 ? '…' : ''),
          subtitle: `My Personal Affirmation · ${ma.category}`,
          categoryLabel: 'Daily Affirmations',
          targetSection: 'student-home',
        });
      }

      // Curriculum: FUMBLES AND FLAWS, WINS AND VICTORIES, Scenarios
      for (const fl of FLAWS_OR_ERRORS) {
        if (
          fl.title.toLowerCase().includes(qLower) ||
          fl.summary.toLowerCase().includes(qLower) ||
          qLower.includes('flaw') ||
          qLower.includes('fumble')
        ) {
          pushMatch({
            id: `flaw-${fl.id}`,
            type: 'curriculum_flaw',
            title: `${fl.number}. ${fl.title}`,
            subtitle: fl.summary,
            categoryLabel: 'FUMBLES AND FLAWS',
            targetSection: 'flaws-or-errors',
          });
        }
      }
      for (const fx of FIXES_OR_CORRECTIONS) {
        if (
          fx.title.toLowerCase().includes(qLower) ||
          fx.summary.toLowerCase().includes(qLower) ||
          fx.detailedExplanation.toLowerCase().includes(qLower) ||
          qLower.includes('win') ||
          qLower.includes('victor') ||
          qLower.includes('fix')
        ) {
          pushMatch({
            id: `fix-${fx.id}`,
            type: 'curriculum_fix',
            title: `${fx.number}. ${fx.title}`,
            subtitle: fx.summary.slice(0, 100),
            categoryLabel: 'WINS AND VICTORIES',
            targetSection: 'fixes-or-corrections',
            meta: { fixId: fx.id },
          });
        }
      }
      for (const sc of BRANCHING_SCENARIOS) {
        if (sc.title.toLowerCase().includes(qLower) || sc.category.toLowerCase().includes(qLower) || qLower.includes('scenario')) {
          pushMatch({
            id: `scen-${sc.id}`,
            type: 'scenario',
            title: sc.title,
            subtitle: `${sc.category} Interactive Scenario`,
            categoryLabel: 'Scenario Simulator',
            targetSection: 'scenarios',
          });
        }
      }

      // School Announcements
      const annRows = db
        .prepare(
          `SELECT id, title, body FROM announcements
           WHERE school_id = ? AND (audience = 'school' OR classroom_id IN (SELECT classroom_id FROM enrollments WHERE student_id = ?))
             AND (title LIKE ? OR body LIKE ?) LIMIT 5`
        )
        .all(schoolId, uid, like, like) as any[];
      for (const an of annRows) {
        pushMatch({
          id: `ann-${an.id}`,
          type: 'announcement',
          title: an.title,
          subtitle: an.body.slice(0, 90),
          categoryLabel: 'School Announcement',
          targetSection: 'student-home',
        });
      }
    } else if (role === 'teacher' || role === 'school') {
      const targetPortal = role === 'school' ? 'school-portal' : 'teacher-portal';
      const clsRows = db
        .prepare('SELECT id, name, subject, room_code FROM classrooms WHERE school_id = ? AND (name LIKE ? OR subject LIKE ? OR room_code LIKE ?) LIMIT 8')
        .all(schoolId, like, like, like) as any[];
      for (const c of clsRows) {
        pushMatch({
          id: `tcls-${c.id}`,
          type: 'class',
          title: c.name,
          subtitle: `${c.subject} · Room ${c.room_code}`,
          categoryLabel: 'School Classroom',
          targetSection: targetPortal,
        });
      }
      const asgRows = db
        .prepare('SELECT id, title, subject, due_date FROM assignments WHERE school_id = ? AND (title LIKE ? OR subject LIKE ?) LIMIT 8')
        .all(schoolId, like, like) as any[];
      for (const a of asgRows) {
        pushMatch({
          id: `tasg-${a.id}`,
          type: 'assignment',
          title: a.title,
          subtitle: `${a.subject} · Due ${a.due_date}`,
          categoryLabel: 'Assignment',
          targetSection: targetPortal,
        });
      }
      const annRows = db
        .prepare('SELECT id, title, body FROM announcements WHERE school_id = ? AND (title LIKE ? OR body LIKE ?) LIMIT 6')
        .all(schoolId, like, like) as any[];
      for (const an of annRows) {
        pushMatch({
          id: `tann-${an.id}`,
          type: 'announcement',
          title: an.title,
          subtitle: an.body.slice(0, 90),
          categoryLabel: 'Announcement',
          targetSection: targetPortal,
        });
      }
    } else if (role === 'parent') {
      const childAsgs = db
        .prepare(
          `SELECT a.id, a.title, a.subject, a.due_date, u.display_name as student_name
           FROM guardian_relationships gr
           JOIN users u ON u.id = gr.student_id
           JOIN enrollments e ON e.student_id = gr.student_id
           JOIN assignments a ON a.classroom_id = e.classroom_id
           WHERE gr.guardian_id = ? AND gr.consent_verified = 1 AND (a.title LIKE ? OR a.subject LIKE ? OR u.display_name LIKE ?)
           LIMIT 8`
        )
        .all(uid, like, like, like) as any[];
      for (const a of childAsgs) {
        pushMatch({
          id: `pasg-${a.id}`,
          type: 'assignment',
          title: a.title,
          subtitle: `${a.student_name} · ${a.subject} · Due ${a.due_date}`,
          categoryLabel: 'Child Assignment',
          targetSection: 'parent-portal',
        });
      }
      const annRows = db
        .prepare(`SELECT id, title, body FROM announcements WHERE school_id = ? AND audience IN ('school','parents') AND (title LIKE ? OR body LIKE ?) LIMIT 6`)
        .all(schoolId, like, like) as any[];
      for (const an of annRows) {
        pushMatch({
          id: `pann-${an.id}`,
          type: 'announcement',
          title: an.title,
          subtitle: an.body.slice(0, 90),
          categoryLabel: 'Family Announcement',
          targetSection: 'parent-portal',
        });
      }
    } else if (role === 'admin') {
      const feats = db
        .prepare('SELECT id, feature_name, phase, status FROM feature_inventory WHERE feature_name LIKE ? OR phase LIKE ? OR completed_functionality LIKE ? LIMIT 10')
        .all(like, like, like) as any[];
      for (const f of feats) {
        pushMatch({
          id: `afeat-${f.id}`,
          type: 'section',
          title: f.feature_name,
          subtitle: `${f.phase} · Status: ${f.status}`,
          categoryLabel: 'Feature Inventory',
          targetSection: 'admin-portal',
        });
      }
      const apprs = db
        .prepare('SELECT id, title, status FROM approval_requests WHERE title LIKE ? OR reason LIKE ? LIMIT 6')
        .all(like, like) as any[];
      for (const ap of apprs) {
        pushMatch({
          id: `aappr-${ap.id}`,
          type: 'announcement',
          title: ap.title,
          subtitle: `Approval status: ${ap.status}`,
          categoryLabel: 'Change Control',
          targetSection: 'admin-portal',
        });
      }
    }

    // School-scoped Mira's Learning Library books (stigma-free open access across all stages)
    const libBooks = db
      .prepare(
        `SELECT id, title, subtitle, reading_stage, skill_focus
         FROM library_books
         WHERE school_id = ? AND is_published = 1
           AND (title LIKE ? OR subtitle LIKE ? OR skill_focus LIKE ? OR category LIKE ? OR summary LIKE ?)
         LIMIT 6`
      )
      .all(schoolId, like, like, like, like, like) as any[];
    for (const lb of libBooks) {
      pushMatch({
        id: `lib-${lb.id}`,
        type: 'library_book',
        title: lb.title,
        subtitle: `${lb.skill_focus} · ${lb.subtitle || lb.reading_stage}`,
        categoryLabel: "Mira's Learning Library",
        targetSection: 'mira-library',
        meta: { bookId: lb.id },
      });
    }

    results.sort((a, b) => b.score - a.score);
    res.json({
      query: rawQ,
      results: results.slice(0, 20).map(({ score: _s, ...rest }) => rest),
    });
  });

  /* ============================================================================
   * 5. TEACHER PROXIMITY ATTENDANCE (BLE + TEACHER-APPROVED FALLBACK, NO GPS)
   * ========================================================================== */
  router.get('/api/proximity/teacher/overview', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const isAdmin = req.user!.role === 'admin' || req.user!.role === 'school';

    const config = db.prepare('SELECT * FROM school_proximity_config WHERE school_id = ?').get(schoolId) as any;
    const devices = db
      .prepare(
        `SELECT id, teacher_id, school_id, device_label, ble_identifier, device_fingerprint, is_active, registered_at, last_seen_at, revoked_at, replaced_by_device_id, COALESCE(reenrollment_required, 0) as reenrollment_required
         FROM teacher_devices
         WHERE school_id = ? ${isAdmin ? '' : 'AND teacher_id = ?'}
         ORDER BY is_active DESC, registered_at DESC`
      )
      .all(...(isAdmin ? [schoolId] : [schoolId, uid])) as any[];

    const classrooms = db
      .prepare(
        `SELECT id, name, subject, room_code, academy_zone FROM classrooms
         WHERE school_id = ? ${isAdmin ? '' : 'AND teacher_id = ?'}
         ORDER BY name ASC`
      )
      .all(...(isAdmin ? [schoolId] : [schoolId, uid])) as any[];

    const sessions = db
      .prepare(
        `SELECT ps.*, c.name as classroom_name, u.display_name as teacher_name, td.device_label as teacher_device_label,
                (SELECT COUNT(*) FROM proximity_attendance pa WHERE pa.session_id = ps.id) as verified_count
         FROM proximity_sessions ps
         JOIN classrooms c ON c.id = ps.classroom_id
         JOIN users u ON u.id = ps.teacher_id
         JOIN teacher_devices td ON td.id = ps.teacher_device_id
         WHERE ps.school_id = ? ${isAdmin ? '' : 'AND ps.teacher_id = ?'}
         ORDER BY ps.started_at DESC LIMIT 20`
      )
      .all(...(isAdmin ? [schoolId] : [schoolId, uid])) as any[];

    const attendance = db
      .prepare(
        `SELECT pa.*, u.display_name as student_name, c.name as classroom_name
         FROM proximity_attendance pa
         JOIN users u ON u.id = pa.student_id
         JOIN classrooms c ON c.id = pa.classroom_id
         WHERE pa.school_id = ? ${isAdmin ? '' : 'AND pa.teacher_id = ?'}
         ORDER BY pa.verified_at DESC LIMIT 50`
      )
      .all(...(isAdmin ? [schoolId] : [schoolId, uid])) as any[];

    const enrolledStudents = db
      .prepare(
        `SELECT DISTINCT e.classroom_id, u.id as student_id, u.display_name as student_name
         FROM enrollments e
         JOIN classrooms c ON c.id = e.classroom_id
         JOIN users u ON u.id = e.student_id
         WHERE c.school_id = ? ${isAdmin ? '' : 'AND c.teacher_id = ?'}`
      )
      .all(...(isAdmin ? [schoolId] : [schoolId, uid]));

    res.json({
      config: config
        ? {
            defaultRssiThreshold: config.default_rssi_threshold,
            defaultWindowMins: config.default_window_mins,
            requireTeacherConfirmationForWeakBle: Boolean(config.require_teacher_confirmation_for_weak_ble),
          }
        : { defaultRssiThreshold: -72, defaultWindowMins: 15, requireTeacherConfirmationForWeakBle: true },
      devices: devices.map((d) => ({
        id: d.id,
        teacherId: d.teacher_id,
        schoolId: d.school_id,
        deviceLabel: d.device_label,
        bleIdentifier: d.ble_identifier,
        deviceFingerprint: d.device_fingerprint,
        isActive: Boolean(d.is_active) && !d.revoked_at,
        registeredAt: d.registered_at,
        lastSeenAt: d.last_seen_at,
        revokedAt: d.revoked_at ?? null,
        replacedByDeviceId: d.replaced_by_device_id ?? null,
        reenrollmentRequired: Boolean(d.reenrollment_required),
      })),
      classrooms,
      enrolledStudents,
      sessions: sessions.map((s) => ({
        id: s.id,
        schoolId: s.school_id,
        classroomId: s.classroom_id,
        classroomName: s.classroom_name,
        teacherId: s.teacher_id,
        teacherName: s.teacher_name,
        teacherDeviceId: s.teacher_device_id,
        teacherDeviceLabel: s.teacher_device_label,
        scheduleTitle: s.schedule_title,
        roomCode: s.room_code,
        bleServiceUuid: s.ble_service_uuid,
        beaconToken: s.beacon_token,
        fallbackCode: s.fallback_code,
        rssiThreshold: s.rssi_threshold,
        verificationWindowMins: s.verification_window_mins,
        status: s.status === 'open' && Date.parse(s.expires_at) < Date.now() ? 'closed' : s.status,
        startedAt: s.started_at,
        expiresAt: s.expires_at,
        closedAt: s.closed_at,
        verifiedCount: Number(s.verified_count ?? 0),
      })),
      attendance: attendance.map((a) => ({
        id: a.id,
        sessionId: a.session_id,
        studentId: a.student_id,
        studentName: a.student_name,
        classroomId: a.classroom_id,
        classroomName: a.classroom_name,
        teacherId: a.teacher_id,
        verificationMethod: a.verification_method,
        verificationStatus: a.verification_status,
        rssiDbm: a.rssi_dbm,
        signalQuality: a.signal_quality,
        deviceNote: a.device_note,
        hardwareAttested: Boolean(a.hardware_attested),
        verifiedAt: a.verified_at,
        correctedBy: a.corrected_by,
        correctionReason: a.correction_reason,
        correctedAt: a.corrected_at,
      })),
    });
  });

  router.post('/api/proximity/teacher/devices', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { deviceLabel, bleIdentifier } = req.body ?? {};
    if (typeof deviceLabel !== 'string' || deviceLabel.trim().length < 3) {
      res.status(400).json({ error: 'Device label (min 3 characters) is required.' });
      return;
    }
    const id = `tdev-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const cleanBle =
      typeof bleIdentifier === 'string' && bleIdentifier.trim().length >= 4
        ? bleIdentifier.trim().slice(0, 48)
        : `BYB-BLE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${req.user!.sub}|${cleanBle}|${now}`)
      .digest('hex')
      .slice(0, 24);
    const secretHmac = crypto.randomBytes(32).toString('hex');

    db.prepare(
      `INSERT INTO teacher_devices (id, teacher_id, school_id, device_label, ble_identifier, device_fingerprint, secret_hmac, is_active, registered_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(id, req.user!.sub, req.user!.schoolId, deviceLabel.trim().slice(0, 80), cleanBle, fingerprint, secretHmac, now, now);

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'TEACHER_DEVICE_REGISTERED',
      resourceType: 'teacher_device',
      resourceId: id,
      resultSummary: `${deviceLabel.trim().slice(0, 60)} (${cleanBle})`,
    });

    res.status(201).json({ ok: true, id, bleIdentifier: cleanBle, deviceFingerprint: fingerprint });
  });

  router.post('/api/proximity/sessions', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { classroomId, teacherDeviceId, scheduleTitle, rssiThreshold, verificationWindowMins } = req.body ?? {};
    const cls = db
      .prepare('SELECT * FROM classrooms WHERE id = ? AND school_id = ?')
      .get(classroomId, req.user!.schoolId) as any;
    if (!cls) {
      res.status(404).json({ error: 'Authorized classroom not found in your school.' });
      return;
    }
    if (req.user!.role === 'teacher' && cls.teacher_id !== req.user!.sub) {
      res.status(403).json({ error: 'Teachers can only open proximity sessions for their own assigned classrooms.' });
      return;
    }
    const device = db
      .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ? AND is_active = 1 AND revoked_at IS NULL AND COALESCE(reenrollment_required, 0) = 0')
      .get(teacherDeviceId, req.user!.schoolId) as any;
    if (!device || (req.user!.role === 'teacher' && device.teacher_id !== req.user!.sub)) {
      res.status(400).json({ error: 'An active, non-revoked, enrolled registered teacher device is required to open a proximity session.' });
      return;
    }

    const cfg = db.prepare('SELECT * FROM school_proximity_config WHERE school_id = ?').get(req.user!.schoolId) as any;
    const safeRssi = Math.max(-95, Math.min(-40, Number(rssiThreshold ?? cfg?.default_rssi_threshold ?? -72)));
    const safeWindow = Math.max(3, Math.min(60, Number(verificationWindowMins ?? cfg?.default_window_mins ?? 15)));
    const id = `psess-${crypto.randomUUID().slice(0, 10)}`;
    const nowMs = Date.now();
    const startedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + safeWindow * 60000).toISOString();
    const bleServiceUuid = BYB_BLE_SERVICE_UUID;
    const beaconToken = crypto.randomBytes(16).toString('hex');
    const fallbackCode = generateFallbackCode();

    db.prepare(
      `INSERT INTO proximity_sessions (id, school_id, classroom_id, teacher_id, teacher_device_id, schedule_title, room_code, ble_service_uuid, beacon_token, fallback_code, rssi_threshold, verification_window_mins, status, started_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(
      id,
      req.user!.schoolId,
      cls.id,
      req.user!.sub,
      device.id,
      typeof scheduleTitle === 'string' && scheduleTitle.trim() ? scheduleTitle.trim().slice(0, 100) : cls.name,
      cls.room_code,
      bleServiceUuid,
      beaconToken,
      fallbackCode,
      safeRssi,
      safeWindow,
      startedAt,
      expiresAt
    );

    db.prepare('UPDATE teacher_devices SET last_seen_at = ? WHERE id = ?').run(startedAt, device.id);

    const signedPacket = buildSignedBeaconPacket({
      sessionId: id,
      schoolId: req.user!.schoolId,
      classroomId: cls.id,
      teacherDeviceId: device.id,
      roomCode: cls.room_code,
      beaconToken,
      teacherDeviceSecret: device.secret_hmac,
      expiresAt,
      issuedAt: startedAt,
      serviceUuid: bleServiceUuid,
    });

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'PROXIMITY_SESSION_OPENED',
      resourceType: 'proximity_session',
      resourceId: id,
      resultSummary: `${cls.name} (${cls.room_code}) · Device ${device.id} · RSSI>=${safeRssi} dBm · Window ${safeWindow}m`,
    });

    res.status(201).json({
      ok: true,
      session: {
        id,
        classroomId: cls.id,
        classroomName: cls.name,
        roomCode: cls.room_code,
        teacherDeviceId: device.id,
        bleServiceUuid,
        beaconToken,
        fallbackCode,
        rssiThreshold: safeRssi,
        verificationWindowMins: safeWindow,
        startedAt,
        expiresAt,
      },
      signedPacket,
    });
  });

  // Dedicated Teacher BLE Service endpoints: GATT spec, heartbeat, revoke/replace device, beacon rotation
  router.get('/api/proximity/ble-spec', requireAuth, (req: AuthedRequest, res) => {
    res.json(getTeacherBleSpec(req.user!.schoolId));
  });

  router.post('/api/proximity/teacher/devices/:id/heartbeat', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const out = recordTeacherDeviceHeartbeat({
      deviceId: String(req.params.id || ''),
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  router.post('/api/proximity/teacher/devices/:id/revoke', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { reason = 'Revoked by authorized teacher/admin' } = req.body ?? {};
    if (typeof reason !== 'string' || reason.trim().length < 4) {
      res.status(400).json({ error: 'An auditable reason (min 4 characters) is required to revoke a teacher device.' });
      return;
    }
    const out = revokeTeacherDevice({
      deviceId: String(req.params.id || ''),
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      reason,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  router.post('/api/proximity/teacher/devices/:id/replace', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { newDeviceLabel, newBleIdentifier, reason = 'Device replaced by authorized teacher/admin' } = req.body ?? {};
    if (typeof reason !== 'string' || reason.trim().length < 4) {
      res.status(400).json({ error: 'An auditable reason (min 4 characters) is required to replace a teacher device.' });
      return;
    }
    const out = replaceTeacherDevice({
      oldDeviceId: String(req.params.id || ''),
      newDeviceLabel: String(newDeviceLabel ?? ''),
      newBleIdentifier: typeof newBleIdentifier === 'string' ? newBleIdentifier : undefined,
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      reason,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.status(201).json(out);
  });

  router.post('/api/proximity/teacher/devices/:id/reenroll-token', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { reason = 'Security credential rotation requires device re-enrollment', ttlMinutes } = req.body ?? {};
    const out = issueTeacherDeviceReenrollToken({
      deviceId: String(req.params.id || ''),
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      reason: String(reason ?? ''),
      ttlMinutes: typeof ttlMinutes === 'number' ? ttlMinutes : undefined,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.status(201).json(out);
  });

  router.post('/api/proximity/teacher/devices/reenroll/complete', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { reenrollToken, newDeviceLabel, newBleIdentifier } = req.body ?? {};
    const out = completeTeacherDeviceReenrollment({
      reenrollToken: String(reenrollToken ?? ''),
      newDeviceLabel: typeof newDeviceLabel === 'string' ? newDeviceLabel : undefined,
      newBleIdentifier: typeof newBleIdentifier === 'string' ? newBleIdentifier : undefined,
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.status(201).json(out);
  });

  router.post('/api/proximity/sessions/:id/rotate-beacon', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const out = rotateProximitySessionBeacon({
      sessionId: String(req.params.id || ''),
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
    });
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json(out);
  });

  router.post('/api/proximity/sessions/:id/close', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const sess = db
      .prepare('SELECT * FROM proximity_sessions WHERE id = ? AND school_id = ?')
      .get(req.params.id, req.user!.schoolId) as any;
    if (!sess) {
      res.status(404).json({ error: 'Proximity session not found.' });
      return;
    }
    if (req.user!.role === 'teacher' && sess.teacher_id !== req.user!.sub) {
      res.status(403).json({ error: 'You can only close your own classroom attendance sessions.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare("UPDATE proximity_sessions SET status = 'closed', closed_at = ? WHERE id = ?").run(now, sess.id);
    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'PROXIMITY_SESSION_CLOSED',
      resourceType: 'proximity_session',
      resourceId: sess.id,
      resultSummary: 'Closed by teacher/admin',
    });
    res.json({ ok: true, closedAt: now });
  });

  router.get('/api/proximity/student/sessions', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    // SECURITY: NEVER select or return beacon_token, fallback_code, or secret_hmac to student-facing endpoints!
    const sessions = db
      .prepare(
        `SELECT ps.id, ps.school_id, ps.classroom_id, ps.teacher_id, ps.teacher_device_id, ps.schedule_title, ps.room_code,
                ps.ble_service_uuid, ps.rssi_threshold, ps.verification_window_mins, ps.status, ps.started_at, ps.expires_at, ps.closed_at,
                c.name as classroom_name, u.display_name as teacher_name, td.device_label as teacher_device_label, td.ble_identifier,
                td.is_active as device_active, td.revoked_at as device_revoked_at
         FROM proximity_sessions ps
         JOIN enrollments e ON e.classroom_id = ps.classroom_id AND e.student_id = ?
         JOIN classrooms c ON c.id = ps.classroom_id
         JOIN users u ON u.id = ps.teacher_id
         JOIN teacher_devices td ON td.id = ps.teacher_device_id
         WHERE ps.school_id = ?
         ORDER BY ps.started_at DESC LIMIT 12`
      )
      .all(sid, schoolId) as any[];

    const myRecords = db
      .prepare(
        `SELECT pa.*, c.name as classroom_name FROM proximity_attendance pa
         JOIN classrooms c ON c.id = pa.classroom_id
         WHERE pa.student_id = ? ORDER BY pa.verified_at DESC LIMIT 20`
      )
      .all(sid) as any[];
    const bySession = new Map(myRecords.map((r) => [r.session_id, r]));

    res.json({
      sessions: sessions.map((s) => {
        const rec = bySession.get(s.id) || null;
        const isExpired = Date.parse(s.expires_at) < Date.now();
        const deviceUsable = Boolean(s.device_active) && !s.device_revoked_at;
        return {
          id: s.id,
          schoolId: s.school_id,
          classroomId: s.classroom_id,
          classroomName: s.classroom_name,
          teacherId: s.teacher_id,
          teacherName: s.teacher_name,
          teacherDeviceId: s.teacher_device_id,
          teacherDeviceLabel: s.teacher_device_label,
          bleIdentifier: s.ble_identifier,
          scheduleTitle: s.schedule_title,
          roomCode: s.room_code,
          bleServiceUuid: s.ble_service_uuid,
          rssiThreshold: s.rssi_threshold,
          verificationWindowMins: s.verification_window_mins,
          status: s.status === 'open' && !isExpired && deviceUsable ? 'open' : 'closed',
          startedAt: s.started_at,
          expiresAt: s.expires_at,
          closedAt: s.closed_at,
          studentVerified: Boolean(rec),
          studentRecord: rec
            ? {
                id: rec.id,
                sessionId: rec.session_id,
                studentId: rec.student_id,
                classroomId: rec.classroom_id,
                classroomName: rec.classroom_name,
                teacherId: rec.teacher_id,
                verificationMethod: rec.verification_method,
                verificationStatus: rec.verification_status,
                rssiDbm: rec.rssi_dbm,
                signalQuality: rec.signal_quality,
                deviceNote: rec.device_note,
                hardwareAttested: Boolean(rec.hardware_attested),
                verifiedAt: rec.verified_at,
                correctedBy: rec.corrected_by,
                correctionReason: rec.correction_reason,
                correctedAt: rec.corrected_at,
              }
            : null,
        };
      }),
      myHistory: myRecords.map((rec) => ({
        id: rec.id,
        sessionId: rec.session_id,
        studentId: rec.student_id,
        classroomId: rec.classroom_id,
        classroomName: rec.classroom_name,
        teacherId: rec.teacher_id,
        verificationMethod: rec.verification_method,
        verificationStatus: rec.verification_status,
        rssiDbm: rec.rssi_dbm,
        signalQuality: rec.signal_quality,
        deviceNote: rec.device_note,
        hardwareAttested: Boolean(rec.hardware_attested),
        verifiedAt: rec.verified_at,
        correctedBy: rec.corrected_by,
        correctionReason: rec.correction_reason,
        correctedAt: rec.corrected_at,
      })),
    });
  });

  router.post('/api/proximity/sessions/:id/checkin', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { method, signedPacket, studentProofSignature, nonce, rssiDbm, fallbackCode, deviceNote } = req.body ?? {};

    const sess = db
      .prepare('SELECT * FROM proximity_sessions WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!sess) {
      res.status(404).json({ error: 'Authorized classroom attendance session not found.' });
      return;
    }

    // Check enrollment strictly
    const enrolled = db
      .prepare('SELECT 1 FROM enrollments WHERE classroom_id = ? AND student_id = ?')
      .get(sess.classroom_id, sid);
    if (!enrolled) {
      appendTamperEvidentAudit({
        actorId: sid,
        actorRole: 'student',
        schoolId,
        action: 'PROXIMITY_CHECKIN_REJECTED_UNENROLLED',
        resourceType: 'proximity_session',
        resourceId: sess.id,
        resultSummary: `Blocked unenrolled student ${sid} for classroom ${sess.classroom_id}`,
      });
      res.status(403).json({ error: 'You are not enrolled in this classroom session.' });
      return;
    }

    // Prevent attendance outside active authorized session window
    if (sess.status !== 'open' || Date.parse(sess.expires_at) <= Date.now()) {
      res.status(400).json({ error: 'Attendance window is closed or expired. Ask your teacher for an authorized correction.' });
      return;
    }

    // Replay protection via unique cryptographic nonce
    if (typeof nonce !== 'string' || nonce.trim().length < 8) {
      res.status(400).json({ error: 'A unique verification nonce (min 8 chars) is required to prevent replayed signals.' });
      return;
    }
    const cleanNonce = nonce.trim();
    const nonceHash = hashProximityNonce(sess.id, sid, cleanNonce);
    const replayed = db.prepare('SELECT 1 FROM proximity_nonces WHERE nonce_hash = ?').get(nonceHash);
    if (replayed) {
      appendTamperEvidentAudit({
        actorId: sid,
        actorRole: 'student',
        schoolId,
        action: 'PROXIMITY_REPLAY_BLOCKED',
        resourceType: 'proximity_session',
        resourceId: sess.id,
        resultSummary: 'Blocked replayed proximity verification nonce',
      });
      res.status(409).json({ error: 'Replay detected: this proximity verification signal was already used.' });
      return;
    }

    // Prevent duplicate attendance per session
    const dup = db
      .prepare('SELECT id FROM proximity_attendance WHERE session_id = ? AND student_id = ?')
      .get(sess.id, sid);
    if (dup) {
      res.status(409).json({ error: 'Attendance has already been recorded for this classroom session.' });
      return;
    }

    const now = new Date().toISOString();
    let verificationMethod: 'ble_proximity' | 'teacher_approved_code';
    let verificationStatus: 'verified' | 'needs_teacher_review' = 'needs_teacher_review';
    let signalQuality: string | null = null;
    let safeRssi: number | null = null;
    let hardwareAttested = false;
    let verifiedTeacherDeviceId: string | null = sess.teacher_device_id;
    let responseMessage = '';

    if (method === 'ble_proximity') {
      const verification = verifySignedBleAttendanceProof({
        sessionRow: sess,
        studentId: sid,
        schoolId,
        nonce: cleanNonce,
        signedPacket,
        studentProofSignature,
        rssiDbm,
      });

      if (!verification.ok) {
        appendTamperEvidentAudit({
          actorId: sid,
          actorRole: 'student',
          schoolId,
          action: 'PROXIMITY_BLE_PROOF_REJECTED',
          resourceType: 'proximity_session',
          resourceId: sess.id,
          reason: verification.reasonCode,
          resultSummary: verification.error,
        });
        res.status(verification.status).json({ error: verification.error, code: verification.reasonCode });
        return;
      }

      verificationMethod = 'ble_proximity';
      verifiedTeacherDeviceId = verification.teacherDeviceId;
      hardwareAttested = verification.hardwareAttested;
      safeRssi = verification.safeRssi;
      verificationStatus = verification.verificationStatus;
      signalQuality = verification.signalQuality;
      responseMessage =
        verificationStatus === 'verified'
          ? 'Classroom presence cryptographically verified via registered teacher BLE hardware! No GPS tracking was used.'
          : `${verification.explanation} Attendance is recorded as pending teacher confirmation (client-submitted RSSI is never accepted as independent proof of physical presence).`;
    } else if (method === 'teacher_approved_code') {
      // Ensure the teacher device bound to this session has not been revoked
      const dev = db
        .prepare('SELECT is_active, revoked_at, COALESCE(reenrollment_required, 0) as reenrollment_required FROM teacher_devices WHERE id = ? AND school_id = ?')
        .get(sess.teacher_device_id, schoolId) as { is_active: number; revoked_at: string | null; reenrollment_required: number } | undefined;
      if (!dev || !dev.is_active || dev.revoked_at || dev.reenrollment_required) {
        res.status(403).json({ error: 'This session reference device has been revoked or requires security re-enrollment. Ask your teacher to open a new session.' });
        return;
      }

      const provided = typeof fallbackCode === 'string' ? fallbackCode.trim().toUpperCase() : '';
      const expected = String(sess.fallback_code || '').toUpperCase();
      const pBuf = Buffer.from(provided);
      const eBuf = Buffer.from(expected);
      if (pBuf.length === 0 || pBuf.length !== eBuf.length || !crypto.timingSafeEqual(pBuf, eBuf)) {
        res.status(403).json({ error: 'Teacher-approved classroom verification code does not match.' });
        return;
      }
      verificationMethod = 'teacher_approved_code';
      signalQuality = 'teacher_code_verified';
      verificationStatus = 'verified';
      hardwareAttested = false;
      responseMessage = 'Classroom presence verified via teacher-approved classroom code! No GPS tracking was used.';
    } else {
      res.status(400).json({ error: 'Unsupported verification method. Use ble_proximity or teacher_approved_code.' });
      return;
    }

    const recId = `patt-${crypto.randomUUID().slice(0, 10)}`;
    try {
      const tx = db.transaction(() => {
        db.prepare('INSERT INTO proximity_nonces (nonce_hash, session_id, student_id, used_at) VALUES (?, ?, ?, ?)').run(
          nonceHash,
          sess.id,
          sid,
          now
        );
        db.prepare(
          `INSERT INTO proximity_attendance (id, session_id, student_id, school_id, classroom_id, teacher_id, teacher_device_id, verification_method, verification_status, rssi_dbm, signal_quality, hardware_attested, nonce_hash, device_note, verified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          recId,
          sess.id,
          sid,
          schoolId,
          sess.classroom_id,
          sess.teacher_id,
          verifiedTeacherDeviceId,
          verificationMethod,
          verificationStatus,
          safeRssi,
          signalQuality,
          hardwareAttested ? 1 : 0,
          nonceHash,
          typeof deviceNote === 'string' ? deviceNote.trim().slice(0, 180) : null,
          now
        );
      });
      tx();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('proximity_nonces')) {
        appendTamperEvidentAudit({
          actorId: sid,
          actorRole: 'student',
          schoolId,
          action: 'PROXIMITY_REPLAY_BLOCKED',
          resourceType: 'proximity_session',
          resourceId: sess.id,
          resultSummary: 'Transaction constraint blocked replayed nonce',
        });
        res.status(409).json({ error: 'Replay detected: this proximity verification signal was already used.' });
        return;
      }
      if (msg.includes('UNIQUE') || msg.includes('proximity_attendance')) {
        res.status(409).json({ error: 'Attendance has already been recorded for this classroom session.' });
        return;
      }
      throw err;
    }

    // Non-punitive XP award ONLY for verified classroom presence (never for unverified/needs_teacher_review!)
    if (verificationStatus === 'verified') {
      awardStudentXp(sid, 10);
      evaluateAndSyncStudentBadges(sid);
    }

    // Notify guardians who opted into attendance notifications
    const guardians = db
      .prepare(
        `SELECT gr.guardian_id FROM guardian_relationships gr
         LEFT JOIN guardian_location_settings gls ON gls.guardian_id = gr.guardian_id AND gls.student_id = gr.student_id
         WHERE gr.student_id = ? AND gr.consent_verified = 1 AND COALESCE(gls.notify_on_attendance, 1) = 1`
      )
      .all(sid) as Array<{ guardian_id: string }>;
    for (const g of guardians) {
      db.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
         VALUES (?, ?, 'attendance', 'Classroom Attendance Recorded', ?, 'parent-portal', 0, ?)`
      ).run(
        `notif-${crypto.randomUUID().slice(0, 8)}`,
        g.guardian_id,
        `${sess.schedule_title} (${sess.room_code}) · Status: ${verificationStatus === 'verified' ? 'Verified' : 'Pending Teacher Review'} via ${verificationMethod === 'ble_proximity' ? 'Classroom Proximity' : 'Teacher-Approved Code'}.`,
        now
      );
    }

    appendTamperEvidentAudit({
      actorId: sid,
      actorRole: 'student',
      schoolId,
      action: 'PROXIMITY_ATTENDANCE_RECORDED',
      resourceType: 'proximity_attendance',
      resourceId: recId,
      resultSummary: `${verificationMethod} -> ${verificationStatus} (hardwareAttested=${hardwareAttested}, RSSI=${safeRssi ?? 'N/A'})`,
    });

    res.status(201).json({
      ok: true,
      id: recId,
      verificationMethod,
      verificationStatus,
      hardwareAttested,
      verifiedAt: now,
      message: responseMessage,
    });
  });

  router.patch('/api/proximity/attendance/:id/correct', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { verificationStatus, reason } = req.body ?? {};
    const validStatuses = ['verified', 'corrected', 'excused'];
    if (!validStatuses.includes(verificationStatus)) {
      res.status(400).json({ error: 'Valid verificationStatus (verified, corrected, or excused) is required.' });
      return;
    }
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'An auditable justification reason (min 5 characters) is required for attendance corrections.' });
      return;
    }
    const row = db
      .prepare('SELECT * FROM proximity_attendance WHERE id = ? AND school_id = ?')
      .get(req.params.id, req.user!.schoolId) as any;
    if (!row) {
      res.status(404).json({ error: 'Attendance record not found in your school.' });
      return;
    }
    if (req.user!.role === 'teacher' && row.teacher_id !== req.user!.sub) {
      res.status(403).json({ error: 'Teachers can only modify attendance records for their own classes.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE proximity_attendance
       SET verification_status = ?, corrected_by = ?, correction_reason = ?, corrected_at = ?
       WHERE id = ?`
    ).run(verificationStatus, req.user!.sub, reason.trim().slice(0, 300), now, row.id);

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'PROXIMITY_ATTENDANCE_CORRECTED',
      resourceType: 'proximity_attendance',
      resourceId: row.id,
      reason: reason.trim().slice(0, 300),
      resultSummary: `Changed ${row.verification_status} -> ${verificationStatus} (non-punitive)`,
    });

    res.json({ ok: true, verificationStatus, correctedAt: now });
  });

  router.post('/api/proximity/sessions/:id/manual-mark', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const { studentId, verificationStatus = 'verified', reason } = req.body ?? {};
    if (typeof studentId !== 'string' || typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'Student ID and auditable reason (min 5 characters) are required.' });
      return;
    }
    const sess = db
      .prepare('SELECT * FROM proximity_sessions WHERE id = ? AND school_id = ?')
      .get(req.params.id, req.user!.schoolId) as any;
    if (!sess) {
      res.status(404).json({ error: 'Proximity session not found.' });
      return;
    }
    const enrolled = db
      .prepare('SELECT 1 FROM enrollments WHERE classroom_id = ? AND student_id = ?')
      .get(sess.classroom_id, studentId);
    if (!enrolled) {
      res.status(400).json({ error: 'Student is not enrolled in this classroom.' });
      return;
    }
    const safeStatus = verificationStatus === 'excused' ? 'excused' : 'verified';
    const id = `patt-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    try {
      db.prepare(
        `INSERT INTO proximity_attendance (id, session_id, student_id, school_id, classroom_id, teacher_id, verification_method, verification_status, signal_quality, device_note, verified_at, corrected_by, correction_reason, corrected_at)
         VALUES (?, ?, ?, ?, ?, ?, 'teacher_manual', ?, 'teacher_visual_confirmation', ?, ?, ?, ?, ?)`
      ).run(
        id,
        sess.id,
        studentId,
        req.user!.schoolId,
        sess.classroom_id,
        sess.teacher_id,
        safeStatus,
        'Recorded via teacher-approved manual verification (no BLE device required).',
        now,
        req.user!.sub,
        reason.trim().slice(0, 300),
        now
      );
    } catch {
      res.status(409).json({ error: 'Attendance record already exists for this student in this session.' });
      return;
    }

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      schoolId: req.user!.schoolId,
      action: 'PROXIMITY_MANUAL_ATTENDANCE',
      resourceType: 'proximity_attendance',
      resourceId: id,
      reason: reason.trim().slice(0, 300),
      resultSummary: `Marked ${safeStatus} for ${studentId}`,
    });

    res.status(201).json({ ok: true, id, verificationStatus: safeStatus });
  });

  /* ============================================================================
   * 6. PARENT & GUARDIAN GPS VISIBILITY (CONSENT + AES-256-GCM + AUDIT)
   * ========================================================================== */
  router.get('/api/location/parent/children', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    purgeExpiredLocationRecords();

    const links = db
      .prepare(
        `SELECT gr.id as rel_id, gr.student_id, u.display_name as student_name, sp.grade,
                gls.id as gls_id, gls.location_sharing_enabled, gls.child_notified_at, gls.consent_granted_at,
                gls.retention_hours, gls.notify_on_emergency, gls.notify_on_attendance, gls.updated_at
         FROM guardian_relationships gr
         JOIN users u ON u.id = gr.student_id
         LEFT JOIN student_profiles sp ON sp.student_id = gr.student_id
         LEFT JOIN guardian_location_settings gls ON gls.guardian_id = gr.guardian_id AND gls.student_id = gr.student_id
         WHERE gr.guardian_id = ? AND gr.consent_verified = 1`
      )
      .all(gid) as any[];

    const children = links.map((l) => {
      const sharingEnabled = Boolean(l.location_sharing_enabled);
      const location = buildChildLocationSnapshot(l.student_id, l.student_name, sharingEnabled);

      // Log every authorized parent location access in tamper-evident audit chain
      appendTamperEvidentAudit({
        actorId: gid,
        actorRole: 'parent',
        schoolId: req.user!.schoolId,
        action: 'PARENT_LOCATION_VIEWED',
        resourceType: 'device_location',
        resourceId: l.student_id,
        reason: 'Verified guardian portal location check',
        resultSummary: `status=${location.status}, sharingEnabled=${sharingEnabled}`,
      });

      const recentAccessLogs = db
        .prepare(
          `SELECT seq, id, actor_role, action, reason, result_summary, created_at
           FROM tamper_evident_audit
           WHERE resource_id = ? AND resource_type IN ('device_location','emergency_location')
           ORDER BY seq DESC LIMIT 10`
        )
        .all(l.student_id);

      const recentProximityAttendance = db
        .prepare(
          `SELECT pa.id, pa.verification_method, pa.verification_status, pa.verified_at, pa.correction_reason, c.name as classroom_name, c.room_code
           FROM proximity_attendance pa
           JOIN classrooms c ON c.id = pa.classroom_id
           WHERE pa.student_id = ?
           ORDER BY pa.verified_at DESC LIMIT 8`
        )
        .all(l.student_id);

      const deviceTelemetry = getLatestChildDeviceTelemetry(l.student_id);
      const consentLedger = listConsentLedger(l.student_id, gid);
      const safeZones = listGuardianSafeZones(gid, l.student_id, {
        latitude: location.latitude,
        longitude: location.longitude,
      });

      return {
        studentId: l.student_id,
        studentName: l.student_name,
        grade: l.grade,
        settings: {
          id: l.gls_id || `gls-${gid}-${l.student_id}`,
          guardianId: gid,
          studentId: l.student_id,
          locationSharingEnabled: sharingEnabled,
          childNotifiedAt: l.child_notified_at ?? null,
          consentGrantedAt: l.consent_granted_at ?? null,
          retentionHours: Number(l.retention_hours ?? 24),
          notifyOnEmergency: l.notify_on_emergency !== undefined ? Boolean(l.notify_on_emergency) : true,
          notifyOnAttendance: l.notify_on_attendance !== undefined ? Boolean(l.notify_on_attendance) : true,
          updatedAt: l.updated_at ?? new Date().toISOString(),
        },
        location,
        deviceTelemetry,
        consentLedger,
        safeZones,
        recentAccessLogs,
        recentProximityAttendance,
      };
    });

    res.json({ children, schemaSummary: getGpsSchemaSummary(req.user!.schoolId) });
  });

  router.put('/api/location/parent/settings/:studentId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const studentId = String(req.params.studentId || '').trim();
    const link = db
      .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
      .get(gid, studentId);
    if (!link) {
      appendTamperEvidentAudit({
        actorId: gid,
        actorRole: 'parent',
        schoolId: req.user!.schoolId,
        action: 'UNAUTHORIZED_LOCATION_SETTINGS_BLOCKED',
        resourceType: 'device_location',
        resourceId: studentId,
        resultSummary: 'Blocked: unlinked child account',
      });
      res.status(403).json({ error: 'Not authorized: child is not linked to your verified guardian account.' });
      return;
    }

    const { locationSharingEnabled, retentionHours = 24, notifyOnEmergency = true, notifyOnAttendance = true } = req.body ?? {};
    const enableSharing = Boolean(locationSharingEnabled);

    // Enabling GPS visibility requires strong step-up authentication!
    if (enableSharing && !verifySensitiveStepUp(gid, req.body)) {
      res.status(401).json({
        error: 'Strong password confirmation (step-up authentication) is required to enable child GPS location sharing.',
        requiresStepUp: true,
      });
      return;
    }

    const safeRetention = Math.max(1, Math.min(168, Number(retentionHours) || 24));
    const now = new Date().toISOString();
    const id = `gls-${gid}-${studentId}`;

    const prevSetting = db
      .prepare('SELECT location_sharing_enabled, retention_hours FROM guardian_location_settings WHERE guardian_id = ? AND student_id = ?')
      .get(gid, studentId) as { location_sharing_enabled: number; retention_hours: number } | undefined;
    const wasEnabled = Boolean(prevSetting?.location_sharing_enabled);

    db.prepare(
      `INSERT INTO guardian_location_settings (id, guardian_id, student_id, location_sharing_enabled, child_notified_at, consent_granted_at, retention_hours, notify_on_emergency, notify_on_attendance, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guardian_id, student_id) DO UPDATE SET
         location_sharing_enabled = excluded.location_sharing_enabled,
         child_notified_at = excluded.child_notified_at,
         consent_granted_at = CASE WHEN excluded.location_sharing_enabled = 1 THEN excluded.consent_granted_at ELSE guardian_location_settings.consent_granted_at END,
         retention_hours = excluded.retention_hours,
         notify_on_emergency = excluded.notify_on_emergency,
         notify_on_attendance = excluded.notify_on_attendance,
         updated_at = excluded.updated_at`
    ).run(
      id,
      gid,
      studentId,
      enableSharing ? 1 : 0,
      now,
      enableSharing ? now : null,
      safeRetention,
      notifyOnEmergency ? 1 : 0,
      notifyOnAttendance ? 1 : 0,
      now
    );

    const ledgerAction: 'GRANTED' | 'REVOKED' | 'RETENTION_UPDATED' =
      wasEnabled && enableSharing ? 'RETENTION_UPDATED' : enableSharing ? 'GRANTED' : 'REVOKED';

    // Transparency: ALWAYS notify the child clearly in age-appropriate language — NEVER silently track!
    db.prepare(
      `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
       VALUES (?, ?, 'privacy', ?, ?, 'settings', 0, ?)`
    ).run(
      `notif-${crypto.randomUUID().slice(0, 8)}`,
      studentId,
      ledgerAction === 'RETENTION_UPDATED'
        ? 'Family Location Retention Updated'
        : enableSharing
        ? 'Family Location Safety Turned ON'
        : 'Family Location Safety Turned OFF',
      enableSharing
        ? `Your verified parent/guardian ${ledgerAction === 'RETENTION_UPDATED' ? 'updated' : 'enabled'} Family Location Safety (kept for ${safeRetention}h). Only your verified guardian can see your device location when your browser grants permission.`
        : 'Your parent/guardian turned Family Location Safety OFF. Your device will not share GPS coordinates.',
      now
    );

    recordConsentLedgerEvent({
      guardianId: gid,
      studentId,
      schoolId: req.user!.schoolId,
      action: ledgerAction,
      retentionHours: safeRetention,
      childNotifiedAt: now,
    });

    appendTamperEvidentAudit({
      actorId: gid,
      actorRole: 'parent',
      schoolId: req.user!.schoolId,
      action:
        ledgerAction === 'RETENTION_UPDATED'
          ? 'GUARDIAN_LOCATION_RETENTION_UPDATED'
          : enableSharing
          ? 'GUARDIAN_LOCATION_ENABLED'
          : 'GUARDIAN_LOCATION_DISABLED',
      resourceType: 'device_location',
      resourceId: studentId,
      reason: `Retention ${safeRetention}h; child notified`,
      resultSummary: `action=${ledgerAction}, location_sharing_enabled=${enableSharing}`,
    });

    res.json({
      ok: true,
      ledgerAction,
      locationSharingEnabled: enableSharing,
      retentionHours: safeRetention,
      childNotifiedAt: now,
    });
  });

  router.delete('/api/location/parent/history/:studentId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const studentId = String(req.params.studentId || '').trim();
    const link = db
      .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
      .get(gid, studentId);
    if (!link) {
      res.status(403).json({ error: 'Not authorized for this student account.' });
      return;
    }
    const info = db.prepare('DELETE FROM device_location_records WHERE student_id = ?').run(studentId);
    recordConsentLedgerEvent({
      guardianId: gid,
      studentId,
      schoolId: req.user!.schoolId,
      action: 'HISTORY_PURGED',
      retentionHours: 0,
      childNotifiedAt: null,
    });
    appendTamperEvidentAudit({
      actorId: gid,
      actorRole: 'parent',
      schoolId: req.user!.schoolId,
      action: 'GUARDIAN_LOCATION_HISTORY_PURGED',
      resourceType: 'device_location',
      resourceId: studentId,
      resultSummary: `Deleted ${info.changes} encrypted location record(s)`,
    });
    res.json({ ok: true, deletedCount: Number(info.changes || 0) });
  });

  // GPS Schema v6 endpoints: schema summary, student device telemetry, guardian encrypted safe zones & consent ledger
  router.get('/api/location/schema', requireAuth, (req: AuthedRequest, res) => {
    res.json(getGpsSchemaSummary(req.user!.schoolId));
  });

  router.post('/api/location/student/device-status', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const { deviceLabel = 'Student Web Browser', platform = 'Web', gpsPermissionState = 'unknown', bleCapable = false, batteryLevel = null } = req.body ?? {};
    const device = registerOrUpdateChildDevice({
      studentId: req.user!.sub,
      schoolId: req.user!.schoolId,
      deviceLabel: String(deviceLabel),
      platform: String(platform),
      gpsPermissionState,
      bleCapable: Boolean(bleCapable),
      batteryLevel: typeof batteryLevel === 'number' ? batteryLevel : null,
    });
    res.json({ ok: true, device });
  });

  router.get('/api/location/parent/consent-ledger/:studentId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const studentId = String(req.params.studentId || '').trim();
    const link = db
      .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
      .get(gid, studentId);
    if (!link) {
      res.status(403).json({ error: 'Not authorized for this student account.' });
      return;
    }
    res.json({ entries: listConsentLedger(studentId, gid) });
  });

  router.get('/api/location/parent/safe-zones/:studentId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const studentId = String(req.params.studentId || '').trim();
    const link = db
      .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
      .get(gid, studentId);
    if (!link) {
      res.status(403).json({ error: 'Not authorized for this student account.' });
      return;
    }
    res.json({ safeZones: listGuardianSafeZones(gid, studentId) });
  });

  router.post('/api/location/parent/safe-zones/:studentId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const studentId = String(req.params.studentId || '').trim();
    const link = db
      .prepare('SELECT id FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
      .get(gid, studentId);
    if (!link) {
      res.status(403).json({ error: 'Not authorized for this student account.' });
      return;
    }
    if (!verifySensitiveStepUp(gid, req.body)) {
      res.status(401).json({
        error: 'Strong password confirmation (step-up authentication) is required to configure private family safe zones.',
        requiresStepUp: true,
      });
      return;
    }
    const { zoneName, latitude, longitude, radiusMeters = 150, alertOnExit = false } = req.body ?? {};
    if (
      typeof zoneName !== 'string' ||
      zoneName.trim().length < 2 ||
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      res.status(400).json({ error: 'Valid zone name and GPS coordinates (latitude/longitude) are required.' });
      return;
    }
    const encStatus = getLocationEncryptionStatus();
    if (!encStatus.configured) {
      res.status(503).json({
        error: 'GPS safe zone storage is disabled (fail-closed): LOCATION_ENCRYPTION_KEY is missing or invalid on the server.',
      });
      return;
    }
    let zone;
    try {
      zone = createEncryptedSafeZone({
        guardianId: gid,
        studentId,
        zoneName: zoneName.trim(),
        latitude,
        longitude,
        radiusMeters: Number(radiusMeters) || 150,
        alertOnExit: Boolean(alertOnExit),
      });
    } catch (err) {
      if (err instanceof LocationEncryptionConfigError) {
        res.status(503).json({ error: err.message });
        return;
      }
      throw err;
    }
    appendTamperEvidentAudit({
      actorId: gid,
      actorRole: 'parent',
      schoolId: req.user!.schoolId,
      action: 'GUARDIAN_SAFE_ZONE_CREATED',
      resourceType: 'guardian_safe_zone',
      resourceId: zone.id,
      resultSummary: `Encrypted safe zone "${zone.zoneName}" (${zone.radiusMeters}m radius, key=${encStatus.activeKeyVersion})`,
    });
    res.status(201).json({ ok: true, zone });
  });

  router.delete('/api/location/parent/safe-zones/:zoneId', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
    const gid = req.user!.sub;
    const zoneId = String(req.params.zoneId || '').trim();
    const info = db
      .prepare('DELETE FROM guardian_safe_zones WHERE id = ? AND guardian_id = ?')
      .run(zoneId, gid);
    if (!info.changes) {
      res.status(404).json({ error: 'Safe zone not found for your guardian account.' });
      return;
    }
    appendTamperEvidentAudit({
      actorId: gid,
      actorRole: 'parent',
      schoolId: req.user!.schoolId,
      action: 'GUARDIAN_SAFE_ZONE_DELETED',
      resourceType: 'guardian_safe_zone',
      resourceId: zoneId,
      resultSummary: 'Removed private guardian safe zone',
    });
    res.json({ ok: true });
  });

  router.get('/api/location/student/status', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    res.json(getStudentLocationTransparency(req.user!.sub));
  });

  router.post('/api/location/student/checkin', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const enabledSetting = db
      .prepare(
        `SELECT gls.retention_hours FROM guardian_location_settings gls
         JOIN guardian_relationships gr ON gr.guardian_id = gls.guardian_id AND gr.student_id = gls.student_id
         WHERE gls.student_id = ? AND gr.consent_verified = 1 AND gls.location_sharing_enabled = 1
         ORDER BY gls.retention_hours DESC LIMIT 1`
      )
      .get(sid) as { retention_hours: number } | undefined;

    if (!enabledSetting) {
      res.status(403).json({
        error: 'Family Location Sharing is currently OFF. A verified parent/guardian must enable consent before this device can store GPS coordinates.',
      });
      return;
    }

    const { latitude, longitude, accuracyMeters, batteryLevel, sourceType = 'browser_geolocation' } = req.body ?? {};
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      res.status(400).json({ error: 'Valid GPS latitude (-90..90) and longitude (-180..180) from device geolocation are required.' });
      return;
    }

    const safeAccuracy = typeof accuracyMeters === 'number' && !Number.isNaN(accuracyMeters) && accuracyMeters >= 0 ? Math.round(accuracyMeters) : null;
    const safeBattery = typeof batteryLevel === 'number' && !Number.isNaN(batteryLevel) && batteryLevel >= 0 && batteryLevel <= 100 ? Math.round(batteryLevel) : null;
    const safeSource = sourceType === 'manual_device_checkin' ? 'manual_device_checkin' : 'browser_geolocation';

    const encStatus = getLocationEncryptionStatus();
    if (!encStatus.configured) {
      appendTamperEvidentAudit({
        actorId: sid,
        actorRole: 'student',
        schoolId,
        action: 'GPS_STORAGE_BLOCKED_UNCONFIGURED_KEY',
        resourceType: 'device_location',
        resourceId: sid,
        resultSummary: `Fail-closed: LOCATION_ENCRYPTION_KEY ${encStatus.source}`,
      });
      res.status(503).json({
        error: 'GPS location storage is disabled (fail-closed) because LOCATION_ENCRYPTION_KEY is missing or invalid on the server.',
      });
      return;
    }

    let encrypted;
    try {
      encrypted = encryptLocationPayload({ latitude, longitude });
    } catch (err) {
      if (err instanceof LocationEncryptionConfigError) {
        res.status(503).json({ error: err.message });
        return;
      }
      throw err;
    }

    const nowMs = Date.now();
    const capturedAt = new Date(nowMs).toISOString();
    const retentionHours = Number(enabledSetting.retention_hours || 24);
    const expiresAt = new Date(nowMs + retentionHours * 3600 * 1000).toISOString();
    const id = `loc-${crypto.randomUUID().slice(0, 10)}`;

    db.prepare(
      `INSERT INTO device_location_records (id, student_id, school_id, encrypted_payload, iv, auth_tag, key_version, accuracy_meters, battery_level, source_type, captured_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      sid,
      schoolId,
      encrypted.encryptedPayload,
      encrypted.iv,
      encrypted.authTag,
      encrypted.keyVersion,
      safeAccuracy,
      safeBattery,
      safeSource,
      capturedAt,
      expiresAt
    );

    registerOrUpdateChildDevice({
      studentId: sid,
      schoolId,
      deviceLabel: typeof req.body?.deviceLabel === 'string' && req.body.deviceLabel.trim() ? req.body.deviceLabel : 'Student Web Browser',
      platform: typeof req.body?.platform === 'string' && req.body.platform.trim() ? req.body.platform : 'Web',
      gpsPermissionState: 'granted',
      bleCapable: Boolean(req.body?.bleCapable),
      batteryLevel: safeBattery,
    });

    appendTamperEvidentAudit({
      actorId: sid,
      actorRole: 'student',
      schoolId,
      action: 'STUDENT_DEVICE_LOCATION_RECORDED',
      resourceType: 'device_location',
      resourceId: sid,
      resultSummary: `Encrypted AES-256-GCM fix stored (key=${encrypted.keyVersion}, accuracy=${safeAccuracy ?? 'N/A'}m, expires=${expiresAt.slice(0, 16)})`,
    });

    res.status(201).json({
      ok: true,
      id,
      keyVersion: encrypted.keyVersion,
      capturedAt,
      expiresAt,
      accuracyMeters: safeAccuracy,
    });
  });

  /* ============================================================================
   * 7. EMERGENCY CHILD LOCATION & RECOVERY (SEPARATE SAFEGUARDING WORKFLOW)
   * ========================================================================== */
  router.get('/api/emergency/incidents', requireAuth, requireRole('teacher', 'school', 'admin', 'parent'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const role = req.user!.role;
    const schoolId = req.user!.schoolId;

    if (role === 'parent') {
      const rows = db
        .prepare(
          `SELECT ei.*, su.display_name as student_name, ru.display_name as reported_by_name
           FROM emergency_incidents ei
           JOIN guardian_relationships gr ON gr.student_id = ei.student_id AND gr.guardian_id = ? AND gr.consent_verified = 1
           JOIN users su ON su.id = ei.student_id
           JOIN users ru ON ru.id = ei.reported_by_id
           ORDER BY ei.created_at DESC LIMIT 20`
        )
        .all(uid) as any[];
      res.json({ incidents: hydrateEmergencyIncidents(rows), myDesignation: null });
      return;
    }

    const rows = db
      .prepare(
        `SELECT ei.*, su.display_name as student_name, ru.display_name as reported_by_name
         FROM emergency_incidents ei
         JOIN users su ON su.id = ei.student_id
         JOIN users ru ON ru.id = ei.reported_by_id
         WHERE ei.school_id = ?
         ORDER BY ei.created_at DESC LIMIT 30`
      )
      .all(schoolId) as any[];

    const des = db
      .prepare('SELECT * FROM safeguarding_designations WHERE user_id = ? AND school_id = ? AND active = 1')
      .get(uid, schoolId) as any;

    res.json({
      incidents: hydrateEmergencyIncidents(rows),
      myDesignation: des
        ? {
            roleTitle: des.role_title,
            canActivateEmergency: Boolean(des.can_activate_emergency),
            canViewEmergencyGps: Boolean(des.can_view_emergency_gps),
          }
        : {
            roleTitle:
              role === 'admin' || role === 'school'
                ? 'School Administrator (Not Designated for Emergency Safeguarding)'
                : 'Classroom Staff (Not Designated for Emergency Safeguarding)',
            canActivateEmergency: false,
            canViewEmergencyGps: false,
          },
    });
  });

  router.post('/api/emergency/incidents', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const role = req.user!.role;
    const schoolId = req.user!.schoolId;
    const { studentId, reason, severity = 'HIGH' } = req.body ?? {};

    // 1. STRICT FAIL-CLOSED AUTHORIZATION: a role (teacher/admin) is NOT a safeguarding designation.
    // Must hold an active safeguarding_designations record with can_activate_emergency = 1 for this exact user AND school.
    const activationDesignation = db
      .prepare(
        `SELECT * FROM safeguarding_designations
         WHERE user_id = ? AND school_id = ? AND active = 1 AND can_activate_emergency = 1`
      )
      .get(uid, schoolId) as any;

    if (!activationDesignation) {
      appendTamperEvidentAudit({
        actorId: uid,
        actorRole: role,
        schoolId,
        action: 'UNAUTHORIZED_EMERGENCY_ACTIVATION_ATTEMPT',
        resourceType: 'emergency_incident',
        resourceId: typeof studentId === 'string' ? studentId.slice(0, 64) : null,
        reason: typeof reason === 'string' ? reason.trim().slice(0, 200) : 'Missing safeguarding designation',
        resultSummary: `BLOCKED: ${role} lacks active safeguarding_designations.can_activate_emergency=1 for school ${schoolId}`,
      });
      res.status(403).json({
        error:
          'Access denied (fail-closed): an active school safeguarding designation with emergency activation authorization (can_activate_emergency) is required. Teacher or administrator roles alone do not grant emergency activation authority.',
      });
      return;
    }

    if (typeof studentId !== 'string' || typeof reason !== 'string' || reason.trim().length < 8) {
      res.status(400).json({ error: 'Student selection and detailed reason (min 8 characters) are required to activate an emergency incident.' });
      return;
    }

    const student = db
      .prepare("SELECT id, display_name, school_id FROM users WHERE id = ? AND school_id = ? AND role = 'student' AND is_active = 1")
      .get(studentId, schoolId) as { id: string; display_name: string; school_id: string } | undefined;
    if (!student || student.school_id !== activationDesignation.school_id) {
      appendTamperEvidentAudit({
        actorId: uid,
        actorRole: role,
        schoolId,
        action: 'UNAUTHORIZED_EMERGENCY_ACTIVATION_ATTEMPT',
        resourceType: 'emergency_incident',
        resourceId: studentId.slice(0, 64),
        reason: reason.trim().slice(0, 200),
        resultSummary: `BLOCKED: target student not in authorized school ${schoolId}`,
      });
      res.status(403).json({ error: 'Student not found in your authorized school scope.' });
      return;
    }

    const reporter = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const cfg = db.prepare('SELECT emergency_access_expiry_mins FROM school_proximity_config WHERE school_id = ?').get(schoolId) as
      | { emergency_access_expiry_mins: number }
      | undefined;
    const expiryMins = Number(cfg?.emergency_access_expiry_mins ?? 60);
    const lastAtt = getLastConfirmedAttendance(student.id);
    const id = `emg-${crypto.randomUUID().slice(0, 10)}`;
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const accessExpiresAt = new Date(nowMs + expiryMins * 60000).toISOString();
    const safeSeverity = severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH';

    db.prepare(
      `INSERT INTO emergency_incidents (id, school_id, student_id, reported_by_id, reported_by_role, status, severity, reason, last_confirmed_classroom, last_verified_attendance_at, last_verified_method, emergency_services_advised, access_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      id,
      schoolId,
      student.id,
      uid,
      req.user!.role,
      safeSeverity,
      reason.trim().slice(0, 600),
      lastAtt.classroom,
      lastAtt.at,
      lastAtt.method,
      accessExpiresAt,
      now
    );

    seedEmergencyChecklist(id);

    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'INCIDENT_ACTIVATED', ?, ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      id,
      uid,
      reporter.display_name,
      req.user!.role,
      `Emergency unaccounted-child incident activated for ${student.display_name}. Last confirmed classroom: ${lastAtt.classroom || 'None recorded today'}. 5-stage safeguarding checklist initialized. Contact emergency services immediately if imminent danger is suspected.`,
      JSON.stringify({ severity: safeSeverity, accessExpiresAt }),
      now
    );

    // Notify ALL designated safeguarding personnel in the school
    const safeguardingStaff = db
      .prepare('SELECT user_id FROM safeguarding_designations WHERE school_id = ? AND active = 1')
      .all(schoolId) as Array<{ user_id: string }>;
    const notifiedIds = new Set<string>();
    for (const s of safeguardingStaff) {
      if (notifiedIds.has(s.user_id)) continue;
      notifiedIds.add(s.user_id);
      db.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
         VALUES (?, ?, 'emergency', 'URGENT: Unaccounted Child Incident', ?, 'admin-portal', 0, ?)`
      ).run(
        `notif-${crypto.randomUUID().slice(0, 8)}`,
        s.user_id,
        `${reporter.display_name} reported ${student.display_name} unaccounted for. Last confirmed: ${lastAtt.classroom || 'None'}.`,
        now
      );
    }

    // Notify verified parents/guardians
    const guardians = db
      .prepare(
        `SELECT gr.guardian_id FROM guardian_relationships gr
         WHERE gr.student_id = ? AND gr.consent_verified = 1`
      )
      .all(student.id) as Array<{ guardian_id: string }>;
    for (const g of guardians) {
      db.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
         VALUES (?, ?, 'emergency', 'School Emergency Safeguarding Notice', ?, 'parent-portal', 0, ?)`
      ).run(
        `notif-${crypto.randomUUID().slice(0, 8)}`,
        g.guardian_id,
        `School safeguarding staff activated an unaccounted-child response for ${student.display_name}. Please check Parent Portal and contact the school office or emergency services immediately if needed.`,
        now
      );
    }

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'EMERGENCY_INCIDENT_ACTIVATED',
      resourceType: 'emergency_incident',
      resourceId: id,
      reason: reason.trim().slice(0, 300),
      resultSummary: `Student=${student.id}; guardiansNotified=${guardians.length}; safeguardingNotified=${notifiedIds.size}`,
    });

    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'EMERGENCY_INCIDENT_ACTIVATED',
      resourceType: 'emergency_incident',
      resourceId: id,
    });

    res.status(201).json({
      ok: true,
      id,
      lastConfirmedClassroom: lastAtt.classroom,
      lastVerifiedAttendanceAt: lastAtt.at,
      accessExpiresAt,
      emergencyServicesReminder:
        'If immediate danger is suspected, contact local emergency services (e.g., 911) immediately. This application supports school coordination and does not replace emergency responders.',
    });
  });

  router.post('/api/emergency/incidents/:id/action', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { actionType = 'note', summary } = req.body ?? {};
    if (typeof summary !== 'string' || summary.trim().length < 4) {
      res.status(400).json({ error: 'Action summary (min 4 characters) is required.' });
      return;
    }
    const inc = db
      .prepare('SELECT * FROM emergency_incidents WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found.' });
      return;
    }
    if (inc.status === 'CLOSED') {
      res.status(400).json({ error: 'Incident is already closed.' });
      return;
    }
    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const actorLabel = actor?.display_name || req.user!.email;
    const now = new Date().toISOString();
    const isEscalate = actionType === 'escalate';

    if (isEscalate) {
      db.prepare("UPDATE emergency_incidents SET status = 'ESCALATED', severity = 'CRITICAL', escalated_at = ? WHERE id = ?").run(
        now,
        inc.id
      );
      const guardians = db
        .prepare('SELECT guardian_id FROM guardian_relationships WHERE student_id = ? AND consent_verified = 1')
        .all(inc.student_id) as Array<{ guardian_id: string }>;
      for (const g of guardians) {
        db.prepare(
          `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
           VALUES (?, ?, 'emergency', 'ESCALATED Emergency Safeguarding Alert', ?, 'parent-portal', 0, ?)`
        ).run(
          `notif-${crypto.randomUUID().slice(0, 8)}`,
          g.guardian_id,
          `Emergency incident escalated to CRITICAL safeguarding response: ${summary.trim().slice(0, 180)}`,
          now
        );
      }
    }

    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      inc.id,
      uid,
      actorLabel,
      req.user!.role,
      isEscalate ? 'ESCALATED' : 'RESPONSE_ACTION',
      summary.trim().slice(0, 500),
      now
    );

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: isEscalate ? 'EMERGENCY_INCIDENT_ESCALATED' : 'EMERGENCY_ACTION_LOGGED',
      resourceType: 'emergency_incident',
      resourceId: inc.id,
      reason: summary.trim().slice(0, 240),
      resultSummary: isEscalate ? 'ESCALATED (CRITICAL)' : 'Logged to timeline',
    });

    res.json({ ok: true, status: isEscalate ? 'ESCALATED' : inc.status });
  });

  // STRICT FAIL-CLOSED EMERGENCY LOCATION LOOKUP
  router.post('/api/emergency/incidents/:id/location-lookup', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const role = req.user!.role;
    const schoolId = req.user!.schoolId;
    const { reason } = req.body ?? {};

    const inc = db
      .prepare(
        `SELECT ei.*, u.display_name as student_name FROM emergency_incidents ei
         JOIN users u ON u.id = ei.student_id
         WHERE ei.id = ? AND ei.school_id = ?`
      )
      .get(req.params.id, schoolId) as any;

    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found in your school.' });
      return;
    }

    // 1. Check active incident & non-expired access window
    if (inc.status === 'CLOSED' || inc.status === 'RESOLVED' || Date.parse(inc.access_expires_at) < Date.now()) {
      appendTamperEvidentAudit({
        actorId: uid,
        actorRole: role,
        schoolId,
        action: 'EMERGENCY_LOCATION_LOOKUP_DENIED_EXPIRED',
        resourceType: 'emergency_location',
        resourceId: inc.student_id,
        reason: typeof reason === 'string' ? reason.slice(0, 200) : 'No reason provided',
        resultSummary: `DENIED: incident status=${inc.status}, expires=${inc.access_expires_at}`,
      });
      res.status(403).json({
        error: 'Emergency location access denied: incident is closed or temporary emergency access window has expired.',
      });
      return;
    }

    // 2. Check EXPLICIT safeguarding designation — NEVER allow unrestricted access merely for having role === 'admin' or 'teacher'!
    const designation = db
      .prepare(
        `SELECT * FROM safeguarding_designations
         WHERE user_id = ? AND school_id = ? AND active = 1 AND can_view_emergency_gps = 1`
      )
      .get(uid, schoolId) as any;

    if (!designation) {
      appendTamperEvidentAudit({
        actorId: uid,
        actorRole: role,
        schoolId,
        action: 'UNAUTHORIZED_EMERGENCY_LOCATION_ATTEMPT',
        resourceType: 'emergency_location',
        resourceId: inc.student_id,
        reason: typeof reason === 'string' ? reason.slice(0, 200) : 'Missing safeguarding designation',
        resultSummary: `BLOCKED: ${role} lacks explicit safeguarding_designations.can_view_emergency_gps=1`,
      });
      res.status(403).json({
        error:
          'Access denied (fail-closed): only explicitly designated safeguarding personnel with emergency GPS authorization may perform location lookups. Administrator or teacher roles alone do not grant unrestricted GPS access.',
      });
      return;
    }

    // 3. Require explicit justification + step-up authentication
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'A documented safeguarding justification (min 5 characters) is required for every emergency location lookup.' });
      return;
    }
    if (!verifySensitiveStepUp(uid, req.body)) {
      res.status(401).json({
        error: 'Strong password confirmation (step-up authentication) is required before accessing emergency child location information.',
        requiresStepUp: true,
      });
      return;
    }

    // 4. Fail closed if server GPS encryption key is missing/invalid before attempting retrieval
    const encStatus = getLocationEncryptionStatus();
    if (!encStatus.configured) {
      appendTamperEvidentAudit({
        actorId: uid,
        actorRole: role,
        schoolId,
        action: 'EMERGENCY_LOCATION_LOOKUP_BLOCKED_UNCONFIGURED_KEY',
        resourceType: 'emergency_location',
        resourceId: inc.student_id,
        reason: reason.trim().slice(0, 300),
        resultSummary: `Fail-closed: LOCATION_ENCRYPTION_KEY ${encStatus.source}`,
      });
      res.status(503).json({
        error: 'Emergency GPS retrieval is disabled (fail-closed) because LOCATION_ENCRYPTION_KEY is missing or invalid on the server.',
      });
      return;
    }

    // 5. Perform honest lookup — NEVER fabricate coordinates or bypass device permissions!
    const sharingRow = db
      .prepare(
        `SELECT 1 FROM guardian_location_settings gls
         JOIN guardian_relationships gr ON gr.guardian_id = gls.guardian_id AND gr.student_id = gls.student_id
         WHERE gls.student_id = ? AND gr.consent_verified = 1 AND gls.location_sharing_enabled = 1 LIMIT 1`
      )
      .get(inc.student_id);

    const snapshot = buildChildLocationSnapshot(inc.student_id, inc.student_name, Boolean(sharingRow));
    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const actorLabel = actor?.display_name || req.user!.email;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'EMERGENCY_LOCATION_LOOKUP', ?, ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      inc.id,
      uid,
      actorLabel,
      designation.role_title,
      `Designated safeguarding lookup (${snapshot.status}) · Justification: ${reason.trim().slice(0, 160)}`,
      JSON.stringify({
        status: snapshot.status,
        capturedAt: snapshot.capturedAt,
        accuracyMeters: snapshot.accuracyMeters,
      }),
      now
    );

    // Notify verified guardians whenever an emergency location lookup occurs
    const guardians = db
      .prepare('SELECT guardian_id FROM guardian_relationships WHERE student_id = ? AND consent_verified = 1')
      .all(inc.student_id) as Array<{ guardian_id: string }>;
    for (const g of guardians) {
      db.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
         VALUES (?, ?, 'emergency', 'Emergency Safeguarding Location Lookup Logged', ?, 'parent-portal', 0, ?)`
      ).run(
        `notif-${crypto.randomUUID().slice(0, 8)}`,
        g.guardian_id,
        `${actorLabel} (${designation.role_title}) performed an audited emergency location check for ${inc.student_name || 'linked student'} (Result: ${snapshot.status}).`,
        now
      );
    }

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: role,
      schoolId,
      action: 'EMERGENCY_LOCATION_LOOKUP',
      resourceType: 'emergency_location',
      resourceId: inc.student_id,
      reason: reason.trim().slice(0, 300),
      resultSummary: `incident=${inc.id}; status=${snapshot.status}; accuracy=${snapshot.accuracyMeters ?? 'N/A'}m`,
    });

    res.json({
      ok: true,
      incidentId: inc.id,
      lookupAt: now,
      location: snapshot,
      lastConfirmedClassroom: inc.last_confirmed_classroom,
      lastVerifiedAttendanceAt: inc.last_verified_attendance_at,
      emergencyServicesReminder:
        'If immediate danger is suspected, contact local emergency services (e.g., 911) immediately.',
    });
  });

  router.post('/api/emergency/incidents/:id/close', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { closureNotes } = req.body ?? {};
    if (typeof closureNotes !== 'string' || closureNotes.trim().length < 5) {
      res.status(400).json({ error: 'Closure documentation (min 5 characters) is required to close an emergency incident.' });
      return;
    }
    const inc = db
      .prepare('SELECT * FROM emergency_incidents WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found.' });
      return;
    }
    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const now = new Date().toISOString();

    // Immediately expire emergency location access upon closure!
    db.prepare(
      `UPDATE emergency_incidents
       SET status = 'CLOSED', closed_at = ?, closed_by_id = ?, closure_notes = ?, access_expires_at = ?
       WHERE id = ?`
    ).run(now, uid, closureNotes.trim().slice(0, 600), now, inc.id);

    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, created_at)
       VALUES (?, ?, ?, ?, ?, 'INCIDENT_CLOSED', ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      inc.id,
      uid,
      actor.display_name,
      req.user!.role,
      `Incident closed and emergency location access expired immediately. Notes: ${closureNotes.trim().slice(0, 300)}`,
      now
    );

    const guardians = db
      .prepare('SELECT guardian_id FROM guardian_relationships WHERE student_id = ? AND consent_verified = 1')
      .all(inc.student_id) as Array<{ guardian_id: string }>;
    for (const g of guardians) {
      db.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
         VALUES (?, ?, 'emergency', 'Emergency Safeguarding Incident Closed', ?, 'parent-portal', 0, ?)`
      ).run(
        `notif-${crypto.randomUUID().slice(0, 8)}`,
        g.guardian_id,
        `Safeguarding incident closed by ${actor.display_name}. Emergency location access has been revoked. Notes: ${closureNotes.trim().slice(0, 180)}`,
        now
      );
    }

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'EMERGENCY_INCIDENT_CLOSED',
      resourceType: 'emergency_incident',
      resourceId: inc.id,
      reason: closureNotes.trim().slice(0, 300),
      resultSummary: 'CLOSED; emergency access expired immediately',
    });

    res.json({ ok: true, closedAt: now });
  });

  /* ============================================================================
   * 8. ADMIN SAFEGUARDING GOVERNANCE, PROXIMITY POLICY & AUDIT CHAIN
   * ========================================================================== */
  router.get('/api/admin/safeguarding-governance', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const cfg = db.prepare('SELECT * FROM school_proximity_config WHERE school_id = ?').get(schoolId) as any;
    const staffUsers = db
      .prepare("SELECT id, display_name, email, role FROM users WHERE school_id = ? AND role IN ('teacher','admin') AND is_active = 1 ORDER BY role, display_name")
      .all(schoolId);
    const designations = db
      .prepare(
        `SELECT sd.*, u.display_name as user_name, u.email as user_email, u.role as user_role
         FROM safeguarding_designations sd
         JOIN users u ON u.id = sd.user_id
         WHERE sd.school_id = ?
         ORDER BY sd.active DESC, sd.created_at DESC`
      )
      .all(schoolId) as any[];
    const auditLogs = db
      .prepare('SELECT * FROM tamper_evident_audit WHERE school_id = ? ORDER BY seq DESC LIMIT 60')
      .all(schoolId) as any[];
    const auditChainVerification = verifyTamperEvidentAuditChain();
    const encStatus = getLocationEncryptionStatus();

    res.json({
      schoolConfig: cfg
        ? {
            schoolId: cfg.school_id,
            defaultRssiThreshold: cfg.default_rssi_threshold,
            defaultWindowMins: cfg.default_window_mins,
            requireTeacherConfirmationForWeakBle: Boolean(cfg.require_teacher_confirmation_for_weak_ble),
            locationRetentionHours: cfg.location_retention_hours,
            emergencyAccessExpiryMins: cfg.emergency_access_expiry_mins,
            updatedBy: cfg.updated_by,
            updatedAt: cfg.updated_at,
          }
        : null,
      staffUsers,
      designations: designations.map((d) => ({
        id: d.id,
        userId: d.user_id,
        userName: d.user_name,
        userEmail: d.user_email,
        userRole: d.user_role,
        schoolId: d.school_id,
        roleTitle: d.role_title,
        canActivateEmergency: Boolean(d.can_activate_emergency),
        canViewEmergencyGps: Boolean(d.can_view_emergency_gps),
        designatedBy: d.designated_by,
        active: Boolean(d.active),
        createdAt: d.created_at,
        revokedAt: d.revoked_at,
      })),
      auditLogs: auditLogs.map((a) => ({
        seq: a.seq,
        id: a.id,
        actorId: a.actor_id,
        actorRole: a.actor_role,
        schoolId: a.school_id,
        action: a.action,
        resourceType: a.resource_type,
        resourceId: a.resource_id,
        reason: a.reason,
        resultSummary: a.result_summary,
        prevHash: a.prev_hash,
        eventHash: a.event_hash,
        createdAt: a.created_at,
      })),
      auditChainVerification,
      encryptionKeySource: encStatus.source,
      encryptionConfigured: encStatus.configured,
      activeKeyVersion: encStatus.activeKeyVersion,
      loadedKeyVersions: encStatus.keyVersionsLoaded,
    });
  });

  router.post('/api/admin/safeguarding-designations', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    if (!verifySensitiveStepUp(uid, req.body)) {
      res.status(401).json({
        error: 'Strong password confirmation (step-up authentication) is required to modify designated safeguarding personnel.',
        requiresStepUp: true,
      });
      return;
    }

    const { userId, roleTitle = 'Designated Safeguarding Lead', canActivateEmergency = true, canViewEmergencyGps = false, active = true } = req.body ?? {};
    const target = db
      .prepare("SELECT id, display_name, role FROM users WHERE id = ? AND school_id = ? AND role IN ('teacher','admin') AND is_active = 1")
      .get(userId, schoolId) as { id: string; display_name: string; role: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'Authorized school staff user not found.' });
      return;
    }

    const now = new Date().toISOString();
    const id = `sgdes-${target.id}`;
    db.prepare(
      `INSERT INTO safeguarding_designations (id, user_id, school_id, role_title, can_activate_emergency, can_view_emergency_gps, designated_by, active, created_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, school_id) DO UPDATE SET
         role_title = excluded.role_title,
         can_activate_emergency = excluded.can_activate_emergency,
         can_view_emergency_gps = excluded.can_view_emergency_gps,
         designated_by = excluded.designated_by,
         active = excluded.active,
         revoked_at = CASE WHEN excluded.active = 0 THEN excluded.created_at ELSE NULL END`
    ).run(
      id,
      target.id,
      schoolId,
      String(roleTitle).trim().slice(0, 80),
      canActivateEmergency ? 1 : 0,
      canViewEmergencyGps ? 1 : 0,
      req.user!.email,
      active ? 1 : 0,
      now,
      active ? null : now
    );

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: 'admin',
      schoolId,
      action: 'SAFEGUARDING_DESIGNATION_UPDATED',
      resourceType: 'safeguarding_designation',
      resourceId: target.id,
      reason: String(roleTitle).slice(0, 80),
      resultSummary: `active=${Boolean(active)}, canViewEmergencyGps=${Boolean(canViewEmergencyGps)}`,
    });
    logDevActivity(
      'SAFEGUARDING_GOVERNANCE',
      `Updated safeguarding designation for ${target.display_name} (Emergency GPS=${Boolean(canViewEmergencyGps)}, Active=${Boolean(active)}).`,
      req.user!.email,
      id
    );

    res.json({ ok: true, id });
  });

  router.put('/api/admin/proximity-config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const {
      defaultRssiThreshold = -72,
      defaultWindowMins = 15,
      requireTeacherConfirmationForWeakBle = true,
      locationRetentionHours = 24,
      emergencyAccessExpiryMins = 60,
    } = req.body ?? {};

    const safeRssi = Math.max(-95, Math.min(-40, Number(defaultRssiThreshold) || -72));
    const safeWindow = Math.max(3, Math.min(60, Number(defaultWindowMins) || 15));
    const safeRetention = Math.max(1, Math.min(168, Number(locationRetentionHours) || 24));
    const safeExpiry = Math.max(15, Math.min(240, Number(emergencyAccessExpiryMins) || 60));
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO school_proximity_config (school_id, default_rssi_threshold, default_window_mins, require_teacher_confirmation_for_weak_ble, location_retention_hours, emergency_access_expiry_mins, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id) DO UPDATE SET
         default_rssi_threshold = excluded.default_rssi_threshold,
         default_window_mins = excluded.default_window_mins,
         require_teacher_confirmation_for_weak_ble = excluded.require_teacher_confirmation_for_weak_ble,
         location_retention_hours = excluded.location_retention_hours,
         emergency_access_expiry_mins = excluded.emergency_access_expiry_mins,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    ).run(schoolId, safeRssi, safeWindow, requireTeacherConfirmationForWeakBle ? 1 : 0, safeRetention, safeExpiry, req.user!.email, now);

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: 'admin',
      schoolId,
      action: 'SCHOOL_PROXIMITY_CONFIG_UPDATED',
      resourceType: 'school_proximity_config',
      resourceId: schoolId,
      resultSummary: `RSSI=${safeRssi}, window=${safeWindow}m, retention=${safeRetention}h, emgExpiry=${safeExpiry}m`,
    });

    res.json({ ok: true });
  });

  // Guided Emergency Workflow endpoints: Checklist toggle, Designated Window Extension, Responder Handoff Report
  router.patch('/api/emergency/incidents/:id/checklist/:itemId', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const inc = db
      .prepare('SELECT * FROM emergency_incidents WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found in your school.' });
      return;
    }
    if (inc.status === 'CLOSED') {
      res.status(400).json({ error: 'Cannot modify checklist on a closed emergency incident.' });
      return;
    }
    const item = db
      .prepare('SELECT * FROM emergency_checklist_items WHERE id = ? AND incident_id = ?')
      .get(req.params.itemId, inc.id) as any;
    if (!item) {
      res.status(404).json({ error: 'Emergency checklist step not found.' });
      return;
    }
    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const actorLabel = actor?.display_name || req.user!.email;
    const nextCompleted = req.body?.isCompleted !== undefined ? Boolean(req.body.isCompleted) : !Boolean(item.is_completed);
    const safeNotes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 300) : item.notes;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE emergency_checklist_items
       SET is_completed = ?, completed_by_id = ?, completed_by_name = ?, completed_at = ?, notes = ?
       WHERE id = ?`
    ).run(nextCompleted ? 1 : 0, nextCompleted ? uid : null, nextCompleted ? actorLabel : null, nextCompleted ? now : null, safeNotes ?? null, item.id);

    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, created_at)
       VALUES (?, ?, ?, ?, ?, 'CHECKLIST_UPDATED', ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      inc.id,
      uid,
      actorLabel,
      req.user!.role,
      `${nextCompleted ? 'Completed' : 'Reopened'} Stage ${item.stage}: ${item.step_label}${safeNotes ? ` (${safeNotes})` : ''}`,
      now
    );

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'EMERGENCY_CHECKLIST_UPDATED',
      resourceType: 'emergency_incident',
      resourceId: inc.id,
      reason: safeNotes ?? item.step_key,
      resultSummary: `${item.step_key}=${nextCompleted}`,
    });

    res.json({ ok: true, checklist: getEmergencyChecklist(inc.id) });
  });

  router.post('/api/emergency/incidents/:id/extend-window', requireAuth, requireRole('teacher', 'school', 'admin'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const inc = db
      .prepare('SELECT * FROM emergency_incidents WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found in your school.' });
      return;
    }
    if (inc.status === 'CLOSED') {
      res.status(400).json({ error: 'Cannot extend access window on a closed incident.' });
      return;
    }
    const designation = db
      .prepare('SELECT * FROM safeguarding_designations WHERE user_id = ? AND school_id = ? AND active = 1 AND can_view_emergency_gps = 1')
      .get(uid, schoolId) as any;
    if (!designation) {
      res.status(403).json({ error: 'Only explicitly designated safeguarding personnel may extend an emergency access window.' });
      return;
    }
    const { reason, extendMinutes = 30 } = req.body ?? {};
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'Documented safeguarding justification (min 5 characters) is required.' });
      return;
    }
    if (!verifySensitiveStepUp(uid, req.body)) {
      res.status(401).json({ error: 'Step-up password confirmation is required to extend the emergency access window.', requiresStepUp: true });
      return;
    }
    const safeExt = Math.max(15, Math.min(60, Number(extendMinutes) || 30));
    const baseMs = Math.max(Date.now(), Date.parse(inc.access_expires_at) || Date.now());
    const nextExpiry = new Date(baseMs + safeExt * 60000).toISOString();
    const now = new Date().toISOString();
    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid) as { display_name: string };
    const actorLabel = actor?.display_name || req.user!.email;

    db.prepare('UPDATE emergency_incidents SET access_expires_at = ? WHERE id = ?').run(nextExpiry, inc.id);
    db.prepare(
      `INSERT INTO emergency_timeline_events (id, incident_id, actor_id, actor_name, actor_role, event_type, summary, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACCESS_WINDOW_EXTENDED', ?, ?)`
    ).run(
      `etev-${crypto.randomUUID().slice(0, 10)}`,
      inc.id,
      uid,
      actorLabel,
      designation.role_title,
      `Extended temporary emergency recovery window by ${safeExt} minutes (new expiry: ${nextExpiry}). Reason: ${reason.trim().slice(0, 180)}`,
      now
    );

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'EMERGENCY_WINDOW_EXTENDED',
      resourceType: 'emergency_incident',
      resourceId: inc.id,
      reason: reason.trim().slice(0, 240),
      resultSummary: `Extended +${safeExt}m to ${nextExpiry}`,
    });

    res.json({ ok: true, accessExpiresAt: nextExpiry });
  });

  router.get('/api/emergency/incidents/:id/handoff-report', requireAuth, requireRole('teacher', 'school', 'admin', 'parent'), (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const role = req.user!.role;
    const schoolId = req.user!.schoolId;
    const inc = db
      .prepare(
        `SELECT ei.*, stu.display_name as student_name, sp.grade as student_grade, rep.display_name as reported_by_name, sc.name as school_name
         FROM emergency_incidents ei
         JOIN users stu ON stu.id = ei.student_id
         LEFT JOIN student_profiles sp ON sp.student_id = stu.id
         JOIN users rep ON rep.id = ei.reported_by_id
         JOIN schools sc ON sc.id = ei.school_id
         WHERE ei.id = ? AND ei.school_id = ?`
      )
      .get(req.params.id, schoolId) as any;

    if (!inc) {
      res.status(404).json({ error: 'Emergency incident not found.' });
      return;
    }
    if (role === 'parent') {
      const link = db
        .prepare('SELECT 1 FROM guardian_relationships WHERE guardian_id = ? AND student_id = ? AND consent_verified = 1')
        .get(uid, inc.student_id);
      if (!link) {
        res.status(403).json({ error: 'Not authorized to view this incident report.' });
        return;
      }
    }

    const hydrated = hydrateEmergencyIncidents([inc])[0];
    const checklist = hydrated.checklist || [];
    const guardianCount = (
      db.prepare('SELECT COUNT(*) as c FROM guardian_relationships WHERE student_id = ? AND consent_verified = 1').get(inc.student_id) as { c: number }
    ).c;

    // Fail-closed: handoff report NEVER leaks raw GPS coordinates directly without a designated step-up lookup
    const report: EmergencyHandoffReport = {
      generatedAt: new Date().toISOString(),
      incidentId: inc.id,
      schoolName: inc.school_name,
      studentName: inc.student_name,
      studentGrade: inc.student_grade || 'Not specified',
      status: inc.status,
      severity: inc.severity,
      reportedBy: `${inc.reported_by_name} (${inc.reported_by_role})`,
      reportedAt: inc.created_at,
      reason: inc.reason,
      lastConfirmedClassroom: inc.last_confirmed_classroom,
      lastVerifiedAttendanceAt: inc.last_verified_attendance_at,
      lastVerifiedMethod: inc.last_verified_method,
      deviceTelemetry: hydrated.childDeviceStatus ?? null,
      checklistSummary: {
        completed: checklist.filter((c: EmergencyChecklistItem) => c.isCompleted).length,
        total: checklist.length,
        items: checklist,
      },
      timelineCount: hydrated.timeline.length,
      timeline: hydrated.timeline,
      guardianNotifiedCount: Number(guardianCount),
      locationAccessPolicyNote:
        'Raw GPS coordinates are intentionally omitted from general handoff summaries. Only explicitly designated safeguarding personnel with step-up password authentication may execute an audited emergency GPS lookup while an incident is active.',
      emergencyServicesGuidance:
        'Contact local emergency services (911) immediately if the child remains unaccounted for or any safety risk is suspected.',
    };

    appendTamperEvidentAudit({
      actorId: uid,
      actorRole: role,
      schoolId,
      action: 'EMERGENCY_HANDOFF_REPORT_GENERATED',
      resourceType: 'emergency_incident',
      resourceId: inc.id,
      resultSummary: `Generated responder handoff report (checklist ${report.checklistSummary.completed}/${report.checklistSummary.total})`,
    });

    res.json({ report });
  });

  return router;
}
