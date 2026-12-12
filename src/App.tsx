import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  Compass,
  FileText,
  Gamepad2,
  Globe,
  GraduationCap,
  HeartHandshake,
  Home,
  LayoutGrid,
  Library,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Presentation,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  TrendingUp,
  Tv,
  UserCheck,
  UserCircle2,
  Users,
  Volume2,
  VolumeX,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken, setUnauthorizedHandler } from './client/api';
import { isSfxEnabled, playUiTone, setSfxEnabled } from './client/interactionFx';
import { AuthGate } from './client/components/AuthGate';
import type { StudentDashboardData } from './client/components/StudentViews';
import type { SearchableNavItem } from './client/components/SmartSearchModal';
import type { AccessibilityPrefs, AppAdminConfig, AppSection, AuthUser, SmartSearchResult } from './shared/types';

// Code-split heavy portal, library, and Three.js 3D view modules so initial load is fast and responsive
const AgendaAndTimetableView = lazy(() =>
  import('./client/components/StudentViews').then((m) => ({ default: m.AgendaAndTimetableView }))
);
const AssignmentsHomeworkView = lazy(() =>
  import('./client/components/StudentViews').then((m) => ({ default: m.AssignmentsHomeworkView }))
);
const ClassesView = lazy(() =>
  import('./client/components/StudentViews').then((m) => ({ default: m.ClassesView }))
);
const NotificationsAndMessagesView = lazy(() =>
  import('./client/components/StudentViews').then((m) => ({ default: m.NotificationsAndMessagesView }))
);
const StudentHomeView = lazy(() =>
  import('./client/components/StudentViews').then((m) => ({ default: m.StudentHomeView }))
);
const LearningJourneyView = lazy(() =>
  import('./client/components/MiraAndLearningViews').then((m) => ({ default: m.LearningJourneyView }))
);
const MiraReflectaView = lazy(() =>
  import('./client/components/MiraAndLearningViews').then((m) => ({ default: m.MiraReflectaView }))
);
const FixesOrCorrectionsView = lazy(() =>
  import('./client/components/PersonalDevViews').then((m) => ({ default: m.FixesOrCorrectionsView }))
);
const FlawsOrErrorsView = lazy(() =>
  import('./client/components/PersonalDevViews').then((m) => ({ default: m.FlawsOrErrorsView }))
);
const GrowthJourneyView = lazy(() =>
  import('./client/components/PersonalDevViews').then((m) => ({ default: m.GrowthJourneyView }))
);
const ScenarioSimulatorView = lazy(() =>
  import('./client/components/PersonalDevViews').then((m) => ({ default: m.ScenarioSimulatorView }))
);
const DigitalArcadeView = lazy(() =>
  import('./client/components/WorldsAndArcadeViews').then((m) => ({ default: m.DigitalArcadeView }))
);
const DigitalBedroomView = lazy(() =>
  import('./client/components/WorldsAndArcadeViews').then((m) => ({ default: m.DigitalBedroomView }))
);
const FriendsAndBestieView = lazy(() =>
  import('./client/components/WorldsAndArcadeViews').then((m) => ({ default: m.FriendsAndBestieView }))
);
const VirtualAcademyView = lazy(() =>
  import('./client/components/WorldsAndArcadeViews').then((m) => ({ default: m.VirtualAcademyView }))
);
const WorldsAndBuilderView = lazy(() =>
  import('./client/components/WorldsAndArcadeViews').then((m) => ({ default: m.WorldsAndBuilderView }))
);
const AdminControlCenterView = lazy(() =>
  import('./client/components/PortalsAndControlCenter').then((m) => ({ default: m.AdminControlCenterView }))
);
const ParentPortalView = lazy(() =>
  import('./client/components/PortalsAndControlCenter').then((m) => ({ default: m.ParentPortalView }))
);
const SchoolPortalView = lazy(() =>
  import('./client/components/PortalsAndControlCenter').then((m) => ({ default: m.SchoolPortalView }))
);
const SettingsAndSafetyView = lazy(() =>
  import('./client/components/PortalsAndControlCenter').then((m) => ({ default: m.SettingsAndSafetyView }))
);
const TeacherPortalView = lazy(() =>
  import('./client/components/PortalsAndControlCenter').then((m) => ({ default: m.TeacherPortalView }))
);
const AvatarStudioView = lazy(() =>
  import('./client/components/GameSystemsViews').then((m) => ({ default: m.AvatarStudioView }))
);
const ClassroomWhiteboardView = lazy(() =>
  import('./client/components/GameSystemsViews').then((m) => ({ default: m.ClassroomWhiteboardView }))
);
const SchoolVideoBoardView = lazy(() =>
  import('./client/components/GameSystemsViews').then((m) => ({ default: m.SchoolVideoBoardView }))
);
const ShopAndInventoryView = lazy(() =>
  import('./client/components/GameSystemsViews').then((m) => ({ default: m.ShopAndInventoryView }))
);
const StoryAndMissionsView = lazy(() =>
  import('./client/components/GameSystemsViews').then((m) => ({ default: m.StoryAndMissionsView }))
);
const SmartSearchModal = lazy(() =>
  import('./client/components/SmartSearchModal').then((m) => ({ default: m.SmartSearchModal }))
);
const MiraLibraryView = lazy(() =>
  import('./client/components/MiraLibraryView').then((m) => ({ default: m.MiraLibraryView }))
);

