import crypto from 'node:crypto';
import { db } from './db.ts';
import {
  decryptLocationPayload,
  encryptLocationPayload,
  getLocationEncryptionStatus,
} from './safetySecurity.ts';
import type {
  ChildDeviceTelemetry,
  GpsSchemaSummary,
  GuardianSafeZone,
  LocationConsentLedgerEntry,
} from '../shared/types.ts';

export function registerOrUpdateChildDevice(params: {
  studentId: string;
  schoolId: string;
  deviceLabel: string;
  platform: string;
  gpsPermissionState: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';
  bleCapable: boolean;
  batteryLevel?: number | null;
}): ChildDeviceTelemetry {
  const now = new Date().toISOString();
  const safeLabel = params.deviceLabel.trim().slice(0, 80) || 'Student Browser Device';
  const safePlatform = params.platform.trim().slice(0, 60) || 'Web Browser';
  const validPerm = ['unknown', 'prompt', 'granted', 'denied', 'unavailable'].includes(params.gpsPermissionState)
    ? params.gpsPermissionState
    : 'unknown';
  const safeBattery =
    typeof params.batteryLevel === 'number' && !Number.isNaN(params.batteryLevel)
      ? Math.max(0, Math.min(100, Math.round(params.batteryLevel)))
      : null;

  const existing = db
    .prepare('SELECT id FROM child_devices WHERE student_id = ? AND device_label = ? AND is_active = 1 LIMIT 1')
    .get(params.studentId, safeLabel) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE child_devices
       SET platform = ?, gps_permission_state = ?, ble_capable = ?, last_battery_level = ?, last_seen_at = ?
       WHERE id = ?`
    ).run(safePlatform, validPerm, params.bleCapable ? 1 : 0, safeBattery, now, existing.id);

    return {
      id: existing.id,
      studentId: params.studentId,
      deviceLabel: safeLabel,
      platform: safePlatform,
      gpsPermissionState: validPerm,
      bleCapable: params.bleCapable,
      lastBatteryLevel: safeBattery,
      lastSeenAt: now,
      isActive: true,
    };
  }

  const id = `cdev-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO child_devices (id, student_id, school_id, device_label, platform, gps_permission_state, ble_capable, last_battery_level, last_seen_at, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(id, params.studentId, params.schoolId, safeLabel, safePlatform, validPerm, params.bleCapable ? 1 : 0, safeBattery, now, now);

  return {
    id,
    studentId: params.studentId,
    deviceLabel: safeLabel,
    platform: safePlatform,
    gpsPermissionState: validPerm,
    bleCapable: params.bleCapable,
    lastBatteryLevel: safeBattery,
    lastSeenAt: now,
    isActive: true,
  };
}

export function getLatestChildDeviceTelemetry(studentId: string): ChildDeviceTelemetry | null {
  const row = db
    .prepare('SELECT * FROM child_devices WHERE student_id = ? AND is_active = 1 ORDER BY last_seen_at DESC LIMIT 1')
    .get(studentId) as any;
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    deviceLabel: row.device_label,
    platform: row.platform,
    gpsPermissionState: row.gps_permission_state,
    bleCapable: Boolean(row.ble_capable),
    lastBatteryLevel: row.last_battery_level !== null && row.last_battery_level !== undefined ? Number(row.last_battery_level) : null,
    lastSeenAt: row.last_seen_at,
    isActive: Boolean(row.is_active),
  };
}

