import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Flame,
  Home,
  Map as MapIcon,
  MessageSquare,
  Pencil,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  WifiOff,
} from 'lucide-react';
import {
  apiFetch,
  clearOfflineDraft,
  getOfflineDraft,
  getOfflineMaterials,
  saveOfflineDraft,
  saveOfflineMaterial,
  type OfflineMaterial,
} from '../api';
import type {
  Announcement,
  AppSection,
  Assignment,
  AttendanceLog,
  AttendanceStreakSummary,
  AuthUser,
  AvatarConfig,
  BadgesSummary,
  BestieSharedGoal,
  Classroom,
  GrowthRecord,
  MessageItem,
  NotificationItem,
  ScheduleException,
  SmartGoal,
  TimetableEntry,
  TodayAffirmationSummary,
  AchievementItem,
} from '../../shared/types';
import { CORE_PHILOSOPHY } from '../../shared/curriculum';
import { DailyAffirmationCard } from './DailyAffirmationCard';
import { StudentProximityCheckInCard } from './ProximityAttendancePanel';

const MIRA_IMG = '/src/assets/images/mira_companion_portrait_1795887518542.jpg';
const BEDROOM_IMG = '/src/assets/images/digital_bedroom_preview_1795887518471.jpg';
const ACADEMY_IMG = '/src/assets/images/academy_campus_hero_1795887518584.jpg';
const BULLDOG_HERO_IMG = '/src/assets/images/bulldog_mascot_hero_1795892818721.jpg';

export interface StudentDashboardData {
  today: string;
  timetable: TimetableEntry[];
  exceptions: ScheduleException[];
  classes: Classroom[];
  assignments: Assignment[];
  announcements: Announcement[];
  achievements: AchievementItem[];
  growthRecords: GrowthRecord[];
  avatar: AvatarConfig | null;
  sharedGoals: BestieSharedGoal[];
  visionProfile?: {
    studentId: string;
    realSchoolName: string;
    visionStatement: string;
    targetGoals: string[];
    updatedAt: string;
  };
  loopBreakers?: Array<{
    id: string;
    studentId: string;
    loopPattern: string;
    triggerNote: string;
    steeredAwayFrom: string;
    visionAction: string;
    status: 'ACTIVE_LOOP' | 'LOOP_BROKEN';
    createdAt: string;
    brokenAt?: string | null;
  }>;
  attendanceSummary?: AttendanceStreakSummary;
  todayAttendanceLogs?: AttendanceLog[];
  smartGoals?: SmartGoal[];
  badgesSummary?: BadgesSummary;
  todayAffirmationSummary?: TodayAffirmationSummary;
  locationTransparency?: {
    sharingEnabled: boolean;
    childFriendlyExplanation: string;
    latestCheckinStatus?: string;
  };
  weeklyCredits?: number;
}

