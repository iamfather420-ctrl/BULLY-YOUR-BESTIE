import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Heart,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { speakNaturalVoice, stopNaturalVoice } from '../naturalVoice';
import { handleSpotlightLeave, handleSpotlightMove, playUiTone, triggerCelebrationBurst } from '../interactionFx';
import { AFFIRMATION_CATEGORY_LABELS } from '../../shared/gamification';
import type {
  AffirmationCategory,
  AffirmationsPayload,
  DailyAffirmation,
  TodayAffirmationSummary,
} from '../../shared/types';

const CATEGORIES: AffirmationCategory[] = ['confidence', 'focus', 'kindness', 'resilience', 'creativity'];

export const DailyAffirmationCard: React.FC<{
  summary?: TodayAffirmationSummary | null;
  onClaimed?: () => void;
}> = ({ summary, onClaimed }) => {
  const [payload, setPayload] = useState<AffirmationsPayload | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<AffirmationCategory | 'all' | 'favorites' | 'custom'>('all');
  const [reflectionNote, setReflectionNote] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [customText, setCustomText] = useState('');
  const [customCategory, setCustomCategory] = useState<AffirmationCategory>('confidence');
  const [savingCustom, setSavingCustom] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const loadAffirmations = async () => {
    try {
      const res = await apiFetch<AffirmationsPayload>('/api/student/affirmations');
      setPayload(res);
    } catch {
      // handled gracefully via summary fallback
    }
  };

  useEffect(() => {
    loadAffirmations();
    return () => stopNaturalVoice();
  }, []);

  const todayAff: DailyAffirmation | null = payload?.todayAffirmation ?? summary?.todayAffirmation ?? null;
  const claimedToday = payload ? payload.claimedToday : Boolean(summary?.claimedToday);
  const affirmationStreak = payload ? payload.affirmationStreak : summary?.affirmationStreak ?? 0;
  const totalClaimed = payload ? payload.totalClaimed : summary?.totalClaimed ?? 0;

  const speakAffirmation = (aff: DailyAffirmation) => {
    if (speakingId === aff.id) {
      stopNaturalVoice();
      setSpeakingId(null);
      return;
    }
    setFeedback(null);
    setSpeakingId(aff.id);
    void speakNaturalVoice({
      text: aff.text,
      context: 'affirmation',
      rate: 0.96,
      onEnd: () => setSpeakingId((curr) => (curr === aff.id ? null : curr)),
      onError: (msg) => {
        setSpeakingId(null);
        setFeedback(msg);
      },
    });
  };

  const handleClaim = async (ev?: React.MouseEvent<HTMLButtonElement>) => {
    if (!todayAff || claimedToday || claiming) return;
    const anchor = ev?.currentTarget ?? null;
    setClaiming(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; xpEarned: number; affirmationStreak: number; newlyUnlockedBadges?: string[] }>(
        '/api/student/affirmations/claim',
        {
          method: 'POST',
          body: JSON.stringify({
            affirmationId: todayAff.id,
            affirmationText: todayAff.text,
            category: todayAff.category,
            reflectionNote: reflectionNote.trim() || undefined,
          }),
        }
      );
      setReflectionNote('');
      playUiTone('success');
      triggerCelebrationBurst(anchor, 'gold');
      const badgeNote =
        res.newlyUnlockedBadges && res.newlyUnlockedBadges.length > 0
          ? ` Unlocked new badge: ${res.newlyUnlockedBadges.join(', ')}!`
          : '';
      setFeedback(`Affirmation claimed! +${res.xpEarned} XP · ${res.affirmationStreak}-day affirmation streak.${badgeNote}`);
      await loadAffirmations();
      onClaimed?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to claim daily affirmation.');
    } finally {
      setClaiming(false);
    }
  };

  const handleToggleFavorite = async (aff: DailyAffirmation) => {
    playUiTone('tap');
    try {
      await apiFetch(`/api/student/affirmations/${encodeURIComponent(aff.id)}/favorite`, {
        method: 'POST',
        body: JSON.stringify({ text: aff.text, category: aff.category, isCustom: aff.isCustom }),
      });
      await loadAffirmations();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update favorite.');
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customText.trim().length < 6 || savingCustom) return;
    setSavingCustom(true);
    setFeedback(null);
    try {
      await apiFetch('/api/student/affirmations', {
        method: 'POST',
        body: JSON.stringify({ text: customText.trim(), category: customCategory }),
      });
      setCustomText('');
      playUiTone('success');
      triggerCelebrationBurst(null, 'sky');
      setFeedback('Saved your private personal affirmation!');
      await loadAffirmations();
      onClaimed?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save custom affirmation.');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      await apiFetch(`/api/student/affirmations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadAffirmations();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to delete affirmation.');
    }
  };

  const allAffirmations: DailyAffirmation[] = [
    ...(payload?.customAffirmations || []),
    ...(payload?.catalog || []),
  ];

  const filteredList = allAffirmations.filter((item) => {
    if (activeCategory === 'all') return true;
    if (activeCategory === 'favorites') return item.isFavorite;
    if (activeCategory === 'custom') return item.isCustom;
    return item.category === activeCategory;
  });

  if (!todayAff) return null;

  return (
    <>
      <section
        aria-label="Daily Affirmation"
        onMouseMove={handleSpotlightMove}
        onMouseLeave={handleSpotlightLeave}
        className="byb-interactive-card bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 flex flex-col justify-between gap-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Sun className="w-5 h-5 text-amber-500 dark:text-amber-300" />
            </div>
            <div>
              <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                Daily Affirmation · {AFFIRMATION_CATEGORY_LABELS[todayAff.category]}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-blue-200/80 font-mono tabular-nums">
                {affirmationStreak} Day Streak · {totalClaimed} Claimed
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => speakAffirmation(todayAff)}
              aria-label="Read affirmation aloud"
              className="p-2 rounded-xl border border-slate-200 dark:border-sky-400/30 text-slate-600 dark:text-sky-200 hover:bg-slate-50 dark:hover:bg-[#122C63] min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <Volume2 className={`w-4 h-4 ${speakingId === todayAff.id ? 'text-amber-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => handleToggleFavorite(todayAff)}
              aria-label={todayAff.isFavorite ? 'Remove affirmation from favorites' : 'Save affirmation to favorites'}
              className="p-2 rounded-xl border border-slate-200 dark:border-sky-400/30 text-slate-600 dark:text-sky-200 hover:bg-slate-50 dark:hover:bg-[#122C63] min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <Heart className={`w-4 h-4 ${todayAff.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setStudioOpen(true)}
              className="px-3 py-2 rounded-xl border border-sky-400/40 text-xs font-semibold text-[#1D4ED8] dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-[#122C63] whitespace-nowrap min-h-[40px]"
            >
              Affirmation Studio
            </button>
          </div>
        </div>

        <blockquote className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
          “{todayAff.text}”
        </blockquote>

        {claimedToday ? (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700/60 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200">
            <span className="font-semibold inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Today’s affirmation claimed (+10 XP).
              {payload?.todayReflectionNote ? ` Note: “${payload.todayReflectionNote}”` : ''}
            </span>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={reflectionNote}
              onChange={(e) => setReflectionNote(e.target.value)}
              placeholder="Optional: How will you practice this today?"
              maxLength={180}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-slate-50 dark:bg-[#081738] text-xs min-h-[42px]"
            />
            <button
              type="button"
              disabled={claiming}
              onClick={(e) => handleClaim(e)}
              className="px-4 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold whitespace-nowrap min-h-[42px]"
            >
              {claiming ? 'Claiming...' : 'Claim Daily Affirmation (+10 XP)'}
            </button>
          </div>
        )}

        {feedback && (
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{feedback}</div>
        )}
      </section>

      {/* Affirmation Studio Modal */}
      {studioOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Daily Affirmations Studio"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white dark:bg-[#071535] rounded-3xl border border-slate-200 dark:border-sky-400/30 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-blue-900/70 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-amber-500" />
                  Daily Affirmations Studio
                </h2>
                <p className="text-xs text-slate-500 dark:text-blue-200/80">
                  Browse categories, favorite reminders, or write private personal affirmations for your vision.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudioOpen(false)}
                aria-label="Close Affirmation Studio"
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-[#10285C] min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {/* Write Personal Affirmation Form */}
              <form
                onSubmit={handleCreateCustom}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0B1E47] border border-slate-200 dark:border-sky-400/25 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-white inline-flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300" />
                    Write Your Own Private Affirmation
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-blue-200/75">Private to your account</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    minLength={6}
                    maxLength={220}
                    value={customText}
                    onChange={(e) => setCustomText(e.target.value)}
                    placeholder="e.g., I stay calm when math gets tricky and ask for a visual hint."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#081738] text-sm min-h-[42px]"
                  />
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value as AffirmationCategory)}
                    aria-label="Personal affirmation category"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#081738] text-xs font-semibold min-h-[42px]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {AFFIRMATION_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingCustom}
                    className="px-4 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold whitespace-nowrap min-h-[42px]"
                  >
                    {savingCustom ? 'Saving...' : 'Save Affirmation'}
                  </button>
                </div>
              </form>

              {/* Category Filter Bar */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['favorites', 'Favorites'],
                    ['custom', 'My Own'],
                    ...CATEGORIES.map((c) => [c, AFFIRMATION_CATEGORY_LABELS[c]] as const),
                  ] as ReadonlyArray<readonly [AffirmationCategory | 'all' | 'favorites' | 'custom', string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveCategory(key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap min-h-[36px] transition-colors ${
                      activeCategory === key
                        ? 'byb-glossy-btn text-white'
                        : 'bg-slate-100 dark:bg-[#0B1E47] text-slate-700 dark:text-blue-100 border border-slate-200 dark:border-sky-400/20 hover:bg-slate-200 dark:hover:bg-[#122C63]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Affirmation Cards */}
              {filteredList.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-blue-200/80 border border-dashed border-slate-300 dark:border-sky-400/30 rounded-2xl">
                  <BookOpen className="w-5 h-5 mx-auto mb-1.5 opacity-70" />
                  No affirmations in this filter yet. Favorite a card or write your own above!
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredList.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0B1E47] border border-slate-200 dark:border-sky-400/20 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-sky-300">
                          {AFFIRMATION_CATEGORY_LABELS[item.category]}
                          {item.isCustom ? ' · Personal Affirmation' : ' · Curated'}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed">
                          “{item.text}”
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => speakAffirmation(item)}
                          aria-label="Read aloud"
                          className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#122C63] min-h-[36px] min-w-[36px] flex items-center justify-center"
                        >
                          <Volume2 className="w-4 h-4 text-slate-500 dark:text-sky-200" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(item)}
                          aria-label={item.isFavorite ? 'Unfavorite' : 'Favorite'}
                          className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-[#122C63] min-h-[36px] min-w-[36px] flex items-center justify-center"
                        >
                          <Heart className={`w-4 h-4 ${item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                        </button>
                        {item.isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustom(item.id)}
                            aria-label="Delete personal affirmation"
                            className="p-2 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-300 min-h-[36px] min-w-[36px] flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