export function recordConsentLedgerEvent(params: {
  guardianId: string;
  studentId: string;
  schoolId: string;
  action: 'GRANTED' | 'REVOKED' | 'RETENTION_UPDATED' | 'HISTORY_PURGED';
  retentionHours: number;
  childNotifiedAt?: string | null;
}): LocationConsentLedgerEntry {
  const id = `cldg-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO location_consent_ledger (id, guardian_id, student_id, school_id, action, retention_hours, child_notified_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, params.guardianId, params.studentId, params.schoolId, params.action, params.retentionHours, params.childNotifiedAt ?? null, now);

  return {
    id,
    guardianId: params.guardianId,
    studentId: params.studentId,
    action: params.action,
    retentionHours: params.retentionHours,
    childNotifiedAt: params.childNotifiedAt ?? null,
    createdAt: now,
  };
}

export function listConsentLedger(studentId: string, guardianId?: string): LocationConsentLedgerEntry[] {
  const rows = guardianId
    ? (db
        .prepare(
          `SELECT l.*, u.display_name as guardian_name
           FROM location_consent_ledger l
           JOIN users u ON u.id = l.guardian_id
           WHERE l.student_id = ? AND l.guardian_id = ?
           ORDER BY l.created_at DESC LIMIT 20`
        )
        .all(studentId, guardianId) as any[])
    : (db
        .prepare(
          `SELECT l.*, u.display_name as guardian_name
           FROM location_consent_ledger l
           JOIN users u ON u.id = l.guardian_id
           WHERE l.student_id = ?
           ORDER BY l.created_at DESC LIMIT 20`
        )
        .all(studentId) as any[]);

  return rows.map((r) => ({
    id: r.id,
    guardianId: r.guardian_id,
    guardianName: r.guardian_name,
    studentId: r.student_id,
    action: r.action,
    retentionHours: Number(r.retention_hours),
    childNotifiedAt: r.child_notified_at ?? null,
    createdAt: r.created_at,
  }));
}

export function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function createEncryptedSafeZone(params: {
  guardianId: string;
  studentId: string;
  zoneName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  alertOnExit?: boolean;
}): GuardianSafeZone {
  const id = `szone-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const safeName = params.zoneName.trim().slice(0, 60);
  const safeRadius = Math.max(50, Math.min(5000, Math.round(params.radiusMeters)));
  const enc = encryptLocationPayload({
    latitude: params.latitude,
    longitude: params.longitude,
  });

  db.prepare(
    `INSERT INTO guardian_safe_zones (id, guardian_id, student_id, zone_name, encrypted_center, iv, auth_tag, key_version, radius_meters, alert_on_exit, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    params.guardianId,
    params.studentId,
    safeName,
    enc.encryptedPayload,
    enc.iv,
    enc.authTag,
    enc.keyVersion,
    safeRadius,
    params.alertOnExit ? 1 : 0,
    now
  );

  return {
    id,
    guardianId: params.guardianId,
    studentId: params.studentId,
    zoneName: safeName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMeters: safeRadius,
    alertOnExit: Boolean(params.alertOnExit),
    isActive: true,
    createdAt: now,
  };
}

export function listGuardianSafeZones(
  guardianId: string,
  studentId: string,
  currentCoords?: { latitude: number | null; longitude: number | null }
): GuardianSafeZone[] {
  const rows = db
    .prepare(
      `SELECT * FROM guardian_safe_zones
       WHERE guardian_id = ? AND student_id = ? AND is_active = 1
       ORDER BY created_at DESC`
    )
    .all(guardianId, studentId) as any[];

  const result: GuardianSafeZone[] = [];
  for (const r of rows) {
    const dec = decryptLocationPayload(r.encrypted_center, r.iv, r.auth_tag, r.key_version || 'v1');
    if (!dec) continue;
    let distanceMeters: number | null = null;
    let isChildInside: boolean | null = null;
    if (
      currentCoords &&
      typeof currentCoords.latitude === 'number' &&
      typeof currentCoords.longitude === 'number'
    ) {
      distanceMeters = haversineDistanceMeters(currentCoords.latitude, currentCoords.longitude, dec.latitude, dec.longitude);
      isChildInside = distanceMeters <= Number(r.radius_meters);
    }
    result.push({
      id: r.id,
      guardianId: r.guardian_id,
      studentId: r.student_id,
      zoneName: r.zone_name,
      latitude: dec.latitude,
      longitude: dec.longitude,
      radiusMeters: Number(r.radius_meters),
      alertOnExit: Boolean(r.alert_on_exit),
      isActive: Boolean(r.is_active),
      distanceMeters,
      isChildInside,
      createdAt: r.created_at,
    });
  }
  return result;
}

export function getGpsSchemaSummary(schoolId: string): GpsSchemaSummary {
  const countOf = (table: string) => {
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number };
    return Number(row?.c ?? 0);
  };
  const cfg = db.prepare('SELECT location_retention_hours FROM school_proximity_config WHERE school_id = ?').get(schoolId) as
    | { location_retention_hours: number }
    | undefined;
  const encStatus = getLocationEncryptionStatus();

  return {
    schemaVersion: 7,
    encryptionAlgorithm: 'AES-256-GCM',
    encryptionKeySource: encStatus.source,
    encryptionConfigured: encStatus.configured,
    activeKeyVersion: encStatus.activeKeyVersion,
    loadedKeyVersions: encStatus.keyVersionsLoaded,
    defaultRetentionHours: Number(cfg?.location_retention_hours ?? 24),
    zeroFakeCoordinatesEnforced: true,
    tables: [
      {
        name: 'guardian_location_settings',
        purpose: 'Per-guardian/child location consent, retention policy, and notification preferences',
        rowCount: countOf('guardian_location_settings'),
        encryptedAtRest: false,
      },
      {
        name: 'device_location_records',
        purpose: 'Time-limited child device GPS snapshots encrypted with AES-256-GCM (IV + auth tag)',
        rowCount: countOf('device_location_records'),
        encryptedAtRest: true,
      },
      {
        name: 'child_devices',
        purpose: 'Registered student device permission state, BLE capability, battery level, and last seen timestamp',
        rowCount: countOf('child_devices'),
        encryptedAtRest: false,
      },
      {
        name: 'location_consent_ledger',
        purpose: 'Immutable append-only history of guardian consent grants, revocations, and history purges',
        rowCount: countOf('location_consent_ledger'),
        encryptedAtRest: false,
      },
      {
        name: 'guardian_safe_zones',
        purpose: 'Private guardian-configured safe zones with AES-256-GCM encrypted center coordinates',
        rowCount: countOf('guardian_safe_zones'),
        encryptedAtRest: true,
      },
      {
        name: 'emergency_checklist_items',
        purpose: 'Structured 5-stage emergency child recovery sweep checklist with staff attribution',
        rowCount: countOf('emergency_checklist_items'),
        encryptedAtRest: false,
      },
    ],
  };
}
