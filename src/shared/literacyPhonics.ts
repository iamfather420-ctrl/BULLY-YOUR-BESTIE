/**
 * BULLY YOUR BESTIE — STIGMA-FREE PHONICS, SYLLABLE & DECODING ENGINE
 *
 * Pure deterministic helper used by both client ("Sound It Out" interactive workshop)
 * and server ("Read With Mira" literacy scaffolding) so every unfamiliar word a child
 * taps immediately breaks down into clear syllables, phonetic sound chunks, and a
 * supportive decoding tip—without ever locking content by age.
 */
import type { LibraryPhonicsWord, ReadingStage } from './types';

export interface ReadingStageMeta {
  id: ReadingStage;
  label: string;
  shortLabel: string;
  subtitle: string;
  skills: string[];
  accentColor: string;
}

export const READING_STAGES: ReadingStageMeta[] = [
  {
    id: 'early',
    label: 'Early Readers',
    shortLabel: 'Foundations',
    subtitle: 'Letters, sounds, phonics blends, sight words, and clear sentences',
    skills: ['Letter Sounds', 'Phonics Blends', 'Sight Words', 'Simple Sentences'],
    accentColor: '#0284C7',
  },
  {
    id: 'developing',
    label: 'Developing Readers',
    shortLabel: 'Fluency',
    subtitle: 'Vocabulary building, expressive fluency, storytelling, and comprehension',
    skills: ['Vocabulary', 'Reading Fluency', 'Storytelling', 'Comprehension'],
    accentColor: '#0D9488',
  },
  {
    id: 'confident',
    label: 'Confident Readers',
    shortLabel: 'Exploration',
    subtitle: 'Literature, research methods, media literacy, and critical thinking',
    skills: ['Literature', 'Research Skills', 'Critical Thinking', 'Independent Reading'],
    accentColor: '#4F46E5',
  },
  {
    id: 'older',
    label: 'Older Students',
    shortLabel: 'Leadership',
    subtitle: 'Study strategies, structured writing craft, leadership, and life skills',
    skills: ['Study Resources', 'Writing Craft', 'Leadership', 'Life Skills'],
    accentColor: '#D97706',
  },
];

export const COMMON_SIGHT_WORDS = new Set([
  'the', 'and', 'with', 'they', 'said', 'have', 'from', 'what', 'when', 'where',
  'there', 'their', 'about', 'could', 'would', 'should', 'because', 'people',
  'friend', 'together', 'kind', 'help', 'every', 'always', 'through', 'thought',
  'laugh', 'listen', 'learn', 'world', 'light', 'bright', 'calm', 'brave',
]);

