import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Compass,
  Crown,
  Flame,
  Gamepad2,
  Globe,
  Heart,
  Lock,
  Sparkles,
  Sun,
  Target,
  Trophy,
} from 'lucide-react';
import { apiFetch } from '../api';
import { BADGE_CATEGORY_LABELS } from '../../shared/gamification';
import type { BadgeCategory, BadgeTier, GamificationBadge } from '../../shared/types';

function BadgeIcon({ iconKey, className }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case 'flame':
      return <Flame className={className} />;
    case 'calendar':
      return <Calendar className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'heart':
      return <Heart className={className} />;
    case 'crown':
      return <Crown className={className} />;
    default:
      return <Award className={className} />;
  }
}

const TIER_STYLES: Record<BadgeTier, { ring: string; label: string; iconBg: string }> = {
  bronze: {
    ring: 'border-amber-600/40 dark:border-amber-500/40',
    label: 'Bronze',
    iconBg: 'bg-amber-600/15 text-amber-700 dark:text-amber-300',
  },
  silver: {
    ring: 'border-slate-400/50 dark:border-slate-300/40',
    label: 'Silver',
    iconBg: 'bg-slate-400/20 text-slate-700 dark:text-slate-200',
  },
  gold: {
    ring: 'border-amber-400/60 dark:border-amber-300/50',
    label: 'Gold',
    iconBg: 'bg-amber-400/20 text-amber-600 dark:text-amber-300',
  },
  platinum: {
    ring: 'border-sky-400/60 dark:border-sky-300/60',
    label: 'Platinum',
    iconBg: 'bg-sky-500/20 text-[#1D4ED8] dark:text-sky-300',
  },
};

type FilterMode = 'all' | 'unlocked' | 'in_progress' | BadgeCategory;

export const GamificationBadgeVault: React.FC<{
  onEquipChanged?: () => void;
}> = ({ onEquipChanged }) => {
  const [badges, setBadges] = useState<GamificationBadge[]>([]);
  const [unlockedCount, setUnlockedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [equippingKey, setEquippingKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBadges = async () => {
    try {
      const res = await apiFetch<{
        badges: GamificationBadge[];
        unlockedCount: number;
        totalCount: number;
      }>('/api/student/badges');
      setBadges(res.badges || []);
      setUnlockedCount(res.unlockedCount || 0);
      setTotalCount(res.totalCount || 0);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBadges();
  }, []);

  const handleEquip = async (badge: GamificationBadge) => {
    if (!badge.unlocked || equippingKey) return;
    setEquippingKey(badge.key);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/student/badges/${encodeURIComponent(badge.key)}/equip`, {
        method: 'POST',
      });
      setStatusMsg(`Equipped “${badge.title}” as your featured profile badge!`);
      await loadBadges();
      onEquipChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to equip badge.');
    } finally {
      setEquippingKey(null);
    }
  };

  const completionPct = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;
  const equippedBadge = badges.find((b) => b.equipped) || null;

  const filtered = badges.filter((b) => {
    if (filter === 'all') return true;
    if (filter === 'unlocked') return b.unlocked;
    if (filter === 'in_progress') return !b.unlocked;
    return b.category === filter;
  });

  return (
    <section
      aria-label="Gamification Badges Vault"
      className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
            Evidence-Backed Gamification Badges · Permanent & Non-Shaming
          </p>
          <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
            My Badge Vault
          </h2>
          <p className="text-xs text-slate-500 dark:text-blue-200/80 mt-0.5">
            Earn badges automatically through real attendance, SMART goals, broken loops, daily affirmations, worlds, and kindness.
          </p>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <div className="text-[11px] text-slate-500 dark:text-blue-200/80">Unlocked</div>
            <div className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {unlockedCount} / {totalCount} ({completionPct}%)
            </div>
          </div>
          {equippedBadge && (
            <div className="px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-sky-400/35 text-left">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-sky-300">
                Featured Badge
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mt-0.5">
                <BadgeIcon iconKey={equippedBadge.iconKey} className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{equippedBadge.title}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['all', `All (${badges.length})`],
            ['unlocked', `Unlocked (${unlockedCount})`],
            ['in_progress', `In Progress (${Math.max(0, badges.length - unlockedCount)})`],
            ...(Object.keys(BADGE_CATEGORY_LABELS) as BadgeCategory[]).map(
              (cat) => [cat, BADGE_CATEGORY_LABELS[cat]] as const
            ),
          ] as ReadonlyArray<readonly [FilterMode, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap min-h-[36px] transition-colors ${
              filter === key
                ? 'byb-glossy-btn text-white'
                : 'bg-slate-100 dark:bg-[#081738] text-slate-700 dark:text-blue-100 border border-slate-200 dark:border-sky-400/20 hover:bg-slate-200 dark:hover:bg-[#122C63]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-500 dark:text-blue-200/80 py-6">Evaluating live badge progress...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((badge) => {
            const tierStyle = TIER_STYLES[badge.tier];
            const pct = Math.min(100, Math.round((badge.progressCurrent / Math.max(1, badge.progressTarget)) * 100));
            return (
              <div
                key={badge.key}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-colors ${
                  badge.unlocked
                    ? `bg-slate-50 dark:bg-[#081738] ${tierStyle.ring}`
                    : 'bg-slate-50/60 dark:bg-[#06122B]/80 border-slate-200/80 dark:border-blue-900/60 opacity-90'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                        badge.unlocked
                          ? `${tierStyle.iconBg} ${tierStyle.ring}`
                          : 'bg-slate-200/70 dark:bg-[#0B1E47] text-slate-400 border-slate-300/60 dark:border-blue-900'
                      }`}
                    >
                      {badge.unlocked ? (
                        <BadgeIcon iconKey={badge.iconKey} className="w-5 h-5" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                    </div>
                    <div className="text-right text-[11px] font-medium text-slate-500 dark:text-blue-200/80">
                      <span>
                        {tierStyle.label} · {BADGE_CATEGORY_LABELS[badge.category]}
                      </span>
                      <div className="font-mono text-[#1D4ED8] dark:text-sky-300 font-bold tabular-nums">
                        +{badge.xpReward} XP
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {badge.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-blue-200/80 mt-0.5 leading-relaxed">
                      {badge.description}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-blue-200/75">
                      <span>{badge.progressLabel}</span>
                      <span className="font-mono tabular-nums">
                        {Math.min(badge.progressCurrent, badge.progressTarget)} / {badge.progressTarget}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-[#122C63] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          badge.unlocked
                            ? 'bg-gradient-to-r from-emerald-500 to-sky-400'
                            : 'bg-[#1D4ED8] dark:bg-sky-400'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/70 dark:border-blue-900/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-slate-400">
                    {badge.unlocked && badge.unlockedAt
                      ? `Earned ${badge.unlockedAt.slice(0, 10)}`
                      : `${pct}% complete`}
                  </span>
                  {badge.unlocked ? (
                    <button
                      type="button"
                      disabled={badge.equipped || equippingKey === badge.key}
                      onClick={() => handleEquip(badge)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap min-h-[36px] inline-flex items-center gap-1 ${
                        badge.equipped
                          ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-400/35'
                          : 'byb-glossy-btn text-white'
                      }`}
                    >
                      {badge.equipped ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Equipped
                        </>
                      ) : equippingKey === badge.key ? (
                        'Equipping...'
                      ) : (
                        'Equip on Profile'
                      )}
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-blue-200/70">
                      Keep going
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
