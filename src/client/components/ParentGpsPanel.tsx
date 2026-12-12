import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  ChildDeviceTelemetry,
  ChildLocationSnapshot,
  GpsSchemaSummary,
  GuardianLocationSettings,
  GuardianSafeZone,
  LocationConsentLedgerEntry,
} from '../../shared/types';

/* ============================================================================
 * PARENT & GUARDIAN GPS VISIBILITY PANEL (Consent, Step-Up Auth, Honest Status)
 * ========================================================================== */
export const ParentGpsVisibilityPanel: React.FC = () => {
  const [children, setChildren] = useState<
    Array<{
      studentId: string;
      studentName: string;
      grade?: string;
      settings: GuardianLocationSettings;
      location: ChildLocationSnapshot;
      deviceTelemetry?: ChildDeviceTelemetry | null;
      consentLedger?: LocationConsentLedgerEntry[];
      safeZones?: GuardianSafeZone[];
      recentAccessLogs: Array<{
        seq: number;
        id: string;
        actor_role: string;
        action: string;
        reason: string | null;
        result_summary: string | null;
        created_at: string;
      }>;
      recentProximityAttendance: Array<{
        id: string;
        verification_method: string;
        verification_status: string;
        verified_at: string;
        classroom_name: string;
        room_code: string;
      }>;
    }>
  >([]);
  const [schemaSummary, setSchemaSummary] = useState<GpsSchemaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmPasswords, setConfirmPasswords] = useState<Record<string, string>>({});
  const [retentionDrafts, setRetentionDrafts] = useState<Record<string, number>>({});
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, { name: string; lat: string; lng: string; radius: string }>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadChildrenGps = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ children: any[]; schemaSummary?: GpsSchemaSummary }>('/api/location/parent/children');
      setChildren(res.children || []);
      if (res.schemaSummary) setSchemaSummary(res.schemaSummary);
      const ret: Record<string, number> = {};
      for (const c of res.children || []) {
        ret[c.studentId] = c.settings.retentionHours;
      }
      setRetentionDrafts(ret);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load family GPS visibility panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChildrenGps();
  }, []);

  const updateLocationSetting = async (
    studentId: string,
    nextEnabled: boolean,
    retentionHours: number,
    notifyOnEmergency: boolean,
    notifyOnAttendance: boolean
  ) => {
    setErr(null);
    setMsg(null);
    const pwd = confirmPasswords[studentId] || '';
    if (nextEnabled && !pwd) {
      setErr('Enter your guardian account password to complete step-up verification before enabling GPS location sharing.');
      return;
    }
    try {
      await apiFetch(`/api/location/parent/settings/${studentId}`, {
        method: 'PUT',
        body: JSON.stringify({
          locationSharingEnabled: nextEnabled,
          retentionHours,
          notifyOnEmergency,
          notifyOnAttendance,
          confirmPassword: pwd || undefined,
        }),
      });
      setConfirmPasswords((p) => ({ ...p, [studentId]: '' }));
      setMsg(
        nextEnabled
          ? `Family GPS Location Sharing enabled (retention: ${retentionHours}h). Your child was notified in-app—location sharing is never silent.`
          : 'Family GPS Location Sharing disabled and child notified.'
      );
      await loadChildrenGps();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to update location sharing settings.');
    }
  };

  const purgeHistory = async (studentId: string, studentName: string) => {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(`/api/location/parent/history/${studentId}`, {
        method: 'DELETE',
      });
      setMsg(`Deleted ${res.deletedCount} stored encrypted GPS record(s) for ${studentName}.`);
      await loadChildrenGps();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to purge location history.');
    }
  };

  if (loading && children.length === 0) {
    return <div className="p-4 text-xs text-slate-500">Loading Parent GPS Visibility...</div>;
  }

  return (
    <section
      aria-label="Parent and Guardian GPS Visibility"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-400">
            Separate From Routine Attendance · Encrypted AES-256-GCM · Audited Guardian Access
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 mt-0.5">
            <MapPin className="w-5 h-5 text-[#1D4ED8] dark:text-sky-400" />
            Parent & Guardian GPS Visibility
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Displays only genuine device GPS coordinates when family sharing is explicitly enabled and granted on your child’s device. Never fabricates coordinates.
          </p>
        </div>
        <button
          type="button"
          onClick={loadChildrenGps}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[38px]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
        </button>
      </div>

      {schemaSummary && (
        <div className="space-y-2">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
            <span>GPS Schema v{schemaSummary.schemaVersion} ({schemaSummary.tables.length} tables)</span>
            <span>At-Rest Cipher: {schemaSummary.encryptionAlgorithm}</span>
            <span>
              Encryption Key: {schemaSummary.encryptionConfigured ? `ACTIVE (${schemaSummary.activeKeyVersion || 'v1'})` : `${schemaSummary.encryptionKeySource.toUpperCase()} (FAIL-CLOSED)`}
            </span>
            <span>Default Retention: {schemaSummary.defaultRetentionHours}h</span>
            <span>Zero Fake Coordinates: ENFORCED</span>
          </div>
          {!schemaSummary.encryptionConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                Fail-Closed Encryption Notice: Server GPS coordinate storage and decryption are disabled until a valid 32-byte <code className="font-mono">LOCATION_ENCRYPTION_KEY</code> is configured. No ephemeral fallback keys are ever generated.
              </span>
            </div>
          )}
        </div>
      )}

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      {children.length === 0 && (
        <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
          No linked students yet. Connect your child’s school email on the Overview tab to configure optional, consent-based Safe Zones and encrypted location sharing.
        </div>
      )}

      {children.map((ch) => {
        const loc = ch.location;
        const retHours = retentionDrafts[ch.studentId] ?? ch.settings.retentionHours;
        const statusColor =
          loc.status === 'CURRENT'
            ? 'text-emerald-700 dark:text-emerald-400'
            : loc.status === 'LAST_KNOWN'
            ? 'text-sky-700 dark:text-sky-400'
            : loc.status === 'STALE'
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-slate-500';

        return (
          <div
            key={ch.studentId}
            className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {ch.studentName || 'Linked Student'}
                </h3>
                <div className="text-xs text-slate-500">
                  Sharing: <span className="font-semibold">{ch.settings.locationSharingEnabled ? 'ENABLED' : 'OFF'}</span> ·
                  Retention: <span className="font-mono">{ch.settings.retentionHours}h</span> · {loc.encryptionAtRest}
                </div>
              </div>
              <div className={`text-xs font-mono font-bold ${statusColor}`}>
                GPS STATUS: {loc.status.replace('_', ' ')}
                {loc.ageMinutes !== null ? ` (${loc.ageMinutes}m ago)` : ''}
              </div>
            </div>

            {/* Honest Current / Last-Known / Stale / Unavailable Display */}
            {loc.latitude !== null && loc.longitude !== null ? (
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {loc.latitude.toFixed(6)}, {loc.longitude.toFixed(6)}
                  </div>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(loc.latitude)}&mlon=${encodeURIComponent(loc.longitude)}#map=16/${encodeURIComponent(loc.latitude)}/${encodeURIComponent(loc.longitude)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 font-semibold hover:underline"
                  >
                    Open Coordinates on Map <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <div className="flex flex-wrap gap-4 text-slate-600 dark:text-slate-300 font-mono">
                  <span>Accuracy: {loc.accuracyMeters !== null ? `±${loc.accuracyMeters}m` : 'Unknown'}</span>
                  <span>Captured: {loc.capturedAt ? `${loc.capturedAt.replace('T', ' ').slice(0, 19)} UTC` : 'N/A'}</span>
                  {loc.batteryLevel !== null && <span>Battery: {loc.batteryLevel}%</span>}
                  <span>Expires: {loc.expiresAt ? `${loc.expiresAt.replace('T', ' ').slice(0, 16)} UTC` : 'N/A'}</span>
                </div>
                {loc.reasonIfUnavailable && (
                  <div className="text-amber-700 dark:text-amber-300 font-medium flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{loc.reasonIfUnavailable}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>{loc.reasonIfUnavailable || 'Location currently unavailable.'}</span>
              </div>
            )}

            {/* Consent, Step-Up Auth, Retention & Purge Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4">
                <label className="block text-[11px] text-slate-500 mb-1">
                  Guardian Step-Up Password (required to enable GPS)
                </label>
                <input
                  type="password"
                  value={confirmPasswords[ch.studentId] || ''}
                  onChange={(e) => setConfirmPasswords((p) => ({ ...p, [ch.studentId]: e.target.value }))}
                  placeholder="Enter your guardian account password"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[40px]"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] text-slate-500 mb-1">Location Retention Period</label>
                <select
                  value={retHours}
                  onChange={(e) => setRetentionDrafts((p) => ({ ...p, [ch.studentId]: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[40px]"
                >
                  <option value={6}>6 Hours</option>
                  <option value={24}>24 Hours (Recommended)</option>
                  <option value={72}>72 Hours</option>
                </select>
              </div>
              <div className="lg:col-span-5 flex flex-wrap gap-2">
                {ch.settings.locationSharingEnabled ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        updateLocationSetting(
                          ch.studentId,
                          true,
                          retHours,
                          ch.settings.notifyOnEmergency,
                          ch.settings.notifyOnAttendance
                        )
                      }
                      className="px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold min-h-[40px]"
                    >
                      Save Retention Policy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateLocationSetting(
                          ch.studentId,
                          false,
                          retHours,
                          ch.settings.notifyOnEmergency,
                          ch.settings.notifyOnAttendance
                        )
                      }
                      className="px-3.5 py-2 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold min-h-[40px]"
                    >
                      Turn GPS Sharing OFF
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      updateLocationSetting(
                        ch.studentId,
                        true,
                        retHours,
                        ch.settings.notifyOnEmergency,
                        ch.settings.notifyOnAttendance
                      )
                    }
                    className="px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold min-h-[40px]"
                  >
                    Enable GPS Sharing (Step-Up Auth)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => purgeHistory(ch.studentId, ch.studentName)}
                  className="px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1 min-h-[40px]"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Location History
                </button>
              </div>
            </div>

            {/* Verified Classroom Proximity Attendance + Sensitive Access Log */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Classroom Proximity Attendance (No GPS Used)
                </div>
                {ch.recentProximityAttendance.length === 0 ? (
                  <p className="text-slate-500">No proximity classroom attendance recorded yet.</p>
                ) : (
                  ch.recentProximityAttendance.slice(0, 4).map((pa) => (
                    <div key={pa.id} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span className="truncate">
                        {pa.classroom_name} ({pa.room_code})
                      </span>
                      <span className="font-mono shrink-0">
                        {pa.verification_status.toUpperCase()} · {pa.verified_at.slice(11, 16)} UTC
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-600" />
                  Location Access Audit Log (Tamper-Evident)
                </div>
                {ch.recentAccessLogs.length === 0 ? (
                  <p className="text-slate-500">No location access events logged yet.</p>
                ) : (
                  ch.recentAccessLogs.slice(0, 4).map((log) => (
                    <div key={log.id} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span className="truncate">
                        {log.action.replace(/_/g, ' ')} ({log.actor_role})
                      </span>
                      <span className="font-mono shrink-0">{log.created_at.slice(11, 19)} UTC</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* GPS Schema v6: Device Telemetry, Encrypted Safe Zones & Consent Ledger */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-700 text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Private Family Safe Zones (AES-256-GCM Encrypted)
                </div>
                {ch.deviceTelemetry && (
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    Device: {ch.deviceTelemetry.deviceLabel} · GPS Perm: {ch.deviceTelemetry.gpsPermissionState.toUpperCase()} · BLE: {ch.deviceTelemetry.bleCapable ? 'YES' : 'NO'}
                    {ch.deviceTelemetry.lastBatteryLevel !== null ? ` · Battery: ${ch.deviceTelemetry.lastBatteryLevel}%` : ''}
                  </div>
                )}
                {(ch.safeZones || []).length > 0 && (
                  <div className="space-y-1.5">
                    {(ch.safeZones || []).map((z) => (
                      <div key={z.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-white">{z.zoneName} ({z.radiusMeters}m)</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {z.isChildInside === true
                              ? `INSIDE (${z.distanceMeters}m from center)`
                              : z.isChildInside === false
                              ? `OUTSIDE (${z.distanceMeters}m away)`
                              : 'Waiting for live child GPS fix'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/location/parent/safe-zones/${z.id}`, { method: 'DELETE' });
                              setMsg(`Removed private safe zone "${z.zoneName}".`);
                              await loadChildrenGps();
                            } catch (e2) {
                              setErr(e2 instanceof Error ? e2.message : 'Unable to remove safe zone.');
                            }
                          }}
                          className="text-[11px] text-rose-600 hover:underline font-semibold"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <input
                    type="text"
                    placeholder="Zone (e.g. Home)"
                    value={zoneDrafts[ch.studentId]?.name || ''}
                    onChange={(e) =>
                      setZoneDrafts((p) => ({
                        ...p,
                        [ch.studentId]: { ...(p[ch.studentId] || { name: '', lat: '', lng: '', radius: '150' }), name: e.target.value },
                      }))
                    }
                    className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Latitude"
                    value={zoneDrafts[ch.studentId]?.lat || ''}
                    onChange={(e) =>
                      setZoneDrafts((p) => ({
                        ...p,
                        [ch.studentId]: { ...(p[ch.studentId] || { name: '', lat: '', lng: '', radius: '150' }), lat: e.target.value },
                      }))
                    }
                    className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Longitude"
                    value={zoneDrafts[ch.studentId]?.lng || ''}
                    onChange={(e) =>
                      setZoneDrafts((p) => ({
                        ...p,
                        [ch.studentId]: { ...(p[ch.studentId] || { name: '', lat: '', lng: '', radius: '150' }), lng: e.target.value },
                      }))
                    }
                    className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const d = zoneDrafts[ch.studentId];
                      const pwd = confirmPasswords[ch.studentId] || '';
                      if (!d?.name || !d.lat || !d.lng) {
                        setErr('Enter safe zone name, latitude, and longitude.');
                        return;
                      }
                      if (!pwd) {
                        setErr('Enter your Guardian Step-Up Password above before creating an encrypted safe zone.');
                        return;
                      }
                      setErr(null);
                      try {
                        await apiFetch(`/api/location/parent/safe-zones/${ch.studentId}`, {
                          method: 'POST',
                          body: JSON.stringify({
                            zoneName: d.name,
                            latitude: Number(d.lat),
                            longitude: Number(d.lng),
                            radiusMeters: Number(d.radius || 150),
                            confirmPassword: pwd,
                          }),
                        });
                        setZoneDrafts((p) => ({ ...p, [ch.studentId]: { name: '', lat: '', lng: '', radius: '150' } }));
                        setMsg(`Saved encrypted private safe zone "${d.name}".`);
                        await loadChildrenGps();
                      } catch (e2) {
                        setErr(e2 instanceof Error ? e2.message : 'Unable to add safe zone.');
                      }
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#1D4ED8] text-white text-[11px] font-semibold"
                  >
                    + Add Zone
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Consent Ledger (Immutable History)
                </div>
                {(ch.consentLedger || []).length === 0 ? (
                  <p className="text-slate-500">No consent changes recorded yet.</p>
                ) : (
                  (ch.consentLedger || []).slice(0, 5).map((entry) => (
                    <div key={entry.id} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span>
                        <span className="font-mono font-semibold">{entry.action}</span> · Retention {entry.retentionHours}h
                      </span>
                      <span className="font-mono shrink-0">{entry.createdAt.replace('T', ' ').slice(0, 16)} UTC</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
};

/* ============================================================================
 * STUDENT LOCATION SAFETY TRANSPARENCY CARD (Child-Friendly, Real Geolocation)
 * ========================================================================== */
export const StudentLocationTransparencyCard: React.FC = () => {
  const [status, setStatus] = useState<any>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [sharingNow, setSharingNow] = useState(false);

  const loadStatus = async () => {
    try {
      const res = await apiFetch<any>('/api/location/student/status');
      setStatus(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStatus();
    // Report honest browser permission & BLE capability telemetry (never captures GPS coordinates!)
    (async () => {
      try {
        let permState: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable' =
          typeof navigator !== 'undefined' && navigator.geolocation ? 'prompt' : 'unavailable';
        if (typeof navigator !== 'undefined' && (navigator as any).permissions?.query) {
          const p = await (navigator as any).permissions.query({ name: 'geolocation' as PermissionName });
          if (p?.state === 'granted' || p?.state === 'denied' || p?.state === 'prompt') permState = p.state;
        }
        const bleCapable = typeof navigator !== 'undefined' && typeof (navigator as any).bluetooth !== 'undefined';
        await apiFetch('/api/location/student/device-status', {
          method: 'POST',
          body: JSON.stringify({
            deviceLabel: 'Student Web Browser',
            platform: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
            gpsPermissionState: permState,
            bleCapable,
          }),
        });
      } catch {
        // non-blocking telemetry
      }
    })();
  }, []);

  const shareCurrentBrowserLocation = async () => {
    setGeoMsg(null);
    setGeoErr(null);
    if (!status?.sharingEnabled) {
      setGeoErr('Family Location Safety is turned OFF. Only a verified parent/guardian can enable it first.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoErr('Browser Geolocation is not supported on this device.');
      return;
    }
    setSharingNow(true);
    let batteryPct: number | undefined;
    try {
      if (typeof (navigator as any).getBattery === 'function') {
        const bat = await (navigator as any).getBattery();
        if (typeof bat?.level === 'number') batteryPct = Math.round(bat.level * 100);
      }
    } catch {
      // optional battery API
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await apiFetch<{ capturedAt: string; accuracyMeters: number | null }>('/api/location/student/checkin', {
            method: 'POST',
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: pos.coords.accuracy,
              batteryLevel: batteryPct,
              sourceType: 'browser_geolocation',
            }),
          });
          setGeoMsg(
            `Encrypted location check-in shared with your verified guardian at ${res.capturedAt.slice(11, 19)} UTC (accuracy ±${res.accuracyMeters ?? '?'}m).`
          );
          await loadStatus();
        } catch (e) {
          setGeoErr(e instanceof Error ? e.message : 'Unable to save location check-in.');
        } finally {
          setSharingNow(false);
        }
      },
      (geoError) => {
        setSharingNow(false);
        if (geoError.code === 1) {
          setGeoErr('Browser location permission was denied. No location was shared or guessed.');
        } else if (geoError.code === 2) {
          setGeoErr('Device GPS position is currently unavailable (offline or indoor signal blocked).');
        } else {
          setGeoErr('Location lookup timed out before a real GPS fix could be obtained.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  if (!status) return null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
          <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-sky-400" />
          <span>Family Location Safety Status (Clear & Honest)</span>
        </div>
        <span
          className={`text-xs font-mono font-bold ${
            status.sharingEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          {status.sharingEnabled ? 'SHARING ON' : 'SHARING OFF'}
        </span>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        {status.childFriendlyExplanation}
      </p>

      {status.latestCapturedAt && (
        <div className="text-xs font-mono text-slate-500">
          Last encrypted check-in: {status.latestCapturedAt.replace('T', ' ').slice(0, 19)} UTC · Status:{' '}
          {status.latestCheckinStatus}
          {status.latestAccuracyMeters ? ` (±${status.latestAccuracyMeters}m)` : ''}
        </div>
      )}

      {geoMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 text-xs text-emerald-800 dark:text-emerald-200">
          {geoMsg}
        </div>
      )}
      {geoErr && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 text-xs text-amber-900 dark:text-amber-200">
          {geoErr}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={!status.sharingEnabled || sharingNow}
          onClick={shareCurrentBrowserLocation}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] ${
            status.sharingEnabled
              ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          {sharingNow ? 'Requesting Real Device GPS...' : 'Share Current Device Location With Parent'}
        </button>
      </div>
    </div>
  );
};