const APP_ICON_IMG = '/src/assets/images/bully_bestie_icon_1795892817722.jpg';

const DEFAULT_PREFS: AccessibilityPrefs = {
  textScale: 'md',
  darkMode: true,
  highContrast: false,
  reducedMotion: false,
  graphicsQuality: 'balanced',
  captionsEnabled: true,
  ttsEnabled: false,
  prefer2DWorlds: false,
};

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.FC<{ className?: string }>;
  roles: Array<AuthUser['role']>;
}

const NAV_GROUPS: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'School & Daily',
    items: [
      { id: 'student-home', label: 'Student Home', icon: Home, roles: ['student', 'guest'] },
      { id: 'agenda', label: 'My Agenda', icon: Calendar, roles: ['student', 'guest'] },
      { id: 'classes', label: 'My Classes', icon: BookOpen, roles: ['student', 'guest'] },
      { id: 'assignments', label: 'My Assignments', icon: FileText, roles: ['student', 'guest'] },
      { id: 'homework', label: 'My Homework', icon: LayoutGrid, roles: ['student', 'guest'] },
      {
        id: 'classroom-whiteboard',
        label: 'Classroom Whiteboard',
        icon: Presentation,
        roles: ['student', 'guest', 'teacher', 'school', 'admin'],
      },
      {
        id: 'school-video-board',
        label: 'School Video Board',
        icon: Tv,
        roles: ['student', 'guest', 'teacher', 'school', 'parent', 'admin'],
      },
    ],
  },
  {
    group: 'Mira & Growth',
    items: [
      { id: 'mira', label: 'Mira Reflecta', icon: Sparkles, roles: ['student', 'guest'] },
      {
        id: 'mira-library',
        label: "Mira's Learning Library",
        icon: Library,
        roles: ['student', 'guest', 'teacher', 'school', 'parent', 'admin'],
      },
      { id: 'learning-journey', label: 'My Learning Journey', icon: GraduationCap, roles: ['student', 'guest'] },
      { id: 'flaws-or-errors', label: 'Fumbles and Flaws', icon: ShieldAlert, roles: ['student', 'guest'] },
      { id: 'fixes-or-corrections', label: 'Wins and Victories', icon: ShieldCheck, roles: ['student', 'guest'] },
      { id: 'scenarios', label: 'Scenario Simulator', icon: Compass, roles: ['student', 'guest'] },
      { id: 'growth-journey', label: 'My Growth Journey', icon: TrendingUp, roles: ['student', 'guest'] },
      { id: 'bestie-accountability', label: 'Bestie Accountability', icon: HeartHandshake, roles: ['student', 'guest'] },
    ],
  },
  {
    group: '3D Worlds & Game Hub',
    items: [
      { id: 'virtual-academy', label: 'Virtual Academy', icon: Globe, roles: ['student', 'guest'] },
      { id: 'digital-bedroom', label: 'My Digital Bedroom', icon: Home, roles: ['student', 'guest'] },
      { id: 'avatar-studio', label: '3D Avatar Studio', icon: UserCircle2, roles: ['student', 'guest'] },
      { id: 'shop-inventory', label: 'Campus Shop & Locker', icon: ShoppingBag, roles: ['student', 'guest'] },
      { id: 'story-missions', label: 'Story & Missions', icon: Compass, roles: ['student', 'guest'] },
      { id: 'my-world', label: 'My World', icon: Globe, roles: ['student', 'guest'] },
      { id: 'world-builder', label: 'Creative World Builder', icon: Wand2, roles: ['student', 'guest'] },
      { id: 'arcade', label: 'Digital Arcade', icon: Gamepad2, roles: ['student', 'guest'] },
    ],
  },
  {
    group: 'Social & Comms',
    items: [
      { id: 'friends', label: 'Friends & Community', icon: Users, roles: ['student', 'guest'] },
      { id: 'achievements', label: 'Achievements', icon: Award, roles: ['student', 'guest'] },
      {
        id: 'notifications',
        label: 'Notifications',
        icon: Bell,
        roles: ['student', 'guest', 'teacher', 'school', 'parent', 'admin'],
      },
      { id: 'messages', label: 'Messages', icon: MessageSquare, roles: ['student', 'guest', 'teacher', 'parent', 'school', 'admin'] },
    ],
  },
  {
    group: 'Portals & Settings',
    items: [
      { id: 'school-portal', label: 'School Portal', icon: Building2, roles: ['school', 'admin'] },
      { id: 'teacher-portal', label: 'Teacher Portal', icon: GraduationCap, roles: ['teacher', 'admin'] },
      { id: 'parent-portal', label: 'Parent Portal', icon: UserCheck, roles: ['parent'] },
      { id: 'admin-portal', label: 'App Admin Studio', icon: Wrench, roles: ['admin'] },
      {
        id: 'settings',
        label: 'Account & Safety',
        icon: Settings,
        roles: ['student', 'guest', 'teacher', 'school', 'parent', 'admin'],
      },
    ],
  },
];

