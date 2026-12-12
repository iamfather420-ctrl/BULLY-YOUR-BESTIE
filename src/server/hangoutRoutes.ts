/**
 * BULLY YOUR BESTIE — AFTER-SCHOOL FRIEND ROOM HANGOUT (SSE + PERSISTENT GUESTBOOK)
 * & SCHOOL-APPROVED GOOGLE PLAY / VIRTUAL ARCADE TERMINAL CATALOG ROUTES
 */
import express from 'express';
import crypto from 'node:crypto';
import { db, logAudit } from './db.ts';
import { requireAuth, requireRole, type AuthedRequest } from './auth.ts';
import { BADGE_CATALOG } from '../shared/gamification.ts';
import type {
  ArcadePlayApp,
  FriendRoomShowcase,
  RoomGuestbookNote,
  RoomHangoutEvent,
  RoomVisitorPresence,
} from '../shared/types.ts';

const PRESENCE_TTL_MS = 90_000;
const MAX_SSE_PER_ROOM = 40;
const VALID_TERMINAL_GAMES = new Set([
  'portal-hopper',
  'voxel-fort',
  'kart-dash',
  'logic-circuit',
  'rocket-coop',
  'pattern-pulse',
]);
const VALID_STICKERS = new Set(['star', 'trophy', 'sparkle', 'rocket', 'heart', 'portal']);
const VALID_ACTIONS = new Set([
  'wave',
  'high_five',
  'admire_trophy',
  'study_jam',
  'portal_visit',
  'guestbook_note',
]);

// Server-authoritative live presence & SSE fan-out registries
const roomPresence = new Map<string, Map<string, RoomVisitorPresence>>();
const roomSubscribers = new Map<string, Set<express.Response>>();

function pruneRoomPresence(ownerId: string): RoomVisitorPresence[] {
  const bucket = roomPresence.get(ownerId);
  if (!bucket) return [];
  const cutoff = Date.now() - PRESENCE_TTL_MS;
  for (const [sid, entry] of bucket.entries()) {
    if (Date.parse(entry.lastSeenAt) < cutoff) {
      bucket.delete(sid);
    }
  }
  return Array.from(bucket.values());
}

function broadcastRoomEvent(ownerId: string, eventName: string, payload: unknown): void {
  const subs = roomSubscribers.get(ownerId);
  if (!subs || subs.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of subs) {
    try {
      client.write(serialized);
    } catch {
      subs.delete(client);
    }
  }
}

export function canVisitStudentRoom(
  viewerId: string,
  viewerSchoolId: string,
  ownerId: string
): { allowed: boolean; ownerName?: string; reason?: string } {
  const owner = db
    .prepare('SELECT id, school_id, display_name, role FROM users WHERE id = ?')
    .get(ownerId) as { id: string; school_id: string; display_name: string; role: string } | undefined;

  if (!owner || (owner.role !== 'student' && owner.role !== 'guest')) {
    return { allowed: false, reason: 'Digital bedroom owner not found.' };
  }
  if (owner.school_id !== viewerSchoolId) {
    return { allowed: false, reason: 'Cross-school room access is not permitted.' };
  }
  if (owner.id === viewerId) {
    return { allowed: true, ownerName: owner.display_name };
  }

  const friend = db
    .prepare(
      `SELECT f.status, fp.allow_room_visit
       FROM friends f
       JOIN friend_permissions fp
         ON fp.student_id = f.student_id AND fp.friend_student_id = f.friend_student_id
       WHERE f.student_id = ? AND f.friend_student_id = ?`
    )
    .get(ownerId, viewerId) as { status: string; allow_room_visit: number } | undefined;

  const roomPrivacy = db
    .prepare('SELECT privacy_mode FROM digital_bedrooms WHERE student_id = ?')
    .get(ownerId) as { privacy_mode: string } | undefined;

  if (!friend || friend.status !== 'approved' || !friend.allow_room_visit || roomPrivacy?.privacy_mode === 'private') {
    return { allowed: false, reason: 'This Digital Bedroom is private or requires approved friend permission.' };
  }
  return { allowed: true, ownerName: owner.display_name };
}

