import crypto from 'node:crypto';
import { db } from './db.ts';
import { appendTamperEvidentAudit, generateFallbackCode } from './safetySecurity.ts';
import type { TeacherBleSpec } from '../shared/types.ts';

/**
 * Canonical Bluetooth Low Energy (BLE) GATT Service Specification for BULLY YOUR BESTIE
 * Classroom Proximity Attendance.
 *
 * Routine classroom attendance uses classroom-scoped BLE proximity beacons (never GPS).
 * - Teacher native companion / classroom tablet advertises BYB_BLE_SERVICE_UUID
 * - Every signed beacon packet is authenticated server-side with the registered teacher-device secret
 *   and bound to device identity, active session, school, classroom, room code, and expiration.
 * - Client-submitted RSSI is NEVER trusted as independent proof of physical presence without
 *   a server-verified, student-bound cryptographic proof from an active registered hardware path.
 */
export const BYB_BLE_PROTOCOL_VERSION = 'BYB-BLE-GATT-1.0';
export const BYB_BLE_SERVICE_UUID = '0000b1e0-0000-1000-8000-00805f9b34fb';
export const BYB_BEACON_TOKEN_CHAR_UUID = '0000b1e1-0000-1000-8000-00805f9b34fb';
export const BYB_SESSION_META_CHAR_UUID = '0000b1e2-0000-1000-8000-00805f9b34fb';

export function getTeacherBleSpec(schoolId: string): TeacherBleSpec {
  const cfg = db.prepare('SELECT * FROM school_proximity_config WHERE school_id = ?').get(schoolId) as
    | { default_rssi_threshold: number; default_window_mins: number }
    | undefined;
  return {
    protocolVersion: BYB_BLE_PROTOCOL_VERSION,
    serviceUuid: BYB_BLE_SERVICE_UUID,
    beaconTokenCharacteristicUuid: BYB_BEACON_TOKEN_CHAR_UUID,
    sessionMetaCharacteristicUuid: BYB_SESSION_META_CHAR_UUID,
    defaultRssiThresholdDbm: Number(cfg?.default_rssi_threshold ?? -72),
    defaultWindowMins: Number(cfg?.default_window_mins ?? 15),
    recommendedRotationMins: 5,
    browserSupportNote:
      'Desktop Chrome/Edge/Android Chrome support Web Bluetooth Central scanning (student check-in). Browser tabs cannot advertise as a BLE GATT Peripheral; pair with a native teacher companion or use the rotating Teacher-Approved Classroom Code.',
  };
}

export interface SignedBleBeaconPacket {
  protocolVersion: string;
  serviceUuid: string;
  sessionId: string;
  schoolId: string;
  classroomId: string;
  teacherDeviceId: string;
  roomCode: string;
  beaconToken: string;
  issuedAt: string;
  expiresAt: string;
  signature: string;
}