const SECTION_PATHS: Record<AppSection, string> = {
  'student-home': '/student',
  agenda: '/student/agenda',
  classes: '/student/classes',
  assignments: '/student/assignments',
  homework: '/student/homework',
  mira: '/student/mira',
  'mira-library': '/library',
  'learning-journey': '/student/learning-journey',
  'flaws-or-errors': '/student/fumbles-and-flaws',
  'fixes-or-corrections': '/student/wins-and-victories',
  scenarios: '/student/scenarios',
  'growth-journey': '/student/growth-journey',
  'bestie-accountability': '/student/bestie-accountability',
  'virtual-academy': '/student/academy',
  'digital-bedroom': '/student/bedroom',
  'avatar-studio': '/student/avatar-studio',
  'shop-inventory': '/student/shop',
  'story-missions': '/student/story-missions',
  'classroom-whiteboard': '/classroom/whiteboard',
  'school-video-board': '/school/video-board',
  'my-world': '/student/my-world',
  'world-builder': '/student/world-builder',
  arcade: '/student/arcade',
  friends: '/student/friends',
  achievements: '/student/achievements',
  notifications: '/notifications',
  messages: '/messages',
  'school-portal': '/school',
  'teacher-portal': '/teacher',
  'parent-portal': '/parent',
  'admin-portal': '/admin',
  settings: '/settings',
};

const PATH_TO_SECTION = new Map<string, AppSection>(
  (Object.entries(SECTION_PATHS) as Array<[AppSection, string]>).map(([sec, p]) => [p, sec])
);

function isSectionAllowedForRole(sec: AppSection, role: AuthUser['role']): boolean {
  return NAV_GROUPS.some((g) => g.items.some((i) => i.id === sec && i.roles.includes(role)));
}

function sectionFromPathname(pathname: string, role: AuthUser['role']): AppSection | null {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const direct = PATH_TO_SECTION.get(normalized);
  if (direct && isSectionAllowedForRole(direct, role)) return direct;
  return null;
}

function syncBrowserPath(sec: AppSection, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  const target = SECTION_PATHS[sec] || '/';
  if (window.location.pathname === target) return;
  try {
    if (mode === 'replace') window.history.replaceState({ section: sec }, '', target);
    else window.history.pushState({ section: sec }, '', target);
  } catch {
    // ignore restricted history environments
  }
}

function defaultSectionForUser(user: AuthUser): AppSection {
  if (user.role === 'school') return 'school-portal';
  if (user.role === 'teacher') return 'teacher-portal';
  if (user.role === 'parent') return 'parent-portal';
  if (user.role === 'admin') return 'admin-portal';
  return 'student-home';
}

