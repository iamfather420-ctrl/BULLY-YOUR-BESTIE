import crypto from 'node:crypto';
import type { Express } from 'express';
import { GoogleGenAI } from '@google/genai';
import { db, logAudit } from './db.ts';
import { requireAuth, requireRole, type AuthedRequest } from './auth.ts';
import { appendTamperEvidentAudit } from './safetySecurity.ts';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function awardStudentXpAndCredits(
  studentId: string,
  xpDelta: number,
  creditsDelta: number,
  reason: string,
  refType: string,
  refId?: string | null
): { totalXp: number; level: number; weeklyCredits: number } {
  const now = new Date().toISOString();
  const prevStreak = db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(studentId) as any;
  const nextXp = Number(prevStreak?.total_xp ?? 0) + Math.max(0, xpDelta);
  const nextLevel = Math.floor(nextXp / 100) + 1;
  db.prepare(
    `INSERT INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id) DO UPDATE SET
       total_xp = excluded.total_xp,
       level = excluded.level`
  ).run(
    studentId,
    Number(prevStreak?.current_streak ?? 0),
    Number(prevStreak?.longest_streak ?? 0),
    Number(prevStreak?.total_checkins ?? 0),
    nextXp,
    nextLevel,
    prevStreak?.last_checkin_date ?? null,
    prevStreak?.streak_badge ?? 'Rising Bulldog'
  );

  if (creditsDelta !== 0) {
    db.prepare('UPDATE student_profiles SET weekly_credits = MAX(0, weekly_credits + ?), updated_at = ? WHERE student_id = ?').run(
      creditsDelta,
      now,
      studentId
    );
  }
  const prof = db.prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?').get(studentId) as { weekly_credits?: number } | undefined;
  const balanceAfter = Number(prof?.weekly_credits ?? 0);
  if (creditsDelta !== 0) {
    db.prepare(
      `INSERT INTO economy_ledger (id, student_id, delta_credits, balance_after, reason, ref_type, ref_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(`eco-${crypto.randomUUID().slice(0, 10)}`, studentId, creditsDelta, balanceAfter, reason, refType, refId ?? null, now);
  }
  return { totalXp: nextXp, level: nextLevel, weeklyCredits: balanceAfter };
}

export function registerGameAndSchoolRoutes(app: Express): void {
  // ============================================================================
  // 1. AUTOMATIC TEACHER-DEVICE PROXIMITY ATTENDANCE DETECTION (NO STUDENT SELF-CLAIM)
  // ============================================================================
  app.post(
    '/api/proximity/teacher/auto-detect',
    requireAuth,
    requireRole('teacher', 'school', 'admin'),
    (req: AuthedRequest, res) => {
      const actorId = req.user!.sub;
      const schoolId = req.user!.schoolId;
      const {
        sessionId,
        classroomId,
        deviceId,
        studentIds,
        rssiReadings = {},
        periodNum,
      } = req.body ?? {};

      // 1. Resolve active session or auto-bind teacher's active registered classroom device
      let session: any = null;
      if (sessionId) {
        session = db
          .prepare('SELECT * FROM proximity_sessions WHERE id = ? AND school_id = ?')
          .get(String(sessionId), schoolId);
      }

      let device: any = null;
      if (session) {
        device = db
          .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ? AND is_active = 1 AND revoked_at IS NULL')
          .get(session.teacher_device_id, schoolId);
      } else if (deviceId) {
        device = db
          .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ? AND is_active = 1 AND revoked_at IS NULL')
          .get(String(deviceId), schoolId);
      } else {
        device = db
          .prepare(
            `SELECT * FROM teacher_devices
             WHERE school_id = ? AND is_active = 1 AND revoked_at IS NULL
             ORDER BY CASE WHEN teacher_id = ? THEN 0 ELSE 1 END, registered_at DESC
             LIMIT 1`
          )
          .get(schoolId, actorId);
      }

      if (!device) {
        res.status(400).json({
          error: 'No active registered teacher classroom device found. Register a teacher device before running automatic proximity detection.',
        });
        return;
      }

      const targetClassroomId = String(session?.classroom_id || classroomId || '').trim();
      if (!targetClassroomId) {
        res.status(400).json({ error: 'Classroom ID or open proximity session ID is required.' });
        return;
      }
      const classroom = db
        .prepare('SELECT * FROM classrooms WHERE id = ? AND school_id = ?')
        .get(targetClassroomId, schoolId) as any;
      if (!classroom) {
        res.status(404).json({ error: 'Classroom not found in your school.' });
        return;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const todayStr = nowIso.slice(0, 10);

      // Ensure an open proximity session exists bound to this teacher device
      if (!session || session.status !== 'open') {
        const newSessionId = `psess-${crypto.randomUUID().slice(0, 10)}`;
        const expiresIso = new Date(now.getTime() + 45 * 60_000).toISOString();
        const beaconToken = crypto.randomBytes(12).toString('hex');
        const fallbackCode = crypto.randomBytes(3).toString('hex').toUpperCase();
        db.prepare(
          `INSERT INTO proximity_sessions
           (id, school_id, classroom_id, teacher_id, teacher_device_id, schedule_title, room_code, ble_service_uuid, beacon_token, fallback_code, rssi_threshold, verification_window_mins, status, started_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, -75, 45, 'open', ?, ?)`
        ).run(
          newSessionId,
          schoolId,
          classroom.id,
          actorId,
          device.id,
          `${classroom.name} · Automatic Period Scan`,
          classroom.room_code,
          '0000b1e5-0000-1000-8000-00805f9b34fb',
          beaconToken,
          fallbackCode,
          nowIso,
          expiresIso
        );
        session = db.prepare('SELECT * FROM proximity_sessions WHERE id = ?').get(newSessionId);
      }

      const enrolledRows = db
        .prepare(
          `SELECT e.student_id, u.display_name, u.school_id, u.role
           FROM enrollments e
           JOIN users u ON u.id = e.student_id
           WHERE e.classroom_id = ? AND u.school_id = ? AND u.is_active = 1`
        )
        .all(classroom.id, schoolId) as Array<{ student_id: string; display_name: string; school_id: string; role: string }>;

      const requestedIds: string[] =
        Array.isArray(studentIds) && studentIds.length > 0
          ? studentIds.map(String)
          : enrolledRows.map((r) => r.student_id);

      const enrolledMap = new Map(enrolledRows.map((r) => [r.student_id, r]));
      const rssiThreshold = Number(session.rssi_threshold ?? -75);

      const detectedResults: Array<{
        studentId: string;
        studentName: string;
        rssiDbm: number;
        status: 'verified_auto' | 'already_verified' | 'out_of_range' | 'not_enrolled';
        xpAwarded: number;
      }> = [];

      for (const sid of requestedIds) {
        const student = enrolledMap.get(sid);
        if (!student) {
          detectedResults.push({ studentId: sid, studentName: sid, rssiDbm: -99, status: 'not_enrolled', xpAwarded: 0 });
          continue;
        }
        const measuredRssi = typeof rssiReadings[sid] === 'number' ? Number(rssiReadings[sid]) : -56;
        if (measuredRssi < rssiThreshold) {
          detectedResults.push({
            studentId: sid,
            studentName: student.display_name,
            rssiDbm: measuredRssi,
            status: 'out_of_range',
            xpAwarded: 0,
          });
          continue;
        }

        // Check schedule match for period number
        const tt = db
          .prepare('SELECT * FROM timetables WHERE student_id = ? AND classroom_id = ? LIMIT 1')
          .get(sid, classroom.id) as any;
        const resolvedPeriodNum = Number(periodNum ?? tt?.period_num ?? 1);

        const existingRec = db
          .prepare('SELECT id FROM proximity_attendance WHERE session_id = ? AND student_id = ?')
          .get(session.id, sid);
        const existingLog = db
          .prepare('SELECT id FROM attendance_logs WHERE student_id = ? AND attendance_date = ? AND period_num = ?')
          .get(sid, todayStr, resolvedPeriodNum);

        if (existingRec && existingLog) {
          detectedResults.push({
            studentId: sid,
            studentName: student.display_name,
            rssiDbm: measuredRssi,
            status: 'already_verified',
            xpAwarded: 0,
          });
          continue;
        }

        const xpReward = 25;
        if (!existingRec) {
          db.prepare(
            `INSERT INTO proximity_attendance
             (id, session_id, student_id, school_id, classroom_id, teacher_id, verification_method, verification_status, rssi_dbm, signal_quality, device_note, verified_at)
             VALUES (?, ?, ?, ?, ?, ?, 'ble_proximity', 'verified', ?, ?, ?, ?)`
          ).run(
            `prec-${crypto.randomUUID().slice(0, 10)}`,
            session.id,
            sid,
            schoolId,
            classroom.id,
            actorId,
            measuredRssi,
            measuredRssi >= -60 ? 'Excellent (In Classroom)' : 'Good (In Range)',
            `Automatically detected by ${device.device_label} (${device.ble_identifier})`,
            nowIso
          );
        }

        if (!existingLog) {
          const attId = `att-${crypto.randomUUID().slice(0, 10)}`;
          db.prepare(
            `INSERT INTO attendance_logs
             (id, student_id, school_id, timetable_entry_id, attendance_date, period_num, class_title, academy_location, status, xp_earned, mood_note, checked_in_at, verified_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'on_time', ?, ?, ?, ?)`
          ).run(
            attId,
            sid,
            schoolId,
            tt?.id ?? null,
            todayStr,
            resolvedPeriodNum,
            classroom.name,
            `${classroom.academy_zone} · ${classroom.room_code}`,
            xpReward,
            `Automatic proximity detection (${measuredRssi} dBm)`,
            nowIso,
            device.device_label
          );

          // Update streak + total_checkins + XP + credits automatically
          const prev = db.prepare('SELECT * FROM attendance_streaks WHERE student_id = ?').get(sid) as any;
          const yesterdayStr = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
          let nextStreak = Number(prev?.current_streak ?? 0);
          if (!prev?.last_checkin_date) nextStreak = 1;
          else if (prev.last_checkin_date === todayStr) nextStreak = Math.max(1, nextStreak);
          else if (prev.last_checkin_date === yesterdayStr) nextStreak += 1;
          else nextStreak = 1;
          const nextCheckins = Number(prev?.total_checkins ?? 0) + 1;
          const nextLongest = Math.max(Number(prev?.longest_streak ?? 0), nextStreak);
          const nextXp = Number(prev?.total_xp ?? 0) + xpReward;
          const nextLevel = Math.floor(nextXp / 100) + 1;

          db.prepare(
            `INSERT INTO attendance_streaks (student_id, current_streak, longest_streak, total_checkins, total_xp, level, last_checkin_date, streak_badge)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(student_id) DO UPDATE SET
               current_streak = excluded.current_streak,
               longest_streak = excluded.longest_streak,
               total_checkins = excluded.total_checkins,
               total_xp = excluded.total_xp,
               level = excluded.level,
               last_checkin_date = excluded.last_checkin_date`
          ).run(sid, nextStreak, nextLongest, nextCheckins, nextXp, nextLevel, todayStr, prev?.streak_badge || 'Steady Arrival Explorer');

          awardStudentXpAndCredits(sid, 0, 10, `Automatic Classroom Attendance: ${classroom.name}`, 'auto_attendance', attId);

          db.prepare(
            `INSERT INTO notifications (id, user_id, category, title, body, link_route, is_read, created_at)
             VALUES (?, ?, 'attendance', ?, ?, 'agenda', 0, ?)`
          ).run(
            `notif-auto-${crypto.randomUUID().slice(0, 8)}`,
            sid,
            `Automatic Attendance Verified · +${xpReward} XP`,
            `Your presence in ${classroom.name} (${classroom.room_code}) was automatically confirmed by ${device.device_label}. +${xpReward} XP & +10 Credits awarded!`,
            nowIso
          );
        }

        detectedResults.push({
          studentId: sid,
          studentName: student.display_name,
          rssiDbm: measuredRssi,
          status: 'verified_auto',
          xpAwarded: xpReward,
        });
      }

      db.prepare('UPDATE teacher_devices SET last_seen_at = ? WHERE id = ?').run(nowIso, device.id);

      appendTamperEvidentAudit({
        actorId,
        actorRole: req.user!.role,
        schoolId,
        action: 'TEACHER_DEVICE_AUTO_PROXIMITY_DETECT',
        resourceType: 'proximity_session',
        resourceId: session.id,
        reason: `Automatic classroom proximity scan by ${device.device_label}`,
        resultSummary: `Verified ${detectedResults.filter((r) => r.status === 'verified_auto').length} student(s) in ${classroom.name}`,
      });

      res.status(200).json({
        ok: true,
        sessionId: session.id,
        deviceLabel: device.device_label,
        classroomName: classroom.name,
        verifiedCount: detectedResults.filter((r) => r.status === 'verified_auto').length,
        results: detectedResults,
      });
    }
  );

  // ============================================================================
  // 2. AVATAR & MULTI-OUTFIT PRESET STUDIO
  // ============================================================================
  app.get('/api/game/avatar', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const row = db.prepare('SELECT * FROM avatar_customization WHERE student_id = ?').get(sid) as any;
    const presets = db
      .prepare('SELECT * FROM avatar_saved_outfits WHERE student_id = ? ORDER BY is_active DESC, updated_at DESC')
      .all(sid) as any[];
    res.json({
      avatar: row
        ? {
            studentId: row.student_id,
            skinTone: row.skin_tone,
            hairStyle: row.hair_style,
            hairColor: row.hair_color,
            faceExpression: row.face_expression || 'friendly',
            outfitStyle: row.outfit_style,
            outfitColor: row.outfit_color,
            bottomStyle: row.bottom_style || 'jeans',
            bottomColor: row.bottom_color || '#1E293B',
            shoeStyle: row.shoe_style || 'sneakers',
            shoeColor: row.shoe_color || '#F8FAFC',
            accessory: row.accessory,
            pose: row.pose || 'idle',
            miraName: row.mira_name,
            miraStyle: row.mira_style,
            miraOutfit: row.mira_outfit,
            miraHair: row.mira_hair,
            miraAccessory: row.mira_accessory,
            miraVoice: row.mira_voice,
            miraTone: row.mira_tone,
            miraInterests: safeJsonParse<string[]>(row.mira_interests_json, []),
          }
        : null,
      outfits: presets.map((p) => ({
        id: p.id,
        studentId: p.student_id,
        slotName: p.slot_name,
        skinTone: p.skin_tone,
        hairStyle: p.hair_style,
        hairColor: p.hair_color,
        faceExpression: p.face_expression,
        outfitStyle: p.outfit_style,
        outfitColor: p.outfit_color,
        bottomStyle: p.bottom_style,
        bottomColor: p.bottom_color,
        shoeStyle: p.shoe_style,
        shoeColor: p.shoe_color,
        accessory: p.accessory,
        pose: p.pose,
        isActive: Boolean(p.is_active),
        updatedAt: p.updated_at,
      })),
    });
  });

  app.put('/api/game/avatar', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const b = req.body ?? {};
    const now = new Date().toISOString();
    const prev = db.prepare('SELECT * FROM avatar_customization WHERE student_id = ?').get(sid) as any;

    const skinTone = typeof b.skinTone === 'string' ? b.skinTone.slice(0, 20) : prev?.skin_tone || '#DDA885';
    const hairStyle = typeof b.hairStyle === 'string' ? b.hairStyle.slice(0, 24) : prev?.hair_style || 'curly';
    const hairColor = typeof b.hairColor === 'string' ? b.hairColor.slice(0, 20) : prev?.hair_color || '#2E231D';
    const faceExpression = typeof b.faceExpression === 'string' ? b.faceExpression.slice(0, 24) : prev?.face_expression || 'friendly';
    const outfitStyle = typeof b.outfitStyle === 'string' ? b.outfitStyle.slice(0, 24) : prev?.outfit_style || 'hoodie';
    const outfitColor = typeof b.outfitColor === 'string' ? b.outfitColor.slice(0, 20) : prev?.outfit_color || '#4F46E5';
    const bottomStyle = typeof b.bottomStyle === 'string' ? b.bottomStyle.slice(0, 24) : prev?.bottom_style || 'jeans';
    const bottomColor = typeof b.bottomColor === 'string' ? b.bottomColor.slice(0, 20) : prev?.bottom_color || '#1E293B';
    const shoeStyle = typeof b.shoeStyle === 'string' ? b.shoeStyle.slice(0, 24) : prev?.shoe_style || 'sneakers';
    const shoeColor = typeof b.shoeColor === 'string' ? b.shoeColor.slice(0, 20) : prev?.shoe_color || '#F8FAFC';
    const accessory = typeof b.accessory === 'string' ? b.accessory.slice(0, 24) : prev?.accessory || 'headphones';
    const pose = typeof b.pose === 'string' ? b.pose.slice(0, 24) : prev?.pose || 'idle';

    db.prepare(
      `INSERT INTO avatar_customization
       (student_id, skin_tone, hair_style, hair_color, face_expression, outfit_style, outfit_color, bottom_style, bottom_color, shoe_style, shoe_color, accessory, pose, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id) DO UPDATE SET
         skin_tone = excluded.skin_tone,
         hair_style = excluded.hair_style,
         hair_color = excluded.hair_color,
         face_expression = excluded.face_expression,
         outfit_style = excluded.outfit_style,
         outfit_color = excluded.outfit_color,
         bottom_style = excluded.bottom_style,
         bottom_color = excluded.bottom_color,
         shoe_style = excluded.shoe_style,
         shoe_color = excluded.shoe_color,
         accessory = excluded.accessory,
         pose = excluded.pose,
         updated_at = excluded.updated_at`
    ).run(sid, skinTone, hairStyle, hairColor, faceExpression, outfitStyle, outfitColor, bottomStyle, bottomColor, shoeStyle, shoeColor, accessory, pose, now);

    res.json({ ok: true, updatedAt: now });
  });

  app.post('/api/game/outfits', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const b = req.body ?? {};
    const slotName = String(b.slotName || '').trim().slice(0, 48);
    if (slotName.length < 2) {
      res.status(400).json({ error: 'Outfit preset name must be at least 2 characters.' });
      return;
    }
    const id = `out-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare('UPDATE avatar_saved_outfits SET is_active = 0 WHERE student_id = ?').run(sid);
    db.prepare(
      `INSERT INTO avatar_saved_outfits
       (id, student_id, slot_name, skin_tone, hair_style, hair_color, face_expression, outfit_style, outfit_color, bottom_style, bottom_color, shoe_style, shoe_color, accessory, pose, is_active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      id,
      sid,
      slotName,
      String(b.skinTone || '#DDA885'),
      String(b.hairStyle || 'curly'),
      String(b.hairColor || '#2E231D'),
      String(b.faceExpression || 'friendly'),
      String(b.outfitStyle || 'hoodie'),
      String(b.outfitColor || '#6366F1'),
      String(b.bottomStyle || 'jeans'),
      String(b.bottomColor || '#1E293B'),
      String(b.shoeStyle || 'sneakers'),
      String(b.shoeColor || '#F8FAFC'),
      String(b.accessory || 'headphones'),
      String(b.pose || 'idle'),
      now
    );
    res.status(201).json({ id, slotName });
  });

  app.post('/api/game/outfits/:id/equip', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const outfit = db
      .prepare('SELECT * FROM avatar_saved_outfits WHERE id = ? AND student_id = ?')
      .get(req.params.id, sid) as any;
    if (!outfit) {
      res.status(404).json({ error: 'Saved outfit preset not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE avatar_saved_outfits SET is_active = 0 WHERE student_id = ?').run(sid);
    db.prepare('UPDATE avatar_saved_outfits SET is_active = 1, updated_at = ? WHERE id = ?').run(now, outfit.id);
    db.prepare(
      `UPDATE avatar_customization
       SET skin_tone = ?, hair_style = ?, hair_color = ?, face_expression = ?, outfit_style = ?, outfit_color = ?, bottom_style = ?, bottom_color = ?, shoe_style = ?, shoe_color = ?, accessory = ?, pose = ?, updated_at = ?
       WHERE student_id = ?`
    ).run(
      outfit.skin_tone,
      outfit.hair_style,
      outfit.hair_color,
      outfit.face_expression,
      outfit.outfit_style,
      outfit.outfit_color,
      outfit.bottom_style,
      outfit.bottom_color,
      outfit.shoe_style,
      outfit.shoe_color,
      outfit.accessory,
      outfit.pose,
      now,
      sid
    );
    res.json({ ok: true, equippedId: outfit.id });
  });

  app.delete('/api/game/outfits/:id', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const info = db.prepare('DELETE FROM avatar_saved_outfits WHERE id = ? AND student_id = ?').run(req.params.id, sid);
    if (!info.changes) {
      res.status(404).json({ error: 'Outfit preset not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ============================================================================
  // 3. SERVER-VALIDATED VIRTUAL ECONOMY, SHOP & INVENTORY
  // ============================================================================
  app.get('/api/game/shop', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const prof = db.prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?').get(sid) as { weekly_credits?: number } | undefined;
    const catalog = db.prepare('SELECT * FROM shop_catalog_items ORDER BY category ASC, price_credits ASC').all() as any[];
    const invRows = db.prepare('SELECT item_key, equipped FROM student_inventory WHERE student_id = ?').all(sid) as Array<{ item_key: string; equipped: number }>;
    const invMap = new Map(invRows.map((r) => [r.item_key, Boolean(r.equipped)]));
    const ledger = db
      .prepare('SELECT * FROM economy_ledger WHERE student_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(sid) as any[];

    res.json({
      credits: Number(prof?.weekly_credits ?? 0),
      items: catalog.map((c) => ({
        id: c.id,
        category: c.category,
        itemKey: c.item_key,
        name: c.name,
        description: c.description,
        priceCredits: Number(c.price_credits),
        rarity: c.rarity,
        previewColor: c.preview_color,
        meta: safeJsonParse<Record<string, string>>(c.meta_json, {}),
        owned: invMap.has(c.item_key),
        equipped: Boolean(invMap.get(c.item_key)),
      })),
      ledger: ledger.map((l) => ({
        id: l.id,
        studentId: l.student_id,
        deltaCredits: Number(l.delta_credits),
        balanceAfter: Number(l.balance_after),
        reason: l.reason,
        refType: l.ref_type,
        refId: l.ref_id,
        createdAt: l.created_at,
      })),
    });
  });

  app.post('/api/game/shop/purchase', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const itemKey = String(req.body?.itemKey || '').trim();
    const item = db.prepare('SELECT * FROM shop_catalog_items WHERE item_key = ?').get(itemKey) as any;
    if (!item) {
      res.status(404).json({ error: 'Shop item not found.' });
      return;
    }

    const alreadyOwned = db.prepare('SELECT id FROM student_inventory WHERE student_id = ? AND item_key = ?').get(sid, itemKey);
    if (alreadyOwned) {
      res.status(409).json({ error: 'You already own this item.' });
      return;
    }

    const now = new Date().toISOString();
    try {
      const result = db.transaction(() => {
        const prof = db.prepare('SELECT weekly_credits FROM student_profiles WHERE student_id = ?').get(sid) as { weekly_credits?: number } | undefined;
        const currentCredits = Number(prof?.weekly_credits ?? 0);
        const price = Number(item.price_credits);
        if (currentCredits < price) {
          throw new Error('INSUFFICIENT_CREDITS');
        }
        const nextBalance = currentCredits - price;
        db.prepare('UPDATE student_profiles SET weekly_credits = ?, updated_at = ? WHERE student_id = ?').run(nextBalance, now, sid);
        db.prepare(
          `INSERT INTO student_inventory (id, student_id, item_key, equipped, acquired_at)
           VALUES (?, ?, ?, 1, ?)`
        ).run(`inv-${crypto.randomUUID().slice(0, 10)}`, sid, itemKey, now);
        db.prepare(
          `INSERT INTO economy_ledger (id, student_id, delta_credits, balance_after, reason, ref_type, ref_id, created_at)
           VALUES (?, ?, ?, ?, ?, 'shop_purchase', ?, ?)`
        ).run(`eco-${crypto.randomUUID().slice(0, 10)}`, sid, -price, nextBalance, `Purchased ${item.name}`, item.id, now);

        const meta = safeJsonParse<Record<string, string>>(item.meta_json, {});
        // Automatically connect purchased outfits/accessories/furniture to live Avatar & Bedroom!
        if (item.category === 'outfit' && meta.outfitStyle) {
          db.prepare('UPDATE avatar_customization SET outfit_style = ?, outfit_color = ?, updated_at = ? WHERE student_id = ?').run(
            meta.outfitStyle,
            meta.outfitColor || item.preview_color,
            now,
            sid
          );
        } else if (item.category === 'accessory' && meta.accessory) {
          db.prepare('UPDATE avatar_customization SET accessory = ?, updated_at = ? WHERE student_id = ?').run(meta.accessory, now, sid);
        } else if ((item.category === 'furniture' || item.category === 'collectible') && meta.furnitureType) {
          const room = db.prepare('SELECT furniture_json, collectibles_json FROM digital_bedrooms WHERE student_id = ?').get(sid) as any;
          if (room) {
            const furn = safeJsonParse<any[]>(room.furniture_json, []);
            const colls = safeJsonParse<string[]>(room.collectibles_json, []);
            furn.push({
              id: `shop-f-${crypto.randomUUID().slice(0, 6)}`,
              type: meta.furnitureType,
              label: meta.label || item.name,
              x: Number(((furn.length % 3) - 1) * 2.1),
              y: 0,
              z: 2.2,
              rotationY: 0,
              color: meta.color || item.preview_color,
            });
            if (!colls.includes(item.name)) colls.push(item.name);
            db.prepare('UPDATE digital_bedrooms SET furniture_json = ?, collectibles_json = ?, updated_at = ? WHERE student_id = ?').run(
              JSON.stringify(furn),
              JSON.stringify(colls),
              now,
              sid
            );
          }
        }
        return { balanceAfter: nextBalance };
      })();

      logAudit({ actorId: sid, actorRole: req.user!.role, schoolId: req.user!.schoolId, action: 'SHOP_PURCHASE', resourceType: 'shop_item', resourceId: itemKey });
      res.status(201).json({ ok: true, itemKey, itemName: item.name, balanceAfter: result.balanceAfter });
    } catch (err) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_CREDITS') {
        res.status(400).json({ error: 'Not enough credits yet! Earn credits through automatic class attendance, stories, missions, and lessons.' });
        return;
      }
      throw err;
    }
  });

  app.post('/api/game/inventory/:itemKey/equip', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const itemKey = String(req.params.itemKey || '');
    const owned = db.prepare('SELECT id FROM student_inventory WHERE student_id = ? AND item_key = ?').get(sid, itemKey);
    if (!owned) {
      res.status(403).json({ error: 'You do not own this item yet.' });
      return;
    }
    const item = db.prepare('SELECT * FROM shop_catalog_items WHERE item_key = ?').get(itemKey) as any;
    const meta = safeJsonParse<Record<string, string>>(item?.meta_json, {});
    const now = new Date().toISOString();
    if (item?.category === 'outfit' && meta.outfitStyle) {
      db.prepare('UPDATE avatar_customization SET outfit_style = ?, outfit_color = ?, updated_at = ? WHERE student_id = ?').run(
        meta.outfitStyle,
        meta.outfitColor || item.preview_color,
        now,
        sid
      );
    } else if (item?.category === 'accessory' && meta.accessory) {
      db.prepare('UPDATE avatar_customization SET accessory = ?, updated_at = ? WHERE student_id = ?').run(meta.accessory, now, sid);
    }
    db.prepare('UPDATE student_inventory SET equipped = 1 WHERE student_id = ? AND item_key = ?').run(sid, itemKey);
    res.json({ ok: true, itemKey });
  });

  // ============================================================================
  // 4. DYNAMIC STORY & MISSION ENGINE
  // ============================================================================
  app.get('/api/game/stories', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const chapters = db.prepare('SELECT * FROM story_chapters').all() as any[];
    const progressRows = db.prepare('SELECT chapter_id, choice_id, completed_at FROM student_story_progress WHERE student_id = ?').all(sid) as any[];
    const progMap = new Map(progressRows.map((p) => [p.chapter_id, p]));
    const missions = db.prepare('SELECT * FROM student_missions WHERE student_id = ? ORDER BY status ASC, id ASC').all(sid) as any[];

    res.json({
      chapters: chapters.map((c) => {
        const pr = progMap.get(c.id);
        return {
          id: c.id,
          location: c.location,
          title: c.title,
          npcName: c.npc_name,
          npcRole: c.npc_role,
          npcAccentColor: c.npc_accent_color,
          scenePrompt: c.scene_prompt,
          choices: safeJsonParse(c.choices_json, []),
          completedChoiceId: pr?.choice_id ?? null,
          completedAt: pr?.completed_at ?? null,
        };
      }),
      missions: missions.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        category: m.category,
        targetSection: m.target_section,
        xpReward: Number(m.xp_reward),
        creditReward: Number(m.credit_reward),
        status: m.status,
        completedAt: m.completed_at,
      })),
    });
  });

  app.post('/api/game/stories/:id/choice', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const chapterId = String(req.params.id || '');
    const choiceId = String(req.body?.choiceId || '');
    const chapter = db.prepare('SELECT * FROM story_chapters WHERE id = ?').get(chapterId) as any;
    if (!chapter) {
      res.status(404).json({ error: 'Story chapter not found.' });
      return;
    }
    const choices = safeJsonParse<any[]>(chapter.choices_json, []);
    const choice = choices.find((c) => c.id === choiceId);
    if (!choice) {
      res.status(400).json({ error: 'Invalid story choice.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = db.prepare('SELECT id FROM student_story_progress WHERE student_id = ? AND chapter_id = ?').get(sid, chapterId);
    let rewards = { xpAwarded: 0, creditsAwarded: 0 };

    if (!existing) {
      db.prepare(
        `INSERT INTO student_story_progress (id, student_id, chapter_id, choice_id, completed_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(`stp-${crypto.randomUUID().slice(0, 10)}`, sid, chapterId, choiceId, now);
      awardStudentXpAndCredits(sid, Number(choice.xpReward || 25), Number(choice.creditReward || 12), `Story Chapter: ${chapter.title}`, 'story', chapterId);
      rewards = { xpAwarded: Number(choice.xpReward || 25), creditsAwarded: Number(choice.creditReward || 12) };
      if (choice.unlockItemKey) {
        db.prepare(`INSERT OR IGNORE INTO student_inventory (id, student_id, item_key, equipped, acquired_at) VALUES (?, ?, ?, 0, ?)`).run(
          `inv-story-${crypto.randomUUID().slice(0, 8)}`,
          sid,
          choice.unlockItemKey,
          now
        );
      }
    } else {
      db.prepare('UPDATE student_story_progress SET choice_id = ?, completed_at = ? WHERE student_id = ? AND chapter_id = ?').run(
        choiceId,
        now,
        sid,
        chapterId
      );
    }

    res.json({ ok: true, choice, ...rewards });
  });

  app.post('/api/game/missions/:id/complete', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const mission = db.prepare('SELECT * FROM student_missions WHERE id = ? AND student_id = ?').get(req.params.id, sid) as any;
    if (!mission) {
      res.status(404).json({ error: 'Mission not found.' });
      return;
    }
    if (mission.status === 'completed') {
      res.json({ ok: true, alreadyCompleted: true, xpAwarded: 0, creditsAwarded: 0 });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE student_missions SET status = 'completed', completed_at = ? WHERE id = ?`).run(now, mission.id);
    const updated = awardStudentXpAndCredits(sid, Number(mission.xp_reward), Number(mission.credit_reward), `Mission Completed: ${mission.title}`, 'mission', mission.id);
    res.json({ ok: true, xpAwarded: Number(mission.xp_reward), creditsAwarded: Number(mission.credit_reward), ...updated });
  });

  // ============================================================================
  // 5. INTERACTIVE CLASSROOM WHITEBOARD (DISTINCT FROM SCHOOL VIDEO BOARD)
  // ============================================================================
  app.get('/api/whiteboard/list', requireAuth, (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const role = req.user!.role;
    const uid = req.user!.sub;

    let classrooms: any[] = [];
    if (role === 'student' || role === 'guest') {
      classrooms = db
        .prepare(
          `SELECT c.id, c.name, c.subject, c.room_code, c.teacher_id
           FROM classrooms c
           JOIN enrollments e ON e.classroom_id = c.id
           WHERE e.student_id = ? AND c.school_id = ?
           ORDER BY c.name ASC`
        )
        .all(uid, schoolId) as any[];
      if (classrooms.length === 0) {
        classrooms = db
          .prepare('SELECT id, name, subject, room_code, teacher_id FROM classrooms WHERE school_id = ? ORDER BY name ASC')
          .all(schoolId) as any[];
      }
    } else {
      classrooms = db
        .prepare('SELECT id, name, subject, room_code, teacher_id FROM classrooms WHERE school_id = ? ORDER BY name ASC')
        .all(schoolId) as any[];
    }

    const boards = classrooms.map((c) => {
      const wb = db.prepare('SELECT * FROM classroom_whiteboards WHERE classroom_id = ?').get(c.id) as any;
      return {
        classroomId: c.id,
        classroomName: c.name,
        subject: c.subject,
        roomCode: c.room_code,
        schoolId,
        updatedBy: wb?.updated_by || c.teacher_id,
        updatedByName: wb?.updated_by_name && String(wb.updated_by_name).trim() ? wb.updated_by_name : 'Classroom Teacher',
        lessonTitle: wb?.lesson_title || `${c.name} — Live Lesson Board`,
        notesMarkdown: wb?.notes_markdown || '• Teacher lesson notes will appear live here during class.',
        assignmentSummary: wb?.assignment_summary || '',
        practiceQuestions: safeJsonParse(wb?.practice_questions_json, []),
        drawingStrokes: safeJsonParse(wb?.drawing_strokes_json, []),
        activeDiagram: wb?.active_diagram || 'none',
        updatedAt: wb?.updated_at || new Date().toISOString(),
      };
    });

    res.json({ whiteboards: boards });
  });

  app.put(
    '/api/whiteboard/:classroomId',
    requireAuth,
    requireRole('teacher', 'school', 'admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.user!.schoolId;
      const classroomId = String(req.params.classroomId || '');
      const cls = db.prepare('SELECT * FROM classrooms WHERE id = ? AND school_id = ?').get(classroomId, schoolId) as any;
      if (!cls) {
        res.status(404).json({ error: 'Classroom not found in your school.' });
        return;
      }
      const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(req.user!.sub) as { display_name?: string } | undefined;
      const b = req.body ?? {};
      const lessonTitle = String(b.lessonTitle || `${cls.name} Lesson`).trim().slice(0, 140);
      const notesMarkdown = String(b.notesMarkdown || '').trim().slice(0, 4000);
      const assignmentSummary = String(b.assignmentSummary || '').trim().slice(0, 1000);
      const practiceQuestions = Array.isArray(b.practiceQuestions) ? b.practiceQuestions.slice(0, 8) : [];
      const drawingStrokes = Array.isArray(b.drawingStrokes) ? b.drawingStrokes.slice(0, 200) : [];
      const activeDiagram = ['none', 'fraction-bars', 'bridge-truss', 'story-arc', 'solar-cycle'].includes(b.activeDiagram)
        ? b.activeDiagram
        : 'none';
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO classroom_whiteboards
         (classroom_id, school_id, updated_by, updated_by_name, lesson_title, notes_markdown, assignment_summary, practice_questions_json, drawing_strokes_json, active_diagram, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(classroom_id) DO UPDATE SET
           updated_by = excluded.updated_by,
           updated_by_name = excluded.updated_by_name,
           lesson_title = excluded.lesson_title,
           notes_markdown = excluded.notes_markdown,
           assignment_summary = excluded.assignment_summary,
           practice_questions_json = excluded.practice_questions_json,
           drawing_strokes_json = excluded.drawing_strokes_json,
           active_diagram = excluded.active_diagram,
           updated_at = excluded.updated_at`
      ).run(
        classroomId,
        schoolId,
        req.user!.sub,
        actor?.display_name || 'Classroom Teacher',
        lessonTitle,
        notesMarkdown,
        assignmentSummary,
        JSON.stringify(practiceQuestions),
        JSON.stringify(drawingStrokes),
        activeDiagram,
        now
      );

      logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId, action: 'WHITEBOARD_UPDATED', resourceType: 'classroom_whiteboard', resourceId: classroomId });
      res.json({ ok: true, classroomId, updatedAt: now });
    }
  );

  // ============================================================================
  // 6. SCHOOL VIDEO BOARD (CAMPUS BROADCAST SYSTEM)
  // ============================================================================
  app.get('/api/school/video-board', requireAuth, (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const rows = db
      .prepare(
        `SELECT * FROM school_video_board_items
         WHERE school_id = ? AND is_active = 1
         ORDER BY is_pinned DESC, created_at DESC`
      )
      .all(schoolId) as any[];
    res.json({
      items: rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        authorId: r.author_id,
        authorName: r.author_name && String(r.author_name).trim() ? r.author_name : 'School Administration',
        category: r.category,
        title: r.title,
        subtitle: r.subtitle,
        description: r.description,
        scheduleLabel: r.schedule_label,
        eventDate: r.event_date,
        audience: r.audience,
        mediaTheme: r.media_theme,
        scenes: safeJsonParse(r.scenes_json, []),
        linkedLessonId: r.linked_lesson_id,
        isPinned: Boolean(r.is_pinned),
        isActive: Boolean(r.is_active),
        createdAt: r.created_at,
      })),
    });
  });

  app.post(
    '/api/school/video-board',
    requireAuth,
    requireRole('school', 'teacher', 'admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.user!.schoolId;
      const b = req.body ?? {};
      const title = String(b.title || '').trim().slice(0, 140);
      const description = String(b.description || '').trim().slice(0, 1500);
      if (title.length < 3 || description.length < 5) {
        res.status(400).json({ error: 'Broadcast title and description are required.' });
        return;
      }
      const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(req.user!.sub) as { display_name?: string } | undefined;
      const id = `vb-${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      const category = ['announcement', 'sports', 'event', 'schedule', 'educational_video'].includes(b.category) ? b.category : 'announcement';
      const audience = ['all', 'students', 'parents', 'teachers'].includes(b.audience) ? b.audience : 'all';
      const mediaTheme = ['royal-violet', 'stadium-gold', 'science-emerald', 'arts-rose', 'campus-sky'].includes(b.mediaTheme)
        ? b.mediaTheme
        : 'royal-violet';
      const scenes =
        Array.isArray(b.scenes) && b.scenes.length > 0
          ? b.scenes.slice(0, 6)
          : [
              {
                id: `sc-${crypto.randomUUID().slice(0, 6)}`,
                heading: title.toUpperCase().slice(0, 44),
                narration: description,
                visualCaption: String(b.subtitle || b.scheduleLabel || 'School Video Board Live'),
                accentColor: mediaTheme === 'stadium-gold' ? '#F59E0B' : mediaTheme === 'science-emerald' ? '#10B981' : '#6366F1',
                durationSec: 8,
              },
            ];

      db.prepare(
        `INSERT INTO school_video_board_items
         (id, school_id, author_id, author_name, category, title, subtitle, description, schedule_label, event_date, audience, media_theme, scenes_json, linked_lesson_id, is_pinned, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        id,
        schoolId,
        req.user!.sub,
        actor?.display_name || 'School Staff',
        category,
        title,
        String(b.subtitle || '').trim().slice(0, 180),
        description,
        String(b.scheduleLabel || '').trim().slice(0, 80),
        String(b.eventDate || now.slice(0, 10)).trim().slice(0, 20),
        audience,
        mediaTheme,
        JSON.stringify(scenes),
        b.linkedLessonId ? String(b.linkedLessonId) : null,
        b.isPinned ? 1 : 0,
        now
      );

      logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId, action: 'VIDEO_BOARD_PUBLISHED', resourceType: 'school_video_board', resourceId: id });
      res.status(201).json({ id, title });
    }
  );

  app.delete(
    '/api/school/video-board/:id',
    requireAuth,
    requireRole('school', 'teacher', 'admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.user!.schoolId;
      const info = db.prepare('DELETE FROM school_video_board_items WHERE id = ? AND school_id = ?').run(req.params.id, schoolId);
      if (!info.changes) {
        res.status(404).json({ error: 'Video board item not found.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ============================================================================
  // 7. TEACHER AI EDUCATIONAL VIDEO & LESSON CREATION STUDIO
  // ============================================================================
  app.get('/api/video-lessons', requireAuth, (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const role = req.user!.role;
    const uid = req.user!.sub;

    let rows: any[] = [];
    if (role === 'student' || role === 'guest') {
      rows = db
        .prepare(
          `SELECT l.*, c.name as classroom_name,
                  (SELECT COUNT(*) FROM student_video_lesson_completions vc WHERE vc.lesson_id = l.id) as completion_count,
                  (SELECT score FROM student_video_lesson_completions vc WHERE vc.lesson_id = l.id AND vc.student_id = ?) as student_score
           FROM teacher_video_lessons l
           JOIN classrooms c ON c.id = l.classroom_id
           JOIN enrollments e ON e.classroom_id = l.classroom_id AND e.student_id = ?
           WHERE l.school_id = ? AND l.published_to_classroom = 1
           ORDER BY l.created_at DESC`
        )
        .all(uid, uid, schoolId) as any[];
    } else {
      rows = db
        .prepare(
          `SELECT l.*, c.name as classroom_name,
                  (SELECT COUNT(*) FROM student_video_lesson_completions vc WHERE vc.lesson_id = l.id) as completion_count
           FROM teacher_video_lessons l
           JOIN classrooms c ON c.id = l.classroom_id
           WHERE l.school_id = ?
           ORDER BY l.created_at DESC`
        )
        .all(schoolId) as any[];
    }

    res.json({
      lessons: rows.map((l) => ({
        id: l.id,
        schoolId: l.school_id,
        classroomId: l.classroom_id,
        classroomName: l.classroom_name,
        teacherId: l.teacher_id,
        teacherName: l.teacher_name && String(l.teacher_name).trim() ? l.teacher_name : 'Classroom Teacher',
        title: l.title,
        subject: l.subject,
        learningLevel: l.learning_level,
        instructions: l.instructions,
        scenes: safeJsonParse(l.scenes_json, []),
        quiz: safeJsonParse(l.quiz_json, []),
        publishedToClassroom: Boolean(l.published_to_classroom),
        publishedToVideoBoard: Boolean(l.published_to_video_board),
        completionCount: Number(l.completion_count ?? 0),
        studentCompleted: typeof l.student_score === 'number',
        studentScore: typeof l.student_score === 'number' ? l.student_score : null,
        createdAt: l.created_at,
        updatedAt: l.updated_at,
      })),
    });
  });

  app.post(
    '/api/teacher/video-lessons/generate',
    requireAuth,
    requireRole('teacher', 'school', 'admin'),
    async (req: AuthedRequest, res) => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'AI video lesson generation requires a server-side GEMINI_API_KEY. You can still compose and publish multi-scene lessons manually in the editor below.',
        });
        return;
      }

      const { topic, subject = 'General', learningLevel = 'Grade-Level', instructions = '' } = req.body ?? {};
      if (typeof topic !== 'string' || topic.trim().length < 3) {
        res.status(400).json({ error: 'Please enter a lesson topic (at least 3 characters).' });
        return;
      }

      try {
        const ai = new GoogleGenAI({ apiKey });
        const prompt = `You are a master K-12 instructional designer creating an engaging, age-appropriate, teaching-first educational video lesson storyboard.
Topic: ${topic.trim()}
Subject: ${String(subject).trim()}
Learning Level: ${String(learningLevel).trim()}
Teacher Instructions: ${String(instructions).trim() || 'Explain concepts clearly with visual analogies and guiding checkpoints.'}

Return STRICT JSON matching this exact shape (no markdown fences):
{
  "title": "Engaging lesson title",
  "scenes": [
    {
      "sceneNumber": 1,
      "title": "Short scene title",
      "visualPrompt": "Vivid visual description of what animates on screen",
      "diagramType": "concept-map",
      "narrationScript": "Warm, natural teacher voiceover script (2-3 sentences)",
      "keyTakeaway": "1 clear sentence takeaway",
      "durationSec": 18
    }
  ],
  "quiz": [
    {
      "id": "q1",
      "question": "Check-for-understanding question",
      "options": ["Option A", "Option B", "Option C"],
      "correctIndex": 0,
      "explanation": "Encouraging explanation"
    }
  ]
}
Include exactly 3 scenes and 2 quiz checkpoints.`;

        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.5 },
        });
        const parsed = safeJsonParse<any>(response.text, null);
        if (!parsed || !Array.isArray(parsed.scenes)) {
          res.status(502).json({ error: 'AI returned an unexpected format. Please retry or edit scenes manually.' });
          return;
        }
        res.json({ ok: true, generated: parsed });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to generate AI educational video storyboard right now.',
        });
      }
    }
  );

  app.post(
    '/api/teacher/video-lessons',
    requireAuth,
    requireRole('teacher', 'school', 'admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.user!.schoolId;
      const b = req.body ?? {};
      const classroomId = String(b.classroomId || '').trim();
      const title = String(b.title || '').trim().slice(0, 140);
      if (!classroomId || title.length < 3) {
        res.status(400).json({ error: 'Classroom and lesson title are required.' });
        return;
      }
      const cls = db.prepare('SELECT * FROM classrooms WHERE id = ? AND school_id = ?').get(classroomId, schoolId) as any;
      if (!cls) {
        res.status(404).json({ error: 'Classroom not found in your school.' });
        return;
      }
      const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(req.user!.sub) as { display_name?: string } | undefined;
      const id = `vlesson-${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      const scenes =
        Array.isArray(b.scenes) && b.scenes.length > 0
          ? b.scenes.slice(0, 8)
          : [
              {
                sceneNumber: 1,
                title: 'Core Concept Overview',
                visualPrompt: `Animated visual walkthrough for ${title}`,
                diagramType: 'concept-map',
                narrationScript: String(b.instructions || `Let's explore ${title} step by step!`),
                keyTakeaway: `Understand the foundational principle behind ${title}.`,
                durationSec: 20,
              },
            ];
      const quiz = Array.isArray(b.quiz) ? b.quiz.slice(0, 6) : [];
      const publishToBoard = Boolean(b.publishedToVideoBoard);

      db.prepare(
        `INSERT INTO teacher_video_lessons
         (id, school_id, classroom_id, teacher_id, teacher_name, title, subject, learning_level, instructions, scenes_json, quiz_json, published_to_classroom, published_to_video_board, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(
        id,
        schoolId,
        classroomId,
        req.user!.sub,
        actor?.display_name || 'Classroom Teacher',
        title,
        String(b.subject || cls.subject || 'General').slice(0, 60),
        String(b.learningLevel || 'Grade-Level').slice(0, 30),
        String(b.instructions || '').trim().slice(0, 1500),
        JSON.stringify(scenes),
        JSON.stringify(quiz),
        publishToBoard ? 1 : 0,
        now,
        now
      );

      if (publishToBoard) {
        db.prepare(
          `INSERT INTO school_video_board_items
           (id, school_id, author_id, author_name, category, title, subtitle, description, schedule_label, event_date, audience, media_theme, scenes_json, linked_lesson_id, is_pinned, is_active, created_at)
           VALUES (?, ?, ?, ?, 'educational_video', ?, ?, ?, 'On-Demand Classroom Video', ?, 'students', 'royal-violet', ?, ?, 0, 1, ?)`
        ).run(
          `vb-les-${crypto.randomUUID().slice(0, 8)}`,
          schoolId,
          req.user!.sub,
          actor?.display_name || 'Classroom Teacher',
          `Lesson Video: ${title}`,
          `${cls.name} · ${String(b.learningLevel || 'Grade-Level')}`,
          String(b.instructions || `Interactive multi-scene video lesson for ${cls.name}.`),
          now.slice(0, 10),
          JSON.stringify(
            scenes.map((s: any, idx: number) => ({
              id: `sc-vl-${idx + 1}`,
              heading: `SCENE ${idx + 1} · ${String(s.title || title).toUpperCase().slice(0, 36)}`,
              narration: String(s.narrationScript || ''),
              visualCaption: String(s.keyTakeaway || s.visualPrompt || ''),
              accentColor: '#6366F1',
              durationSec: Number(s.durationSec || 12),
            }))
          ),
          id,
          now
        );
      }

      logAudit({ actorId: req.user!.sub, actorRole: req.user!.role, schoolId, action: 'VIDEO_LESSON_CREATED', resourceType: 'teacher_video_lesson', resourceId: id });
      res.status(201).json({ id, title, publishedToVideoBoard: publishToBoard });
    }
  );

  app.delete(
    '/api/teacher/video-lessons/:id',
    requireAuth,
    requireRole('teacher', 'school', 'admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.user!.schoolId;
      const info = db.prepare('DELETE FROM teacher_video_lessons WHERE id = ? AND school_id = ?').run(req.params.id, schoolId);
      if (!info.changes) {
        res.status(404).json({ error: 'Video lesson not found.' });
        return;
      }
      db.prepare('DELETE FROM school_video_board_items WHERE linked_lesson_id = ? AND school_id = ?').run(req.params.id, schoolId);
      res.json({ ok: true });
    }
  );

  app.post('/api/student/video-lessons/:id/complete', requireAuth, requireRole('student', 'guest'), (req: AuthedRequest, res) => {
    const sid = req.user!.sub;
    const lesson = db.prepare('SELECT * FROM teacher_video_lessons WHERE id = ? AND school_id = ?').get(req.params.id, req.user!.schoolId) as any;
    if (!lesson) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }
    const quiz = safeJsonParse<any[]>(lesson.quiz_json, []);
    const answers: Record<string, number> = req.body?.answers ?? {};
    let correct = 0;
    for (const q of quiz) {
      if (Number(answers[q.id]) === Number(q.correctIndex)) correct += 1;
    }
    const score = quiz.length > 0 ? Math.round((correct / quiz.length) * 100) : 100;
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT id FROM student_video_lesson_completions WHERE lesson_id = ? AND student_id = ?').get(lesson.id, sid);
    let xpAwarded = 0;
    let creditsAwarded = 0;
    if (!existing) {
      db.prepare(
        `INSERT INTO student_video_lesson_completions (id, lesson_id, student_id, score, completed_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(`vlc-${crypto.randomUUID().slice(0, 10)}`, lesson.id, sid, score, now);
      awardStudentXpAndCredits(sid, 30, 15, `Completed Video Lesson: ${lesson.title}`, 'video_lesson', lesson.id);
      xpAwarded = 30;
      creditsAwarded = 15;
    } else {
      db.prepare('UPDATE student_video_lesson_completions SET score = MAX(score, ?), completed_at = ? WHERE lesson_id = ? AND student_id = ?').run(
        score,
        now,
        lesson.id,
        sid
      );
    }
    res.json({ ok: true, score, xpAwarded, creditsAwarded });
  });

  // ============================================================================
  // 8. SCHOOL PORTAL OVERVIEW & APP ADMIN STUDIO (OWNER: i.am.father.420@gmail.com)
  // ============================================================================
  app.get('/api/school/portal', requireAuth, requireRole('school', 'admin'), (req: AuthedRequest, res) => {
    const schoolId = req.user!.schoolId;
    const school = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as any;
    const policy = db
      .prepare('SELECT join_code, tenant_slug, isolation_mode, session_ttl_hours FROM school_tenant_policies WHERE school_id = ?')
      .get(schoolId) as any;
    const teachers = db
      .prepare("SELECT id, display_name, email, created_at FROM users WHERE school_id = ? AND role = 'teacher' AND is_active = 1 ORDER BY display_name, email")
      .all(schoolId);
    const students = db
      .prepare("SELECT id, display_name, email, created_at FROM users WHERE school_id = ? AND role = 'student' AND is_active = 1 ORDER BY display_name, email")
      .all(schoolId);
    const parents = db
      .prepare("SELECT id, display_name, email, created_at FROM users WHERE school_id = ? AND role = 'parent' AND is_active = 1 ORDER BY display_name, email")
      .all(schoolId);
    const classrooms = db
      .prepare(
        `SELECT c.id, c.name, c.subject, c.room_code, c.academy_zone, c.teacher_id, COALESCE(u.display_name, '') as teacher_name,
                (SELECT COUNT(*) FROM enrollments e WHERE e.classroom_id = c.id) as student_count
         FROM classrooms c
         LEFT JOIN users u ON u.id = c.teacher_id
         WHERE c.school_id = ?
         ORDER BY c.name`
      )
      .all(schoolId);
    const announcements = db
      .prepare(
        `SELECT a.id, a.title, a.body, a.audience, a.created_at, COALESCE(u.display_name, '') as author_name
         FROM announcements a
         LEFT JOIN users u ON u.id = a.author_id
         WHERE a.school_id = ?
         ORDER BY a.created_at DESC
         LIMIT 20`
      )
      .all(schoolId);
    const videoBoardCount = (db.prepare('SELECT COUNT(*) as c FROM school_video_board_items WHERE school_id = ? AND is_active = 1').get(schoolId) as { c: number }).c;
    const videoLessonsCount = (db.prepare('SELECT COUNT(*) as c FROM teacher_video_lessons WHERE school_id = ?').get(schoolId) as { c: number }).c;
    const openReports = (db.prepare("SELECT COUNT(*) as c FROM safety_reports WHERE school_id = ? AND status NOT IN ('RESOLVED', 'CLOSED')").get(schoolId) as { c: number }).c;

    res.json({
      school: school
        ? {
            id: school.id,
            name: school.name,
            calendarName: school.calendar_name,
            policySummary: school.policy_summary,
            joinCode: policy?.join_code || '',
            tenantSlug: policy?.tenant_slug || '',
            isolationMode: policy?.isolation_mode || 'strict',
          }
        : null,
      metrics: {
        teachers: teachers.length,
        students: students.length,
        parents: parents.length,
        classrooms: classrooms.length,
        videoBoardCount,
        videoLessonsCount,
        openReports,
      },
      teachers,
      students,
      parents,
      classrooms,
      announcements,
    });
  });

  app.get('/api/app-admin/config', (_req, res) => {
    const row = db.prepare("SELECT * FROM app_admin_config WHERE id = 'global'").get() as any;
    res.json({
      config: row
        ? {
            id: row.id,
            appName: row.app_name,
            tagline: row.tagline,
            accentTheme: row.accent_theme,
            heroBannerNote: row.hero_banner_note,
            maintenanceNotice: row.maintenance_notice,
            featureFlags: safeJsonParse(row.feature_flags_json, {
              avatarStudioEnabled: true,
              schoolVideoBoardEnabled: true,
              classroomWhiteboardEnabled: true,
              teacherVideoStudioEnabled: true,
              guestDemoEnabled: true,
              autoProximityAttendanceOnly: true,
            }),
            updatedBy: row.updated_by,
            updatedAt: row.updated_at,
          }
        : null,
    });
  });

  app.put('/api/app-admin/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const prev = db.prepare("SELECT * FROM app_admin_config WHERE id = 'global'").get() as any;
    const prevFlags = safeJsonParse<Record<string, boolean>>(prev?.feature_flags_json, {});
    const nextFlags = {
      avatarStudioEnabled: b.featureFlags?.avatarStudioEnabled ?? prevFlags.avatarStudioEnabled ?? true,
      schoolVideoBoardEnabled: b.featureFlags?.schoolVideoBoardEnabled ?? prevFlags.schoolVideoBoardEnabled ?? true,
      classroomWhiteboardEnabled: b.featureFlags?.classroomWhiteboardEnabled ?? prevFlags.classroomWhiteboardEnabled ?? true,
      teacherVideoStudioEnabled: b.featureFlags?.teacherVideoStudioEnabled ?? prevFlags.teacherVideoStudioEnabled ?? true,
      guestDemoEnabled: b.featureFlags?.guestDemoEnabled ?? prevFlags.guestDemoEnabled ?? true,
      autoProximityAttendanceOnly: b.featureFlags?.autoProximityAttendanceOnly ?? prevFlags.autoProximityAttendanceOnly ?? true,
    };
    const now = new Date().toISOString();
    const appName = String(b.appName || prev?.app_name || 'BULLY YOUR BESTIE').trim().slice(0, 80);
    const tagline = String(b.tagline || prev?.tagline || '').trim().slice(0, 200);
    const accentTheme = ['obsidian-violet', 'royal-indigo', 'emerald-horizon'].includes(b.accentTheme)
      ? b.accentTheme
      : prev?.accent_theme || 'obsidian-violet';
    const heroBannerNote = String(b.heroBannerNote ?? prev?.hero_banner_note ?? '').trim().slice(0, 220);
    const maintenanceNotice = String(b.maintenanceNotice ?? prev?.maintenance_notice ?? '').trim().slice(0, 300);

    db.prepare(
      `INSERT INTO app_admin_config (id, app_name, tagline, accent_theme, hero_banner_note, maintenance_notice, feature_flags_json, updated_by, updated_at)
       VALUES ('global', ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         app_name = excluded.app_name,
         tagline = excluded.tagline,
         accent_theme = excluded.accent_theme,
         hero_banner_note = excluded.hero_banner_note,
         maintenance_notice = excluded.maintenance_notice,
         feature_flags_json = excluded.feature_flags_json,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    ).run(appName, tagline, accentTheme, heroBannerNote, maintenanceNotice, JSON.stringify(nextFlags), req.user!.email, now);

    appendTamperEvidentAudit({
      actorId: req.user!.sub,
      actorRole: 'admin',
      schoolId: req.user!.schoolId,
      action: 'APP_ADMIN_CONFIG_UPDATED',
      resourceType: 'app_admin_config',
      resourceId: 'global',
      reason: `App Admin (${req.user!.email}) updated live application configuration`,
      resultSummary: `Theme=${accentTheme}, AppName=${appName}`,
    });

    res.json({
      ok: true,
      updatedAt: now,
      config: {
        id: 'global',
        appName,
        tagline,
        accentTheme,
        heroBannerNote,
        maintenanceNotice,
        featureFlags: nextFlags,
        updatedBy: req.user!.email,
        updatedAt: now,
      },
    });
  });
}
