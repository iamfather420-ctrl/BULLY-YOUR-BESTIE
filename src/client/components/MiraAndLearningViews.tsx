import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  Headphones,
  Mic,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  AMBIENT_SOUNDSCAPE_OPTIONS,
  handleSpotlightLeave,
  handleSpotlightMove,
  playUiTone,
  startAmbientSoundscape,
  stopAmbientSoundscape,
  type AmbientSoundscapeId,
} from '../interactionFx';
import { speakNaturalVoice, stopNaturalVoice, VOICE_STYLE_OPTIONS } from '../naturalVoice';
import {
  CREATIVITY_BOOST_PACKS,
  DEFAULT_MIRA_EXPERIENCE_CONFIG,
  EDUCATION_QUALITY_PACKS,
  EMOTIONAL_REALISM_PACKS,
  IMMERSION_LEVELS,
  INTERACTION_MECHANICS_PACKS,
  PERSONALITY_PROMPT_PACKS,
  SUBJECT_PROMPT_PACKS,
  VISUAL_STYLE_PACKS,
  WORLD_BUILDING_PROMPT_PACKS,
  sanitizeExperienceConfig,
  type MiraExperienceConfig,
} from '../../shared/promptPacks';
import type { AvatarConfig, LearningMemoryItem, LearningPreference, MiraChatMessage } from '../../shared/types';

const MIRA_IMG = '/src/assets/images/mira_companion_portrait_1795887518542.jpg';
const MIRA_EXPERIENCE_STORAGE_KEY = 'byb_mira_experience_v1';

const STARTER_PROMPTS = [
  { label: 'Math Hint (8 × 7)', subject: 'Mathematics', text: "What's 8 times 7? Can we work it out together?" },
  { label: 'Equivalent Fractions', subject: 'Mathematics', text: 'I am stuck on equivalent fractions. Can you show me visually?' },
  { label: 'Science Bridges', subject: 'Science', text: 'Why do triangles hold more weight than flat paper on a bridge?' },
  { label: 'History Time-Scene', subject: 'History', text: 'Bring the invention of the printing press to life like a vivid scene!' },
  { label: 'Organize Homework', subject: 'Study Skills', text: 'Help me make a 20-minute after-school homework plan before arcade time.' },
];

const MOOD_STYLES: Record<string, { label: string; ring: string; tint: string }> = {
  warm: { label: 'Warm & Ready', ring: 'ring-sky-400/75', tint: 'text-sky-200' },
  curious: { label: 'Curious Explorer', ring: 'ring-cyan-400/80', tint: 'text-cyan-200' },
  encouraging: { label: 'Encouraging Guide', ring: 'ring-emerald-400/80', tint: 'text-emerald-200' },
  celebratory: { label: 'Celebrating Your Win', ring: 'ring-amber-400/85', tint: 'text-amber-200' },
  calm: { label: 'Calm & Focused', ring: 'ring-indigo-400/80', tint: 'text-indigo-200' },
  excited: { label: 'Energized Discovery', ring: 'ring-orange-400/85', tint: 'text-orange-200' },
};

function loadSavedExperienceConfig(): MiraExperienceConfig {
  if (typeof window === 'undefined') return DEFAULT_MIRA_EXPERIENCE_CONFIG;
  try {
    const raw = localStorage.getItem(MIRA_EXPERIENCE_STORAGE_KEY);
    if (!raw) return DEFAULT_MIRA_EXPERIENCE_CONFIG;
    return sanitizeExperienceConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_MIRA_EXPERIENCE_CONFIG;
  }
}

