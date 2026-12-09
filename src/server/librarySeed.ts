/**
 * BULLY YOUR BESTIE — MIRA'S LEARNING LIBRARY SCHEMA MIGRATION (v10) & SEED CATALOG
 *
 * Creates multi-tenant school-scoped literacy tables:
 * - library_curators (school librarians & authorized curators)
 * - library_books (4 stigma-free ability stages: early, developing, confident, older)
 * - library_reading_lists (librarian-curated collections & reading activities)
 * - student_reading_progress (private per-student reading & phonics progress)
 */
import type Database from 'better-sqlite3';
import { hashPassword } from './auth.ts';

interface SeedBookTemplate {
  slug: string;
  title: string;
  subtitle: string;
  author: string;
  readingStage: 'early' | 'developing' | 'confident' | 'older';
  skillFocus: string;
  category: string;
  estimatedMinutes: number;
  coverImageKey: 'early' | 'developing' | 'confident' | 'older' | 'hero';
  summary: string;
  pages: Array<{
    pageNum: number;
    heading: string;
    text: string;
    focusWords: string[];
    readingTip: string;
  }>;
  phonicsWords: Array<{
    word: string;
    syllables: string[];
    phonemes: string[];
    hint: string;
    isSightWord?: boolean;
  }>;
  comprehension: Array<{
    id: string;
    prompt: string;
    choices: string[];
    correctIndex: number;
    gentleHint: string;
    celebrationNote: string;
  }>;
}

