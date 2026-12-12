import React, { useEffect, useState } from 'react';
import {
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Library,
  Lock,
  Mail,
  PawPrint,
  Plus,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import { handleSpotlightLeave, handleSpotlightMove, playUiTone } from '../interactionFx';
import type { AppAdminConfig, AuthUser } from '../../shared/types';
import { CORE_PHILOSOPHY } from '../../shared/curriculum';

const APP_ICON_IMG = '/src/assets/images/bully_bestie_icon_1795892817722.jpg';
const MASCOT_HERO_IMG = '/src/assets/images/bulldog_mascot_hero_1795892818721.jpg';

interface DraftPeriod {
  periodNum: number;
  startTime: string;
  endTime: string;
  title: string;
  academyLocation: string;
  teacherName: string;
}

const STARTER_AGENDA: DraftPeriod[] = [
  { periodNum: 1, startTime: '08:15', endTime: '09:05', title: 'Mathematics', academyLocation: 'Room 204', teacherName: '' },
  { periodNum: 2, startTime: '09:10', endTime: '10:00', title: 'Science Lab', academyLocation: 'Lab 112', teacherName: '' },
  { periodNum: 3, startTime: '10:05', endTime: '10:55', title: 'English & Reading', academyLocation: 'Room 108', teacherName: '' },
];

export const AuthGate: React.FC<{
  onAuthenticated: (user: AuthUser) => void;
  initialNotice?: string | null;
  appConfig?: AppAdminConfig | null;
}> = ({ onAuthenticated, initialNotice, appConfig }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');

  // Sign-In state (always blank — no pre-filled fake accounts)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Registration state (always blank — real person enters their own details)
  const [regName, setRegName] = useState('');
  const [regRole, setRegRole] = useState<'student' | 'teacher' | 'parent' | 'school'>('student');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [grade, setGrade] = useState('Grade 6');
  const [realSchoolName, setRealSchoolName] = useState('');
  const [schoolJoinCode, setSchoolJoinCode] = useState('');
  const [visionStatement, setVisionStatement] = useState('');
  const [initialAgenda, setInitialAgenda] = useState<DraftPeriod[]>(STARTER_AGENDA);
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [studentEmail, setStudentEmail] = useState('');

  // Inline password recovery token state
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  // First-run App Admin owner claim state
  const [adminClaimStatus, setAdminClaimStatus] = useState<{ claimRequired: boolean; ownerEmail: string } | null>(null);
  const [showAdminClaim, setShowAdminClaim] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirm, setOwnerConfirm] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialNotice || null);

  useEffect(() => {
    if (initialNotice) setNotice(initialNotice);
  }, [initialNotice]);

  useEffect(() => {
    let active = true;
    apiFetch<{ claimRequired: boolean; ownerEmail: string }>('/api/auth/admin-claim-status', { timeoutMs: 4000 })
      .then((res) => {
        if (active) setAdminClaimStatus(res);
      })
      .catch(() => {
        // Non-blocking status check
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (regName.trim().length < 2) {
      setError('Please enter your real name (at least 2 characters).');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match. Please re-enter to confirm.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: regEmail.trim(),
          password: regPassword,
          displayName: regName.trim(),
          role: regRole,
          grade: regRole === 'student' ? grade : undefined,
          realSchoolName: regRole === 'student' ? realSchoolName.trim() : undefined,
          schoolJoinCode: schoolJoinCode.trim() || undefined,
          visionStatement: regRole === 'student' ? visionStatement.trim() : undefined,
          initialAgenda: regRole === 'student' ? initialAgenda : undefined,
          guardianEmail: regRole === 'student' ? guardianEmail.trim() || undefined : undefined,
          guardianConsent: regRole === 'student' ? guardianConsent : undefined,
          studentEmail: regRole === 'parent' ? studentEmail.trim() || undefined : undefined,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestDemo = async () => {
    setError(null);
    setNotice(null);
    setGuestLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/guest', {
        method: 'POST',
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Guest Demo is currently unavailable.');
    } finally {
      setGuestLoading(false);
    }
  };

  const handlePasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const targetEmail = (recoveryEmail || loginEmail).trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setError('Please enter your account email address to complete password recovery.');
      return;
    }
    if (recoveryPassword.length < 10 || !/[A-Za-z]/.test(recoveryPassword) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(recoveryPassword)) {
      setError('New password must be at least 10 characters and include both letters and a number or symbol.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setError('Recovery passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>('/api/auth/password-reset/complete', {
        method: 'POST',
        body: JSON.stringify({
          email: targetEmail,
          resetToken: recoveryToken.trim(),
          newPassword: recoveryPassword,
        }),
      });
      setShowRecovery(false);
      setLoginEmail(targetEmail);
      setRecoveryEmail('');
      setRecoveryToken('');
      setRecoveryPassword('');
      setRecoveryConfirm('');
      setNotice(res.message || 'Password updated. Sign in with your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!adminClaimStatus?.ownerEmail) return;
    if (ownerName.trim().length < 2) {
      setError('Enter your real name for the App Admin account.');
      return;
    }
    if (ownerPassword.length < 10) {
      setError('App Admin password must be at least 10 characters long.');
      return;
    }
    if (ownerPassword !== ownerConfirm) {
      setError('App Admin passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/admin-claim', {
        method: 'POST',
        body: JSON.stringify({
          email: adminClaimStatus.ownerEmail,
          displayName: ownerName.trim(),
          password: ownerPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete App Admin setup.');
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
    <div
      data-accent-theme={appConfig?.accentTheme || 'obsidian-violet'}
      className="min-h-screen bg-[#070816] text-slate-100 flex flex-col relative overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 18% 10%, rgba(124, 58, 237, 0.30), transparent 46%), radial-gradient(circle at 84% 16%, rgba(59, 130, 246, 0.24), transparent 44%), radial-gradient(circle at 50% 92%, rgba(79, 70, 229, 0.18), transparent 48%)',
        }}
      />

      <header className="relative z-10 w-full border-b border-violet-500/20 bg-[#0B0F26]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 shrink-0">
            <img
              src={APP_ICON_IMG}
              alt="Bully Your Bestie app icon"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover ring-2 ring-sky-400/50 shadow-md"
            />
            <span className="font-display text-xl font-extrabold tracking-tight byb-metallic-text whitespace-nowrap">
              {appConfig?.appName || 'BULLY YOUR BESTIE'}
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
            onClick={() => {
              playUiTone('tap');
              setTab(tab === 'register' ? 'login' : 'register');
              setError(null);
              setNotice(null);
            }}
            className="px-4 py-2 text-sm font-semibold rounded-xl byb-glossy-btn text-white transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 min-h-[44px]"
          >
            {tab === 'register' ? 'Sign In' : 'Create Account'}
          </button>
        </div>
      </header>

      {appConfig?.maintenanceNotice?.trim() && (
        <div className="relative z-10 bg-amber-500/15 border-b border-amber-400/35 px-4 py-2 text-center text-xs font-medium text-amber-200">
          {appConfig.maintenanceNotice}
        </div>
      )}

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Mascot Splash Column */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-[#101533]/92 rounded-3xl border border-violet-400/25 overflow-hidden shadow-2xl">
          <div className="relative h-72 sm:h-80 bg-[#0A0E24]">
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
                  <span>{appConfig?.heroBannerNote?.trim() || 'Learn · Support · Grow'}</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                  {appConfig?.tagline?.trim() || 'You belong here. You make your world.'}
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

        {/* Right Real Authentication Column */}
        <div className="lg:col-span-7 bg-[#101533]/92 rounded-3xl border border-violet-400/25 p-6 sm:p-8 flex flex-col justify-between shadow-2xl">
          <div>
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
                    {tab === 'login' ? 'Sign In to Your Account' : 'Create Your Account'}
                  </h2>
                  <p className="text-xs text-sky-200/80">
                    {tab === 'login'
                      ? 'Sign in with your real email and password to access your school portal.'
                      : 'Register as a Student, Teacher, Parent, or School with your own real name.'}
                  </p>
                </div>
              </div>
              <PawPrint className="w-7 h-7 text-sky-400/70 shrink-0 hidden sm:block" />
            </div>

            {/* Two-Tab Real Auth Switcher */}
            <div className="flex items-center gap-1 p-1 bg-[#071535] border border-blue-900/70 rounded-xl mb-6">
              {(
                [
                  ['login', 'Sign In'],
                  ['register', 'Create Account'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    playUiTone('tap');
                    setTab(key);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex-1 py-2.5 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap min-h-[44px] ${
                    tab === key ? 'byb-glossy-btn text-white' : 'text-sky-200/75 hover:text-white hover:bg-[#0D224F]/60'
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

            {notice && (
              <div role="status" className="mb-4 p-3.5 rounded-xl border border-emerald-400/50 bg-emerald-950/60 text-emerald-100 text-sm">
                {notice}
              </div>
            )}

            {tab === 'login' && (
              <div key="tab-login" className="space-y-4 byb-section-enter">
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="byb-login-email" className="block text-xs font-semibold text-sky-200 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="byb-login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[46px]"
                        placeholder="you@school.edu"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="byb-login-password" className="block text-xs font-semibold text-sky-200 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="byb-login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[46px]"
                        placeholder="Enter your password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-sky-300 hover:text-white p-1"
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading || guestLoading}
                    className="w-full py-3 px-4 rounded-xl byb-glossy-btn text-white font-bold text-sm min-h-[48px] disabled:opacity-60"
                  >
                    {loading ? 'Verifying credentials...' : 'Sign In'}
                  </button>
                </form>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      playUiTone('tap');
                      setShowRecovery((prev) => !prev);
                      setShowAdminClaim(false);
                      setError(null);
                    }}
                    className="text-sky-300 hover:text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{showRecovery ? 'Hide password recovery' : 'Have a password recovery token?'}</span>
                  </button>

                  {adminClaimStatus?.claimRequired && (
                    <button
                      type="button"
                      onClick={() => {
                        playUiTone('tap');
                        setShowAdminClaim((prev) => !prev);
                        setShowRecovery(false);
                        setError(null);
                      }}
                      className="text-violet-300 hover:text-white font-semibold inline-flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{showAdminClaim ? 'Hide App Admin setup' : 'App Admin First-Time Setup'}</span>
                    </button>
                  )}
                </div>

                {/* Inline Password Recovery Panel */}
                {showRecovery && (
                  <form
                    onSubmit={handlePasswordRecovery}
                    className="p-4 rounded-2xl bg-[#081738] border border-sky-400/30 space-y-3"
                  >
                    <div className="text-xs font-bold text-sky-200 flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-sky-400" />
                      <span>Complete Password Recovery</span>
                    </div>
                    <p className="text-xs text-sky-200/75 leading-relaxed">
                      Enter your account email and the one-time recovery token issued by your school or App Admin, then choose a new password (10+ chars with letters and a number/symbol).
                    </p>
                    <input
                      type="email"
                      required
                      value={recoveryEmail || loginEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="Your account email (e.g., you@school.edu)"
                      className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-xs min-h-[42px]"
                    />
                    <input
                      type="text"
                      required
                      value={recoveryToken}
                      onChange={(e) => setRecoveryToken(e.target.value)}
                      placeholder="Paste one-time recovery token (byb_prt_...)"
                      className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 font-mono text-xs min-h-[42px]"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="password"
                        required
                        minLength={10}
                        value={recoveryPassword}
                        onChange={(e) => setRecoveryPassword(e.target.value)}
                        placeholder="New password (10+ chars)"
                        className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-xs min-h-[42px]"
                      />
                      <input
                        type="password"
                        required
                        minLength={10}
                        value={recoveryConfirm}
                        onChange={(e) => setRecoveryConfirm(e.target.value)}
                        placeholder="Confirm new password"
                        className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-xs min-h-[42px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs min-h-[42px]"
                    >
                      {loading ? 'Updating password...' : 'Save New Password'}
                    </button>
                  </form>
                )}

                {/* First-Run App Admin Owner Claim Panel */}
                {showAdminClaim && adminClaimStatus?.claimRequired && (
                  <form
                    onSubmit={handleAdminClaim}
                    className="p-4 rounded-2xl bg-[#14103B] border border-fuchsia-400/40 space-y-3"
                  >
                    <div className="text-xs font-bold text-fuchsia-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-fuchsia-400" />
                      <span>First-Time App Admin Setup</span>
                    </div>
                    <p className="text-xs text-violet-100/80 leading-relaxed">
                      Set your real name and private password (10+ characters) for the App Admin owner account. Once claimed, this setup screen locks automatically.
                    </p>
                    <div>
                      <label className="block text-[11px] font-semibold text-violet-200 mb-1">App Admin Email</label>
                      <input
                        type="email"
                        readOnly
                        value={adminClaimStatus.ownerEmail}
                        className="w-full px-3 py-2 rounded-lg border border-violet-400/30 bg-[#0A0E26] text-violet-200 font-mono text-xs min-h-[40px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-violet-200 mb-1">Your Real Name</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="Enter your real name"
                        className="w-full px-3 py-2 rounded-lg border border-violet-400/30 bg-[#0E1842] text-white placeholder:text-violet-300/50 text-xs min-h-[40px]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="relative">
                        <input
                          type={showOwnerPassword ? 'text' : 'password'}
                          required
                          minLength={10}
                          value={ownerPassword}
                          onChange={(e) => setOwnerPassword(e.target.value)}
                          placeholder="Choose password (10+ chars)"
                          className="w-full pl-3 pr-9 py-2 rounded-lg border border-violet-400/30 bg-[#0E1842] text-white placeholder:text-violet-300/50 text-xs min-h-[40px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOwnerPassword((prev) => !prev)}
                          aria-label={showOwnerPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-violet-300 hover:text-white"
                        >
                          {showOwnerPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <input
                        type={showOwnerPassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        value={ownerConfirm}
                        onChange={(e) => setOwnerConfirm(e.target.value)}
                        placeholder="Confirm password"
                        className="w-full px-3 py-2 rounded-lg border border-violet-400/30 bg-[#0E1842] text-white placeholder:text-violet-300/50 text-xs min-h-[40px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs min-h-[42px]"
                    >
                      {loading ? 'Securing App Admin account...' : 'Claim App Admin & Sign In'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === 'register' && (
              <form key="tab-register" onSubmit={handleRegister} className="space-y-3.5 byb-section-enter">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="byb-reg-name" className="block text-xs font-semibold text-sky-200 mb-1">
                      Your Real Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="byb-reg-name"
                        type="text"
                        required
                        minLength={2}
                        autoComplete="name"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[44px]"
                        placeholder="Enter your full name"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="byb-reg-role" className="block text-xs font-semibold text-sky-200 mb-1">
                      Account Role
                    </label>
                    <select
                      id="byb-reg-role"
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as 'student' | 'teacher' | 'parent' | 'school')}
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white text-sm min-h-[44px]"
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                      <option value="parent">Parent / Guardian</option>
                      <option value="school">School Administrator</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="byb-reg-email" className="block text-xs font-semibold text-sky-200 mb-1">
                      Email Address
                    </label>
                    <input
                      id="byb-reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@school.edu"
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="byb-reg-schoolcode" className="block text-xs font-semibold text-sky-200 mb-1">
                      School Join Code <span className="text-sky-300/70 font-normal">(optional)</span>
                    </label>
                    <input
                      id="byb-reg-schoolcode"
                      type="text"
                      value={schoolJoinCode}
                      onChange={(e) => setSchoolJoinCode(e.target.value.toUpperCase())}
                      placeholder="Enter school code if provided"
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 font-mono text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="byb-reg-password" className="block text-xs font-semibold text-sky-200 mb-1">
                      Password (8+ characters)
                    </label>
                    <div className="relative">
                      <input
                        id="byb-reg-password"
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full pl-3 pr-10 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((prev) => !prev)}
                        aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-sky-300 hover:text-white"
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="byb-reg-confirm" className="block text-xs font-semibold text-sky-200 mb-1">
                      Confirm Password
                    </label>
                    <input
                      id="byb-reg-confirm"
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full px-3 py-2 rounded-xl border border-sky-400/30 bg-[#0D224F] text-white placeholder:text-blue-300/60 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                {regRole === 'parent' && (
                  <div className="p-3.5 rounded-2xl bg-[#081738] border border-sky-400/25 space-y-1.5">
                    <label htmlFor="byb-reg-student-email" className="block text-xs font-semibold text-sky-200">
                      Child&apos;s Student Email <span className="text-sky-300/70 font-normal">(optional — links immediately)</span>
                    </label>
                    <input
                      id="byb-reg-student-email"
                      type="email"
                      value={studentEmail}
                      onChange={(e) => setStudentEmail(e.target.value)}
                      placeholder="student@school.edu"
                      className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-sm"
                    />
                  </div>
                )}

                {regRole === 'student' && (
                  <div className="p-4 rounded-2xl bg-[#081738] border border-sky-400/25 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Your Real School Name</label>
                        <input
                          type="text"
                          value={realSchoolName}
                          onChange={(e) => setRealSchoolName(e.target.value)}
                          placeholder="Enter the school you attend"
                          className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Grade Level</label>
                        <input
                          type="text"
                          value={grade}
                          onChange={(e) => setGrade(e.target.value)}
                          placeholder="Grade 6"
                          className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-sky-200 mb-1">
                        Your Personal Vision <span className="text-sky-300/70 font-normal">(what are you working toward?)</span>
                      </label>
                      <input
                        type="text"
                        value={visionStatement}
                        onChange={(e) => setVisionStatement(e.target.value)}
                        placeholder="e.g., Make honor roll, finish robotics club, and stay focused every day"
                        className="w-full px-3 py-2 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/60 text-sm"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-sky-300">
                          Your Daily Classrooms (Your 3D School Follows This Agenda)
                        </span>
                        <button
                          type="button"
                          onClick={addDraftPeriod}
                          className="text-xs text-sky-300 font-semibold inline-flex items-center gap-1 hover:text-white"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Period
                        </button>
                      </div>
                      <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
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
                              className="col-span-4 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/50 text-xs"
                            />
                            <input
                              type="text"
                              value={row.academyLocation}
                              onChange={(e) => updateDraftPeriod(idx, 'academyLocation', e.target.value)}
                              placeholder="Room"
                              className="col-span-3 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/50 text-xs"
                            />
                            <input
                              type="text"
                              value={row.teacherName}
                              onChange={(e) => updateDraftPeriod(idx, 'teacherName', e.target.value)}
                              placeholder="Teacher"
                              className="col-span-2 px-2 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/50 text-xs"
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
                        <label className="block text-xs font-semibold text-sky-200 mb-1">Guardian Email (Optional)</label>
                        <input
                          type="email"
                          value={guardianEmail}
                          onChange={(e) => setGuardianEmail(e.target.value)}
                          placeholder="parent@example.com"
                          className="w-full px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#0E2456] text-white placeholder:text-blue-300/50 text-xs"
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
                  disabled={loading || guestLoading}
                  className="w-full py-3 px-4 rounded-xl byb-glossy-btn text-white font-bold text-sm min-h-[48px] disabled:opacity-60"
                >
                  {loading ? 'Creating your account...' : 'Create Account & Launch'}
                </button>
              </form>
            )}

            {/* Sandboxed Guest Demo Option (respects App Admin feature flag) */}
            {appConfig?.featureFlags?.guestDemoEnabled !== false ? (
              <div className="mt-6 pt-5 border-t border-violet-400/20 space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-200/70">
                  Just exploring?
                </div>
                <button
                  type="button"
                  disabled={loading || guestLoading}
                  onMouseMove={handleSpotlightMove}
                  onMouseLeave={handleSpotlightLeave}
                  onClick={() => {
                    playUiTone('tap');
                    handleGuestDemo();
                  }}
                  className="group byb-interactive-card w-full text-left p-4 rounded-2xl bg-[#161D45]/85 border border-amber-400/35 hover:border-amber-300/75 hover:bg-[#1E275B] flex items-center justify-between gap-4 disabled:opacity-60"
                >
                  <div className="relative z-10 space-y-1">
                    <div className="font-bold text-sm text-white group-hover:text-amber-100 transition-colors">
                      {guestLoading ? 'Opening Guest Demo...' : 'Explore as Guest Demo'}
                    </div>
                    <p className="text-xs text-slate-300/85 leading-snug">
                      Try the 3D campus, interactive bedroom, avatar studio, and learning library in a sandboxed session. No personal name is attached.
                    </p>
                  </div>
                  <span className="relative z-10 w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-300/35 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                    <Compass className="w-5 h-5 text-amber-200" />
                  </span>
                </button>
              </div>
            ) : (
              <div className="mt-6 pt-4 border-t border-violet-400/20 text-xs text-slate-400">
                Guest Demo sessions are currently paused by the App Administrator. Please sign in or create an account above.
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-blue-900/70 text-xs text-sky-200/70 flex flex-wrap items-center justify-between gap-2">
            <span>Child-Safe Architecture · Zero GPS Tracking · Zero Ads</span>
            <span className="inline-flex items-center gap-1.5">
              <PawPrint className="w-3.5 h-3.5 text-sky-400" />
              BULLY YOUR BESTIE teaches kindness, focus &amp; vision
            </span>
          </div>
        </div>
      </main>
    </div>
  );
};