// Curated phonetic dictionary for high-value educational & story vocabulary
const CURATED_PHONICS: Record<string, LibraryPhonicsWord> = {
  step: { word: 'step', syllables: ['step'], phonemes: ['st', 'e', 'p'], hint: 'Blend "st" smoothly, then short "e" as in bed, then "p".' },
  path: { word: 'path', syllables: ['path'], phonemes: ['p', 'a', 'th'], hint: '"th" makes one soft breathy sound at the end.' },
  bright: { word: 'bright', syllables: ['bright'], phonemes: ['br', 'igh', 't'], hint: '"igh" works as a team to say the long "I" sound.' },
  kite: { word: 'kite', syllables: ['kite'], phonemes: ['k', 'i_e', 't'], hint: 'Silent "e" at the end helps the "i" say its name.' },
  bridge: { word: 'bridge', syllables: ['bridge'], phonemes: ['br', 'i', 'dge'], hint: '"dge" makes the soft "j" sound right after a short vowel.' },
  share: { word: 'share', syllables: ['share'], phonemes: ['sh', 'are'], hint: '"sh" makes one quiet sound like "shhh", then "air".' },
  kind: { word: 'kind', syllables: ['kind'], phonemes: ['k', 'i', 'nd'], hint: 'Here "i" says its long name before "nd".', isSightWord: true },
  friend: { word: 'friend', syllables: ['friend'], phonemes: ['fr', 'ie', 'nd'], hint: 'Tricky sight word: "ie" sounds like short "e" here (frend).', isSightWord: true },
  lantern: { word: 'lantern', syllables: ['lan', 'tern'], phonemes: ['l', 'a', 'n', 't', 'er', 'n'], hint: 'Break between the two consonants: lan · tern.' },
  ripple: { word: 'ripple', syllables: ['rip', 'ple'], phonemes: ['r', 'i', 'p', 'le'], hint: 'Double "p" keeps the "i" short: rip · ple.' },
  patience: { word: 'patience', syllables: ['pa', 'tience'], phonemes: ['p', 'a', 'sh', 'e', 'n', 's'], hint: '"ti" before "ence" sounds like "sh": pay · shence.' },
  courage: { word: 'courage', syllables: ['cour', 'age'], phonemes: ['k', 'ur', 'i', 'j'], hint: 'First chunk sounds like "ker", second sounds like "ij".' },
  listen: { word: 'listen', syllables: ['lis', 'ten'], phonemes: ['l', 'i', 's', 'e', 'n'], hint: 'The "t" is silent! Say "lis · en".', isSightWord: true },
  empathy: { word: 'empathy', syllables: ['em', 'pa', 'thy'], phonemes: ['e', 'm', 'p', 'a', 'th', 'ee'], hint: 'Three smooth beats: em · pa · thy (ending "y" says "ee").' },
  compass: { word: 'compass', syllables: ['com', 'pass'], phonemes: ['k', 'u', 'm', 'p', 'a', 's'], hint: 'Two beats: com · pass — a tool that helps you find direction.' },
  evidence: { word: 'evidence', syllables: ['ev', 'i', 'dence'], phonemes: ['e', 'v', 'i', 'd', 'e', 'n', 's'], hint: 'Three beats: ev · i · dence — facts that help verify a claim.' },
  conservatory: { word: 'conservatory', syllables: ['con', 'ser', 'va', 'to', 'ry'], phonemes: ['k', 'o', 'n', 's', 'er', 'v', 'a', 't', 'or', 'ee'], hint: 'Take it beat by beat: con · ser · va · to · ry.' },
  perspective: { word: 'perspective', syllables: ['per', 'spec', 'tive'], phonemes: ['p', 'er', 's', 'p', 'e', 'k', 't', 'i', 'v'], hint: 'Root "spec" means "to look" — how someone sees a situation.' },
  thesis: { word: 'thesis', syllables: ['the', 'sis'], phonemes: ['th', 'ee', 's', 'i', 's'], hint: 'Two beats: thee · sis — the main idea your writing proves.' },
  resilience: { word: 'resilience', syllables: ['re', 'sil', 'ience'], phonemes: ['r', 'ee', 'z', 'i', 'l', 'y', 'e', 'n', 's'], hint: 'Three beats: re · sil · ience — bouncing forward after setbacks.' },
  accountability: { word: 'accountability', syllables: ['ac', 'count', 'a', 'bil', 'i', 'ty'], phonemes: ['a', 'k', 'ou', 'n', 't', 'a', 'b', 'i', 'l', 'i', 't', 'ee'], hint: 'Spot the familiar word "count" inside: ac · count · a · bil · i · ty.' },
  together: { word: 'together', syllables: ['to', 'geth', 'er'], phonemes: ['t', 'oo', 'g', 'e', 'th', 'er'], hint: 'Three friendly beats: to · geth · er.', isSightWord: true },
};

const MULTI_LETTER_CHUNKS = [
  'igh', 'dge', 'tch', 'tion', 'sion', 'ough', 'eigh',
  'sh', 'ch', 'th', 'wh', 'ph', 'ck', 'ng', 'qu',
  'ee', 'ea', 'oo', 'ai', 'ay', 'oa', 'ow', 'ou', 'oi', 'oy', 'ar', 'er', 'ir', 'or', 'ur',
  'bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'tr',
];

export function cleanWordToken(raw: string): string {
  return raw.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '').trim();
}

