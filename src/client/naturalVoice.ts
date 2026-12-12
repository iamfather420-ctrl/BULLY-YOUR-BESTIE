/**
 * BULLY YOUR BESTIE — Shared Client Natural Voice Player
 * Plays natural neural WAV audio generated server-side by Gemini 3.8 Flash Lite TTS.
 * Never falls back to robotic browser SpeechSynthesis.
 */
import type { AvatarConfig } from '../shared/types';
import { getAuthToken } from './api';

export type NaturalVoiceStyle = AvatarConfig['miraVoice'];
export type NaturalVoiceContext = 'mira' | 'story' | 'phonics' | 'affirmation';

export interface SpeakNaturalOptions {
  text: string;
  voiceStyle?: NaturalVoiceStyle;
  context?: NaturalVoiceContext;
  rate?: number;
  slow?: boolean;
  onLoading?: () => void;
  onStart?: (durationSec: number) => void;
  onProgress?: (ratio: number, currentTimeSec: number, durationSec: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

const MAX_CLIENT_CACHE = 60;
const clientBlobCache = new Map<string, string>();

let activeAudio: HTMLAudioElement | null = null;
let activeAbort: AbortController | null = null;
let activeRaf: number | null = null;
let activeEndHandler: (() => void) | null = null;
let playSequenceId = 0;

function getCachedObjectUrl(key: string): string | null {
  const existing = clientBlobCache.get(key);
  if (!existing) return null;
  clientBlobCache.delete(key);
  clientBlobCache.set(key, existing);
  return existing;
}

function setCachedObjectUrl(key: string, url: string): void {
  if (clientBlobCache.has(key)) {
    clientBlobCache.delete(key);
  } else if (clientBlobCache.size >= MAX_CLIENT_CACHE) {
    const oldest = clientBlobCache.keys().next().value;
    if (oldest) {
      const oldUrl = clientBlobCache.get(oldest);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      clientBlobCache.delete(oldest);
    }
  }
  clientBlobCache.set(key, url);
}

export function stopNaturalVoice(): void {
  playSequenceId += 1;
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeRaf !== null) {
    window.cancelAnimationFrame(activeRaf);
    activeRaf = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // ignore audio stop errors
    }
    activeAudio = null;
  }
  if (activeEndHandler) {
    const fn = activeEndHandler;
    activeEndHandler = null;
    fn();
  }
}

export async function speakNaturalVoice(opts: SpeakNaturalOptions): Promise<void> {
  const trimmed = opts.text.trim();
  if (!trimmed) {
    opts.onEnd?.();
    return;
  }

  stopNaturalVoice();
  const seq = playSequenceId;
  const controller = new AbortController();
  activeAbort = controller;

  const rate = typeof opts.rate === 'number' ? Math.max(0.7, Math.min(1.35, opts.rate)) : 1.0;
  const slow = Boolean(opts.slow) || rate < 0.86;
  const context: NaturalVoiceContext = opts.context ?? 'mira';
  const cacheKey = `${opts.voiceStyle || 'default'}|${context}|${slow ? 'slow' : 'norm'}|${trimmed.slice(0, 1200)}`;

  try {
    let audioUrl = getCachedObjectUrl(cacheKey);
    if (!audioUrl) {
      opts.onLoading?.();
      const authToken = getAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'byb-client',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const response = await fetch('/api/tts/speak', {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          text: trimmed.slice(0, 1200),
          voiceStyle: opts.voiceStyle,
          context,
          rate,
          slow,
        }),
      });

      if (seq !== playSequenceId) return;

      if (!response.ok) {
        let errMsg = 'Unable to play natural voice audio right now.';
        try {
          const json = (await response.json()) as { error?: string };
          if (json?.error) errMsg = json.error;
        } catch {
          // non-JSON response
        }
        opts.onError?.(errMsg);
        opts.onEnd?.();
        return;
      }

      const wavBlob = await response.blob();
      if (seq !== playSequenceId) return;
      audioUrl = URL.createObjectURL(wavBlob);
      setCachedObjectUrl(cacheKey, audioUrl);
    }

    if (seq !== playSequenceId) return;

    const audio = new Audio(audioUrl);
    // Apply subtle playback rate adjustment (if slow=true, TTS already spoke calmly so keep playback near natural pitch/speed)
    audio.playbackRate = slow ? Math.max(0.9, Math.min(1.05, rate / 0.82)) : rate;
    activeAudio = audio;
    activeEndHandler = opts.onEnd ?? null;

    const cleanup = (notifyEnd: boolean) => {
      if (activeRaf !== null) {
        window.cancelAnimationFrame(activeRaf);
        activeRaf = null;
      }
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeAbort === controller) {
        activeAbort = null;
      }
      const endCb = activeEndHandler;
      activeEndHandler = null;
      if (notifyEnd) endCb?.();
    };

    const tickProgress = () => {
      if (seq !== playSequenceId || activeAudio !== audio || audio.paused || audio.ended) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      if (dur > 0 && opts.onProgress) {
        opts.onProgress(Math.min(1, audio.currentTime / dur), audio.currentTime, dur);
      }
      activeRaf = window.requestAnimationFrame(tickProgress);
    };

    audio.onended = () => cleanup(true);
    audio.onerror = () => {
      opts.onError?.('Audio playback could not start in this browser.');
      cleanup(true);
    };

    await audio.play();
    if (seq !== playSequenceId) {
      audio.pause();
      return;
    }

    const durationSec = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    opts.onStart?.(durationSec);
    if (opts.onProgress) {
      activeRaf = window.requestAnimationFrame(tickProgress);
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || seq !== playSequenceId) {
      return;
    }
    opts.onError?.(err instanceof Error ? err.message : 'Unable to play natural voice audio.');
    opts.onEnd?.();
  }
}

export const VOICE_STYLE_OPTIONS: Array<{
  id: NaturalVoiceStyle;
  label: string;
  description: string;
  sampleLine: string;
}> = [
  {
    id: 'clear-warm',
    label: 'Clear & Warm (Kore)',
    description: 'Warm, natural educator voice',
    sampleLine: 'Hi! I am Mira Reflecta. Let us take this step by step together—you have got this!',
  },
  {
    id: 'bright-steady',
    label: 'Bright & Steady (Zephyr)',
    description: 'Upbeat, encouraging storyteller voice',
    sampleLine: 'Welcome back! Ready to explore a new story and unlock a big win today?',
  },
  {
    id: 'calm-gentle',
    label: 'Calm & Gentle (Puck)',
    description: 'Soothing, patient reading coach voice',
    sampleLine: 'Take a calm breath. Every word you practice builds real confidence, one sound at a time.',
  },
];