function safeTimingEqualHexOrUtf8(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeBeaconPacketSignature(
  teacherDeviceSecret: string,
  fields: Omit<SignedBleBeaconPacket, 'signature'>
): string {
  const canonical = [
    'BYB-BLE-PKT-V1',
    fields.protocolVersion,
    fields.serviceUuid,
    fields.sessionId,
    fields.schoolId,
    fields.classroomId,
    fields.teacherDeviceId,
    fields.roomCode,
    fields.beaconToken,
    fields.issuedAt,
    fields.expiresAt,
  ].join('|');
  return crypto.createHmac('sha256', teacherDeviceSecret).update(canonical).digest('hex');
}

export function computeStudentBoundBleProof(
  teacherDeviceSecret: string,
  params: {
    sessionId: string;
    schoolId: string;
    classroomId: string;
    teacherDeviceId: string;
    studentId: string;
    beaconToken: string;
    nonce: string;
    expiresAt: string;
  }
): string {
  const canonical = [
    'BYB-BLE-STUDENT-PROOF-V1',
    params.sessionId,
    params.schoolId,
    params.classroomId,
    params.teacherDeviceId,
    params.studentId,
    params.beaconToken,
    params.nonce,
    params.expiresAt,
  ].join('|');
  return crypto.createHmac('sha256', teacherDeviceSecret).update(canonical).digest('hex');
}

export function buildSignedBeaconPacket(params: {
  sessionId: string;
  schoolId: string;
  classroomId: string;
  teacherDeviceId: string;
  roomCode: string;
  beaconToken: string;
  teacherDeviceSecret: string;
  expiresAt: string;
  issuedAt?: string;
  serviceUuid?: string;
}): SignedBleBeaconPacket {
  const unsigned: Omit<SignedBleBeaconPacket, 'signature'> = {
    protocolVersion: BYB_BLE_PROTOCOL_VERSION,
    serviceUuid: params.serviceUuid || BYB_BLE_SERVICE_UUID,
    sessionId: params.sessionId,
    schoolId: params.schoolId,
    classroomId: params.classroomId,
    teacherDeviceId: params.teacherDeviceId,
    roomCode: params.roomCode,
    beaconToken: params.beaconToken,
    issuedAt: params.issuedAt || new Date().toISOString(),
    expiresAt: params.expiresAt,
  };
  const signature = computeBeaconPacketSignature(params.teacherDeviceSecret, unsigned);
  return { ...unsigned, signature };
}

export function evaluateBleSignalStrength(
  rssiDbm: number,
  thresholdDbm: number,
  hardwareAttested: boolean
): {
  status: 'verified' | 'needs_teacher_review';
  quality: 'hardware_attested_classroom_proximity' | 'weak_or_uncertain_signal' | 'unattested_client_rssi_review_required';
  explanation: string;
} {
  const rounded = Math.round(rssiDbm);
  if (!hardwareAttested) {
    return {
      status: 'needs_teacher_review',
      quality: 'unattested_client_rssi_review_required',
      explanation: `Client-submitted RSSI (${rounded} dBm) is an untrusted signal measurement without hardware attestation; flagged for teacher visual confirmation.`,
    };
  }
  if (rounded >= thresholdDbm) {
    return {
      status: 'verified',
      quality: 'hardware_attested_classroom_proximity',
      explanation: `Hardware-attested BLE proof and RSSI (${rounded} dBm) meet classroom threshold (>= ${thresholdDbm} dBm).`,
    };
  }
  return {
    status: 'needs_teacher_review',
    quality: 'weak_or_uncertain_signal',
    explanation: `Measured RSSI (${rounded} dBm) is weaker than classroom threshold (${thresholdDbm} dBm); teacher visual confirmation required.`,
  };
}

export type BleVerificationResult =
  | {
      ok: true;
      teacherDeviceId: string;
      hardwareAttested: boolean;
      safeRssi: number;
      verificationStatus: 'verified' | 'needs_teacher_review';
      signalQuality: string;
      explanation: string;
    }
  | {
      ok: false;
      status: number;
      reasonCode: string;
      error: string;
    };

/**
 * Server-side cryptographic verification of a classroom BLE proximity attendance submission.
 * Enforces:
 * 1. Registered teacher device is active and not revoked.
 * 2. Signed beacon packet matches active session, school, classroom, room code, device ID, service UUID, and expiry.
 * 3. Packet HMAC-SHA256 signature verifies with the registered teacher device secret.
 * 4. Optional student-bound hardware proof signature verifies binding to studentId + unique nonce + session/school/classroom/device/expiry.
 * 5. Client-submitted RSSI alone NEVER produces "verified"; unattested or weak signals stay in "needs_teacher_review".
 */
export function verifySignedBleAttendanceProof(params: {
  sessionRow: any;
  studentId: string;
  schoolId: string;
  nonce: string;
  signedPacket: unknown;
  studentProofSignature?: unknown;
  rssiDbm: unknown;
}): BleVerificationResult {
  const { sessionRow, studentId, schoolId, nonce, signedPacket, studentProofSignature, rssiDbm } = params;

  if (!signedPacket || typeof signedPacket !== 'object' || Array.isArray(signedPacket)) {
    return {
      ok: false,
      status: 400,
      reasonCode: 'MISSING_OR_MALFORMED_SIGNED_PACKET',
      error: 'A signed classroom BLE beacon packet from an authorized teacher device is required.',
    };
  }

  const pkt = signedPacket as Partial<SignedBleBeaconPacket>;
  const requiredFields: Array<keyof SignedBleBeaconPacket> = [
    'protocolVersion',
    'serviceUuid',
    'sessionId',
    'schoolId',
    'classroomId',
    'teacherDeviceId',
    'roomCode',
    'beaconToken',
    'issuedAt',
    'expiresAt',
    'signature',
  ];
  for (const field of requiredFields) {
    if (typeof pkt[field] !== 'string' || !pkt[field]!.trim()) {
      return {
        ok: false,
        status: 400,
        reasonCode: 'MALFORMED_SIGNED_PACKET_FIELD',
        error: `Malformed signed BLE beacon packet: missing or invalid "${field}".`,
      };
    }
  }

  // Validate RSSI numeric range strictly
  if (typeof rssiDbm !== 'number' || !Number.isFinite(rssiDbm) || rssiDbm > 0 || rssiDbm < -120) {
    return {
      ok: false,
      status: 400,
      reasonCode: 'INVALID_RSSI_MEASUREMENT',
      error: 'Valid BLE signal strength (RSSI in dBm, -120..0) is required for Bluetooth proximity verification.',
    };
  }

  // Verify protocol & strict binding to active session, school, classroom, device, room, and expiration
  if (pkt.protocolVersion !== BYB_BLE_PROTOCOL_VERSION || pkt.serviceUuid !== sessionRow.ble_service_uuid) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'PROTOCOL_OR_SERVICE_MISMATCH',
      error: 'BLE beacon packet protocol version or GATT service UUID does not match this session.',
    };
  }
  if (pkt.sessionId !== sessionRow.id) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'SESSION_MISMATCH',
      error: 'Signed BLE packet does not match the target attendance session.',
    };
  }
  if (pkt.schoolId !== schoolId || pkt.schoolId !== sessionRow.school_id) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'SCHOOL_MISMATCH',
      error: 'Signed BLE packet school binding does not match your school.',
    };
  }
  if (pkt.classroomId !== sessionRow.classroom_id || pkt.roomCode !== sessionRow.room_code) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'CLASSROOM_MISMATCH',
      error: 'Signed BLE packet classroom binding does not match this classroom session.',
    };
  }
  if (pkt.teacherDeviceId !== sessionRow.teacher_device_id) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'TEACHER_DEVICE_MISMATCH',
      error: 'Signed BLE packet teacher device does not match the session reference device.',
    };
  }

  // Verify packet expiration timestamp against session and server clock
  const pktExpMs = Date.parse(pkt.expiresAt!);
  const sessExpMs = Date.parse(sessionRow.expires_at);
  if (Number.isNaN(pktExpMs) || pktExpMs <= Date.now() || pkt.expiresAt !== sessionRow.expires_at || sessExpMs <= Date.now()) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'BEACON_PACKET_EXPIRED',
      error: 'Signed BLE beacon packet has expired or does not match the active session expiration.',
    };
  }

  // Fetch registered teacher device and enforce active / non-revoked status
  const device = db
    .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ?')
    .get(sessionRow.teacher_device_id, sessionRow.school_id) as any;

  if (!device || !device.is_active || device.revoked_at) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'TEACHER_DEVICE_REVOKED_OR_INACTIVE',
      error: 'The teacher reference device for this session is inactive or has been revoked.',
    };
  }

  // Constant-time beacon token check
  if (!safeTimingEqualHexOrUtf8(pkt.beaconToken!, String(sessionRow.beacon_token))) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'BEACON_TOKEN_MISMATCH',
      error: 'Signed BLE packet beacon token does not match the current active classroom beacon.',
    };
  }

  // Recompute and verify HMAC-SHA256 packet signature with registered teacher device secret
  const expectedPacketSig = computeBeaconPacketSignature(device.secret_hmac, {
    protocolVersion: pkt.protocolVersion!,
    serviceUuid: pkt.serviceUuid!,
    sessionId: pkt.sessionId!,
    schoolId: pkt.schoolId!,
    classroomId: pkt.classroomId!,
    teacherDeviceId: pkt.teacherDeviceId!,
    roomCode: pkt.roomCode!,
    beaconToken: pkt.beaconToken!,
    issuedAt: pkt.issuedAt!,
    expiresAt: pkt.expiresAt!,
  });

  if (!safeTimingEqualHexOrUtf8(pkt.signature!, expectedPacketSig)) {
    return {
      ok: false,
      status: 403,
      reasonCode: 'INVALID_BEACON_SIGNATURE',
      error: 'Invalid or forged BLE beacon packet signature.',
    };
  }

  // Check optional student-bound hardware attestation proof from trusted classroom device path
  let hardwareAttested = false;
  if (studentProofSignature !== undefined && studentProofSignature !== null && studentProofSignature !== '') {
    if (typeof studentProofSignature !== 'string' || !/^[0-9a-fA-F]{64}$/.test(studentProofSignature.trim())) {
      return {
        ok: false,
        status: 403,
        reasonCode: 'MALFORMED_STUDENT_PROOF_SIGNATURE',
        error: 'Malformed student-bound BLE attendance proof signature.',
      };
    }
    const expectedStudentProof = computeStudentBoundBleProof(device.secret_hmac, {
      sessionId: sessionRow.id,
      schoolId: sessionRow.school_id,
      classroomId: sessionRow.classroom_id,
      teacherDeviceId: device.id,
      studentId,
      beaconToken: sessionRow.beacon_token,
      nonce,
      expiresAt: sessionRow.expires_at,
    });
    if (!safeTimingEqualHexOrUtf8(studentProofSignature.trim().toLowerCase(), expectedStudentProof)) {
      return {
        ok: false,
        status: 403,
        reasonCode: 'INVALID_STUDENT_PROOF_SIGNATURE',
        error: 'Student-bound BLE proof signature failed verification for this student, session, and nonce.',
      };
    }
    hardwareAttested = true;
  }

  const safeRssi = Math.round(rssiDbm);
  const evalRes = evaluateBleSignalStrength(safeRssi, Number(sessionRow.rssi_threshold), hardwareAttested);

  return {
    ok: true,
    teacherDeviceId: device.id,
    hardwareAttested,
    safeRssi,
    verificationStatus: evalRes.status,
    signalQuality: evalRes.quality,
    explanation: evalRes.explanation,
  };
}