function heuristicSyllables(word: string): string[] {
  const lower = word.toLowerCase();
  if (lower.length <= 3) return [lower];
  // Simple, reliable vowel-group splitting heuristic for English words
  const matches = lower.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?![aeiouy]))*/gi);
  if (!matches || matches.length === 0) return [lower];
  // Merge trailing silent-e syllable if it is only consonant+e (except -le)
  if (matches.length > 1) {
    const last = matches[matches.length - 1];
    if (/^[^aeiouy]?e$/.test(last) && !/le$/.test(last)) {
      matches[matches.length - 2] += last;
      matches.pop();
    }
  }
  return matches;
}

function heuristicPhonemes(word: string): string[] {
  const lower = word.toLowerCase();
  const out: string[] = [];
  let i = 0;
  while (i < lower.length) {
    let matched = '';
    for (const chunk of MULTI_LETTER_CHUNKS) {
      if (lower.startsWith(chunk, i)) {
        matched = chunk;
        break;
      }
    }
    if (matched) {
      out.push(matched);
      i += matched.length;
    } else {
      out.push(lower[i]);
      i += 1;
    }
  }
  return out;
}

/**
 * Breaks any word into syllables, phoneme sound tiles, sight-word flag,
 * and a warm decoding tip.
 */
export function analyzeWordPhonics(rawWord: string): LibraryPhonicsWord {
  const cleaned = cleanWordToken(rawWord);
  const lower = cleaned.toLowerCase();
  if (!lower) {
    return { word: '', syllables: [], phonemes: [], hint: 'Tap any word in the story to sound it out together.' };
  }
  if (CURATED_PHONICS[lower]) {
    return CURATED_PHONICS[lower];
  }
  const syllables = heuristicSyllables(lower);
  const phonemes = heuristicPhonemes(lower);
  const isSightWord = COMMON_SIGHT_WORDS.has(lower);
  const hint = isSightWord
    ? `"${cleaned}" is a frequent sight word—practice recognizing it smoothly in one glance.`
    : syllables.length > 1
    ? `Clap the ${syllables.length} beats slowly: ${syllables.join(' · ')}, then blend them together.`
    : `Tap each sound chunk (${phonemes.join(' + ')}) from left to right and slide them together.`;

  return {
    word: cleaned,
    syllables,
    phonemes,
    hint,
    isSightWord,
  };
}

/**
 * Starter phonics sound-blending deck for the "Sound It Out" workshop.
 */
export const PHONICS_WORKSHOP_SETS: Array<{
  id: string;
  title: string;
  focus: string;
  stage: ReadingStage;
  words: LibraryPhonicsWord[];
}> = [
  {
    id: 'phonics-short-blends',
    title: 'Short Vowels & Friendly Blends',
    focus: 'st · br · fr · sh',
    stage: 'early',
    words: [
      CURATED_PHONICS.step,
      CURATED_PHONICS.path,
      CURATED_PHONICS.share,
      CURATED_PHONICS.bright,
      CURATED_PHONICS.kite,
      CURATED_PHONICS.bridge,
    ],
  },
  {
    id: 'phonics-sight-kindness',
    title: 'Everyday Sight Words & Kindness',
    focus: 'High-frequency words in real stories',
    stage: 'early',
    words: [
      CURATED_PHONICS.kind,
      CURATED_PHONICS.friend,
      CURATED_PHONICS.listen,
      CURATED_PHONICS.together,
    ],
  },
  {
    id: 'phonics-syllables-fluency',
    title: 'Multi-Syllable Story Words',
    focus: 'Chunking longer words with confidence',
    stage: 'developing',
    words: [
      CURATED_PHONICS.lantern,
      CURATED_PHONICS.ripple,
      CURATED_PHONICS.patience,
      CURATED_PHONICS.courage,
      CURATED_PHONICS.empathy,
      CURATED_PHONICS.compass,
    ],
  },
  {
    id: 'phonics-academic-roots',
    title: 'Academic & Leadership Vocabulary',
    focus: 'Root words, prefixes & scholarly pronunciation',
    stage: 'confident',
    words: [
      CURATED_PHONICS.evidence,
      CURATED_PHONICS.perspective,
      CURATED_PHONICS.conservatory,
      CURATED_PHONICS.thesis,
      CURATED_PHONICS.resilience,
      CURATED_PHONICS.accountability,
    ],
  },
];