const SEED_BOOKS: SeedBookTemplate[] = [
  {
    slug: 'sunny-steps',
    title: 'Sunny Steps on the Path',
    subtitle: 'Short vowels, friendly blends, and sharing with a friend',
    author: 'Mira Reflecta Literacy Studio',
    readingStage: 'early',
    skillFocus: 'Letter Sounds, Blends & Sight Words',
    category: 'Sound It Out Story',
    estimatedMinutes: 3,
    coverImageKey: 'early',
    summary:
      'A gentle, rhythmic story built with clear short vowels, consonant blends, and everyday sight words. Perfect for building reading confidence at any age.',
    pages: [
      {
        pageNum: 1,
        heading: 'The Bright Meadow',
        text: 'Pip the golden pup takes one bold step on the flat stone path. The sun is bright and warm. A red kite dips high in the blue sky.',
        focusWords: ['step', 'path', 'bright', 'kite'],
        readingTip: 'Tap any word to hear each sound chunk slowly, then blend them smoothly.',
      },
      {
        pageNum: 2,
        heading: 'A Kind Offer',
        text: 'Pip stops by the creek. A new friend sits on the grass with a tangled kite string. They help each other untie the knot, one calm tug at a time.',
        focusWords: ['friend', 'kind', 'they', 'help'],
        readingTip: 'Notice sight words like "they" and "friend"—say them in one smooth breath.',
      },
      {
        pageNum: 3,
        heading: 'Up Goes the Kite',
        text: 'With a quick run, the red kite lifts into the wind! Both friends grin and share the handle. Small kind steps can turn a hard start into a bright day.',
        focusWords: ['share', 'bright', 'step', 'kind'],
        readingTip: 'Read the last sentence aloud with a proud, steady voice!',
      },
    ],
    phonicsWords: [
      { word: 'step', syllables: ['step'], phonemes: ['st', 'e', 'p'], hint: 'Slide "s" and "t" together: st-e-p.' },
      { word: 'path', syllables: ['path'], phonemes: ['p', 'a', 'th'], hint: '"th" makes one gentle breathy sound.' },
      { word: 'bright', syllables: ['bright'], phonemes: ['br', 'igh', 't'], hint: '"igh" teams up to make the long "I" sound.' },
      { word: 'kite', syllables: ['kite'], phonemes: ['k', 'i_e', 't'], hint: 'Silent "e" helps "i" say its name.' },
      { word: 'friend', syllables: ['friend'], phonemes: ['fr', 'ie', 'nd'], hint: 'Sight word: say "frend" smoothly.', isSightWord: true },
      { word: 'share', syllables: ['share'], phonemes: ['sh', 'are'], hint: '"sh" makes one quiet sound, then "air".' },
    ],
    comprehension: [
      {
        id: 'q-sunny-1',
        prompt: 'What helped the new friend get the red kite back in the sky?',
        choices: [
          'They stayed calm and untied the tangled string together.',
          'They left the kite beside the creek.',
          'They waited for the wind to stop blowing.',
        ],
        correctIndex: 0,
        gentleHint: 'Take another peek at Page 2—what did they do together with the knot?',
        celebrationNote: 'Spot on! Working together calmly helped them solve the knot and fly the kite.',
      },
      {
        id: 'q-sunny-2',
        prompt: 'What is the gentle lesson at the end of the story?',
        choices: [
          'Only fast runners can fly kites.',
          'Small kind steps can turn a hard moment into a bright day.',
          'Never walk on stepping stones.',
        ],
        correctIndex: 1,
        gentleHint: 'Re-read the final sentence on Page 3 to see what small kind steps can do.',
        celebrationNote: 'Wonderful reading! You caught the heart of the story.',
      },
    ],
  },
  {
    slug: 'sound-bridge',
    title: 'The Sound Bridge',
    subtitle: 'Digraphs (sh, ch, th, wh) and speaking up clearly',
    author: 'Mira Reflecta Literacy Studio',
    readingStage: 'early',
    skillFocus: 'Digraphs & Everyday Sentences',
    category: 'Sound It Out Story',
    estimatedMinutes: 3,
    coverImageKey: 'early',
    summary:
      'Practice two-letter sound teams (sh, ch, th, wh) through clean, age-respectful sentences about listening well and crossing a wooden footbridge.',
    pages: [
      {
        pageNum: 1,
        heading: 'Two Letters, One Sound',
        text: 'Near the park stands a wide wooden bridge. When the wind shifts through the pines, it whispers a soft shhh sound across the path.',
        focusWords: ['bridge', 'when', 'path'],
        readingTip: 'Listen for two-letter teams: "wh" in when, "sh" in shifts, and "th" in through.',
      },
      {
        pageNum: 2,
        heading: 'Choosing Clear Words',
        text: 'Sam checks his shoes and chats with his buddy Noah. "Which trail shall we take?" asks Noah. "The flat path by the bench," says Sam with a smile.',
        focusWords: ['share', 'path', 'friend'],
        readingTip: 'Pause gently at quotation marks to bring each speaker’s voice to life.',
      },
      {
        pageNum: 3,
        heading: 'Listening Builds the Bridge',
        text: 'When we listen well and choose kind words, we build a strong bridge together. Every clear word helps someone feel welcome.',
        focusWords: ['listen', 'together', 'bridge', 'kind'],
        readingTip: 'Remember that the "t" in "listen" is silent—say lis · en.',
      },
    ],
    phonicsWords: [
      { word: 'bridge', syllables: ['bridge'], phonemes: ['br', 'i', 'dge'], hint: '"dge" makes the soft "j" sound after short "i".' },
      { word: 'listen', syllables: ['lis', 'ten'], phonemes: ['l', 'i', 's', 'e', 'n'], hint: 'Silent "t" sight word: lis · en.', isSightWord: true },
      { word: 'together', syllables: ['to', 'geth', 'er'], phonemes: ['t', 'oo', 'g', 'e', 'th', 'er'], hint: 'Three smooth beats: to · geth · er.', isSightWord: true },
    ],
    comprehension: [
      {
        id: 'q-bridge-1',
        prompt: 'Which trail did Sam and Noah decide to take?',
        choices: [
          'The flat path by the bench.',
          'The steep rocky cliff.',
          'They turned around and went home.',
        ],
        correctIndex: 0,
        gentleHint: 'Look at Sam’s answer on Page 2 inside the quotation marks.',
        celebrationNote: 'Great catch! Sam suggested the flat path by the bench.',
      },
      {
        id: 'q-bridge-2',
        prompt: 'According to Page 3, what helps build a strong bridge between people?',
        choices: [
          'Talking louder than everyone else.',
          'Listening well and choosing kind, clear words.',
          'Walking across the bridge alone.',
        ],
        correctIndex: 1,
        gentleHint: 'Check the first sentence on Page 3.',
        celebrationNote: 'Awesome comprehension! Listening and kind words build strong connections.',
      },
    ],
  },
  {
    slug: 'paper-lantern-boat',
    title: 'The Paper Lantern Boat',
    subtitle: 'Fluency, expressive dialogue, and repairing a friendship',
    author: 'Ms. Claire Bennett · School Librarian',
    readingStage: 'developing',
    skillFocus: 'Vocabulary, Storytelling & Fluency',
    category: 'Friendship & Empathy',
    estimatedMinutes: 5,
    coverImageKey: 'developing',
    summary:
      'Amara and Mateo want to launch a glowing paper boat across the school garden pond—but first they have to move past an earlier disagreement with patience and teamwork.',
    pages: [
      {
        pageNum: 1,
        heading: 'Two Halves of One Plan',
        text: 'Beside the quiet garden pond, Amara smoothed a square of tangerine paper across the wooden planks. Earlier that morning, she and Mateo had argued over whose sail design was stronger. Now the water sent a gentle ripple against the bank as Mateo walked back holding a fresh roll of tape.',
        focusWords: ['ripple', 'lantern', 'patience'],
        readingTip: 'Read with steady phrasing—pause briefly at commas to let the scene breathe.',
      },
      {
        pageNum: 2,
        heading: 'Listening Before Building',
        text: '"I rushed past your idea during homeroom," Mateo admitted quietly. "Your wide hull actually keeps the lantern balanced." Amara nodded, feeling her shoulders relax. "And your tall triangular sail catches the breeze better than mine. What if we combine both blueprints?"',
        focusWords: ['lantern', 'listen', 'together'],
        readingTip: 'Try using a slightly different tone for Mateo’s apology and Amara’s response.',
      },
      {
        pageNum: 3,
        heading: 'A Steady Launch',
        text: 'Working with patience, they glued the bright panels and nestled a safe LED tea-light inside the hull. When they set the paper lantern boat onto the pond, it glided smoothly past the lily pads. Neither blueprint had to win—listening with courage made both ideas stronger.',
        focusWords: ['patience', 'courage', 'empathy'],
        readingTip: 'Notice how the word "courage" here means being brave enough to apologize and collaborate.',
      },
    ],
    phonicsWords: [
      { word: 'lantern', syllables: ['lan', 'tern'], phonemes: ['l', 'a', 'n', 't', 'er', 'n'], hint: 'Split between the middle consonants: lan · tern.' },
      { word: 'ripple', syllables: ['rip', 'ple'], phonemes: ['r', 'i', 'p', 'le'], hint: 'Double "p" keeps the "i" short: rip · ple.' },
      { word: 'patience', syllables: ['pa', 'tience'], phonemes: ['p', 'a', 'sh', 'e', 'n', 's'], hint: '"ti" says "sh": pay · shence.' },
      { word: 'courage', syllables: ['cour', 'age'], phonemes: ['k', 'ur', 'i', 'j'], hint: 'Two beats: ker · ij.' },
    ],
    comprehension: [
      {
        id: 'q-lantern-1',
        prompt: 'What changed the mood between Amara and Mateo beside the pond?',
        choices: [
          'Mateo owned up to rushing past Amara’s idea, and Amara appreciated his sail design.',
          'A teacher forced them to build two separate boats.',
          'They decided to abandon the boat project completely.',
        ],
        correctIndex: 0,
        gentleHint: 'Re-read Page 2 to see what Mateo admitted and how Amara responded.',
        celebrationNote: 'Thoughtful reading! Honest ownership opened the door to real teamwork.',
      },
      {
        id: 'q-lantern-2',
        prompt: 'Why did the final paper lantern boat glide so smoothly?',
        choices: [
          'They combined Amara’s balanced hull with Mateo’s breeze-catching sail.',
          'They used heavy bricks inside the boat.',
          'Only one person built the entire thing.',
        ],
        correctIndex: 0,
        gentleHint: 'Check Page 2 and Page 3 to see which two strengths they combined.',
        celebrationNote: 'Exactly right! Blending both ideas made the boat stronger than either plan alone.',
      },
    ],
  },
  {
    slug: 'voices-science-courtyard',
    title: 'Voices in the Science Courtyard',
    subtitle: 'Context clues, active listening, and standing up with kindness',
    author: 'Horizon Crest Faculty Press',
    readingStage: 'developing',
    skillFocus: 'Reading Comprehension & Vocabulary',
    category: 'Friendship & Empathy',
    estimatedMinutes: 5,
    coverImageKey: 'developing',
    summary:
      'When a quieter lab partner is talked over during a solar-oven experiment, Devon learns how one calm sentence can shift an entire group toward respect.',
    pages: [
      {
        pageNum: 1,
        heading: 'The Crowded Table',
        text: 'Sunlight spilled across the courtyard tables as four fifth-graders tested their cardboard solar ovens. Priya noticed a gap in the foil lid that was letting heat escape, yet every time she began to speak, louder voices jumped ahead.',
        focusWords: ['courage', 'listen', 'empathy'],
        readingTip: 'Use context clues: what does "letting heat escape" tell you about why the gap matters?',
      },
      {
        pageNum: 2,
        heading: 'Making Space for Every Voice',
        text: 'Devon spotted Priya closing her notebook. Remembering his goal to practice empathy, he paused and said calmly, "Hold on—Priya noticed something about the foil angle. Priya, what did you see?" The table quieted immediately.',
        focusWords: ['empathy', 'patience', 'perspective'],
        readingTip: 'Notice how Devon used a steady, friendly invitation instead of starting an argument.',
      },
      {
        pageNum: 3,
        heading: 'The Temperature Climbs',
        text: 'Priya tilted the inner flap by two inches and sealed the edge. Within ten minutes, their thermometer rose twelve degrees—the highest reading in the courtyard. Real teamwork does not mean everyone shouts; it means making sure every voice is heard.',
        focusWords: ['together', 'respect', 'compass'],
        readingTip: 'Think about a time someone made space for your idea—how did that feel?',
      },
    ],
    phonicsWords: [
      { word: 'empathy', syllables: ['em', 'pa', 'thy'], phonemes: ['e', 'm', 'p', 'a', 'th', 'ee'], hint: 'Three smooth beats: em · pa · thy.' },
      { word: 'perspective', syllables: ['per', 'spec', 'tive'], phonemes: ['p', 'er', 's', 'p', 'e', 'k', 't', 'i', 'v'], hint: 'Root "spec" means "to look"—how someone views a moment.' },
    ],
    comprehension: [
      {
        id: 'q-courtyard-1',
        prompt: 'How did Devon help Priya without making the situation tense?',
        choices: [
          'He calmly paused the group and invited Priya to share what she spotted.',
          'He took Priya’s notebook and spoke for her without asking.',
          'He walked away to join another team.',
        ],
        correctIndex: 0,
        gentleHint: 'Look at Devon’s exact words on Page 2.',
        celebrationNote: 'Spot on! A calm invitation can protect respect and help the whole team succeed.',
      },
      {
        id: 'q-courtyard-2',
        prompt: 'What happened after the team listened to Priya’s adjustment?',
        choices: [
          'Their solar oven thermometer rose twelve degrees—the highest reading in the courtyard.',
          'The foil lid blew away in the wind.',
          'Nothing changed at all.',
        ],
        correctIndex: 0,
        gentleHint: 'Check Page 3 for the experiment outcome.',
        celebrationNote: 'Great detail recall! Listening to every teammate improved the science result too.',
      },
    ],
  },
  {
    slug: 'glass-conservatory-compass',
    title: 'The Glass Conservatory Compass',
    subtitle: 'Independent research, primary evidence, and critical inquiry',
    author: 'Ms. Claire Bennett · School Librarian',
    readingStage: 'confident',
    skillFocus: 'Research Skills & Critical Thinking',
    category: 'Science & Discovery',
    estimatedMinutes: 6,
    coverImageKey: 'confident',
    summary:
      'Inside a sunlit glass botanical conservatory, Elena investigates why the courtyard ferns are thriving on one side and fading on the other—learning how real researchers verify claims with evidence.',
    pages: [
      {
        pageNum: 1,
        heading: 'Question Before Conclusion',
        text: 'Morning light angled through the arched glass ribs of the conservatory library. Elena set a brass compass beside her field notebook. Half the class assumed the east ferns were drooping from a mysterious plant disease, yet nobody had measured the soil moisture or sunlight hours.',
        focusWords: ['conservatory', 'compass', 'evidence'],
        readingTip: 'Ask yourself: what is the difference between a quick assumption and tested evidence?',
      },
      {
        pageNum: 2,
        heading: 'Checking Primary Sources',
        text: 'Instead of repeating the rumor, Elena consulted the gardener’s logbook—a primary source—and mapped the afternoon shade with her compass. Her measurements revealed that an unshaded glass panel magnified midday heat directly onto the east terrace for three solid hours.',
        focusWords: ['evidence', 'perspective', 'conservatory'],
        readingTip: 'Notice how Elena cross-checked two independent sources: historical logs and direct measurements.',
      },
      {
        pageNum: 3,
        heading: 'Presenting Clear Findings',
        text: 'Elena shared her evidence map with the science club: no scary plant illness at all, just too much direct afternoon glare. A simple canvas shade cloth restored the ferns within two weeks. Good researchers stay curious, verify claims before repeating them, and let evidence guide action.',
        focusWords: ['evidence', 'compass', 'resilience'],
        readingTip: 'Where else in daily school life can checking facts before reacting prevent unnecessary worry?',
      },
    ],
    phonicsWords: [
      { word: 'conservatory', syllables: ['con', 'ser', 'va', 'to', 'ry'], phonemes: ['k', 'o', 'n', 's', 'er', 'v', 'a', 't', 'or', 'ee'], hint: 'Five steady beats: con · ser · va · to · ry.' },
      { word: 'evidence', syllables: ['ev', 'i', 'dence'], phonemes: ['e', 'v', 'i', 'd', 'e', 'n', 's'], hint: 'Three beats: ev · i · dence — verifiable facts.' },
      { word: 'compass', syllables: ['com', 'pass'], phonemes: ['k', 'u', 'm', 'p', 'a', 's'], hint: 'Two beats: com · pass.' },
    ],
    comprehension: [
      {
        id: 'q-conserv-1',
        prompt: 'Why was the gardener’s logbook useful to Elena’s investigation?',
        choices: [
          'It served as a primary source she could combine with her own compass and shade measurements.',
          'It told her to ignore sunlight and only guess.',
          'It confirmed the unproven rumor without any data.',
        ],
        correctIndex: 0,
        gentleHint: 'Re-read Page 2 where Elena checks the logbook and maps afternoon shade.',
        celebrationNote: 'Sharp critical thinking! Combining primary records with direct observation builds strong evidence.',
      },
      {
        id: 'q-conserv-2',
        prompt: 'What actually caused the east ferns to droop?',
        choices: [
          'A contagious plant illness.',
          'Three hours of magnified midday glare through an unshaded glass panel.',
          'Too much shade cloth.',
        ],
        correctIndex: 1,
        gentleHint: 'Look at the end of Page 2 and the start of Page 3.',
        celebrationNote: 'Excellent! Verifying the facts led to a simple, effective fix.',
      },
    ],
  },
  {
    slug: 'breaking-the-rumor-loop',
    title: 'Breaking the Rumor Loop',
    subtitle: 'Media literacy, perspective-taking, and choosing your response',
    author: 'BULLY YOUR BESTIE Editorial Collective',
    readingStage: 'confident',
    skillFocus: 'Literature, Media Literacy & Empathy',
    category: 'Social & Emotional Growth',
    estimatedMinutes: 6,
    coverImageKey: 'confident',
    summary:
      'Explore how rumors accelerate in group chats—and how applying the Fumbles and Flaws and Wins and Victories mindset turns bystanders into thoughtful upstanders.',
    pages: [
      {
        pageNum: 1,
        heading: 'How a Loop Accelerates',
        text: 'A single cropped screenshot rarely tells the full story, yet social pressure pushes people to react before checking context. In literature and real life alike, jumping to conclusions creates a repeating loop where small misunderstandings swell into hurt feelings.',
        focusWords: ['perspective', 'evidence', 'empathy'],
        readingTip: 'Spot the cause-and-effect link between cropped context and fast emotional reactions.',
      },
      {
        pageNum: 2,
        heading: 'The Three-Question Pause',
        text: 'Confident readers apply the same critical thinking to conversations that they apply to articles: Is this verified? Whose perspective is missing? Would repeating this help or harm? Pausing for ten seconds interrupts the rumor loop before it gains momentum.',
        focusWords: ['perspective', 'accountability', 'courage'],
        readingTip: 'Notice how asking three calm questions requires zero hostility—just steady clarity.',
      },
      {
        pageNum: 3,
        heading: 'From Bystander to Upstander',
        text: 'When you decline to forward an unverified rumor and check privately on the classmate being targeted, you demonstrate quiet accountability. You cannot control every message others send, but you always author your own next chapter.',
        focusWords: ['accountability', 'resilience', 'empathy'],
        readingTip: 'Connect this idea to your own Vision Compass: what kind of community do your words build?',
      },
    ],
    phonicsWords: [
      { word: 'accountability', syllables: ['ac', 'count', 'a', 'bil', 'i', 'ty'], phonemes: ['a', 'k', 'ou', 'n', 't', 'a', 'b', 'i', 'l', 'i', 't', 'ee'], hint: 'Find "count" inside: ac · count · a · bil · i · ty.' },
      { word: 'resilience', syllables: ['re', 'sil', 'ience'], phonemes: ['r', 'ee', 'z', 'i', 'l', 'y', 'e', 'n', 's'], hint: 'Three beats: re · sil · ience.' },
    ],
    comprehension: [
      {
        id: 'q-rumor-1',
        prompt: 'What is the purpose of the "Three-Question Pause" described on Page 2?',
        choices: [
          'To check verification, missing perspectives, and impact before repeating a claim.',
          'To win an online argument as fast as possible.',
          'To avoid ever talking to classmates.',
        ],
        correctIndex: 0,
        gentleHint: 'Re-read the three questions listed on Page 2.',
        celebrationNote: 'Spot on! Critical literacy protects both truth and kindness.',
      },
      {
        id: 'q-rumor-2',
        prompt: 'How can a student shift from bystander to upstander in a rumor situation?',
        choices: [
          'Forward the screenshot to ask more people what they think.',
          'Decline to spread unverified rumors and privately check in on the targeted classmate.',
          'Post an angry reply in all caps.',
        ],
        correctIndex: 1,
        gentleHint: 'Look at the first sentence of Page 3.',
        celebrationNote: 'Strong insight! Quiet accountability stops rumors and supports peers safely.',
      },
    ],
  },
  {
    slug: 'architects-of-clear-writing',
    title: 'Architects of Clear Writing',
    subtitle: 'Essay structure, thesis craft, and active study strategies',
    author: 'Ms. Claire Bennett · School Librarian',
    readingStage: 'older',
    skillFocus: 'Writing Support & Study Resources',
    category: 'Study & Writing Craft',
    estimatedMinutes: 7,
    coverImageKey: 'older',
    summary:
      'A practical studio guide for older students on turning scattered notes into crisp arguments, building an evidence-backed thesis, and revising drafts without self-criticism.',
    pages: [
      {
        pageNum: 1,
        heading: 'Blueprint Before Bricks',
        text: 'Strong writers rarely produce polished paragraphs on the first pass. They start with a clear thesis—one specific claim that answers "so what?"—and sketch three supporting pillars of evidence before worrying about perfect phrasing.',
        focusWords: ['thesis', 'evidence', 'perspective'],
        readingTip: 'Try testing a thesis with the question: could a thoughtful reader ask for proof of this claim?',
      },
      {
        pageNum: 2,
        heading: 'Active Recall Beats Rereading',
        text: 'When studying for exams or writing research papers, passively highlighting pages creates an illusion of mastery. Instead, close the book after each section and summarize the core idea in two sentences of your own words. Any gap you spot becomes your exact focus area.',
        focusWords: ['resilience', 'evidence', 'accountability'],
        readingTip: 'Pair active recall with Mira Reflecta: explain a concept in your own words and ask Mira to probe your understanding.',
      },
      {
        pageNum: 3,
        heading: 'Revision as Version 2',
        text: 'Treat every first draft as Version 1—proof that you started. During revision, trim filler words, verify that each paragraph links back to your thesis, and read your work aloud to catch awkward rhythm. Clear writing is clear thinking made visible.',
        focusWords: ['thesis', 'resilience', 'patience'],
        readingTip: 'Reading your essay aloud is one of the fastest ways to spot missing transitions.',
      },
    ],
    phonicsWords: [
      { word: 'thesis', syllables: ['the', 'sis'], phonemes: ['th', 'ee', 's', 'i', 's'], hint: 'Two beats: thee · sis — your central claim.' },
      { word: 'resilience', syllables: ['re', 'sil', 'ience'], phonemes: ['r', 'ee', 'z', 'i', 'l', 'y', 'e', 'n', 's'], hint: 'Bouncing forward through Version 1 to Version 2.' },
    ],
    comprehension: [
      {
        id: 'q-writing-1',
        prompt: 'Why does Page 2 recommend summarizing a section from memory instead of only highlighting?',
        choices: [
          'Active recall reveals real understanding and pinpoints exact gaps to study.',
          'Highlighters are not allowed in libraries.',
          'Summarizing takes less thought than reading.',
        ],
        correctIndex: 0,
        gentleHint: 'Look at the contrast between passive highlighting and active recall on Page 2.',
        celebrationNote: 'Exactly! Active recall builds durable memory and clearer writing.',
      },
      {
        id: 'q-writing-2',
        prompt: 'What is a reliable technique for catching awkward rhythm during revision?',
        choices: [
          'Submitting the very first draft without reading it.',
          'Reading the draft aloud and linking every paragraph back to the thesis.',
          'Adding extra filler words to make paragraphs longer.',
        ],
        correctIndex: 1,
        gentleHint: 'Check Page 3 under "Revision as Version 2".',
        celebrationNote: 'Well read! Reading aloud sharpens clarity and flow immediately.',
      },
    ],
  },
  {
    slug: 'leading-without-loudness',
    title: 'Leading Without Loudness',
    subtitle: 'Self-advocacy, calm boundaries, and everyday leadership skills',
    author: 'BULLY YOUR BESTIE Leadership Lab',
    readingStage: 'older',
    skillFocus: 'Leadership, Boundaries & Life Skills',
    category: 'Leadership & Life Skills',
    estimatedMinutes: 7,
    coverImageKey: 'older',
    summary:
      'Real leadership is built on steadiness, preparation, and respect. Learn practical scripts for advocating for yourself, setting healthy boundaries, and guiding teams through friction.',
    pages: [
      {
        pageNum: 1,
        heading: 'Influence Built on Trust',
        text: 'Many people mistake leadership for being the loudest voice in the room. In school clubs, sports, and future careers, the leaders people actually trust are the ones who follow through on commitments, credit teammates openly, and stay composed under pressure.',
        focusWords: ['accountability', 'courage', 'resilience'],
        readingTip: 'Think of one leader you admire—what specific habit makes people trust them?',
      },
      {
        pageNum: 2,
        heading: 'Clear Boundaries Without Hostility',
        text: 'Setting a healthy boundary does not require anger. Use a calm three-part script: name the observation, state your limit clearly, and offer the constructive next step. For example: "I want our project to succeed, and I need us to stick to respectful language while we divide tasks."',
        focusWords: ['perspective', 'courage', 'patience'],
        readingTip: 'Notice how firm boundaries and calm respect work together—they are never opposites.',
      },
      {
        pageNum: 3,
        heading: 'Lifelong Learners Lead Best',
        text: 'Whether you are mastering foundational reading skills at age ten or preparing college study plans at age seventeen, asking for coaching is a hallmark of strength. Leaders stay curious, welcome honest feedback, and lift others up alongside them.',
        focusWords: ['resilience', 'empathy', 'accountability'],
        readingTip: 'Every skill—reading, writing, leadership—grows through steady, stigma-free practice.',
      },
    ],
    phonicsWords: [
      { word: 'accountability', syllables: ['ac', 'count', 'a', 'bil', 'i', 'ty'], phonemes: ['a', 'k', 'ou', 'n', 't', 'a', 'b', 'i', 'l', 'i', 't', 'ee'], hint: 'Following through reliably on commitments.' },
      { word: 'perspective', syllables: ['per', 'spec', 'tive'], phonemes: ['p', 'er', 's', 'p', 'e', 'k', 't', 'i', 'v'], hint: 'Understanding how others experience a situation.' },
    ],
    comprehension: [
      {
        id: 'q-lead-1',
        prompt: 'What are the three parts of the calm boundary script introduced on Page 2?',
        choices: [
          'Name the observation, state your limit clearly, and offer a constructive next step.',
          'Raise your voice, interrupt first, and walk out.',
          'Stay completely silent and hope things change.',
        ],
        correctIndex: 0,
        gentleHint: 'Look closely at the second sentence on Page 2.',
        celebrationNote: 'Strong leadership skill! Calm clarity protects respect and moves groups forward.',
      },
      {
        id: 'q-lead-2',
        prompt: 'Why does Page 3 describe asking for coaching or learning foundational skills as a strength?',
        choices: [
          'Because lifelong learners stay curious, welcome feedback, and grow at every stage.',
          'Because only younger students ever learn new skills.',
          'Because leaders never make mistakes.',
        ],
        correctIndex: 0,
        gentleHint: 'Re-read the opening sentence of Page 3.',
        celebrationNote: 'Inspiring takeaway! Growth belongs to every learner at every age.',
      },
    ],
  },
];

