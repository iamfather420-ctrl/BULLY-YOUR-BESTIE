import React, { useState } from 'react';
import { ShieldCheck, Sparkles, UserCheck, Users, GraduationCap, Lock, Plus, Trash2, PawPrint, Mail, User, Library } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import type { AuthUser } from '../../shared/types';
import { CORE_PHILOSOPHY } from '../../shared/curriculum';

const APP_ICON_IMG = '/src/assets/images/bully_bestie_icon_1795892817722.jpg';
const MASCOT_HERO_IMG = '/src/assets/images/bulldog_mascot_hero_1795892818721.jpg';

const PREVIEW_ACCOUNTS = [
  { id: 'student-maya', name: 'Maya Lin', role: 'Student · Grade 5', detail: "Horizon Crest Middle School · Mira's Learning Library & Vision Compass", icon: Sparkles },
  { id: 'student-leo', name: 'Leo Vance', role: 'Student · Grade 5', detail: 'Horizon Crest Middle School · Rotating Schedule & Approved Bestie', icon: Users },
  { id: 'student-sam', name: 'Sam Rivera', role: 'Student · Isolated School', detail: 'Willowbrook Academy (Multi-School Tenant Isolation)', icon: ShieldCheck },
  { id: 'teacher-brooks', name: 'Ms. Elena Brooks', role: 'Teacher Portal', detail: 'Classes, Assignments, Grading & Schedule Overrides', icon: GraduationCap },
  { id: 'librarian-claire', name: 'Ms. Claire Bennett', role: 'School Librarian', detail: "Mira's Learning Library · Books, Phonics & Reading Lists", icon: Library },
  { id: 'parent-david', name: 'David Lin', role: 'Parent & Guardian Portal', detail: 'Guardian of Maya Lin · Safe Family Controls', icon: UserCheck },
  { id: 'admin-owner', name: 'Platform Owner', role: 'Administrator & Control Center', detail: 'Section 29 Project Monitoring, Tests & Approvals', icon: Lock },
];

interface DraftPeriod {
  periodNum: number;
  startTime: string;
  endTime: string;
  title: string;
  academyLocation: string;
  teacherName: string;
}

const STARTER_AGENDA: DraftPeriod[] = [
  { periodNum: 1, startTime: '08:15', endTime: '09:05', title: 'Mathematics', academyLocation: 'Room 204', teacherName: 'Mr. Carter' },
  { periodNum: 2, startTime: '09:10', endTime: '10:00', title: 'Science Lab', academyLocation: 'Lab 112', teacherName: 'Ms. Alvarez' },
  { periodNum: 3, startTime: '10:05', endTime: '10:55', title: 'English & Reading', academyLocation: 'Room 108', teacherName: 'Ms. Patel' },
];

