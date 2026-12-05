import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Clock,
  KeyRound,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  inspectBleHardwareCapabilities,
  probeTeacherBleDevice,
  scanTeacherClassroomBeacon,
} from '../services/teacherBleService';
import type {
  BleCapabilities,
  ProximityAttendanceRecord,
  ProximitySession,
  TeacherBleSpec,
  TeacherDevice,
} from '../../shared/types';

function makeClientNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `nonce-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/* ============================================================================
 * TEACHER PROXIMITY ATTENDANCE PANEL (Classroom BLE + Teacher-Approved Code)
 * ========================================================================== */
export const TeacherProximityAttendancePanel: React.FC<{
  onUpdated?: () => void;
}> = ({ onUpdated }) => {
  const [data, setData] = useState<{
    config: { defaultRssiThreshold: number; defaultWindowMins: number; requireTeacherConfirmationForWeakBle: boolean };
    devices: TeacherDevice[];
    classrooms: Array<{ id: string; name: string; subject: string; room_code: string }>;
    enrolledStudents: Array<{ classroom_id: string; student_id: string; student_name: string }>;
    sessions: ProximitySession[];
    attendance: ProximityAttendanceRecord[];
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Register device form
  const [devLabel, setDevLabel] = useState('');
  const [devBleId, setDevBleId] = useState('');

  // Open session form
  const [selClassroomId, setSelClassroomId] = useState('');
  const [selDeviceId, setSelDeviceId] = useState('');
  const [rssiThreshold, setRssiThreshold] = useState(-72);
  const [windowMins, setWindowMins] = useState(15);

  // Manual mark & correction state
  const [manualSessionId, setManualSessionId] = useState('');
  const [manualStudentId, setManualStudentId] = useState('');
  const [manualStatus, setManualStatus] = useState<'verified' | 'excused'>('verified');
  const [manualReason, setManualReason] = useState('');
  const [correctionReasons, setCorrectionReasons] = useState<Record<string, string>>({});
  const [bleSpec, setBleSpec] = useState<TeacherBleSpec | null>(null);
  const [bleCaps, setBleCaps] = useState<BleCapabilities | null>(null);
  const [bleProbeMsg, setBleProbeMsg] = useState<string | null>(null);
  const [deviceReasonDrafts, setDeviceReasonDrafts] = useState<Record<string, string>>({});
  const [replaceLabelDrafts, setReplaceLabelDrafts] = useState<Record<string, string>>({});

  const loadOverview = async () => {
    try {
      const [spec, caps] = await Promise.all([
        apiFetch<TeacherBleSpec>('/api/proximity/ble-spec').catch(() => null),
        inspectBleHardwareCapabilities(),
      ]);
      if (spec) setBleSpec(spec);
      setBleCaps(caps);
      const res = await apiFetch<any>('/api/proximity/teacher/overview');
      setData(res);
      if (!selClassroomId && res.classrooms?.[0]?.id) setSelClassroomId(res.classrooms[0].id);
      const activeDevs = (res.devices || []).filter((d: TeacherDevice) => d.isActive && !d.revokedAt);
      if ((!selDeviceId || !activeDevs.some((d: TeacherDevice) => d.id === selDeviceId)) && activeDevs[0]?.id) {
        setSelDeviceId(activeDevs[0].id);
      }
      if (res.config) {
        setRssiThreshold((prev) => (prev === -72 ? res.config.defaultRssiThreshold : prev));
        setWindowMins((prev) => (prev === 15 ? res.config.defaultWindowMins : prev));
      }
      const openSess = res.sessions?.find((s: ProximitySession) => s.status === 'open');
      if (!manualSessionId && openSess) setManualSessionId(openSess.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load proximity attendance panel.');
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const registerDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ bleIdentifier: string }>('/api/proximity/teacher/devices', {
        method: 'POST',
        body: JSON.stringify({ deviceLabel: devLabel.trim(), bleIdentifier: devBleId.trim() || undefined }),
      });
      setDevLabel('');
      setDevBleId('');
      setMsg(`Registered authorized classroom device (BLE ID: ${res.bleIdentifier}).`);
      await loadOverview();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Device registration failed.');
    }
  };

  const openSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ session: ProximitySession }>('/api/proximity/sessions', {
        method: 'POST',
        body: JSON.stringify({
          classroomId: selClassroomId,
          teacherDeviceId: selDeviceId,
          rssiThreshold,
          verificationWindowMins: windowMins,
        }),
      });
      setMsg(
        `Opened live proximity session for ${res.session.classroomName} (${res.session.roomCode}). Teacher-approved fallback code: ${res.session.fallbackCode}`
      );
      setManualSessionId(res.session.id);
      await loadOverview();
      onUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to open proximity attendance session.');
    }
  };

  const closeSession = async (sessionId: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/proximity/sessions/${sessionId}/close`, { method: 'POST' });
      setMsg('Proximity attendance session closed. Further check-ins outside this session are blocked.');
      await loadOverview();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to close session.');
    }
  };

  const correctRecord = async (recordId: string, verificationStatus: 'verified' | 'corrected' | 'excused') => {
    const reason = (correctionReasons[recordId] || '').trim();
    if (reason.length < 5) {
      setErr('Please enter an auditable justification reason (at least 5 characters) before saving a correction.');
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/proximity/attendance/${recordId}/correct`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus, reason }),
      });
      setCorrectionReasons((prev) => ({ ...prev, [recordId]: '' }));
      setMsg(`Attendance updated to "${verificationStatus}" with auditable justification logged.`);
      await loadOverview();
      onUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to apply correction.');
    }
  };

  const submitManualMark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSessionId || !manualStudentId || manualReason.trim().length < 5) {
      setErr('Select an active session, student, and provide an auditable reason (min 5 characters).');
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/proximity/sessions/${manualSessionId}/manual-mark`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: manualStudentId,
          verificationStatus: manualStatus,
          reason: manualReason.trim(),
        }),
      });
      setManualReason('');
      setMsg('Teacher-approved manual verification recorded in audit trail.');
      await loadOverview();
      onUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Manual attendance failed.');
    }
  };

  if (!data) {
    return <div className="p-4 text-xs text-slate-500">Loading Teacher Proximity Attendance...</div>;
  }

  const activeSession = data.sessions.find((s) => s.id === manualSessionId) || data.sessions[0];
  const studentsForActiveSession = activeSession
    ? data.enrolledStudents.filter((st) => st.classroom_id === activeSession.classroomId)
    : [];

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-100 flex items-start gap-2.5">
        <Bluetooth className="w-4 h-4 shrink-0 mt-0.5 text-[#1D4ED8] dark:text-sky-300" />
        <div className="space-y-1.5 flex-1">
          <div>
            <span className="font-bold">Privacy-First Classroom Proximity Attendance (No GPS Tracking):</span>{' '}
            Routine classroom presence verifies against your registered classroom device via BLE where supported, or your rotating teacher-approved verification code when Bluetooth is unavailable. Weak BLE signals are flagged for teacher confirmation rather than treated as unquestionable proof. Excused absences never penalize student achievements.
          </div>
          {bleSpec && (
            <div className="pt-1.5 border-t border-blue-200/70 dark:border-blue-800/70 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-700 dark:text-sky-200/90">
              <span>Protocol: {bleSpec.protocolVersion}</span>
              <span>GATT Service UUID: {bleSpec.serviceUuid}</span>
              <span>Token Char: {bleSpec.beaconTokenCharacteristicUuid.slice(0, 18)}…</span>
              {bleCaps && (
                <span>
                  Browser BLE: {bleCaps.webBluetoothSupported ? (bleCaps.bluetoothAdapterAvailable ? 'CENTRAL READY' : 'ADAPTER OFF') : 'UNSUPPORTED'} · Peripheral Adv: NATIVE/CODE FALLBACK
                </span>
              )}
            </div>
          )}
        </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Open Session + Device Registration */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={openSession}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#1D4ED8] dark:text-sky-400" />
                Open Classroom Proximity Session
              </h3>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Assigned Classroom</label>
              <select
                value={selClassroomId}
                onChange={(e) => setSelClassroomId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                {data.classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.room_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Authorized Reference Device (Active Only)</label>
              <select
                value={selDeviceId}
                onChange={(e) => setSelDeviceId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                {data.devices
                  .filter((d) => d.isActive && !d.revokedAt)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.deviceLabel} · {d.bleIdentifier}
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">RSSI Threshold (dBm)</label>
                <input
                  type="number"
                  min={-95}
                  max={-40}
                  value={rssiThreshold}
                  onChange={(e) => setRssiThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Window (Minutes)</label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={windowMins}
                  onChange={(e) => setWindowMins(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono min-h-[42px]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold min-h-[44px]"
            >
              Open Timed Classroom Session
            </button>
          </form>

          <form
            onSubmit={registerDevice}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
          >
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-slate-500" />
              Register Authorized Teacher Device
            </h3>
            <input
              type="text"
              required
              minLength={3}
              value={devLabel}
              onChange={(e) => setDevLabel(e.target.value)}
              placeholder="e.g., Science Lab iPad (LAB-101)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            />
            <input
              type="text"
              value={devBleId}
              onChange={(e) => setDevBleId(e.target.value)}
              placeholder="Optional BLE Identifier (auto-generated if blank)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
              >
                <Plus className="w-3.5 h-3.5" /> Register Classroom Device
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await probeTeacherBleDevice();
                  setBleProbeMsg(res.message);
                  if (res.ok && res.deviceId) {
                    if (!devLabel) setDevLabel(res.deviceName || 'Classroom BLE Device');
                    setDevBleId(res.deviceId);
                  }
                }}
                className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700 text-[#1D4ED8] dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px]"
              >
                <Bluetooth className="w-3.5 h-3.5" /> Probe BLE
              </button>
            </div>
            {bleProbeMsg && (
              <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-2 rounded-lg">
                {bleProbeMsg}
              </div>
            )}
            {data.devices.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Registered Teacher BLE Devices ({data.devices.length})</div>
                {data.devices.map((d) => {
                  const isRevoked = !d.isActive || Boolean(d.revokedAt);
                  const needsReenroll = !isRevoked && Boolean(d.reenrollmentRequired);
                  return (
                    <div key={d.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="truncate">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">{d.deviceLabel}</span>
                          <span className="font-mono text-slate-500"> · {d.bleIdentifier}</span>
                        </div>
                        <span
                          className={`font-mono text-[10px] font-bold shrink-0 ${
                            isRevoked
                              ? 'text-rose-600 dark:text-rose-400'
                              : needsReenroll
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isRevoked ? 'REVOKED' : needsReenroll ? 'RE-ENROLL REQUIRED' : 'ACTIVE'}
                        </span>
                      </div>
                      {needsReenroll && (
                        <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] text-amber-800 dark:text-amber-200">
                          Signing key rotation requires hardware re-enrollment before opening new proximity sessions.
                        </div>
                      )}
                      {isRevoked ? (
                        <div className="text-[10px] font-mono text-slate-500">
                          Revoked {d.revokedAt ? d.revokedAt.slice(0, 19).replace('T', ' ') + ' UTC' : ''}
                          {d.replacedByDeviceId ? ` · Replaced by ${d.replacedByDeviceId}` : ''}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={deviceReasonDrafts[d.id] || ''}
                              onChange={(e) => setDeviceReasonDrafts((p) => ({ ...p, [d.id]: e.target.value }))}
                              placeholder="Reason for revoke/replace/re-enroll..."
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                            />
                            <input
                              type="text"
                              value={replaceLabelDrafts[d.id] || ''}
                              onChange={(e) => setReplaceLabelDrafts((p) => ({ ...p, [d.id]: e.target.value }))}
                              placeholder="New label (for Replace)"
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                setErr(null);
                                try {
                                  const hb = await apiFetch<{ lastSeenAt: string }>(`/api/proximity/teacher/devices/${d.id}/heartbeat`, { method: 'POST' });
                                  setMsg(`BLE device heartbeat confirmed at ${hb.lastSeenAt.slice(11, 19)} UTC.`);
                                  await loadOverview();
                                } catch (e2) {
                                  setErr(e2 instanceof Error ? e2.message : 'Unable to ping device heartbeat.');
                                }
                              }}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold"
                            >
                              Ping Heartbeat
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const reason = (deviceReasonDrafts[d.id] || 'Scheduled classroom hardware re-enrollment').trim();
                                if (reason.length < 4) {
                                  setErr('Enter an auditable reason (min 4 chars) to issue a re-enrollment token.');
                                  return;
                                }
                                setErr(null);
                                try {
                                  const issued = await apiFetch<{ reenrollToken: string; expiresAt: string }>(
                                    `/api/proximity/teacher/devices/${d.id}/reenroll-token`,
                                    { method: 'POST', body: JSON.stringify({ reason, ttlMinutes: 30 }) }
                                  );
                                  setDeviceReasonDrafts((p) => ({ ...p, [d.id]: '' }));
                                  setMsg(`Single-use re-enrollment token issued (expires ${issued.expiresAt.slice(11, 19)} UTC). Deliver directly to the physical classroom companion app.`);
                                  await loadOverview();
                                } catch (e2) {
                                  setErr(e2 instanceof Error ? e2.message : 'Unable to issue re-enrollment token.');
                                }
                              }}
                              className="px-2 py-1 rounded border border-amber-400 text-amber-800 dark:text-amber-300 text-[10px] font-semibold"
                            >
                              Issue Re-Enroll Token
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const reason = (deviceReasonDrafts[d.id] || '').trim();
                                const newLabel = (replaceLabelDrafts[d.id] || '').trim();
                                if (reason.length < 4 || newLabel.length < 3) {
                                  setErr('Enter a replacement device label (min 3 chars) and audit reason (min 4 chars) to replace this device.');
                                  return;
                                }
                                setErr(null);
                                try {
                                  const rep = await apiFetch<{ replacementDevice: { bleIdentifier: string }; closedSessionsCount: number }>(
                                    `/api/proximity/teacher/devices/${d.id}/replace`,
                                    { method: 'POST', body: JSON.stringify({ newDeviceLabel: newLabel, reason }) }
                                  );
                                  setDeviceReasonDrafts((p) => ({ ...p, [d.id]: '' }));
                                  setReplaceLabelDrafts((p) => ({ ...p, [d.id]: '' }));
                                  setMsg(`Replaced device with ${rep.replacementDevice.bleIdentifier} (closed ${rep.closedSessionsCount} open session(s)).`);
                                  await loadOverview();
                                } catch (e2) {
                                  setErr(e2 instanceof Error ? e2.message : 'Unable to replace device.');
                                }
                              }}
                              className="px-2 py-1 rounded border border-sky-400 text-[#1D4ED8] dark:text-sky-300 text-[10px] font-semibold"
                            >
                              Replace Device
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const reason = (deviceReasonDrafts[d.id] || '').trim();
                                if (reason.length < 4) {
                                  setErr('Enter an auditable reason (min 4 chars) before revoking a teacher device.');
                                  return;
                                }
                                setErr(null);
                                try {
                                  const rev = await apiFetch<{ closedSessionsCount: number }>(
                                    `/api/proximity/teacher/devices/${d.id}/revoke`,
                                    { method: 'POST', body: JSON.stringify({ reason }) }
                                  );
                                  setDeviceReasonDrafts((p) => ({ ...p, [d.id]: '' }));
                                  setMsg(`Device revoked and ${rev.closedSessionsCount} open session(s) closed immediately.`);
                                  await loadOverview();
                                } catch (e2) {
                                  setErr(e2 instanceof Error ? e2.message : 'Unable to revoke device.');
                                }
                              }}
                              className="px-2 py-1 rounded border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[10px] font-semibold"
                            >
                              Revoke Device
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </form>

          {/* Teacher-Approved Manual Check-In Fallback */}
          {data.sessions.length > 0 && (
            <form
              onSubmit={submitManualMark}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Manual Verification (No Device / Excused)
              </h3>
              <select
                value={manualSessionId}
                onChange={(e) => setManualSessionId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
              >
                {data.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.classroomName} ({s.roomCode}) · {s.status.toUpperCase()}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={manualStudentId}
                  onChange={(e) => setManualStudentId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                >
                  <option value="">Select Student</option>
                  {studentsForActiveSession.map((st) => (
                    <option key={st.student_id} value={st.student_id}>
                      {st.student_name}
                    </option>
                  ))}
                </select>
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as 'verified' | 'excused')}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                >
                  <option value="verified">Verified Present</option>
                  <option value="excused">Excused Absence (Non-Punitive)</option>
                </select>
              </div>
              <input
                type="text"
                required
                minLength={5}
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Auditable reason (e.g., Chromebook battery flat; confirmed visually)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold min-h-[40px]"
              >
                Record Teacher-Approved Entry
              </button>
            </form>
          )}
        </div>

        {/* Active Sessions & Verified Attendance Table */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Classroom Proximity Sessions ({data.sessions.length})
              </h3>
              <button
                type="button"
                onClick={loadOverview}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs inline-flex items-center gap-1 min-h-[34px]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {data.sessions.length === 0 ? (
              <p className="text-xs text-slate-500">
                No classroom proximity sessions opened yet. Open a timed session on the left to begin verifying attendance without GPS.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {s.classroomName} ({s.roomCode})
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {s.teacherDeviceLabel} · RSSI &ge; {s.rssiThreshold} dBm · Window {s.verificationWindowMins}m
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-mono font-bold ${
                            s.status === 'open' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {s.status.toUpperCase()} · {s.verifiedCount ?? 0} verified
                        </span>
                        {s.status === 'open' && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                setErr(null);
                                try {
                                  const rot = await apiFetch<{ fallbackCode: string; rotatedAt: string }>(
                                    `/api/proximity/sessions/${s.id}/rotate-beacon`,
                                    { method: 'POST' }
                                  );
                                  setMsg(`Rotated BLE beacon token & classroom code -> ${rot.fallbackCode} at ${rot.rotatedAt.slice(11, 19)} UTC.`);
                                  await loadOverview();
                                } catch (e2) {
                                  setErr(e2 instanceof Error ? e2.message : 'Unable to rotate beacon.');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[11px] font-semibold min-h-[32px]"
                            >
                              Rotate Beacon
                            </button>
                            <button
                              type="button"
                              onClick={() => closeSession(s.id)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-semibold min-h-[32px]"
                            >
                              Close Session
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {s.status === 'open' && s.fallbackCode && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <KeyRound className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-sky-400" />
                          Teacher-Approved Fallback Code (if BLE unavailable):
                        </span>
                        <span className="font-mono text-base font-extrabold tracking-widest text-[#1D4ED8] dark:text-sky-300">
                          {s.fallbackCode}
                        </span>
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-3 font-mono">
                      <span>Started: {s.startedAt.slice(11, 19)} UTC</span>
                      <span>Expires: {s.expiresAt.slice(11, 19)} UTC</span>
                      <span>BLE UUID: {s.bleServiceUuid.slice(0, 18)}…</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Verified & Flagged Proximity Records ({data.attendance.length})
            </h3>
            {data.attendance.length === 0 ? (
              <p className="text-xs text-slate-500">No proximity attendance records yet.</p>
            ) : (
              <div className="space-y-2.5">
                {data.attendance.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{rec.studentName}</span>
                        <span className="text-slate-500 ml-2">
                          {rec.classroomName} · {rec.verificationMethod.replace(/_/g, ' ')}
                          {rec.rssiDbm !== null && rec.rssiDbm !== undefined ? ` (${rec.rssiDbm} dBm)` : ''}
                        </span>
                      </div>
                      <span
                        className={`font-mono font-bold ${
                          rec.verificationStatus === 'verified' || rec.verificationStatus === 'corrected'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : rec.verificationStatus === 'needs_teacher_review'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        {rec.verificationStatus.toUpperCase()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Timestamp: {rec.verifiedAt.replace('T', ' ').slice(0, 19)} UTC
                      {rec.correctionReason ? ` · Correction note: "${rec.correctionReason}"` : ''}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        value={correctionReasons[rec.id] || ''}
                        onChange={(e) => setCorrectionReasons((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="Auditable reason to confirm/correct/excuse..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[34px]"
                      />
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => correctRecord(rec.id, 'verified')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold min-h-[34px]"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => correctRecord(rec.id, 'excused')}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold min-h-[34px]"
                        >
                          Mark Excused
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * STUDENT PROXIMITY ATTENDANCE CHECK-IN CARD (BLE where supported + Code)
 * ========================================================================== */
export const StudentProximityCheckInCard: React.FC<{
  onVerified?: () => void;
}> = ({ onVerified }) => {
  const [sessions, setSessions] = useState<ProximitySession[]>([]);
  const [myHistory, setMyHistory] = useState<ProximityAttendanceRecord[]>([]);
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [bleStatus, setBleStatus] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const webBluetoothSupported =
    typeof navigator !== 'undefined' && typeof (navigator as any).bluetooth !== 'undefined';

  const loadSessions = async () => {
    try {
      const res = await apiFetch<{ sessions: ProximitySession[]; myHistory: ProximityAttendanceRecord[] }>(
        '/api/proximity/student/sessions'
      );
      setSessions(res.sessions || []);
      setMyHistory(res.myHistory || []);
    } catch {
      // ignore if non-student
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const attemptBleCheckIn = async (sess: ProximitySession) => {
    setError(null);
    setFeedback(null);
    setBleStatus(null);
    setBusyId(sess.id);
    try {
      const scan = await scanTeacherClassroomBeacon(sess);
      if (scan.status !== 'detected') {
        setBleStatus(scan.message);
        return;
      }
      if (!scan.signedPacket) {
        setBleStatus(
          scan.message ||
            'Browser Bluetooth did not supply a signed classroom beacon packet. Fail closed: enter your Teacher-Approved Classroom Code or ask your teacher to verify visually.'
        );
        return;
      }
      // Client-submitted RSSI is never treated as independent proof; without hardware attestation the server holds the record in needs_teacher_review.
      const measuredRssi = typeof scan.rssiDbm === 'number' ? scan.rssiDbm : sess.rssiThreshold - 5;
      const res = await apiFetch<{ message: string }>(`/api/proximity/sessions/${sess.id}/checkin`, {
        method: 'POST',
        body: JSON.stringify({
          method: 'ble_proximity',
          signedPacket: scan.signedPacket,
          nonce: makeClientNonce(),
          rssiDbm: measuredRssi,
          deviceNote: `Web Bluetooth matched ${scan.deviceName || 'Teacher Device'}`,
        }),
      });
      setFeedback(res.message);
      await loadSessions();
      onVerified?.();
    } catch (e: any) {
      const msgText = e instanceof Error ? e.message : String(e);
      setBleStatus(`Bluetooth check-in could not complete (${msgText}). Use the teacher-approved classroom code below.`);
    } finally {
      setBusyId(null);
    }
  };

  const submitTeacherCode = async (sess: ProximitySession) => {
    const code = (codeInputs[sess.id] || '').trim().toUpperCase();
    if (code.length < 4) {
      setError('Enter the 6-character classroom code shown by your teacher.');
      return;
    }
    setBusyId(sess.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/proximity/sessions/${sess.id}/checkin`, {
        method: 'POST',
        body: JSON.stringify({
          method: 'teacher_approved_code',
          fallbackCode: code,
          nonce: makeClientNonce(),
          deviceNote: 'Verified via teacher-approved classroom code (no GPS)',
        }),
      });
      setCodeInputs((p) => ({ ...p, [sess.id]: '' }));
      setFeedback(res.message);
      await loadSessions();
      onVerified?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Classroom code verification failed.');
    } finally {
      setBusyId(null);
    }
  };

  const openSessions = sessions.filter((s) => s.status === 'open');

  return (
    <section
      aria-label="Classroom Proximity Attendance"
      className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shrink-0">
            <Bluetooth className="w-5 h-5 text-[#1D4ED8] dark:text-sky-300" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
              Classroom Proximity Attendance · Zero GPS Tracking
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Verify Presence in Your Classroom
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={loadSessions}
          className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-sky-400/30 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[38px]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Check Open Classes
        </button>
      </div>

      <p className="text-xs text-slate-600 dark:text-blue-200/80 leading-relaxed">
        When your teacher opens an attendance session, verify your presence using Bluetooth classroom proximity (where supported) or your teacher’s classroom code. Your GPS location is never used for routine class attendance.
      </p>

      {bleStatus && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bleStatus}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {openSessions.length === 0 ? (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 text-xs text-slate-500 dark:text-blue-200/80">
          No open teacher proximity sessions right now. When your teacher starts attendance in My Classes or Teacher Portal, it will appear here automatically.
        </div>
      ) : (
        <div className="space-y-3">
          {openSessions.map((sess) => (
            <div
              key={sess.id}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/25 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {sess.classroomName} ({sess.roomCode})
                  </div>
                  <div className="text-xs text-slate-500 dark:text-blue-200/80">
                    {sess.teacherName} · {sess.teacherDeviceLabel}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-sky-300 inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Closes {sess.expiresAt.slice(11, 16)} UTC
                </span>
              </div>

              {sess.studentVerified && sess.studentRecord ? (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span className="font-semibold inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Status: {sess.studentRecord.verificationStatus.toUpperCase()} ({sess.studentRecord.verificationMethod.replace(/_/g, ' ')})
                  </span>
                  <span className="font-mono">{sess.studentRecord.verifiedAt.slice(11, 19)} UTC</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === sess.id}
                      onClick={() => attemptBleCheckIn(sess)}
                      className="px-3.5 py-2 rounded-xl border border-sky-400/50 text-[#1D4ED8] dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px] hover:bg-blue-50 dark:hover:bg-[#122C63]"
                    >
                      <Bluetooth className="w-4 h-4" />
                      {webBluetoothSupported ? 'Scan Teacher BLE Beacon' : 'Check Bluetooth Support'}
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={codeInputs[sess.id] || ''}
                      onChange={(e) => setCodeInputs((p) => ({ ...p, [sess.id]: e.target.value.toUpperCase() }))}
                      placeholder="Or enter 6-char teacher classroom code"
                      maxLength={8}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0B1E47] text-xs font-mono uppercase min-h-[40px]"
                    />
                    <button
                      type="button"
                      disabled={busyId === sess.id}
                      onClick={() => submitTeacherCode(sess)}
                      className="px-4 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold whitespace-nowrap min-h-[40px]"
                    >
                      Verify With Teacher Code
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {myHistory.length > 0 && (
        <div className="pt-2 border-t border-slate-100 dark:border-blue-900/60 space-y-2">
          <div className="text-xs font-bold text-slate-700 dark:text-sky-200">Recent Verified Classroom History</div>
          <div className="space-y-1.5">
            {myHistory.slice(0, 4).map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-blue-200/80"
              >
                <span className="truncate">
                  {h.classroomName} · {h.verificationMethod.replace(/_/g, ' ')}
                </span>
                <span className="font-mono shrink-0 text-[11px]">
                  {h.verificationStatus.toUpperCase()} · {h.verifiedAt.slice(0, 10)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