export function recordTeacherDeviceHeartbeat(params: {
  deviceId: string;
  actorId: string;
  actorRole: string;
  schoolId: string;
}): { ok: true; deviceId: string; lastSeenAt: string } | { ok: false; status: number; error: string } {
  const dev = db
    .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ? AND is_active = 1 AND revoked_at IS NULL')
    .get(params.deviceId, params.schoolId) as any;
  if (!dev) {
    return { ok: false, status: 404, error: 'Active registered teacher BLE device not found.' };
  }
  if (params.actorRole === 'teacher' && dev.teacher_id !== params.actorId) {
    return { ok: false, status: 403, error: 'Teachers can only ping their own registered devices.' };
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE teacher_devices SET last_seen_at = ? WHERE id = ?').run(now, dev.id);
  appendTamperEvidentAudit({
    actorId: params.actorId,
    actorRole: params.actorRole,
    schoolId: params.schoolId,
    action: 'TEACHER_BLE_DEVICE_HEARTBEAT',
    resourceType: 'teacher_device',
    resourceId: dev.id,
    resultSummary: `Device ${dev.ble_identifier} heartbeat verified`,
  });
  return { ok: true, deviceId: dev.id, lastSeenAt: now };
}

export function revokeTeacherDevice(params: {
  deviceId: string;
  actorId: string;
  actorRole: string;
  schoolId: string;
  reason: string;
}): { ok: true; deviceId: string; revokedAt: string; closedSessionsCount: number } | { ok: false; status: number; error: string } {
  const dev = db
    .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ?')
    .get(params.deviceId, params.schoolId) as any;
  if (!dev) {
    return { ok: false, status: 404, error: 'Registered teacher BLE device not found in your school.' };
  }
  if (params.actorRole === 'teacher' && dev.teacher_id !== params.actorId) {
    return { ok: false, status: 403, error: 'Teachers can only revoke their own registered devices.' };
  }
  if (!dev.is_active || dev.revoked_at) {
    return { ok: false, status: 400, error: 'This teacher BLE device is already revoked.' };
  }

  const now = new Date().toISOString();
  let closedSessionsCount = 0;

  const tx = db.transaction(() => {
    db.prepare('UPDATE teacher_devices SET is_active = 0, revoked_at = ? WHERE id = ?').run(now, dev.id);
    const closed = db
      .prepare("UPDATE proximity_sessions SET status = 'closed', closed_at = ? WHERE teacher_device_id = ? AND status = 'open'")
      .run(now, dev.id);
    closedSessionsCount = Number(closed.changes || 0);
  });
  tx();

  appendTamperEvidentAudit({
    actorId: params.actorId,
    actorRole: params.actorRole,
    schoolId: params.schoolId,
    action: 'TEACHER_DEVICE_REVOKED',
    resourceType: 'teacher_device',
    resourceId: dev.id,
    reason: params.reason.trim().slice(0, 300),
    resultSummary: `Revoked ${dev.ble_identifier}; closed ${closedSessionsCount} open session(s)`,
  });

  return { ok: true, deviceId: dev.id, revokedAt: now, closedSessionsCount };
}

export function replaceTeacherDevice(params: {
  oldDeviceId: string;
  newDeviceLabel: string;
  newBleIdentifier?: string;
  actorId: string;
  actorRole: string;
  schoolId: string;
  reason: string;
}):
  | {
      ok: true;
      revokedDeviceId: string;
      replacementDevice: { id: string; deviceLabel: string; bleIdentifier: string; deviceFingerprint: string; registeredAt: string };
      closedSessionsCount: number;
    }
  | { ok: false; status: number; error: string } {
  const oldDev = db
    .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ?')
    .get(params.oldDeviceId, params.schoolId) as any;
  if (!oldDev) {
    return { ok: false, status: 404, error: 'Teacher device to replace was not found in your school.' };
  }
  if (params.actorRole === 'teacher' && oldDev.teacher_id !== params.actorId) {
    return { ok: false, status: 403, error: 'Teachers can only replace their own registered devices.' };
  }
  if (typeof params.newDeviceLabel !== 'string' || params.newDeviceLabel.trim().length < 3) {
    return { ok: false, status: 400, error: 'Replacement device label (min 3 characters) is required.' };
  }

  const now = new Date().toISOString();
  const newId = `tdev-${crypto.randomUUID().slice(0, 10)}`;
  const cleanLabel = params.newDeviceLabel.trim().slice(0, 80);
  const cleanBle =
    typeof params.newBleIdentifier === 'string' && params.newBleIdentifier.trim().length >= 4
      ? params.newBleIdentifier.trim().slice(0, 48)
      : `BYB-BLE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${oldDev.teacher_id}|${cleanBle}|${now}`)
    .digest('hex')
    .slice(0, 24);
  const freshSecret = crypto.randomBytes(32).toString('hex');

  let closedSessionsCount = 0;
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO teacher_devices (id, teacher_id, school_id, device_label, ble_identifier, device_fingerprint, secret_hmac, is_active, registered_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(newId, oldDev.teacher_id, oldDev.school_id, cleanLabel, cleanBle, fingerprint, freshSecret, now, now);

    db.prepare('UPDATE teacher_devices SET is_active = 0, revoked_at = COALESCE(revoked_at, ?), replaced_by_device_id = ? WHERE id = ?').run(
      now,
      newId,
      oldDev.id
    );

    const closed = db
      .prepare("UPDATE proximity_sessions SET status = 'closed', closed_at = ? WHERE teacher_device_id = ? AND status = 'open'")
      .run(now, oldDev.id);
    closedSessionsCount = Number(closed.changes || 0);
  });
  tx();

  appendTamperEvidentAudit({
    actorId: params.actorId,
    actorRole: params.actorRole,
    schoolId: params.schoolId,
    action: 'TEACHER_DEVICE_REPLACED',
    resourceType: 'teacher_device',
    resourceId: oldDev.id,
    reason: params.reason.trim().slice(0, 300),
    resultSummary: `Replaced ${oldDev.id} with ${newId} (${cleanBle}); closed ${closedSessionsCount} open session(s)`,
  });

  return {
    ok: true,
    revokedDeviceId: oldDev.id,
    replacementDevice: {
      id: newId,
      deviceLabel: cleanLabel,
      bleIdentifier: cleanBle,
      deviceFingerprint: fingerprint,
      registeredAt: now,
    },
    closedSessionsCount,
  };
}

