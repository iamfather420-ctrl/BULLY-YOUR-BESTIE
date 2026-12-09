import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Mic,
  RefreshCw,
  Send,
  ShieldAlert,
  Sliders,
  Trash2,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../api';
import { speakNaturalVoice, stopNaturalVoice, VOICE_STYLE_OPTIONS } from '../naturalVoice';
import type { AvatarConfig, LearningMemoryItem, LearningPreference, MiraChatMessage } from '../../shared/types';

const MIRA_IMG = '/src/assets/images/mira_companion_portrait_1795887518542.jpg';

const STARTER_PROMPTS = [
  { label: 'Math Hint (8 × 7)', subject: 'Mathematics', text: "What's 8 times 7? Can we work it out together?" },
  { label: 'Equivalent Fractions', subject: 'Mathematics', text: 'I am stuck on equivalent fractions. Can you show me visually?' },
  { label: 'Science Bridges', subject: 'Science', text: 'Why do triangles hold more weight than flat paper on a bridge?' },
  { label: 'Organize Homework', subject: 'Study Skills', text: 'Help me make a 20-minute after-school homework plan before arcade time.' },
];

export const MiraReflectaView: React.FC<{
  initialPrompt?: { text: string; subject: string } | null;
  onClearInitialPrompt?: () => void;
  onOpenSafetyReport: () => void;
}> = ({ initialPrompt, onClearInitialPrompt, onOpenSafetyReport }) => {
  const [availability, setAvailability] = useState<{ configured: boolean; model: string }>({ configured: true, model: 'gemini-4-hydrogen' });
  const [subject, setSubject] = useState('Mathematics');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<MiraChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [safetyAlert, setSafetyAlert] = useState(false);
  const [companionName, setCompanionName] = useState('Mira Reflecta');
  const [miraVoice, setMiraVoice] = useState<AvatarConfig['miraVoice']>('clear-warm');
  const [speakingMsgIdx, setSpeakingMsgIdx] = useState<number | null>(null);
  const [loadingVoiceIdx, setLoadingVoiceIdx] = useState<number | null>(null);
  const [listening, setListening] = useState(false);

  const loadState = async () => {
    try {
      const res = await apiFetch<any>('/api/mira/state');
      setAvailability(res.availability);
      if (res.companion?.miraName) setCompanionName(res.companion.miraName);
      if (res.companion?.miraVoice) setMiraVoice(res.companion.miraVoice);
      if (res.conversations?.[0] && messages.length === 0) {
        setConversationId(res.conversations[0].id);
        setMessages(res.conversations[0].messages || []);
      }
    } catch {
      // handled in UI
    }
  };

  useEffect(() => {
    loadState();
    return () => stopNaturalVoice();
  }, []);

  useEffect(() => {
    if (initialPrompt) {
      setSubject(initialPrompt.subject || 'General');
      setInput(initialPrompt.text);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt]);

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
    try {
      const res = await apiFetch<{
        conversationId: string;
        reply: string;
        safetyGuidance: boolean;
        messages: MiraChatMessage[];
      }>('/api/mira/chat', {
        method: 'POST',
        body: JSON.stringify({ message: msg, subject, conversationId, mode }),
      });
      setConversationId(res.conversationId);
      setMessages(res.messages);
      if (res.safetyGuidance) setSafetyAlert(true);
      if (!textOverride) setInput('');
    } catch (err: any) {
      if (err?.payload?.safetyGuidance) setSafetyAlert(true);
      setErrorBanner(err instanceof Error ? err.message : 'Mira Reflecta AI service is currently unavailable.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={MIRA_IMG}
            alt="Mira Reflecta portrait"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
          />
          <div>
            <p className="text-xs text-slate-500">Teaching-First AI Learning Guide · Private Student Workspace</p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{companionName}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Subject focus"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm min-h-[42px]"
          >
            {['Mathematics', 'Science', 'Reading', 'Writing', 'Vocabulary', 'Study Skills', 'Personal Development'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setConversationId(null);
              setMessages([]);
            }}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium min-h-[42px]"
          >
            New Session
          </button>
        </div>
      </div>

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

      {/* Starter prompts */}
      <div className="flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((sp) => (
          <button
            key={sp.label}
            type="button"
            onClick={() => {
              setSubject(sp.subject);
              setInput(sp.text);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#1D4ED8] min-h-[38px]"
          >
            {sp.label}
          </button>
        ))}
      </div>

      {/* Chat Panel */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between min-h-[420px]">
        <div className="space-y-4 overflow-y-auto max-h-[360px] pr-1">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-2 max-w-md mx-auto">
              <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Let’s work through a concept step by step
              </p>
              <p className="text-sm text-slate-500">
                Mira Reflecta uses your authorized learning preferences and guides you with hints and questions rather than simply handing out homework answers.
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-2xl text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#1D4ED8] text-white ml-8 sm:ml-16'
                    : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 mr-8 sm:mr-16'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className={`text-xs font-medium ${m.role === 'user' ? 'text-blue-100' : 'text-slate-500'}`}>
                    {m.role === 'user' ? 'You' : companionName}
                  </span>
                  {m.role === 'mira' && (
                    <div className="flex items-center gap-2">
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
                <div className="whitespace-pre-wrap">{m.content}</div>
              </div>
            ))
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
              placeholder="Ask a math, science, reading, or friendship question..."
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
            {prefs.map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-sm">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">{p.subject}</span>
                  <div className="text-xs text-slate-500">
                    Format: {p.preferredFormat} · Reading: {p.readingLevel} · Pace: {p.pacing}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={savePreference} className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3">
            <select value={newSubject} onChange={(e) => setNewSubject(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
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
              Save Subject Preference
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
