import type { AffirmationCategory, BadgeCategory, BadgeTier } from './types';

export interface BadgeCatalogItem {
  key: string;
  title: string;
  description: string;
  category: BadgeCategory;
  tier: BadgeTier;
  iconKey: string;
  xpReward: number;
  target: number;
  metricLabel: string;
}

export const BADGE_CATALOG: BadgeCatalogItem[] = [
  {
    key: 'first-checkin',
    title: 'First Bell Explorer',
    description: 'Complete your first real-agenda attendance check-in.',
    category: 'attendance',
    tier: 'bronze',
    iconKey: 'flame',
    xpReward: 15,
    target: 1,
    metricLabel: 'check-ins',
  },
  {
    key: 'streak-guardian',
    title: 'Steady Rhythm Guardian',
    description: 'Reach a 3-day compassionate attendance streak.',
    category: 'attendance',
    tier: 'silver',
    iconKey: 'calendar',
    xpReward: 30,
    target: 3,
    metricLabel: 'best streak days',
  },
  {
    key: 'goal-architect',
    title: 'SMART Goal Architect',
    description: 'Create at least 2 structured SMART goals toward your vision.',
    category: 'goals',
    tier: 'bronze',
    iconKey: 'target',
    xpReward: 20,
    target: 2,
    metricLabel: 'SMART goals created',
  },
  {
    key: 'smart-finisher',
    title: 'Vision Finisher',
    description: 'Complete a SMART goal from start to finish.',
    category: 'goals',
    tier: 'gold',
    iconKey: 'trophy',
    xpReward: 40,
    target: 1,
    metricLabel: 'SMART goals completed',
  },
  {
    key: 'loop-breaker',
    title: 'Loop Breaker Pioneer',
    description: 'Replace an unhelpful habit loop with a vision-aligned action.',
    category: 'growth',
    tier: 'silver',
    iconKey: 'compass',
    xpReward: 30,
    target: 1,
    metricLabel: 'loops broken',
  },
  {
    key: 'growth-chronicler',
    title: 'Growth Chronicler',
    description: 'Document 3 evidence-based learning or growth records.',
    category: 'growth',
    tier: 'silver',
    iconKey: 'book',
    xpReward: 25,
    target: 3,
    metricLabel: 'growth records',
  },
  {
    key: 'affirmation-spark',
    title: 'Daily Spark',
    description: 'Claim your first Daily Affirmation and reflect on your mindset.',
    category: 'affirmations',
    tier: 'bronze',
    iconKey: 'sun',
    xpReward: 15,
    target: 1,
    metricLabel: 'affirmations claimed',
  },
  {
    key: 'mindful-author',
    title: 'Mindset Author',
    description: 'Write your own personal affirmation to encourage your future self.',
    category: 'affirmations',
    tier: 'silver',
    iconKey: 'sparkles',
    xpReward: 20,
    target: 1,
    metricLabel: 'custom affirmations',
  },
  {
    key: 'world-architect',
    title: 'World Architect',
    description: 'Build and save a personal 3D Creative World.',
    category: 'creative',
    tier: 'bronze',
    iconKey: 'globe',
    xpReward: 20,
    target: 1,
    metricLabel: 'saved worlds',
  },
  {
    key: 'arcade-challenger',
    title: 'Arcade Challenger',
    description: 'Complete 2 skill or cooperative sessions in the Digital Arcade.',
    category: 'arcade',
    tier: 'silver',
    iconKey: 'gamepad',
    xpReward: 25,
    target: 2,
    metricLabel: 'arcade sessions',
  },
  {
    key: 'kind-bestie',
    title: 'Kindness & Accountability Ally',
    description: 'Build a shared goal with an approved Bestie to lift each other up.',
    category: 'friendship',
    tier: 'gold',
    iconKey: 'heart',
    xpReward: 35,
    target: 1,
    metricLabel: 'shared Bestie goals',
  },
  {
    key: 'xp-trailblazer',
    title: 'Bulldog Trailblazer',
    description: 'Earn 150 total XP across attendance, goals, badges, and affirmations.',
    category: 'growth',
    tier: 'platinum',
    iconKey: 'crown',
    xpReward: 50,
    target: 150,
    metricLabel: 'total XP',
  },
];

