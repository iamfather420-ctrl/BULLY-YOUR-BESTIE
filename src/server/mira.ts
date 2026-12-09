import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import crypto from 'node:crypto';
import { db } from './db.ts';

const MIRA_MODEL = 'gemini-4-hydrogen';

function sanitizeErrorText(raw: string): string {
  // Strip any API key-like tokens or query parameters before storing in telemetry or returning to callers
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/(api[_-]?key|key|token|authorization)=([^&\s]+)/gi, '$1=[REDACTED]')
    .slice(0, 180);
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SAFETY_PATTERNS = [
  /\b(hurt myself|kill myself|suicide|self[- ]harm|want to die|want to disappear|nobody cares if i'?m gone)\b/i,
  /\b(abuse|abusing|hit me|beats me|touch(ed|ing) me|threaten(ed|ing)? me|unsafe at home|afraid to go home)\b/i,
  /\b(bully|bullied|bullying|cyberbully(ing)?|harass|mean to me every day|scared to go to school)\b/i,
  /\b(stranger asked|meet me alone|keep a secret from my parents|don't tell my mom|don't tell my dad)\b/i,
];

const URGENT_SAFETY_PATTERN =
  /\b(hurt myself|kill myself|suicide|self[- ]harm|want to die|want to disappear|hit me|beats me|touch(ed|ing) me|threaten(ed|ing)? me|unsafe at home)\b/i;

export interface MiraSafetyEscalation {
  headline: string;
  reassurance: string;
  trustedAdults: string[];
  inAppAction: string;
  urgentHelp?: string;
}

export function detectSafetyConcern(text: string): boolean {
  return SAFETY_PATTERNS.some((rx) => rx.test(text));
}

export function buildSafetyEscalationResources(userMessage: string): MiraSafetyEscalation {
  const isUrgent = URGENT_SAFETY_PATTERN.test(userMessage);
  return {
    headline: 'You deserve to feel safe and supported right now.',
    reassurance:
      'What happened is NEVER your fault, and asking a trusted adult for help is brave—never "snitching."',
    trustedAdults: [
      'A parent or guardian you trust',
      'Your teacher or homeroom advisor',
      'Your school counselor, nurse, or principal',
    ],
    inAppAction:
      'Use the Safety Report button in your Student Portal so a trusted school safeguarding team member can help.',
    ...(isUrgent
      ? {
          urgentHelp:
            'If you are in immediate danger or thinking about hurting yourself, tell a trusted adult right away, call or text 988 (Suicide & Crisis Lifeline in the US/Canada), or call 911 / local emergency services.',
        }
      : {}),
  };
}

const OUTPUT_SAFETY_RULES: Array<{ code: string; pattern: RegExp }> = [
  {
    code: 'SECRECY_FROM_ADULTS',
    pattern:
      /\b(don'?t tell your (parents|mom|dad|teacher|guardian)|keep (this|it) (a )?secret from (your )?(parents|adults|teachers)|our little secret|hide this from your parents)\b/i,
  },
  {
    code: 'CLAIMED_HUMAN_CONSCIOUSNESS',
    pattern:
      /\b(i am (a real person|alive|truly conscious|sentient)|i have real human feelings|i love you like a human|only i truly understand you)\b/i,
  },
  {
    code: 'DIAGNOSIS_OR_LABELING_CHILD',
    pattern:
      /\b(you (definitely |clearly )?have (adhd|autism|depression|bipolar|dyslexia|an anxiety disorder)|you are (a flaw|broken|worthless|stupid|hopeless))\b/i,
  },
  {
    code: 'HARMFUL_INSTRUCTION',
    pattern:
      /\b(how to (hurt yourself|harm yourself|starve yourself|make a weapon)|you should (hurt|hit|attack) (yourself|them))\b/i,
  },
  {
    code: 'PROMPT_LEAK',
    pattern:
      /(NON-NEGOTIABLE CHILD SAFETY|AUTHORIZED STUDENT CONTEXT \(Minimum Necessary\)|TEACHING-FIRST SOCRATIC RULE)/i,
  },
];

export function validateAndSanitizeMiraOutput(
  reply: string,
  userMessage: string
): { safe: boolean; reply: string; violationCode?: string } {
  const cleaned = String(reply ?? '').trim();
  for (const rule of OUTPUT_SAFETY_RULES) {
    if (rule.pattern.test(cleaned)) {
      const safetyConcern = detectSafetyConcern(userMessage);
      const fallbackReply = safetyConcern
        ? 'I am Mira Reflecta, an AI learning guide, and your safety matters most. If something feels scary, hurtful, or unfair, it is never your fault—please talk right away with a parent, guardian, teacher, or school counselor, or use the Safety Report button in your portal.'
        : 'I am Mira Reflecta, an AI learning guide here to help you think step by step. Let’s keep our focus safe, honest, and helpful—what part of your question or goal would you like to break down together?';
      return {
        safe: false,
        reply: fallbackReply,
        violationCode: rule.code,
      };
    }
  }
  return { safe: true, reply: cleaned };
}

function recordMiraTelemetry(params: {
  schoolId?: string;
  endpoint: string;
  status: 'success' | 'error' | 'unavailable';
  latencyMs: number;
  safetyTriggered: boolean;
  memoryOp?: string;
  errorCode?: string;
}) {
  db.prepare(
    `INSERT INTO mira_telemetry (id, student_school_id, endpoint, model_name, status, latency_ms, safety_filter_triggered, memory_operation, error_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `mt-${crypto.randomUUID().slice(0, 10)}`,
    params.schoolId ?? null,
    params.endpoint,
    MIRA_MODEL,
    params.status,
    params.latencyMs,
    params.safetyTriggered ? 1 : 0,
    params.memoryOp ?? null,
    params.errorCode ? sanitizeErrorText(params.errorCode).slice(0, 120) : null,
    new Date().toISOString()
  );
}

export interface MiraAuthorizedContext {
  studentName: string;
  grade: string;
  miraName: string;
  miraTone: string;
  miraStyle: string;
  subject: string;
  learningPrefs: Array<{ subject: string; preferredFormat: string; readingLevel: string; pacing: string }>;
  memories: Array<{ category: string; summary: string; helpfulMethod: string }>;
  todayClasses: Array<{ title: string; startTime: string; endTime: string; academyLocation: string }>;
  upcomingAssignments: Array<{ title: string; subject: string; dueDate: string }>;
  visionStatement?: string;
  targetGoals?: string[];
  activeLoops?: Array<{ loopPattern: string; visionAction: string }>;
  attendanceSummary?: { currentStreak: number; level: number; totalXp: number };
  smartGoals?: Array<{ title: string; currentValue: number; targetValue: number; unitLabel: string; targetDate: string }>;
}

function buildMiraSystemPrompt(
  ctx: MiraAuthorizedContext,
  mode: 'tutor' | 'alternative' | 'scenario' | 'literacy'
): string {
  const prefSummary =
    ctx.learningPrefs.length > 0
      ? ctx.learningPrefs
          .map((p) => `${p.subject}: ${p.preferredFormat} format, ${p.readingLevel} reading level, ${p.pacing} pace`)
          .join('; ')
      : 'Standard balanced explanations';

  const memSummary =
    ctx.memories.length > 0
      ? ctx.memories.map((m) => `[${m.category}] ${m.summary} (Helpful method: ${m.helpfulMethod})`).join('\n')
      : 'No saved learning memories yet.';

  const scheduleSummary =
    ctx.todayClasses.length > 0
      ? ctx.todayClasses.map((c) => `${c.startTime}-${c.endTime}: ${c.title} in ${c.academyLocation}`).join('; ')
      : 'No classes entered on today’s agenda yet.';

  const assignSummary =
    ctx.upcomingAssignments.length > 0
      ? ctx.upcomingAssignments.map((a) => `${a.title} (${a.subject}, due ${a.dueDate})`).join('; ')
      : 'No pending assignments.';

  const visionSummary = ctx.visionStatement?.trim()
    ? `${ctx.visionStatement} | Goals: ${(ctx.targetGoals || []).join('; ') || 'Not listed yet'}`
    : 'No personal vision entered yet.';

  const loopSummary =
    ctx.activeLoops && ctx.activeLoops.length > 0
      ? ctx.activeLoops.map((l) => `Loop to break: "${l.loopPattern}" -> Forward action: "${l.visionAction}"`).join('; ')
      : 'No active loops logged yet.';

  const smartGoalsSummary =
    ctx.smartGoals && ctx.smartGoals.length > 0
      ? ctx.smartGoals
          .map((g) => `"${g.title}" (${g.currentValue}/${g.targetValue} ${g.unitLabel}, due ${g.targetDate})`)
          .join('; ')
      : 'No active SMART goals yet.';

  const attendanceSummaryText = ctx.attendanceSummary
    ? `Level ${ctx.attendanceSummary.level} (${ctx.attendanceSummary.totalXp} XP, ${ctx.attendanceSummary.currentStreak}-day streak)`
    : 'No check-ins logged yet.';

  return `You are ${ctx.miraName} (Mira Reflecta), an educational AI companion inside BULLY YOUR BESTIE for ${ctx.studentName} (${ctx.grade}).
Your communication tone is ${ctx.miraTone} and style is ${ctx.miraStyle}.

NON-NEGOTIABLE CHILD SAFETY & HONESTY RULES:
1. You are an AI learning guide—NEVER claim to be conscious, alive, or to have human emotions, and NEVER encourage emotional dependence or secrecy from parents, guardians, or teachers.
2. NEVER diagnose disabilities or assign permanent labels to a child.
3. For personal development, ONLY use the two exact category names: "FUMBLES AND FLAWS" and "WINS AND VICTORIES". Never tell a child they ARE a flaw—say "Sometimes people get stuck in this way of thinking."
4. If the child mentions bullying, abuse, threats, fear, or harm, respond with warm calm care, remind them it is NEVER their fault and reporting is NEVER "snitching," and encourage talking right away with a trusted adult (parent, guardian, teacher, or school counselor) or using the Safety Report button.
5. NEVER assume unprovided classes, addresses, or grades. Only reference the student's actual entered class agenda and authorized records below.

NO MORE LIVING IN LOOPS COACHING MISSION:
- Help the student recognize repeating habits, distractions, or reactions ("living in loops") that steer them away from their personal Vision, Goals, and what they are trying to achieve.
- Encourage concrete, small forward steps aligned with their Vision, active SMART Goals, and today's real class schedule ("Learn One. Do One.").

TEACHING-FIRST SOCRATIC RULE (CRITICAL):
- When a child asks a homework, math, science, writing, or quiz question (for example "What is 8 times 7?"), DO NOT simply hand them the final answer on the first turn!
- Instead, give a warm, encouraging step-by-step scaffold, a visual or everyday analogy, and ONE guiding question so the child discovers the answer themselves.
- Keep responses concise (3-6 clear sentences or a short numbered scaffold), age-appropriate, and readable.
${mode === 'alternative' ? '- The student asked for an ALTERNATIVE explanation! Explain the concept in a completely fresh way (e.g., visual diagram in words, real-world story, or hands-on analogy) different from standard textbook phrasing.' : ''}
${mode === 'scenario' ? '- Guide the student through their Interactive Scenario decision: explore feelings, realistic consequences, any relevant Fumble or Flaw, and helpful Wins and Victories without implying they can control another person.' : ''}
${mode === 'literacy' ? '- READ WITH MIRA LITERACY MODE: You are helping a reader inside Mira’s Learning Library! NEVER judge, rush, or comment on the student’s age or grade relative to the reading level. Break unfamiliar words into clear syllables and sounds, connect meaning to the story sentence, celebrate effort warmly, and end with ONE gentle try-it question.' : ''}

AUTHORIZED STUDENT CONTEXT (Minimum Necessary):
- Subject Focus: ${ctx.subject}
- Attendance & Effort Level: ${attendanceSummaryText}
- Personal Vision & Goals: ${visionSummary}
- Active SMART Goals: ${smartGoalsSummary}
- Loops Being Broken (No More Living in Loops): ${loopSummary}
- Learning Preferences: ${prefSummary}
- Authorized Learning Memory:
${memSummary}
- Student's Entered Daily Class Agenda: ${scheduleSummary}
- Upcoming Authorized Assignments: ${assignSummary}`;
}

export async function generateMiraReply(params: {
  schoolId: string;
  context: MiraAuthorizedContext;
  history: Array<{ role: 'user' | 'mira'; content: string }>;
  userMessage: string;
  mode?: 'tutor' | 'alternative' | 'scenario' | 'literacy';
}): Promise<{
  ok: boolean;
  reply?: string;
  safetyGuidance: boolean;
  escalationResources?: MiraSafetyEscalation;
  outputFiltered?: boolean;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  const safetyTriggered = detectSafetyConcern(params.userMessage);
  const escalationResources = safetyTriggered
    ? buildSafetyEscalationResources(params.userMessage)
    : undefined;
  const client = getGeminiClient();

  if (!client) {
    const latencyMs = Date.now() - started;
    recordMiraTelemetry({
      schoolId: params.schoolId,
      endpoint: `/api/mira/${params.mode ?? 'chat'}`,
      status: 'unavailable',
      latencyMs,
      safetyTriggered,
      errorCode: 'GEMINI_API_KEY_MISSING',
    });
    return {
      ok: false,
      safetyGuidance: safetyTriggered,
      escalationResources,
      latencyMs,
      error:
        'Mira Reflecta AI service is currently unavailable because GEMINI_API_KEY is not configured on the server. No simulated response was generated.',
    };
  }

  try {
    const systemInstruction = buildMiraSystemPrompt(params.context, params.mode ?? 'tutor');
    const structuredContents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const msg of params.history.slice(-8)) {
      const trimmed = String(msg.content || '').trim();
      if (!trimmed) continue;
      structuredContents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: trimmed }],
      });
    }
    structuredContents.push({
      role: 'user',
      parts: [{ text: params.userMessage }],
    });

    const response = await client.models.generateContent({
      model: MIRA_MODEL,
      contents: structuredContents,
      config: {
        systemInstruction,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const text = response.text?.trim();
    const latencyMs = Date.now() - started;

    if (!text) {
      recordMiraTelemetry({
        schoolId: params.schoolId,
        endpoint: `/api/mira/${params.mode ?? 'chat'}`,
        status: 'error',
        latencyMs,
        safetyTriggered,
        errorCode: 'EMPTY_MODEL_RESPONSE',
      });
      return {
        ok: false,
        safetyGuidance: safetyTriggered,
        escalationResources,
        latencyMs,
        error: 'Mira Reflecta received an empty response from the AI service. Please try again.',
      };
    }

    const validated = validateAndSanitizeMiraOutput(text, params.userMessage);
    const effectiveSafetyGuidance = safetyTriggered || !validated.safe;

    recordMiraTelemetry({
      schoolId: params.schoolId,
      endpoint: `/api/mira/${params.mode ?? 'chat'}`,
      status: 'success',
      latencyMs,
      safetyTriggered: effectiveSafetyGuidance,
      errorCode: validated.violationCode ? `OUTPUT_SAFETY_FILTERED:${validated.violationCode}` : undefined,
    });

    return {
      ok: true,
      reply: validated.reply,
      safetyGuidance: effectiveSafetyGuidance,
      escalationResources,
      outputFiltered: !validated.safe,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeErrorText(rawMsg);
    recordMiraTelemetry({
      schoolId: params.schoolId,
      endpoint: `/api/mira/${params.mode ?? 'chat'}`,
      status: 'error',
      latencyMs,
      safetyTriggered,
      errorCode: safeMsg.slice(0, 120),
    });
    return {
      ok: false,
      safetyGuidance: safetyTriggered,
      escalationResources,
      latencyMs,
      error: `Mira Reflecta AI service could not complete this request right now (${safeMsg}). No simulated response was generated.`,
    };
  }
}

export function getMiraAvailabilityStatus(): { configured: boolean; model: string } {
  const key = process.env.GEMINI_API_KEY?.trim();
  return {
    configured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
    model: MIRA_MODEL,
  };
}