export const AuthGate: React.FC<{ onAuthenticated: (user: AuthUser) => void }> = ({ onAuthenticated }) => {
  const [tab, setTab] = useState<'preview' | 'login' | 'register'>('preview');
  const [email, setEmail] = useState('maya@horizoncrest.academy');
  const [password, setPassword] = useState('BestieWorld2026!');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'student' | 'teacher' | 'parent'>('student');
  const [grade, setGrade] = useState('Grade 6');
  const [realSchoolName, setRealSchoolName] = useState('');
  const [schoolJoinCode, setSchoolJoinCode] = useState('');
  const [visionStatement, setVisionStatement] = useState('');
  const [initialAgenda, setInitialAgenda] = useState<DraftPeriod[]>(STARTER_AGENDA);
  const [guardianEmail, setGuardianEmail] = useState('dlin@family.local');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDemoLogin = async (userId: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          displayName,
          role,
          grade,
          realSchoolName,
          schoolJoinCode: schoolJoinCode.trim() || undefined,
          visionStatement,
          initialAgenda: role === 'student' ? initialAgenda : undefined,
          guardianEmail,
          guardianConsent,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const addDraftPeriod = () => {
    const nextNum = initialAgenda.length + 1;
    setInitialAgenda([
      ...initialAgenda,
      {
        periodNum: nextNum,
        startTime: `${String(7 + nextNum).padStart(2, '0')}:10`,
        endTime: `${String(8 + nextNum).padStart(2, '0')}:00`,
        title: '',
        academyLocation: '',
        teacherName: '',
      },
    ]);
  };

  const updateDraftPeriod = (idx: number, field: keyof DraftPeriod, value: string | number) => {
    setInitialAgenda((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const removeDraftPeriod = (idx: number) => {
    setInitialAgenda((prev) => prev.filter((_, i) => i !== idx));
  };

  return (
    <div className="min-h-screen bg-[#061128] text-slate-100 flex flex-col relative overflow-hidden">
      {/* Subtle midnight royal radial backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 20% 10%, rgba(37, 99, 235, 0.32), transparent 46%), radial-gradient(circle at 82% 88%, rgba(14, 165, 233, 0.2), transparent 42%)',
        }}
      />

      <header className="relative z-10 w-full border-b border-blue-900/60 bg-[#071535]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 shrink-0">
            <img
              src={APP_ICON_IMG}
              alt="Bully Your Bestie app icon"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover ring-2 ring-sky-400/50 shadow-md"
            />
            <span className="font-display text-xl font-extrabold tracking-tight byb-metallic-text whitespace-nowrap">
              BULLY YOUR BESTIE
            </span>
          </div>
          <div className="hidden md:flex items-center gap-6 text-sm text-sky-200/80">
            <span className="whitespace-nowrap">Literacy &amp; Learning</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Social &amp; Emotional Growth</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">School Community</span>
          </div>
          <button
            type="button"
            onClick={() => setTab(tab === 'register' ? 'preview' : 'register')}
            className="px-4 py-2 text-sm font-semibold rounded-xl byb-glossy-btn text-white transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 min-h-[44px]"
          >
            {tab === 'register' ? 'Quick Role Access' : 'Create Your Account'}
          </button>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Mascot Splash Column */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-[#0B1E47]/90 rounded-3xl border border-sky-400/25 overflow-hidden shadow-2xl">
          <div className="relative h-72 sm:h-80 bg-[#081635]">
            <img
              src={MASCOT_HERO_IMG}
              alt="Bully Your Bestie bulldog mascot in a royal-blue paw hoodie welcoming students outside school"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#061128] via-[#061128]/35 to-transparent flex items-end p-6">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <PawPrint className="w-4 h-4 text-sky-400" />
                  <span>Learn · Support · Grow</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                  You belong here. You make your world.
                </h1>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5 flex-1 flex flex-col justify-between">
            <p className="text-sm sm:text-base text-blue-100/90 leading-relaxed">
              Build confident readers in <strong className="text-white">Mira&apos;s Learning Library</strong> across every reading stage without stigma, walk between 3D classrooms matched to your real schedule, and grow with <strong className="text-white">Mira Reflecta</strong> toward your <strong className="text-white">Vision and Goals</strong>.
            </p>

            <div className="p-4 rounded-2xl bg-[#10295E]/90 border border-sky-400/30 text-xs sm:text-sm space-y-1.5">
              <div className="font-display font-bold text-sky-300 flex items-center gap-2">
                <Library className="w-4 h-4" />
                <span>Three Connected School Pillars</span>
              </div>
              <p className="text-blue-100/90 leading-relaxed">
                <strong className="text-white">Literacy &amp; Learning</strong> (Listen &amp; Read, Sound It Out, Read With Mira), <strong className="text-white">Social &amp; Emotional Development</strong> (No More Living in Loops, Fumbles and Flaws, Wins and Victories), and <strong className="text-white">School Community</strong> (3D Campus, Librarians, Teachers &amp; Guardians).
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-3 border-t border-blue-800/60">
              {CORE_PHILOSOPHY.map((line) => (
                <div key={line} className="text-xs sm:text-sm text-sky-100/85 font-medium leading-snug">
                  — {line}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Interactive Auth & Real Agenda Sign-Up Column */}
        <div className="lg:col-span-7 bg-[#0B1E47]/90 rounded-3xl border border-sky-400/25 p-6 sm:p-8 flex flex-col justify-between shadow-2xl">
          <div>
            {/* Mascot Emblem Header */}
            <div className="flex items-center justify-between gap-4 mb-5">
              <div className="flex items-center gap-3">
                <img
                  src={APP_ICON_IMG}
                  alt="Bully Your Bestie crest"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover ring-2 ring-sky-400/50"
                />
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    {tab === 'login' ? 'Welcome Back!' : tab === 'register' ? 'Create Your Account' : 'Join the Bulldog Family!'}
                  </h2>
                  <p className="text-xs text-sky-200/80">
                    {tab === 'login'
                      ? 'Let’s keep you connected to your classes and goals.'
                      : tab === 'register'
                      ? 'Enter your real school, vision, and exact daily rooms.'
                      : 'Choose a ready-to-explore role or create your own student account.'}
                  </p>
                </div>
              </div>
              <PawPrint className="w-7 h-7 text-sky-400/70 shrink-0 hidden sm:block" />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#071535] border border-blue-900/70 rounded-xl mb-6">
              {(
                [
                  ['preview', 'Enter by Role'],
                  ['register', 'Create Account & Agenda'],
                  ['login', 'Welcome Back (Sign In)'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    setError(null);
                  }}
                  className={`flex-1 py-2.5 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap min-h-[44px] ${
                    tab === key ? 'byb-glossy-btn text-white' : 'text-sky-200/75 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3.5 rounded-xl border border-rose-400/50 bg-rose-950/60 text-rose-100 text-sm">
                {error}
              </div>
            )}

            {tab === 'preview' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PREVIEW_ACCOUNTS.map((acct) => {
                    const Icon = acct.icon;
                    return (
                      <button
                        key={acct.id}
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLogin(acct.id)}
                        className="text-left p-4 rounded-2xl bg-[#0F275C]/85 border border-sky-400/25 hover:border-sky-300 hover:bg-[#143375] transition-all flex flex-col justify-between gap-2 min-h-[104px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-white">{acct.name}</span>
                          <Icon className="w-4 h-4 text-sky-300 shrink-0" />
                        </div>
                        <div className="text-xs font-semibold text-sky-300">{acct.role}</div>
                        <div className="text-xs text-blue-200/80 leading-snug">{acct.detail}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-sky-200 mb-1.5">Account Email</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[46px]"
                      placeholder="maya@horizoncrest.academy"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-200 mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white text-sm min-h-[46px]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl byb-glossy-btn text-white font-bold text-sm min-h-[48px]"
                >
                  {loading ? 'Verifying credentials...' : 'Sign In'}
                </button>
                <div className="flex items-center gap-3 pt-2 text-xs text-sky-200/70">
                  <div className="flex-1 h-px bg-sky-400/25" />
                  <span>OR</span>
                  <div className="flex-1 h-px bg-sky-400/25" />
                </div>
                <button
                  type="button"
                  onClick={() => setTab('register')}
                  className="w-full py-2.5 px-4 rounded-xl border border-sky-400/40 bg-[#0A1C42] hover:bg-[#112A63] text-white font-semibold text-sm min-h-[46px]"
                >
                  Create Your Account
                </button>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-sky-200 mb-1">Display Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[44px]"
                        placeholder="Jordan Rivera"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-sky-200 mb-1">Account Role</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white text-sm min-h-[44px]"
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                      <option value="parent">Parent / Guardian</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-sky-200 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-sky-200 mb-1">Password (8+ chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white text-sm min-h-[44px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-200 mb-1">
                    School Tenant Join Code <span className="text-sky-300/70 font-normal">(optional — e.g., HORIZON-2026 or WILLOW-2026)</span>
                  </label>
                  <input
                    type="text"
                    value={schoolJoinCode}
                    onChange={(e) => setSchoolJoinCode(e.target.value.toUpperCase())}
                    placeholder="Leave blank for default Horizon Crest tenant, or enter your school code"
                    className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 font-mono text-sm min-h-[44px]"
                  />
                </div>

                {role === 'student' && (
                  <div className="p-4 rounded-2xl bg-[#081738] border border-sky-400/25 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Your Real School Name</label>
                        <input
                          type="text"
                          value={realSchoolName}
                          onChange={(e) => setRealSchoolName(e.target.value)}
                          placeholder="e.g., Oakridge Middle School"
                          className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Grade Level</label>
                        <input
                          type="text"
                          value={grade}
                          onChange={(e) => setGrade(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-sky-200 mb-1">
                        Your Personal Vision (No More Living in Loops — what are you working toward?)
                      </label>
                      <input
                        type="text"
                        value={visionStatement}
                        onChange={(e) => setVisionStatement(e.target.value)}
                        placeholder="e.g., Make honor roll, finish robotics club project, and stay focused every day"
                        className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-sm"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-sky-300">
                          Your Exact Daily Classrooms (Your 3D School Follows This Agenda)
                        </span>
                        <button
                          type="button"
                          onClick={addDraftPeriod}
                          className="text-xs text-sky-300 font-semibold inline-flex items-center gap-1 hover:text-white"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Period
                        </button>
                      </div>
                      <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                        {initialAgenda.map((row, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                            <input
                              type="text"
                              value={row.startTime}
                              onChange={(e) => updateDraftPeriod(idx, 'startTime', e.target.value)}
                              placeholder="08:15"
                              className="col-span-2 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-xs font-mono"
                            />
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) => updateDraftPeriod(idx, 'title', e.target.value)}
                              placeholder="Class Name"
                              className="col-span-4 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-xs"
                            />
                            <input
                              type="text"
                              value={row.academyLocation}
                              onChange={(e) => updateDraftPeriod(idx, 'academyLocation', e.target.value)}
                              placeholder="Exact Room (Rm 204)"
                              className="col-span-3 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-xs"
                            />
                            <input
                              type="text"
                              value={row.teacherName}
                              onChange={(e) => updateDraftPeriod(idx, 'teacherName', e.target.value)}
                              placeholder="Teacher"
                              className="col-span-2 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => removeDraftPeriod(idx)}
                              aria-label="Remove period"
                              className="col-span-1 p-1 text-blue-300 hover:text-rose-400 flex justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Guardian Email (Optional Link)</label>
                        <input
                          type="email"
                          value={guardianEmail}
                          onChange={(e) => setGuardianEmail(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-xs"
                        />
                      </div>
                      <label className="flex items-start gap-2 text-xs text-blue-100 cursor-pointer pt-4">
                        <input
                          type="checkbox"
                          checked={guardianConsent}
                          onChange={(e) => setGuardianConsent(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-sky-400"
                        />
                        <span>Parent/guardian approves this account and privacy boundaries.</span>
                      </label>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl byb-glossy-btn text-white font-bold text-sm min-h-[48px]"
                >
                  {loading ? 'Building your real classrooms & account...' : 'Get Started — Launch My School'}
                </button>
              </form>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-blue-900/70 text-xs text-sky-200/70 flex flex-wrap items-center justify-between gap-2">
            <span>Child-Safe Architecture · Zero GPS Tracking · Zero Ads</span>
            <span className="inline-flex items-center gap-1.5">
              <PawPrint className="w-3.5 h-3.5 text-sky-400" />
              BULLY YOUR BESTIE teaches kindness, focus & vision
            </span>
          </div>
        </div>
      </main>
    </div>
  );
};
