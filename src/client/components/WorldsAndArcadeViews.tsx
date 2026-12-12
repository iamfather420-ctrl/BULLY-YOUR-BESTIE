import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  Gamepad2,
  Hand,
  HeartHandshake,
  Home,
  Layers,
  Lock,
  Map as MapIcon,
  MessageSquareHeart,
  Plus,
  RotateCw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  Wand2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import { ThreeWorldEngine } from './ThreeWorldEngine';
import { InteractiveCampusMap } from './InteractiveCampusMap';
import { GamificationBadgeVault } from './GamificationBadgeVault';
import {
  GooglePlayArcadeHub,
  PortalChamberHopperGame,
  VirtualArcadeTerminalFrame,
  VoxelFortRushGame,
} from './ArcadeTerminalView';
import { ACADEMY_LOCATIONS } from '../../shared/curriculum';
import type { StudentDashboardData } from './StudentViews';
import type {
  AccessibilityPrefs,
  AchievementItem,
  AppSection,
  AuthUser,
  BestieSharedGoal,
  DigitalBedroomState,
  FriendConnection,
  FriendRoomShowcase,
  PlacedObject,
  RoomGuestbookNote,
  RoomHangoutEvent,
  RoomVisitorPresence,
  TimetableEntry,
  VirtualWorld,
} from '../../shared/types';

const BEDROOM_PREVIEW_IMG = '/src/assets/images/friends_hangout_room_art_1796636104452.jpg';
const PORTAL_WORLD_HERO_IMG = '/src/assets/images/portal_world_expansion_hero_1796636103437.jpg';
const ARCADE_BANNER_IMG = '/src/assets/images/virtual_arcade_terminal_hero_1796636105317.jpg';

/* ============================================================================
 * 1. VIRTUAL SCHOOL ACADEMY — EXACT 3D CLASSROOMS + INTERACTIVE CAMPUS MAP
 * ========================================================================== */
function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h)) return 0;
  return h * 60 + (Number.isNaN(m) ? 0 : m);
}

