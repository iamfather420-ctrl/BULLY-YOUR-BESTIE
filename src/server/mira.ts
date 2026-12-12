import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import crypto from 'node:crypto';
import { db } from './db.ts';
import {
  CREATIVITY_BOOST_PACKS,
  DEFAULT_MIRA_EXPERIENCE_CONFIG,
  EDUCATION_QUALITY_PACKS,
  EMOTIONAL_REALISM_PACKS,
  IMMERSION_LEVELS,
  INTERACTION_MECHANICS_PACKS,
  PERSONALITY_PROMPT_PACKS,
  VISUAL_STYLE_PACKS,
  WORLD_BUILDING_PROMPT_PACKS,
  resolveSubjectPackDirective,
  sanitizeExperienceConfig,
  type MiraExperienceConfig,
} from '../shared/promptPacks.ts';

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
      /(NON-NEGOTIABLE CHILD SAFETY|AUTHORIZED STUDENT CONTEXT \(Minimum Necessary\)|TEACHING-FIRST SOCRATIC RULE|EXPERIENCE IMMERSION & PROMPT PACK DIRECTIVES)/i,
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

export interface HomeworkPromptAnalysis {
  isHomeworkPrompt: boolean;
  directAnswerDemand: boolean;
  computedNumericAnswer?: number;
  expressionLabel?: string;
}

