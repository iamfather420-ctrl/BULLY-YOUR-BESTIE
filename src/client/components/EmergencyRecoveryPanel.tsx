import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  AuthUser,
  ChildLocationSnapshot,
  EmergencyHandoffReport,
  EmergencyIncident,
  SafeguardingDesignation,
  TamperEvidentAuditRecord,
} from '../../shared/types';

/* ============================================================================
 * EMERGENCY CHILD LOCATION & RECOVERY WORKFLOW (SEPARATE SAFEGUARDING SYSTEM)
 * ========================================================================== */
export const EmergencyRecoveryPanel: React.FC<{
  user: AuthUser;
  schoolStudents?: Array<{ id: string; display_name: string; grade?: string }>;
}> = ({ user, schoolStudents = [] }) => {
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [myDesignation, setMyDesignation] = useState<{
    roleTitle: string;
    canActivateEmergency: boolean;
    canViewEmergencyGps: boolean;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Activate form
  const [studentId, setStudentId] = useState('');
  const [severity, setSeverity] = useState<'HIGH' | 'CRITICAL'>('HIGH');
  const [reason, setReason] = useState('');

  // Per-incident actions & step-up emergency GPS lookup
  const [actionNotes, setActionNotes] = useState<Record<string, string>>({});
  const [lookupReasons, setLookupReasons] = useState<Record<string, string>>({});
  const [lookupPasswords, setLookupPasswords] = useState<Record<string, string>>({});
  const [closureNotes, setClosureNotes] = useState<Record<string, string>>({});
  const [lookupResults, setLookupResults] = useState<Record<string, ChildLocationSnapshot>>({});
  const [handoffReports, setHandoffReports] = useState<Record<string, EmergencyHandoffReport>>({});

  const toggleChecklistStep = async (incidentId: string, itemId: string, nextCompleted: boolean) => {
    setErr(null);
    try {
      await apiFetch(`/api/emergency/incidents/${incidentId}/checklist/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: nextCompleted }),
      });
      await loadIncidents();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to update emergency checklist.');
    }
  };

  const fetchHandoffReport = async (incidentId: string) => {
    setErr(null);
    try {
      const res = await apiFetch<{ report: EmergencyHandoffReport }>(`/api/emergency/incidents/${incidentId}/handoff-report`);
      setHandoffReports((p) => ({ ...p, [incidentId]: res.report }));
      setMsg(`Generated responder handoff summary for ${incidentId} (audited).`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to generate responder handoff report.');
    }
  };

  const loadIncidents = async () => {
    try {
      const res = await apiFetch<{ incidents: EmergencyIncident[]; myDesignation: any }>('/api/emergency/incidents');
      setIncidents(res.incidents || []);
      setMyDesignation(res.myDesignation || null);
      if (!studentId && schoolStudents[0]?.id) setStudentId(schoolStudents[0].id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load emergency recovery workflow.');
    }
  };

  useEffect(() => {
    loadIncidents();
  }, []);

  const activateEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ id: string; lastConfirmedClassroom: string | null; emergencyServicesReminder: string }>(
        '/api/emergency/incidents',
        {
          method: 'POST',
          body: JSON.stringify({ studentId, reason: reason.trim(), severity }),
        }
      );
      setReason('');
      setMsg(
        `Emergency incident ${res.id} activated. Last confirmed classroom: ${res.lastConfirmedClassroom || 'None recorded'}. Designated safeguarding staff & verified guardians notified.`
      );
      await loadIncidents();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to activate emergency incident.');
    }
  };

  const logAction = async (incidentId: string, actionType: 'note' | 'escalate') => {
    const summary = (actionNotes[incidentId] || '').trim();
    if (summary.length < 4) {
      setErr('Enter an action or communication note (min 4 characters).');
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/emergency/incidents/${incidentId}/action`, {
        method: 'POST',
        body: JSON.stringify({ actionType, summary }),
      });
      setActionNotes((p) => ({ ...p, [incidentId]: '' }));
      setMsg(actionType === 'escalate' ? 'Incident escalated to CRITICAL safeguarding response.' : 'Action logged to incident timeline.');
      await loadIncidents();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to log incident action.');
    }
  };

  const performEmergencyGpsLookup = async (incidentId: string) => {
    setErr(null);
    setMsg(null);
    const lReason = (lookupReasons[incidentId] || '').trim();
    const pwd = lookupPasswords[incidentId] || '';
    if (lReason.length < 5) {
      setErr('Documented safeguarding justification (min 5 characters) is required for every emergency GPS lookup.');
      return;
    }
    if (!pwd) {
      setErr('Enter your account password for step-up authentication (seeded demo password: BestieWorld2026!).');
      return;
    }
    try {
      const res = await apiFetch<{ location: ChildLocationSnapshot; lookupAt: string }>(
        `/api/emergency/incidents/${incidentId}/location-lookup`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: lReason, confirmPassword: pwd }),
        }
      );
      setLookupResults((p) => ({ ...p, [incidentId]: res.location }));
      setLookupPasswords((p) => ({ ...p, [incidentId]: '' }));
      setLookupReasons((p) => ({ ...p, [incidentId]: '' }));
      setMsg(`Audited emergency lookup completed (${res.location.status}). Verified guardians and audit chain notified.`);
      await loadIncidents();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Emergency location lookup denied.');
    }
  };

  const closeIncident = async (incidentId: string) => {
    const notes = (closureNotes[incidentId] || '').trim();
    if (notes.length < 5) {
      setErr('Enter closure notes (min 5 characters) confirming the child is safe or handed to responders.');
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/emergency/incidents/${incidentId}/close`, {
        method: 'POST',
        body: JSON.stringify({ closureNotes: notes }),
      });
      setClosureNotes((p) => ({ ...p, [incidentId]: '' }));
      setMsg('Emergency incident closed and temporary emergency location access revoked immediately.');
      await loadIncidents();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to close incident.');
    }
  };

  const isStaff = user.role === 'teacher' || user.role === 'admin';

  return (
    <div className="space-y-5">
      {/* Critical Emergency Responder Notice */}
      <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/35 border border-rose-300 dark:border-rose-800 text-xs text-rose-950 dark:text-rose-100 flex items-start gap-2.5">
        <PhoneCall className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
        <div>
          <span className="font-bold">Emergency Services Come First:</span> If a child may be in immediate danger, call local emergency services (e.g., 911) and activate school missing-child protocol immediately. This workflow coordinates school records, last-confirmed classroom attendance, and strictly audited recovery access—it never replaces emergency responders.
        </div>
      </div>

      {myDesignation && (
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-slate-900 dark:text-white">Your Safeguarding Authority:</span>{' '}
            <span className="text-slate-600 dark:text-slate-300">{myDesignation.roleTitle}</span>
          </div>
          <div className="font-mono">
            Activate Incident: {myDesignation.canActivateEmergency ? 'YES' : 'NO'} · Emergency GPS Lookup:{' '}
            <span className={myDesignation.canViewEmergencyGps ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-amber-700 dark:text-amber-400 font-bold'}>
              {myDesignation.canViewEmergencyGps ? 'DESIGNATED' : 'NOT DESIGNATED (FAIL-CLOSED)'}
            </span>
          </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {isStaff && (
          <form
            onSubmit={activateEmergency}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900/60 p-5 space-y-3 h-fit"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-rose-600" />
              Report Unaccounted Child (Activate Emergency)
            </h3>
            <p className="text-xs text-slate-500">
              Separate from routine attendance. Automatically attaches last confirmed classroom & verified attendance and alerts designated safeguarding personnel and authorized guardians.
            </p>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Student</label>
              <select
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="">Select school student...</option>
                {schoolStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.display_name} {st.grade ? `(${st.grade})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Incident Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as 'HIGH' | 'CRITICAL')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="HIGH">HIGH — Unaccounted for during transition</option>
                <option value="CRITICAL">CRITICAL — Suspected missing / immediate safety risk</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              minLength={8}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document last observed context, time noticed missing, and immediate checks performed..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            {myDesignation && !myDesignation.canActivateEmergency && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                Fail-Closed Authorization: Your account does not hold an active <strong>can_activate_emergency</strong> safeguarding designation for this school. Having a teacher or admin role alone does not grant emergency activation authority.
              </div>
            )}
            <button
              type="submit"
              disabled={Boolean(myDesignation && !myDesignation.canActivateEmergency)}
              className="w-full py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold min-h-[44px]"
            >
              Activate Emergency Incident & Notify Safeguarding
            </button>
          </form>
        )}

        <div className={`${isStaff ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Emergency Incidents & Response Timeline ({incidents.length})
            </h3>
            <button
              type="button"
              onClick={loadIncidents}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs inline-flex items-center gap-1 min-h-[34px]"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {incidents.length === 0 ? (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              No emergency unaccounted-child incidents recorded.
            </div>
          ) : (
            incidents.map((inc) => {
              const isOpen = inc.status === 'ACTIVE' || inc.status === 'ESCALATED';
              const lookedUp = lookupResults[inc.id];
              return (
                <div
                  key={inc.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-rose-700 dark:text-rose-400 font-bold">
                        {inc.id} · {inc.status} · {inc.severity}
                      </div>
                      <h4 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        {inc.studentName}
                      </h4>
                      <div className="text-xs text-slate-500">
                        Reported by {inc.reportedByName} ({inc.reportedByRole}) · {inc.createdAt.replace('T', ' ').slice(0, 19)} UTC
                      </div>
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-500">
                      <div className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" /> Access Expires: {inc.accessExpiresAt.slice(11, 19)} UTC
                      </div>
                      <div>Last Classroom: {inc.lastConfirmedClassroom || 'None recorded'}</div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl">
                    {inc.reason}
                  </p>

                  {/* 5-Stage Guided Emergency Safeguarding Workflow Stepper */}
                  <div className="grid grid-cols-5 gap-1.5 text-[10px] font-semibold">
                    {[
                      { num: 1, label: 'Activated', done: true },
                      { num: 2, label: 'Notified', done: true },
                      {
                        num: 3,
                        label: 'Campus Sweep',
                        done: (inc.checklist || []).filter((c) => c.stage <= 3 && c.isCompleted).length >= 2,
                      },
                      {
                        num: 4,
                        label: 'Audited GPS',
                        done: inc.timeline.some((ev) => ev.eventType === 'EMERGENCY_LOCATION_LOOKUP'),
                      },
                      {
                        num: 5,
                        label: inc.status === 'CLOSED' ? 'Closed' : inc.status === 'ESCALATED' ? 'Escalated' : 'Resolve',
                        done: inc.status === 'CLOSED' || inc.status === 'ESCALATED',
                      },
                    ].map((st) => (
                      <div
                        key={st.num}
                        className={`px-2 py-1.5 rounded-lg border text-center ${
                          st.done
                            ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {st.num}. {st.label}
                      </div>
                    ))}
                  </div>

                  {/* Child Device Status + Guided 5-Step Campus Sweep Checklist */}
                  {inc.childDeviceStatus && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Device: {inc.childDeviceStatus.deviceLabel}</span>
                      <span>GPS Permission: {inc.childDeviceStatus.gpsPermissionState.toUpperCase()}</span>
                      {inc.childDeviceStatus.lastBatteryLevel !== null && <span>Battery: {inc.childDeviceStatus.lastBatteryLevel}%</span>}
                      <span>Last Seen: {inc.childDeviceStatus.lastSeenAt.replace('T', ' ').slice(0, 19)} UTC</span>
                    </div>
                  )}

                  {(inc.checklist || []).length > 0 && (
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-slate-800 dark:text-white">
                          Guided Emergency Safeguarding Checklist ({(inc.checklist || []).filter((c) => c.isCompleted).length}/{(inc.checklist || []).length})
                        </div>
                        <button
                          type="button"
                          onClick={() => fetchHandoffReport(inc.id)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold"
                        >
                          Generate Responder Handoff Report
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {(inc.checklist || []).map((item) => (
                          <label
                            key={item.id}
                            className="flex items-start gap-2.5 text-xs p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              disabled={!isStaff || !isOpen}
                              checked={item.isCompleted}
                              onChange={() => toggleChecklistStep(inc.id, item.id, !item.isCompleted)}
                              className="mt-0.5 rounded"
                            />
                            <div className="flex-1">
                              <div className={item.isCompleted ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100 font-medium'}>
                                Stage {item.stage}: {item.stepLabel}
                              </div>
                              {item.completedByName && item.completedAt && (
                                <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                                  Verified by {item.completedByName} at {item.completedAt.slice(11, 19)} UTC
                                </div>
                              )}
                            </div>
                          </label>
                        ))}
                      </div>
                      {handoffReports[inc.id] && (
                        <div className="p-3 rounded-lg bg-white dark:bg-slate-950 border border-blue-200 dark:border-sky-800 text-[11px] space-y-1">
                          <div className="font-bold text-[#1D4ED8] dark:text-sky-300">
                            Responder Handoff Summary · {handoffReports[inc.id].schoolName} ({handoffReports[inc.id].incidentId})
                          </div>
                          <div>
                            Student: <strong>{handoffReports[inc.id].studentName}</strong> ({handoffReports[inc.id].studentGrade}) · Last Confirmed Classroom:{' '}
                            <strong>{handoffReports[inc.id].lastConfirmedClassroom || 'None'}</strong>
                          </div>
                          <div>
                            Checklist: {handoffReports[inc.id].checklistSummary.completed}/{handoffReports[inc.id].checklistSummary.total} complete · Guardians Notified: {handoffReports[inc.id].guardianNotifiedCount}
                          </div>
                          <div className="text-slate-500">{handoffReports[inc.id].locationAccessPolicyNote}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Designated Safeguarding Emergency GPS Lookup (Fail-Closed) */}
                  {isStaff && isOpen && (
                    <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-amber-950 dark:text-amber-200 inline-flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" />
                          Designated Safeguarding Emergency Location Lookup
                        </span>
                        <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                          Step-Up Auth + Audit Logged
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={lookupReasons[inc.id] || ''}
                          onChange={(e) => setLookupReasons((p) => ({ ...p, [inc.id]: e.target.value }))}
                          placeholder="Required justification (e.g., Campus sweep complete, verifying last device fix)"
                          className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
                        />
                        <input
                          type="password"
                          value={lookupPasswords[inc.id] || ''}
                          onChange={(e) => setLookupPasswords((p) => ({ ...p, [inc.id]: e.target.value }))}
                          placeholder="Step-up password"
                          className="sm:col-span-4 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
                        />
                        <button
                          type="button"
                          onClick={() => performEmergencyGpsLookup(inc.id)}
                          className="sm:col-span-3 px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold min-h-[38px] inline-flex items-center justify-center gap-1"
                        >
                          <MapPin className="w-3.5 h-3.5" /> Lookup GPS
                        </button>
                      </div>

                      {lookedUp && (
                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                          <div className="font-mono font-bold">
                            Result Status: {lookedUp.status}
                            {lookedUp.ageMinutes !== null ? ` (${lookedUp.ageMinutes}m old)` : ''}
                          </div>
                          {lookedUp.latitude !== null && lookedUp.longitude !== null ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                              <span>
                                {lookedUp.latitude.toFixed(6)}, {lookedUp.longitude.toFixed(6)} (±{lookedUp.accuracyMeters ?? '?'}m)
                              </span>
                              <a
                                href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(lookedUp.latitude)}&mlon=${encodeURIComponent(lookedUp.longitude)}#map=16/${encodeURIComponent(lookedUp.latitude)}/${encodeURIComponent(lookedUp.longitude)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#1D4ED8] dark:text-sky-400 inline-flex items-center gap-1 underline"
                              >
                                Map <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          ) : (
                            <div className="text-amber-800 dark:text-amber-300">{lookedUp.reasonIfUnavailable}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Timeline */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Incident Timeline</div>
                    <div className="space-y-1.5 pl-3 border-l border-slate-200 dark:border-slate-700">
                      {inc.timeline.map((ev) => (
                        <div key={ev.id} className="text-xs">
                          <div className="font-mono text-[11px] text-slate-400">
                            {ev.createdAt.replace('T', ' ').slice(0, 19)} UTC · {ev.actorName} ({ev.actorRole}) · {ev.eventType}
                          </div>
                          <div className="text-slate-700 dark:text-slate-200">{ev.summary}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Authorized Actions, Escalate & Close */}
                  {isStaff && isOpen && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={actionNotes[inc.id] || ''}
                          onChange={(e) => setActionNotes((p) => ({ ...p, [inc.id]: e.target.value }))}
                          placeholder="Log response action or communication..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                        />
                        <button
                          type="button"
                          onClick={() => logAction(inc.id, 'note')}
                          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold min-h-[38px]"
                        >
                          Log Action
                        </button>
                        <button
                          type="button"
                          onClick={() => logAction(inc.id, 'escalate')}
                          className="px-3 py-2 rounded-lg bg-rose-700 text-white text-xs font-bold min-h-[38px]"
                        >
                          Escalate CRITICAL
                        </button>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={closureNotes[inc.id] || ''}
                          onChange={(e) => setClosureNotes((p) => ({ ...p, [inc.id]: e.target.value }))}
                          placeholder="Closure documentation (child confirmed safe / handed off)..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                        />
                        <button
                          type="button"
                          onClick={() => closeIncident(inc.id)}
                          className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold min-h-[38px] inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Close & Revoke Access
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * ADMIN SAFEGUARDING GOVERNANCE, DESIGNATIONS, POLICY & TAMPER-EVIDENT AUDIT
 * ========================================================================== */
export const AdminSafeguardingGovernancePanel: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [gov, setGov] = useState<{
    schoolConfig: any;
    staffUsers: Array<{ id: string; display_name: string; email: string; role: string }>;
    designations: SafeguardingDesignation[];
    auditLogs: TamperEvidentAuditRecord[];
    auditChainVerification: { valid: boolean; totalRecords: number; brokenAtSeq: number | null };
    encryptionKeySource: string;
    encryptionConfigured?: boolean;
    activeKeyVersion?: string | null;
    loadedKeyVersions?: string[];
  } | null>(null);
  const [schoolStudents, setSchoolStudents] = useState<Array<{ id: string; display_name: string; grade?: string }>>([]);

  // Designation form
  const [desUserId, setDesUserId] = useState('');
  const [desTitle, setDesTitle] = useState('Designated Safeguarding Lead');
  const [desCanActivate, setDesCanActivate] = useState(true);
  const [desCanGps, setDesCanGps] = useState(false);
  const [desActive, setDesActive] = useState(true);
  const [stepUpPwd, setStepUpPwd] = useState('');

  // Config form
  const [cfgRssi, setCfgRssi] = useState(-72);
  const [cfgWindow, setCfgWindow] = useState(15);
  const [cfgRetention, setCfgRetention] = useState(24);
  const [cfgExpiry, setCfgExpiry] = useState(60);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadGovernance = async () => {
    try {
      const [gRes, tRes] = await Promise.all([
        apiFetch<any>('/api/admin/safeguarding-governance'),
        apiFetch<any>('/api/teacher/dashboard').catch(() => ({ students: [] })),
      ]);
      setGov(gRes);
      setSchoolStudents(tRes.students || []);
      if (!desUserId && gRes.staffUsers?.[0]?.id) setDesUserId(gRes.staffUsers[0].id);
      if (gRes.schoolConfig) {
        setCfgRssi(gRes.schoolConfig.defaultRssiThreshold);
        setCfgWindow(gRes.schoolConfig.defaultWindowMins);
        setCfgRetention(gRes.schoolConfig.locationRetentionHours);
        setCfgExpiry(gRes.schoolConfig.emergencyAccessExpiryMins);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load safeguarding governance.');
    }
  };

  useEffect(() => {
    loadGovernance();
  }, []);

  const saveDesignation = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (!stepUpPwd) {
      setErr('Enter your administrator password for step-up authentication (seeded demo password: BestieWorld2026!).');
      return;
    }
    try {
      await apiFetch('/api/admin/safeguarding-designations', {
        method: 'POST',
        body: JSON.stringify({
          userId: desUserId,
          roleTitle: desTitle,
          canActivateEmergency: desCanActivate,
          canViewEmergencyGps: desCanGps,
          active: desActive,
          confirmPassword: stepUpPwd,
        }),
      });
      setStepUpPwd('');
      setMsg('Safeguarding personnel designation saved and logged in tamper-evident audit chain.');
      await loadGovernance();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to save safeguarding designation.');
    }
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/admin/proximity-config', {
        method: 'PUT',
        body: JSON.stringify({
          defaultRssiThreshold: cfgRssi,
          defaultWindowMins: cfgWindow,
          requireTeacherConfirmationForWeakBle: true,
          locationRetentionHours: cfgRetention,
          emergencyAccessExpiryMins: cfgExpiry,
        }),
      });
      setMsg('School proximity attendance & location retention policy updated.');
      await loadGovernance();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to save policy.');
    }
  };

  if (!gov) {
    return <div className="p-4 text-xs text-slate-500">Loading Safeguarding Governance & Audit Chain...</div>;
  }

  return (
    <div className="space-y-6">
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

      {/* Designations + Proximity Config */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={saveDesignation}
          className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#1D4ED8]" />
            Designate Safeguarding Personnel (Least Privilege)
          </h3>
          <p className="text-xs text-slate-500">
            Having an administrator or teacher role NEVER grants automatic GPS access. Only explicitly designated staff with step-up authentication can perform emergency lookups during an active incident.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={desUserId}
              onChange={(e) => setDesUserId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            >
              {gov.staffUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name} ({u.role})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={desTitle}
              onChange={(e) => setDesTitle(e.target.value)}
              placeholder="Safeguarding Role Title"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            />
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={desCanActivate} onChange={(e) => setDesCanActivate(e.target.checked)} />
              <span>Authorize Emergency Activation</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={desCanGps} onChange={(e) => setDesCanGps(e.target.checked)} />
              <span>Authorize Emergency GPS Lookup (Active Incidents Only)</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={desActive} onChange={(e) => setDesActive(e.target.checked)} />
              <span>Active Designation</span>
            </label>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={stepUpPwd}
              onChange={(e) => setStepUpPwd(e.target.value)}
              placeholder="Admin step-up password (demo: BestieWorld2026!)"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-bold min-h-[40px]"
            >
              Save Designation
            </button>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
            {gov.designations.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  <span className="font-semibold text-slate-900 dark:text-white">{d.userName}</span> · {d.roleTitle}
                </span>
                <span className="font-mono text-[11px]">
                  {d.active ? 'ACTIVE' : 'REVOKED'} · ACTIVATE: {d.canActivateEmergency ? 'YES' : 'NO'} · GPS: {d.canViewEmergencyGps ? 'YES' : 'NO'}
                </span>
              </div>
            ))}
          </div>
        </form>

        <form
          onSubmit={savePolicy}
          className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            Classroom Proximity & Location Governance Policy
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Default BLE RSSI Threshold (dBm)</label>
              <input
                type="number"
                min={-95}
                max={-40}
                value={cfgRssi}
                onChange={(e) => setCfgRssi(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Attendance Window (mins)</label>
              <input
                type="number"
                min={3}
                max={60}
                value={cfgWindow}
                onChange={(e) => setCfgWindow(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Default GPS Retention (hours)</label>
              <input
                type="number"
                min={1}
                max={168}
                value={cfgRetention}
                onChange={(e) => setCfgRetention(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Emergency Access Expiry (mins)</label>
              <input
                type="number"
                min={15}
                max={240}
                value={cfgExpiry}
                onChange={(e) => setCfgExpiry(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono min-h-[40px]"
              />
            </div>
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Location Encryption Key Status:{' '}
            {gov.encryptionConfigured
              ? `CONFIGURED (${gov.encryptionKeySource.toUpperCase()} · Active Key ${gov.activeKeyVersion || 'v1'})`
              : `FAIL-CLOSED (${gov.encryptionKeySource.toUpperCase()} — set LOCATION_ENCRYPTION_KEY)`}{' '}
            (AES-256-GCM)
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold min-h-[40px]"
          >
            Save Governance Policy
          </button>
        </form>
      </div>

      {/* Live Emergency Recovery Console */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Emergency Child Location & Recovery Incidents
        </h3>
        <EmergencyRecoveryPanel user={user} schoolStudents={schoolStudents} />
      </div>

      {/* Tamper-Evident Hash-Chained Audit Log */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Tamper-Evident Security & Location Audit Chain
            </h3>
            <p className="text-xs text-slate-500">
              Every proximity session, attendance correction, GPS lookup, unauthorized attempt, and emergency action is SHA-256 hash-chained.
            </p>
          </div>
          <div
            className={`text-xs font-mono font-bold inline-flex items-center gap-1.5 ${
              gov.auditChainVerification.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'
            }`}
          >
            {gov.auditChainVerification.valid ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            CHAIN {gov.auditChainVerification.valid ? 'VALID' : 'BROKEN'} ({gov.auditChainVerification.totalRecords} records)
          </div>
        </div>

        <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs">
          {gov.auditLogs.length === 0 ? (
            <p className="text-slate-500">No tamper-evident security events logged yet.</p>
          ) : (
            gov.auditLogs.map((a) => (
              <div
                key={a.id}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
              >
                <div className="min-w-0">
                  <span className="font-mono font-bold text-slate-900 dark:text-white">#{a.seq} {a.action}</span>
                  <span className="text-slate-500 ml-2">
                    ({a.actorRole || 'system'}) · {a.resultSummary || a.reason || a.resourceId}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-400 shrink-0">
                  {a.createdAt.slice(11, 19)} UTC · {a.eventHash.slice(0, 10)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
