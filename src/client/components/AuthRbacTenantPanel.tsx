import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Terminal,
  Users,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  AuthUser,
  RbacRoleInfo,
  SchoolApiKeyRecord,
  TenantPolicySummary,
  TenantUserSummary,
  UserRole,
} from '../../shared/types';

export const AuthRbacTenantPanel: React.FC<{ user: AuthUser }> = ({ user }) => {
  const [currentTenant, setCurrentTenant] = useState<TenantPolicySummary | null>(null);
  const [allTenants, setAllTenants] = useState<TenantPolicySummary[]>([]);
  const [rbacMatrix, setRbacMatrix] = useState<RbacRoleInfo[]>([]);
  const [tenantUsers, setTenantUsers] = useState<TenantUserSummary[]>([]);
  const [apiKeys, setApiKeys] = useState<SchoolApiKeyRecord[]>([]);
  const [allowedScopes, setAllowedScopes] = useState<string[]>([
    'tenant:api_read',
    'teacher:classrooms',
    'teacher:proximity_attendance',
    'admin:audit_read',
  ]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step-up password for privileged admin governance actions
  const [stepUpPassword, setStepUpPassword] = useState('');

  // Provision new isolated school tenant form
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newOrgName, setNewOrgName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newJoinCode, setNewJoinCode] = useState('');
  const [newSessionTtl, setNewSessionTtl] = useState(12);

  // Issue scoped school API key form
  const [keyName, setKeyName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['tenant:api_read']);
  const [expiresDays, setExpiresDays] = useState(90);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<{ apiKey: string; name: string; keyPrefix: string } | null>(
    null
  );
  const [issuedResetToken, setIssuedResetToken] = useState<{
    email: string;
    resetToken: string;
    expiresAt: string;
  } | null>(null);
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);

  // Live directory test output
  const [directoryPreview, setDirectoryPreview] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [curr, schools, matrix, usersRes, keysRes] = await Promise.all([
        apiFetch<{ tenant: TenantPolicySummary }>('/api/tenants/current'),
        apiFetch<{ tenants: TenantPolicySummary[] }>('/api/tenants/schools'),
        apiFetch<{ roles: RbacRoleInfo[] }>('/api/rbac/matrix'),
        apiFetch<{ users: TenantUserSummary[] }>('/api/rbac/users'),
        apiFetch<{ apiKeys: SchoolApiKeyRecord[]; allowedScopes: string[] }>('/api/rbac/api-keys'),
      ]);
      setCurrentTenant(curr.tenant);
      setAllTenants(schools.tenants);
      setRbacMatrix(matrix.roles);
      setTenantUsers(usersRes.users);
      setApiKeys(keysRes.apiKeys);
      if (keysRes.allowedScopes?.length) setAllowedScopes(keysRes.allowedScopes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Auth, RBAC & Multi-Tenant panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRoleChange = async (targetUser: TenantUserSummary, nextRole: UserRole) => {
    setFeedback(null);
    setErrorMsg(null);
    if (!stepUpPassword.trim()) {
      setErrorMsg('Enter your administrator step-up password above before updating user roles.');
      return;
    }
    try {
      const res = await apiFetch<{ revokedSessions: number }>(`/api/rbac/users/${targetUser.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({
          role: nextRole,
          reason: 'Updated via Admin Control Center RBAC panel',
          password: stepUpPassword,
        }),
      });
      setFeedback(
        `Updated ${targetUser.displayName || targetUser.email} to "${nextRole}" and revoked ${res.revokedSessions} active session(s).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update user role.');
    }
  };

  const handleToggleUserStatus = async (targetUser: TenantUserSummary) => {
    setFeedback(null);
    setErrorMsg(null);
    if (!stepUpPassword.trim()) {
      setErrorMsg('Enter your administrator step-up password above before changing account status.');
      return;
    }
    try {
      const nextActive = !targetUser.isActive;
      const res = await apiFetch<{ revokedSessions: number }>(`/api/rbac/users/${targetUser.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: nextActive,
          reason: nextActive ? 'Re-activated via RBAC panel' : 'Deactivated via RBAC panel',
          password: stepUpPassword,
        }),
      });
      setFeedback(
        `${targetUser.displayName || targetUser.email} is now ${nextActive ? 'ACTIVE' : 'DISABLED'}${
          res.revokedSessions ? ` (${res.revokedSessions} active sessions revoked)` : ''
        }.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to change user status.');
    }
  };

  const handleIssuePasswordReset = async (u: TenantUserSummary) => {
    setErrorMsg(null);
    setFeedback(null);
    setIssuedResetToken(null);
    setResetBusyId(u.id);
    try {
      const res = await apiFetch<{
        ok: boolean;
        resetToken: string;
        expiresAt: string;
        revokedSessions: number;
      }>(`/api/admin/users/${u.id}/password-reset-token`, {
        method: 'POST',
        body: JSON.stringify({
          reason: `Admin password recovery issued for ${u.email}`,
          ttlMinutes: 30,
          requireResetImmediately: true,
        }),
      });
      setIssuedResetToken({
        email: u.email,
        resetToken: res.resetToken,
        expiresAt: res.expiresAt,
      });
      setFeedback(
        `Issued single-use 30-minute password recovery token for ${u.email} (revoked ${res.revokedSessions} session(s)).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue password reset token.');
    } finally {
      setResetBusyId(null);
    }
  };

  const handleProvisionTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!stepUpPassword.trim()) {
      setErrorMsg('Enter your administrator step-up password above before provisioning a school tenant.');
      return;
    }
    try {
      const res = await apiFetch<{ tenant: TenantPolicySummary }>('/api/tenants/schools', {
        method: 'POST',
        body: JSON.stringify({
          schoolName: newSchoolName,
          orgName: newOrgName || newSchoolName,
          tenantSlug: newSlug,
          joinCode: newJoinCode,
          sessionTtlHours: newSessionTtl,
          password: stepUpPassword,
        }),
      });
      setNewSchoolName('');
      setNewOrgName('');
      setNewSlug('');
      setNewJoinCode('');
      setFeedback(
        `Provisioned isolated school tenant "${res.tenant.schoolName}" with join code ${res.tenant.joinCode}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to provision new school tenant.');
    }
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? (prev.length > 1 ? prev.filter((s) => s !== scope) : prev) : [...prev, scope]
    );
  };

  const handleIssueApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    setCreatedKeyOnce(null);
    if (!stepUpPassword.trim()) {
      setErrorMsg('Enter your administrator step-up password above before issuing a school API key.');
      return;
    }
    try {
      const res = await apiFetch<{ apiKey: string; name: string; keyPrefix: string }>('/api/rbac/api-keys', {
        method: 'POST',
        body: JSON.stringify({
          name: keyName,
          scopes: selectedScopes,
          expiresInDays: expiresDays,
          password: stepUpPassword,
        }),
      });
      setCreatedKeyOnce({ apiKey: res.apiKey, name: res.name, keyPrefix: res.keyPrefix });
      setKeyName('');
      setFeedback(`Issued scoped school API key "${res.name}" (${res.keyPrefix}). Copy it now — it is hashed at rest.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue API key.');
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/rbac/api-keys/${keyId}/revoke`, { method: 'POST' });
      setFeedback('School API key revoked immediately.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke API key.');
    }
  };

  const handleTestDirectoryApi = async () => {
    setErrorMsg(null);
    try {
      const headers: Record<string, string> = {};
      if (createdKeyOnce?.apiKey) {
        headers['X-API-Key'] = createdKeyOnce.apiKey;
      }
      const res = await apiFetch<any>('/api/v1/tenant/directory', { headers });
      setDirectoryPreview(JSON.stringify(res, null, 2));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Directory integration call failed.');
    }
  };

  if (loading && !currentTenant) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500">
        Loading RBAC, Multi-Tenant School Isolation & API Key governance...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Status Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Multi-Tenant School Isolation Active · SQLite Cross-Tenant Triggers Enforced</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              Core Auth, RBAC & Multi-Tenant Governance
            </h2>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 min-h-[38px] self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh State</span>
          </button>
        </div>

        {/* Step-up authentication password box for privileged actions */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 shrink-0">
            <Lock className="w-4 h-4 text-[#1D4ED8]" />
            <span className="font-semibold">Admin Step-Up Password:</span>
          </div>
          <input
            type="password"
            value={stepUpPassword}
            onChange={(e) => setStepUpPassword(e.target.value)}
            placeholder="Required for role changes, account status, tenant creation & API keys"
            className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <span className="text-[11px] text-slate-500 font-mono">Actor: {user.email}</span>
        </div>

        {feedback && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
            {errorMsg}
          </div>
        )}
        {issuedResetToken && (
          <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-sky-950 dark:text-sky-100 inline-flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-sky-500" />
                One-Time Password Recovery Token for {issuedResetToken.email}
              </span>
              <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300">
                Expires {new Date(issuedResetToken.expiresAt).toLocaleTimeString()}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 font-mono text-xs text-slate-900 dark:text-sky-200 break-all">
                {issuedResetToken.resetToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(issuedResetToken.resetToken).catch(() => {});
                  setFeedback(`Copied recovery token for ${issuedResetToken.email} to clipboard.`);
                }}
                className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold inline-flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Token
              </button>
            </div>
            <p className="text-[11px] text-sky-800 dark:text-sky-300">
              Share this single-use token securely with the account holder. They can enter it under “Have a password recovery token?” on the sign-in screen.
            </p>
          </div>
        )}
      </div>

      {/* Current Tenant Policy Card */}
      {currentTenant && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-slate-500">Current School Tenant</div>
            <div className="font-display font-bold text-base text-slate-900 dark:text-white mt-1">
              {currentTenant.schoolName}
            </div>
            <div className="font-mono text-[11px] text-slate-500 mt-0.5">{currentTenant.schoolId}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-slate-500">School Onboarding Join Code</div>
            <div className="font-mono font-bold text-base text-[#1D4ED8] dark:text-sky-400 mt-1">
              {currentTenant.joinCode}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Slug: {currentTenant.tenantSlug}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-slate-500">Isolation & Session TTL</div>
            <div className="font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 mt-1 uppercase">
              {currentTenant.isolationMode}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Session TTL: {currentTenant.sessionTtlHours}h · API: {currentTenant.apiAccessEnabled ? 'ENABLED' : 'OFF'}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-slate-500">School-Partitioned Totals</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-white mt-1 tabular-nums">
              {currentTenant.activeUsers} Users · {currentTenant.activeClassrooms} Classes
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{currentTenant.activeApiKeys} Active API Keys</div>
          </div>
        </div>
      )}

      {/* Database-Backed 4-Role RBAC Permission Matrix */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Database-Backed RBAC Role & Permission Matrix
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Enforced server-side via SQLite `rbac_roles`, `rbac_permissions`, and `user_role_assignments`. Private
            student journals and Mira chats are blocked from Teacher, Parent, and Admin roles.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rbacMatrix.map((role) => (
            <div
              key={role.roleKey}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-display font-bold text-sm text-slate-900 dark:text-white">{role.displayName}</div>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200">
                  {role.roleKey} · L{role.hierarchyLevel}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{role.description}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {role.permissions.map((p) => (
                  <span
                    key={p.permissionKey}
                    title={p.description}
                    className="font-mono text-[10px] px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-sky-300"
                  >
                    {p.permissionKey}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Same-School Tenant User Governance */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#1D4ED8]" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Same-School User Roles & Session Revocation ({tenantUsers.length})
          </h3>
        </div>
        <p className="text-xs text-slate-500">
          Strictly partitioned to <span className="font-mono">{currentTenant?.schoolId}</span>. Changing a role or
          disabling an account immediately revokes all active Bearer sessions for that user.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Active Sessions</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tenantUsers.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{u.displayName || 'Unclaimed Account'}</div>
                    <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      aria-label={`Role for ${u.displayName || u.email}`}
                      value={u.role}
                      disabled={u.id === user.id || u.role === 'guest'}
                      onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs disabled:opacity-50"
                    >
                      <option value="student">student</option>
                      <option value="teacher">teacher</option>
                      <option value="parent">parent</option>
                      <option value="school">school</option>
                      <option value="admin">admin</option>
                      {u.role === 'guest' && <option value="guest">guest</option>}
                    </select>
                  </td>
                  <td className="py-2.5 pr-3 font-mono">
                    {u.isActive ? (
                      <span className="text-emerald-700 dark:text-emerald-400">ACTIVE</span>
                    ) : (
                      <span className="text-rose-700 dark:text-rose-400">DISABLED</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums">{u.activeSessions}</td>
                  <td className="py-2.5">
                    {u.id !== user.id ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleUserStatus(u)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {u.isActive ? 'Disable & Revoke' : 'Re-Activate'}
                        </button>
                        {u.isActive && u.role !== 'guest' && (
                          <button
                            type="button"
                            disabled={resetBusyId === u.id}
                            onClick={() => handleIssuePasswordReset(u)}
                            className="px-2.5 py-1.5 rounded-lg border border-sky-400/50 text-sky-700 dark:text-sky-300 text-xs font-medium hover:bg-sky-50 dark:hover:bg-sky-950/40 inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {resetBusyId === u.id ? 'Issuing...' : 'Issue Reset Token'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400 font-mono">Current Admin</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Tenant School Provisioning & Scoped API Keys */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* School Tenant Registry + Provisioner */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#1D4ED8]" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Isolated School Tenants ({allTenants.length})
            </h3>
          </div>
          <div className="space-y-2">
            {allTenants.map((t) => (
              <div
                key={t.schoolId}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between gap-2"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{t.schoolName}</div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {t.schoolId} · Join Code: <span className="text-[#1D4ED8] dark:text-sky-400">{t.joinCode}</span>
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-slate-500">
                  <div>{t.activeUsers} users</div>
                  <div className="uppercase text-emerald-700 dark:text-emerald-400">{t.isolationMode}</div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleProvisionTenant} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Provision New Isolated School Tenant</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={newSchoolName}
                onChange={(e) => setNewSchoolName(e.target.value)}
                placeholder="School Name (e.g., Cedar Creek Academy)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
              />
              <input
                type="text"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="District / Org Name (optional)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="Slug (cedar-creek)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono min-h-[38px]"
              />
              <input
                type="text"
                required
                value={newJoinCode}
                onChange={(e) => setNewJoinCode(e.target.value)}
                placeholder="Join Code (CEDAR-2026)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono uppercase min-h-[38px]"
              />
              <input
                type="number"
                min={1}
                max={168}
                value={newSessionTtl}
                onChange={(e) => setNewSessionTtl(Number(e.target.value))}
                placeholder="Session TTL (h)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono min-h-[38px]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px] hover:bg-[#1E40AF]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Isolated School Tenant</span>
            </button>
          </form>
        </div>

        {/* Scoped School API Keys & Integration Tester */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Scoped School API Keys ({apiKeys.filter((k) => k.isActive).length} Active)
              </h3>
            </div>
            <button
              type="button"
              onClick={handleTestDirectoryApi}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Test /api/v1/tenant/directory</span>
            </button>
          </div>

          {createdKeyOnce && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2 text-xs">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                One-Time API Key Created ({createdKeyOnce.name}) — Copy Now
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 p-2 rounded bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-800 font-mono text-[11px] break-all">
                  {createdKeyOnce.apiKey}
                </code>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(createdKeyOnce.apiKey)}
                  className="px-2.5 py-2 rounded-lg bg-amber-700 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleIssueApiKey} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Key Name (e.g., District SIS Sync)"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs min-h-[38px]"
              />
              <input
                type="number"
                min={1}
                max={365}
                value={expiresDays}
                onChange={(e) => setExpiresDays(Number(e.target.value))}
                placeholder="Expires (days)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono min-h-[38px]"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allowedScopes.map((scope) => {
                const active = selectedScopes.includes(scope);
                return (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => toggleScope(scope)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                      active
                        ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/50 text-[#1D4ED8] dark:text-sky-300 font-semibold'
                        : 'border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {scope}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold min-h-[40px]"
            >
              Generate Hashed Scoped API Key
            </button>
          </form>

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            {apiKeys.length === 0 ? (
              <p className="text-xs text-slate-500">No school API keys issued yet for {currentTenant?.schoolName}.</p>
            ) : (
              apiKeys.map((k) => (
                <div
                  key={k.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {k.name}{' '}
                      <span className="font-mono text-[11px] text-slate-500">({k.keyPrefix}…)</span>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                      Scopes: {k.scopes.join(', ')} · {k.isActive ? 'ACTIVE' : 'REVOKED'}
                    </div>
                  </div>
                  {k.isActive && (
                    <button
                      type="button"
                      onClick={() => handleRevokeApiKey(k.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {directoryPreview && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono text-slate-500">Live /api/v1/tenant/directory Response:</div>
              <pre className="p-3 rounded-xl bg-slate-950 text-sky-200 font-mono text-[11px] overflow-x-auto max-h-48">
                {directoryPreview}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