export const MiraReflectaView: React.FC<{
  initialPrompt?: { text: string; subject: string } | null;
  onClearInitialPrompt?: () => void;
  onOpenSafetyReport: () => void;
}> = ({ initialPrompt, onClearInitialPrompt, onOpenSafetyReport }) => {
  const [availability, setAvailability] = useState<{ configured: boolean; model: string }>({ configured: true, model: 'gemini-4-hydrogen' });
  const [subject, setSubject] = useState('Mathematics');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<MiraChatMessage[]>([]);
  const [conversations, setConversations] = useState<
    Array<{ id: string; subject: string; updatedAt: string; messages: MiraChatMessage[] }>
  >([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [safetyAlert, setSafetyAlert] = useState(false);
  const [companionName, setCompanionName] = useState('Mira Reflecta');
  const [miraVoice, setMiraVoice] = useState<AvatarConfig['miraVoice']>('clear-warm');
  const [speakingMsgIdx, setSpeakingMsgIdx] = useState<number | null>(null);
  const [loadingVoiceIdx, setLoadingVoiceIdx] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [experienceConfig, setExperienceConfig] = useState<MiraExperienceConfig>(() => loadSavedExperienceConfig());
  const [showPackStudio, setShowPackStudio] = useState(false);
  const [ambientSoundscape, setAmbientSoundscape] = useState<AmbientSoundscapeId>('off');

  const updateExperience = (patch: Partial<MiraExperienceConfig>) => {
    setExperienceConfig((prev) => {
      const next = sanitizeExperienceConfig({ ...prev, ...patch });
      try {
        localStorage.setItem(MIRA_EXPERIENCE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const loadState = async (selectFirstIfEmpty = true) => {
    try {
      const res = await apiFetch<any>('/api/mira/state');
      setAvailability(res.availability);
      if (res.companion?.miraName) setCompanionName(res.companion.miraName);
      if (res.companion?.miraVoice) setMiraVoice(res.companion.miraVoice);
      const list = Array.isArray(res.conversations) ? res.conversations : [];
      setConversations(list);
      if (selectFirstIfEmpty && list[0] && messages.length === 0 && !conversationId) {
        setConversationId(list[0].id);
        setMessages(list[0].messages || []);
        if (list[0].subject) setSubject(list[0].subject);
      }
    } catch {
      // handled in UI
    }
  };

  const selectConversation = (conv: { id: string; subject: string; messages: MiraChatMessage[] }) => {
    playUiTone('tap');
    stopNaturalVoice();
    setSpeakingMsgIdx(null);
    setConversationId(conv.id);
    setMessages(conv.messages || []);
    if (conv.subject) setSubject(conv.subject);
    setStatusNote(null);
  };

  const deleteConversation = async (id: string) => {
    setDeletingConvId(id);
    setErrorBanner(null);
    setStatusNote(null);
    try {
      await apiFetch(`/api/mira/conversations/${id}`, { method: 'DELETE' });
      playUiTone('tap');
      const remaining = conversations.filter((c) => c.id !== id);
      setConversations(remaining);
      if (conversationId === id) {
        if (remaining[0]) {
          setConversationId(remaining[0].id);
          setMessages(remaining[0].messages || []);
        } else {
          setConversationId(null);
          setMessages([]);
        }
      }
      setStatusNote('Private Mira session deleted permanently.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete private session.');
    } finally {
      setDeletingConvId(null);
    }
  };

  useEffect(() => {
    loadState(true);
    return () => {
      stopNaturalVoice();
      stopAmbientSoundscape();
    };
  }, []);

  useEffect(() => {
    if (ambientSoundscape === 'off') {
      stopAmbientSoundscape();
      return;
    }
    startAmbientSoundscape(ambientSoundscape);
  }, [ambientSoundscape]);

  useEffect(() => {
    if (initialPrompt) {
      setSubject(initialPrompt.subject || 'General');
      setInput(initialPrompt.text);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt]);

  const activeLevelObj = useMemo(
    () => IMMERSION_LEVELS.find((l) => l.id === experienceConfig.level) || IMMERSION_LEVELS[1],
    [experienceConfig.level]
  );

  const activeWorldObj = useMemo(
    () => WORLD_BUILDING_PROMPT_PACKS.find((w) => w.id === experienceConfig.worldSetting) || WORLD_BUILDING_PROMPT_PACKS[0],
    [experienceConfig.worldSetting]
  );

  const activePersonalityObj = useMemo(
    () => PERSONALITY_PROMPT_PACKS.find((p) => p.id === experienceConfig.personality) || PERSONALITY_PROMPT_PACKS[0],
    [experienceConfig.personality]
  );

  const latestMiraMsg = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'mira') return messages[i];
    }
    return null;
  }, [messages]);

  const moodMeta = MOOD_STYLES[latestMiraMsg?.mood || 'warm'] || MOOD_STYLES.warm;

  const speakText = (text: string, msgIdx: number) => {
    if (speakingMsgIdx === msgIdx || loadingVoiceIdx === msgIdx) {
      stopNaturalVoice();
      setSpeakingMsgIdx(null);
      setLoadingVoiceIdx(null);
      return;
    }
    setErrorBanner(null);
    setLoadingVoiceIdx(msgIdx);
    void speakNaturalVoice({
      text,
      voiceStyle: miraVoice,
      context: 'mira',
      rate: 0.98,
      onLoading: () => setLoadingVoiceIdx(msgIdx),
      onStart: () => {
        setLoadingVoiceIdx(null);
        setSpeakingMsgIdx(msgIdx);
      },
      onEnd: () => {
        setLoadingVoiceIdx((c) => (c === msgIdx ? null : c));
        setSpeakingMsgIdx((c) => (c === msgIdx ? null : c));
      },
      onError: (msg) => {
        setLoadingVoiceIdx(null);
        setSpeakingMsgIdx(null);
        setErrorBanner(msg);
      },
    });
  };

  const startVoiceInput = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorBanner('Speech-to-text is not supported in this browser. You can type your question below.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.start();
  };

  const sendToMira = async (textOverride?: string, mode: 'tutor' | 'alternative' = 'tutor') => {
    const msg = (textOverride ?? input).trim();
    if (!msg || sending) return;
    setSending(true);
    setErrorBanner(null);
    playUiTone('tap');
    try {
      const res = await apiFetch<{
        conversationId: string;
        reply: string;
        safetyGuidance: boolean;
        messages: MiraChatMessage[];
      }>('/api/mira/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: msg,
          subject,
          conversationId,
          mode,
          experienceConfig,
        }),
      });
      setConversationId(res.conversationId);
      setMessages(res.messages);
      if (res.safetyGuidance) setSafetyAlert(true);
      if (!textOverride) setInput('');
      playUiTone('nav');
      void loadState(false);
    } catch (err: any) {
      if (err?.payload?.safetyGuidance) setSafetyAlert(true);
      setErrorBanner(err instanceof Error ? err.message : 'Mira Reflecta AI service is currently unavailable.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 4D Living Mira Presence & Immersion Level Studio */}
      <section
        onMouseMove={handleSpotlightMove}
        onMouseLeave={handleSpotlightLeave}
        className="byb-interactive-card rounded-2xl bg-gradient-to-br from-slate-900 via-[#152852] to-[#0f172a] text-white border border-slate-800 p-5 space-y-4 shadow-md"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className={`relative shrink-0 rounded-2xl p-0.5 ring-2 transition-all duration-300 ${
                speakingMsgIdx !== null ? 'ring-emerald-400 scale-[1.03]' : moodMeta.ring
              }`}
            >
              <img
                src={MIRA_IMG}
                alt="Mira Reflecta portrait"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-[14px] object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className={`text-xs font-medium ${moodMeta.tint}`}>
                {moodMeta.label} · {activeWorldObj.label} · {activePersonalityObj.label}
              </p>
              <h1 className="font-display text-2xl font-bold text-white truncate">{companionName}</h1>
              <p className="text-xs text-slate-300 mt-0.5">
                Teaching-First 4D Learning Companion · Natural Voice Ready · Private Student Workspace
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Subject focus"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-white/10 text-white text-xs font-medium min-h-[40px] focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              {['Mathematics', 'Science', 'Reading', 'Writing', 'History', 'Art', 'Technology', 'Vocabulary', 'Study Skills', 'Personal Development'].map((s) => (
                <option key={s} value={s} className="text-slate-900">
                  {s}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-white/15 bg-white/10 min-h-[40px]">
              <Headphones className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <select
                aria-label="4D Ambient Soundscape"
                value={ambientSoundscape}
                onChange={(e) => {
                  const next = e.target.value as AmbientSoundscapeId;
                  setAmbientSoundscape(next);
                  if (next !== 'off') playUiTone('nav');
                }}
                className="bg-transparent text-white text-xs font-medium py-1.5 focus:outline-none"
              >
                {AMBIENT_SOUNDSCAPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="text-slate-900">
                    4D Audio: {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                playUiTone('tap');
                setConversationId(null);
                setMessages([]);
              }}
              className="px-3 py-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white text-xs font-medium min-h-[40px] transition-colors"
            >
              New Session
            </button>
          </div>
        </div>

        {/* 3-Level Immersion + Combo Segmented Switcher */}
        <div className="pt-3 border-t border-white/10 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Experience Realism Level
            </div>
            <button
              type="button"
              onClick={() => {
                playUiTone('tap');
                setShowPackStudio((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-200 hover:text-white transition-colors self-start sm:self-auto"
            >
              <Sliders className="w-3.5 h-3.5" />
              {showPackStudio ? 'Hide All 8 Prompt Packs' : 'Customize All 8 Prompt Packs'}
              {showPackStudio ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2" role="group" aria-label="Experience Realism Level">
            {IMMERSION_LEVELS.map((lvl) => {
              const active = experienceConfig.level === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => {
                    playUiTone('tap');
                    updateExperience({ level: lvl.id });
                  }}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-all ${
                    active
                      ? 'bg-[#1D4ED8] border-sky-400 text-white shadow-sm'
                      : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold leading-snug">{lvl.label}</div>
                  <div className={`text-[11px] mt-0.5 ${active ? 'text-sky-100' : 'text-slate-400'}`}>
                    {lvl.badge}
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {activeLevelObj.summary}
          </p>
        </div>

        {/* Collapsible All-8 Prompt Packs Studio */}
        {showPackStudio && (
          <div className="pt-4 border-t border-white/15 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">
                All 8 Modular Prompt Packs · Mix Any Style, Setting & Teaching Method
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playUiTone('tap');
                    updateExperience({
                      level: 'combo',
                      worldSetting: 'science-lab',
                      visualStyle: 'high-tech',
                      interactionMechanic: 'mini-challenges',
                      creativityBoost: 'world-transformation',
                      personality: 'energetic-exciting',
                    });
                  }}
                  className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-sky-200"
                >
                  Sci-Fi Discovery Lab
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiTone('tap');
                    updateExperience({
                      level: 'immersive',
                      worldSetting: 'library',
                      visualStyle: 'soft-cozy',
                      interactionMechanic: 'choice-based',
                      creativityBoost: 'story-integration',
                      personality: 'calm-wise',
                      emotionalTone: 'reassuring',
                    });
                  }}
                  className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-amber-200"
                >
                  Cozy Story Library
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiTone('tap');
                    updateExperience(DEFAULT_MIRA_EXPERIENCE_CONFIG);
                  }}
                  className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  { key: 'subjectPack', label: '1. Subject-Specific Pack', options: SUBJECT_PROMPT_PACKS },
                  { key: 'personality', label: '2. Avatar Personality', options: PERSONALITY_PROMPT_PACKS },
                  { key: 'worldSetting', label: '3. World-Building Scene', options: WORLD_BUILDING_PROMPT_PACKS },
                  { key: 'interactionMechanic', label: '4. Interaction Mechanics', options: INTERACTION_MECHANICS_PACKS },
                  { key: 'visualStyle', label: '5. Visual & Cinematic Style', options: VISUAL_STYLE_PACKS },
                  { key: 'emotionalTone', label: '6. Emotional Realism', options: EMOTIONAL_REALISM_PACKS },
                  { key: 'educationQuality', label: '7. Education Quality', options: EDUCATION_QUALITY_PACKS },
                  { key: 'creativityBoost', label: '8. High-Creativity Boost', options: CREATIVITY_BOOST_PACKS },
                ] as const
              ).map(({ key, label, options }) => {
                const currentVal = experienceConfig[key];
                const selectedOpt = options.find((o) => o.id === currentVal) || options[0];
                return (
                  <div key={key} className="bg-slate-950/55 border border-white/10 rounded-xl p-3 space-y-1.5">
                    <label htmlFor={`mira-pack-${key}`} className="block text-[11px] font-semibold text-sky-200">
                      {label}
                    </label>
                    <select
                      id={`mira-pack-${key}`}
                      value={currentVal}
                      onChange={(e) => {
                        playUiTone('tap');
                        updateExperience({ [key]: e.target.value } as Partial<MiraExperienceConfig>);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-400"
                    >
                      {options.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-400 leading-snug">{selectedOpt.shortDesc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {!availability.configured && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-sm flex items-start gap-3">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">AI Service Unavailable (GEMINI_API_KEY Missing)</div>
            <p className="text-xs mt-1">
              Mira Reflecta runs strictly on the live server-side Gemini API and never fabricates simulated responses. Configure GEMINI_API_KEY in Settings &gt; Secrets to activate live tutoring.
            </p>
          </div>
        </div>
      )}

      {safetyAlert && (
        <div className="p-4 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">You Always Deserve to Feel Safe</div>
              <p className="text-xs mt-0.5">
                If someone is bullying, hurting, or scaring you, it is never your fault and telling a trusted adult is never “snitching.”
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSafetyReport}
            className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-medium shrink-0 min-h-[40px]"
          >
            Get Trusted Adult Help
          </button>
        </div>
      )}

      {/* Teaching-First Socratic Mode & Saved Private Sessions Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
            <BookOpen className="w-4 h-4 text-[#1D4ED8] dark:text-sky-400 shrink-0" />
            <span>
              <strong className="text-slate-900 dark:text-white">Teaching-First Socratic Tutor:</strong> Mira breaks down
              problems with guiding hints and next-step questions instead of handing out direct homework answers.
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
            {conversations.length} saved {conversations.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>

        {statusNote && (
          <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
            {statusNote}
          </div>
        )}

        {conversations.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Private Sessions:</span>
            {conversations.slice(0, 6).map((conv) => {
              const active = conv.id === conversationId;
              const firstUser = conv.messages?.find((m) => m.role === 'user')?.content || conv.subject;
              const preview = firstUser.length > 28 ? `${firstUser.slice(0, 28)}…` : firstUser;
              return (
                <div
                  key={conv.id}
                  className={`inline-flex items-center rounded-lg border text-xs overflow-hidden ${
                    active
                      ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectConversation(conv)}
                    className="px-2.5 py-1.5 text-left font-medium hover:underline min-h-[32px]"
                    title={`Resume ${conv.subject} session`}
                  >
                    {conv.subject}: {preview}{' '}
                    <span className="font-mono text-[10px] opacity-70">({conv.messages?.length || 0})</span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingConvId === conv.id}
                    onClick={() => deleteConversation(conv.id)}
                    aria-label={`Delete ${conv.subject} session`}
                    title="Delete private session"
                    className="px-2 py-1.5 border-l border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 transition-colors min-h-[32px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Starter prompts */}
      <div className="flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((sp) => (
          <button
            key={sp.label}
            type="button"
            onClick={() => {
              playUiTone('tap');
              setSubject(sp.subject);
              setInput(sp.text);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#1D4ED8] transition-colors min-h-[38px]"
          >
            {sp.label}
          </button>
        ))}
      </div>

      {/* Chat Panel */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between min-h-[430px]">
        <div className="space-y-4 overflow-y-auto max-h-[400px] pr-1">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-2.5 max-w-lg mx-auto">
              <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Step inside {activeWorldObj.label} with {companionName}
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Active mode: <span className="font-semibold text-slate-700 dark:text-slate-200">{activeLevelObj.label}</span>. Ask any question or pick a starter above—Mira guides you step by step with natural voice, living scene cues, and interactive next choices.
              </p>
            </div>
          ) : (
            messages.map((m, idx) => {
              const isLatestMira = m.role === 'mira' && idx === messages.length - 1;
              const msgMood = m.mood && MOOD_STYLES[m.mood] ? MOOD_STYLES[m.mood].label : null;
              const msgLevel = m.immersionLevel
                ? IMMERSION_LEVELS.find((l) => l.id === m.immersionLevel)?.label
                : null;
              return (
                <div
                  key={idx}
                  className={`p-4 rounded-2xl text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#1D4ED8] text-white ml-8 sm:ml-16'
                      : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 mr-4 sm:mr-14'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <span className={`text-xs font-medium ${m.role === 'user' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      {m.role === 'user'
                        ? 'You'
                        : [companionName, msgMood, msgLevel].filter(Boolean).join(' · ')}
                    </span>
                    {m.role === 'mira' && (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => speakText(m.content, idx)}
                          className={`text-xs inline-flex items-center gap-1 ${
                            speakingMsgIdx === idx
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-slate-500 hover:text-[#1D4ED8]'
                          }`}
                          title="Listen with Mira's natural voice"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {loadingVoiceIdx === idx ? 'Preparing…' : speakingMsgIdx === idx ? 'Stop' : 'Listen'}
                        </button>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => sendToMira('Can you explain that another way with a visual or everyday example?', 'alternative')}
                          className="text-xs text-slate-500 hover:text-[#1D4ED8] inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Explain Another Way
                        </button>
                      </div>
                    )}
                  </div>

                  {m.role === 'mira' && m.sceneAtmosphere && (
                    <div className="mb-2.5 px-3 py-2 rounded-xl bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200/70 dark:border-sky-800/60 text-xs text-sky-900 dark:text-sky-200 italic flex items-start gap-2">
                      <Compass className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                      <span>{m.sceneAtmosphere}</span>
                    </div>
                  )}

                  <div className="whitespace-pre-wrap">{m.content}</div>

                  {isLatestMira && m.interactiveChoices && m.interactiveChoices.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Choose your next interactive step:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {m.interactiveChoices.map((choice, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            disabled={sending}
                            onClick={() => sendToMira(choice, 'tutor')}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:border-[#1D4ED8] hover:text-[#1D4ED8] dark:hover:border-sky-400 dark:hover:text-sky-300 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
                          >
                            {choice}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          {errorBanner && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200">
              {errorBanner}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendToMira();
            }}
            className="flex gap-2"
          >
            <button
              type="button"
              onClick={startVoiceInput}
              className={`px-3 rounded-lg border min-h-[44px] ${
                listening
                  ? 'border-red-500 bg-red-50 text-red-700'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
              title="Voice input (Speech-to-Text)"
              aria-label="Voice input"
            >
              <Mic className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a math, science, reading, history, or friendship question..."
              className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[44px]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-50 inline-flex items-center gap-1.5 min-h-[44px]"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Thinking...' : 'Ask'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};


export const LearningJourneyView: React.FC<{ onRefreshDashboard: () => void }> = ({ onRefreshDashboard }) => {
  const [prefs, setPrefs] = useState<LearningPreference[]>([]);
  const [memories, setMemories] = useState<LearningMemoryItem[]>([]);
  const [avatar, setAvatar] = useState<AvatarConfig | null>(null);
  const [newSubject, setNewSubject] = useState('Mathematics');
  const [newFormat, setNewFormat] = useState<LearningPreference['preferredFormat']>('visual');
  const [newReading, setNewReading] = useState<LearningPreference['readingLevel']>('standard');
  const [newPacing, setNewPacing] = useState<LearningPreference['pacing']>('steady');
  const [memSummary, setMemSummary] = useState('');
  const [memMethod, setMemMethod] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const load = async () => {
    const [miraRes, dashRes] = await Promise.all([
      apiFetch<any>('/api/mira/state'),
      apiFetch<any>('/api/student/dashboard'),
    ]);
    setPrefs(miraRes.preferences || []);
    setMemories(miraRes.memories || []);
    setAvatar(dashRes.avatar || null);
  };

  useEffect(() => {
    load();
  }, []);

  const savePreference = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/mira/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          subject: newSubject,
          preferredFormat: newFormat,
          readingLevel: newReading,
          pacing: newPacing,
          ttsEnabled: newFormat === 'audio',
        }),
      });
      setSavedNotice(`Saved ${newSubject} learning preference.`);
      load();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save learning preference.');
    }
  };

  const addMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memSummary.trim()) return;
    try {
      await apiFetch('/api/mira/memory', {
        method: 'POST',
        body: JSON.stringify({
          category: 'helpful_method',
          summary: memSummary,
          helpfulMethod: memMethod || 'Guided step-by-step practice',
          consentGranted: true,
        }),
      });
      setMemSummary('');
      setMemMethod('');
      setSavedNotice('Added authorized learning memory.');
      load();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to add learning memory.');
    }
  };

  const deleteMemory = async (id: string) => {
    try {
      await apiFetch(`/api/mira/memory/${id}`, { method: 'DELETE' });
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to remove learning memory.');
    }
  };

  const saveAvatar = async () => {
    if (!avatar) return;
    try {
      await apiFetch('/api/avatar', { method: 'PUT', body: JSON.stringify(avatar) });
      setSavedNotice('Saved avatar & Mira Reflecta customization to database.');
      onRefreshDashboard();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save avatar customization.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs text-slate-500">Every Child Deserves to Learn in a Way That Works for Them · Zero Permanent Ability Labels</p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          My Learning Journey & Companion Studio
        </h1>
      </div>

      {savedNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200">
          {savedNotice}
        </div>
      )}

      {/* Adaptive Learning Preferences by Subject */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#1D4ED8]" />
            Learning Style by Subject
          </h2>
          <p className="text-xs text-slate-500">
            Example: Learn Mathematics visually while using Audio explanations for Reading.
          </p>

          <div className="space-y-2">
            {prefs.length === 0 ? (
              <p className="text-xs text-slate-500">Pick a subject below to save your preferred learning style.</p>
            ) : (
              prefs.map((p) => {
                const isSelected = p.subject === newSubject;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setNewSubject(p.subject);
                      setNewFormat(p.preferredFormat);
                      setNewReading(p.readingLevel);
                      setNewPacing(p.pacing);
                    }}
                    className={`w-full text-left p-3 rounded-xl flex items-center justify-between text-sm transition-colors border ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/40 border-[#1D4ED8]'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-transparent hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">{p.subject}</span>
                      <div className="text-xs text-slate-500 dark:text-slate-300">
                        Format: {p.preferredFormat} · Reading: {p.readingLevel} · Pace: {p.pacing}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#1D4ED8] dark:text-sky-300 shrink-0">
                      {isSelected ? 'Editing' : 'Edit'}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <form onSubmit={savePreference} className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3">
            <select
              value={newSubject}
              onChange={(e) => {
                const subj = e.target.value;
                setNewSubject(subj);
                const existing = prefs.find((p) => p.subject === subj);
                if (existing) {
                  setNewFormat(existing.preferredFormat);
                  setNewReading(existing.readingLevel);
                  setNewPacing(existing.pacing);
                } else {
                  setNewFormat('visual');
                  setNewReading('standard');
                  setNewPacing('steady');
                }
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              {['Mathematics', 'Reading', 'Science', 'Writing', 'History', 'Creative Arts'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select value={newFormat} onChange={(e) => setNewFormat(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="visual">Visual Diagrams</option>
              <option value="audio">Audio Explanations</option>
              <option value="step-by-step">Step-by-Step</option>
              <option value="interactive-examples">Interactive Examples</option>
              <option value="story-based">Story-Based</option>
            </select>
            <select value={newReading} onChange={(e) => setNewReading(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="simplified">Simplified Reading</option>
              <option value="standard">Standard Reading</option>
              <option value="enriched">Enriched Reading</option>
            </select>
            <select value={newPacing} onChange={(e) => setNewPacing(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="gentle">Gentle Pacing</option>
              <option value="steady">Steady Pacing</option>
              <option value="brisk">Brisk Pacing</option>
            </select>
            <button type="submit" className="col-span-2 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]">
              Save {newSubject} Preference
            </button>
          </form>
        </section>

        {/* Authorized Learning Memory */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#1D4ED8]" />
            Authorized Learning Memory (Review & Delete Anytime)
          </h2>
          <div className="space-y-2.5 max-h-[220px] overflow-y-auto">
            {memories.length === 0 ? (
              <p className="text-sm text-slate-500">No learning memories saved yet.</p>
            ) : (
              memories.map((m) => (
                <div key={m.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{m.summary}</div>
                    <div className="text-xs text-slate-500 mt-0.5">Helpful method: {m.helpfulMethod}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteMemory(m.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                    aria-label="Delete memory"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
          <form onSubmit={addMemory} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <input
              type="text"
              value={memSummary}
              onChange={(e) => setMemSummary(e.target.value)}
              placeholder="What helps you learn best? (e.g., Drawing pizza slices for fractions)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            <input
              type="text"
              value={memMethod}
              onChange={(e) => setMemMethod(e.target.value)}
              placeholder="Method tag (e.g., Visual model)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]">
              Add Authorized Learning Note
            </button>
          </form>
        </section>
      </div>

      {/* Avatar & Mira Reflecta Customizer */}
      {avatar && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Customize Your Avatar & Mira Reflecta
              </h2>
              <p className="text-xs text-slate-500">Approved age-appropriate customization persisted to your profile.</p>
            </div>
            <button
              type="button"
              onClick={saveAvatar}
              className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium min-h-[44px]"
            >
              Save Customization
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Your Student Avatar</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Hair Style</label>
                  <select
                    value={avatar.hairStyle}
                    onChange={(e) => setAvatar({ ...avatar, hairStyle: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="curly">Curly</option>
                    <option value="short">Short</option>
                    <option value="braids">Braids</option>
                    <option value="bob">Wavy Bob</option>
                    <option value="bun">High Bun</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Outfit Style</label>
                  <select
                    value={avatar.outfitStyle}
                    onChange={(e) => setAvatar({ ...avatar, outfitStyle: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="hoodie">Academy Hoodie</option>
                    <option value="jacket">Explorer Jacket</option>
                    <option value="sweater">Knit Sweater</option>
                    <option value="sport">Team Jersey</option>
                    <option value="artist">Studio Apron</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Outfit Color</label>
                  <input
                    type="color"
                    value={avatar.outfitColor}
                    onChange={(e) => setAvatar({ ...avatar, outfitColor: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Accessory</label>
                  <select
                    value={avatar.accessory}
                    onChange={(e) => setAvatar({ ...avatar, accessory: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="none">None</option>
                    <option value="glasses">Reading Glasses</option>
                    <option value="headphones">Studio Headphones</option>
                    <option value="cap">Field Cap</option>
                    <option value="backpack">Explorer Backpack</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Mira Reflecta Companion</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Preferred Companion Name</label>
                  <input
                    type="text"
                    value={avatar.miraName}
                    onChange={(e) => setAvatar({ ...avatar, miraName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Communication Style</label>
                  <select
                    value={avatar.miraTone}
                    onChange={(e) => setAvatar({ ...avatar, miraTone: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="encouraging">Warm & Encouraging</option>
                    <option value="step-by-step">Structured Step-by-Step</option>
                    <option value="playful-curious">Curious & Playful</option>
                    <option value="concise">Short & Direct</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Companion Outfit</label>
                  <select
                    value={avatar.miraOutfit}
                    onChange={(e) => setAvatar({ ...avatar, miraOutfit: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="sage-blazer">Sage Blazer</option>
                    <option value="cobalt-cardigan">Cobalt Cardigan</option>
                    <option value="amber-vest">Amber Knit Vest</option>
                    <option value="slate-tunic">Slate Studio Tunic</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Natural Voice Style</label>
                  <div className="flex gap-2">
                    <select
                      value={avatar.miraVoice}
                      onChange={(e) => setAvatar({ ...avatar, miraVoice: e.target.value as any })}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                    >
                      {VOICE_STYLE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const preset = VOICE_STYLE_OPTIONS.find((v) => v.id === avatar.miraVoice) || VOICE_STYLE_OPTIONS[0];
                        void speakNaturalVoice({
                          text: preset.sampleLine,
                          voiceStyle: preset.id,
                          context: 'mira',
                          rate: 0.98,
                        });
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#1D4ED8] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      title="Preview this natural voice"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      Preview
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