/**
 * Builds a strictly visitor-safe Achievement, Badge, Avatar & World summary.
 * NEVER includes private journals, grades, reflections, or Mira Reflecta transcripts.
 */
export function buildFriendRoomShowcase(ownerId: string): FriendRoomShowcase {
  const achRows = db
    .prepare(
      `SELECT id, title, description, category, earned_at
       FROM achievements
       WHERE student_id = ?
       ORDER BY earned_at DESC
       LIMIT 8`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    earned_at: string;
  }>;

  const badgeRows = db
    .prepare(
      `SELECT badge_key FROM student_badges WHERE student_id = ? ORDER BY is_equipped DESC, unlocked_at DESC LIMIT 8`
    )
    .all(ownerId) as Array<{ badge_key: string }>;

  const badgeByKey = new Map(BADGE_CATALOG.map((b) => [b.key, b]));
  const ownerBadges = badgeRows.map((row) => {
    const meta = badgeByKey.get(row.badge_key);
    return {
      key: row.badge_key,
      title: meta?.title ?? row.badge_key,
      tier: meta?.tier ?? 'bronze',
    };
  });

  const avRow = db
    .prepare('SELECT outfit_color, skin_tone, hair_color FROM avatar_customization WHERE student_id = ?')
    .get(ownerId) as { outfit_color: string; skin_tone: string; hair_color: string } | undefined;

  const worlds = db
    .prepare(
      `SELECT id, name, objects_json FROM virtual_worlds WHERE owner_student_id = ? ORDER BY updated_at DESC`
    )
    .all(ownerId) as Array<{ id: string; name: string; objects_json: string }>;

  let blockCount = 0;
  let hasPortals = false;
  if (worlds[0]) {
    try {
      const objs = JSON.parse(worlds[0].objects_json || '[]') as Array<{ type?: string }>;
      blockCount = objs.length;
      hasPortals = objs.some((o) => o.type === 'portal_blue' || o.type === 'portal_orange');
    } catch {
      blockCount = 0;
    }
  }

  return {
    ownerAchievements: achRows.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      earnedAt: a.earned_at,
    })),
    ownerBadges,
    ownerAvatar: {
      outfitColor: avRow?.outfit_color ?? '#1D4ED8',
      skinTone: avRow?.skin_tone ?? '#D8A382',
      hairColor: avRow?.hair_color ?? '#2D241E',
    },
    ownerWorldSummary: {
      worldCount: worlds.length,
      primaryWorldId: worlds[0]?.id ?? null,
      primaryWorldName: worlds[0]?.name ?? null,
      blockCount,
      hasPortals,
    },
  };
}

function getStudentAvatarAppearance(studentId: string): {
  displayName: string;
  outfitColor: string;
  skinTone: string;
  hairColor: string;
} {
  const row = db
    .prepare(
      `SELECT u.display_name, a.outfit_color, a.skin_tone, a.hair_color
       FROM users u
       LEFT JOIN avatar_customization a ON a.student_id = u.id
       WHERE u.id = ?`
    )
    .get(studentId) as
    | { display_name: string; outfit_color?: string; skin_tone?: string; hair_color?: string }
    | undefined;
  return {
    displayName: row?.display_name ?? 'Student',
    outfitColor: row?.outfit_color ?? '#1D4ED8',
    skinTone: row?.skin_tone ?? '#D8A382',
    hairColor: row?.hair_color ?? '#2D241E',
  };
}

function moderateGuestbookNote(rawText: string): {
  ok: boolean;
  reason?: string;
  guidance?: string;
} {
  const text = rawText.trim();
  if (
    /\b(don'?t tell (your )?(mom|dad|parents?|teacher)|keep (this|it) a secret from|meet me alone|come to my house alone|send me (a )?(pic|photo) of yourself)\b/i.test(
      text
    ) ||
    /\b(i will (kill|hurt|beat) you|go kill yourself)\b/i.test(text)
  ) {
    return {
      ok: false,
      reason: 'Blocked unsafe secrecy, off-platform meetup, or severe threat language in room guestbook.',
      guidance:
        'This guestbook note was blocked to keep everyone safe. Never share secrets from trusted adults or agree to meet alone.',
    };
  }
  if (
    /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/.test(text) ||
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text) ||
    /\b\d{2,5}\s+[A-Za-z]{2,}\s+(street|st\.?|avenue|ave\.?|road|rd\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?)\b/i.test(
      text
    )
  ) {
    return {
      ok: false,
      reason: 'Blocked personal contact information (phone, email, or home address) in room guestbook.',
      guidance: 'For your safety, please keep phone numbers, emails, and home addresses private.',
    };
  }
  if (/\b(stupid|idiot|hate you|loser|shut up|ugly|dumb)\b/i.test(text)) {
    return {
      ok: false,
      reason: 'Blocked unkind or bullying language in room guestbook.',
      guidance: 'Friend room guestbooks are kindness-only zones! Try cheering a build, trophy, or goal instead.',
    };
  }
  return { ok: true };
}

