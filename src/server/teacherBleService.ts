import crypto from 'node:crypto';
import { db } from './db.ts';
import { appendTamperEvidentAudit, computeBeaconProof, generateFallbackCode } from './safetySecurity.ts';
import type { TeacherBleSpec } from '../shared/types.ts';

/**
 * Canonical Bluetooth Low Energy (BLE) GATT Service Specification for BULLY YOUR BESTIE
 * Classroom Proximity Attendance.
 *
 * Routine classroom attendance uses classroom-scoped BLE proximity beacons (never GPS).
 * - Teacher native companion / classroom tablet advertises BYB_BLE_SERVICE_UUID
 * - Rotating beacon token characteristic exposes an HMAC-authenticated ephemeral token
 * - Web browsers support Central scanning via navigator.bluetooth.requestDevice();
 *   when Web Bluetooth is unavailable or a browser cannot advertise as a BLE peripheral,
 *   the session's rotating teacher-approved classroom code provides a verified fallback.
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
  roomCode: string;
  beaconToken: string;
  signature: string;
  issuedAt: string;
  expiresAt: string;
}

export function buildSignedBeaconPacket(params: {
  sessionId: string;
  roomCode: string;
  beaconToken: string;
  teacherDeviceSecret: string;
  expiresAt: string;
}): SignedBleBeaconPacket {
  const signature = computeBeaconProof(
    params.teacherDeviceSecret,
    params.sessionId,
    params.beaconToken,
    params.expiresAt
  );
  return {
    protocolVersion: BYB_BLE_PROTOCOL_VERSION,
    serviceUuid: BYB_BLE_SERVICE_UUID,
    sessionId: params.sessionId,
    roomCode: params.roomCode,
    beaconToken: params.beaconToken,
    signature,
    issuedAt: new Date().toISOString(),
    expiresAt: params.expiresAt,
  };
}

export function evaluateBleSignalStrength(rssiDbm: number, thresholdDbm: number): {
  status: 'verified' | 'needs_teacher_review';
  quality: 'strong_classroom_proximity' | 'weak_or_uncertain_signal';
  explanation: string;
} {
  const rounded = Math.round(rssiDbm);
  if (rounded >= thresholdDbm) {
    return {
      status: 'verified',
      quality: 'strong_classroom_proximity',
      explanation: `Measured RSSI (${rounded} dBm) meets classroom threshold (>= ${thresholdDbm} dBm).`,
    };
  }
  return {
    status: 'needs_teacher_review',
    quality: 'weak_or_uncertain_signal',
    explanation: `Measured RSSI (${rounded} dBm) is weaker than classroom threshold (${thresholdDbm} dBm); teacher visual confirmation required.`,
  };
}

export function recordTeacherDeviceHeartbeat(params: {
  deviceId: string;
  actorId: string;
  actorRole: string;
  schoolId: string;
}): { ok: true; deviceId: string; lastSeenAt: string } | { ok: false; status: number; error: string } {
  const dev = db
    .prepare('SELECT * FROM teacher_devices WHERE id = ? AND school_id = ? AND is_active = 1')
    .get(params.deviceId, params.schoolId) as any;
  if (!dev) {
    return { ok: false, status: 404, error: 'Registered teacher BLE device not found.' };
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
      `SELECT ps.*, td.secret_hmac FROM proximity_sessions ps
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
    roomCode: sess.room_code,
    beaconToken: nextBeaconToken,
    teacherDeviceSecret: sess.secret_hmac,
    expiresAt: sess.expires_at,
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
