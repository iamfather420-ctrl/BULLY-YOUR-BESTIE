import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileSpreadsheet,
  Lock,
  Play,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../api';
import type {
  AcceptanceTestResult,
  AccessibilityPrefs,
  ApprovalRequest,
  AuthUser,
  FeatureInventoryItem,
  IssueRecord,
  SafetyReport,
} from '../../shared/types';
import { TeacherProximityAttendancePanel } from './ProximityAttendancePanel';
import { ParentGpsVisibilityPanel, StudentLocationTransparencyCard } from './ParentGpsPanel';
import { AdminSafeguardingGovernancePanel, EmergencyRecoveryPanel } from './EmergencyRecoveryPanel';
import { AuthRbacTenantPanel } from './AuthRbacTenantPanel';

/* ============================================================================
 * 1. TEACHER & SCHOOL PORTAL
 * ========================================================================== */
export const TeacherPortalView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<any>(null);
  const [attendanceData, setAttendanceData] = useState<{ today: string; roster: any[]; logs: any[] } | null>(null);
  const [tab, setTab] = useState<
    'classrooms' | 'proximity' | 'emergency' | 'assignments' | 'submissions' | 'attendance' | 'announcements' | 'exceptions'
  >('classrooms');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Forms
  const [clsName, setClsName] = useState('');
  const [clsSubject, setClsSubject] = useState('Mathematics');
  const [clsRoom, setClsRoom] = useState('ACAD-204');
  const [clsDesc, setClsDesc] = useState('');

  const [asgClassId, setAsgClassId] = useState('');
  const [asgTitle, setAsgTitle] = useState('');
  const [asgSubject, setAsgSubject] = useState('Mathematics');
  const [asgDue, setAsgDue] = useState(() => new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10));
  const [asgInstr, setAsgInstr] = useState('');
  const [asgPrompt, setAsgPrompt] = useState('');

  const [fbDrafts, setFbDrafts] = useState<Record<string, { comment: string; grade: string }>>({});

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudience, setAnnAudience] = useState<'school' | 'class' | 'parents'>('class');

  const [excTitle, setExcTitle] = useState('');
  const [excDate, setExcDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [excType, setExcType] = useState('room_change');
  const [excNotes, setExcNotes] = useState('');
  const [excLoc, setExcLoc] = useState('');

  const loadTeacher = async () => {
    try {
      const [res, attRes] = await Promise.all([
        apiFetch<any>('/api/teacher/dashboard'),
        apiFetch<{ today: string; roster: any[]; logs: any[] }>('/api/teacher/attendance').catch(() => null),
      ]);
      setData(res);
      if (attRes) setAttendanceData(attRes);
      if (!asgClassId && res.classrooms?.[0]?.id) setAsgClassId(res.classrooms[0].id);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to load teacher portal.');
    }
  };

  useEffect(() => {
    loadTeacher();
  }, []);

  if (!data) {
    return <div className="p-8 text-sm text-slate-500">Loading Teacher Portal for {user.schoolName}...</div>;
  }

  const createClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/classrooms', {
        method: 'POST',
        body: JSON.stringify({ name: clsName, subject: clsSubject, roomCode: clsRoom, description: clsDesc }),
      });
      setClsName('');
      setClsDesc('');
      setStatusMsg('New classroom created and stored in school directory.');
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to create classroom.');
    }
  };

  const createAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/assignments', {
        method: 'POST',
        body: JSON.stringify({
          classroomId: asgClassId,
          title: asgTitle,
          subject: asgSubject,
          dueDate: asgDue,
          instructions: asgInstr,
          worksheetPrompt: asgPrompt,
        }),
      });
      setAsgTitle('');
      setAsgInstr('');
      setAsgPrompt('');
      setStatusMsg('Assignment published and enrolled students notified.');
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to publish assignment.');
    }
  };

  const postFeedback = async (submissionId: string) => {
    const d = fbDrafts[submissionId];
    if (!d?.comment?.trim()) return;
    try {
      await apiFetch(`/api/teacher/submissions/${submissionId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ comment: d.comment, gradeDisplay: d.grade || 'Reviewed' }),
      });
      setStatusMsg('Authorized teacher feedback and grade returned to student.');
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save teacher feedback.');
    }
  };

  const postAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/announcements', {
        method: 'POST',
        body: JSON.stringify({ classroomId: asgClassId || null, audience: annAudience, title: annTitle, body: annBody }),
      });
      setAnnTitle('');
      setAnnBody('');
      setStatusMsg('Announcement posted.');
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to post announcement.');
    }
  };

  const postException = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/schedule-exception', {
        method: 'POST',
        body: JSON.stringify({
          targetClassroomId: asgClassId || null,
          exceptionDate: excDate,
          exceptionType: excType,
          title: excTitle,
          notes: excNotes,
          newLocation: excLoc || null,
        }),
      });
      setExcTitle('');
      setExcNotes('');
      setStatusMsg('Temporary schedule exception recorded without overwriting permanent student timetables.');
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to record schedule exception.');
    }
  };

  const verifyAttendance = async (logId: string, status: 'on_time' | 'present' | 'late' | 'excused') => {
    try {
      await apiFetch(`/api/teacher/attendance/${logId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setStatusMsg(`Attendance entry marked "${status}" and teacher verification saved.`);
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to verify attendance entry.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          {user.schoolName} · School-Scoped Teacher Workspace · Private Student Reflections Remain Protected
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Teacher & School Portal</h1>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['classrooms', `Classrooms (${data.classrooms.length})`],
            ['proximity', 'Proximity Attendance (BLE)'],
            ['emergency', 'Emergency Recovery'],
            ['assignments', 'Post Assignment'],
            ['submissions', `Submissions & Grading (${data.submissions.length})`],
            ['attendance', `Attendance Roster (${attendanceData?.logs.length ?? 0})`],
            ['announcements', 'Announcements'],
            ['exceptions', 'Schedule Exceptions'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-lg text-xs font-medium min-h-[40px] ${
              tab === k
                ? k === 'emergency'
                  ? 'bg-rose-700 text-white'
                  : 'bg-[#1D4ED8] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {tab === 'classrooms' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {data.classrooms.map((c: any) => (
              <div
                key={c.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5"
              >
                <div className="text-xs text-slate-500">
                  {c.subject} · {c.roomCode} · {c.studentCount} Enrolled Students
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">{c.name}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{c.description}</p>
              </div>
            ))}
          </div>
          <form
            onSubmit={createClassroom}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
          >
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Create New Classroom</h2>
            <input
              type="text"
              required
              value={clsName}
              onChange={(e) => setClsName(e.target.value)}
              placeholder="Classroom Name (e.g., Creative Writing Studio)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={clsSubject}
                onChange={(e) => setClsSubject(e.target.value)}
                placeholder="Subject"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              />
              <input
                type="text"
                value={clsRoom}
                onChange={(e) => setClsRoom(e.target.value)}
                placeholder="Fictional Room"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              />
            </div>
            <textarea
              rows={2}
              value={clsDesc}
              onChange={(e) => setClsDesc(e.target.value)}
              placeholder="Short class overview..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]"
            >
              Create Classroom
            </button>
          </form>
        </div>
      )}

      {tab === 'proximity' && <TeacherProximityAttendancePanel onUpdated={loadTeacher} />}

      {tab === 'emergency' && <EmergencyRecoveryPanel user={user} schoolStudents={data.students || []} />}

      {tab === 'assignments' && (
        <form
          onSubmit={createAssignment}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 max-w-2xl"
        >
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Publish Assignment & Digital Worksheet
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Classroom</label>
              <select
                value={asgClassId}
                onChange={(e) => setAsgClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                {data.classrooms.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Due Date</label>
              <input
                type="date"
                value={asgDue}
                onChange={(e) => setAsgDue(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={asgTitle}
              onChange={(e) => setAsgTitle(e.target.value)}
              placeholder="Assignment Title"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
            <input
              type="text"
              value={asgSubject}
              onChange={(e) => setAsgSubject(e.target.value)}
              placeholder="Subject"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
          </div>
          <textarea
            rows={3}
            value={asgInstr}
            onChange={(e) => setAsgInstr(e.target.value)}
            placeholder="Clear student-friendly instructions..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
          <input
            type="text"
            value={asgPrompt}
            onChange={(e) => setAsgPrompt(e.target.value)}
            placeholder="Optional interactive worksheet question"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]"
          >
            Publish Assignment & Notify Class
          </button>
        </form>
      )}

      {tab === 'submissions' && (
        <div className="space-y-4">
          {data.submissions.length === 0 ? (
            <p className="text-sm text-slate-500">No student submissions yet.</p>
          ) : (
            data.submissions.map((s: any) => (
              <div
                key={s.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500">
                      {s.studentName} · {s.subject} · Status: {s.status}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {s.assignmentTitle}
                    </h3>
                  </div>
                  {s.feedback && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Returned: {s.feedback.gradeDisplay}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl">
                  {s.contentText || 'Worksheet answers submitted.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={fbDrafts[s.id]?.comment ?? s.feedback?.comment ?? ''}
                    onChange={(e) =>
                      setFbDrafts((p) => ({
                        ...p,
                        [s.id]: { comment: e.target.value, grade: p[s.id]?.grade ?? s.feedback?.gradeDisplay ?? '' },
                      }))
                    }
                    placeholder="Write constructive feedback..."
                    className="sm:col-span-7 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
                  />
                  <input
                    type="text"
                    value={fbDrafts[s.id]?.grade ?? s.feedback?.gradeDisplay ?? ''}
                    onChange={(e) =>
                      setFbDrafts((p) => ({
                        ...p,
                        [s.id]: { comment: p[s.id]?.comment ?? s.feedback?.comment ?? '', grade: e.target.value },
                      }))
                    }
                    placeholder="Grade (e.g., 95/100)"
                    className="sm:col-span-3 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
                  />
                  <button
                    type="button"
                    onClick={() => postFeedback(s.id)}
                    className="sm:col-span-2 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium min-h-[42px]"
                  >
                    Return Work
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                School Attendance Streak Roster ({attendanceData?.today || 'Today'})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Supportive consistency tracking for {user.schoolName} students only.
              </p>
            </div>
            <div className="space-y-2">
              {(attendanceData?.roster || []).map((st: any) => (
                <div
                  key={st.student_id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{st.display_name}</div>
                    <div className="text-slate-500">
                      {st.grade || 'Student'} · {st.streak_badge || 'Attendance Starter'}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="font-bold text-[#1D4ED8] dark:text-sky-400">
                      Lvl {st.level} · {st.current_streak}d streak
                    </div>
                    <div className="text-slate-500">{st.total_checkins} check-ins</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Student Check-In Logs & Verification
            </h2>
            {!attendanceData || attendanceData.logs.length === 0 ? (
              <p className="text-sm text-slate-500">No student attendance check-ins recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {attendanceData.logs.map((log: any) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">{log.studentName}</span>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                          {log.attendanceDate} · {log.periodNum === 0 ? 'Daily Quest' : `Period ${log.periodNum}`}
                        </span>
                        {log.verifiedBy ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Verified ({log.status})
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-300 font-semibold">
                            Status: {log.status}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 mt-1">
                        {log.classTitle || 'Daily Campus Check-In'}
                        {log.academyLocation ? ` · ${log.academyLocation}` : ''} · +{log.xpEarned} XP
                      </div>
                      {log.moodNote && (
                        <div className="text-slate-500 mt-0.5">Student note: “{log.moodNote}”</div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => verifyAttendance(log.id, 'on_time')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 min-h-[34px]"
                      >
                        Verify On-Time
                      </button>
                      <button
                        type="button"
                        onClick={() => verifyAttendance(log.id, 'present')}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium min-h-[34px]"
                      >
                        Present
                      </button>
                      <button
                        type="button"
                        onClick={() => verifyAttendance(log.id, 'excused')}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium min-h-[34px]"
                      >
                        Excused
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={postAnnouncement}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
          >
            <h2 className="font-display text-base font-bold">Post Announcement</h2>
            <select
              value={annAudience}
              onChange={(e) => setAnnAudience(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            >
              <option value="class">Class Students</option>
              <option value="school">Whole School</option>
              <option value="parents">Parents & Guardians</option>
            </select>
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Announcement Title"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
            <textarea
              rows={3}
              required
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="Announcement details..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]">
              Publish Announcement
            </button>
          </form>
          <div className="lg:col-span-7 space-y-3">
            {data.announcements.map((a: any) => (
              <div key={a.id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500">
                  {a.audience} · {a.author_name} · {a.created_at.slice(0, 10)}
                </div>
                <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">{a.title}</div>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{a.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'exceptions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={postException}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
          >
            <h2 className="font-display text-base font-bold">Add Temporary Schedule Exception</h2>
            <p className="text-xs text-slate-500">Permanent student timetables remain completely intact.</p>
            <input
              type="text"
              required
              value={excTitle}
              onChange={(e) => setExcTitle(e.target.value)}
              placeholder="e.g., Science Fair Assembly"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={excDate}
                onChange={(e) => setExcDate(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              />
              <select
                value={excType}
                onChange={(e) => setExcType(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="room_change">Room Change</option>
                <option value="assembly">Assembly</option>
                <option value="substitute">Substitute Teacher</option>
                <option value="field_trip">Field Trip</option>
                <option value="early_dismissal">Early Dismissal</option>
              </select>
            </div>
            <input
              type="text"
              value={excLoc}
              onChange={(e) => setExcLoc(e.target.value)}
              placeholder="Temporary Fictional Academy Location"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            />
            <textarea
              rows={2}
              value={excNotes}
              onChange={(e) => setExcNotes(e.target.value)}
              placeholder="Helpful note for students and families..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]">
              Save Temporary Exception
            </button>
          </form>
          <div className="lg:col-span-7 space-y-3">
            {data.exceptions.map((ex: any) => (
              <div key={ex.id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs font-mono text-amber-700 dark:text-amber-400">
                  {ex.exception_date} · {ex.exception_type}
                </div>
                <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">{ex.title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{ex.notes}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. PARENT & GUARDIAN PORTAL (STRICT PRIVACY BOUNDARIES)
 * ========================================================================== */
export const ParentPortalView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<{ children: any[]; announcements: any[] } | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadParent = async () => {
    try {
      const res = await apiFetch<{ children: any[]; announcements: any[] }>('/api/parent/dashboard');
      setData(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadParent();
  }, []);

  const toggleSetting = async (child: any, key: string) => {
    const next = { ...child.settings, [key]: !child.settings[key] };
    try {
      await apiFetch(`/api/parent/preferences/${child.relationshipId}`, {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setSavedMsg(`Updated family privacy & notification preferences for ${child.studentName}.`);
      loadParent();
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to update family privacy preferences.');
    }
  };

  if (!data) {
    return <div className="p-8 text-sm text-slate-500">Loading Parent & Guardian Portal...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          {user.schoolName} · Verified Guardian Account · Child Privacy & Trust Boundaries Enforced
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Parent & Guardian Portal</h1>
      </div>

      {savedMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}

      {data.children.map((ch) => (
        <div
          key={ch.relationshipId}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">{ch.studentName}</h2>
              <p className="text-xs text-slate-500">
                {ch.grade} · Relationship: {ch.relationshipType} · Documented Growth Milestones:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{ch.documentedGrowthCount}</span>
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500">Attendance Streak</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  {ch.attendanceSummary?.currentStreak ?? 0}d · Lvl {ch.attendanceSummary?.level ?? 1}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500">Total Check-Ins</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  {ch.attendanceSummary?.totalCheckins ?? 0}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500">Active SMART Goals</div>
                <div className="font-mono font-bold text-[#1D4ED8] dark:text-sky-400">
                  {ch.activeSmartGoalsCount ?? 0}
                </div>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-100 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#1D4ED8]" />
            <span>{ch.privacyBoundaryNotice}</span>
          </div>

          {/* Guardian Controls */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2.5">
              Authorized Communication & Notification Controls
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(
                [
                  ['messagingAllowed', 'Three-Way Messaging Enabled'],
                  ['scheduleVisible', 'Show Timetable Overview'],
                  ['gradesVisible', 'Show Authorized Teacher Grades'],
                  ['notifyAnnouncements', 'School Announcement Alerts'],
                  ['notifyAssignments', 'Assignment Due Reminders'],
                  ['notifyScheduleChanges', 'Schedule Exception Alerts'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleSetting(ch, k)}
                  className={`flex items-center justify-between p-3 rounded-xl border text-xs font-medium min-h-[44px] ${
                    ch.settings[k]
                      ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/20 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono">{ch.settings[k] ? 'ON' : 'OFF'}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Assignments & Authorized Feedback</h3>
              {ch.assignments.map((a: any, idx: number) => (
                <div key={idx} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{a.title}</div>
                    <div className="text-slate-500">
                      {a.subject} · Due {a.due_date}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div>{a.submission_status || 'pending'}</div>
                    {a.grade_display && <div className="text-emerald-700 dark:text-emerald-400">{a.grade_display}</div>}
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">School Announcements</h3>
              {data.announcements.map((ann) => (
                <div key={ann.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-white">{ann.title}</div>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{ann.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}

      {/* Separate Parent & Guardian GPS Visibility System */}
      <ParentGpsVisibilityPanel />

      {/* Guardian Emergency Safeguarding Alerts (Only Shown For Verified Linked Children) */}
      <EmergencyRecoveryPanel user={user} />
    </div>
  );
};

/* ============================================================================
 * 3. SECTION 29 — ADMINISTRATOR PROJECT CONTROL CENTER (TRUTH-FIRST)
 * ========================================================================== */
export const AdminControlCenterView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<
    | 'overview'
    | 'auth-rbac'
    | 'tests'
    | 'activity'
    | 'mira'
    | 'safety'
    | 'recovery'
    | 'infra'
    | 'issues'
    | 'approvals'
    | 'reports'
  >('overview');
  const [expandedFeat, setExpandedFeat] = useState<string | null>(null);
  const [testFilter, setTestFilter] = useState<'all' | 'acceptance' | 'reporting' | 'FAIL' | 'BLOCKED'>('all');
  const [runningTests, setRunningTests] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Add Issue form
  const [issDesc, setIssDesc] = useState('');
  const [issFeat, setIssFeat] = useState('Mira Reflecta');
  const [issSev, setIssSev] = useState<IssueRecord['severity']>('MEDIUM');

  const loadControlCenter = async () => {
    try {
      const res = await apiFetch('/api/admin/control-center');
      setData(res);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to load Control Center.');
    }
  };

  useEffect(() => {
    loadControlCenter();
  }, []);

  const runLiveTests = async () => {
    setRunningTests(true);
    setBanner(null);
    try {
      const res = await apiFetch<any>('/api/admin/tests/run', { method: 'POST' });
      setBanner(
        `Executed ${res.summary.total} live tests: ${res.summary.passed} PASS, ${res.summary.failed} FAIL, ${res.summary.blocked} BLOCKED.`
      );
      await loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Test execution failed.');
    } finally {
      setRunningTests(false);
    }
  };

  const runBackup = async () => {
    setBackingUp(true);
    setBanner(null);
    try {
      const res = await apiFetch<any>('/api/admin/db/backup', { method: 'POST' });
      const fileName = res.created?.backupPath ?? res.verified?.backupFile ?? 'snapshot.sqlite';
      const bytes = res.created?.sizeBytes ?? 0;
      const tables = res.verified?.verifiedTables ?? 0;
      setBanner(`SQLite snapshot created & integrity verified: ${fileName} (${bytes} bytes, ${tables} tables verified).`);
      await loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setBackingUp(false);
    }
  };

  const updateSafety = async (id: string, status: SafetyReport['status']) => {
    try {
      await apiFetch(`/api/admin/safety-reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNotes: `Status set to ${status} by ${user.email}` }),
      });
      setBanner(`Safeguarding report ${id} updated to ${status}.`);
      loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to update safeguarding report.');
    }
  };

  const addIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issDesc.trim()) return;
    try {
      await apiFetch('/api/admin/issues', {
        method: 'POST',
        body: JSON.stringify({ description: issDesc.trim(), severity: issSev, affectedFeature: issFeat }),
      });
      setIssDesc('');
      setBanner('Issue logged to Centralized Issue Register.');
      loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to log issue.');
    }
  };

  const updateIssueStatus = async (id: string, status: IssueRecord['status']) => {
    try {
      await apiFetch(`/api/admin/issues/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, assignedOwner: user.email }),
      });
      setBanner(`Issue ${id} moved to ${status}.`);
      loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to update issue status.');
    }
  };

  const decideApproval = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      const res = await apiFetch<{ executionResult: string }>(`/api/admin/approvals/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setBanner(res.executionResult);
      loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to record approval decision.');
    }
  };

  const generateReport = async (level: 'DAILY' | 'WEEKLY' | 'RELEASE') => {
    try {
      const res = await apiFetch<{ id: string }>('/api/admin/reports/generate', {
        method: 'POST',
        body: JSON.stringify({ level }),
      });
      setBanner(`Generated ${level} Control Center report (${res.id}).`);
      loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to generate Control Center report.');
    }
  };

  const downloadCsv = async (reportId: string) => {
    const token = getAuthToken();
    const res = await fetch(`/api/admin/reports/${reportId}/csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!data) {
    return <div className="p-8 text-sm text-slate-500">Loading Administrator Project Control Center...</div>;
  }

  const filteredTests = (data.tests as AcceptanceTestResult[]).filter((t) => {
    if (testFilter === 'all') return true;
    if (testFilter === 'acceptance' || testFilter === 'reporting') return t.suite === testFilter;
    return t.status === testFilter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Admin-Only Governance & Verification · Platform Owner: {user.email}
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Administrator Project Control Center
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            disabled={runningTests}
            onClick={runLiveTests}
            className="px-4 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#1E40AF] min-h-[42px]"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {runningTests
                ? `Running ${data.summary.totalTests} Live Tests...`
                : `Run All ${data.summary.totalTests} Verification Tests`}
            </span>
          </button>
          <button
            type="button"
            disabled={backingUp}
            onClick={runBackup}
            className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{backingUp ? 'Backing Up...' : 'Backup & Verify SQLite'}</span>
          </button>
        </div>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm text-blue-950 dark:text-blue-100">
          {banner}
        </div>
      )}

      {/* Dual Honest Progress Metrics (Section 29.11) */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Development Completion</div>
          <div className="font-mono text-3xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {data.scores.developmentCompletionPct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data.summary.implementedFeatures}/{data.summary.totalFeatures} features implemented
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Verified Operational Readiness</div>
          <div className="font-mono text-3xl font-bold text-[#1D4ED8] dark:text-sky-400 mt-1 tabular-nums">
            {data.scores.verifiedReadinessPct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data.summary.verifiedFeatures} verified · {data.summary.passedTests}/{data.summary.totalTests} tests PASS
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Open Issues & Approvals</div>
          <div className="font-mono text-3xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {data.summary.openIssues} / {data.summary.requiresApproval}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data.summary.openCriticalOrHighIssues} Critical/High · {data.summary.unresolvedSafetyReports} Safety Queue
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Mira AI Provider Status</div>
          <div className="font-display text-lg font-bold text-slate-900 dark:text-white mt-2">
            {data.miraMonitoring.availability.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            Model: {data.miraMonitoring.availability.model}
          </div>
        </div>
      </div>

      {data.scores.readinessCapReason && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Honesty Cap Active: {data.scores.readinessCapReason}</span>
        </div>
      )}

      {/* Control Center Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3 print:hidden">
        {(
          [
            ['overview', 'Overview & Features'],
            ['auth-rbac', 'Auth, RBAC & Tenants'],
            ['tests', `Tests (${data.summary.totalTests})`],
            ['activity', 'Activity Log'],
            ['mira', 'Mira Ops'],
            ['safety', `Safeguarding (${data.safetyReports.length})`],
            ['recovery', 'Emergency & GPS Governance'],
            ['infra', 'Infrastructure'],
            ['issues', `Issues (${data.issues.length})`],
            ['approvals', `Approvals (${data.approvals.length})`],
            ['reports', 'Reports & Export'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap min-h-[38px] ${
              tab === k
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
            <h2 className="font-display text-base font-bold mb-3">Phase Completion Breakdown</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-4">Phase</th>
                    <th className="py-2 pr-4">Features</th>
                    <th className="py-2 pr-4">Dev Implemented</th>
                    <th className="py-2">Verified Ready</th>
                  </tr>
                </thead>
                <tbody>
                  {data.phases.map((p: any) => (
                    <tr key={p.phase} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">{p.phase}</td>
                      <td className="py-2.5 pr-4 font-mono">{p.total}</td>
                      <td className="py-2.5 pr-4 font-mono">{p.devPct}%</td>
                      <td className="py-2.5 font-mono text-[#1D4ED8] dark:text-sky-400">{p.verifiedPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-bold">
              Feature-by-Feature Inventory ({data.features.length} Tracked Subsystems)
            </h2>
            <div className="space-y-2">
              {(data.features as FeatureInventoryItem[]).map((f) => {
                const open = expandedFeat === f.id;
                return (
                  <div key={f.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                    <button
                      type="button"
                      onClick={() => setExpandedFeat(open ? null : f.id)}
                      className="w-full text-left flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">{f.featureName}</span>
                        <span className="text-xs text-slate-500 ml-2">· {f.phase}</span>
                      </div>
                      <span
                        className={`text-xs font-mono font-semibold ${
                          f.status === 'VERIFIED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : f.status === 'FAILED'
                            ? 'text-red-600'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {f.status}
                      </span>
                    </button>
                    {open && (
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-slate-500 font-semibold">Completed Functionality</div>
                          <p className="text-slate-800 dark:text-slate-200 mt-0.5">{f.completedFunctionality}</p>
                        </div>
                        <div>
                          <div className="text-slate-500 font-semibold">Missing / Dependencies</div>
                          <p className="text-slate-800 dark:text-slate-200 mt-0.5">
                            {f.missingFunctionality} · Deps: {f.dependencies}
                          </p>
                        </div>
                        <div>
                          <div className="text-slate-500 font-semibold">Layer Status (Backend / DB / UI)</div>
                          <p className="font-mono mt-0.5">
                            {f.backendStatus} / {f.dbStatus} / {f.frontendStatus}
                          </p>
                        </div>
                        <div>
                          <div className="text-slate-500 font-semibold">Verification Evidence</div>
                          <p className="text-slate-700 dark:text-slate-300 mt-0.5">{f.evidence}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'tests' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">
              Executable Verification Matrix (
              {(data.tests as AcceptanceTestResult[]).filter((t) => t.suite === 'acceptance').length} Acceptance +{' '}
              {(data.tests as AcceptanceTestResult[]).filter((t) => t.suite === 'reporting').length} Reporting Tests)
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'acceptance', 'reporting', 'FAIL', 'BLOCKED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTestFilter(f)}
                  className={`px-3 py-1 rounded-md text-xs font-medium ${
                    testFilter === f ? 'bg-[#1D4ED8] text-white' : 'border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Test Description</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Actual Result & Evidence</th>
                  <th className="py-2">Executed</th>
                </tr>
              </thead>
              <tbody>
                {filteredTests.map((t) => (
                  <tr key={t.testId} className="border-b border-slate-100 dark:border-slate-800/60 align-top">
                    <td className="py-2.5 pr-3 font-mono font-semibold whitespace-nowrap">{t.testId}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900 dark:text-white">{t.description}</div>
                      <div className="text-slate-500">{t.category}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          t.status === 'PASS'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : t.status === 'FAIL'
                            ? 'text-red-600'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                      <div>{t.actualResult}</div>
                      {t.evidence && <div className="text-slate-500 mt-0.5">{t.evidence}</div>}
                    </td>
                    <td className="py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {t.executedAt ? t.executedAt.slice(0, 19).replace('T', ' ') : 'Not yet run'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h2 className="font-display text-base font-bold">Append-Only Development & Operational Activity Log</h2>
          <div className="space-y-2">
            {data.activity.map((ev: any) => (
              <div key={ev.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs flex justify-between gap-4">
                <div>
                  <span className="font-mono font-semibold text-[#1D4ED8] dark:text-sky-400">{ev.event_type}</span>{' '}
                  <span className="text-slate-800 dark:text-slate-200">{ev.description}</span>
                </div>
                <div className="font-mono text-slate-500 shrink-0">
                  {ev.actor} · {String(ev.created_at).slice(0, 19).replace('T', ' ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'mira' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-base font-bold">Mira Reflecta Operational Telemetry (Privacy-Minimized)</h2>
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-xs text-blue-900 dark:text-blue-200">
            {data.miraMonitoring.privacyNote}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Logged Requests</div>
              <div className="font-mono text-xl font-bold mt-1">{data.miraMonitoring.totalRequestsLogged}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Success / Fail</div>
              <div className="font-mono text-xl font-bold mt-1">
                {data.miraMonitoring.successCount} / {data.miraMonitoring.failedCount}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Avg Latency</div>
              <div className="font-mono text-xl font-bold mt-1">
                {data.miraMonitoring.avgLatencyMs !== null ? `${data.miraMonitoring.avgLatencyMs}ms` : 'N/A'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Safety Triggers / Memory</div>
              <div className="font-mono text-xl font-bold mt-1">
                {data.miraMonitoring.safetyFilterTriggers} / {data.miraMonitoring.authorizedMemoryRecords}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'safety' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-display text-base font-bold">Child Safety & Safeguarding Escalation Queue</h2>
          {data.safetyReports.length === 0 ? (
            <p className="text-sm text-slate-500">No safety reports logged.</p>
          ) : (
            <div className="space-y-3">
              {(data.safetyReports as SafetyReport[]).map((sr) => (
                <div key={sr.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-mono text-slate-500">
                      {sr.id} · Category: {sr.category} · Reporter: {sr.reporterName || sr.reporterId}
                    </div>
                    <select
                      value={sr.status}
                      onChange={(e) => updateSafety(sr.id, e.target.value as SafetyReport['status'])}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    >
                      {['RECEIVED', 'UNDER REVIEW', 'ESCALATED', 'ACTION REQUIRED', 'RESOLVED', 'CLOSED'].map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200">{sr.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'auth-rbac' && <AuthRbacTenantPanel user={user} />}

      {tab === 'recovery' && <AdminSafeguardingGovernancePanel user={user} />}

      {tab === 'infra' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-base font-bold">Database & Infrastructure Health (Zero Simulated Telemetry)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Database Engine</div>
              <div className="font-mono font-semibold mt-1">{data.infrastructure.databaseStatus}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Normalized Tables / Size</div>
              <div className="font-mono font-semibold mt-1">
                {data.infrastructure.tableCount} tables · {Math.round(data.infrastructure.storageBytes / 1024)} KB
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">Latest Verified Backup</div>
              <div className="font-mono font-semibold mt-1 truncate">{data.infrastructure.latestBackup}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">External APM Telemetry</div>
              <div className="font-mono font-semibold mt-1 text-amber-700 dark:text-amber-400">
                {data.infrastructure.externalApmTelemetry}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">External Push Provider</div>
              <div className="font-mono font-semibold mt-1 text-amber-700 dark:text-amber-400">
                {data.infrastructure.pushNotificationProvider}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <div className="text-slate-500">External School SIS Sync</div>
              <div className="font-mono font-semibold mt-1">{data.infrastructure.externalSisIntegration}</div>
            </div>
          </div>
        </div>
      )}

      {tab === 'issues' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={addIssue}
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
          >
            <h2 className="font-display text-base font-bold">Log New Issue / Defect</h2>
            <select
              value={issSev}
              onChange={(e) => setIssSev(e.target.value as IssueRecord['severity'])}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            >
              {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={issFeat}
              onChange={(e) => setIssFeat(e.target.value)}
              placeholder="Affected Feature"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
            />
            <textarea
              rows={3}
              required
              value={issDesc}
              onChange={(e) => setIssDesc(e.target.value)}
              placeholder="Factual issue description & reproduction notes..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button type="submit" className="w-full py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold min-h-[40px]">
              Record Issue
            </button>
          </form>
          <div className="lg:col-span-8 space-y-3">
            {(data.issues as IssueRecord[]).map((iss) => (
              <div key={iss.id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono">
                    <span className="font-bold">{iss.id}</span> ·{' '}
                    <span className={iss.severity === 'HIGH' || iss.severity === 'CRITICAL' ? 'text-red-600 font-semibold' : ''}>
                      {iss.severity}
                    </span>{' '}
                    · {iss.affectedFeature}
                  </div>
                  <select
                    value={iss.status}
                    onChange={(e) => updateIssueStatus(iss.id, e.target.value as IssueRecord['status'])}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                  >
                    {['OPEN', 'ACKNOWLEDGED', 'IN PROGRESS', 'RESOLVED_PENDING_RETEST', 'VERIFIED_CLOSED'].map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-sm text-slate-800 dark:text-slate-200">{iss.description}</p>
                <div className="text-xs text-slate-500">Evidence: {iss.evidence}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <div className="space-y-4">
          {(data.approvals as ApprovalRequest[]).map((a) => (
            <div
              key={a.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-slate-500">
                    {a.id} · {a.changeType}
                  </div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{a.title}</h3>
                </div>
                <span className="text-xs font-mono font-semibold text-[#1D4ED8] dark:text-sky-400">{a.status}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                <strong>What changes:</strong> {a.whatWillChange} — <strong>Consequences:</strong> {a.consequences}
              </p>
              {a.executionResult && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200">
                  {a.executionResult}
                </div>
              )}
              {a.status === 'REQUIRES APPROVAL' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => decideApproval(a.id, 'APPROVED')}
                    className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
                  >
                    Approve & Execute Change
                  </button>
                  <button
                    type="button"
                    onClick={() => decideApproval(a.id, 'REJECTED')}
                    className="px-4 py-2 rounded-lg border border-red-300 text-red-700 dark:text-red-400 text-xs font-semibold min-h-[40px]"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">Daily, Weekly & Release Reports</h2>
              <p className="text-xs text-slate-500">Generate timestamped snapshots and export real CSV or Print/PDF.</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {(['DAILY', 'WEEKLY', 'RELEASE'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => generateReport(lvl)}
                  className="px-3.5 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold min-h-[40px]"
                >
                  Generate {lvl} Report
                </button>
              ))}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px]"
              >
                <Printer className="w-3.5 h-3.5" /> Print / Save PDF
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {data.reports.length === 0 ? (
              <p className="text-xs text-slate-500">Generate a report snapshot above to archive and download CSV.</p>
            ) : (
              data.reports.map((r: any) => (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{r.title}</div>
                    <div className="font-mono text-slate-500">
                      {r.id} · By {r.generated_by} · {String(r.created_at).slice(0, 19).replace('T', ' ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadCsv(r.id)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 font-medium inline-flex items-center gap-1.5 min-h-[36px]"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Download CSV
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. ACCOUNT, ACCESSIBILITY, PRIVACY & SAFETY SETTINGS
 * ========================================================================== */
export const SettingsAndSafetyView: React.FC<{
  user: AuthUser;
  prefs: AccessibilityPrefs;
  onUpdatePrefs: (next: AccessibilityPrefs) => void;
}> = ({ user, prefs, onUpdatePrefs }) => {
  const [cat, setCat] = useState('bullying');
  const [desc, setDesc] = useState('');
  const [safetyMsg, setSafetyMsg] = useState<string | null>(null);
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);

  const savePrefs = async (patch: Partial<AccessibilityPrefs>) => {
    const next = { ...prefs, ...patch };
    onUpdatePrefs(next);
    if (user.role === 'student') {
      try {
        await apiFetch('/api/student/accessibility', { method: 'PUT', body: JSON.stringify(next) });
      } catch {
        // local UI still updates
      }
    }
  };

  const submitSafety = async (e: React.FormEvent) => {
    e.preventDefault();
    if (desc.trim().length < 5) return;
    try {
      const res = await apiFetch<{ guidance: string }>('/api/safety/report', {
        method: 'POST',
        body: JSON.stringify({ category: cat, description: desc.trim() }),
      });
      setDesc('');
      setSafetyMsg(res.guidance);
    } catch (err) {
      setSafetyMsg(err instanceof Error ? err.message : 'Unable to submit safeguarding report.');
    }
  };

  const exportData = async () => {
    try {
      const payload = await apiFetch('/api/privacy/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bully-your-bestie-export-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setPrivacyMsg('Your account data export has been downloaded.');
    } catch (err) {
      setPrivacyMsg(err instanceof Error ? err.message : 'Unable to export account data.');
    }
  };

  const clearLearningData = async (clearMiraChats: boolean, clearMemories: boolean) => {
    try {
      await apiFetch('/api/privacy/delete-learning-data', {
        method: 'POST',
        body: JSON.stringify({ clearMiraChats, clearMemories }),
      });
      setPrivacyMsg(
        clearMiraChats
          ? 'Private Mira Reflecta chat history cleared.'
          : 'Authorized learning memory notes cleared.'
      );
    } catch (err) {
      setPrivacyMsg(err instanceof Error ? err.message : 'Unable to clear learning data.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="flex items-center gap-4">
          <img
            src="/src/assets/images/bulldog_avatar_badge_1795892820590.jpg"
            alt="Bully Your Bestie profile mascot"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-full object-cover ring-2 ring-sky-400 shadow-md shrink-0"
          />
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
              Your Profile · {user.schoolName} · {user.role.toUpperCase()}
            </p>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {user.displayName} — Account & Safety Settings
            </h1>
          </div>
        </div>
        <div className="text-xs text-slate-500 dark:text-blue-200/80">
          Accessibility, Comfort, Safeguarding & Honest Privacy Controls
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <Sliders className="w-4 h-4 text-[#1D4ED8]" />
            <span>Accessibility & Device Performance</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Text Size</label>
              <select
                value={prefs.textScale}
                onChange={(e) => savePrefs({ textScale: e.target.value as AccessibilityPrefs['textScale'] })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="sm">Compact</option>
                <option value="md">Standard</option>
                <option value="lg">Large</option>
                <option value="xl">Extra Large</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">3D Graphics Quality</label>
              <select
                value={prefs.graphicsQuality}
                onChange={(e) =>
                  savePrefs({ graphicsQuality: e.target.value as AccessibilityPrefs['graphicsQuality'] })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="high">High Detail</option>
                <option value="balanced">Balanced (Recommended)</option>
                <option value="performance">School Chromebook / Lite</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                ['darkMode', 'Dark Theme'],
                ['highContrast', 'High Contrast Mode'],
                ['reducedMotion', 'Reduced Motion'],
                ['prefer2DWorlds', 'Use Accessible 2D Maps'],
                ['captionsEnabled', 'Captions Enabled'],
                ['ttsEnabled', 'Read-Aloud (TTS)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => savePrefs({ [key]: !prefs[key] })}
                className={`flex items-center justify-between p-3 rounded-xl border text-xs font-medium min-h-[44px] ${
                  prefs[key]
                    ? 'border-[#1D4ED8] bg-blue-50/60 dark:bg-blue-950/30 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono">{prefs[key] ? 'ON' : 'OFF'}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 space-y-6">
          <form
            onSubmit={submitSafety}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-3"
          >
            <div className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>Ask a Trusted Adult / Safety Report</span>
            </div>
            <p className="text-xs text-slate-500">
              Speaking up about bullying, threats, or anything unsafe is always brave and right—never “snitching.”
            </p>
            <select
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
            >
              <option value="bullying">Bullying or Unkind Treatment</option>
              <option value="inappropriate_message">Inappropriate Message</option>
              <option value="unauthorized_contact">Unauthorized Contact</option>
              <option value="danger">Safety or Danger Concern</option>
              <option value="other">Other Concern</option>
            </select>
            <textarea
              rows={3}
              required
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Tell a trusted school adult what happened..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            {safetyMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
                {safetyMsg}
              </div>
            )}
            <button
              type="submit"
              className="px-4 py-2.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 min-h-[42px]"
            >
              Submit Safeguarding Report
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <div className="flex items-center gap-2 font-display text-base font-bold">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Data Privacy, Export & Legal Readiness</span>
            </div>
            {privacyMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{privacyMsg}</div>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={exportData}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
              >
                <Download className="w-3.5 h-3.5" /> Export My Data (JSON)
              </button>
              {user.role === 'student' && (
                <>
                  <button
                    type="button"
                    onClick={() => clearLearningData(true, false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear Mira Chats
                  </button>
                  <button
                    type="button"
                    onClick={() => clearLearningData(false, true)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium min-h-[40px]"
                  >
                    Clear Learning Memory
                  </button>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 leading-relaxed pt-1">
              Technical safeguards implemented: password hashing, step-up authentication for sensitive actions,
              role-based access control, school tenant isolation, routine classroom proximity attendance (no GPS),
              consent-based AES-256-GCM encrypted guardian GPS visibility, tamper-evident audit chains, and private
              student reflections. Formal COPPA/FERPA legal sign-off is tracked openly as a human compliance
              prerequisite prior to live school deployment.
            </p>
          </div>

          {user.role === 'student' && <StudentLocationTransparencyCard />}
        </div>
      </div>
    </div>
  );
};