function loadRoomFeed(ownerId: string): {
  activities: RoomHangoutEvent[];
  guestbook: RoomGuestbookNote[];
} {
  const actRows = db
    .prepare(
      `SELECT id, room_owner_id, actor_id, actor_name, action_type, message, created_at
       FROM room_hangout_activities
       WHERE room_owner_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(ownerId) as Array<any>;

  const gbRows = db
    .prepare(
      `SELECT id, room_owner_id, author_id, author_name, note, sticker, created_at
       FROM room_guestbook_notes
       WHERE room_owner_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(ownerId) as Array<any>;

  return {
    activities: actRows.map((r) => ({
      id: r.id,
      roomOwnerId: r.room_owner_id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      actionType: r.action_type,
      message: r.message,
      createdAt: r.created_at,
    })),
    guestbook: gbRows.map((r) => ({
      id: r.id,
      roomOwnerId: r.room_owner_id,
      authorId: r.author_id,
      authorName: r.author_name,
      note: r.note,
      sticker: r.sticker,
      createdAt: r.created_at,
    })),
  };
}

function validateGooglePlayUrl(rawUrl: string): { valid: boolean; normalized?: string; packageId?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'play.google.com') {
      return { valid: false };
    }
    if (!parsed.pathname.startsWith('/store/apps')) {
      return { valid: false };
    }
    const pkg = parsed.searchParams.get('id') || 'school.approved.app';
    if (!/^[a-zA-Z0-9._-]{3,120}$/.test(pkg)) {
      return { valid: false };
    }
    return { valid: true, normalized: parsed.toString(), packageId: pkg };
  } catch {
    return { valid: false };
  }
}

