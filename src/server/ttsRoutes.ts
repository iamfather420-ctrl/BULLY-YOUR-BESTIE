/**
 * BULLY YOUR BESTIE — Server-Side Natural Neural Text-to-Speech (Gemini 3.8 Flash Lite TTS)
 * Replaces robotic browser SpeechSynthesis with warm, human-like voices via @google/genai v1beta.
 */
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { db } from './db.ts';
import { requireAuth, type AuthedRequest } from './auth.ts';

const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_TEXT_LENGTH = 1200;
const MAX_CACHE_ENTRIES = 160;

type MiraVoiceStyle = 'clear-warm' | 'bright-steady' | 'calm-gentle';
type SpeechContext = 'mira' | 'story' | 'phonics' | 'affirmation';

interface VoicePreset {
  prebuiltVoice: 'Kore' | 'Zephyr' | 'Puck';
  baseStyle: string;
}

const VOICE_PRESETS: Record<MiraVoiceStyle, VoicePreset> = {
  'clear-warm': {
    prebuiltVoice: 'Kore',
    baseStyle: 'Warm, natural, friendly human educator speaking clearly and warmly to a student',
  },
  'bright-steady': {
    prebuiltVoice: 'Zephyr',
    baseStyle: 'Bright, upbeat, encouraging human storyteller speaking naturally and clearly',
  },
  'calm-gentle': {
    prebuiltVoice: 'Puck',
    baseStyle: 'Calm, soothing, patient human reading coach speaking gently and warmly',
  },
};

// Dedicated module-scope v1beta TTS client (SDK 3.x defaults to v1, which rejects speechMetadata/speechConfig)
let cachedKey = '';
let cachedTtsClient: GoogleGenAI | null = null;

function getTtsClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim() || '';
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedTtsClient || cachedKey !== key) {
    cachedKey = key;
    cachedTtsClient = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

// Bounded in-memory LRU cache of generated WAV audio buffers for instant replay
const audioCache = new Map<string, Buffer>();

function getCachedWav(cacheKey: string): Buffer | null {
  const hit = audioCache.get(cacheKey);
  if (!hit) return null;
  // Refresh LRU recency
  audioCache.delete(cacheKey);
  audioCache.set(cacheKey, hit);
  return hit;
}

function setCachedWav(cacheKey: string, wav: Buffer): void {
  if (audioCache.has(cacheKey)) {
    audioCache.delete(cacheKey);
  } else if (audioCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
  }
  audioCache.set(cacheKey, wav);
}

// Simple per-user sliding-window rate limiter (60 requests / 60s)
const userTtsWindows = new Map<string, number[]>();
const TTS_RATE_LIMIT = 60;
const TTS_WINDOW_MS = 60_000;

function checkTtsRateLimit(userId: string): boolean {
  const now = Date.now();
  const prev = (userTtsWindows.get(userId) || []).filter((ts) => now - ts < TTS_WINDOW_MS);
  if (prev.length >= TTS_RATE_LIMIT) {
    userTtsWindows.set(userId, prev);
    return false;
  }
  prev.push(now);
  userTtsWindows.set(userId, prev);
  return true;
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_~`#>]+/g, ' ')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

function resolveStylePrompt(voiceStyle: MiraVoiceStyle, context: SpeechContext, slow: boolean): string {
  const preset = VOICE_PRESETS[voiceStyle];
  let style = preset.baseStyle;
  if (context === 'affirmation') {
    style = `${preset.baseStyle}, delivering an uplifting daily affirmation with heartfelt warmth`;
  } else if (context === 'story') {
    style = `${preset.baseStyle}, narrating a story aloud with expressive natural pacing and warmth`;
  } else if (context === 'phonics') {
    style = `${preset.baseStyle}, pronouncing each word or sound distinctly, clearly, and encouragingly`;
  }
  if (slow) {
    style += ', speaking slowly and clearly for an early reader';
  }
  return style;
}

function normalizeVoiceStyle(raw: unknown, userId: string): MiraVoiceStyle {
  if (raw === 'clear-warm' || raw === 'bright-steady' || raw === 'calm-gentle') {
    return raw;
  }
  try {
    const row = db
      .prepare('SELECT mira_voice FROM avatar_customization WHERE student_id = ?')
      .get(userId) as { mira_voice?: string } | undefined;
    if (row?.mira_voice === 'bright-steady' || row?.mira_voice === 'calm-gentle' || row?.mira_voice === 'clear-warm') {
      return row.mira_voice;
    }
  } catch {
    // non-fatal lookup fallback
  }
  return 'clear-warm';
}

function normalizeContext(raw: unknown): SpeechContext {
  if (raw === 'story' || raw === 'phonics' || raw === 'affirmation' || raw === 'mira') {
    return raw;
  }
  return 'mira';
}

async function synthesizeNaturalWav(params: {
  text: string;
  voiceStyle: MiraVoiceStyle;
  context: SpeechContext;
  slow: boolean;
}): Promise<Buffer> {
  const client = getTtsClient();
  if (!client) {
    const err = new Error('Natural voice synthesis is not configured on this server.') as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  const preset = VOICE_PRESETS[params.voiceStyle];
  const stylePrompt = resolveStylePrompt(params.voiceStyle, params.context, params.slow);
  const cacheKey = `${preset.prebuiltVoice}|${params.context}|${params.slow ? 'slow' : 'norm'}|${params.text}`;

  const cached = getCachedWav(cacheKey);
  if (cached) return cached;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await client.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: stylePrompt,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: preset.prebuiltVoice,
              },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Voice model returned an empty audio payload.');
      }

      // Unary default from gemini-3.8-flash-lite-tts is a complete 24kHz mono 16-bit WAV file
      const wavBuffer = Buffer.from(base64Audio, 'base64');
      setCachedWav(cacheKey, wavBuffer);
      return wavBuffer;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/API_KEY|PERMISSION_DENIED|INVALID_ARGUMENT|400|403/i.test(msg)) {
        break;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Natural voice synthesis failed.');
}

export function createTtsRouter(): express.Router {
  const router = express.Router();

  router.post('/api/tts/speak', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.user!.sub;
    if (!checkTtsRateLimit(userId)) {
      res.setHeader('Retry-After', '30');
      res.status(429).json({ error: 'Too many voice playback requests right now. Please pause a moment and try again.' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const cleaned = cleanTextForSpeech(rawText);
    if (!cleaned) {
      res.status(400).json({ error: 'Text to speak is required.' });
      return;
    }

    const voiceStyle = normalizeVoiceStyle(req.body?.voiceStyle, userId);
    const context = normalizeContext(req.body?.context);
    const slow = Boolean(req.body?.slow) || (typeof req.body?.rate === 'number' && req.body.rate < 0.86);

    try {
      const wavBuffer = await synthesizeNaturalWav({
        text: cleaned,
        voiceStyle,
        context,
        slow,
      });

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(wavBuffer);
    } catch (err: unknown) {
      const status = (err as { statusCode?: number })?.statusCode || 502;
      const rawMsg = err instanceof Error ? err.message : 'Unable to generate natural voice audio right now.';
      if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
        res.status(429).json({ error: 'Voice service is busy right now. Please try again in a moment.' });
        return;
      }
      if (/API_KEY|PERMISSION_DENIED|403/i.test(rawMsg) || status === 503) {
        res.status(503).json({ error: 'Natural voice service is currently unavailable. Check GEMINI_API_KEY in Settings > Secrets.' });
        return;
      }
      console.error('Natural TTS error:', rawMsg.slice(0, 200));
      res.status(status).json({ error: 'Unable to play natural voice audio right now. Please try again.' });
    }
  });

  return router;
}
