import React, { useEffect, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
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
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './client/api';
import { AuthGate } from './client/components/AuthGate';
import {
  AgendaAndTimetableView,
  AssignmentsHomeworkView,
  ClassesView,
  NotificationsAndMessagesView,
  StudentHomeView,
  type StudentDashboardData,
} from './client/components/StudentViews';
import { LearningJourneyView, MiraReflectaView } from './client/components/MiraAndLearningViews';
import {
  FixesOrCorrectionsView,
  FlawsOrErrorsView,
  GrowthJourneyView,
  ScenarioSimulatorView,
} from './client/components/PersonalDevViews';
import {
  DigitalArcadeView,
  DigitalBedroomView,
  FriendsAndBestieView,
  VirtualAcademyView,
  WorldsAndBuilderView,
} from './client/components/WorldsAndArcadeViews';
import {
  AdminControlCenterView,
  ParentPortalView,
  SettingsAndSafetyView,
  TeacherPortalView,
} from './client/components/PortalsAndControlCenter';
import { SmartSearchModal, type SearchableNavItem } from './client/components/SmartSearchModal';
import { MiraLibraryView } from './client/components/MiraLibraryView';
import type { AccessibilityPrefs, AppSection, AuthUser, SmartSearchResult } from './shared/types';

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
      { id: 'student-home', label: 'Student Home', icon: Home, roles: ['student'] },
      { id: 'agenda', label: 'My Agenda', icon: Calendar, roles: ['student'] },
      { id: 'classes', label: 'My Classes', icon: BookOpen, roles: ['student'] },
      { id: 'assignments', label: 'My Assignments', icon: FileText, roles: ['student'] },
      { id: 'homework', label: 'My Homework', icon: LayoutGrid, roles: ['student'] },
    ],
  },
  {
    group: 'Mira & Growth',
    items: [
      { id: 'mira', label: 'Mira Reflecta', icon: Sparkles, roles: ['student'] },
      { id: 'mira-library', label: "Mira's Learning Library", icon: Library, roles: ['student', 'teacher', 'parent', 'admin'] },
      { id: 'learning-journey', label: 'My Learning Journey', icon: GraduationCap, roles: ['student'] },
      { id: 'flaws-or-errors', label: 'Fumbles and Flaws', icon: ShieldAlert, roles: ['student'] },
      { id: 'fixes-or-corrections', label: 'Wins and Victories', icon: ShieldCheck, roles: ['student'] },
      { id: 'scenarios', label: 'Scenario Simulator', icon: Compass, roles: ['student'] },
      { id: 'growth-journey', label: 'My Growth Journey', icon: TrendingUp, roles: ['student'] },
      { id: 'bestie-accountability', label: 'Bestie Accountability', icon: HeartHandshake, roles: ['student'] },
    ],
  },
  {
    group: '3D Worlds & Arcade',
    items: [
      { id: 'virtual-academy', label: 'Virtual Academy', icon: Globe, roles: ['student'] },
      { id: 'digital-bedroom', label: 'My Digital Bedroom', icon: Home, roles: ['student'] },
      { id: 'my-world', label: 'My World', icon: Compass, roles: ['student'] },
      { id: 'world-builder', label: 'Creative World Builder', icon: Wand2, roles: ['student'] },
      { id: 'arcade', label: 'Digital Arcade', icon: Gamepad2, roles: ['student'] },
    ],
  },
  {
    group: 'Social & Comms',
    items: [
      { id: 'friends', label: 'Friends & Community', icon: Users, roles: ['student'] },
      { id: 'achievements', label: 'Achievements', icon: Award, roles: ['student'] },
      { id: 'notifications', label: 'Notifications', icon: Bell, roles: ['student', 'teacher', 'parent', 'admin'] },
      { id: 'messages', label: 'Messages', icon: MessageSquare, roles: ['student', 'teacher', 'parent'] },
    ],
  },
  {
    group: 'Portals & Settings',
    items: [
      { id: 'teacher-portal', label: 'Teacher & School Portal', icon: GraduationCap, roles: ['teacher', 'admin'] },
      { id: 'parent-portal', label: 'Parent & Guardian Portal', icon: UserCheck, roles: ['parent'] },
      { id: 'admin-portal', label: 'Administrator Portal', icon: Wrench, roles: ['admin'] },
      { id: 'settings', label: 'Account & Safety', icon: Settings, roles: ['student', 'teacher', 'parent', 'admin'] },
    ],
  },
];

