import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  Lock,
  MessageSquare,
  Play,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch, getAuthToken, setAuthToken } from '../api';
import { handleSpotlightLeave, handleSpotlightMove, playUiTone } from '../interactionFx';
import type {
  AcceptanceTestResult,
  AccessibilityPrefs,
  AppAdminConfig,
  AppSection,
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
import {
  ClassroomWhiteboardView,
  SchoolVideoBoardView,
  TeacherVideoLessonStudioPanel,
} from './GameSystemsViews';

/* ============================================================================
 * 1. TEACHER & SCHOOL PORTAL
 * ========================================================================== */
export const TeacherPortalView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [data, setData] = useState<any>(null);
  const [attendanceData, setAttendanceData] = useState<{ today: string; roster: any[]; logs: any[] } | null>(null);
  const [tab, setTab] = useState<
    | 'classrooms'
    | 'video-studio'
    | 'whiteboard'
    | 'video-board'
    | 'proximity'
    | 'emergency'
    | 'assignments'
    | 'submissions'
    | 'attendance'
    | 'announcements'
    | 'exceptions'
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
  const [enrollPick, setEnrollPick] = useState<Record<string, string>>({});
  const [subFilter, setSubFilter] = useState<'all' | 'pending' | 'returned'>('all');
  const [subSearch, setSubSearch] = useState('');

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
      playUiTone('tap');
      setStatusMsg(`Attendance entry marked "${status}" and teacher verification saved.`);
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to verify attendance entry.');
    }
  };

  const enrollStudent = async (classroomId: string) => {
    const studentId = enrollPick[classroomId];
    if (!studentId) return;
    try {
      const res = await apiFetch<{ classroomName: string; studentName: string }>(
        `/api/teacher/classrooms/${classroomId}/enroll`,
        { method: 'POST', body: JSON.stringify({ studentId }) }
      );
      playUiTone('nav');
      setStatusMsg(`Enrolled ${res.studentName} in ${res.classroomName}.`);
      setEnrollPick((p) => ({ ...p, [classroomId]: '' }));
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to enroll student.');
    }
  };

  const deleteTeacherResource = async (kind: 'assignments' | 'announcements' | 'schedule-exception', id: string, label: string) => {
    try {
      await apiFetch(`/api/teacher/${kind}/${id}`, { method: 'DELETE' });
      playUiTone('tap');
      setStatusMsg(`Removed ${label}.`);
      loadTeacher();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : `Unable to remove ${label}.`);
    }
  };

  const teacherAssignments: any[] = data.assignments || [];
  const pendingGradingCount = (data.submissions || []).filter((s: any) => !s.feedback).length;
  const verifiedCheckinsCount = (attendanceData?.logs || []).filter((l: any) => l.verifiedBy).length;
  const filteredSubmissions = (data.submissions || []).filter((s: any) => {
    if (subFilter === 'pending' && s.feedback) return false;
    if (subFilter === 'returned' && !s.feedback) return false;
    const q = subSearch.trim().toLowerCase();
    if (q) {
      return (
        String(s.studentName || '').toLowerCase().includes(q) ||
        String(s.assignmentTitle || '').toLowerCase().includes(q) ||
        String(s.subject || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          {user.schoolName} · School-Scoped Teacher Workspace · Private Student Reflections Remain Protected
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Teacher & School Portal</h1>
      </div>

      {/* Live School-Scoped Teacher KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Active Classrooms', value: data.classrooms.length, accent: 'text-[#1D4ED8] dark:text-sky-400' },
          { label: 'School Students', value: (data.students || []).length, accent: 'text-slate-900 dark:text-white' },
          { label: 'Published Assignments', value: teacherAssignments.length, accent: 'text-slate-900 dark:text-white' },
          {
            label: 'Pending Grading',
            value: pendingGradingCount,
            accent: pendingGradingCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
          },
          { label: 'Verified Check-Ins', value: verifiedCheckinsCount, accent: 'text-emerald-700 dark:text-emerald-400' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4"
          >
            <div className="text-xs text-slate-500">{kpi.label}</div>
            <div className={`font-mono text-2xl font-bold mt-1 tabular-nums ${kpi.accent}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['classrooms', `Classrooms (${data.classrooms.length})`],
            ['video-studio', 'AI Video Lesson Studio'],
            ['whiteboard', 'Interactive Whiteboard'],
            ['video-board', 'School Video Board'],
            ['proximity', 'Auto Proximity Attendance'],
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
            className={`px-4 py-2 rounded-lg text-xs font-semibold min-h-[40px] ${
              tab === k
                ? k === 'emergency'
                  ? 'bg-rose-700 text-white'
                  : 'byb-glossy-btn text-white'
                : 'bg-white dark:bg-[#0D1330] border border-slate-200 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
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
            {data.classrooms.map((c: any) => {
              const enrolledIds: string[] = c.enrolledStudentIds || [];
              const enrolledStudents = (data.students || []).filter((st: any) => enrolledIds.includes(st.id));
              const availableToEnroll = (data.students || []).filter((st: any) => !enrolledIds.includes(st.id));
              return (
                <div
                  key={c.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500">
                        {c.subject} · {c.roomCode} · <span className="font-mono tabular-nums">{c.studentCount}</span> Enrolled Students
                      </div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">{c.name}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAsgClassId(c.id);
                        setAsgSubject(c.subject);
                        setTab('assignments');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:border-[#1D4ED8] min-h-[34px]"
                    >
                      Post Assignment →
                    </button>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{c.description}</p>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Roster:{' '}
                      {enrolledStudents.length > 0
                        ? enrolledStudents.map((s: any) => `${s.display_name}${s.grade ? ` (${s.grade})` : ''}`).join(', ')
                        : 'No students enrolled yet'}
                    </div>
                    {availableToEnroll.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        <select
                          aria-label={`Enroll student in ${c.name}`}
                          value={enrollPick[c.id] || ''}
                          onChange={(e) => setEnrollPick((p) => ({ ...p, [c.id]: e.target.value }))}
                          className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[36px]"
                        >
                          <option value="">Select school student to enroll…</option>
                          {availableToEnroll.map((st: any) => (
                            <option key={st.id} value={st.id}>
                              {st.display_name} ({st.grade || 'Student'})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!enrollPick[c.id]}
                          onClick={() => enrollStudent(c.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 min-h-[36px]"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Enroll
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={createAssignment}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 h-fit"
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
              className="w-full px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]"
            >
              Publish Assignment & Notify Class
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Published Assignments ({teacherAssignments.length})
              </h2>
            </div>
            {teacherAssignments.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-sm text-slate-500">
                No assignments published yet. Create your first classroom assignment on the left.
              </div>
            ) : (
              teacherAssignments.map((a: any) => (
                <div
                  key={a.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500">
                      {a.classroomName} · {a.subject} · Due <span className="font-mono">{a.dueDate}</span> ·{' '}
                      <span className="font-mono font-semibold text-[#1D4ED8] dark:text-sky-400">
                        {a.submissionCount} {a.submissionCount === 1 ? 'submission' : 'submissions'}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{a.title}</h3>
                    {a.instructions && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{a.instructions}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTeacherResource('assignments', a.id, `assignment "${a.title}"`)}
                    className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-medium inline-flex items-center gap-1 shrink-0 min-h-[34px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'submissions' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
              {(
                [
                  ['all', `All (${data.submissions.length})`],
                  ['pending', `Needs Grading (${pendingGradingCount})`],
                  ['returned', `Returned (${data.submissions.length - pendingGradingCount})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSubFilter(k)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[34px] ${
                    subFilter === k ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={subSearch}
              onChange={(e) => setSubSearch(e.target.value)}
              placeholder="Filter by student, assignment, or subject..."
              className="sm:w-72 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
            />
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-sm text-slate-500">
              No student submissions match the current filter.
            </div>
          ) : (
            filteredSubmissions.map((s: any) => (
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
                    <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      Returned: {s.feedback.gradeDisplay}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl">
                  {s.contentText || 'Worksheet answers submitted.'}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-medium">Quick Rubric:</span>
                  {[
                    { grade: '100/100', note: 'Exemplary thinking and clear step-by-step work!' },
                    { grade: '90/100', note: 'Strong effort and accurate reasoning. Keep it up!' },
                    { grade: '80/100', note: 'Good progress—double-check your second step and try a quick reflection.' },
                    { grade: 'Revise', note: 'Great start! Let’s review this together or ask Mira for a hint.' },
                  ].map((preset) => (
                    <button
                      key={preset.grade}
                      type="button"
                      onClick={() =>
                        setFbDrafts((p) => ({
                          ...p,
                          [s.id]: { comment: preset.note, grade: preset.grade },
                        }))
                      }
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] text-slate-700 dark:text-slate-200"
                    >
                      {preset.grade}
                    </button>
                  ))}
                </div>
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
              <div
                key={a.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-xs text-slate-500">
                    {a.audience} · {a.author_name} · <span className="font-mono">{a.created_at.slice(0, 10)}</span>
                  </div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">{a.title}</div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{a.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteTeacherResource('announcements', a.id, `announcement "${a.title}"`)}
                  aria-label={`Delete announcement ${a.title}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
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
              <div
                key={ex.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-mono text-amber-700 dark:text-amber-400">
                    {ex.exception_date} · {ex.exception_type}
                  </div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">{ex.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{ex.notes}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteTeacherResource('schedule-exception', ex.id, `schedule exception "${ex.title}"`)}
                  aria-label={`Delete schedule exception ${ex.title}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === 'video-studio' && (
        <TeacherVideoLessonStudioPanel user={user} classrooms={data.classrooms || []} onRefreshDashboard={loadTeacher} />
      )}

      {tab === 'whiteboard' && <ClassroomWhiteboardView user={user} />}

      {tab === 'video-board' && <SchoolVideoBoardView user={user} />}
    </div>
  );
};

/* ============================================================================
 * 1B. DEDICATED SCHOOL PORTAL (Principal / Campus Management Role)
 * ========================================================================== */
export const SchoolPortalView: React.FC<{
  user: AuthUser;
  onSchoolUpdated?: (schoolName: string) => void;
}> = ({ user, onSchoolUpdated }) => {
  const [portal, setPortal] = useState<any>(null);
  const [tab, setTab] = useState<'overview' | 'video-board' | 'whiteboards' | 'video-lessons' | 'proximity' | 'emergency'>('overview');
  const [schoolName, setSchoolName] = useState('');
  const [calendarName, setCalendarName] = useState('');
  const [policySummary, setPolicySummary] = useState('');
  const [clsName, setClsName] = useState('');
  const [clsSubject, setClsSubject] = useState('Mathematics');
  const [clsRoom, setClsRoom] = useState('Room 205');
  const [clsZone, setClsZone] = useState('Academic Wing');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudience, setAnnAudience] = useState<'school' | 'parents' | 'students' | 'teachers'>('school');
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSchoolPortal = async () => {
    try {
      const res = await apiFetch<any>('/api/school/portal');
      setPortal(res);
      if (res.school) {
        setSchoolName(res.school.name || '');
        setCalendarName(res.school.calendarName || '');
        setPolicySummary(res.school.policySummary || '');
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Unable to load School Portal.');
    }
  };

  useEffect(() => {
    loadSchoolPortal();
  }, []);

  const saveSchoolSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (schoolName.trim().length < 2) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ schoolProfile: { name: string } }>('/api/admin/school-profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: schoolName.trim(),
          calendarName: calendarName.trim(),
          policySummary: policySummary.trim(),
        }),
      });
      onSchoolUpdated?.(res.schoolProfile.name);
      setMsg(`Updated campus profile to "${res.schoolProfile.name}".`);
      await loadSchoolPortal();
    } catch (e2) {
      setMsg(e2 instanceof Error ? e2.message : 'Unable to save school profile.');
    } finally {
      setSaving(false);
    }
  };

  const createSchoolClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clsName.trim().length < 2) return;
    setMsg(null);
    try {
      await apiFetch('/api/teacher/classrooms', {
        method: 'POST',
        body: JSON.stringify({
          name: clsName.trim(),
          subject: clsSubject.trim() || 'General',
          roomCode: clsRoom.trim() || 'Room 101',
          academyZone: clsZone.trim() || 'Main Hall',
        }),
      });
      setClsName('');
      playUiTone('success');
      setMsg(`Created classroom "${clsName.trim()}".`);
      await loadSchoolPortal();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to create classroom.');
    }
  };

  const postSchoolAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (annTitle.trim().length < 2 || annBody.trim().length < 3) return;
    setMsg(null);
    try {
      await apiFetch('/api/teacher/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annTitle.trim(),
          body: annBody.trim(),
          audience: annAudience,
        }),
      });
      setAnnTitle('');
      setAnnBody('');
      playUiTone('success');
      setMsg('Published school announcement.');
      await loadSchoolPortal();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to publish announcement.');
    }
  };

  const deleteSchoolAnnouncement = async (id: string) => {
    try {
      await apiFetch(`/api/teacher/announcements/${id}`, { method: 'DELETE' });
      setMsg('Announcement removed.');
      await loadSchoolPortal();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to delete announcement.');
    }
  };

  if (!portal) {
    return <div className="p-8 text-sm text-indigo-200">Loading School Portal...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-violet-400">
            Dedicated School Administration Portal · Campus Operations, Video Board & Classroom Oversight
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {portal.school?.name || user.schoolName} — School Portal
          </h1>
        </div>
        {portal.school?.joinCode && (
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl byb-glass-panel text-xs">
            <span className="text-slate-500 dark:text-indigo-200">School Join Code:</span>
            <code className="font-mono font-bold text-violet-700 dark:text-sky-300">{portal.school.joinCode}</code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(portal.school.joinCode).catch(() => {});
                setMsg(`Copied school join code "${portal.school.joinCode}".`);
              }}
              className="p-1.5 rounded-lg border border-violet-400/30 hover:bg-violet-500/15 text-violet-600 dark:text-sky-300"
              title="Copy school join code"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Campus KPI Grid (bound to live portal.metrics) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Students', value: portal.metrics?.students ?? 0 },
          { label: 'Teachers', value: portal.metrics?.teachers ?? 0 },
          { label: 'Classrooms', value: portal.metrics?.classrooms ?? 0 },
          { label: 'Video Broadcasts', value: portal.metrics?.videoBoardCount ?? 0 },
          { label: 'Video Lessons', value: portal.metrics?.videoLessonsCount ?? 0 },
          { label: 'Open Safety Reports', value: portal.metrics?.openReports ?? 0 },
        ].map((kpi) => (
          <div
            key={kpi.label}
            onMouseMove={handleSpotlightMove}
            onMouseLeave={handleSpotlightLeave}
            className="byb-glass-panel byb-interactive-card rounded-2xl p-4"
          >
            <div className="text-[11px] text-slate-500 dark:text-indigo-200/80">{kpi.label}</div>
            <div className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Campus Profile & Directory'],
            ['video-board', 'School Video Board'],
            ['whiteboards', 'Classroom Whiteboards'],
            ['video-lessons', 'Teacher Video Lessons'],
            ['proximity', 'Auto-Proximity Attendance'],
            ['emergency', 'Emergency Recovery'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
              tab === k
                ? k === 'emergency'
                  ? 'bg-rose-700 text-white'
                  : 'byb-glossy-btn text-white'
                : 'bg-white dark:bg-[#0D1330] border border-slate-200 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-400/40 text-xs text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={saveSchoolSettings} className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-violet-400" />
                Official School Profile
              </h2>
              <div>
                <label className="block text-xs text-slate-500 dark:text-indigo-200 mb-1">School Name</label>
                <input
                  type="text"
                  required
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-indigo-200 mb-1">Academic Calendar</label>
                <input
                  type="text"
                  value={calendarName}
                  onChange={(e) => setCalendarName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-indigo-200 mb-1">Campus Safety & Attendance Policy</label>
                <textarea
                  rows={3}
                  value={policySummary}
                  onChange={(e) => setPolicySummary(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[42px]"
              >
                {saving ? 'Saving Campus Profile...' : 'Save Official School Profile'}
              </button>
            </form>

            <form onSubmit={postSchoolAnnouncement} className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-sky-400" />
                Post School Announcement
              </h2>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement headline (e.g., Family STEM Night Friday)"
                className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
              />
              <textarea
                rows={2}
                required
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Details for families, students, or staff..."
                className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs"
              />
              <div className="flex gap-2">
                <select
                  value={annAudience}
                  onChange={(e) => setAnnAudience(e.target.value as any)}
                  className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
                >
                  <option value="school">Whole School</option>
                  <option value="parents">Parents & Families</option>
                  <option value="students">Students</option>
                  <option value="teachers">Faculty & Staff</option>
                </select>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[40px]"
                >
                  Publish Announcement
                </button>
              </div>
              {(portal.announcements || []).length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-violet-400/20 space-y-2 max-h-56 overflow-y-auto">
                  {(portal.announcements || []).map((a: any) => (
                    <div key={a.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F26] text-xs flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{a.title}</div>
                        <p className="text-slate-600 dark:text-indigo-200/80 mt-0.5">{a.body}</p>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          Audience: {a.audience} · {a.author_name || 'School Staff'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteSchoolAnnouncement(a.id)}
                        className="p-1 text-slate-400 hover:text-rose-500"
                        title="Remove announcement"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Active Classrooms ({(portal.classrooms || []).length})
                </h2>
              </div>
              <form onSubmit={createSchoolClassroom} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pb-2 border-b border-slate-200 dark:border-violet-400/20">
                <input
                  type="text"
                  required
                  value={clsName}
                  onChange={(e) => setClsName(e.target.value)}
                  placeholder="New classroom name"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  value={clsSubject}
                  onChange={(e) => setClsSubject(e.target.value)}
                  placeholder="Subject"
                  className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[38px]"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[38px]"
                >
                  + Add Class
                </button>
              </form>
              {(portal.classrooms || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-indigo-200/75">
                  No classrooms configured yet. Create your first classroom above to unlock live whiteboards, video lessons, and proximity attendance.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(portal.classrooms || []).map((c: any) => (
                    <div key={c.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F26] border border-violet-400/20 text-xs">
                      <div className="font-mono text-violet-400 text-[11px]">{c.room_code} · {c.subject}</div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white mt-0.5">{c.name}</div>
                      <div className="text-slate-500 dark:text-indigo-200/75 mt-1">
                        Teacher: {c.teacher_name || 'Assigned Teacher'} · {c.student_count ?? 0} enrolled
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Campus Faculty & Staff ({(portal.teachers || []).length})
              </h2>
              {(portal.teachers || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-indigo-200/75">
                  No teachers registered under this school yet. Share your School Join Code so teachers can register directly into your campus.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-violet-400/15 text-xs">
                  {(portal.teachers || []).map((t: any) => (
                    <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{t.display_name || 'Faculty Account'}</span>
                      <span className="font-mono text-slate-500 dark:text-indigo-200/75">{t.email}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'video-board' && <SchoolVideoBoardView user={user} />}
      {tab === 'whiteboards' && <ClassroomWhiteboardView user={user} />}
      {tab === 'video-lessons' && (
        <TeacherVideoLessonStudioPanel user={user} classrooms={portal.classrooms || []} onRefreshDashboard={loadSchoolPortal} />
      )}
      {tab === 'proximity' && <TeacherProximityAttendancePanel onUpdated={loadSchoolPortal} />}
      {tab === 'emergency' && (
        <EmergencyRecoveryPanel
          user={user}
          schoolStudents={(portal.students || []).map((s: any) => ({
            id: s.id,
            displayName: s.display_name || s.email,
            grade: 'Student',
          }))}
        />
      )}
    </div>
  );
};

/* ============================================================================
 * 2. PARENT & GUARDIAN PORTAL (STRICT PRIVACY BOUNDARIES)
 * ========================================================================== */
export const ParentPortalView: React.FC<{ user: AuthUser; onNavigate?: (sec: AppSection) => void }> = ({
  user,
  onNavigate,
}) => {
  const [data, setData] = useState<{ children: any[]; announcements: any[]; upcomingExceptions?: any[] } | null>(null);
  const [parentTab, setParentTab] = useState<'overview' | 'academics' | 'gps' | 'safeguarding'>('overview');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [linkEmail, setLinkEmail] = useState('');
  const [linkRelation, setLinkRelation] = useState('Parent / Guardian');
  const [linking, setLinking] = useState(false);

  const loadParent = async () => {
    try {
      const res = await apiFetch<{ children: any[]; announcements: any[]; upcomingExceptions?: any[] }>(
        '/api/parent/dashboard'
      );
      setData(res);
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to load Parent & Guardian Portal.');
    }
  };

  useEffect(() => {
    loadParent();
  }, []);

  const handleLinkStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkEmail.trim()) return;
    setLinking(true);
    setSavedMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; studentName: string }>('/api/parent/link-student', {
        method: 'POST',
        body: JSON.stringify({ studentEmail: linkEmail.trim(), relationshipType: linkRelation }),
      });
      setLinkEmail('');
      playUiTone('success');
      setSavedMsg(`Linked ${res.studentName} to your Parent & Guardian Portal.`);
      await loadParent();
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to link student account.');
    } finally {
      setLinking(false);
    }
  };

  const toggleSetting = async (child: any, key: string) => {
    const next = { ...child.settings, [key]: !child.settings[key] };
    try {
      await apiFetch(`/api/parent/preferences/${child.relationshipId}`, {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      playUiTone('tap');
      setSavedMsg(`Updated family privacy & notification preferences for ${child.studentName || 'your student'}.`);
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">
            {user.schoolName} · Verified Guardian Account · Child Privacy & Trust Boundaries Enforced
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Parent & Guardian Portal</h1>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('messages')}
            className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] self-start sm:self-auto"
          >
            <MessageSquare className="w-3.5 h-3.5" /> Message Teacher / School
          </button>
        )}
      </div>

      {/* Structured 4-Tab Family Workspace */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Overview & Privacy Controls'],
            ['academics', 'Schedule, Reading & Assignments'],
            ['gps', 'Safe Zones & Location Consent'],
            ['safeguarding', 'Emergency & Safeguarding'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              playUiTone('tap');
              setParentTab(k);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold min-h-[40px] ${
              parentTab === k
                ? k === 'safeguarding'
                  ? 'bg-rose-700 text-white'
                  : 'bg-[#1D4ED8] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {savedMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}

      {parentTab === 'overview' && (
        <div className="space-y-6">
          <form
            onSubmit={handleLinkStudent}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col md:flex-row md:items-end gap-3"
          >
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Link a Child / Student Account ({user.schoolName})
              </label>
              <input
                type="email"
                required
                value={linkEmail}
                onChange={(e) => setLinkEmail(e.target.value)}
                placeholder="Enter your child's school email address..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              />
            </div>
            <div className="sm:w-48">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Relationship</label>
              <select
                value={linkRelation}
                onChange={(e) => setLinkRelation(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="Parent / Guardian">Parent / Guardian</option>
                <option value="Mother">Mother</option>
                <option value="Father">Father</option>
                <option value="Legal Guardian">Legal Guardian</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={linking}
              className="px-4 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[42px] whitespace-nowrap disabled:opacity-60"
            >
              <UserPlus className="w-4 h-4" />
              {linking ? 'Linking...' : 'Link Student'}
            </button>
          </form>

          {data.children.length === 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                No student accounts linked yet.
              </div>
              <p className="text-xs text-slate-500">
                Enter your child’s school email above to connect their timetable, attendance milestones, and authorized classroom updates while keeping private reflections and Mira Reflecta chats protected.
              </p>
              {data.announcements.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">School Announcements</h3>
                  {data.announcements.map((ann) => (
                    <div key={ann.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                      <div className="font-semibold text-slate-900 dark:text-white">{ann.title}</div>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">{ann.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {data.children.map((ch) => (
          <div
            key={ch.relationshipId}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {ch.studentName || 'Linked Student'}
                </h2>
                <p className="text-xs text-slate-500">
                  {ch.grade} · Relationship: {ch.relationshipType} · Documented Growth Milestones:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {ch.documentedGrowthCount}
                  </span>
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">Attendance Streak</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {ch.attendanceSummary?.currentStreak ?? 0}d · Lvl {ch.attendanceSummary?.level ?? 1}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">Total Check-Ins</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {ch.attendanceSummary?.totalCheckins ?? 0}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">Active SMART Goals</div>
                  <div className="font-mono font-bold text-[#1D4ED8] dark:text-sky-400 tabular-nums">
                    {ch.activeSmartGoalsCount ?? 0}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">Library Reading</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {ch.readingSummary?.booksStarted ?? 0} books · {ch.readingSummary?.totalPagesRead ?? 0}p
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-100 flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#1D4ED8]" />
              <span>{ch.privacyBoundaryNotice}</span>
            </div>

            {/* Child's Classroom Teachers */}
            {Array.isArray(ch.teachers) && ch.teachers.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                  Classroom Teachers & Direct School Contact
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {ch.teachers.map((t: any, idx: number) => (
                    <div
                      key={`${t.id}-${idx}`}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                          {t.displayName || 'Classroom Teacher'}
                        </div>
                        <div className="text-slate-500 truncate">
                          {t.subject} · {t.classroomName}
                        </div>
                      </div>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('messages')}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-[11px] font-semibold shrink-0"
                        >
                          Message
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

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
        </div>
      )}

      {parentTab === 'academics' && (
        <div className="space-y-6">
          {data.children.length === 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-xs text-slate-500">
              Link a student account on the Overview tab to view their timetable, reading progress, and authorized assignments.
            </div>
          )}
          {data.children.map((ch) => (
            <div
              key={ch.relationshipId}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {ch.studentName || 'Linked Student'} — Schedule, Assignments & Reading Progress
                </h2>
                <div className="inline-flex items-center gap-2 text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  <BookOpen className="w-4 h-4" />
                  <span>
                    {ch.readingSummary?.booksStarted ?? 0} Books Opened · {ch.readingSummary?.booksCompleted ?? 0} Completed ·{' '}
                    {ch.readingSummary?.totalPagesRead ?? 0} Pages Read
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-[#1D4ED8]" /> Daily Class Timetable
                  </h3>
                  {!ch.settings.scheduleVisible ? (
                    <p className="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      Timetable overview is currently toggled OFF in your Privacy Controls.
                    </p>
                  ) : ch.schedule.length === 0 ? (
                    <p className="text-xs text-slate-500">No timetable periods recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {ch.schedule.slice(0, 8).map((slot: any, idx: number) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs flex items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{slot.title}</div>
                            <div className="text-slate-500">{slot.academy_location || 'Campus'}</div>
                          </div>
                          <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                            {slot.start_time}–{slot.end_time}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Upcoming Schedule Exceptions & School Notices
                  </h3>
                  {(data.upcomingExceptions || []).length === 0 ? (
                    <p className="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      No temporary schedule exceptions posted for {user.schoolName}.
                    </p>
                  ) : (
                    (data.upcomingExceptions || []).map((ex: any) => (
                      <div key={ex.id} className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 text-xs">
                        <div className="font-mono text-amber-800 dark:text-amber-300">
                          {ex.exception_date} · {ex.exception_type}
                        </div>
                        <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{ex.title}</div>
                        {ex.notes && <p className="text-slate-600 dark:text-slate-300 mt-0.5">{ex.notes}</p>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {parentTab === 'gps' && <ParentGpsVisibilityPanel />}

      {parentTab === 'safeguarding' && <EmergencyRecoveryPanel user={user} />}
    </div>
  );
};

/* ============================================================================
 * 3. SECTION 29 — ADMINISTRATOR PROJECT CONTROL CENTER (TRUTH-FIRST)
 * ========================================================================== */
export const AdminControlCenterView: React.FC<{
  user: AuthUser;
  onSchoolUpdated?: (schoolName: string) => void;
  onAppConfigUpdated?: (cfg: AppAdminConfig) => void;
}> = ({ user, onSchoolUpdated, onAppConfigUpdated }) => {
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<
    | 'app-studio'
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
  >('app-studio');
  const [expandedFeat, setExpandedFeat] = useState<string | null>(null);
  const [featureSearch, setFeatureSearch] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const [schoolNameDraft, setSchoolNameDraft] = useState('');
  const [calendarDraft, setCalendarDraft] = useState('');
  const [policyDraft, setPolicyDraft] = useState('');
  const [savingSchool, setSavingSchool] = useState(false);
  const [testFilter, setTestFilter] = useState<'all' | 'acceptance' | 'reporting' | 'FAIL' | 'BLOCKED'>('all');
  const [runningTests, setRunningTests] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [appConfig, setAppConfig] = useState<AppAdminConfig | null>(null);
  const [savingAppConfig, setSavingAppConfig] = useState(false);

  // Add Issue form
  const [issDesc, setIssDesc] = useState('');
  const [issFeat, setIssFeat] = useState('Mira Reflecta');
  const [issSev, setIssSev] = useState<IssueRecord['severity']>('MEDIUM');

  const loadControlCenter = async () => {
    try {
      const [res, cfgRes] = await Promise.all([
        apiFetch<any>('/api/admin/control-center'),
        apiFetch<{ config: AppAdminConfig }>('/api/app-admin/config').catch(() => null),
      ]);
      setData(res);
      if (cfgRes?.config) setAppConfig(cfgRes.config);
      if (res.schoolProfile) {
        setSchoolNameDraft(res.schoolProfile.name || '');
        setCalendarDraft(res.schoolProfile.calendarName || '');
        setPolicyDraft(res.schoolProfile.policySummary || '');
      }
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to load Control Center.');
    }
  };

  const saveAppAdminConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appConfig) return;
    setSavingAppConfig(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; config?: AppAdminConfig }>('/api/app-admin/config', {
        method: 'PUT',
        body: JSON.stringify(appConfig),
      });
      const updated = res.config || appConfig;
      setAppConfig(updated);
      onAppConfigUpdated?.(updated);
      playUiTone('success');
      setBanner('App Admin live edits saved and published across all portals!');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to save App Admin configuration.');
    } finally {
      setSavingAppConfig(false);
    }
  };

  const saveSchoolProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (schoolNameDraft.trim().length < 2) return;
    setSavingSchool(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ schoolProfile: { name: string; calendarName: string; policySummary: string } }>(
        '/api/admin/school-profile',
        {
          method: 'PUT',
          body: JSON.stringify({
            name: schoolNameDraft.trim(),
            calendarName: calendarDraft.trim(),
            policySummary: policyDraft.trim(),
          }),
        }
      );
      playUiTone('nav');
      onSchoolUpdated?.(res.schoolProfile.name);
      setBanner(`School profile updated to "${res.schoolProfile.name}" (${res.schoolProfile.calendarName}).`);
      await loadControlCenter();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to save school profile.');
    } finally {
      setSavingSchool(false);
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
    try {
      const headers: Record<string, string> = { 'X-Requested-With': 'byb-client' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/admin/reports/${reportId}/csv`, {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setBanner(body.error || `Unable to download CSV report (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner(`Downloaded CSV export for ${reportId}.`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to download CSV report.');
    }
  };

  if (!data) {
    if (banner) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-sm text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => void loadControlCenter()}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      );
    }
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
        <button
          type="button"
          onClick={() => setTab('issues')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-amber-400/60 transition-colors p-5"
        >
          <div className="text-xs text-slate-500">Launch Checklist &amp; Approvals</div>
          <div className="font-mono text-3xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {data.summary.openIssues} / {data.summary.requiresApproval}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data.summary.openCriticalOrHighIssues} High · {data.summary.unresolvedSafetyReports} Safety Queue · Click to view
          </div>
        </button>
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
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-violet-500/25 pb-3 print:hidden">
        {(
          [
            ['app-studio', 'App Admin Studio (Owner Edits)'],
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
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap min-h-[38px] ${
              tab === k
                ? 'byb-glossy-btn text-white'
                : 'bg-white dark:bg-[#0D1330] border border-slate-200 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'app-studio' && appConfig && (
        <form onSubmit={saveAppAdminConfig} className="byb-glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-violet-400">
                App Owner Live Configuration · Exclusively Authorized for {user.email}
              </div>
              <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
                App Admin Studio — Live Edits, Updates & Feature Flags
              </h2>
            </div>
            <button
              type="submit"
              disabled={savingAppConfig}
              className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[42px]"
            >
              {savingAppConfig ? 'Publishing Live Edits...' : 'Save & Publish App Changes'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-1">Application Name</label>
              <input
                type="text"
                value={appConfig.appName}
                onChange={(e) => setAppConfig({ ...appConfig, appName: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-1">Visual Theme Preset</label>
              <select
                value={appConfig.accentTheme}
                onChange={(e) => setAppConfig({ ...appConfig, accentTheme: e.target.value as AppAdminConfig['accentTheme'] })}
                className="w-full px-3.5 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[42px]"
              >
                <option value="obsidian-violet">Obsidian Violet (Console Edition)</option>
                <option value="royal-indigo">Royal Indigo & Electric Sky</option>
                <option value="emerald-horizon">Emerald Horizon</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-1">Global Tagline</label>
              <input
                type="text"
                value={appConfig.tagline}
                onChange={(e) => setAppConfig({ ...appConfig, tagline: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[42px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-1">Global Announcement / Hero Banner</label>
              <input
                type="text"
                value={appConfig.heroBannerNote}
                onChange={(e) => setAppConfig({ ...appConfig, heroBannerNote: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[42px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-1">Optional Maintenance / Update Notice</label>
              <input
                type="text"
                value={appConfig.maintenanceNotice}
                onChange={(e) => setAppConfig({ ...appConfig, maintenanceNotice: e.target.value })}
                placeholder="Leave blank when running normally..."
                className="w-full px-3.5 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-sm min-h-[42px]"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-violet-400/20">
            <div className="text-xs font-bold text-slate-700 dark:text-indigo-200">Live Feature Toggles</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ['avatarStudioEnabled', '3D Avatar & Multi-Outfit Studio'],
                  ['schoolVideoBoardEnabled', 'School Video Board Broadcasts'],
                  ['classroomWhiteboardEnabled', 'Interactive Classroom Whiteboards'],
                  ['teacherVideoStudioEnabled', 'Teacher AI Video Lesson Studio'],
                  ['guestDemoEnabled', 'Guest Demo Explorer Account'],
                  ['autoProximityAttendanceOnly', 'Automatic Teacher-Device Attendance Only'],
                ] as const
              ).map(([flagKey, label]) => (
                <label
                  key={flagKey}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F26] border border-violet-400/20 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-indigo-100">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(appConfig.featureFlags[flagKey])}
                    onChange={(e) =>
                      setAppConfig({
                        ...appConfig,
                        featureFlags: { ...appConfig.featureFlags, [flagKey]: e.target.checked },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-indigo-200/70">
            Last updated: {appConfig.updatedAt} by {appConfig.updatedBy}
          </div>
        </form>
      )}

      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Live School Profile & Campus Metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={saveSchoolProfile}
              className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1D4ED8]" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  School Campus Profile
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                Customize your school name, calendar label, and campus safety motto across portals.
              </p>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">School Name</label>
                <input
                  type="text"
                  required
                  value={schoolNameDraft}
                  onChange={(e) => setSchoolNameDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Academic Calendar</label>
                <input
                  type="text"
                  value={calendarDraft}
                  onChange={(e) => setCalendarDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Campus Kindness & Safety Motto</label>
                <input
                  type="text"
                  value={policyDraft}
                  onChange={(e) => setPolicyDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                />
              </div>
              <button
                type="submit"
                disabled={savingSchool}
                className="w-full py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold min-h-[40px]"
              >
                {savingSchool ? 'Saving School Profile…' : 'Save School Profile'}
              </button>
            </form>

            {data.schoolMetrics && (
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Live School Campus Totals (SQLite Verified)
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {[
                    ['Active Students', data.schoolMetrics.students],
                    ['Teachers & Staff', data.schoolMetrics.teachers],
                    ['Verified Guardians', data.schoolMetrics.parents],
                    ['Classrooms', data.schoolMetrics.classrooms],
                    ['Published Assignments', data.schoolMetrics.assignments],
                    ['Library Books', data.schoolMetrics.libraryBooks],
                    ['Reading Progress Logs', data.schoolMetrics.readingSessions],
                    ['3D Student Worlds', data.schoolMetrics.studentWorlds],
                    ['Attendance Check-Ins', data.schoolMetrics.attendanceLogs],
                  ].map(([lbl, val]) => (
                    <div key={String(lbl)} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                      <div className="text-slate-500">{lbl}</div>
                      <div className="font-mono text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {val}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold">
                Feature-by-Feature Inventory ({data.features.length} Tracked Subsystems)
              </h2>
              <div className="relative sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={featureSearch}
                  onChange={(e) => setFeatureSearch(e.target.value)}
                  placeholder="Filter subsystems..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[36px]"
                />
              </div>
            </div>
            <div className="space-y-2">
              {(data.features as FeatureInventoryItem[])
                .filter((f) => {
                  const q = featureSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    f.featureName.toLowerCase().includes(q) ||
                    f.phase.toLowerCase().includes(q) ||
                    f.status.toLowerCase().includes(q)
                  );
                })
                .map((f) => {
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">Append-Only Development & Operational Activity Log</h2>
            <input
              type="search"
              value={activitySearch}
              onChange={(e) => setActivitySearch(e.target.value)}
              placeholder="Search event type, actor, or details..."
              className="sm:w-64 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[36px]"
            />
          </div>
          <div className="space-y-2">
            {data.activity
              .filter((ev: any) => {
                const q = activitySearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  String(ev.event_type || '').toLowerCase().includes(q) ||
                  String(ev.description || '').toLowerCase().includes(q) ||
                  String(ev.actor || '').toLowerCase().includes(q)
                );
              })
              .map((ev: any) => (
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
  onUserUpdated?: (updated: AuthUser) => void;
}> = ({ user, prefs, onUpdatePrefs, onUserUpdated }) => {
  const [cat, setCat] = useState('bullying');
  const [desc, setDesc] = useState('');
  const [safetyMsg, setSafetyMsg] = useState<string | null>(null);
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);
  const [profileName, setProfileName] = useState(user.displayName || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const changeAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    setPwdErr(null);
    if (newPwd.length < 8) {
      setPwdErr('New password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdErr('New passwords do not match.');
      return;
    }
    setPwdSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; token?: string; revokedSessions?: number }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPwd, newPassword: newPwd }),
      });
      if (res.token) setAuthToken(res.token);
      setCurPwd('');
      setNewPwd('');
      setConfirmPwd('');
      playUiTone('success');
      setPwdMsg('Password updated securely. Other devices have been signed out.');
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPwdSaving(false);
    }
  };

  const saveProfileName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user.role === 'guest') return;
    if (profileName.trim().length < 2) {
      setProfileMsg('Please enter your real name (at least 2 characters).');
      return;
    }
    setProfileSaving(true);
    setProfileMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: profileName.trim() }),
      });
      onUserUpdated?.(res.user);
      setProfileName(res.user.displayName || '');
      setProfileMsg('Your account name has been saved.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Unable to update account name.');
    } finally {
      setProfileSaving(false);
    }
  };

  const savePrefs = async (patch: Partial<AccessibilityPrefs>) => {
    const next = { ...prefs, ...patch };
    onUpdatePrefs(next);
    if (user.role === 'student' || user.role === 'guest') {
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
              {user.displayName ? `${user.displayName} — Account & Safety Settings` : 'Account & Safety Settings'}
            </h1>
          </div>
        </div>
        <div className="text-xs text-slate-500 dark:text-blue-200/80">
          Accessibility, Comfort, Safeguarding & Honest Privacy Controls
        </div>
      </div>

      {/* Real Account Identity & Name Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Account Identity</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Names are only displayed when a real person is signed into their account.
            </p>
          </div>
          <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-sky-300">
            {user.role === 'guest' ? 'Guest Demo Sandbox' : user.email}
          </span>
        </div>

        {user.role === 'guest' ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            You are currently in a sandboxed <strong>Guest Demo</strong> session. No personal name is attached to Guest Demo accounts. Create an account or sign in to save your real profile.
          </p>
        ) : (
          <form onSubmit={saveProfileName} className="flex flex-col sm:flex-row gap-3 items-start sm:items-end">
            <div className="flex-1 w-full">
              <label htmlFor="byb-profile-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Your Real Name
              </label>
              <input
                id="byb-profile-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Enter your real name"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              disabled={profileSaving}
              className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold min-h-[44px] whitespace-nowrap disabled:opacity-60"
            >
              {profileSaving ? 'Saving...' : 'Save Name'}
            </button>
          </form>
        )}
        {profileMsg && (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{profileMsg}</p>
        )}

        {user.role !== 'guest' && (
          <form
            onSubmit={changeAccountPassword}
            className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
              <span>Change Account Password</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="password"
                required
                value={curPwd}
                onChange={(e) => setCurPwd(e.target.value)}
                placeholder="Current password"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[42px]"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="New password (8+ chars, letter + number/symbol)"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[42px]"
              />
              <input
                type="password"
                required
                minLength={8}
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                placeholder="Confirm new password"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[42px]"
              />
            </div>
            {pwdMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{pwdMsg}</p>}
            {pwdErr && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{pwdErr}</p>}
            <button
              type="submit"
              disabled={pwdSaving}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] disabled:opacity-60"
            >
              {pwdSaving ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        )}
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
