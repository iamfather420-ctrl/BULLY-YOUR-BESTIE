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
import type { ChildLocationSnapshot, GuardianLocationSettings } from '../../shared/types';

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
  const [loading, setLoading] = useState(true);
  const [confirmPasswords, setConfirmPasswords] = useState<Record<string, string>>({});
  const [retentionDrafts, setRetentionDrafts] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadChildrenGps = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ children: any[] }>('/api/location/parent/children');
      setChildren(res.children || []);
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
      setErr('Enter your guardian account password to complete step-up verification before enabling GPS location sharing (seeded demo password: BestieWorld2026!).');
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
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{ch.studentName}</h3>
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
                  placeholder="Enter password (demo: BestieWorld2026!)"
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