export function rotateProximitySessionBeacon(params: {
  sessionId: string;
  actorId: string;
  actorRole: string;
  schoolId: string;
}):
  | {
      ok: true;
      sessionId: string;
      beaconToken: string;
      fallbackCode: string;
      rotatedAt: string;
      signedPacket: SignedBleBeaconPacket;
    }
  | { ok: false; status: number; error: string } {
  const sess = db
    .prepare(
      `SELECT ps.*, td.secret_hmac, td.is_active as device_active, td.revoked_at as device_revoked_at
       FROM proximity_sessions ps
       JOIN teacher_devices td ON td.id = ps.teacher_device_id
       WHERE ps.id = ? AND ps.school_id = ?`
    )
    .get(params.sessionId, params.schoolId) as any;

  if (!sess) {
    return { ok: false, status: 404, error: 'Proximity session not found in your school.' };
  }
  if (params.actorRole === 'teacher' && sess.teacher_id !== params.actorId) {
    return { ok: false, status: 403, error: 'Teachers can only rotate beacons for their own sessions.' };
  }
  if (!sess.device_active || sess.device_revoked_at) {
    return { ok: false, status: 403, error: 'Cannot rotate beacon: the registered teacher device has been revoked.' };
  }
  if (sess.status !== 'open' || Date.parse(sess.expires_at) < Date.now()) {
    return { ok: false, status: 400, error: 'Cannot rotate beacon for a closed or expired session.' };
  }

  const nextBeaconToken = crypto.randomBytes(16).toString('hex');
  const nextFallbackCode = generateFallbackCode();
  const rotatedAt = new Date().toISOString();

  db.prepare('UPDATE proximity_sessions SET beacon_token = ?, fallback_code = ? WHERE id = ?').run(
    nextBeaconToken,
    nextFallbackCode,
    sess.id
  );

  appendTamperEvidentAudit({
    actorId: params.actorId,
    actorRole: params.actorRole,
    schoolId: params.schoolId,
    action: 'PROXIMITY_BEACON_ROTATED',
    resourceType: 'proximity_session',
    resourceId: sess.id,
    resultSummary: `Rotated BLE beacon token and classroom fallback code for ${sess.room_code}`,
  });

  const signedPacket = buildSignedBeaconPacket({
    sessionId: sess.id,
    schoolId: sess.school_id,
    classroomId: sess.classroom_id,
    teacherDeviceId: sess.teacher_device_id,
    roomCode: sess.room_code,
    beaconToken: nextBeaconToken,
    teacherDeviceSecret: sess.secret_hmac,
    expiresAt: sess.expires_at,
    issuedAt: rotatedAt,
    serviceUuid: sess.ble_service_uuid,
  });

  return {
    ok: true,
    sessionId: sess.id,
    beaconToken: nextBeaconToken,
    fallbackCode: nextFallbackCode,
    rotatedAt,
    signedPacket,
  };
}