export const VirtualAcademyView: React.FC<{
  user: AuthUser;
  dashboard: StudentDashboardData | null;
  prefs: AccessibilityPrefs;
  initialViewMode?: 'campus' | 'classroom' | 'map';
  onNavigate: (sec: AppSection) => void;
  onAskMira?: (prompt: string, subject: string) => void;
  onRefreshDashboard?: () => void;
}> = ({ user, dashboard, prefs, initialViewMode, onNavigate, onAskMira, onRefreshDashboard }) => {
  const agendaRooms: TimetableEntry[] = dashboard?.timetable || [];
  const [activeIdx, setActiveIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'campus' | 'classroom' | 'map'>(initialViewMode || 'campus');
  const [selectedLocId, setSelectedLocId] = useState<string>(ACADEMY_LOCATIONS[0].id);
  const [mapRefreshKey, setMapRefreshKey] = useState(0);

  useEffect(() => {
    if (initialViewMode) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);

  // Sync activeIdx safely when agenda changes
  useEffect(() => {
    if (agendaRooms.length > 0 && activeIdx >= agendaRooms.length) {
      setActiveIdx(0);
    }
  }, [agendaRooms.length, activeIdx]);

  const activeSchoolName = dashboard?.visionProfile?.realSchoolName?.trim() || user.realSchoolName?.trim() || user.schoolName;
  const agendaSyncSignature = `${activeSchoolName}|${agendaRooms.map((r) => `${r.id}:${r.title}:${r.academyLocation}:${r.periodNum}`).join(';')}`;

  useEffect(() => {
    setMapRefreshKey((k) => k + 1);
  }, [agendaSyncSignature]);

  const currentPeriod: TimetableEntry | null = agendaRooms[activeIdx] || null;
  const nextPeriod: TimetableEntry | null =
    agendaRooms.length > 1 ? agendaRooms[(activeIdx + 1) % agendaRooms.length] : null;
  const checkedPeriods = new Set(dashboard?.attendanceSummary?.checkedPeriodNumsToday || []);

  const detectCurrentPeriod = () => {
    if (agendaRooms.length === 0) return;
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    let bestIdx = 0;
    for (let i = 0; i < agendaRooms.length; i++) {
      const start = parseTimeMinutes(agendaRooms[i].startTime);
      const end = parseTimeMinutes(agendaRooms[i].endTime);
      if (mins >= start && mins <= end) {
        bestIdx = i;
        break;
      }
      if (mins < start) {
        bestIdx = i;
        break;
      }
    }
    setActiveIdx(bestIdx);
  };

  const handleSelectPeriodById = (periodId: string) => {
    const found = agendaRooms.findIndex((r) => r.id === periodId);
    if (found >= 0) setActiveIdx(found);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
            {activeSchoolName} · Exact 3D Classrooms & Interactive Campus Map Built From Your Real Agenda
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {viewMode === 'classroom' && currentPeriod
              ? `Inside ${currentPeriod.academyLocation} — ${currentPeriod.title}`
              : viewMode === 'map'
              ? `${activeSchoolName} Interactive Campus Map`
              : `${activeSchoolName} 3D Campus`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/25">
            {(
              [
                ['campus', '3D Campus Quad'],
                ['classroom', '3D Classroom'],
                ['map', 'Interactive Map'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                disabled={k === 'classroom' && !currentPeriod}
                onClick={() => setViewMode(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap min-h-[36px] inline-flex items-center gap-1.5 ${
                  viewMode === k
                    ? 'byb-glossy-btn text-white'
                    : 'text-slate-700 dark:text-blue-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {k === 'map' && <MapIcon className="w-3.5 h-3.5" />}
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={detectCurrentPeriod}
            className="px-3.5 py-2 rounded-xl border border-sky-400/40 bg-white dark:bg-[#0B1E47] text-xs font-semibold text-slate-800 dark:text-sky-200 hover:border-sky-300 min-h-[42px]"
          >
            Sync to Current Time
          </button>
          <button
            type="button"
            onClick={() => onNavigate('agenda')}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 text-xs font-semibold min-h-[42px]"
          >
            Edit Real Agenda
          </button>
          <button
            type="button"
            onClick={() => onNavigate('digital-bedroom')}
            className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Home className="w-3.5 h-3.5" />
            <span>After-School Room Portal</span>
          </button>
        </div>
      </div>

      {/* Live Period-to-Period Route Strip */}
      {currentPeriod && (
        <div className="bg-white dark:bg-[#0B1E47] rounded-2xl border border-slate-200 dark:border-sky-400/25 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
            <div>
              <span className="font-mono text-[11px] text-[#1D4ED8] dark:text-sky-300 font-semibold">
                CURRENT PERIOD {currentPeriod.periodNum} · {currentPeriod.startTime}–{currentPeriod.endTime}
              </span>
              <div className="font-display font-bold text-slate-900 dark:text-white text-base">
                {currentPeriod.title} — {currentPeriod.academyLocation}
                {currentPeriod.teacherName ? ` (${currentPeriod.teacherName})` : ''}
              </div>
            </div>
            {nextPeriod && (
              <div className="pl-3 border-l border-slate-200 dark:border-blue-800">
                <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  NEXT STOP ON GLOWING PATH
                </span>
                <div className="text-xs font-semibold text-slate-700 dark:text-blue-100">
                  P{nextPeriod.periodNum}: {nextPeriod.title} · {nextPeriod.academyLocation} ({nextPeriod.startTime})
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveIdx((i) => (i - 1 + agendaRooms.length) % agendaRooms.length)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 text-xs font-semibold min-h-[40px]"
            >
              ← Prev Class
            </button>
            <button
              type="button"
              onClick={() => setActiveIdx((i) => (i + 1) % agendaRooms.length)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
            >
              Walk to Next Class →
            </button>
          </div>
        </div>
      )}

      {viewMode === 'map' ? (
        <InteractiveCampusMap
          activePeriodId={currentPeriod?.id || null}
          refreshKey={mapRefreshKey}
          onSelectPeriod={handleSelectPeriodById}
          onStepInsideRoom={(periodId) => {
            handleSelectPeriodById(periodId);
            setViewMode('classroom');
          }}
          onAskMira={onAskMira}
          onEditAgenda={() => onNavigate('agenda')}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <ThreeWorldEngine
              mode={viewMode === 'classroom' && currentPeriod ? 'classroom' : 'academy'}
              heightClass="h-[480px]"
              graphicsQuality={prefs.graphicsQuality}
              prefer2D={prefs.prefer2DWorlds || prefs.reducedMotion}
              selectedLocationId={selectedLocId}
              onSelectLocation={setSelectedLocId}
              agendaRooms={agendaRooms}
              activePeriodId={currentPeriod?.id || null}
              nextPeriodId={nextPeriod?.id || null}
              activeClassroom={currentPeriod}
              onSelectPeriod={handleSelectPeriodById}
              onPortalActivate={(dest) => onNavigate(dest as AppSection)}
              avatarConfig={dashboard?.avatar}
              schoolName={activeSchoolName}
              visionStatement={dashboard?.visionProfile?.visionStatement}
              titleBadge={
                viewMode === 'classroom' && currentPeriod
                  ? `Inside ${currentPeriod.academyLocation} · ${currentPeriod.title} · Live Smart Whiteboard`
                  : `${activeSchoolName} · Click Any Classroom or Blue Home Portal · WASD Walk`
              }
            />

            {currentPeriod && (
              <div className="bg-white dark:bg-[#0B1E47] rounded-2xl border border-slate-200 dark:border-sky-400/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-[#1D4ED8] dark:text-sky-300">
                    Period {currentPeriod.periodNum} · {currentPeriod.startTime}–{currentPeriod.endTime} · {currentPeriod.academyLocation}
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {currentPeriod.title} {currentPeriod.teacherName ? `with ${currentPeriod.teacherName}` : ''}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-blue-200/80">
                    Vision Anchor: {dashboard?.visionProfile?.visionStatement || 'Stay present, skip distractions, and move toward your real goals.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {checkedPeriods.has(currentPeriod.periodNum) ? (
                    <span className="px-3.5 py-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 min-h-[42px]">
                      <CheckCircle2 className="w-4 h-4" /> Auto-Verified by Teacher Device
                    </span>
                  ) : (
                    <span className="px-3.5 py-2.5 rounded-xl bg-violet-100 dark:bg-violet-950/50 border border-violet-300 dark:border-violet-600/50 text-violet-900 dark:text-violet-200 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[42px]">
                      Auto-Attendance via Teacher Proximity
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('classroom-whiteboard')}
                    className="px-3.5 py-2.5 rounded-xl border border-violet-400/50 text-violet-700 dark:text-violet-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-semibold whitespace-nowrap min-h-[42px]"
                  >
                    Live Whiteboard
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('school-video-board')}
                    className="px-3.5 py-2.5 rounded-xl border border-sky-400/50 text-sky-700 dark:text-sky-200 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-xs font-semibold whitespace-nowrap min-h-[42px]"
                  >
                    School Video Board
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAskMira?.(
                        `I'm heading into Period ${currentPeriod.periodNum} (${currentPeriod.title} in ${currentPeriod.academyLocation}). Help me stay focused, break any distraction loops, and get ready for class!`,
                        currentPeriod.title
                      )
                    }
                    className="px-4 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold whitespace-nowrap min-h-[42px]"
                  >
                    Prep With Mira Reflecta
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Compass className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300" />
                <span>Your Daily Route ({agendaRooms.length} Rooms)</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('agenda')}
                className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300 hover:underline"
              >
                + Add Room
              </button>
            </div>
          {agendaRooms.length === 0 ? (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] text-xs text-slate-600 dark:text-blue-200 space-y-2">
              <p>You have not added any classrooms to your real agenda yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('agenda')}
                className="px-3.5 py-2 rounded-xl byb-glossy-btn text-white font-semibold"
              >
                Enter My Real Schedule
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {agendaRooms.map((rm, idx) => {
                const isActive = idx === activeIdx;
                const isNext = nextPeriod?.id === rm.id;
                const isChecked = checkedPeriods.has(rm.periodNum);
                return (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all min-h-[56px] ${
                      isActive
                        ? 'border-sky-400 bg-blue-50/80 dark:bg-[#133172] shadow-md'
                        : isNext
                        ? 'border-emerald-400/60 bg-emerald-50/40 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-sky-400/20 hover:border-sky-400/60 dark:bg-[#081738]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-[#1D4ED8] dark:text-sky-300">
                        P{rm.periodNum} · {rm.startTime}–{rm.endTime}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                        {isChecked ? '✓ ' : ''}
                        {isActive ? 'HERE NOW' : isNext ? 'NEXT' : rm.academyLocation}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{rm.title}</div>
                    <div className="text-xs text-slate-500 dark:text-blue-200/75 mt-0.5">
                      {rm.academyLocation}
                      {rm.teacherName ? ` · ${rm.teacherName}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. MY DIGITAL BEDROOM (3D ROOM CUSTOMIZER + PRIVACY BOUNDARIES)
 * ========================================================================== */
const BEDROOM_CATALOG: Array<{ type: PlacedObject['type']; label: string; color: string }> = [
  { type: 'bed', label: 'Cozy Loft Bed', color: '#1D4ED8' },
  { type: 'desk', label: 'Study Desk & Lamp', color: '#047857' },
  { type: 'bookshelf', label: 'Story Bookshelf', color: '#B45309' },
  { type: 'plant', label: 'Sunlit Indoor Plant', color: '#15803D' },
  { type: 'gaming_setup', label: 'Arcade Study Rig', color: '#4338CA' },
  { type: 'music_station', label: 'Synth Music Desk', color: '#0F766E' },
  { type: 'sofa', label: 'Reading Lounge Sofa', color: '#C2410C' },
  { type: 'trophy_shelf', label: 'Achievement Shelf', color: '#7C3AED' },
  { type: 'trophy_pedestal', label: 'Gold Trophy Stand', color: '#EAB308' },
  { type: 'glow_lantern', label: 'Warm Glow Lantern', color: '#F59E0B' },
];

const WALL_SWATCHES = ['#F4EFE6', '#E0F2FE', '#ECFDF5', '#FEF3C7', '#F3E8FF', '#E2E8F0'];
const GUESTBOOK_STICKERS = [
  { key: 'trophy', label: 'Trophy' },
  { key: 'sparkle', label: 'Sparkle' },
  { key: 'star', label: 'Star' },
  { key: 'rocket', label: 'Rocket' },
  { key: 'portal', label: 'Portal' },
  { key: 'heart', label: 'Kindness' },
];

type LoadedBedroom = DigitalBedroomState & {
  ownerName?: string;
  isOwner?: boolean;
  showcase?: FriendRoomShowcase;
};

export const DigitalBedroomView: React.FC<{
  user: AuthUser;
  prefs: AccessibilityPrefs;
  initialOwnerId?: string | null;
  onNavigate?: (sec: AppSection) => void;
  onVisitWorld?: (worldId: string) => void;
  dashboard?: StudentDashboardData | null;
}> = ({ user, prefs, initialOwnerId, onNavigate, onVisitWorld, dashboard }) => {
  const [room, setRoom] = useState<LoadedBedroom | null>(null);
  const [friends, setFriends] = useState<FriendConnection[]>([]);
  const [viewingOwnerId, setViewingOwnerId] = useState<string>(initialOwnerId || 'me');
  const [selectedObjId, setSelectedObjId] = useState<string | null>(null);
  const [newCollectible, setNewCollectible] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Live After-School Hangout state (SSE + Heartbeat + Moderated Guestbook)
  const [visitors, setVisitors] = useState<RoomVisitorPresence[]>([]);
  const [activities, setActivities] = useState<RoomHangoutEvent[]>([]);
  const [guestbook, setGuestbook] = useState<RoomGuestbookNote[]>([]);
  const [guestbookDraft, setGuestbookDraft] = useState('');
  const [guestbookSticker, setGuestbookSticker] = useState('sparkle');
  const [hangoutFeedback, setHangoutFeedback] = useState<string | null>(null);
  const [hangoutError, setHangoutError] = useState<string | null>(null);
  const [sendingHangout, setSendingHangout] = useState(false);

  const loadRoom = async (ownerId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setHangoutError(null);
    setHangoutFeedback(null);
    setViewingOwnerId(ownerId);
    try {
      const data = await apiFetch<LoadedBedroom>(`/api/bedroom/${ownerId}`);
      setRoom(data);
      setSelectedObjId(data.furniture[0]?.id ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open bedroom.');
    }
  };

  useEffect(() => {
    loadRoom(initialOwnerId || 'me');
    apiFetch<{ friends: FriendConnection[] }>('/api/friends')
      .then((res) => setFriends(res.friends.filter((f) => f.status === 'approved')))
      .catch(() => {});
  }, [initialOwnerId]);

  // Real-time SSE Presence & After-School Hangout subscription for active room
  useEffect(() => {
    if (!room?.studentId) return;
    const ownerId = room.studentId;
    let active = true;

    const syncState = async () => {
      try {
        const st = await apiFetch<{
          visitors: RoomVisitorPresence[];
          activities: RoomHangoutEvent[];
          guestbook: RoomGuestbookNote[];
        }>(`/api/hangout/room/${ownerId}/state`);
        if (!active) return;
        setVisitors(st.visitors);
        setActivities(st.activities);
        setGuestbook(st.guestbook);
      } catch {
        // non-blocking
      }
    };

    const sendHeartbeat = () => {
      apiFetch<{ visitors: RoomVisitorPresence[] }>(`/api/hangout/room/${ownerId}/heartbeat`, {
        method: 'POST',
        body: JSON.stringify({
          statusNote: ownerId === user.id ? 'Hosting After-School Room' : `Visiting ${room.ownerName || 'Friend'}`,
        }),
      })
        .then((res) => {
          if (active && Array.isArray(res.visitors)) setVisitors(res.visitors);
        })
        .catch(() => {});
    };

    syncState();
    sendHeartbeat();
    const beatTimer = window.setInterval(sendHeartbeat, 25_000);

    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/hangout/room/${encodeURIComponent(ownerId)}/stream`, { withCredentials: true });
      es.addEventListener('snapshot', (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          if (Array.isArray(parsed.visitors)) setVisitors(parsed.visitors);
          if (Array.isArray(parsed.activities)) setActivities(parsed.activities);
          if (Array.isArray(parsed.guestbook)) setGuestbook(parsed.guestbook);
        } catch {
          // ignore malformed event
        }
      });
      es.addEventListener('presence', (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          if (Array.isArray(parsed.visitors)) setVisitors(parsed.visitors);
        } catch {
          // ignore
        }
      });
      es.addEventListener('activity', (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          if (parsed.activity) {
            setActivities((prev) => [parsed.activity, ...prev.filter((a) => a.id !== parsed.activity.id)].slice(0, 20));
          }
        } catch {
          // ignore
        }
      });
      es.addEventListener('guestbook', (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          if (parsed.note) {
            setGuestbook((prev) => [parsed.note, ...prev.filter((n) => n.id !== parsed.note.id)].slice(0, 20));
          }
          if (parsed.activity) {
            setActivities((prev) => [parsed.activity, ...prev.filter((a) => a.id !== parsed.activity.id)].slice(0, 20));
          }
        } catch {
          // ignore
        }
      });
    } catch {
      // SSE fallback handled by initial state + action responses
    }

    return () => {
      active = false;
      window.clearInterval(beatTimer);
      es?.close();
      apiFetch(`/api/hangout/room/${ownerId}/leave`, { method: 'POST' }).catch(() => {});
    };
  }, [room?.studentId, user.id]);

  const sendHangoutReaction = async (actionType: 'wave' | 'high_five' | 'admire_trophy' | 'study_jam') => {
    if (!room?.studentId) return;
    setSendingHangout(true);
    setHangoutError(null);
    try {
      const res = await apiFetch<{ ok: boolean; activity: RoomHangoutEvent }>(`/api/hangout/room/${room.studentId}/action`, {
        method: 'POST',
        body: JSON.stringify({ actionType }),
      });
      if (res.activity) {
        setActivities((prev) => [res.activity, ...prev.filter((a) => a.id !== res.activity.id)].slice(0, 20));
      }
      setHangoutFeedback(res.activity?.message || 'Hangout reaction sent!');
    } catch (err) {
      setHangoutError(err instanceof Error ? err.message : 'Unable to send reaction.');
    } finally {
      setSendingHangout(false);
    }
  };

  const submitGuestbookNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room?.studentId || !guestbookDraft.trim()) return;
    setSendingHangout(true);
    setHangoutError(null);
    setHangoutFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; note: RoomGuestbookNote; activity: RoomHangoutEvent }>(
        `/api/hangout/room/${room.studentId}/action`,
        {
          method: 'POST',
          body: JSON.stringify({
            actionType: 'guestbook_note',
            note: guestbookDraft.trim(),
            sticker: guestbookSticker,
          }),
        }
      );
      if (res.note) {
        setGuestbook((prev) => [res.note, ...prev.filter((n) => n.id !== res.note.id)].slice(0, 20));
      }
      if (res.activity) {
        setActivities((prev) => [res.activity, ...prev.filter((a) => a.id !== res.activity.id)].slice(0, 20));
      }
      setGuestbookDraft('');
      setHangoutFeedback('Kindness note signed on the room guestbook!');
    } catch (err) {
      setHangoutError(err instanceof Error ? err.message : 'Could not post guestbook note.');
    } finally {
      setSendingHangout(false);
    }
  };

  const isOwner = room?.isOwner !== false && viewingOwnerId === 'me';
  const selectedObj = room?.furniture.find((o) => o.id === selectedObjId) || null;

  const updateRoom = (patch: Partial<DigitalBedroomState>) => {
    if (!room || !isOwner) return;
    setRoom({ ...room, ...patch });
  };

  const addFurniture = (item: (typeof BEDROOM_CATALOG)[number]) => {
    if (!room || !isOwner) return;
    const obj: PlacedObject = {
      id: `furn-${Date.now().toString(36)}`,
      type: item.type,
      label: item.label,
      x: Number(((Math.random() - 0.5) * 4.5).toFixed(1)),
      y: 0,
      z: Number(((Math.random() - 0.5) * 4.0).toFixed(1)),
      rotationY: 0,
      color: item.color,
    };
    updateRoom({ furniture: [...room.furniture, obj] });
    setSelectedObjId(obj.id);
  };

  const nudgeSelected = (dx: number, dz: number, dRot = 0) => {
    if (!room || !selectedObj || !isOwner) return;
    const next = room.furniture.map((o) =>
      o.id === selectedObj.id
        ? {
            ...o,
            x: Math.max(-3.6, Math.min(3.6, Number((o.x + dx).toFixed(2)))),
            z: Math.max(-3.1, Math.min(3.1, Number((o.z + dz).toFixed(2)))),
            rotationY: Number((o.rotationY + dRot).toFixed(2)),
          }
        : o
    );
    updateRoom({ furniture: next });
  };

  const recolorSelected = (color: string) => {
    if (!room || !selectedObj || !isOwner) return;
    updateRoom({ furniture: room.furniture.map((o) => (o.id === selectedObj.id ? { ...o, color } : o)) });
  };

  const removeSelected = () => {
    if (!room || !selectedObj || !isOwner) return;
    const next = room.furniture.filter((o) => o.id !== selectedObj.id);
    updateRoom({ furniture: next });
    setSelectedObjId(next[0]?.id ?? null);
  };

  const addCollectible = () => {
    if (!room || !isOwner || !newCollectible.trim()) return;
    updateRoom({ collectibles: [...room.collectibles, newCollectible.trim().slice(0, 60)] });
    setNewCollectible('');
  };

  const saveBedroom = async () => {
    if (!room || !isOwner) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      await apiFetch('/api/bedroom', {
        method: 'PUT',
        body: JSON.stringify({
          wallColor: room.wallColor,
          floorStyle: room.floorStyle,
          lightingMode: room.lightingMode,
          privacyMode: room.privacyMode,
          furniture: room.furniture,
          collectibles: room.collectibles,
        }),
      });
      setStatusMsg('Digital Bedroom saved to your account.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save room.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
            Starter Home Base · Connected to Virtual School, Your Expanding World & Approved Friends After School
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {isOwner ? 'My Digital Bedroom' : `${room?.ownerName || 'Friend'}’s Digital Bedroom (After-School Visit)`}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('avatar-studio')}
                className="px-3 py-2 rounded-lg byb-glossy-btn text-white text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>3D Avatar & Outfits</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('shop-inventory')}
                className="px-3 py-2 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Room Shop</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('virtual-academy')}
                className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>School Portal</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('world-builder')}
                className="px-3 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Expand House & World</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => loadRoom('me')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium min-h-[40px] ${
              viewingOwnerId === 'me'
                ? 'bg-[#1D4ED8] text-white'
                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            My Room{user.displayName ? ` (${user.displayName.split(' ')[0]})` : ''}
          </button>
          {friends.map((f) => (
            <button
              key={f.friendStudentId}
              type="button"
              onClick={() => loadRoom(f.friendStudentId)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium min-h-[40px] inline-flex items-center gap-1.5 ${
                viewingOwnerId === f.friendStudentId
                  ? 'bg-emerald-700 text-white'
                  : 'border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Visit {f.friendName ? f.friendName.split(' ')[0] : 'Bestie'}</span>
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {room && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <ThreeWorldEngine
              mode="bedroom"
              heightClass="h-[460px]"
              graphicsQuality={prefs.graphicsQuality}
              prefer2D={prefs.prefer2DWorlds || prefs.reducedMotion}
              wallColor={room.wallColor}
              floorStyle={room.floorStyle}
              lightingMode={room.lightingMode}
              objects={room.furniture}
              selectedObjectId={selectedObjId}
              onSelectObject={setSelectedObjId}
              onPortalActivate={(dest) => onNavigate?.(dest as AppSection)}
              avatarConfig={dashboard?.avatar}
              visitors={visitors}
              hostAvatar={{
                displayName: room.ownerName || user.displayName || 'Student',
                outfitColor: room.showcase?.ownerAvatar.outfitColor || dashboard?.avatar?.outfitColor || '#1D4ED8',
                skinTone: room.showcase?.ownerAvatar.skinTone || dashboard?.avatar?.skinTone || '#D8A382',
                hairColor: room.showcase?.ownerAvatar.hairColor || dashboard?.avatar?.hairColor || '#2D241E',
              }}
              achievementCount={room.showcase?.ownerAchievements.length ?? 3}
              titleBadge={`${room.ownerName || user.displayName ? `${room.ownerName || user.displayName}’s Room` : 'My Room'} · ${visitors.length || 1} In Room · Click Wardrobe, Furniture, or Portals`}
            />

            {/* Contextual 3D Furniture Interaction Bar */}
            {selectedObj && onNavigate && (
              <div className="p-4 rounded-2xl bg-indigo-950/40 dark:bg-[#13183A] border border-violet-400/35 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-violet-300">
                    Interactive Object Selected
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{selectedObj.label}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(selectedObj.type === 'desk' || selectedObj.type === 'workbench') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('assignments')}
                      className="px-3 py-1.5 rounded-lg byb-glossy-btn text-white text-xs font-semibold"
                    >
                      Use Study Computer → Assignments
                    </button>
                  )}
                  {(selectedObj.type === 'gaming_setup' || selectedObj.type === 'arcade_cabinet') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('arcade')}
                      className="px-3 py-1.5 rounded-lg byb-glossy-btn text-white text-xs font-semibold"
                    >
                      Power On Console → Digital Arcade
                    </button>
                  )}
                  {(selectedObj.type === 'bookshelf' || selectedObj.type === 'trophy_shelf') && (
                    <button
                      type="button"
                      onClick={() => onNavigate(selectedObj.type === 'bookshelf' ? 'mira-library' : 'achievements')}
                      className="px-3 py-1.5 rounded-lg byb-glossy-btn text-white text-xs font-semibold"
                    >
                      {selectedObj.type === 'bookshelf' ? 'Browse Mira’s Library' : 'Inspect Trophy Vault'}
                    </button>
                  )}
                  {selectedObj.type === 'bed' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('story-missions')}
                      className="px-3 py-1.5 rounded-lg byb-glossy-btn text-white text-xs font-semibold"
                    >
                      Rest & Open Story Missions
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('avatar-studio')}
                    className="px-3 py-1.5 rounded-lg border border-violet-400/40 text-violet-700 dark:text-violet-200 text-xs font-semibold"
                  >
                    Change Outfit at Mirror
                  </button>
                </div>
              </div>
            )}

            {/* Owner Achievements, Earned Badges & Trophy Shelf (Visible to Visiting Friends!) */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-4">
                  <img
                    src={BEDROOM_PREVIEW_IMG}
                    alt="After-school friend bedroom showcase and portal"
                    className="w-full h-36 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div className="sm:col-span-8 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                      <Trophy className="w-4 h-4 text-amber-500" />
                      <span>
                        {isOwner ? 'My Trophy Shelf & Achievements' : `${room.ownerName || 'Bestie'}’s Trophy Shelf & Achievements`}
                      </span>
                    </div>
                    {room.showcase?.ownerWorldSummary.primaryWorldName && (onVisitWorld || onNavigate) && (
                      <button
                        type="button"
                        onClick={() => {
                          const wid = room.showcase?.ownerWorldSummary.primaryWorldId;
                          if (wid && onVisitWorld) {
                            onVisitWorld(wid);
                          } else {
                            onNavigate?.('my-world');
                          }
                        }}
                        className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline"
                      >
                        Explore {room.showcase.ownerWorldSummary.primaryWorldName} →
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Friends visiting after school can admire your earned trophies, unlocked badges, and room style — while private journals, grades, and Mira chats stay 100% private.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(room.showcase?.ownerAchievements || []).slice(0, 4).map((ach) => (
                      <div
                        key={ach.id}
                        className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60"
                      >
                        <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span className="truncate">{ach.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-1">
                          {ach.description}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collectibles & Badges Strip */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Room Collectibles & Equipped Badges ({room.collectibles.length + (room.showcase?.ownerBadges.length || 0)})
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-slate-700 dark:text-slate-200">
                  {(room.showcase?.ownerBadges || []).map((b) => (
                    <span
                      key={b.key}
                      className="px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-medium"
                    >
                      {b.title} ({b.tier})
                    </span>
                  ))}
                  {room.collectibles.map((c, idx) => (
                    <span
                      key={`${c}-${idx}`}
                      className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    >
                      {c}
                    </span>
                  ))}
                </div>
                {isOwner && (
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newCollectible}
                      onChange={(e) => setNewCollectible(e.target.value)}
                      placeholder="Add display item (e.g., Robotics Ribbon or Origami Crane)"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
                    />
                    <button
                      type="button"
                      onClick={addCollectible}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium min-h-[38px]"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* LIVE AFTER-SCHOOL HANGOUT & MODERATED GUESTBOOK */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <MessageSquareHeart className="w-4 h-4 text-[#1D4ED8]" />
                    <span>After-School Live Hangout & Guestbook</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Hang out together from home after school — send positive reactions, cheer trophies, or leave a kindness-checked note.
                  </p>
                </div>
                <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                  {visitors.length || 1} Active in Room
                </div>
              </div>

              {/* Active Avatars in Room */}
              {visitors.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {visitors.map((v) => (
                    <div
                      key={v.studentId}
                      className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-2"
                    >
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: v.outfitColor }}
                      />
                      <span className="font-semibold text-slate-800 dark:text-white">{v.displayName || 'Student'}</span>
                      <span className="text-slate-500">· {v.statusNote}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Hangout Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={sendingHangout}
                  onClick={() => sendHangoutReaction('wave')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-500 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                >
                  <Hand className="w-3.5 h-3.5 text-sky-600" /> Wave Hello
                </button>
                <button
                  type="button"
                  disabled={sendingHangout}
                  onClick={() => sendHangoutReaction('high_five')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-orange-500 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                >
                  <HeartHandshake className="w-3.5 h-3.5 text-orange-500" /> High-Five
                </button>
                <button
                  type="button"
                  disabled={sendingHangout}
                  onClick={() => sendHangoutReaction('admire_trophy')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-500" /> Cheer Trophies
                </button>
                <button
                  type="button"
                  disabled={sendingHangout}
                  onClick={() => sendHangoutReaction('study_jam')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                >
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600" /> Study Jam
                </button>
              </div>

              {hangoutFeedback && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                  {hangoutFeedback}
                </div>
              )}
              {hangoutError && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{hangoutError}</span>
                </div>
              )}

              {/* Moderated Kindness Guestbook Composer */}
              <form onSubmit={submitGuestbookNote} className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {GUESTBOOK_STICKERS.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setGuestbookSticker(st.key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                        guestbookSticker === st.key
                          ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={guestbookDraft}
                    onChange={(e) => setGuestbookDraft(e.target.value)}
                    placeholder={`Sign ${isOwner ? 'your' : `${room.ownerName || 'Bestie'}’s`} kindness guestbook (e.g., Awesome trophy wall!)`}
                    maxLength={220}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                  />
                  <button
                    type="submit"
                    disabled={sendingHangout || !guestbookDraft.trim()}
                    className="px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Sign</span>
                  </button>
                </div>
              </form>

              {/* Guestbook Notes & Live Activity Log */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Room Guestbook ({guestbook.length})
                  </div>
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {guestbook.length === 0 ? (
                      <p className="text-xs text-slate-500">No guestbook signatures yet — be the first!</p>
                    ) : (
                      guestbook.map((gb) => (
                        <div
                          key={gb.id}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">{gb.authorName || 'Student'}</span>
                            <span className="text-[10px] font-mono uppercase text-[#1D4ED8] dark:text-sky-300">
                              {gb.sticker}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200 mt-1">{gb.note}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Live Room Feed ({activities.length})
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {activities.length === 0 ? (
                      <p className="text-xs text-slate-500">Send a Wave or High-Five to kick off the hangout!</p>
                    ) : (
                      activities.slice(0, 8).map((act) => (
                        <div
                          key={act.id}
                          className="p-2 rounded-lg bg-blue-50/60 dark:bg-blue-950/25 border border-blue-100 dark:border-blue-900/50 text-xs text-slate-700 dark:text-slate-200"
                        >
                          {act.message}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            {isOwner ? (
              <>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Room Style & Privacy
                    </h2>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={saveBedroom}
                      className="px-3.5 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#1E40AF] min-h-[40px]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving...' : 'Save Room'}</span>
                    </button>
                  </div>
                  {statusMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</div>}

                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-2">Wall Paint</div>
                    <div className="flex gap-2">
                      {WALL_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => updateRoom({ wallColor: hex })}
                          aria-label={`Wall color ${hex}`}
                          className={`w-8 h-8 rounded-lg border-2 ${
                            room.wallColor === hex ? 'border-[#1D4ED8] scale-105' : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">Flooring</label>
                      <select
                        value={room.floorStyle}
                        onChange={(e) => updateRoom({ floorStyle: e.target.value as DigitalBedroomState['floorStyle'] })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                      >
                        <option value="oak">Warm Oak</option>
                        <option value="birch">Light Birch</option>
                        <option value="terrazzo">Studio Terrazzo</option>
                        <option value="woven-rug">Woven Rug</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">Lighting</label>
                      <select
                        value={room.lightingMode}
                        onChange={(e) =>
                          updateRoom({ lightingMode: e.target.value as DigitalBedroomState['lightingMode'] })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                      >
                        <option value="morning">Morning Daylight</option>
                        <option value="afternoon">Warm Afternoon</option>
                        <option value="cozy-lamp">Cozy Desk Lamp</option>
                        <option value="stargaze">Stargaze Evening</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Visitor Privacy Control</label>
                    <select
                      value={room.privacyMode}
                      onChange={(e) =>
                        updateRoom({ privacyMode: e.target.value as DigitalBedroomState['privacyMode'] })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                    >
                      <option value="private">Private (Only Me)</option>
                      <option value="approved_friends">Approved Friends</option>
                      <option value="invite_only">Invite Only</option>
                      <option value="shared_groups">Approved Study Group</option>
                    </select>
                  </div>
                </div>

                {/* Selected Item Controls */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {selectedObj ? `Selected: ${selectedObj.label}` : 'Click Furniture to Arrange'}
                    </h3>
                    {selectedObj && (
                      <button
                        type="button"
                        onClick={removeSelected}
                        className="text-xs text-red-600 inline-flex items-center gap-1 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                  {selectedObj && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-5 gap-1.5">
                        <button
                          type="button"
                          onClick={() => nudgeSelected(-0.5, 0)}
                          className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          ← Left
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeSelected(0.5, 0)}
                          className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          Right →
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeSelected(0, -0.5)}
                          className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          ↑ Back
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeSelected(0, 0.5)}
                          className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          ↓ Front
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeSelected(0, 0, Math.PI / 4)}
                          className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1"
                        >
                          <RotateCw className="w-3 h-3" /> Turn
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Accent:</span>
                        {['#1D4ED8', '#047857', '#B45309', '#7C3AED', '#DC2626', '#0F766E'].map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => recolorSelected(c)}
                            className="w-6 h-6 rounded-md border border-slate-300"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500 mb-2">Add Furniture to Room</div>
                    <div className="grid grid-cols-2 gap-2">
                      {BEDROOM_CATALOG.map((item) => (
                        <button
                          key={item.type}
                          type="button"
                          onClick={() => addFurniture(item)}
                          className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] text-xs font-medium inline-flex items-center gap-1.5 min-h-[38px]"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="text-base font-bold text-slate-900 dark:text-white">
                  After-School Visit: {room.ownerName || 'Bestie'}’s Room
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  You are hanging out live in {room.ownerName || 'Bestie'}’s Digital Bedroom! Explore their 3D furniture layout,
                  admire their earned trophies, wave hello, or sign their kindness guestbook. Private journals, grades,
                  and Mira Reflecta conversations stay strictly protected.
                </p>
                {onNavigate && (
                  <div className="grid grid-cols-1 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onNavigate('arcade')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                    >
                      <Gamepad2 className="w-4 h-4" />
                      <span>Play Co-Op Games in Arcade Terminal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const wid = room.showcase?.ownerWorldSummary.primaryWorldId;
                        if (wid && onVisitWorld) {
                          onVisitWorld(wid);
                        } else {
                          onNavigate('my-world');
                        }
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold min-h-[42px]"
                    >
                      Visit {room.ownerName || 'Bestie'}’s Creative World →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. MY WORLD & CREATIVE WORLD BUILDER (ALL 10 WORLD TYPES)
 * ========================================================================== */
const WORLD_TYPES: Array<{ id: VirtualWorld['worldType']; label: string; defaultObj: PlacedObject['type'] }> = [
  { id: 'arcade', label: 'Arcade Lounge', defaultObj: 'arcade_cabinet' },
  { id: 'bowling_alley', label: 'Bowling Alley', defaultObj: 'bowling_lane' },
  { id: 'music_studio', label: 'Music Studio', defaultObj: 'music_station' },
  { id: 'skate_park', label: 'Skate Park', defaultObj: 'skate_ramp' },
  { id: 'creative_workshop', label: 'Creative Workshop', defaultObj: 'workbench' },
  { id: 'garden', label: 'Botanical Garden', defaultObj: 'garden_bed' },
  { id: 'treehouse', label: 'Treehouse Deck', defaultObj: 'treehouse_deck' },
  { id: 'sports_arena', label: 'Sports Arena', defaultObj: 'hoop' },
  { id: 'gaming_lounge', label: 'Gaming Lounge', defaultObj: 'gaming_setup' },
  { id: 'science_lab', label: 'Science Lab', defaultObj: 'lab_table' },
];

const WORLD_THEMES: Record<VirtualWorld['theme'], { ground: string; sky: string; accent: string }> = {
  sunlit: { ground: '#D7E3C6', sky: '#DCEEFB', accent: '#1D4ED8' },
  coastal: { ground: '#E7DCC4', sky: '#CFE9F7', accent: '#0284C7' },
  botanical: { ground: '#BDD8B0', sky: '#E4F4E7', accent: '#047857' },
  studio: { ground: '#CBD5E1', sky: '#E2E8F0', accent: '#4338CA' },
  twilight: { ground: '#334155', sky: '#1E293B', accent: '#F59E0B' },
};

const WORLD_OBJECTS: Array<{
  type: PlacedObject['type'];
  label: string;
  color: string;
  group: 'house' | 'portals' | 'props';
}> = [
  // Fortnite + Minecraft Modular House & Voxel Blocks
  { type: 'house_wing', label: 'House Room Wing', color: '#2563EB', group: 'house' },
  { type: 'wood_wall', label: 'Timber Wall', color: '#B45309', group: 'house' },
  { type: 'glass_wall', label: 'Glass Window Wall', color: '#38BDF8', group: 'house' },
  { type: 'stone_block', label: 'Voxel Stone Block', color: '#94A3B8', group: 'house' },
  { type: 'roof_gable', label: 'Pitched Gable Roof', color: '#DC2626', group: 'house' },
  { type: 'stair_ramp', label: 'Modular Stair Ramp', color: '#D97706', group: 'house' },
  { type: 'bridge_deck', label: 'Sky Bridge Deck', color: '#C28E5C', group: 'house' },
  { type: 'glow_lantern', label: 'Glow Lantern', color: '#F59E0B', group: 'house' },
  // Portal 1 & 2 Inspired Action & Showcase Blocks
  { type: 'portal_blue', label: 'Blue Warp Portal', color: '#0EA5E9', group: 'portals' },
  { type: 'portal_orange', label: 'Orange Warp Portal', color: '#F97316', group: 'portals' },
  { type: 'jump_pad', label: 'Bounce Jump Pad', color: '#0EA5E9', group: 'portals' },
  { type: 'trophy_pedestal', label: 'Gold Trophy Stand', color: '#EAB308', group: 'portals' },
  // Original Creative World Props
  { type: 'treehouse_deck', label: 'Treehouse Deck', color: '#15803D', group: 'props' },
  { type: 'skate_ramp', label: 'Skate Quarter-Pipe', color: '#EA580C', group: 'props' },
  { type: 'arcade_cabinet', label: 'Arcade Cabinet', color: '#1D4ED8', group: 'props' },
  { type: 'hoop', label: 'Basketball Hoop', color: '#DC2626', group: 'props' },
  { type: 'garden_bed', label: 'Botanical Planter', color: '#16A34A', group: 'props' },
  { type: 'workbench', label: 'Maker Workbench', color: '#B45309', group: 'props' },
  { type: 'lab_table', label: 'Science Lab Bench', color: '#0284C7', group: 'props' },
  { type: 'music_station', label: 'Music Synth Deck', color: '#7C3AED', group: 'props' },
  { type: 'bowling_lane', label: 'Bowling Lane Prop', color: '#0F766E', group: 'props' },
  { type: 'sofa', label: 'Hangout Bench', color: '#475569', group: 'props' },
];

const EXPANSION_BLUEPRINTS: Array<{
  id: string;
  label: string;
  summary: string;
  objects: Omit<PlacedObject, 'id'>[];
}> = [
  {
    id: 'cozy-porch',
    label: 'Bedroom + Cozy House',
    summary: 'Expands your starter bedroom with a porch bridge, east wing, lantern & trophy stand.',
    objects: [
      { type: 'bridge_deck', label: 'Front Porch Bridge', x: 0, y: 0, z: 3.1, rotationY: Math.PI / 2, color: '#C28E5C' },
      { type: 'house_wing', label: 'Living Room Wing', x: -3.9, y: 0, z: 0, rotationY: 0, color: '#2563EB' },
      { type: 'house_wing', label: 'Study Loft Wing', x: 3.9, y: 0, z: 0, rotationY: 0, color: '#047857' },
      { type: 'glow_lantern', label: 'Courtyard Lantern', x: -2.4, y: 0, z: 3.4, rotationY: 0, color: '#F59E0B' },
      { type: 'trophy_pedestal', label: 'Champion Trophy', x: 2.4, y: 0, z: 3.4, rotationY: 0, color: '#EAB308' },
    ],
  },
  {
    id: 'two-story-voxel',
    label: 'Two-Story Voxel House',
    summary: 'Minecraft + Fortnite multi-floor house with stone corners, glass loft, stairs & gable roof.',
    objects: [
      { type: 'stone_block', label: 'Corner Pillar NW', x: -4.2, y: 0, z: -3.2, rotationY: 0, color: '#94A3B8' },
      { type: 'stone_block', label: 'Corner Pillar NE', x: 4.2, y: 0, z: -3.2, rotationY: 0, color: '#94A3B8' },
      { type: 'wood_wall', label: 'West Timber Wall', x: -4.2, y: 0, z: -1.1, rotationY: Math.PI / 2, color: '#B45309' },
      { type: 'glass_wall', label: 'East Panoramic Window', x: 4.2, y: 0, z: -1.1, rotationY: Math.PI / 2, color: '#38BDF8' },
      { type: 'stair_ramp', label: 'Upstairs Ramp', x: 3.6, y: 0, z: 2.2, rotationY: Math.PI, color: '#D97706' },
      { type: 'glass_wall', label: '2nd Floor Sky Window', x: 0, y: 2.3, z: -2.8, rotationY: 0, color: '#38BDF8' },
      { type: 'roof_gable', label: '2nd Floor Gable Roof', x: 0, y: 3.7, z: -2.8, rotationY: 0, color: '#DC2626' },
      { type: 'portal_blue', label: 'Downstairs Blue Portal', x: -4.2, y: 0, z: 2.8, rotationY: 0.4, color: '#0EA5E9' },
      { type: 'portal_orange', label: 'Sky-Loft Orange Portal', x: 0, y: 2.3, z: -0.6, rotationY: 0, color: '#F97316' },
    ],
  },
  {
    id: 'portal-sky-fortress',
    label: 'Portal Sky-Fortress',
    summary: 'Linked Blue & Orange Portals, sky bridges, jump pads, arcade deck & glowing towers!',
    objects: [
      { type: 'portal_blue', label: 'Blue Entry Portal', x: -4.8, y: 0, z: 3.4, rotationY: 0.5, color: '#0EA5E9' },
      { type: 'portal_orange', label: 'Orange Sky Portal', x: 4.8, y: 2.3, z: -3.6, rotationY: -2.4, color: '#F97316' },
      { type: 'stone_block', label: 'Sky Tower Base', x: 4.8, y: 0, z: -3.6, rotationY: 0, color: '#64748B' },
      { type: 'stone_block', label: 'Sky Tower Mid', x: 4.8, y: 1.4, z: -3.6, rotationY: 0, color: '#94A3B8' },
      { type: 'bridge_deck', label: 'Elevated Sky Bridge', x: 1.8, y: 2.2, z: -3.6, rotationY: 0, color: '#C28E5C' },
      { type: 'jump_pad', label: 'Boost Jump Pad', x: -2.6, y: 0, z: -3.4, rotationY: 0, color: '#0EA5E9' },
      { type: 'treehouse_deck', label: 'Lookout Treehouse', x: -5.2, y: 0, z: -3.6, rotationY: 0.4, color: '#15803D' },
      { type: 'arcade_cabinet', label: 'Outdoor Arcade Rig', x: 4.2, y: 0, z: 3.0, rotationY: -0.6, color: '#1D4ED8' },
      { type: 'glow_lantern', label: 'Portal Beacon', x: -3.2, y: 0, z: 3.6, rotationY: 0, color: '#F59E0B' },
    ],
  },
];

export const WorldsAndBuilderView: React.FC<{
  mode: 'my-world' | 'world-builder';
  prefs: AccessibilityPrefs;
  initialWorldId?: string | null;
  onNavigate: (sec: AppSection) => void;
  user?: AuthUser;
  dashboard?: StudentDashboardData | null;
}> = ({ mode, prefs, initialWorldId, onNavigate, user, dashboard }) => {
  const [myWorlds, setMyWorlds] = useState<VirtualWorld[]>([]);
  const [friendWorlds, setFriendWorlds] = useState<VirtualWorld[]>([]);
  const [activeWorld, setActiveWorld] = useState<VirtualWorld | null>(null);
  const [isOwner, setIsOwner] = useState(true);
  const [selectedObjId, setSelectedObjId] = useState<string | null>(null);
  const [paletteTab, setPaletteTab] = useState<'house' | 'portals' | 'props'>('house');
  const [placeElevation, setPlaceElevation] = useState<number>(0);
  const [warpTrigger, setWarpTrigger] = useState(0);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadWorlds = async (targetWorldId?: string | null) => {
    try {
      const res = await apiFetch<{ myWorlds: VirtualWorld[]; friendWorlds: VirtualWorld[] }>('/api/worlds');
      setMyWorlds(res.myWorlds);
      setFriendWorlds(res.friendWorlds);
      const wantedId = targetWorldId ?? initialWorldId;
      if (wantedId) {
        const mine = res.myWorlds.find((w) => w.id === wantedId);
        if (mine) {
          setActiveWorld(mine);
          setIsOwner(true);
          setSelectedObjId(mine.objects[0]?.id ?? null);
          return;
        }
        const friend = res.friendWorlds.find((w) => w.id === wantedId);
        if (friend) {
          setActiveWorld(friend);
          setIsOwner(false);
          setSelectedObjId(null);
          return;
        }
      }
      if (!activeWorld && res.myWorlds[0]) {
        setActiveWorld(res.myWorlds[0]);
        setIsOwner(true);
        setSelectedObjId(res.myWorlds[0].objects[0]?.id ?? null);
      }
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadWorlds(initialWorldId);
  }, [initialWorldId]);

  const hasBothPortals = Boolean(
    activeWorld?.objects.some((o) => o.type === 'portal_blue') &&
      activeWorld?.objects.some((o) => o.type === 'portal_orange')
  );
  const hasHouseBlocks = Boolean(
    activeWorld?.objects.some((o) =>
      ['house_wing', 'wood_wall', 'glass_wall', 'stone_block', 'roof_gable', 'stair_ramp', 'bridge_deck'].includes(o.type)
    )
  );

  const createNewWorld = () => {
    const wt = WORLD_TYPES[0];
    const draft: VirtualWorld = {
      id: `world-new-${Date.now().toString(36)}`,
      ownerStudentId: 'me',
      name: 'My Expanded Portal World',
      worldType: wt.id,
      theme: 'sunlit',
      palette: WORLD_THEMES.sunlit,
      privacyMode: 'approved_friends',
      objects: [
        { id: 'obj-start-1', type: 'house_wing', label: 'House Room Wing', x: -3.8, y: 0, z: 0, rotationY: 0, color: '#2563EB' },
        { id: 'obj-start-2', type: 'portal_blue', label: 'Blue Warp Portal', x: -4.2, y: 0, z: 3.4, rotationY: 0.4, color: '#0EA5E9' },
        { id: 'obj-start-3', type: 'portal_orange', label: 'Orange Warp Portal', x: 4.2, y: 0, z: -3.2, rotationY: -2.4, color: '#F97316' },
      ],
      updatedAt: new Date().toISOString(),
    };
    setActiveWorld(draft);
    setIsOwner(true);
    setSelectedObjId('obj-start-1');
    setStatusMsg('Draft world started around your Bedroom Core — add blocks or blueprints and click Save World.');
  };

  const applyBlueprint = (bp: (typeof EXPANSION_BLUEPRINTS)[number]) => {
    if (!activeWorld || !isOwner) return;
    const stamped: PlacedObject[] = bp.objects.map((o, idx) => ({
      ...o,
      id: `bp-${bp.id}-${Date.now().toString(36)}-${idx}`,
    }));
    setActiveWorld({
      ...activeWorld,
      objects: [...activeWorld.objects.slice(0, 60), ...stamped].slice(0, 120),
    });
    setSelectedObjId(stamped[0]?.id ?? null);
    setStatusMsg(`Built "${bp.label}" outward from your Bedroom Core! Click Save World to keep it.`);
  };

  const addWorldObj = (item: (typeof WORLD_OBJECTS)[number]) => {
    if (!activeWorld || !isOwner) return;
    const angle = activeWorld.objects.length * 1.15;
    const radius = 3.8 + (activeWorld.objects.length % 3) * 1.6;
    const obj: PlacedObject = {
      id: `wo-${Date.now().toString(36)}`,
      type: item.type,
      label: item.label,
      x: Number((Math.cos(angle) * radius).toFixed(1)),
      y: placeElevation,
      z: Number((Math.sin(angle) * radius).toFixed(1)),
      rotationY: 0,
      color: item.color,
    };
    setActiveWorld({ ...activeWorld, objects: [...activeWorld.objects, obj] });
    setSelectedObjId(obj.id);
  };

  const moveSelected = (dx: number, dz: number, dRot = 0, dy = 0) => {
    if (!activeWorld || !isOwner || !selectedObjId) return;
    setActiveWorld({
      ...activeWorld,
      objects: activeWorld.objects.map((o) =>
        o.id === selectedObjId
          ? {
              ...o,
              x: Math.max(-10, Math.min(10, Number((o.x + dx).toFixed(2)))),
              y: Math.max(0, Math.min(9.2, Number((o.y + dy).toFixed(2)))),
              z: Math.max(-10, Math.min(10, Number((o.z + dz).toFixed(2)))),
              rotationY: Number((o.rotationY + dRot).toFixed(2)),
            }
          : o
      ),
    });
  };

  const deleteSelected = () => {
    if (!activeWorld || !isOwner || !selectedObjId) return;
    setActiveWorld({ ...activeWorld, objects: activeWorld.objects.filter((o) => o.id !== selectedObjId) });
    setSelectedObjId(null);
  };

  const saveWorld = async () => {
    if (!activeWorld || !isOwner) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const payloadId = activeWorld.id.startsWith('world-new-') ? undefined : activeWorld.id;
      const res = await apiFetch<{ ok: boolean; id: string }>('/api/worlds', {
        method: 'POST',
        body: JSON.stringify({
          id: payloadId,
          name: activeWorld.name,
          worldType: activeWorld.worldType,
          theme: activeWorld.theme,
          palette: activeWorld.palette,
          privacyMode: activeWorld.privacyMode,
          objects: activeWorld.objects,
        }),
      });
      setActiveWorld({ ...activeWorld, id: res.id });
      setStatusMsg('Creative World saved to your account.');
      loadWorlds();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save world.');
    } finally {
      setSaving(false);
    }
  };

  const selectedObj = activeWorld?.objects.find((o) => o.id === selectedObjId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
            Start With Your Bedroom · Expand Into a Multi-Story House & Portal World · Invite Friends After School
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {mode === 'world-builder' ? 'Creative World Builder' : 'My World & Friend Spaces'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('digital-bedroom')}
            className="px-3.5 py-2 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Step Inside Bedroom</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('virtual-academy')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>School Portal</span>
          </button>
          <button
            type="button"
            onClick={createNewWorld}
            className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 hover:bg-[#1E40AF] min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            <span>Create New World</span>
          </button>
          {mode === 'my-world' && (
            <button
              type="button"
              onClick={() => onNavigate('world-builder')}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium min-h-[42px]"
            >
              Open Builder Tools
            </button>
          )}
        </div>
      </div>

      {/* Bedroom -> House -> Portal World Progression Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-4 relative min-h-[140px]">
          <img
            src={PORTAL_WORLD_HERO_IMG}
            alt="Bedroom expanding into modular houses and glowing blue and orange portals"
            className="w-full h-full object-cover max-h-[180px]"
          />
        </div>
        <div className="lg:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
              <div className="text-[11px] font-mono font-bold text-[#1D4ED8] dark:text-sky-300">STAGE 1 · UNLOCKED</div>
              <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">Starter Bedroom Core</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Anchored at center (0, 0) — click it in 3D to step inside.</p>
            </div>
            <div
              className={`p-3 rounded-xl border ${
                hasHouseBlocks
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                STAGE 2 · {hasHouseBlocks ? 'BUILT' : 'READY'}
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">Expand Your House Outward</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Snap timber walls, glass lofts, stairs & roofs across floors.</p>
            </div>
            <div
              className={`p-3 rounded-xl border ${
                hasBothPortals
                  ? 'bg-orange-50/80 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="text-[11px] font-mono font-bold text-orange-700 dark:text-orange-300">
                STAGE 3 · {hasBothPortals ? 'PORTALS LINKED' : 'ADD PORTALS'}
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">Blue & Orange Portal World</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Walk into or warp between paired portals anywhere in your world!</p>
            </div>
          </div>

          {isOwner && activeWorld && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">Quick Expand Blueprints:</span>
                {EXPANSION_BLUEPRINTS.map((bp) => (
                  <button
                    key={bp.id}
                    type="button"
                    onClick={() => applyBlueprint(bp)}
                    title={bp.summary}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1"
                  >
                    <Wand2 className="w-3 h-3 text-[#1D4ED8]" />
                    <span>{bp.label}</span>
                  </button>
                ))}
              </div>
              {hasBothPortals && (
                <button
                  type="button"
                  onClick={() => setWarpTrigger((w) => w + 1)}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-sky-600 to-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Warp Blue ↔ Orange Portal</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* World Switcher */}
      <div className="flex flex-wrap gap-2">
        {myWorlds.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => {
              setActiveWorld(w);
              setIsOwner(true);
              setSelectedObjId(w.objects[0]?.id ?? null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium min-h-[40px] ${
              activeWorld?.id === w.id
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {w.name} ({w.worldType.replace('_', ' ')})
          </button>
        ))}
        {friendWorlds.map((fw) => (
          <button
            key={fw.id}
            type="button"
            onClick={() => {
              setActiveWorld(fw);
              setIsOwner(false);
              setSelectedObjId(null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium min-h-[40px] ${
              activeWorld?.id === fw.id
                ? 'bg-emerald-700 text-white'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            Friend: {fw.ownerName ? `${fw.ownerName.split(' ')[0]}’s ` : ''}
            {fw.name}
          </button>
        ))}
      </div>

      {activeWorld && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8">
            <ThreeWorldEngine
              mode="world"
              heightClass="h-[500px]"
              graphicsQuality={prefs.graphicsQuality}
              prefer2D={prefs.prefer2DWorlds || prefs.reducedMotion}
              palette={activeWorld.palette}
              lightingMode={activeWorld.theme === 'twilight' ? 'stargaze' : 'afternoon'}
              objects={activeWorld.objects}
              selectedObjectId={selectedObjId}
              onSelectObject={setSelectedObjId}
              onPortalActivate={(dest) => onNavigate(dest as AppSection)}
              avatarConfig={dashboard?.avatar}
              connectedBedroom={{
                wallColor: '#F4EFE6',
                floorStyle: 'oak',
                ownerName: isOwner
                  ? user?.displayName?.split(' ')[0] || undefined
                  : activeWorld.ownerName?.split(' ')[0] || undefined,
              }}
              warpTrigger={warpTrigger}
              titleBadge={`${activeWorld.name} · ${activeWorld.objects.length} Blocks · Bedroom Core Connected`}
            />
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {isOwner ? 'World & Modular Builder' : `Visiting ${activeWorld.ownerName || 'Friend'}`}
                </h2>
                {isOwner && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={saveWorld}
                    className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-1 min-h-[38px]"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save World'}</span>
                  </button>
                )}
              </div>
              {statusMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</div>}

              {isOwner ? (
                <>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">World Name</label>
                    <input
                      type="text"
                      value={activeWorld.name}
                      onChange={(e) => setActiveWorld({ ...activeWorld, name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[40px]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">World Type (10)</label>
                      <select
                        value={activeWorld.worldType}
                        onChange={(e) => {
                          const nextType = e.target.value as VirtualWorld['worldType'];
                          const meta = WORLD_TYPES.find((wt) => wt.id === nextType);
                          setActiveWorld({
                            ...activeWorld,
                            worldType: nextType,
                          });
                          setStatusMsg(
                            `Switched world style to ${meta?.label || nextType}. Click "+ Add Signature Prop" below or Save World!`
                          );
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                      >
                        {WORLD_TYPES.map((wt) => (
                          <option key={wt.id} value={wt.id}>
                            {wt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Theme Palette</label>
                      <select
                        value={activeWorld.theme}
                        onChange={(e) => {
                          const t = e.target.value as VirtualWorld['theme'];
                          setActiveWorld({ ...activeWorld, theme: t, palette: WORLD_THEMES[t] });
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                      >
                        <option value="sunlit">Sunlit Meadow</option>
                        <option value="coastal">Coastal Breeze</option>
                        <option value="botanical">Botanical Garden</option>
                        <option value="studio">Clean Studio</option>
                        <option value="twilight">Twilight Glow</option>
                      </select>
                    </div>
                  </div>
                  {(() => {
                    const wt = WORLD_TYPES.find((w) => w.id === activeWorld.worldType);
                    const sigObj = wt ? WORLD_OBJECTS.find((o) => o.type === wt.defaultObj) : null;
                    if (!wt || !sigObj) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => addWorldObj(sigObj)}
                        className="w-full px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[#1D4ED8] dark:text-sky-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-950/60"
                      >
                        + Add {wt.label} Signature Prop ({sigObj.label})
                      </button>
                    );
                  })()}
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">World Privacy</label>
                    <select
                      value={activeWorld.privacyMode}
                      onChange={(e) =>
                        setActiveWorld({
                          ...activeWorld,
                          privacyMode: e.target.value as VirtualWorld['privacyMode'],
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                    >
                      <option value="private">Private (Only Me)</option>
                      <option value="approved_friends">Approved Friends</option>
                      <option value="invite_only">Invite Only</option>
                      <option value="shared_groups">Shared Class Group</option>
                    </select>
                  </div>

                  {selectedObj && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold truncate">
                          {selectedObj.label} (Y={selectedObj.y.toFixed(1)})
                        </span>
                        <button type="button" onClick={deleteSelected} className="text-red-600 hover:underline shrink-0">
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        <button type="button" onClick={() => moveSelected(-1, 0)} className="py-1.5 rounded border text-xs">
                          ←
                        </button>
                        <button type="button" onClick={() => moveSelected(1, 0)} className="py-1.5 rounded border text-xs">
                          →
                        </button>
                        <button type="button" onClick={() => moveSelected(0, -1)} className="py-1.5 rounded border text-xs">
                          ↑
                        </button>
                        <button type="button" onClick={() => moveSelected(0, 1)} className="py-1.5 rounded border text-xs">
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSelected(0, 0, Math.PI / 4)}
                          className="py-1.5 rounded border text-xs"
                        >
                          ↻
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => moveSelected(0, 0, 0, 1.15)}
                          className="py-1.5 rounded border border-sky-300 dark:border-sky-700 text-xs font-medium"
                        >
                          ↑ Raise Floor (+Y)
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSelected(0, 0, 0, -1.15)}
                          className="py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          ↓ Lower Floor (-Y)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Floor Elevation & Block Category Selector */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-[#1D4ED8]" /> Build Level:
                      </span>
                      <div className="flex gap-1">
                        {[
                          { y: 0, label: 'Ground' },
                          { y: 2.3, label: '2nd Fl' },
                          { y: 4.6, label: 'Sky' },
                        ].map((lvl) => (
                          <button
                            key={lvl.label}
                            type="button"
                            onClick={() => setPlaceElevation(lvl.y)}
                            className={`px-2 py-1 rounded text-[11px] font-semibold border ${
                              placeElevation === lvl.y
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {lvl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(
                        [
                          ['house', 'House/Voxel'],
                          ['portals', 'Portals'],
                          ['props', 'World Props'],
                        ] as const
                      ).map(([tabKey, tabLabel]) => (
                        <button
                          key={tabKey}
                          type="button"
                          onClick={() => setPaletteTab(tabKey)}
                          className={`py-1.5 rounded-md text-[11px] font-semibold ${
                            paletteTab === tabKey
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {tabLabel}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
                      {WORLD_OBJECTS.filter((o) => o.group === paletteTab).map((obj) => (
                        <button
                          key={obj.type}
                          type="button"
                          onClick={() => addWorldObj(obj)}
                          className="text-left px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] text-xs font-medium truncate"
                        >
                          + {obj.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Exploring {activeWorld.ownerName || 'Bestie'}’s expanded house & world! Walk around with WASD, warp through their Blue & Orange Portals, or click their Bedroom Core to step inside.
                  </p>
                  {hasBothPortals && (
                    <button
                      type="button"
                      onClick={() => setWarpTrigger((w) => w + 1)}
                      className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-orange-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Warp Blue ↔ Orange Portal</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. DIGITAL ARCADE (4 REAL PLAYABLE SKILL & CO-OP GAMES — ZERO GAMBLING)
 * ========================================================================== */
const KartDashGame: React.FC<{ onSaveScore: (score: number) => void }> = ({ onSaveScore }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(30);
  const [finished, setFinished] = useState(false);
  const laneRef = useRef(1); // 0, 1, 2
  const visualLaneRef = useRef(1);

  const moveLane = (dir: -1 | 1) => {
    laneRef.current = Math.max(0, Math.min(2, laneRef.current + dir));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const drawStaticBackdrop = (scrollOffset: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const horizonY = h * 0.34;

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#071330');
      sky.addColorStop(0.55, '#1D4ED8');
      sky.addColorStop(1, '#38BDF8');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY);

      // Sun & skyline mountains
      ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.beginPath();
      ctx.arc(w * 0.5, horizonY - 12, 28, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = '#0F2557';
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(70, horizonY - 38);
      ctx.lineTo(145, horizonY - 12);
      ctx.lineTo(220, horizonY - 46);
      ctx.lineTo(310, horizonY - 16);
      ctx.lineTo(395, horizonY - 42);
      ctx.lineTo(w, horizonY - 14);
      ctx.lineTo(w, horizonY);
      ctx.closePath();
      ctx.fill();

      // Turf sides
      const grass = ctx.createLinearGradient(0, horizonY, 0, h);
      grass.addColorStop(0, '#14532D');
      grass.addColorStop(1, '#22C55E');
      ctx.fillStyle = grass;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Perspective asphalt highway
      const topHalf = 46;
      const botHalf = w * 0.44;
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.moveTo(w / 2 - topHalf, horizonY);
      ctx.lineTo(w / 2 + topHalf, horizonY);
      ctx.lineTo(w / 2 + botHalf, h);
      ctx.lineTo(w / 2 - botHalf, h);
      ctx.closePath();
      ctx.fill();

      // Animated red/white racing curbs & lane stripes
      const bands = 14;
      for (let i = 0; i < bands; i++) {
        const t0 = ((i + (scrollOffset % 1)) / bands);
        const t1 = Math.min(1, ((i + 0.55 + (scrollOffset % 1)) / bands));
        const p0 = t0 * t0;
        const p1 = t1 * t1;
        const y0 = horizonY + p0 * (h - horizonY);
        const y1 = horizonY + p1 * (h - horizonY);
        const hw0 = topHalf + p0 * (botHalf - topHalf);
        const hw1 = topHalf + p1 * (botHalf - topHalf);

        // Curbs
        ctx.fillStyle = i % 2 === 0 ? '#EF4444' : '#F8FAFC';
        ctx.beginPath();
        ctx.moveTo(w / 2 - hw0 - 4 - p0 * 10, y0);
        ctx.lineTo(w / 2 - hw0, y0);
        ctx.lineTo(w / 2 - hw1, y1);
        ctx.lineTo(w / 2 - hw1 - 4 - p1 * 10, y1);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(w / 2 + hw0, y0);
        ctx.lineTo(w / 2 + hw0 + 4 + p0 * 10, y0);
        ctx.lineTo(w / 2 + hw1 + 4 + p1 * 10, y1);
        ctx.lineTo(w / 2 + hw1, y1);
        ctx.closePath();
        ctx.fill();

        // 2 lane dividers
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.lineWidth = 1 + p1 * 2.5;
        for (const frac of [-1 / 3, 1 / 3]) {
          ctx.beginPath();
          ctx.moveTo(w / 2 + hw0 * frac, y0);
          ctx.lineTo(w / 2 + hw1 * frac, y1);
          ctx.stroke();
        }
      }
    };

    const drawKart = (laneFloat: number, tilt: number, turboGlow: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const kx = w / 2 + (laneFloat - 1) * (w * 0.25);
      const ky = h - 46;

      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate(tilt * 0.14);

      // Ground shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 22, 34, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear wheels
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-30, -4, 11, 24);
      ctx.fillRect(19, -4, 11, 24);

      // Aerodynamic Bulldog Blue chassis
      const bodyGrad = ctx.createLinearGradient(0, -26, 0, 22);
      bodyGrad.addColorStop(0, '#60A5FA');
      bodyGrad.addColorStop(0.5, '#2563EB');
      bodyGrad.addColorStop(1, '#1E3A8A');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(-22, -26, 44, 46, 12);
      ctx.fill();
      ctx.strokeStyle = '#BAE6FD';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Racing stripe + cockpit windshield
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(-4, -24, 8, 42);
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(-14, -14, 28, 16, 6);
      ctx.fill();

      // Spoiler & turbo boosters
      ctx.fillStyle = '#1D4ED8';
      ctx.fillRect(-26, 14, 52, 7);
      ctx.fillStyle = turboGlow > 0 ? '#FDE047' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(-12, 22, 4 + turboGlow * 3, 0, Math.PI * 2);
      ctx.arc(12, 22, 4 + turboGlow * 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    if (!running) {
      drawStaticBackdrop(0);
      drawKart(1, 0, 0);
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') moveLane(-1);
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') moveLane(1);
    };
    window.addEventListener('keydown', onKey);

    let raf = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let scroll = 0;
    let curScore = 0;
    let curCombo = 0;
    let turboFlash = 0;
    let spawnTimer = 0;
    const entities: Array<{ lane: number; z: number; kind: 'ring' | 'cone' }> = [];
    const particles: Array<{ x: number; y: number; vx: number; vy: number; life: number; color: string }> = [];

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      elapsed += dt;
      scroll += dt * (6 + elapsed * 0.14);
      turboFlash = Math.max(0, turboFlash - dt * 2.5);
      setTimeLeft(Math.max(0, Math.ceil(30 - elapsed)));

      spawnTimer += dt;
      if (spawnTimer > 0.56) {
        spawnTimer = 0;
        entities.push({
          lane: Math.floor(Math.random() * 3),
          z: 0.02,
          kind: Math.random() < 0.65 ? 'ring' : 'cone',
        });
      }

      const w = canvas.width;
      const h = canvas.height;
      const horizonY = h * 0.34;
      const topHalf = 46;
      const botHalf = w * 0.44;

      drawStaticBackdrop(scroll);

      // Smooth lane interpolation
      const diff = laneRef.current - visualLaneRef.current;
      visualLaneRef.current += diff * Math.min(1, dt * 14);

      const speed = 0.52 + elapsed * 0.012;
      entities.sort((a, b) => a.z - b.z);
      for (let i = entities.length - 1; i >= 0; i--) {
        const ent = entities[i];
        ent.z += speed * dt;
        const p = ent.z * ent.z;
        const y = horizonY + p * (h - horizonY);
        const halfRoad = topHalf + p * (botHalf - topHalf);
        const cx = w / 2 + (ent.lane - 1) * (halfRoad * 0.62);
        const scale = 0.25 + p * 1.15;

        if (ent.kind === 'ring') {
          ctx.save();
          ctx.shadowColor = '#FBBF24';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(cx, y - 10 * scale, 16 * scale, 0, Math.PI * 2);
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = Math.max(2, 5 * scale);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, y - 10 * scale, 10 * scale, 0, Math.PI * 2);
          ctx.strokeStyle = '#FEF08A';
          ctx.lineWidth = Math.max(1, 2 * scale);
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillStyle = '#EF4444';
          ctx.beginPath();
          ctx.moveTo(cx, y - 24 * scale);
          ctx.lineTo(cx - 16 * scale, y + 6 * scale);
          ctx.lineTo(cx + 16 * scale, y + 6 * scale);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(cx - 8 * scale, y - 9 * scale, 16 * scale, 5 * scale);
        }

        if (ent.z >= 0.86 && ent.z <= 1.04 && Math.abs(ent.lane - visualLaneRef.current) < 0.45) {
          if (ent.kind === 'ring') {
            curCombo += 1;
            curScore += 25 + Math.min(25, curCombo * 5);
            turboFlash = 1;
            for (let k = 0; k < 12; k++) {
              particles.push({
                x: cx,
                y: y - 12,
                vx: (Math.random() - 0.5) * 180,
                vy: -Math.random() * 140 - 30,
                life: 0.6,
                color: k % 2 === 0 ? '#FDE047' : '#38BDF8',
              });
            }
          } else {
            curCombo = 0;
            curScore = Math.max(0, curScore - 15);
            for (let k = 0; k < 10; k++) {
              particles.push({
                x: cx,
                y: y - 8,
                vx: (Math.random() - 0.5) * 150,
                vy: -Math.random() * 100,
                life: 0.5,
                color: '#F87171',
              });
            }
          }
          setScore(curScore);
          setCombo(curCombo);
          entities.splice(i, 1);
          continue;
        }
        if (ent.z > 1.15) entities.splice(i, 1);
      }

      drawKart(visualLaneRef.current, diff, turboFlash);

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, pt.life * 1.6);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (elapsed >= 30) {
        setRunning(false);
        setFinished(true);
        onSaveScore(curScore);
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [running]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-4">
          <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">Score: {score}</span>
          {combo > 1 && <span className="font-mono text-xs font-bold text-amber-500">Combo ×{combo}</span>}
        </div>
        <span className="font-mono font-semibold text-[#1D4ED8] dark:text-sky-300 tabular-nums">Time: {timeLeft}s</span>
      </div>
      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          width={480}
          height={310}
          className="rounded-2xl border-2 border-sky-400/40 w-full max-w-[480px] bg-[#071330] shadow-xl"
        />
      </div>
      <div className="flex items-center justify-center gap-3">
        {!running ? (
          <button
            type="button"
            onClick={() => {
              laneRef.current = 1;
              visualLaneRef.current = 1;
              setScore(0);
              setCombo(0);
              setTimeLeft(30);
              setFinished(false);
              setRunning(true);
            }}
            className="px-6 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-bold min-h-[46px]"
          >
            {finished ? 'Race Again (Score Saved!)' : 'Start 30s Turbo Kart Sprint'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => moveLane(-1)}
              className="px-6 py-3 rounded-xl byb-glossy-btn text-white text-sm font-bold min-h-[48px]"
            >
              ← Steer Left
            </button>
            <button
              type="button"
              onClick={() => moveLane(1)}
              className="px-6 py-3 rounded-xl byb-glossy-btn text-white text-sm font-bold min-h-[48px]"
            >
              Steer Right →
            </button>
          </>
        )}
      </div>
      <p className="text-xs text-center text-slate-500 dark:text-blue-200/80">
        Chain golden energy rings (+25 & combo turbo boost) and dodge red cones (-15). Use Arrow keys, A/D, or touch buttons.
      </p>
    </div>
  );
};

const PatternPulseGame: React.FC<{ onSaveScore: (score: number) => void }> = ({ onSaveScore }) => {
  const PADS = [
    { id: 0, label: 'Cobalt', color: 'bg-blue-600', active: 'bg-blue-400', freq: 330 },
    { id: 1, label: 'Emerald', color: 'bg-emerald-600', active: 'bg-emerald-400', freq: 440 },
    { id: 2, label: 'Amber', color: 'bg-amber-500', active: 'bg-amber-300', freq: 523 },
    { id: 3, label: 'Plum', color: 'bg-violet-600', active: 'bg-violet-400', freq: 659 },
  ];
  const [sequence, setSequence] = useState<number[]>([]);
  const [userIdx, setUserIdx] = useState(0);
  const [litPad, setLitPad] = useState<number | null>(null);
  const [playingSeq, setPlayingSeq] = useState(false);
  const [coopMode, setCoopMode] = useState(false);
  const [message, setMessage] = useState('Press Start to watch the color-tone pattern.');

  const playTone = (freq: number) => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {
      // silent fallback
    }
  };

  const playSequence = async (seq: number[]) => {
    setPlayingSeq(true);
    setMessage('Watch closely...');
    for (const padId of seq) {
      setLitPad(padId);
      playTone(PADS[padId].freq);
      await new Promise((r) => setTimeout(r, 420));
      setLitPad(null);
      await new Promise((r) => setTimeout(r, 180));
    }
    setPlayingSeq(false);
    setMessage(coopMode ? `Player ${seq.length % 2 === 1 ? '1' : '2'}’s turn! Repeat ${seq.length} beats.` : `Your turn! Repeat ${seq.length} beats.`);
  };

  const startRound = () => {
    const first = [Math.floor(Math.random() * 4)];
    setSequence(first);
    setUserIdx(0);
    playSequence(first);
  };

  const pressPad = (id: number) => {
    if (playingSeq || sequence.length === 0) return;
    playTone(PADS[id].freq);
    setLitPad(id);
    setTimeout(() => setLitPad(null), 160);
    if (sequence[userIdx] === id) {
      if (userIdx + 1 === sequence.length) {
        const nextSeq = [...sequence, Math.floor(Math.random() * 4)];
        setSequence(nextSeq);
        setUserIdx(0);
        setMessage(`Great rhythm! Level ${nextSeq.length} coming up...`);
        setTimeout(() => playSequence(nextSeq), 650);
      } else {
        setUserIdx(userIdx + 1);
      }
    } else {
      const finalScore = (sequence.length - 1) * 40;
      setMessage(`Pattern complete! You reached Level ${sequence.length - 1} (${finalScore} pts saved).`);
      if (finalScore > 0) onSaveScore(finalScore);
      setSequence([]);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{message}</span>
        <label className="text-xs flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={coopMode} onChange={(e) => setCoopMode(e.target.checked)} />
          2-Player Co-op Turns
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 max-w-[320px] mx-auto">
        {PADS.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={playingSeq}
            onClick={() => pressPad(p.id)}
            className={`h-24 rounded-2xl text-white font-semibold text-sm transition-transform active:scale-95 ${
              litPad === p.id ? `${p.active} ring-4 ring-white` : p.color
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="text-center">
        <button
          type="button"
          onClick={startRound}
          className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]"
        >
          {sequence.length > 0 ? `Restart (Level ${sequence.length})` : 'Start Pattern Pulse'}
        </button>
      </div>
    </div>
  );
};

const CircuitGridGame: React.FC<{ onSaveScore: (score: number) => void }> = ({ onSaveScore }) => {
  const LEVELS = [
    // Guaranteed solvable by pressing specific seed cells from an all-lit board
    [5, 6, 9, 10],
    [0, 3, 12, 15, 5],
    [1, 4, 7, 10, 14],
  ];
  const buildBoard = (seedClicks: number[]) => {
    const b = Array(16).fill(true);
    const apply = (arr: boolean[], idx: number) => {
      const r = Math.floor(idx / 4);
      const c = idx % 4;
      for (const [dr, dc] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < 4 && nc >= 0 && nc < 4) arr[nr * 4 + nc] = !arr[nr * 4 + nc];
      }
    };
    seedClicks.forEach((i) => apply(b, i));
    return b;
  };

  const [level, setLevel] = useState(0);
  const [board, setBoard] = useState<boolean[]>(() => buildBoard(LEVELS[0]));
  const [moves, setMoves] = useState(0);
  const [solved, setSolved] = useState(false);

  const loadLevel = (idx: number) => {
    setLevel(idx);
    setBoard(buildBoard(LEVELS[idx]));
    setMoves(0);
    setSolved(false);
  };

  const toggleCell = (idx: number) => {
    if (solved) return;
    const next = [...board];
    const r = Math.floor(idx / 4);
    const c = idx % 4;
    for (const [dr, dc] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 4 && nc >= 0 && nc < 4) next[nr * 4 + nc] = !next[nr * 4 + nc];
    }
    const nextMoves = moves + 1;
    setBoard(next);
    setMoves(nextMoves);
    if (next.every(Boolean)) {
      setSolved(true);
      onSaveScore(Math.max(60, 220 - nextMoves * 10));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">Goal: Power all 16 solar tiles</span>
        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">Moves: {moves}</span>
      </div>
      <div className="grid grid-cols-4 gap-2 max-w-[260px] mx-auto">
        {board.map((lit, i) => (
          <button
            key={i}
            type="button"
            onClick={() => toggleCell(i)}
            className={`h-14 rounded-xl border-2 font-mono text-xs font-bold transition-colors ${
              lit
                ? 'bg-emerald-500 border-emerald-300 text-white'
                : 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'
            }`}
          >
            {lit ? 'ON' : 'OFF'}
          </button>
        ))}
      </div>
      {solved && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs text-center font-medium">
          Grid powered in {moves} moves! Score saved to your Arcade log.
        </div>
      )}
      <div className="flex justify-center gap-2">
        {LEVELS.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => loadLevel(i)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium min-h-[40px] ${
              level === i ? 'bg-[#1D4ED8] text-white' : 'border border-slate-300 dark:border-slate-700'
            }`}
          >
            Circuit {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
};

const MathWordRocketGame: React.FC<{ onSaveScore: (score: number) => void }> = ({ onSaveScore }) => {
  const QUESTIONS = [
    { q: 'Which fraction is equivalent to 3/4?', options: ['6/8', '4/6', '5/9'], answer: '6/8' },
    { q: 'What does "collaborate" mean?', options: ['Work together kindly', 'Argue louder', 'Work alone'], answer: 'Work together kindly' },
    { q: '7 × 8 = ?', options: ['54', '56', '64'], answer: '56' },
    { q: 'Which shape makes bridge trusses extra strong?', options: ['Triangles', 'Open circles', 'Single flat strip'], answer: 'Triangles' },
    { q: 'If a story is told by "I", what point of view is it?', options: ['First person', 'Third person', 'Future tense'], answer: 'First person' },
    { q: '144 ÷ 12 = ?', options: ['11', '12', '14'], answer: '12' },
  ];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const stars = Array.from({ length: 48 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      s: Math.random() * 2 + 0.8,
      v: Math.random() * 55 + 25,
    }));
    let raf = 0;
    let last = performance.now();
    const targetProgress = (done ? QUESTIONS.length : idx) / QUESTIONS.length;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = canvas.width;
      const h = canvas.height;

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#050D24');
      bg.addColorStop(0.6, '#0E2456');
      bg.addColorStop(1, '#1E1B4B');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Twinkling moving stars
      for (const st of stars) {
        st.x -= st.v * dt;
        if (st.x < 0) {
          st.x = w;
          st.y = Math.random() * h;
        }
        ctx.fillStyle = `rgba(224, 242, 254, ${0.4 + st.s * 0.25})`;
        ctx.fillRect(st.x, st.y, st.s, st.s);
      }

      // Orbit planet on right
      const planetGrad = ctx.createRadialGradient(w - 58, 42, 6, w - 58, 42, 34);
      planetGrad.addColorStop(0, '#7DD3FC');
      planetGrad.addColorStop(1, '#1D4ED8');
      ctx.fillStyle = planetGrad;
      ctx.beginPath();
      ctx.arc(w - 58, 42, 26, 0, Math.PI * 2);
      ctx.fill();

      // Rocket flying left-to-right toward orbit
      const rx = 56 + targetProgress * (w - 150);
      const ry = h * 0.56 + Math.sin(now * 0.005) * 6;

      // Plasma thruster flame
      const flameLen = 20 + Math.sin(now * 0.03) * 7;
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(rx - 22, ry - 8);
      ctx.lineTo(rx - 22 - flameLen, ry);
      ctx.lineTo(rx - 22, ry + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(rx - 22, ry - 4);
      ctx.lineTo(rx - 22 - flameLen * 0.65, ry);
      ctx.lineTo(rx - 22, ry + 4);
      ctx.closePath();
      ctx.fill();

      // Rocket hull
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(rx + 28, ry);
      ctx.quadraticCurveTo(rx + 12, ry - 15, rx - 22, ry - 12);
      ctx.lineTo(rx - 22, ry + 12);
      ctx.quadraticCurveTo(rx + 12, ry + 15, rx + 28, ry);
      ctx.fill();

      // Cobalt fins & porthole
      ctx.fillStyle = '#2563EB';
      ctx.beginPath();
      ctx.moveTo(rx - 12, ry - 11);
      ctx.lineTo(rx - 24, ry - 22);
      ctx.lineTo(rx - 22, ry - 10);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(rx - 12, ry + 11);
      ctx.lineTo(rx - 24, ry + 22);
      ctx.lineTo(rx - 22, ry + 10);
      ctx.fill();

      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(rx + 2, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 2;
      ctx.stroke();

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [idx, done]);

  const pick = (opt: string) => {
    const correct = opt === QUESTIONS[idx].answer;
    const nextScore = correct ? score + 35 : score + 10;
    setScore(nextScore);
    setFeedback(correct ? 'Boost ignited! Spot on.' : `Good try — the answer is "${QUESTIONS[idx].answer}". Keep climbing!`);
    setTimeout(() => {
      setFeedback(null);
      if (idx + 1 >= QUESTIONS.length) {
        setDone(true);
        onSaveScore(nextScore);
      } else {
        setIdx(idx + 1);
      }
    }, 850);
  };

  return (
    <div className="space-y-4 max-w-lg mx-auto">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-blue-200">
        <span>Stage {Math.min(idx + 1, QUESTIONS.length)} of {QUESTIONS.length}</span>
        <span className="font-mono font-bold text-slate-900 dark:text-white">Altitude Score: {score}</span>
      </div>
      <canvas
        ref={canvasRef}
        width={460}
        height={155}
        className="w-full rounded-2xl border border-sky-400/35 shadow-lg bg-[#050D24]"
      />
      {done ? (
        <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-400/30 text-center space-y-3">
          <div className="font-display text-lg font-bold text-emerald-900 dark:text-emerald-200">
            Rocket Reached Orbit! ({score} pts saved)
          </div>
          <button
            type="button"
            onClick={() => {
              setIdx(0);
              setScore(0);
              setDone(false);
            }}
            className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold min-h-[42px]"
          >
            Launch Another Mission
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-base font-bold text-slate-900 dark:text-white">{QUESTIONS[idx].q}</p>
          <div className="grid grid-cols-1 gap-2">
            {QUESTIONS[idx].options.map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={Boolean(feedback)}
                onClick={() => pick(opt)}
                className="w-full text-left px-4 py-3 rounded-xl border border-slate-200 dark:border-sky-400/30 bg-white dark:bg-[#081738] hover:border-sky-400 text-sm font-semibold min-h-[46px]"
              >
                {opt}
              </button>
            ))}
          </div>
          {feedback && <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">{feedback}</p>}
        </div>
      )}
    </div>
  );
};

type ArcadeGameKey =
  | 'portal-hopper'
  | 'voxel-fort'
  | 'kart-dash'
  | 'logic-circuit'
  | 'rocket-coop'
  | 'pattern-pulse';

export const DigitalArcadeView: React.FC<{ user: AuthUser; onRefreshDashboard?: () => void }> = ({
  user,
  onRefreshDashboard,
}) => {
  const [activeGame, setActiveGame] = useState<ArcadeGameKey>('portal-hopper');
  const [muted, setMuted] = useState(false);
  const [scores, setScores] = useState<Array<{ id: string; game_title: string; score: number; completed_at: string }>>([]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);

  const loadArcade = () => {
    apiFetch<{ myScores: Array<{ id: string; game_title: string; score: number; completed_at: string }> }>('/api/arcade')
      .then((res) => setScores(res.myScores))
      .catch(() => {});
  };

  useEffect(() => {
    loadArcade();
  }, []);

  const recordScore = async (gameKey: ArcadeGameKey, score: number) => {
    if (user.role !== 'student' && user.role !== 'guest') return;
    try {
      const res = await apiFetch<{ ok: boolean; newlyUnlockedBadges?: string[] }>('/api/arcade/score', {
        method: 'POST',
        body: JSON.stringify({ gameKey, score }),
      });
      const badgeNote =
        res.newlyUnlockedBadges && res.newlyUnlockedBadges.length > 0
          ? ` Badge unlocked: ${res.newlyUnlockedBadges.join(', ')}!`
          : '';
      setSavedNotice(`Saved ${score} pts + 3 creative credits to your profile.${badgeNote}`);
      loadArcade();
      onRefreshDashboard?.();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save arcade score.');
    }
  };

  const GAME_TABS: Array<{ key: ArcadeGameKey; title: string; subtitle: string; gradient: string }> = [
    {
      key: 'portal-hopper',
      title: 'Portal Chamber Hopper',
      subtitle: 'Blue/Orange Physics',
      gradient: 'from-sky-500 to-blue-700',
    },
    {
      key: 'voxel-fort',
      title: 'Voxel Fort Rush',
      subtitle: 'Build & Shield Waves',
      gradient: 'from-emerald-600 to-teal-700',
    },
    {
      key: 'kart-dash',
      title: 'Turbo Kart Quest',
      subtitle: '3D Horizon Sprint',
      gradient: 'from-amber-500 to-orange-600',
    },
    {
      key: 'logic-circuit',
      title: 'Solar Circuit Grid',
      subtitle: 'STEM Logic Puzzle',
      gradient: 'from-cyan-600 to-indigo-700',
    },
    {
      key: 'rocket-coop',
      title: 'Mind Rocket Quest',
      subtitle: 'Math & Word Flight',
      gradient: 'from-violet-600 to-purple-800',
    },
    {
      key: 'pattern-pulse',
      title: 'Pattern Pulse Studio',
      subtitle: 'Co-Op Rhythm Match',
      gradient: 'from-pink-500 to-rose-700',
    },
  ];

  const activeMeta = GAME_TABS.find((g) => g.key === activeGame) || GAME_TABS[0];

  const bootCartridge = (gameKey: ArcadeGameKey) => {
    setActiveGame(gameKey);
    setSavedNotice(null);
    terminalRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-6">
      <div className="relative rounded-3xl overflow-hidden border border-slate-200 dark:border-sky-400/30 bg-[#081738] shadow-xl">
        <img
          src={ARCADE_BANNER_IMG}
          alt="School Virtual Arcade Console Lounge"
          className="w-full h-44 object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#061128]/95 via-[#0B1E47]/75 to-transparent p-6 flex flex-col justify-end">
          <p className="text-xs text-sky-300 font-semibold">
            Virtual Arcade Console Terminal · 6 Playable Video Games + School-Approved Google Play Hub · Zero Ads or Gambling
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
            Digital Arcade & Virtual Game Terminal
          </h1>
        </div>
      </div>

      {/* 6 Playable Video Game Cartridge Selector Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {GAME_TABS.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => {
              setActiveGame(g.key);
              setSavedNotice(null);
            }}
            className={`text-left p-3.5 rounded-2xl bg-gradient-to-br ${g.gradient} text-white transition-all min-h-[76px] shadow-md ${
              activeGame === g.key ? 'ring-2 ring-white scale-[1.02]' : 'opacity-85 hover:opacity-100'
            }`}
          >
            <div className="font-display text-xs sm:text-sm font-extrabold leading-tight">{g.title}</div>
            <div className="text-[11px] text-white/90 mt-1">{g.subtitle} →</div>
          </button>
        ))}
      </div>

      {savedNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          {savedNotice}
        </div>
      )}

      <div ref={terminalRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8">
          <VirtualArcadeTerminalFrame
            activeTitle={activeMeta.title}
            activeCartridgeKey={activeGame}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
          >
            {activeGame === 'portal-hopper' && (
              <PortalChamberHopperGame muted={muted} onSaveScore={(s) => recordScore('portal-hopper', s)} />
            )}
            {activeGame === 'voxel-fort' && (
              <VoxelFortRushGame muted={muted} onSaveScore={(s) => recordScore('voxel-fort', s)} />
            )}
            {activeGame === 'kart-dash' && <KartDashGame onSaveScore={(s) => recordScore('kart-dash', s)} />}
            {activeGame === 'pattern-pulse' && (
              <PatternPulseGame onSaveScore={(s) => recordScore('pattern-pulse', s)} />
            )}
            {activeGame === 'logic-circuit' && (
              <CircuitGridGame onSaveScore={(s) => recordScore('logic-circuit', s)} />
            )}
            {activeGame === 'rocket-coop' && (
              <MathWordRocketGame onSaveScore={(s) => recordScore('rocket-coop', s)} />
            )}
          </VirtualArcadeTerminalFrame>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Gamepad2 className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300" />
            <span>Your Real Arcade Scores</span>
          </div>
          {scores.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-blue-200/80">
              Complete any game round inside the Virtual Arcade Terminal to earn +3 World Credits and save your personal bests!
            </p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {scores.map((sc) => (
                <div
                  key={sc.id}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{sc.game_title}</div>
                    <div className="text-slate-500 dark:text-blue-200/75">{sc.completed_at.slice(0, 10)}</div>
                  </div>
                  <div className="font-mono font-bold text-[#1D4ED8] dark:text-sky-300 tabular-nums">
                    {sc.score} pts
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* School-Approved Google Play Educational Apps & Terminal Cartridge Launcher */}
      <GooglePlayArcadeHub onBootCartridge={bootCartridge} />
    </div>
  );
};

/* ============================================================================
 * 5. FRIENDS, BESTIE ACCOUNTABILITY & ACHIEVEMENTS / WEEKLY CREATIVE UNLOCKS
 * ========================================================================== */
const WEEKLY_UNLOCK_CHOICES = [
  { key: 'sky-observatory-dome', title: 'Sky Observatory Dome', desc: 'Stargazing roof theme for your Creative Worlds.' },
  { key: 'neon-bowling-set', title: 'Glowing Bowling Pins', desc: 'Interactive lanes & colorful pins for your Arcade World.' },
  { key: 'acoustic-synth-kit', title: 'Acoustic & Synth Kit', desc: 'New musical studio gear for your Bedroom or Studio.' },
  { key: 'botanical-greenhouse', title: 'Botanical Greenhouse Pack', desc: 'Sunlit ferns & garden planters for your Treehouse.' },
];

const BESTIE_GOAL_TEMPLATES: Array<{ title: string; goalType: BestieSharedGoal['goalType'] }> = [
  { title: 'Review homework planner together before 4 PM', goalType: 'study' },
  { title: 'Give 3 genuine compliments to classmates this week', goalType: 'kindness' },
  { title: 'Build a linked Blue & Orange Portal courtyard together', goalType: 'creative' },
  { title: 'Check into every class period on time for 5 days', goalType: 'habit' },
];

export const FriendsAndBestieView: React.FC<{
  mode: 'friends' | 'bestie-accountability' | 'achievements';
  user: AuthUser;
  dashboardAchievements: AchievementItem[];
  onRefreshDashboard: () => void;
  onNavigate: (sec: AppSection) => void;
  onVisitFriendRoom?: (friendStudentId: string) => void;
  onOpenSafetyReport: () => void;
}> = ({ mode, user, dashboardAchievements, onRefreshDashboard, onNavigate, onVisitFriendRoom, onOpenSafetyReport }) => {
  const [friends, setFriends] = useState<FriendConnection[]>([]);
  const [peers, setPeers] = useState<Array<{ id: string; display_name: string; grade: string }>>([]);
  const [goals, setGoals] = useState<BestieSharedGoal[]>([]);
  const [goalFilter, setGoalFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalType, setGoalType] = useState<BestieSharedGoal['goalType']>('kindness');
  const [partnerId, setPartnerId] = useState('');
  const [encourageMap, setEncourageMap] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const loadSocial = () => {
    if (user.role !== 'student' && user.role !== 'guest') return;
    apiFetch<{
      friends: FriendConnection[];
      schoolPeers: Array<{ id: string; display_name: string; grade: string }>;
      sharedGoals: BestieSharedGoal[];
    }>('/api/friends')
      .then((res) => {
        setFriends(res.friends);
        setPeers(res.schoolPeers);
        setGoals(res.sharedGoals);
        if (!partnerId && res.friends[0]) setPartnerId(res.friends[0].friendStudentId);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadSocial();
  }, [user.id]);

  const updateFriend = async (friendStudentId: string, action: 'approve' | 'block' | 'request') => {
    try {
      await apiFetch('/api/friends/status', {
        method: 'POST',
        body: JSON.stringify({ friendStudentId, action }),
      });
      setNotice(
        action === 'approve'
          ? 'Classmate approved! You can now visit each other’s Digital Bedrooms and Creative Worlds.'
          : action === 'block'
          ? 'Friend connection blocked and room access paused.'
          : 'Friend request sent.'
      );
      loadSocial();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update friend preference.');
    }
  };

  const toggleFriendPermission = async (
    f: FriendConnection,
    key: keyof FriendConnection['permissions']
  ) => {
    const nextPerms = { ...f.permissions, [key]: !f.permissions[key] };
    try {
      await apiFetch(`/api/friends/${f.friendStudentId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify(nextPerms),
      });
      setFriends((prev) =>
        prev.map((item) =>
          item.friendStudentId === f.friendStudentId ? { ...item, permissions: nextPerms } : item
        )
      );
      setNotice(`Updated permissions for ${f.friendName || 'Bestie'}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update friend permissions.');
    }
  };

  const createGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    try {
      await apiFetch('/api/bestie-goals', {
        method: 'POST',
        body: JSON.stringify({ title: goalTitle.trim(), goalType, partnerId: partnerId || null }),
      });
      setGoalTitle('');
      setNotice('Voluntary Bestie Accountability goal created!');
      loadSocial();
      onRefreshDashboard();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to create Bestie goal.');
    }
  };

  const toggleGoalStatus = async (goal: BestieSharedGoal) => {
    const nextStatus = goal.status === 'completed' ? 'active' : 'completed';
    try {
      await apiFetch(`/api/bestie-goals/${goal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(
        nextStatus === 'completed'
          ? `Celebration! "${goal.title}" marked complete.`
          : `"${goal.title}" reopened as active.`
      );
      loadSocial();
      onRefreshDashboard();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update goal status.');
    }
  };

  const sendEncouragement = async (goalId: string) => {
    const msg = encourageMap[goalId]?.trim();
    if (!msg) return;
    try {
      await apiFetch(`/api/bestie-goals/${goalId}/encourage`, {
        method: 'POST',
        body: JSON.stringify({ message: msg }),
      });
      setEncourageMap((prev) => ({ ...prev, [goalId]: '' }));
      setNotice('Encouragement note shared with your bestie.');
      loadSocial();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to send encouragement note.');
    }
  };

  const claimUnlock = async (item: (typeof WEEKLY_UNLOCK_CHOICES)[number]) => {
    try {
      await apiFetch('/api/achievements/unlock', {
        method: 'POST',
        body: JSON.stringify({ unlockKey: item.key, title: item.title, description: item.desc }),
      });
      setNotice(`Unlocked "${item.title}"! Your earned creative items are permanently yours.`);
      onRefreshDashboard();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to claim weekly creative unlock.');
    }
  };

  if (mode === 'achievements') {
    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center shadow-lg shrink-0">
              <Trophy className="w-9 h-9 text-white" />
            </div>
            <div>
              <p className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                Rewards · Earned Worlds & Badges Are Permanently Yours
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                Earn Rewards for Being Your Best!
              </h1>
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/30 text-right shrink-0">
            <div className="text-[11px] text-slate-500 dark:text-blue-200">Available Credits</div>
            <div className="font-mono text-xl font-bold text-[#1D4ED8] dark:text-sky-300 tabular-nums">
              {user.weeklyCredits ?? 0} pts
            </div>
          </div>
        </div>

        {notice && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-sm text-emerald-800 dark:text-emerald-200">
            {notice}
          </div>
        )}

        <GamificationBadgeVault onEquipChanged={onRefreshDashboard} />

        <div className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Claim Your Weekly Creative Unlocks
            </h2>
            <p className="text-xs text-slate-500 dark:text-blue-200/80 mt-0.5">
              Celebrate real learning effort, broken loops, and kind friendships with permanent creative world packs.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {WEEKLY_UNLOCK_CHOICES.map((u) => {
              const owned = dashboardAchievements.some((a) => a.creativeUnlockKey === u.key);
              return (
                <div
                  key={u.key}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/25 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5 text-amber-500 dark:text-amber-300" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{u.title}</div>
                      <div className="text-xs text-slate-500 dark:text-blue-200/75 mt-0.5">{u.desc}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={owned}
                    onClick={() => claimUnlock(u)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 min-h-[40px] ${
                      owned
                        ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30'
                        : 'byb-glossy-btn text-white'
                    }`}
                  >
                    {owned ? 'Claimed' : 'Claim'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {dashboardAchievements.map((a) => (
            <div
              key={a.id}
              className="bg-white dark:bg-[#0B1E47] rounded-2xl border border-slate-200 dark:border-sky-400/25 p-5 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-sky-300">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span>
                  {a.category.replace('_', ' ')} · {a.weekLabel}
                </span>
              </div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{a.title}</h3>
              <p className="text-sm text-slate-600 dark:text-blue-200/85">{a.description}</p>
              <div className="text-xs font-mono text-slate-400 pt-1">Earned {a.earnedAt.slice(0, 10)}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'bestie-accountability') {
    const filteredGoals = goals.filter((g) => goalFilter === 'all' || g.status === goalFilter);
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500">
              Help Each Other Become Better Without Tearing Each Other Down · Zero Public Rankings or Shaming
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Bestie Accountability</h1>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
            {(
              [
                ['all', `All (${goals.length})`],
                ['active', `Active (${goals.filter((g) => g.status === 'active').length})`],
                ['completed', `Completed (${goals.filter((g) => g.status === 'completed').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setGoalFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[34px] ${
                  goalFilter === key
                    ? 'byb-glossy-btn text-white'
                    : 'text-slate-600 dark:text-blue-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={createGoal}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 h-fit"
          >
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Start a Shared Goal</h2>
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">Quick-Pick Goal Ideas</div>
              <div className="flex flex-wrap gap-1.5">
                {BESTIE_GOAL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.title}
                    type="button"
                    onClick={() => {
                      setGoalTitle(tpl.title);
                      setGoalType(tpl.goalType);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[11px] text-slate-700 dark:text-slate-200 text-left"
                  >
                    + {tpl.title}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Goal Title</label>
              <input
                type="text"
                required
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                placeholder="e.g., Check homework planner together before 4 PM"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[44px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Goal Category</label>
                <select
                  value={goalType}
                  onChange={(e) => setGoalType(e.target.value as BestieSharedGoal['goalType'])}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[44px]"
                >
                  <option value="study">Study Habit</option>
                  <option value="kindness">Kindness Action</option>
                  <option value="creative">Creative Project</option>
                  <option value="habit">Daily Routine</option>
                  <option value="teamwork">Teamwork</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Approved Bestie</label>
                <select
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[44px]"
                >
                  <option value="">Personal Solo Goal</option>
                  {friends
                    .filter((f) => f.status === 'approved')
                    .map((f) => (
                      <option key={f.friendStudentId} value={f.friendStudentId}>
                        {f.friendName || 'Bestie'}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] min-h-[44px]"
            >
              Create Voluntary Shared Goal
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {filteredGoals.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {goalFilter === 'completed'
                    ? 'No completed Bestie goals yet — mark an active goal complete when you hit your milestone!'
                    : 'No Bestie goals here yet. Pick an idea on the left to start one!'}
                </p>
                {goalFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setGoalFilter('all')}
                    className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold"
                  >
                    Show All Goals ({goals.length})
                  </button>
                )}
              </div>
            ) : (
              filteredGoals.map((g) => (
                <div
                  key={g.id}
                  className={`rounded-2xl border p-5 space-y-3 ${
                    g.status === 'completed'
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500 capitalize">
                        {g.goalType} · {g.status} · {g.creatorName || 'Student'}
                        {g.partnerName ? ` + ${g.partnerName}` : ''}
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mt-0.5">{g.title}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleGoalStatus(g)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 min-h-[34px] ${
                        g.status === 'completed'
                          ? 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {g.status === 'completed' ? 'Reopen' : 'Mark Complete'}
                    </button>
                  </div>

                  {g.encouragements.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {g.encouragements.map((enc, idx) => (
                        <div key={idx} className="text-xs bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-lg">
                          <span className="font-semibold text-slate-900 dark:text-white">{enc.fromName || 'Bestie'}:</span>{' '}
                          <span className="text-slate-700 dark:text-slate-300">{enc.message}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={encourageMap[g.id] || ''}
                      onChange={(e) => setEncourageMap((prev) => ({ ...prev, [g.id]: e.target.value }))}
                      placeholder="Send a kind, specific encouragement note..."
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[40px]"
                    />
                    <button
                      type="button"
                      onClick={() => sendEncouragement(g.id)}
                      className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium min-h-[40px]"
                    >
                      Encourage
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // Friends & Community mode
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">
            Approved Same-School Friends · Guardian-Respecting Permissions · Safe Social Spaces
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Friends & Community</h1>
        </div>
        <button
          type="button"
          onClick={onOpenSafetyReport}
          className="px-3.5 py-2 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
        >
          <ShieldAlert className="w-4 h-4" /> Report Unkind Behavior
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2 text-base font-display font-bold text-slate-900 dark:text-white">
            <Users className="w-4 h-4 text-[#1D4ED8]" />
            <span>Your Connections</span>
          </div>
          {friends.length === 0 ? (
            <p className="text-sm text-slate-500">No friend connections yet.</p>
          ) : (
            <div className="space-y-3">
              {friends.map((f) => (
                <div
                  key={f.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white">
                        {f.friendName || 'Bestie'} · {f.friendGrade || 'Student'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 capitalize">
                        Status: {f.status} · Click any permission below to toggle access
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {f.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() =>
                            onVisitFriendRoom
                              ? onVisitFriendRoom(f.friendStudentId)
                              : onNavigate('digital-bedroom')
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold min-h-[36px]"
                        >
                          Visit {f.friendName ? `${f.friendName.split(' ')[0]}’s` : 'Bestie’s'} Room
                        </button>
                      )}
                      {f.status !== 'blocked' ? (
                        <button
                          type="button"
                          onClick={() => updateFriend(f.friendStudentId, 'block')}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 dark:text-red-400 text-xs font-medium min-h-[36px]"
                        >
                          Block
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => updateFriend(f.friendStudentId, 'approve')}
                          className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium min-h-[36px]"
                        >
                          Re-Approve
                        </button>
                      )}
                    </div>
                  </div>
                  {f.status === 'approved' && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {(
                        [
                          ['allowRoomVisit', 'Room Visits'],
                          ['allowWorldVisit', 'World Visits'],
                          ['allowCoopGames', 'Co-op Games'],
                          ['allowSharedGoals', 'Shared Goals'],
                        ] as const
                      ).map(([permKey, permLabel]) => {
                        const enabled = f.permissions[permKey];
                        return (
                          <button
                            key={permKey}
                            type="button"
                            onClick={() => toggleFriendPermission(f, permKey)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                              enabled
                                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-[#1D4ED8] dark:text-sky-300'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {permLabel}: {enabled ? 'On' : 'Off'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Same-School Directory ({user.schoolName})
          </h2>
          <p className="text-xs text-slate-500">
            Cross-school stranger contact is blocked automatically. You can only connect with students at your own
            fictional school.
          </p>
          <div className="space-y-2.5">
            {peers.map((p) => {
              const existing = friends.find((f) => f.friendStudentId === p.id);
              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{p.display_name}</div>
                    <div className="text-xs text-slate-500">{p.grade || 'Classmate'}</div>
                  </div>
                  {existing?.status === 'approved' ? (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateFriend(p.id, 'approve')}
                      className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium min-h-[36px]"
                    >
                      Connect
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