function defaultSectionForUser(user: AuthUser): AppSection {
  if (user.isLibrarian) return 'mira-library';
  if (user.role === 'teacher') return 'teacher-portal';
  if (user.role === 'parent') return 'parent-portal';
  if (user.role === 'admin') return 'admin-portal';
  return 'student-home';
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [section, setSection] = useState<AppSection>('student-home');
  const [prefs, setPrefs] = useState<AccessibilityPrefs>(DEFAULT_PREFS);
  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Cross-view contextual handoffs
  const [miraPrompt, setMiraPrompt] = useState<{ text: string; subject: string } | null>(null);
  const [selectedFixId, setSelectedFixId] = useState<string | null>(null);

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

  // Apply accessibility classes to <html>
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
      if (typeof data.weeklyCredits === 'number') {
        setUser((prev) => (prev ? { ...prev, weeklyCredits: data.weeklyCredits } : prev));
      }
    } catch {
      // non-student roles do not call student dashboard
    }
  };

  const [restoringSession, setRestoringSession] = useState(true);

  // Restore active HttpOnly-cookie session across page refreshes without ever storing secrets in localStorage
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => {
        if (cancelled || !res?.user) return;
        const authedUser = res.user;
        setUser(authedUser);
        const savedPrefs: Partial<AccessibilityPrefs> = authedUser.accessibilityPrefs || {};
        setPrefs({ ...DEFAULT_PREFS, ...savedPrefs, darkMode: savedPrefs.darkMode ?? true });
        let nextSec = defaultSectionForUser(authedUser);
        try {
          const savedSec = sessionStorage.getItem('byb_active_section') as AppSection | null;
          if (savedSec) {
            const allowed = NAV_GROUPS.some((g) =>
              g.items.some((i) => i.id === savedSec && i.roles.includes(authedUser.role))
            );
            if (allowed) nextSec = savedSec;
          }
        } catch {
          // ignore storage errors
        }
        setSection(nextSec);
        if (authedUser.role === 'student') {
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

  const handleAuthenticated = (authedUser: AuthUser) => {
    setUser(authedUser);
    setRestoringSession(false);
    const savedPrefs: Partial<AccessibilityPrefs> = authedUser.accessibilityPrefs || {};
    setPrefs({ ...DEFAULT_PREFS, ...savedPrefs, darkMode: savedPrefs.darkMode ?? true });
    const initialSec = defaultSectionForUser(authedUser);
    setSection(initialSec);
    try {
      sessionStorage.setItem('byb_active_section', initialSec);
    } catch {
      // ignore
    }
    setDashboard(null);
    if (authedUser.role === 'student') {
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
    } catch {
      // ignore
    }
  };

  const navigateTo = (next: AppSection) => {
    setSection(next);
    setDrawerOpen(false);
    try {
      sessionStorage.setItem('byb_active_section', next);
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
        <div className="min-h-screen flex items-center justify-center bg-[#060E20] text-slate-200 text-sm">
          Restoring your session…
        </div>
      );
    }
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.roles.includes(user.role)),
  })).filter((g) => g.items.length > 0);

  const searchableNavItems: SearchableNavItem[] = visibleGroups.flatMap((g) =>
    g.items.map((item) => ({ id: item.id, label: item.label, group: g.group }))
  );

  const handleSearchResultSelect = (res: SmartSearchResult) => {
    if (res.type === 'curriculum_fix' && res.meta?.fixId) {
      setSelectedFixId(res.meta.fixId);
    }
    navigateTo(res.targetSection);
  };

  const renderSection = () => {
    switch (section) {
      case 'student-home':
        return <StudentHomeView user={user} data={dashboard} onNavigate={navigateTo} onRefresh={loadStudentDashboard} />;
      case 'agenda':
        return <AgendaAndTimetableView data={dashboard} onRefresh={loadStudentDashboard} onNavigate={navigateTo} />;
      case 'classes':
        return <ClassesView data={dashboard} onNavigate={navigateTo} />;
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
            onJumpToFlaw={() => navigateTo('flaws-or-errors')}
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
            onNavigate={navigateTo}
            onAskMira={handleAskMira}
            onRefreshDashboard={loadStudentDashboard}
          />
        );
      case 'digital-bedroom':
        return <DigitalBedroomView user={user} prefs={prefs} onNavigate={navigateTo} dashboard={dashboard} />;
      case 'my-world':
        return <WorldsAndBuilderView mode="my-world" prefs={prefs} onNavigate={navigateTo} user={user} dashboard={dashboard} />;
      case 'world-builder':
        return <WorldsAndBuilderView mode="world-builder" prefs={prefs} onNavigate={navigateTo} user={user} dashboard={dashboard} />;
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
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'notifications':
        return (
          <NotificationsAndMessagesView
            mode="notifications"
            user={user}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'messages':
        return (
          <NotificationsAndMessagesView
            mode="messages"
            user={user}
            onOpenSafetyReport={() => setSafetyModalOpen(true)}
          />
        );
      case 'teacher-portal':
        return <TeacherPortalView user={user} />;
      case 'parent-portal':
        return <ParentPortalView user={user} />;
      case 'admin-portal':
        return user.role === 'admin' ? (
          <AdminControlCenterView user={user} />
        ) : (
          <div className="p-8 text-sm text-red-600">Administrator authorization required.</div>
        );
      case 'settings':
        return <SettingsAndSafetyView user={user} prefs={prefs} onUpdatePrefs={setPrefs} />;
      default:
        return <StudentHomeView user={user} data={dashboard} onNavigate={navigateTo} onRefresh={loadStudentDashboard} />;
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
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors min-h-[40px] ${
                  active
                    ? 'byb-glossy-btn text-white font-semibold'
                    : 'text-slate-700 dark:text-blue-100 hover:bg-slate-100 dark:hover:bg-[#10285C]'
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
    <div className="min-h-screen byb-royal-canvas text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean 3-Zone Top Bar with Bulldog App Icon */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#071535]/95 backdrop-blur-md border-b border-slate-200 dark:border-blue-900/70 px-4 lg:px-6 flex items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-sky-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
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
              className="w-9 h-9 rounded-xl object-cover ring-2 ring-sky-400/50 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                BULLY YOUR BESTIE
              </div>
              <div className="text-[11px] text-slate-500 dark:text-sky-200/80 truncate hidden sm:block">
                {user.schoolName} · {user.displayName} ({user.isLibrarian ? user.librarianTitle || 'School Librarian' : user.role})
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open Smart Search"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-sky-400/35 text-slate-700 dark:text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] hover:bg-slate-50 dark:hover:bg-[#10285C]"
          >
            <Search className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Search</span>
            <span className="hidden md:inline font-mono text-[10px] text-slate-400 dark:text-sky-300/70">⌘K</span>
          </button>
          <button
            type="button"
            onClick={() => setSafetyModalOpen(true)}
            className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-500/50 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px]"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Get Help / Report</span>
          </button>
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, darkMode: !p.darkMode }))}
            aria-label="Toggle color theme"
            className="p-2 rounded-xl border border-slate-200 dark:border-sky-400/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            {prefs.darkMode ? <Sun className="w-4 h-4 text-sky-300" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-sky-400/30 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] hover:bg-slate-50 dark:hover:bg-[#10285C]"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Switch Role</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Persistent Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-blue-900/70 bg-white/95 dark:bg-[#071535]/95 p-4 overflow-y-auto max-h-[calc(100vh-4rem)] sticky top-16 print:hidden">
          {renderSidebarNav()}
        </aside>

        {/* Mobile Navigation Drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
            <div className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#071535] h-full p-4 overflow-y-auto shadow-2xl border-r border-sky-400/20">
              <div className="flex items-center justify-between pb-4 mb-3 border-b border-slate-200 dark:border-blue-900/70">
                <div className="flex items-center gap-2.5">
                  <img
                    src={APP_ICON_IMG}
                    alt="Bully Your Bestie icon"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-lg object-cover ring-1 ring-sky-400/60"
                  />
                  <span className="font-display font-extrabold text-base">BULLY YOUR BESTIE</span>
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
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10">{renderSection()}</main>
      </div>

      {/* Compact Mobile Bottom Nav Bar (Matching Mockup: Home, Goals, Progress, Rewards, All 25) */}
      {user.role === 'student' && (
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#071535]/95 backdrop-blur-md border-t border-slate-200 dark:border-blue-900/80 grid grid-cols-5 px-1 print:hidden"
        >
          {(
            [
              ['student-home', 'Home', Home],
              ['virtual-academy', 'Campus', Globe],
              ['growth-journey', 'Progress', TrendingUp],
              ['achievements', 'Rewards', Award],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => navigateTo(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                section === id ? 'text-[#1D4ED8] dark:text-sky-300' : 'text-slate-500 dark:text-blue-300/70'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500 dark:text-blue-300/70"
          >
            <Menu className="w-4 h-4" />
            <span>All 25</span>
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
      <SmartSearchModal
        open={searchOpen}
        user={user}
        navItems={searchableNavItems}
        onClose={() => setSearchOpen(false)}
        onSelectResult={handleSearchResultSelect}
        onAskMira={
          user.role === 'student'
            ? (q) => handleAskMira(`Help me understand and practice: ${q}`, 'General Learning')
            : undefined
        }
      />
    </div>
  );
}