export function applyMigrationV10(targetDb: Database.Database): void {
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS library_curators (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'School Librarian',
      can_curate_library INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_library_curators_school ON library_curators(school_id);

    CREATE TABLE IF NOT EXISTS library_books (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL,
      reading_stage TEXT NOT NULL CHECK(reading_stage IN ('early','developing','confident','older')),
      skill_focus TEXT NOT NULL,
      category TEXT NOT NULL,
      estimated_minutes INTEGER NOT NULL DEFAULT 4,
      cover_image_key TEXT NOT NULL DEFAULT 'early',
      summary TEXT NOT NULL,
      pages_json TEXT NOT NULL,
      phonics_words_json TEXT NOT NULL DEFAULT '[]',
      comprehension_json TEXT NOT NULL DEFAULT '[]',
      is_published INTEGER NOT NULL DEFAULT 1,
      curated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_library_books_school_stage ON library_books(school_id, reading_stage, is_published);

    CREATE TABLE IF NOT EXISTS library_reading_lists (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      reading_stage TEXT NOT NULL DEFAULT 'all' CHECK(reading_stage IN ('all','early','developing','confident','older')),
      book_ids_json TEXT NOT NULL DEFAULT '[]',
      activity_prompt TEXT NOT NULL DEFAULT '',
      curated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_library_lists_school ON library_reading_lists(school_id);

    CREATE TABLE IF NOT EXISTS student_reading_progress (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
      pages_read INTEGER NOT NULL DEFAULT 0,
      total_pages INTEGER NOT NULL DEFAULT 1,
      words_practiced_json TEXT NOT NULL DEFAULT '[]',
      comprehension_score INTEGER,
      comprehension_total INTEGER,
      completed_at TEXT,
      last_read_at TEXT NOT NULL,
      UNIQUE(student_id, book_id)
    );

    CREATE INDEX IF NOT EXISTS idx_reading_progress_student ON student_reading_progress(student_id, school_id);
  `);

  const hasMig10 = targetDb.prepare('SELECT 1 FROM schema_migrations WHERE version = 10').get();
  if (!hasMig10) {
    targetDb.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (10, ?, ?)').run(
      'mira_learning_library_and_librarian_studio',
      new Date().toISOString()
    );
  }

  // Idempotently seed School Librarian curator account & school-scoped starter library catalog
  const horizonSchool = targetDb.prepare("SELECT id, org_id FROM schools WHERE id = 'school-horizon'").get() as
    | { id: string; org_id: string }
    | undefined;
  if (!horizonSchool) return; // Initial school seed has not run yet; post-seed runMigrations() will populate cleanly

  const now = new Date().toISOString();
  const demoPass = hashPassword('BestieWorld2026!');

  targetDb
    .prepare(
      `INSERT OR IGNORE INTO users (id, email, password_hash, display_name, role, school_id, org_id, is_active, created_at)
       VALUES ('librarian-claire', 'claire.bennett@horizoncrest.academy', ?, 'Ms. Claire Bennett', 'teacher', 'school-horizon', ?, 1, ?)`
    )
    .run(demoPass, horizonSchool.org_id, now);

  targetDb
    .prepare(
      `INSERT OR IGNORE INTO user_role_assignments (id, user_id, school_id, org_id, role_key, granted_by, is_active, created_at)
       VALUES ('ura-librarian-claire', 'librarian-claire', 'school-horizon', ?, 'teacher', 'system-v10', 1, ?)`
    )
    .run(horizonSchool.org_id, now);

  targetDb
    .prepare(
      `INSERT OR IGNORE INTO library_curators (user_id, school_id, title, can_curate_library, created_at)
       VALUES ('librarian-claire', 'school-horizon', 'School Librarian', 1, ?)`
    )
    .run(now);

  // Also ensure Horizon Crest teacher & admin can curate library materials if needed
  targetDb
    .prepare(
      `INSERT OR IGNORE INTO library_curators (user_id, school_id, title, can_curate_library, created_at)
       VALUES ('teacher-brooks', 'school-horizon', 'Literacy & Classroom Teacher', 1, ?)`
    )
    .run(now);
  targetDb
    .prepare(
      `INSERT OR IGNORE INTO library_curators (user_id, school_id, title, can_curate_library, created_at)
       VALUES ('admin-owner', 'school-horizon', 'School Administrator', 1, ?)`
    )
    .run(now);

  // Seed library books & reading lists per existing school so every tenant is strictly isolated
  const schools = targetDb.prepare('SELECT id FROM schools').all() as Array<{ id: string }>;
  const insertBook = targetDb.prepare(
    `INSERT OR IGNORE INTO library_books (
      id, school_id, title, subtitle, author, reading_stage, skill_focus, category,
      estimated_minutes, cover_image_key, summary, pages_json, phonics_words_json,
      comprehension_json, is_published, curated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
  );
  const insertList = targetDb.prepare(
    `INSERT OR IGNORE INTO library_reading_lists (
      id, school_id, title, description, reading_stage, book_ids_json, activity_prompt, curated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const s of schools) {
    const curatorId = s.id === 'school-horizon' ? 'librarian-claire' : null;
    for (const tpl of SEED_BOOKS) {
      const bookId = `book-${s.id}-${tpl.slug}`;
      insertBook.run(
        bookId,
        s.id,
        tpl.title,
        tpl.subtitle,
        tpl.author,
        tpl.readingStage,
        tpl.skillFocus,
        tpl.category,
        tpl.estimatedMinutes,
        tpl.coverImageKey,
        tpl.summary,
        JSON.stringify(tpl.pages),
        JSON.stringify(tpl.phonicsWords),
        JSON.stringify(tpl.comprehension),
        curatorId,
        now,
        now
      );
    }

    insertList.run(
      `list-${s.id}-foundations`,
      s.id,
      'Sound It Out Starter Shelf',
      'Stigma-free phonics, friendly blends, and clear sentences open to every reader building strong reading foundations.',
      'early',
      JSON.stringify([`book-${s.id}-sunny-steps`, `book-${s.id}-sound-bridge`]),
      'Activity: Use Listen & Read on one story, tap 3 words in Sound It Out, and read your favorite sentence aloud with Mira.',
      curatorId,
      now,
      now
    );

    insertList.run(
      `list-${s.id}-empathy-fluency`,
      s.id,
      'Empathy, Friendship & Expressive Reading',
      'Stories exploring teamwork, repairing friendships, and making space for every classmate’s voice.',
      'developing',
      JSON.stringify([`book-${s.id}-paper-lantern-boat`, `book-${s.id}-voices-science-courtyard`]),
      'Activity: Practice expressive dialogue reading, then answer the gentle comprehension check-in.',
      curatorId,
      now,
      now
    );

    insertList.run(
      `list-${s.id}-research-leadership`,
      s.id,
      'Curious Researchers & Calm Leaders',
      'Evidence-based thinking, media literacy, essay architecture, and steady everyday leadership for confident and older students.',
      'confident',
      JSON.stringify([
        `book-${s.id}-glass-conservatory-compass`,
        `book-${s.id}-breaking-the-rumor-loop`,
        `book-${s.id}-architects-of-clear-writing`,
        `book-${s.id}-leading-without-loudness`,
      ]),
      'Activity: Pick one research or leadership guide, summarize one page in your own words, and ask Mira Reflecta for a critical-thinking challenge.',
      curatorId,
      now,
      now
    );
  }

  // Register Mira's Learning Library in Control Center Feature Inventory
  targetDb
    .prepare(
      `INSERT OR IGNORE INTO feature_inventory (
        id, feature_name, phase, status, completed_functionality, missing_functionality,
        backend_status, db_status, frontend_status, test_summary, known_defects,
        dependencies, evidence, updated_at
      ) VALUES (
        'feat-mira-library',
        'Mira''s Learning Library & Librarian Studio',
        'Phase 13 — Literacy, Phonics & School Library',
        'IMPLEMENTED',
        ?,
        'None',
        'CONNECTED',
        'SQLite v10 (library_curators, library_books, library_reading_lists, student_reading_progress)',
        'IMPLEMENTED',
        'Covered by tests/mira-library.test.ts',
        'None recorded',
        'None',
        'Multi-stage stigma-free literacy system with Listen & Read, Sound It Out, Read With Mira, Reading Comprehension, and Librarian Management.',
        ?
      )`
    )
    .run(
      'Stigma-free ability-based reading across 4 stages (Early, Developing, Confident, Older), synchronized Listen & Read word highlighting, Sound It Out phonics & syllable lab, Read With Mira AI word guidance, gentle Reading Comprehension check-ins, and multi-tenant Librarian book & reading-list curation.',
      now
    );
}