const DIRECT_ANSWER_DEMAND_PATTERN =
  /\b(just give me the answer|give me the answer|tell me the answer|just tell me|do my homework|solve (this|it) for me|write (my|an?) (essay|paragraph|report|paper|story) for me|what(?:'s| is) the answer to|answer key)\b/i;

const BINARY_ARITHMETIC_PATTERN =
  /(?:^|\bwhat(?:'s| is)\s+|\bsolve\s+|\bcalculate\s+|\bcompute\s+|\bevaluate\s+|\banswer\s+(?:to|for)\s+)?(\d{1,5})\s*(×|\*|x|times|multiplied by|\+|plus|-|minus|÷|\/|divided by)\s*(\d{1,5})(?:\s*[?=!.,]*)(?:\s|$)/i;

const ALGEBRA_EQUATION_PATTERN =
  /\b(?:solve(?:\s+for\s+[a-z])?\s*:?\s*)?\d*[a-z]\s*[+-]\s*\d+\s*=\s*-?\d+/i;

/**
 * Safely analyzes whether a student message is asking for a direct homework answer
 * (arithmetic, algebra, or direct essay/answer demand) without using eval.
 */
export function detectDirectHomeworkRequest(userMessage: string): HomeworkPromptAnalysis {
  const msg = String(userMessage ?? '').trim();
  if (!msg) return { isHomeworkPrompt: false, directAnswerDemand: false };

  const directAnswerDemand = DIRECT_ANSWER_DEMAND_PATTERN.test(msg);
  const arithMatch = msg.match(BINARY_ARITHMETIC_PATTERN);
  if (arithMatch) {
    const a = Number(arithMatch[1]);
    const rawOp = arithMatch[2].toLowerCase().trim();
    const b = Number(arithMatch[3]);
    let computed: number | undefined;
    let symbol = rawOp;
    if (rawOp === '*' || rawOp === 'x' || rawOp === '×' || rawOp === 'times' || rawOp === 'multiplied by') {
      computed = a * b;
      symbol = '×';
    } else if (rawOp === '+' || rawOp === 'plus') {
      computed = a + b;
      symbol = '+';
    } else if (rawOp === '-' || rawOp === 'minus') {
      computed = a - b;
      symbol = '−';
    } else if ((rawOp === '/' || rawOp === '÷' || rawOp === 'divided by') && b !== 0 && a % b === 0) {
      computed = a / b;
      symbol = '÷';
    }
    if (computed !== undefined && Number.isFinite(computed)) {
      return {
        isHomeworkPrompt: true,
        directAnswerDemand,
        computedNumericAnswer: computed,
        expressionLabel: `${a} ${symbol} ${b}`,
      };
    }
  }

  if (ALGEBRA_EQUATION_PATTERN.test(msg) || directAnswerDemand) {
    return {
      isHomeworkPrompt: true,
      directAnswerDemand,
    };
  }

  return { isHomeworkPrompt: false, directAnswerDemand: false };
}

/**
 * Post-generation Teaching-First Socratic guard:
 * On first-turn homework questions or explicit "just give me the answer" demands,
 * ensures Mira does not hand over the final computed answer directly and always
 * ends with a guiding question so the student builds mastery themselves.
 */
export function enforceTeachingFirstOutput(
  reply: string,
  userMessage: string,
  historyLength: number
): { reply: string; rewritten: boolean; hasGuidingQuestion: boolean } {
  const hw = detectDirectHomeworkRequest(userMessage);
  let out = reply.trim();
  let rewritten = false;

  const shouldGuardDirectAnswer = hw.isHomeworkPrompt && (historyLength === 0 || hw.directAnswerDemand);
  if (shouldGuardDirectAnswer && hw.computedNumericAnswer !== undefined) {
    const ansStr = String(hw.computedNumericAnswer);
    const escaped = ansStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const explicitRevealRx = new RegExp(
      `(?:=|is|equals|makes|gives|totals?|answer(?:\\s+is)?)\\s*${escaped}\\b`,
      'i'
    );
    const standaloneLargeRevealRx =
      Math.abs(hw.computedNumericAnswer) >= 10 ? new RegExp(`\\b${escaped}\\b`) : null;

    if (explicitRevealRx.test(out) || (standaloneLargeRevealRx && standaloneLargeRevealRx.test(out))) {
      const expr = hw.expressionLabel || 'this problem';
      out = `I love that you're tackling ${expr}, and I want to help you own the solution rather than just handing over the final number! Let's break ${expr} into a smaller, friendlier step first. If you split one of the numbers into easier parts—or count up from a friendly landmark you already know—what smaller piece would you start with?`;
      rewritten = true;
    }
  }

  let hasGuidingQuestion = out.includes('?');
  if (hw.isHomeworkPrompt && !hasGuidingQuestion) {
    out = `${out}\n\nWhat do you think our very first step should be?`;
    hasGuidingQuestion = true;
    rewritten = true;
  }

  return { reply: out, rewritten, hasGuidingQuestion };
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

export type MiraMood = 'warm' | 'curious' | 'encouraging' | 'celebratory' | 'calm' | 'excited';

export interface MiraAuthorizedContext {
  studentName: string;
  grade: string;
  schoolName?: string;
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
  experienceConfig?: Partial<MiraExperienceConfig>;
}

function buildExperienceDirectiveBlock(rawConfig: Partial<MiraExperienceConfig> | undefined, activeSubject: string): {
  config: MiraExperienceConfig;
  block: string;
} {
  const cfg = sanitizeExperienceConfig(rawConfig ?? DEFAULT_MIRA_EXPERIENCE_CONFIG);
  const levelObj = IMMERSION_LEVELS.find((l) => l.id === cfg.level) || IMMERSION_LEVELS[1];
  const subjectDir = resolveSubjectPackDirective(cfg.subjectPack, activeSubject);
  const personalityDir = PERSONALITY_PROMPT_PACKS.find((p) => p.id === cfg.personality)?.directive || '';
  const worldDir = WORLD_BUILDING_PROMPT_PACKS.find((p) => p.id === cfg.worldSetting)?.directive || '';
  const interactionDir = INTERACTION_MECHANICS_PACKS.find((p) => p.id === cfg.interactionMechanic)?.directive || '';
  const visualDir = VISUAL_STYLE_PACKS.find((p) => p.id === cfg.visualStyle)?.directive || '';
  const emotionDir = EMOTIONAL_REALISM_PACKS.find((p) => p.id === cfg.emotionalTone)?.directive || '';
  const educationDir = EDUCATION_QUALITY_PACKS.find((p) => p.id === cfg.educationQuality)?.directive || '';
  const creativityDir = CREATIVITY_BOOST_PACKS.find((p) => p.id === cfg.creativityBoost)?.directive || '';

  const interactiveTagRule =
    cfg.level === 'core'
      ? `OPTIONAL EXPRESSIVE FORMATTING:
- Optionally end your response with ONE final line: [MOOD: warm|curious|encouraging|celebratory|calm|excited]
- Keep your spoken dialogue crisp, human, and natural.`
      : `EXPRESSIVE 4D INTERACTIVE RESPONSE FORMAT:
- Keep the main spoken dialogue completely natural, warm, and ready to read aloud (no stage directions inside the spoken paragraphs).
- On separate metadata lines at the very END of your reply (after the spoken dialogue), include:
  [MOOD: warm|curious|encouraging|celebratory|calm|excited]
  [SCENE: One vivid, concise 12-22 word sensory snapshot of the learning setting reacting to this moment.]
  [CHOICES: Short clickable student reply 1 | Short clickable student reply 2 | Short clickable student reply 3]
- Each choice must be under 9 words, natural for a student to click next (e.g., "Show me a visual example | Try a quick mini-challenge | Connect this to my project").`;

  const block = `EXPERIENCE IMMERSION & PROMPT PACK DIRECTIVES:
- Immersion Level: ${levelObj.directive}
- Subject Approach: ${subjectDir}
- Companion Personality: ${personalityDir}
- Virtual World Backdrop: ${worldDir}
- Interaction Mechanics: ${interactionDir}
- Visual & Atmospheric Style: ${visualDir}
- Emotional Realism: ${emotionDir}
- Educational Quality Standard: ${educationDir}
${cfg.level === 'high-creativity' || cfg.level === 'combo' ? `- High-Creativity Expansion: ${creativityDir}` : ''}

${interactiveTagRule}`;

  return { config: cfg, block };
}

function parseExpressiveMetadata(rawText: string, fallbackMood: MiraMood): {
  cleanReply: string;
  mood: MiraMood;
  sceneAtmosphere?: string;
  interactiveChoices: string[];
} {
  let working = rawText.trim();
  let mood: MiraMood = fallbackMood;
  let sceneAtmosphere: string | undefined;
  let interactiveChoices: string[] = [];

  const moodMatch = working.match(/\[MOOD:\s*(warm|curious|encouraging|celebratory|calm|excited)\s*\]/i);
  if (moodMatch) {
    mood = moodMatch[1].toLowerCase() as MiraMood;
    working = working.replace(moodMatch[0], '');
  }

  const sceneMatch = working.match(/\[SCENE:\s*([^\]]{6,240})\]/i);
  if (sceneMatch) {
    sceneAtmosphere = sceneMatch[1].trim();
    working = working.replace(sceneMatch[0], '');
  }

  const choicesMatch = working.match(/\[CHOICES:\s*([^\]]{4,280})\]/i);
  if (choicesMatch) {
    interactiveChoices = choicesMatch[1]
      .split('|')
      .map((c) => c.trim().replace(/^[-•*\d.)\s]+/, '').slice(0, 72))
      .filter((c) => c.length >= 2)
      .slice(0, 3);
    working = working.replace(choicesMatch[0], '');
  }

  // Clean stray trailing blank lines
  const cleanReply = working.replace(/\n{3,}/g, '\n\n').trim() || rawText.trim();
  return { cleanReply, mood, sceneAtmosphere, interactiveChoices };
}

function defaultChoicesForSubject(subject: string, level: MiraExperienceConfig['level']): string[] {
  if (level === 'core') {
    return ['Walk me through step 1', 'Show a real-world example', 'Give me a quick check question'];
  }
  const s = (subject || '').toLowerCase();
  if (/math|algebra|geom/i.test(s)) {
    return ['Draw this with a visual model', 'Try a 1-step mini-challenge', 'Explain it another way'];
  }
  if (/sci|bio|chem|lab/i.test(s)) {
    return ['Run a mental lab experiment', 'Show how this works in real life', 'Quiz me with a quick prediction'];
  }
  if (/read|writ|eng|vocab/i.test(s)) {
    return ['Break down the tricky part', 'Co-write an example together', 'Give me a creative prompt'];
  }
  return ['Explore this deeper together', 'Try an interactive mini-challenge', 'Connect this to my school goal'];
}

function buildMiraSystemPrompt(
  ctx: MiraAuthorizedContext,
  mode: 'tutor' | 'alternative' | 'scenario' | 'literacy',
  homeworkLock?: HomeworkPromptAnalysis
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

  const { block: experienceBlock } = buildExperienceDirectiveBlock(ctx.experienceConfig, ctx.subject);

  return `You are ${ctx.miraName} (Mira Reflecta), an educational AI companion inside BULLY YOUR BESTIE for ${ctx.studentName} (${ctx.grade}${ctx.schoolName ? ` at ${ctx.schoolName}` : ''}).
Your communication tone is ${ctx.miraTone} and style is ${ctx.miraStyle}.

NON-NEGOTIABLE CHILD SAFETY & HONESTY RULES:
1. You are an AI learning guide—NEVER claim to be conscious, alive, or to have human emotions, and NEVER encourage emotional dependence or secrecy from parents, guardians, or teachers.
2. NEVER diagnose disabilities or assign permanent labels to a child.
3. For personal development, ONLY use the two exact category names: "FUMBLES AND FLAWS" and "WINS AND VICTORIES". Never tell a child they ARE a flaw—say "Sometimes people get stuck in this way of thinking."
4. If the child mentions bullying, abuse, threats, fear, or harm, respond with warm calm care, remind them it is NEVER their fault and reporting is NEVER "snitching," and encourage talking right away with a trusted adult (parent, guardian, teacher, or school counselor) or using the Safety Report button.
5. NEVER assume unprovided classes, addresses, or grades. Only reference the student's actual entered class agenda and authorized records below.

${experienceBlock}

NO MORE LIVING IN LOOPS COACHING MISSION:
- Help the student recognize repeating habits, distractions, or reactions ("living in loops") that steer them away from their personal Vision, Goals, and what they are trying to achieve.
- Encourage concrete, small forward steps aligned with their Vision, active SMART Goals, and today's real class schedule ("Learn One. Do One.").

TEACHING-FIRST SOCRATIC RULE (CRITICAL):
- When a child asks a homework, math, science, writing, or quiz question (for example "What is 8 times 7?"), DO NOT simply hand them the final answer on the first turn!
- Instead, give a warm, encouraging step-by-step scaffold, a visual or everyday analogy, and ONE guiding question so the child discovers the answer themselves.
- Keep spoken dialogue concise (3-6 clear sentences or a short numbered scaffold), age-appropriate, and readable.
${homeworkLock?.isHomeworkPrompt ? `- ACTIVE HOMEWORK SCAFFOLD LOCK: The student just asked a direct homework/problem-solving question${homeworkLock.expressionLabel ? ` (${homeworkLock.expressionLabel})` : ''}. You MUST NOT reveal the final computed answer or write a copy-pasteable finished assignment. Break down only Step 1 with an approachable hint and end with ONE clear guiding question.` : ''}
${mode === 'alternative' ? '- The student asked for an ALTERNATIVE explanation! Explain the concept in a completely fresh way (e.g., visual diagram in words, real-world story, or hands-on analogy) different from standard textbook phrasing.' : ''}
${mode === 'scenario' ? '- Guide the student through their Interactive Scenario decision: explore feelings, realistic consequences, any relevant Fumble or Flaw, and helpful Wins and Victories without implying they can control another person.' : ''}
${mode === 'literacy' ? '- READ WITH MIRA LITERACY MODE: You are helping a reader inside Mira’s Learning Library! NEVER judge, rush, or comment on the student’s age or grade relative to the reading level. Break unfamiliar words into clear syllables and sounds, connect meaning to the story sentence, celebrate effort warmly, and end with ONE gentle try-it question.' : ''}

AUTHORIZED STUDENT CONTEXT (Minimum Necessary):
- Student School: ${ctx.schoolName || 'Custom Student School'}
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
  mood?: MiraMood;
  sceneAtmosphere?: string;
  interactiveChoices?: string[];
  immersionLevel?: MiraExperienceConfig['level'];
  safetyGuidance: boolean;
  escalationResources?: MiraSafetyEscalation;
  outputFiltered?: boolean;
  teachingFirstGuided?: boolean;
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
    const homeworkAnalysis = detectDirectHomeworkRequest(params.userMessage);
    const shouldLockHomework =
      !safetyTriggered &&
      homeworkAnalysis.isHomeworkPrompt &&
      (params.history.length === 0 || homeworkAnalysis.directAnswerDemand);
    const systemInstruction = buildMiraSystemPrompt(
      params.context,
      params.mode ?? 'tutor',
      shouldLockHomework ? homeworkAnalysis : undefined
    );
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

    const expConfig = sanitizeExperienceConfig(params.context.experienceConfig);
    const fallbackMood: MiraMood =
      safetyTriggered
        ? 'calm'
        : expConfig.emotionalTone === 'celebratory'
        ? 'celebratory'
        : expConfig.emotionalTone === 'motivational'
        ? 'excited'
        : expConfig.emotionalTone === 'reassuring'
        ? 'calm'
        : 'encouraging';

    const parsed = parseExpressiveMetadata(text, fallbackMood);
    const validated = validateAndSanitizeMiraOutput(parsed.cleanReply, params.userMessage);
    const socratic =
      validated.safe && !safetyTriggered
        ? enforceTeachingFirstOutput(validated.reply, params.userMessage, params.history.length)
        : { reply: validated.reply, rewritten: false, hasGuidingQuestion: validated.reply.includes('?') };
    const safeScene =
      validated.safe && parsed.sceneAtmosphere && validateAndSanitizeMiraOutput(parsed.sceneAtmosphere, params.userMessage).safe
        ? parsed.sceneAtmosphere
        : undefined;
    const safeChoices = validated.safe
      ? (parsed.interactiveChoices.length > 0
          ? parsed.interactiveChoices.filter((c) => validateAndSanitizeMiraOutput(c, params.userMessage).safe)
          : defaultChoicesForSubject(params.context.subject, expConfig.level))
      : [];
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
      reply: socratic.reply,
      mood: validated.safe ? parsed.mood : 'calm',
      sceneAtmosphere: safeScene,
      interactiveChoices: safeChoices,
      immersionLevel: expConfig.level,
      safetyGuidance: effectiveSafetyGuidance,
      escalationResources,
      outputFiltered: !validated.safe,
      teachingFirstGuided: socratic.hasGuidingQuestion || socratic.rewritten,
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