export function createHangoutAndArcadeRouter(): express.Router {
  const router = express.Router();

  // --- AFTER-SCHOOL FRIEND ROOM LIVE HANGOUT STATE ---
  router.get('/api/hangout/room/:ownerId/state', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const ownerId = req.params.ownerId === 'me' ? req.user!.sub : req.params.ownerId;
    const access = canVisitStudentRoom(req.user!.sub, req.user!.schoolId, ownerId);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason });
      return;
    }
    const visitors = pruneRoomPresence(ownerId);
    const { activities, guestbook } = loadRoomFeed(ownerId);
    res.json({
      roomOwnerId: ownerId,
      ownerName: access.ownerName,
      visitors,
      activities,
      guestbook,
    });
  });

  // --- REAL-TIME SSE STREAM FOR LIVE ROOM VISITS & HANGOUTS ---
  router.get('/api/hangout/room/:ownerId/stream', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const ownerId = req.params.ownerId === 'me' ? req.user!.sub : req.params.ownerId;
    const access = canVisitStudentRoom(req.user!.sub, req.user!.schoolId, ownerId);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason });
      return;
    }

    let subs = roomSubscribers.get(ownerId);
    if (!subs) {
      subs = new Set();
      roomSubscribers.set(ownerId, subs);
    }
    if (subs.size >= MAX_SSE_PER_ROOM) {
      res.status(429).json({ error: 'This hangout room is currently full.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    subs.add(res);

    // Send initial authoritative snapshot
    const visitors = pruneRoomPresence(ownerId);
    const { activities, guestbook } = loadRoomFeed(ownerId);
    res.write(`event: snapshot\ndata: ${JSON.stringify({ visitors, activities, guestbook })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      subs?.delete(res);
      if (subs && subs.size === 0) {
        roomSubscribers.delete(ownerId);
      }
    });
  });

  // --- PRESENCE HEARTBEAT (ENTER / STAY IN ROOM) ---
  router.post(
    '/api/hangout/room/:ownerId/heartbeat',
    requireAuth,
    requireRole('student'),
    (req: AuthedRequest, res) => {
      const ownerId = req.params.ownerId === 'me' ? req.user!.sub : req.params.ownerId;
      const access = canVisitStudentRoom(req.user!.sub, req.user!.schoolId, ownerId);
      if (!access.allowed) {
        res.status(403).json({ error: access.reason });
        return;
      }

      const sid = req.user!.sub;
      const now = new Date().toISOString();
      const appearance = getStudentAvatarAppearance(sid);
      const rawNote = typeof req.body?.statusNote === 'string' ? req.body.statusNote.trim().slice(0, 60) : '';
      const statusNote = rawNote || (sid === ownerId ? 'Hosting After-School Hangout' : 'Visiting After School');

      let bucket = roomPresence.get(ownerId);
      if (!bucket) {
        bucket = new Map();
        roomPresence.set(ownerId, bucket);
      }
      const existing = bucket.get(sid);
      bucket.set(sid, {
        studentId: sid,
        displayName: appearance.displayName,
        outfitColor: appearance.outfitColor,
        skinTone: appearance.skinTone,
        hairColor: appearance.hairColor,
        statusNote,
        joinedAt: existing?.joinedAt ?? now,
        lastSeenAt: now,
      });

      const visitors = pruneRoomPresence(ownerId);
      broadcastRoomEvent(ownerId, 'presence', { visitors });
      res.json({ ok: true, visitors });
    }
  );

  // --- PRESENCE LEAVE ---
  router.post('/api/hangout/room/:ownerId/leave', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const ownerId = req.params.ownerId === 'me' ? req.user!.sub : req.params.ownerId;
    const bucket = roomPresence.get(ownerId);
    if (bucket) {
      bucket.delete(req.user!.sub);
      const visitors = pruneRoomPresence(ownerId);
      broadcastRoomEvent(ownerId, 'presence', { visitors });
    }
    res.json({ ok: true });
  });

  // --- INTERACTIVE HANGOUT ACTIONS & MODERATED POSITIVE GUESTBOOK ---
  router.post('/api/hangout/room/:ownerId/action', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
    const ownerId = req.params.ownerId === 'me' ? req.user!.sub : req.params.ownerId;
    const access = canVisitStudentRoom(req.user!.sub, req.user!.schoolId, ownerId);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason });
      return;
    }

    const actionType = typeof req.body?.actionType === 'string' ? req.body.actionType : '';
    if (!VALID_ACTIONS.has(actionType)) {
      res.status(400).json({ error: 'Unsupported hangout action.' });
      return;
    }

    const sid = req.user!.sub;
    const appearance = getStudentAvatarAppearance(sid);
    const now = new Date().toISOString();

    if (actionType === 'guestbook_note') {
      const rawNote = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if (!rawNote || rawNote.length < 2 || rawNote.length > 220) {
        res.status(400).json({ error: 'Guestbook note must be between 2 and 220 characters.' });
        return;
      }
      const moderation = moderateGuestbookNote(rawNote);
      if (!moderation.ok) {
        db.prepare(
          `INSERT INTO safety_reports (id, reporter_id, school_id, category, description, target_user_id, evidence_json, status, created_at, updated_at)
           VALUES (?, ?, ?, 'inappropriate_message', ?, ?, ?, 'RECEIVED', ?, ?)`
        ).run(
          `sr-${crypto.randomUUID().slice(0, 8)}`,
          sid,
          req.user!.schoolId,
          moderation.reason || 'Blocked unsafe room guestbook note.',
          sid,
          JSON.stringify({ surface: 'room_guestbook', roomOwnerId: ownerId }),
          now,
          now
        );
        logAudit({
          actorId: sid,
          actorRole: req.user!.role,
          schoolId: req.user!.schoolId,
          action: 'GUESTBOOK_NOTE_BLOCKED',
          resourceType: 'room_guestbook',
          resourceId: ownerId,
        });
        res.status(422).json({
          error: moderation.guidance || 'That note was blocked by child-safety moderation.',
          blocked: true,
        });
        return;
      }

      const sticker =
        typeof req.body?.sticker === 'string' && VALID_STICKERS.has(req.body.sticker) ? req.body.sticker : 'star';
      const noteId = `gb-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(
        `INSERT INTO room_guestbook_notes (id, school_id, room_owner_id, author_id, author_name, note, sticker, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(noteId, req.user!.schoolId, ownerId, sid, appearance.displayName, rawNote, sticker, now);

      const actId = `ha-${crypto.randomUUID().slice(0, 8)}`;
      const actMsg = `${appearance.displayName} signed ${access.ownerName}'s room guestbook!`;
      db.prepare(
        `INSERT INTO room_hangout_activities (id, school_id, room_owner_id, actor_id, actor_name, action_type, message, created_at)
         VALUES (?, ?, ?, ?, ?, 'guestbook_note', ?, ?)`
      ).run(actId, req.user!.schoolId, ownerId, sid, appearance.displayName, actMsg, now);

      const noteItem: RoomGuestbookNote = {
        id: noteId,
        roomOwnerId: ownerId,
        authorId: sid,
        authorName: appearance.displayName,
        note: rawNote,
        sticker,
        createdAt: now,
      };
      const actItem: RoomHangoutEvent = {
        id: actId,
        roomOwnerId: ownerId,
        actorId: sid,
        actorName: appearance.displayName,
        actionType: 'guestbook_note',
        message: actMsg,
        createdAt: now,
      };
      broadcastRoomEvent(ownerId, 'guestbook', { note: noteItem, activity: actItem });
      res.status(201).json({ ok: true, note: noteItem, activity: actItem });
      return;
    }

    // Preset positive hangout reactions (zero free-text risk)
    const ownerLabel = access.ownerName ?? 'your friend';
    const messageByAction: Record<string, string> = {
      wave: `${appearance.displayName} waved hello in ${ownerLabel}'s Digital Bedroom!`,
      high_five: `${appearance.displayName} sent a Bestie High-Five in ${ownerLabel}'s room!`,
      admire_trophy: `${appearance.displayName} cheered ${ownerLabel}'s earned achievements & trophy shelf!`,
      study_jam: `${appearance.displayName} started a 15-minute After-School Study Jam!`,
      portal_visit: `${appearance.displayName} stepped through the School-to-Room Portal!`,
    };
    const message = messageByAction[actionType] ?? `${appearance.displayName} hung out in ${ownerLabel}'s room!`;
    const actId = `ha-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO room_hangout_activities (id, school_id, room_owner_id, actor_id, actor_name, action_type, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(actId, req.user!.schoolId, ownerId, sid, appearance.displayName, actionType, message, now);

    const activity: RoomHangoutEvent = {
      id: actId,
      roomOwnerId: ownerId,
      actorId: sid,
      actorName: appearance.displayName,
      actionType: actionType as RoomHangoutEvent['actionType'],
      message,
      createdAt: now,
    };
    broadcastRoomEvent(ownerId, 'activity', { activity });
    res.status(201).json({ ok: true, activity });
  });

  // --- SCHOOL-APPROVED GOOGLE PLAY & VIRTUAL ARCADE TERMINAL CATALOG ---
  router.get('/api/arcade/play-catalog', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, school_id, title, developer, category, age_rating, description, play_url, package_id,
                terminal_game_key, accent_color, approved_by, created_at
         FROM arcade_play_apps
         WHERE school_id = ?
         ORDER BY created_at DESC`
      )
      .all(req.user!.schoolId) as Array<any>;

    const apps: ArcadePlayApp[] = rows.map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      title: r.title,
      developer: r.developer,
      category: r.category,
      ageRating: r.age_rating,
      description: r.description,
      playUrl: r.play_url,
      packageId: r.package_id,
      terminalGameKey: r.terminal_game_key,
      accentColor: r.accent_color,
      approvedBy: r.approved_by,
      createdAt: r.created_at,
    }));

    const canManage =
      req.user!.role === 'admin' ||
      req.user!.role === 'school' ||
      req.user!.role === 'teacher' ||
      req.user!.role === 'parent';
    res.json({ apps, canManage });
  });

  router.post(
    '/api/arcade/play-catalog',
    requireAuth,
    requireRole('admin', 'school', 'teacher', 'parent'),
    (req: AuthedRequest, res) => {
      const { title, developer, category, ageRating, description, playUrl, terminalGameKey, accentColor } =
        req.body ?? {};

      if (typeof title !== 'string' || title.trim().length < 2 || title.trim().length > 80) {
        res.status(400).json({ error: 'App title is required (2–80 characters).' });
        return;
      }
      if (typeof playUrl !== 'string') {
        res.status(400).json({ error: 'A valid https://play.google.com/store/apps/... URL is required.' });
        return;
      }
      const urlCheck = validateGooglePlayUrl(playUrl);
      if (!urlCheck.valid || !urlCheck.normalized || !urlCheck.packageId) {
        res.status(400).json({
          error: 'Only verified HTTPS Google Play Store app URLs (https://play.google.com/store/apps/...) are allowed.',
        });
        return;
      }

      const gameKey =
        typeof terminalGameKey === 'string' && VALID_TERMINAL_GAMES.has(terminalGameKey)
          ? (terminalGameKey as ArcadePlayApp['terminalGameKey'])
          : 'portal-hopper';

      const safeAccent =
        typeof accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : '#2563EB';
      const id = `play-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO arcade_play_apps (
          id, school_id, title, developer, category, age_rating, description,
          play_url, package_id, terminal_game_key, accent_color, approved_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        req.user!.schoolId,
        title.trim(),
        typeof developer === 'string' && developer.trim() ? developer.trim().slice(0, 60) : 'School Approved Studio',
        typeof category === 'string' && category.trim() ? category.trim().slice(0, 50) : 'STEM & Creative Play',
        typeof ageRating === 'string' && ageRating.trim() ? ageRating.trim().slice(0, 30) : 'Everyone',
        typeof description === 'string' && description.trim()
          ? description.trim().slice(0, 220)
          : 'Approved school-safe educational app linked with the Virtual Arcade Console.',
        urlCheck.normalized,
        urlCheck.packageId,
        gameKey,
        safeAccent,
        req.user!.sub,
        now
      );

      logAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.user!.schoolId,
        action: 'ARCADE_PLAY_APP_APPROVED',
        resourceType: 'arcade_play_app',
        resourceId: id,
        details: { title: title.trim(), packageId: urlCheck.packageId },
      });

      res.status(201).json({
        ok: true,
        app: {
          id,
          schoolId: req.user!.schoolId,
          title: title.trim(),
          developer:
            typeof developer === 'string' && developer.trim() ? developer.trim().slice(0, 60) : 'School Approved Studio',
          category:
            typeof category === 'string' && category.trim() ? category.trim().slice(0, 50) : 'STEM & Creative Play',
          ageRating: typeof ageRating === 'string' && ageRating.trim() ? ageRating.trim().slice(0, 30) : 'Everyone',
          description:
            typeof description === 'string' && description.trim()
              ? description.trim().slice(0, 220)
              : 'Approved school-safe educational app linked with the Virtual Arcade Console.',
          playUrl: urlCheck.normalized,
          packageId: urlCheck.packageId,
          terminalGameKey: gameKey,
          accentColor: safeAccent,
          approvedBy: req.user!.sub,
          createdAt: now,
        } satisfies ArcadePlayApp,
      });
    }
  );

  router.delete(
    '/api/arcade/play-catalog/:id',
    requireAuth,
    requireRole('admin', 'school', 'teacher', 'parent'),
    (req: AuthedRequest, res) => {
      const info = db
        .prepare('DELETE FROM arcade_play_apps WHERE id = ? AND school_id = ?')
        .run(req.params.id, req.user!.schoolId);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Approved Play app not found in this school.' });
        return;
      }
      logAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        schoolId: req.user!.schoolId,
        action: 'ARCADE_PLAY_APP_REMOVED',
        resourceType: 'arcade_play_app',
        resourceId: req.params.id,
      });
      res.json({ ok: true });
    }
  );

  return router;
}