export interface CuratedAffirmationItem {
  id: string;
  text: string;
  category: AffirmationCategory;
}

export const DAILY_AFFIRMATIONS_CATALOG: CuratedAffirmationItem[] = [
  {
    id: 'aff-conf-1',
    category: 'confidence',
    text: 'You make your world—the world does not make you. Today I choose actions that move toward my vision.',
  },
  {
    id: 'aff-conf-2',
    category: 'confidence',
    text: 'Asking a question in class is a sign of curiosity and courage, never weakness.',
  },
  {
    id: 'aff-conf-3',
    category: 'confidence',
    text: 'My voice matters, my ideas are worth testing, and I belong in every room I walk into.',
  },
  {
    id: 'aff-conf-4',
    category: 'confidence',
    text: 'I do not need to be perfect to begin—starting with one honest step builds real confidence.',
  },
  {
    id: 'aff-focus-1',
    category: 'focus',
    text: 'No more living in loops: when a distraction pulls at me, I pause and steer back toward my goals.',
  },
  {
    id: 'aff-focus-2',
    category: 'focus',
    text: 'One focused ten-minute block moves me closer to my dreams than an hour of rushing.',
  },
  {
    id: 'aff-focus-3',
    category: 'focus',
    text: 'I can break big challenges into small, friendly parts and solve them one step at a time.',
  },
  {
    id: 'aff-focus-4',
    category: 'focus',
    text: 'My agenda is my compass today—I walk into each classroom ready to learn something useful.',
  },
  {
    id: 'aff-kind-1',
    category: 'kindness',
    text: 'Real friends help each other become stronger without ever tearing each other down.',
  },
  {
    id: 'aff-kind-2',
    category: 'kindness',
    text: 'Listening with open channels lets me discover ideas I could never see alone.',
  },
  {
    id: 'aff-kind-3',
    category: 'kindness',
    text: 'Standing up for respect and kindness makes my whole school safer for everyone.',
  },
  {
    id: 'aff-kind-4',
    category: 'kindness',
    text: 'Encouraging a bestie when a task feels hard multiplies both of our strengths.',
  },
  {
    id: 'aff-res-1',
    category: 'resilience',
    text: 'A mistake is not a dead end—it is blueprint data for an even stronger Version 2.',
  },
  {
    id: 'aff-res-2',
    category: 'resilience',
    text: 'When I feel frustrated, I can pause, breathe, and choose a Fix or Correction instead of quitting.',
  },
  {
    id: 'aff-res-3',
    category: 'resilience',
    text: 'Learn One, Do One: every small lesson I practice today strengthens my tomorrow.',
  },
  {
    id: 'aff-res-4',
    category: 'resilience',
    text: 'A rough day never erases my earned progress, my effort, or who I am becoming.',
  },
  {
    id: 'aff-cre-1',
    category: 'creativity',
    text: 'My life is my biggest art project, and I hold the brush for what I build next.',
  },
  {
    id: 'aff-cre-2',
    category: 'creativity',
    text: 'Curiosity turns ordinary lessons into inventions, stories, and worlds only I can imagine.',
  },
  {
    id: 'aff-cre-3',
    category: 'creativity',
    text: 'I am allowed to experiment, test bold ideas, and learn from what surprises me.',
  },
  {
    id: 'aff-cre-4',
    category: 'creativity',
    text: 'Every book, sketch, and problem I explore adds new tools to my creative studio.',
  },
];

export const AFFIRMATION_CATEGORY_LABELS: Record<AffirmationCategory, string> = {
  confidence: 'Confidence',
  focus: 'Focus',
  kindness: 'Kindness',
  resilience: 'Resilience',
  creativity: 'Creativity',
};

export const BADGE_CATEGORY_LABELS: Record<BadgeCategory, string> = {
  attendance: 'Attendance',
  goals: 'SMART Goals',
  growth: 'Growth & Loops',
  affirmations: 'Affirmations',
  arcade: 'Digital Arcade',
  creative: 'Creative Worlds',
  friendship: 'Bestie & Kindness',
};