export const StudentHomeView: React.FC<{
  user: AuthUser;
  data: StudentDashboardData | null;
  onNavigate: (sec: AppSection) => void;
  onRefresh?: () => void;
}> = ({ user, data, onNavigate, onRefresh }) => {
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [breakingId, setBreakingId] = useState<string | null>(null);
  const [moodNote, setMoodNote] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  const [attendanceMsg, setAttendanceMsg] = useState<string | null>(null);

  if (!data) {
    return <div className="p-8 text-sm text-slate-500 dark:text-blue-200">Loading your world...</div>;
  }

  const handleDailyCheckIn = async () => {
    setCheckingIn(true);
    setAttendanceMsg(null);
    try {
      const res = await apiFetch<{ xpEarned: number; summary: AttendanceStreakSummary }>('/api/student/attendance/checkin', {
        method: 'POST',
        body: JSON.stringify({ moodNote: moodNote.trim() || undefined }),
      });
      setMoodNote('');
      setAttendanceMsg(
        `Daily check-in complete! +${res.xpEarned} XP · Streak Day ${res.summary.currentStreak} (${res.summary.streakBadge})`
      );
      onRefresh?.();
    } catch (err) {
      setAttendanceMsg(err instanceof Error ? err.message : 'Unable to check in right now.');
    } finally {
      setCheckingIn(false);
    }
  };

  const att = data.attendanceSummary;
  const activeSmartGoals = (data.smartGoals || []).filter((g) => g.status === 'active');

  const upcomingAssignments = data.assignments.filter((a) => a.submission?.status !== 'returned').slice(0, 3);
  const returnedWithGrades = data.assignments.filter((a) => a.submission?.feedback?.gradeDisplay);

  return (
    <div className="space-y-8">
      {/* Bulldog Mascot Hero Split + 4 Glossy Royal-Blue Quick Launch Tiles */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 overflow-hidden flex flex-col justify-between shadow-xl">
          <div className="relative h-52 sm:h-60 bg-[#081635]">
            <img
              src={BULLDOG_HERO_IMG}
              alt="Bully Your Bestie Bulldog mascot welcoming students outside school"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#061128] via-[#061128]/35 to-transparent p-5 sm:p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-sky-200 bg-[#061128]/70 backdrop-blur-sm px-3 py-1 rounded-lg border border-sky-400/30">
                  {user.schoolName} · {user.grade || 'Student'}
                </span>
                <div className="flex items-center gap-2">
                  <img
                    src={MIRA_IMG}
                    alt="Mira Reflecta companion portrait"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-xl object-cover ring-2 ring-sky-400/60"
                  />
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <div className="inline-block px-3.5 py-1 rounded-xl byb-glossy-btn text-white text-xs font-bold tracking-wide">
                    You belong here!
                  </div>
                  {data.badgesSummary?.equippedBadge && (
                    <span className="text-xs font-semibold text-amber-200 inline-flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      {data.badgesSummary.equippedBadge.title}
                    </span>
                  )}
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                  Welcome back, {user.displayName}
                </h1>
                <button
                  type="button"
                  onClick={() => setQuoteIdx((i) => (i + 1) % CORE_PHILOSOPHY.length)}
                  className="text-left text-xs sm:text-sm text-sky-200 mt-1 hover:text-white"
                >
                  “{CORE_PHILOSOPHY[quoteIdx]}”
                </button>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-blue-200/80">Today’s Rooms</div>
                <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {data.timetable.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-blue-200/80">Active Classes</div>
                <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {data.classes.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-blue-200/80">Growth Logs</div>
                <div className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                  {data.growthRecords.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-blue-200/80">Rewards</div>
                <div className="font-mono text-2xl font-bold text-[#1D4ED8] dark:text-sky-300 mt-0.5 tabular-nums">
                  {data.achievements.length}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-100 dark:border-blue-900/60">
              <button
                type="button"
                onClick={() => onNavigate('virtual-academy')}
                className="px-4 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold whitespace-nowrap min-h-[44px]"
              >
                Walk My Real Classrooms (3D)
              </button>
              <button
                type="button"
                onClick={() => onNavigate('virtual-academy')}
                className="px-4 py-2.5 rounded-xl border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 text-sm font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5"
              >
                <MapIcon className="w-4 h-4" />
                Interactive Campus Map
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mira')}
                className="px-4 py-2.5 rounded-xl border border-sky-400/50 text-[#1D4ED8] dark:text-sky-300 text-sm font-semibold hover:bg-blue-50 dark:hover:bg-[#122C63] whitespace-nowrap min-h-[44px]"
              >
                Ask {data.avatar?.miraName || 'Mira Reflecta'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('agenda')}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-sky-400/30 text-slate-800 dark:text-blue-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-[#122C63] whitespace-nowrap min-h-[44px]"
              >
                Edit My Agenda
              </button>
            </div>
          </div>
        </div>

        {/* Right 2x2 Glossy Royal-Blue Launch Grid + 3D Spaces */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-3.5">
            {(
              [
                { sec: 'arcade' as AppSection, title: 'Play Games', sub: 'Fun & Safe Arcade', Icon: Sparkles },
                { sec: 'friends' as AppSection, title: 'Hang Out & Chat', sub: 'Approved Friends', Icon: MessageSquare },
                { sec: 'flaws-or-errors' as AppSection, title: 'Learn & Grow', sub: 'Be Your Best Self', Icon: BookOpen },
                { sec: 'growth-journey' as AppSection, title: 'Track Progress', sub: 'Break Old Loops', Icon: CheckCircle2 },
              ] as const
            ).map(({ sec, title, sub, Icon }) => (
              <button
                key={sec}
                type="button"
                onClick={() => onNavigate(sec)}
                className="p-4 rounded-2xl bg-gradient-to-b from-[#1A4396] to-[#0E265B] border border-sky-400/40 hover:border-sky-300 text-white text-left flex flex-col justify-between gap-3 min-h-[112px] shadow-lg transition-transform active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-400/20 border border-sky-300/35 flex items-center justify-center">
                  <Icon className="w-5 h-5 text-sky-200" />
                </div>
                <div>
                  <div className="font-display font-bold text-sm">{title}</div>
                  <div className="text-[11px] text-sky-200/80">{sub}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3.5 flex-1">
            <button
              type="button"
              onClick={() => onNavigate('virtual-academy')}
              className="group relative rounded-2xl overflow-hidden border border-slate-200 dark:border-sky-400/30 text-left min-h-[126px]"
            >
              <img
                src={ACADEMY_IMG}
                alt="Your real school 3D campus"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#061128]/90 via-[#061128]/35 to-transparent p-3.5 flex flex-col justify-end">
                <span className="text-[11px] text-sky-200">{data.timetable.length} Real Rooms</span>
                <span className="font-display text-sm font-bold text-white leading-tight">3D School Campus</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('digital-bedroom')}
              className="group relative rounded-2xl overflow-hidden border border-slate-200 dark:border-sky-400/30 text-left min-h-[126px]"
            >
              <img
                src={BEDROOM_IMG}
                alt="Personal Digital Bedroom preview"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#061128]/90 via-[#061128]/35 to-transparent p-3.5 flex flex-col justify-end">
                <span className="text-[11px] text-amber-200">Private Home Base</span>
                <span className="font-display text-sm font-bold text-white leading-tight">My Digital Bedroom</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Gamified Attendance Quest + Active SMART Goals Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
                <Flame className="w-5 h-5 text-amber-500" />
              </div>
              <div>
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                  Gamified Attendance Quest · Compassionate Streak
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Level {att?.level ?? 1} · {att?.streakBadge ?? 'Rising Bulldog'}
                </h2>
              </div>
            </div>
            <div className="text-right font-mono">
              <div className="text-sm font-bold text-[#1D4ED8] dark:text-sky-300 tabular-nums">
                {att?.currentStreak ?? 0} Day Streak
              </div>
              <div className="text-[11px] text-slate-500 dark:text-blue-200/80 tabular-nums">
                {att?.totalXp ?? 0} XP · {att?.totalCheckins ?? 0} check-ins
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] font-medium text-slate-500 dark:text-blue-200/80">
              <span>XP to Level {(att?.level ?? 1) + 1}</span>
              <span className="font-mono tabular-nums">{att?.xpIntoLevel ?? 0} / 100 XP</span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-100 dark:bg-[#081738] overflow-hidden border border-slate-200 dark:border-sky-400/20">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, att?.xpIntoLevel ?? 0)}%` }}
              />
            </div>
          </div>

          {att?.todayDailyCheckedIn ? (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700/60 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Checked in today! Missing a day never erases your earned badges or past effort.
              </span>
              <button
                type="button"
                onClick={() => onNavigate('agenda')}
                className="font-bold underline shrink-0"
              >
                Period Check-In →
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={moodNote}
                onChange={(e) => setMoodNote(e.target.value)}
                placeholder="How are you arriving today? (optional focus note)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-slate-50 dark:bg-[#081738] text-xs min-h-[42px]"
              />
              <button
                type="button"
                disabled={checkingIn}
                onClick={handleDailyCheckIn}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap min-h-[42px]"
              >
                {checkingIn ? 'Checking In...' : 'Daily Check-In (+15 XP)'}
              </button>
            </div>
          )}
          {attendanceMsg && (
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{attendanceMsg}</div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center">
                <Target className="w-5 h-5 text-[#1D4ED8] dark:text-sky-300" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
                  SMART Goal Tracker · Specific · Measurable · Time-Bound
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Active SMART Goals ({activeSmartGoals.length})
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('growth-journey')}
              className="px-3 py-1.5 rounded-lg border border-sky-400/40 text-xs font-semibold text-[#1D4ED8] dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-[#122C63]"
            >
              Open SMART Goals →
            </button>
          </div>

          {activeSmartGoals.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-blue-200/80">
              No active SMART goals yet. Build one in My Growth Journey with measurable targets and step checklists!
            </p>
          ) : (
            <div className="space-y-3">
              {activeSmartGoals.slice(0, 2).map((g) => {
                const pct = Math.min(100, Math.round((g.currentValue / Math.max(1, g.targetValue)) * 100));
                return (
                  <div
                    key={g.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white truncate">{g.title}</span>
                      <span className="font-mono text-[#1D4ED8] dark:text-sky-300 shrink-0 tabular-nums">
                        {g.currentValue}/{g.targetValue} {g.unitLabel} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-[#122C63] overflow-hidden">
                      <div className="h-full bg-[#1D4ED8] dark:bg-sky-400 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-blue-200/75 flex justify-between">
                      <span>Target: {g.targetDate}</span>
                      <span>+{g.xpReward} XP reward</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Daily Affirmations & Gamification Badges Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <DailyAffirmationCard summary={data.todayAffirmationSummary} onClaimed={onRefresh} />
        </div>

        <section className="lg:col-span-5 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5 text-amber-500 dark:text-amber-300" />
              </div>
              <div>
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                  Gamification Badges · Permanent Progress
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {data.badgesSummary?.unlockedCount ?? 0} of {data.badgesSummary?.totalCount ?? 12} Unlocked
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('achievements')}
              className="px-3 py-1.5 rounded-lg border border-sky-400/40 text-xs font-semibold text-[#1D4ED8] dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-[#122C63] whitespace-nowrap"
            >
              Badge Vault →
            </button>
          </div>

          <div className="space-y-2">
            {(data.badgesSummary?.recentBadges || []).length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-blue-200/80">
                Complete attendance check-ins, SMART goals, daily affirmations, or worlds to unlock your first permanent medallion!
              </p>
            ) : (
              (data.badgesSummary?.recentBadges || []).slice(0, 3).map((b) => (
                <div
                  key={b.key}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{b.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-blue-200/75 truncate">
                      {b.tier.toUpperCase()} · +{b.xpReward} XP
                    </div>
                  </div>
                  {b.equipped && (
                    <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                      Equipped
                    </span>
                  )}
                </div>
              ))
            )}
          </div>

          {data.locationTransparency && (
            <div className="pt-2 border-t border-slate-100 dark:border-blue-900/60 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-blue-200/80">
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">
                  Family Location Safety: <strong>{data.locationTransparency.sharingEnabled ? 'ON' : 'OFF'}</strong>
                </span>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="font-semibold text-[#1D4ED8] dark:text-sky-300 hover:underline shrink-0"
              >
                Privacy Settings
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Classroom Proximity Attendance Check-In (No GPS Tracking) */}
      <StudentProximityCheckInCard onVerified={onRefresh} />

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Today's Agenda */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Today’s Personalized Agenda</h2>
            <button type="button" onClick={() => onNavigate('agenda')} className="text-xs font-medium text-[#1D4ED8] hover:underline">
              Full Timetable
            </button>
          </div>

          {data.exceptions.length > 0 && (
            <div className="mb-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm">
              <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Temporary Schedule Note · {data.exceptions[0].exceptionDate}
              </div>
              <p className="text-amber-800 dark:text-amber-300 mt-1 text-xs leading-relaxed">
                {data.exceptions[0].title}: {data.exceptions[0].notes}
                {data.exceptions[0].newLocation ? ` New Academy Space: ${data.exceptions[0].newLocation}.` : ''}
              </p>
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.timetable.slice(0, 6).map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.dayKey} · {item.academyLocation}
                    {item.teacherName ? ` · ${item.teacherName}` : ''}
                  </div>
                </div>
                <div className="font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                  {item.startTime}–{item.endTime}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right Column: Assignments, Announcements, Bestie Goals */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Upcoming Assignments</h2>
              <button type="button" onClick={() => onNavigate('assignments')} className="text-xs font-medium text-[#1D4ED8] hover:underline">
                Open Desk
              </button>
            </div>
            {upcomingAssignments.length === 0 ? (
              <p className="text-sm text-slate-500">All current assignments have been returned or completed.</p>
            ) : (
              <div className="space-y-3">
                {upcomingAssignments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onNavigate('assignments')}
                    className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#1D4ED8] transition-colors"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {a.subject} · Due {a.dueDate} · Status: {a.submission?.status || 'Not started'}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {returnedWithGrades.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-medium text-slate-500 mb-1.5">Recent Teacher Feedback (Authorized Entries Only)</div>
                {returnedWithGrades.slice(0, 2).map((a) => (
                  <div key={a.id} className="text-xs text-slate-700 dark:text-slate-300">
                    {a.title} — <span className="font-semibold text-emerald-700 dark:text-emerald-400">{a.submission?.feedback?.gradeDisplay}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">School Announcements & Bestie Goals</h2>
              <button type="button" onClick={() => onNavigate('bestie-accountability')} className="text-xs font-medium text-[#1D4ED8] hover:underline">
                Bestie Hub
              </button>
            </div>
            <div className="space-y-3">
              {data.announcements.slice(0, 2).map((ann) => (
                <div key={ann.id} className="pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{ann.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{ann.body}</p>
                </div>
              ))}
              {data.sharedGoals[0] && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Active Bestie Goal · With {data.sharedGoals[0].partnerName || 'Self'}</div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">{data.sharedGoals[0].title}</div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* NO MORE LIVING IN LOOPS — PERSONAL VISION & LOOP-BREAKER COMPASS */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              No More Living in Loops · Stay Aligned With Your Vision & Goals
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {data.visionProfile?.visionStatement || 'Set your Personal Vision so daily choices lead where you want to go'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('growth-journey')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium whitespace-nowrap min-h-[40px]"
          >
            Edit Vision & Loops
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
            <div className="text-xs font-semibold text-slate-500">What I Am Working Toward</div>
            {data.visionProfile?.targetGoals && data.visionProfile.targetGoals.length > 0 ? (
              <ul className="space-y-1.5 text-sm text-slate-800 dark:text-slate-200">
                {data.visionProfile.targetGoals.map((g, idx) => (
                  <li key={idx}>• {g}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">Add your real academic, sports, or creative goals in My Growth Journey.</p>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2.5">
            <div className="text-xs font-semibold text-slate-500">Active Loop Being Broken Right Now</div>
            {data.loopBreakers?.find((l) => l.status === 'ACTIVE_LOOP') ? (
              (() => {
                const activeLoop = data.loopBreakers!.find((l) => l.status === 'ACTIVE_LOOP')!;
                return (
                  <div className="space-y-2">
                    <div className="text-xs text-amber-800 dark:text-amber-300">
                      <strong>Old Loop Pulling Me Off Course:</strong> {activeLoop.loopPattern}
                    </div>
                    <div className="text-xs text-emerald-800 dark:text-emerald-300">
                      <strong>New Vision-Aligned Action:</strong> {activeLoop.visionAction}
                    </div>
                    <button
                      type="button"
                      disabled={breakingId === activeLoop.id}
                      onClick={async () => {
                        setBreakingId(activeLoop.id);
                        try {
                          await apiFetch(`/api/student/loops/${activeLoop.id}/break`, { method: 'PATCH' });
                          onRefresh?.();
                        } finally {
                          setBreakingId(null);
                        }
                      }}
                      className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 min-h-[38px]"
                    >
                      {breakingId === activeLoop.id ? 'Recording...' : 'I Broke This Loop Today (+10 Credits)'}
                    </button>
                  </div>
                );
              })()
            ) : (
              <p className="text-xs text-slate-500">
                All logged loops broken! Open My Growth Journey to spot any new repeating habit pulling you away from your vision.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

export const AgendaAndTimetableView: React.FC<{
  data: StudentDashboardData | null;
  onRefresh?: () => void;
  onNavigate?: (sec: AppSection) => void;
}> = ({ data, onRefresh, onNavigate }) => {
  const [filterType, setFilterType] = useState<'all' | 'weekday' | 'ab_day' | 'rotating' | 'block'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [periodNum, setPeriodNum] = useState(1);
  const [dayKey, setDayKey] = useState('Mon-Fri');
  const [scheduleType, setScheduleType] = useState<'weekday' | 'ab_day' | 'rotating' | 'block'>('weekday');
  const [startTime, setStartTime] = useState('08:30');
  const [endTime, setEndTime] = useState('09:20');
  const [title, setTitle] = useState('');
  const [academyLocation, setAcademyLocation] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [isBreak, setIsBreak] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingPeriodId, setCheckingPeriodId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (!data) return <div className="p-8 text-sm text-slate-500">Loading your agenda...</div>;

  const filtered = filterType === 'all' ? data.timetable : data.timetable.filter((t) => t.scheduleType === filterType);
  const checkedPeriods = new Set(data.attendanceSummary?.checkedPeriodNumsToday || []);

  const resetForm = () => {
    setEditingId(null);
    setPeriodNum(data.timetable.length + 1);
    setDayKey('Mon-Fri');
    setScheduleType('weekday');
    setStartTime('08:30');
    setEndTime('09:20');
    setTitle('');
    setAcademyLocation('');
    setTeacherName('');
    setIsBreak(false);
  };

  const startEditPeriod = (t: TimetableEntry) => {
    setEditingId(t.id);
    setPeriodNum(t.periodNum);
    setDayKey(t.dayKey);
    setScheduleType(t.scheduleType === 'alternating_week' ? 'ab_day' : t.scheduleType);
    setStartTime(t.startTime);
    setEndTime(t.endTime);
    setTitle(t.title);
    setAcademyLocation(t.academyLocation);
    setTeacherName(t.teacherName || '');
    setIsBreak(Boolean(t.isBreak));
    setShowAdd(true);
    setMsg(null);
  };

  const handleSavePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !academyLocation.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      const payload = {
        scheduleType,
        dayKey,
        periodNum: Number(periodNum) || data.timetable.length + 1,
        startTime,
        endTime,
        title: title.trim(),
        academyLocation: academyLocation.trim(),
        teacherName: teacherName.trim() || undefined,
        isBreak,
      };
      if (editingId) {
        await apiFetch(`/api/student/timetable/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg(`Updated "${title.trim()}" and synced to your 3D Campus & Interactive Map!`);
      } else {
        await apiFetch('/api/student/timetable', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg('Classroom added to your real daily agenda and synced to your 3D Campus & Map!');
      }
      resetForm();
      setShowAdd(false);
      onRefresh?.();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to save class.');
    } finally {
      setSaving(false);
    }
  };

  const handlePeriodCheckIn = async (t: TimetableEntry) => {
    setCheckingPeriodId(t.id);
    setMsg(null);
    try {
      const res = await apiFetch<{ xpEarned: number; summary: AttendanceStreakSummary }>('/api/student/attendance/checkin', {
        method: 'POST',
        body: JSON.stringify({ timetableEntryId: t.id }),
      });
      setMsg(`Checked into Period ${t.periodNum} (${t.title})! +${res.xpEarned} XP · Level ${res.summary.level}`);
      onRefresh?.();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Already checked in for this period today.');
    } finally {
      setCheckingPeriodId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/student/timetable/${id}`, { method: 'DELETE' });
      if (editingId === id) {
        resetForm();
        setShowAdd(false);
      }
      setMsg('Removed period from your agenda.');
      onRefresh?.();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to remove period from agenda.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Your Real Entered Daily Agenda · Your 3D Campus, Interactive Map & Attendance Follow Every Entry Here
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">My Agenda & Exact Classrooms</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              if (showAdd) {
                resetForm();
                setShowAdd(false);
              } else {
                resetForm();
                setShowAdd(true);
              }
            }}
            className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] min-h-[40px]"
          >
            {showAdd ? 'Cancel' : '+ Add My Real Class / Room'}
          </button>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('virtual-academy')}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold min-h-[40px]"
            >
              3D Campus & Interactive Map →
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleSavePeriod}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-[#1D4ED8] p-5 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {editingId ? 'Edit Class, Room, or Daily Location' : 'Add a Class, Room, or Daily Location to Your Agenda'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Period #</label>
              <input
                type="number"
                min={1}
                max={12}
                value={periodNum}
                onChange={(e) => setPeriodNum(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Class or Location Name</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Algebra I, Robotics, Gym"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Exact Room / Building</label>
              <input
                type="text"
                required
                value={academyLocation}
                onChange={(e) => setAcademyLocation(e.target.value)}
                placeholder="e.g., Room 204, Science Wing B"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Teacher Name (Optional)</label>
              <input
                type="text"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="e.g., Ms. Ramirez"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Start Time</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">End Time</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Schedule Pattern</label>
              <select
                value={scheduleType}
                onChange={(e) => setScheduleType(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              >
                <option value="weekday">Weekday</option>
                <option value="ab_day">A/B Day</option>
                <option value="rotating">Rotating</option>
                <option value="block">Block</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Day Label</label>
              <input
                type="text"
                value={dayKey}
                onChange={(e) => setDayKey(e.target.value)}
                placeholder="Mon-Fri or Day A"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="text-xs flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={isBreak} onChange={(e) => setIsBreak(e.target.checked)} />
              This period is Lunch / Break / Study Hall
            </label>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold min-h-[40px]"
            >
              {saving ? 'Saving...' : editingId ? 'Update Agenda Entry' : 'Save to My Agenda & 3D School'}
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit">
        {(
          [
            ['all', 'All Entries'],
            ['weekday', 'Weekday'],
            ['ab_day', 'A/B Day'],
            ['rotating', 'Rotating'],
            ['block', 'Block'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilterType(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap min-h-[36px] ${
              filterType === key ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {data.exceptions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-300 dark:border-amber-800 p-5">
          <h2 className="font-display text-base font-semibold text-amber-900 dark:text-amber-200 mb-2">
            Temporary Schedule Overrides (Permanent Schedule Preserved)
          </h2>
          <div className="space-y-3">
            {data.exceptions.map((e) => (
              <div key={e.id} className="text-sm text-slate-700 dark:text-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <div>
                  <span className="font-semibold">{e.title}</span> · <span className="text-xs text-slate-500">{e.exceptionType}</span>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{e.notes}</p>
                </div>
                <div className="text-xs font-mono text-amber-800 dark:text-amber-300 shrink-0">
                  {e.exceptionDate} {e.newLocation ? `· ${e.newLocation}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Period</th>
                <th className="py-3 px-4 font-medium">Time</th>
                <th className="py-3 px-4 font-medium">Class / Activity</th>
                <th className="py-3 px-4 font-medium">Exact Classroom / Location</th>
                <th className="py-3 px-4 font-medium">Attendance</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No classes entered yet. Click “+ Add My Real Class / Room” above to build your exact daily schedule!
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const isChecked = checkedPeriods.has(t.periodNum);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        P{t.periodNum} · {t.dayKey}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                        {t.startTime} – {t.endTime}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{t.title}</div>
                        {t.teacherName && <div className="text-xs text-slate-500">{t.teacherName}</div>}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#1D4ED8] dark:text-sky-400">{t.academyLocation}</td>
                      <td className="py-3 px-4">
                        {isChecked ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Checked In
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={checkingPeriodId === t.id}
                            onClick={() => handlePeriodCheckIn(t)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[32px]"
                          >
                            {checkingPeriodId === t.id ? 'Checking...' : 'Check In (+10 XP)'}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => startEditPeriod(t)}
                          className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] dark:text-sky-300 hover:underline font-medium"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t.id)}
                          className="text-xs text-slate-500 hover:text-red-600 font-medium"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StudentProximityCheckInCard onVerified={onRefresh} />
    </div>
  );
};

export const ClassesView: React.FC<{ data: StudentDashboardData | null; onNavigate: (s: AppSection) => void }> = ({ data, onNavigate }) => {
  const [offlineList, setOfflineList] = useState<OfflineMaterial[]>(() => getOfflineMaterials());
  const [savedToast, setSavedToast] = useState<string | null>(null);

  if (!data) return <div className="p-8 text-sm text-slate-500">Loading your classes...</div>;

  const handleSaveOffline = (mat: { id: string; title: string; content: string }, subject: string) => {
    const next = saveOfflineMaterial({
      id: mat.id,
      title: mat.title,
      subject,
      content: mat.content,
      savedAt: new Date().toISOString(),
    });
    setOfflineList(next);
    setSavedToast(`Saved "${mat.title}" for offline study.`);
    setTimeout(() => setSavedToast(null), 3000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">Digital Student Desk · Paper-Smart Study Materials</p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">My Classes</h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('mira')}
          className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium whitespace-nowrap min-h-[44px]"
        >
          Study with Mira Reflecta
        </button>
      </div>

      {savedToast && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm">
          {savedToast}
        </div>
      )}

      <StudentProximityCheckInCard />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {data.classes.map((cls) => (
          <div key={cls.id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">
                {cls.subject} · {cls.roomCode} · {cls.academyZone}
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-1">{cls.name}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Teacher: {cls.teacherName}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{cls.description}</p>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Digital Materials & Study Guides</div>
              {cls.materials.map((m) => (
                <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{m.title}</div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{m.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveOffline(m, cls.subject)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 shrink-0 inline-flex items-center gap-1 min-h-[36px]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Offline
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {offlineList.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
            <WifiOff className="w-4 h-4 text-[#1D4ED8]" />
            Saved Offline Materials ({offlineList.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {offlineList.map((o) => (
              <div key={o.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{o.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">{o.subject} · Available offline</div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">{o.content}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const AssignmentsHomeworkView: React.FC<{
  mode: 'assignments' | 'homework';
  data: StudentDashboardData | null;
  onRefresh: () => void;
  onAskMira: (prompt: string, subject: string) => void;
}> = ({ mode, data, onRefresh, onAskMira }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [contentText, setContentText] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attachmentName, setAttachmentName] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ serverVersion: number; serverContent: string } | null>(null);

  const selected = data?.assignments.find((a) => a.id === selectedId) ?? data?.assignments[0] ?? null;

  useEffect(() => {
    if (!selected) return;
    const localDraft = getOfflineDraft(selected.id);
    if (localDraft) {
      setContentText(localDraft.contentText);
      setAnswers(localDraft.worksheetAnswers);
      setAttachmentName(localDraft.attachmentName || '');
    } else {
      setContentText(selected.submission?.contentText || '');
      setAnswers(selected.submission?.worksheetAnswers || {});
      setAttachmentName(selected.submission?.attachmentName || '');
    }
    setConflict(null);
    setStatusMsg(null);
  }, [selected?.id]);

  if (!data) return <div className="p-8 text-sm text-slate-500">Loading assignments...</div>;

  const handleSaveOfflineDraft = () => {
    if (!selected) return;
    saveOfflineDraft({
      assignmentId: selected.id,
      contentText,
      worksheetAnswers: answers,
      attachmentName,
      expectedVersion: selected.submission?.version ?? 0,
      savedAt: new Date().toISOString(),
    });
    setStatusMsg('Draft saved locally for offline work. Use "Submit / Sync Work" when ready.');
  };

  const handleSubmit = async (status: 'draft' | 'submitted', forceOverwrite = false) => {
    if (!selected) return;
    setBusy(true);
    setStatusMsg(null);
    setConflict(null);
    try {
      const localDraft = getOfflineDraft(selected.id);
      const expectedVersion = forceOverwrite ? undefined : localDraft?.expectedVersion ?? selected.submission?.version;
      await apiFetch(`/api/assignments/${selected.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          contentText,
          worksheetAnswers: answers,
          attachmentName: attachmentName.trim() || null,
          status,
          expectedVersion,
        }),
      });
      clearOfflineDraft(selected.id);
      setStatusMsg(status === 'submitted' ? 'Assignment submitted and saved to database.' : 'Cloud draft saved.');
      onRefresh();
    } catch (err: any) {
      if (err?.status === 409 && err?.payload) {
        setConflict({
          serverVersion: err.payload.serverVersion,
          serverContent: err.payload.serverContent,
        });
        setStatusMsg(err.message);
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Failed to save work.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          Digital Worksheets · Paper-Optional Support · Authorized Teacher Grades Only
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          {mode === 'homework' ? 'My Homework & Study Workspace' : 'My Assignments & Grades'}
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-3">
          {data.assignments.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelectedId(a.id)}
              className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                selected?.id === a.id
                  ? 'border-[#1D4ED8] bg-blue-50/40 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400'
              }`}
            >
              <div className="text-xs text-slate-500">
                {a.subject} · Due {a.dueDate}
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">{a.title}</div>
              <div className="text-xs mt-1.5 text-slate-600 dark:text-slate-400">
                Status: <span className="font-medium">{a.submission?.status || 'Not Started'}</span>
                {a.submission?.feedback?.gradeDisplay ? ` · Grade: ${a.submission.feedback.gradeDisplay}` : ''}
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500">
                  {selected.classroomName} · Teacher: {selected.teacherName} · Due {selected.dueDate}
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-1">{selected.title}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{selected.instructions}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onAskMira(
                    `Can you help me understand how to get started on "${selected.title}" without giving me the final answer?`,
                    selected.subject
                  )
                }
                className="px-3.5 py-2 rounded-lg border border-[#1D4ED8] text-[#1D4ED8] dark:text-sky-400 text-xs font-medium hover:bg-blue-50 dark:hover:bg-blue-950/30 shrink-0 min-h-[40px]"
              >
                Ask Mira for a Hint
              </button>
            </div>

            {selected.submission?.feedback && (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1">
                <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Authorized Teacher Feedback · {selected.submission.feedback.gradeDisplay || 'Reviewed'}
                </div>
                <p className="text-sm text-emerald-950 dark:text-emerald-100">{selected.submission.feedback.comment}</p>
                {selected.submission.feedback.rubricNotes && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">{selected.submission.feedback.rubricNotes}</p>
                )}
              </div>
            )}

            {selected.worksheetQuestions.length > 0 && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Digital Worksheet</h3>
                {selected.worksheetQuestions.map((q, idx) => (
                  <div key={q.id} className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      {idx + 1}. {q.prompt}
                    </label>
                    {q.hint && <p className="text-xs text-slate-500">Hint: {q.hint}</p>}
                    <textarea
                      rows={2}
                      value={answers[q.id] || ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                      placeholder="Type your step-by-step thinking here..."
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                Summary Notes or Paper-Work Description {selected.paperOptional ? '(Paper sketches welcome!)' : ''}
              </label>
              <textarea
                rows={3}
                value={contentText}
                onChange={(e) => setContentText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                placeholder="Write your response or describe the paper notebook sketch you completed..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Permitted Attachment Filename (Optional)
                </label>
                <input
                  type="text"
                  value={attachmentName}
                  onChange={(e) => setAttachmentName(e.target.value)}
                  placeholder="e.g., fraction_model_notes.txt"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
                />
              </div>
            </div>

            {statusMsg && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100">
                {statusMsg}
              </div>
            )}

            {conflict && (
              <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 space-y-2">
                <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Offline Sync Conflict (Server Version v{conflict.serverVersion})
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300">Server text: “{conflict.serverContent}”</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSubmit('submitted', true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-medium"
                  >
                    Keep My Draft & Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearOfflineDraft(selected.id);
                      setContentText(conflict.serverContent);
                      setConflict(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-medium"
                  >
                    Load Server Version
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSubmit('submitted')}
                className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] min-h-[44px]"
              >
                {busy ? 'Submitting...' : 'Submit Work'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSubmit('draft')}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium min-h-[44px]"
              >
                Save Cloud Draft
              </button>
              <button
                type="button"
                onClick={handleSaveOfflineDraft}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium min-h-[44px]"
              >
                Save Offline Draft
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const NotificationsAndMessagesView: React.FC<{
  mode: 'notifications' | 'messages';
  user: AuthUser;
  onOpenSafetyReport: () => void;
}> = ({ mode, user, onOpenSafetyReport }) => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: string; displayName: string; role: string }>>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [selectedContactId, setSelectedContactId] = useState<string>('');
  const [draftBody, setDraftBody] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [nRes, mRes] = await Promise.all([
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiFetch<{ contacts: Array<{ id: string; displayName: string; role: string }>; messages: MessageItem[] }>('/api/messages'),
      ]);
      setNotifications(nRes.notifications);
      setContacts(mRes.contacts);
      setMessages(mRes.messages);
      if (!selectedContactId && mRes.contacts[0]) {
        setSelectedContactId(mRes.contacts[0].id);
      }
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const markRead = async (id: string) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContactId || !draftBody.trim()) return;
    setFeedbackMsg(null);
    try {
      const res = await apiFetch<{ moderationStatus: string }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({ recipientId: selectedContactId, body: draftBody }),
      });
      setDraftBody('');
      if (res.moderationStatus === 'flagged') {
        setFeedbackMsg('Notice: Your message contained unkind words and was flagged for safeguarding review.');
      } else {
        setFeedbackMsg('Message sent safely.');
      }
      loadData();
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to send message.');
    }
  };

  if (mode === 'notifications') {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-xs text-slate-500">Role-Scoped Updates · {user.schoolName}</p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Notifications</h1>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">You are all caught up! No new notifications.</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500">
                    {n.category} · {new Date(n.createdAt).toLocaleDateString()} · {n.isRead ? 'Read' : 'Unread'}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{n.title}</div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{n.body}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium shrink-0 min-h-[36px]"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">
            Three-Way Authorized Channels Only · Unrestricted Adult-to-Child DMs Blocked
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Safe Messages</h1>
        </div>
        <button
          type="button"
          onClick={onOpenSafetyReport}
          className="px-3.5 py-2 rounded-lg border border-red-300 text-red-700 dark:text-red-400 text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
        >
          <ShieldAlert className="w-4 h-4" />
          Report Unkind Message or Get Adult Help
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-500 px-2 pb-1">Authorized Contacts</div>
          {contacts.length === 0 ? (
            <p className="text-xs text-slate-500 p-2">No authorized contacts available in this role.</p>
          ) : (
            contacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedContactId(c.id)}
                className={`w-full text-left p-3 rounded-xl transition-colors min-h-[48px] ${
                  selectedContactId === c.id
                    ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-sky-300 font-semibold'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                <div className="text-sm">{c.displayName}</div>
                <div className="text-xs text-slate-500 capitalize">{c.role}</div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between min-h-[420px]">
          <div className="space-y-3 overflow-y-auto max-h-[300px] pr-1">
            {messages
              .filter((m) => !selectedContactId || m.senderId === selectedContactId || m.recipientId === selectedContactId)
              .map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl border text-sm ${
                    m.senderId === user.id
                      ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 ml-8'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 mr-8'
                  }`}
                >
                  <div className="text-xs text-slate-500 flex justify-between">
                    <span>
                      {m.senderName} ({m.senderRole}) → {m.recipientName}
                    </span>
                    <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="mt-1 text-slate-900 dark:text-white">{m.body}</p>
                  {m.moderationStatus === 'flagged' && (
                    <div className="text-xs text-red-700 mt-1">Flagged for safeguarding review.</div>
                  )}
                </div>
              ))}
          </div>

          <form onSubmit={sendMessage} className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            {feedbackMsg && <div className="text-xs text-slate-600 dark:text-slate-300">{feedbackMsg}</div>}
            <div className="flex gap-2">
              <input
                type="text"
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder="Write a kind, respectful message..."
                className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[44px]"
              />
              <button
                type="submit"
                disabled={!selectedContactId}
                className="px-4 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium inline-flex items-center gap-1.5 min-h-[44px]"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