function formatRoleLabel(role: AuthUser['role']): string {
  if (role === 'guest') return 'Guest Demo';
  if (role === 'admin') return 'App Admin (Owner)';
  if (role === 'school') return 'School';
  if (role === 'teacher') return 'Teacher';
  if (role === 'parent') return 'Parent';
  return 'Student';
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [section, setSection] = useState<AppSection>('student-home');
  const [prefs, setPrefs] = useState<AccessibilityPrefs>(DEFAULT_PREFS);
  const [sfxEnabled, setSfxState] = useState<boolean>(() => isSfxEnabled());
  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [appConfig, setAppConfig] = useState<AppAdminConfig | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setUser(null);
      setDashboard(null);
      setDrawerOpen(false);
      setSessionNotice(msg || 'Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const loadAppConfig = async () => {
    try {
      const res = await apiFetch<{ config: AppAdminConfig }>('/api/app-admin/config');
      if (res?.config) setAppConfig(res.config);
    } catch {
      // fallback to default branding
    }
  };

  useEffect(() => {
    void loadAppConfig();
  }, []);

  const refreshUnreadNotifications = async () => {
    try {
      const res = await apiFetch<{ notifications: Array<{ isRead: boolean }> }>('/api/notifications');
      setUnreadNotifications((res.notifications || []).filter((n) => !n.isRead).length);
    } catch {
      // ignore
    }
  };

  const toggleSfx = () => {
    setSfxState((prev) => {
      const next = !prev;
      setSfxEnabled(next);
      if (next) playUiTone('tap');
      return next;
    });
  };

  // Cross-view contextual handoffs
  const [miraPrompt, setMiraPrompt] = useState<{ text: string; subject: string } | null>(null);
  const [selectedFixId, setSelectedFixId] = useState<string | null>(null);
  const [selectedFlawId, setSelectedFlawId] = useState<string | null>(null);
  const [pendingRoomOwnerId, setPendingRoomOwnerId] = useState<string | null>(null);
  const [pendingWorldId, setPendingWorldId] = useState<string | null>(null);
  const [initialAcademyMode, setInitialAcademyMode] = useState<'campus' | 'classroom' | 'map'>('campus');

  // Quick Safety Report & Global Smart Search Modals
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickSafetyCat, setQuickSafetyCat] = useState('bullying');
  const [quickSafetyDesc, setQuickSafetyDesc] = useState('');
  const [quickSafetyFeedback, setQuickSafetyFeedback] = useState<string | null>(null);

  // Global Cmd/Ctrl + K Smart Search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && user) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUnreadNotifications(0);
      return;
    }
    void refreshUnreadNotifications();
    if (section !== 'admin-portal') {
      void loadAppConfig();
    }
  }, [user?.id, section]);
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('dark', prefs.darkMode);
    el.classList.toggle('high-contrast', prefs.highContrast);
    el.classList.toggle('reduce-motion', prefs.reducedMotion);
    el.classList.remove('text-scale-sm', 'text-scale-md', 'text-scale-lg', 'text-scale-xl');
    el.classList.add(`text-scale-${prefs.textScale}`);
  }, [prefs]);

  const loadStudentDashboard = async () => {
    try {
      const data = await apiFetch<StudentDashboardData>('/api/student/dashboard');
      setDashboard(data);
      const customSchool = data.visionProfile?.realSchoolName?.trim();
      setUser((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          weeklyCredits: typeof data.weeklyCredits === 'number' ? data.weeklyCredits : prev.weeklyCredits,
          schoolName: customSchool || prev.schoolName,
          realSchoolName: customSchool || prev.realSchoolName,
        };
      });
    } catch {
      // non-student roles do not call student dashboard
    }
  };

  const [restoringSession, setRestoringSession] = useState(true);

  // Restore active HttpOnly-cookie session across page refreshes without ever storing secrets in localStorage
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ user: AuthUser }>('/api/auth/me', { timeoutMs: 4500 })
      .then((res) => {
        if (cancelled || !res?.user) return;
        const authedUser = res.user;
        setUser(authedUser);
        const savedPrefs: Partial<AccessibilityPrefs> = authedUser.accessibilityPrefs || {};
        setPrefs({ ...DEFAULT_PREFS, ...savedPrefs, darkMode: savedPrefs.darkMode ?? true });
        let nextSec = sectionFromPathname(window.location.pathname, authedUser.role) || defaultSectionForUser(authedUser);
        if (!sectionFromPathname(window.location.pathname, authedUser.role)) {
          try {
            const savedSec = sessionStorage.getItem('byb_active_section') as AppSection | null;
            if (savedSec && isSectionAllowedForRole(savedSec, authedUser.role)) {
              nextSec = savedSec;
            }
          } catch {
            // ignore storage errors
          }
        }
        setSection(nextSec);
        syncBrowserPath(nextSec, 'replace');
        if (authedUser.role === 'student' || authedUser.role === 'guest') {
          loadStudentDashboard();
        }
      })
      .catch(() => {
        // No active session cookie — render AuthGate cleanly
      })
      .finally(() => {
        if (!cancelled) setRestoringSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Support browser Back / Forward across role-guarded portal routes
  useEffect(() => {
    if (!user) return;
    const onPopState = () => {
      const matched = sectionFromPathname(window.location.pathname, user.role);
      if (matched) {
        setSection(matched);
      } else {
        const fallback = defaultSectionForUser(user);
        setSection(fallback);
        syncBrowserPath(fallback, 'replace');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user]);

  const handleAuthenticated = (authedUser: AuthUser) => {
    setSessionNotice(null);
    setUser(authedUser);
    setRestoringSession(false);
    const savedPrefs: Partial<AccessibilityPrefs> = authedUser.accessibilityPrefs || {};
    setPrefs({ ...DEFAULT_PREFS, ...savedPrefs, darkMode: savedPrefs.darkMode ?? true });
    const initialSec =
      sectionFromPathname(window.location.pathname, authedUser.role) || defaultSectionForUser(authedUser);
    setSection(initialSec);
    syncBrowserPath(initialSec, 'replace');
    try {
      sessionStorage.setItem('byb_active_section', initialSec);
    } catch {
      // ignore
    }
    setDashboard(null);
    if (authedUser.role === 'student' || authedUser.role === 'guest') {
      loadStudentDashboard();
    }
  };

  const handleSignOut = () => {
    void apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {
      // ignore network error on sign-out; local token is always cleared immediately
    });
    setAuthToken(null);
    setUser(null);
    setDashboard(null);
    setDrawerOpen(false);
    try {
      sessionStorage.removeItem('byb_active_section');
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
    } catch {
      // ignore
    }
  };

  const navigateTo = (next: AppSection) => {
    if (user && !isSectionAllowedForRole(next, user.role)) {
      const fallback = defaultSectionForUser(user);
      setSection(fallback);
      syncBrowserPath(fallback, 'replace');
      return;
    }
    if (next !== section) playUiTone('nav');
    if (next === 'virtual-academy') {
      setInitialAcademyMode('campus');
    }
    if (next === 'digital-bedroom') {
      setPendingRoomOwnerId(null);
    }
    if (next === 'my-world' || next === 'world-builder') {
      setPendingWorldId(null);
    }
    setSection(next);
    syncBrowserPath(next, 'push');
    setDrawerOpen(false);
    try {
      sessionStorage.setItem('byb_active_section', next);
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: prefs.reducedMotion ? 'auto' : 'smooth' });
  };

  const openCampusMap = () => {
    playUiTone('nav');
    setInitialAcademyMode('map');
    setSection('virtual-academy');
    syncBrowserPath('virtual-academy', 'push');
    setDrawerOpen(false);
    try {
      sessionStorage.setItem('byb_active_section', 'virtual-academy');
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: prefs.reducedMotion ? 'auto' : 'smooth' });
  };

  const visitFriendRoom = (friendStudentId: string) => {
    playUiTone('portal');
    setPendingRoomOwnerId(friendStudentId);
    setSection('digital-bedroom');
    syncBrowserPath('digital-bedroom', 'push');
    setDrawerOpen(false);
    try {
      sessionStorage.setItem('byb_active_section', 'digital-bedroom');
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: prefs.reducedMotion ? 'auto' : 'smooth' });
  };

  const visitWorldById = (worldId: string) => {
    playUiTone('portal');
    setPendingWorldId(worldId);
    setSection('my-world');
    syncBrowserPath('my-world', 'push');
    setDrawerOpen(false);
    try {
      sessionStorage.setItem('byb_active_section', 'my-world');
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: prefs.reducedMotion ? 'auto' : 'smooth' });
  };

  const handleAskMira = (prompt: string, subject: string) => {
    setMiraPrompt({ text: prompt, subject });
    navigateTo('mira');
  };

  const submitQuickSafety = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickSafetyDesc.trim().length < 5) return;
    try {
      const res = await apiFetch<{ guidance: string }>('/api/safety/report', {
        method: 'POST',
        body: JSON.stringify({ category: quickSafetyCat, description: quickSafetyDesc.trim() }),
      });
      setQuickSafetyDesc('');
      setQuickSafetyFeedback(res.guidance);
    } catch (err) {
      setQuickSafetyFeedback(err instanceof Error ? err.message : 'Unable to send safety report.');
    }
  };

  if (!user) {
    if (restoringSession) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#070B1E] text-slate-200 text-sm">
          Restoring your session…
        </div>
      );
    }
    return <AuthGate onAuthenticated={handleAuthenticated} initialNotice={sessionNotice} appConfig={appConfig} />;
  }

  const isFeatureEnabledForSection = (id: AppSection): boolean => {
    if (user.role === 'admin' || !appConfig?.featureFlags) return true;
    if (id === 'avatar-studio') return appConfig.featureFlags.avatarStudioEnabled !== false;
    if (id === 'school-video-board') return appConfig.featureFlags.schoolVideoBoardEnabled !== false;
    if (id === 'classroom-whiteboard') return appConfig.featureFlags.classroomWhiteboardEnabled !== false;
    return true;
  };

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.roles.includes(user.role) && isFeatureEnabledForSection(i.id)),
  })).filter((g) => g.items.length > 0);

  const searchableNavItems: SearchableNavItem[] = visibleGroups.flatMap((g) =>
    g.items.map((item) => ({ id: item.id, label: item.label, group: g.group }))
  );

  const handleSearchResultSelect = (res: SmartSearchResult) => {
    if (res.type === 'curriculum_fix' && res.meta?.fixId) {
      setSelectedFixId(res.meta.fixId);
    }
    if (res.type === 'curriculum_flaw' && res.meta?.flawId) {
      setSelectedFlawId(res.meta.flawId);
    }
    navigateTo(res.targetSection);
  };

  const renderSection = () => {
    switch (section) {
      case 'student-home':
        return (
          <StudentHomeView
            user={user}
            data={dashboard}
            onNavigate={navigateTo}
            onOpenCampusMap={openCampusMap}
            onRefresh={loadStudentDashboard}
          />
        );
      case 'agenda':
        return (
          <AgendaAndTimetableView
            user={user}
            data={dashboard}
            onRefresh={loadStudentDashboard}
            onUserUpdated={setUser}
            onNavigate={navigateTo}
          />
        );
      case 'classes':
        return (
          <ClassesView
            user={user}
            data={dashboard}
            onRefresh={loadStudentDashboard}
            onAskMira={handleAskMira}
            onNavigate={navigateTo}
          />
        );
      case 'assignments':
        return (
          <AssignmentsHomeworkView
            mode="assignments"
            data={dashboard}
            onRefresh={loadStudentDashboard}
            onAskMira={handleAskMira}
          />
        );
      case 'homework':
        return (
          <AssignmentsHomeworkView
            mode="homework"
            data={dashboard}
            onRefresh={loadStudentDashboard}
            onAskMira={handleAskMira}
          />
        );
      case 'mira':
        return (
          <MiraReflectaView
            initialPrompt={miraPrompt}
            onClearInitialPrompt={() => setMiraPrompt(null)}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'mira-library':
        return <MiraLibraryView user={user} onRefreshDashboard={loadStudentDashboard} />;
      case 'learning-journey':
        return <LearningJourneyView onRefreshDashboard={loadStudentDashboard} />;
      case 'flaws-or-errors':
        return (
          <FlawsOrErrorsView
            prefs={prefs}
            initialFlawId={selectedFlawId}
            onJumpToFix={(fixId) => {
              setSelectedFixId(fixId);
              navigateTo('fixes-or-corrections');
            }}
            onNavigate={navigateTo}
          />
        );
      case 'fixes-or-corrections':
        return (
          <FixesOrCorrectionsView
            initialFixId={selectedFixId}
            onJumpToFlaw={(flawId) => {
              setSelectedFlawId(flawId);
              navigateTo('flaws-or-errors');
            }}
          />
        );
      case 'scenarios':
        return <ScenarioSimulatorView prefs={prefs} onAskMira={handleAskMira} />;
      case 'growth-journey':
        return <GrowthJourneyView onNavigate={navigateTo} onRefreshDashboard={loadStudentDashboard} />;
      case 'virtual-academy':
        return (
          <VirtualAcademyView
            user={user}
            dashboard={dashboard}
            prefs={prefs}
            initialViewMode={initialAcademyMode}
            onNavigate={navigateTo}
            onAskMira={handleAskMira}
            onRefreshDashboard={loadStudentDashboard}
          />
        );
      case 'digital-bedroom':
        return (
          <DigitalBedroomView
            user={user}
            prefs={prefs}
            initialOwnerId={pendingRoomOwnerId}
            onNavigate={navigateTo}
            onVisitWorld={visitWorldById}
            dashboard={dashboard}
          />
        );
      case 'avatar-studio':
        return <AvatarStudioView onRefreshDashboard={loadStudentDashboard} />;
      case 'shop-inventory':
        return <ShopAndInventoryView onRefreshDashboard={loadStudentDashboard} />;
      case 'story-missions':
        return <StoryAndMissionsView onRefreshDashboard={loadStudentDashboard} />;
      case 'classroom-whiteboard':
        return <ClassroomWhiteboardView user={user} />;
      case 'school-video-board':
        return <SchoolVideoBoardView user={user} />;
      case 'my-world':
        return (
          <WorldsAndBuilderView
            mode="my-world"
            prefs={prefs}
            initialWorldId={pendingWorldId}
            onNavigate={navigateTo}
            user={user}
            dashboard={dashboard}
          />
        );
      case 'world-builder':
        return (
          <WorldsAndBuilderView
            mode="world-builder"
            prefs={prefs}
            initialWorldId={pendingWorldId}
            onNavigate={navigateTo}
            user={user}
            dashboard={dashboard}
          />
        );
      case 'arcade':
        return <DigitalArcadeView user={user} onRefreshDashboard={loadStudentDashboard} />;
      case 'friends':
        return (
          <FriendsAndBestieView
            mode="friends"
            user={user}
            dashboardAchievements={dashboard?.achievements || []}
            onRefreshDashboard={loadStudentDashboard}
            onNavigate={navigateTo}
            onVisitFriendRoom={visitFriendRoom}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'bestie-accountability':
        return (
          <FriendsAndBestieView
            mode="bestie-accountability"
            user={user}
            dashboardAchievements={dashboard?.achievements || []}
            onRefreshDashboard={loadStudentDashboard}
            onNavigate={navigateTo}
            onVisitFriendRoom={visitFriendRoom}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'achievements':
        return (
          <FriendsAndBestieView
            mode="achievements"
            user={user}
            dashboardAchievements={dashboard?.achievements || []}
            onRefreshDashboard={loadStudentDashboard}
            onNavigate={navigateTo}
            onVisitFriendRoom={visitFriendRoom}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'notifications':
        return (
          <NotificationsAndMessagesView
            mode="notifications"
            user={user}
            onNavigate={navigateTo}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'messages':
        return (
          <NotificationsAndMessagesView
            mode="messages"
            user={user}
            onNavigate={navigateTo}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'school-portal':
        return user.role === 'school' || user.role === 'admin' ? (
          <SchoolPortalView
            user={user}
            onSchoolUpdated={(schoolName) =>
              setUser((prev) => (prev ? { ...prev, schoolName } : prev))
            }
          />
        ) : (
          <div className="p-8 text-sm text-rose-400">School portal authorization required.</div>
        );
      case 'teacher-portal':
        return <TeacherPortalView user={user} />;
      case 'parent-portal':
        return <ParentPortalView user={user} onNavigate={navigateTo} />;
      case 'admin-portal':
        return user.role === 'admin' ? (
          <AdminControlCenterView
            user={user}
            onSchoolUpdated={(schoolName) =>
              setUser((prev) => (prev ? { ...prev, schoolName } : prev))
            }
            onAppConfigUpdated={(cfg) => setAppConfig(cfg)}
          />
        ) : (
          <div className="p-8 text-sm text-red-600">App Admin authorization required.</div>
        );
      case 'settings':
        return (
          <SettingsAndSafetyView
            user={user}
            prefs={prefs}
            onUpdatePrefs={setPrefs}
            onUserUpdated={(updated) => setUser(updated)}
          />
        );
      default:
        return (
          <StudentHomeView
            user={user}
            data={dashboard}
            onNavigate={navigateTo}
            onOpenCampusMap={openCampusMap}
            onRefresh={loadStudentDashboard}
          />
        );
    }
  };

  const renderSidebarNav = () => (
    <nav className="space-y-5 pb-6" aria-label="Primary navigation">
      {visibleGroups.map((grp) => (
        <div key={grp.group} className="space-y-1">
          <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {grp.group}
          </div>
          {grp.items.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`byb-nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap min-h-[40px] ${
                  active
                    ? 'byb-glossy-btn text-white font-semibold'
                    : 'text-slate-700 dark:text-violet-100/90 hover:bg-slate-100 dark:hover:bg-violet-950/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div
      data-accent-theme={appConfig?.accentTheme || 'obsidian-violet'}
      className="min-h-screen byb-royal-canvas text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {appConfig?.maintenanceNotice?.trim() && (
        <div className="bg-amber-500/15 border-b border-amber-400/35 px-4 py-1.5 text-center text-xs font-medium text-amber-900 dark:text-amber-200 print:hidden">
          {appConfig.maintenanceNotice}
        </div>
      )}
      {/* Clean 3-Zone Top Bar with Obsidian Violet Layered Glass */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#0B0F26]/95 backdrop-blur-md border-b border-slate-200 dark:border-violet-500/25 px-4 lg:px-6 flex items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-violet-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigateTo(defaultSectionForUser(user))}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <img
              src={APP_ICON_IMG}
              alt="Bully Your Bestie icon"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover ring-2 ring-violet-400/60 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                {appConfig?.appName || 'BULLY YOUR BESTIE'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-violet-200/80 truncate hidden sm:block">
                {user.schoolName} ·{' '}
                {user.displayName ? `${user.displayName} (${formatRoleLabel(user.role)})` : formatRoleLabel(user.role)}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              playUiTone('tap');
              setSearchOpen(true);
            }}
            aria-label="Open Smart Search"
            className="byb-tactile-btn px-3 py-2 rounded-xl border border-slate-200 dark:border-violet-400/35 text-slate-700 dark:text-violet-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] hover:bg-slate-50 dark:hover:bg-violet-950/60"
          >
            <Search className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Search</span>
            <span className="hidden md:inline font-mono text-[10px] text-slate-400 dark:text-violet-300/70">⌘K</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playUiTone('tap');
              setSafetyModalOpen(true);
            }}
            className="byb-tactile-btn px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-500/50 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] hover:bg-amber-50 dark:hover:bg-amber-950/40"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Get Help / Report</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('notifications')}
            aria-label={`Notifications (${unreadNotifications} unread)`}
            title={`Notifications (${unreadNotifications} unread)`}
            className="byb-tactile-btn relative p-2 rounded-xl border border-slate-200 dark:border-violet-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-slate-50 dark:hover:bg-violet-950/60"
          >
            <Bell className="w-4 h-4 text-slate-700 dark:text-violet-200" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleSfx}
            aria-label={sfxEnabled ? 'Mute interactive sound effects' : 'Enable interactive sound effects'}
            title={sfxEnabled ? 'Interactive sounds ON' : 'Interactive sounds OFF'}
            className="byb-tactile-btn p-2 rounded-xl border border-slate-200 dark:border-violet-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-slate-50 dark:hover:bg-violet-950/60"
          >
            {sfxEnabled ? <Volume2 className="w-4 h-4 text-violet-500 dark:text-violet-300" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            type="button"
            onClick={() => {
              playUiTone('tap');
              setPrefs((p) => ({ ...p, darkMode: !p.darkMode }));
            }}
            aria-label="Toggle color theme"
            className="byb-tactile-btn p-2 rounded-xl border border-slate-200 dark:border-violet-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-slate-50 dark:hover:bg-violet-950/60"
          >
            {prefs.darkMode ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="byb-tactile-btn px-3 py-2 rounded-xl border border-slate-200 dark:border-violet-400/30 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] hover:bg-slate-50 dark:hover:bg-violet-950/60"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Guest Demo Banner & App Admin Live Notice */}
      {user.role === 'guest' && (
        <div className="bg-violet-950/90 border-b border-violet-500/30 text-violet-100 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
            <span>
              <strong>Guest Demo Account:</strong> You are exploring the full 3D Campus, Avatar Studio, Shop, Story Missions, Whiteboard, and School Video Board in a safe sandbox. No personal name is attached.
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs"
          >
            Sign In / Create Account
          </button>
        </div>
      )}
      {appConfig?.maintenanceNotice?.trim() && (
        <div className="bg-amber-950/85 border-b border-amber-500/40 text-amber-100 px-4 lg:px-6 py-2 text-xs font-medium print:hidden">
          {appConfig.maintenanceNotice}
        </div>
      )}

      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Persistent Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-violet-500/20 bg-white/95 dark:bg-[#0B0F26]/95 p-4 overflow-y-auto max-h-[calc(100vh-4rem)] sticky top-16 print:hidden">
          {renderSidebarNav()}
        </aside>

        {/* Mobile Navigation Drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
            <div className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#0B0F26] h-full p-4 overflow-y-auto shadow-2xl border-r border-violet-400/25">
              <div className="flex items-center justify-between pb-4 mb-3 border-b border-slate-200 dark:border-violet-500/25">
                <div className="flex items-center gap-2.5">
                  <img
                    src={APP_ICON_IMG}
                    alt="Bully Your Bestie icon"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-lg object-cover ring-1 ring-violet-400/60"
                  />
                  <span className="font-display font-extrabold text-base">
                    {appConfig?.appName || 'BULLY YOUR BESTIE'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderSidebarNav()}
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10">
          <div key={section} className="byb-section-enter">
            <Suspense
              fallback={
                <div className="byb-glass-panel rounded-3xl p-8 flex items-center justify-center min-h-[260px] text-sm text-indigo-200/90">
                  Loading workspace…
                </div>
              }
            >
              {renderSection()}
            </Suspense>
          </div>
        </main>
      </div>

      {/* Compact Mobile Bottom Nav Bar */}
      {(user.role === 'student' || user.role === 'guest') && (
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#0B0F26]/95 backdrop-blur-md border-t border-slate-200 dark:border-violet-500/25 grid grid-cols-5 px-1 print:hidden"
        >
          {(
            [
              ['student-home', 'Home', Home],
              ['virtual-academy', 'Campus', Globe],
              ['avatar-studio', 'Avatar', UserCircle2],
              ['story-missions', 'Quests', Compass],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => navigateTo(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                section === id ? 'text-violet-600 dark:text-violet-300' : 'text-slate-500 dark:text-violet-200/70'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500 dark:text-violet-200/70"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </nav>
      )}

      {/* Global Safeguarding & Trusted Adult Modal */}
      {safetyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Ask a Trusted Adult for Help
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Asking for help about bullying or anything unsafe is always brave—never “snitching.”
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSafetyModalOpen(false);
                  setQuickSafetyFeedback(null);
                }}
                aria-label="Close safety dialog"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitQuickSafety} className="space-y-3">
              <select
                value={quickSafetyCat}
                onChange={(e) => setQuickSafetyCat(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
              >
                <option value="bullying">Bullying or Unkind Behavior</option>
                <option value="inappropriate_message">Inappropriate Message</option>
                <option value="unauthorized_contact">Unauthorized Contact</option>
                <option value="danger">Safety or Danger Concern</option>
                <option value="other">Other Concern</option>
              </select>
              <textarea
                rows={3}
                required
                value={quickSafetyDesc}
                onChange={(e) => setQuickSafetyDesc(e.target.value)}
                placeholder="Describe what happened so safeguarding staff can support you..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
              {quickSafetyFeedback && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200">
                  {quickSafetyFeedback}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSafetyModalOpen(false);
                    setQuickSafetyFeedback(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium min-h-[40px]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 min-h-[40px]"
                >
                  Send Safeguarding Report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <SmartSearchModal
            open={searchOpen}
            user={user}
            navItems={searchableNavItems}
            onClose={() => setSearchOpen(false)}
            onSelectResult={handleSearchResultSelect}
            onAskMira={
              user.role === 'student' || user.role === 'guest'
                ? (q) => handleAskMira(`Help me understand and practice: ${q}`, 'General Learning')
                : undefined
            }
          />
        </Suspense>
      )}
    </div>
  );
}
