/**
 * BULLY YOUR BESTIE — MIRA'S LEARNING LIBRARY API ROUTES
 *
 * Implements:
 * - GET  /api/library/catalog         (School-scoped stigma-free catalog, reading lists & private progress)
 * - POST /api/library/progress        (Persist reading pages, phonics words practiced & comprehension check-ins)
 * - POST /api/library/read-with-mira  (Live Mira Reflecta guided reading + deterministic Sound It Out breakdown)
 * - POST /api/library/books           (Librarian/Teacher/Admin: curate & publish a new book/lesson)
 * - PUT  /api/library/books/:id       (Librarian/Teacher/Admin: update an existing school book)
 * - DELETE /api/library/books/:id     (Librarian/Teacher/Admin: remove a school book)
 * - POST /api/library/lists           (Librarian/Teacher/Admin: create a curated reading list & activity)
 * - DELETE /api/library/lists/:id     (Librarian/Teacher/Admin: remove a curated reading list)
 */
import express from 'express';
import crypto from 'node:crypto';
import { db, logAudit } from './db.ts';
import { requireAuth, type AuthedRequest } from './auth.ts';
import { generateMiraReply } from './mira.ts';
import { analyzeWordPhonics } from '../shared/literacyPhonics.ts';
import type {
  LibraryBook,
  LibraryBookPage,
  LibraryComprehensionQuestion,
  LibraryPhonicsWord,
  LibraryReadingList,
  ReadingStage,
  StudentReadingProgress,
} from '../shared/types.ts';

const VALID_STAGES = new Set<ReadingStage>(['early', 'developing', 'confident', 'older']);
const VALID_COVERS = new Set(['early', 'developing', 'confident', 'older', 'hero']);

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getLibraryCuratorStatus(userId: string, schoolId: string, role: string): {
  canCurate: boolean;
  curatorTitle: string | null;
} {
  const row = db
    .prepare('SELECT title, can_curate_library FROM library_curators WHERE user_id = ? AND school_id = ?')
    .get(userId, schoolId) as { title: string; can_curate_library: number } | undefined;
  if (row && row.can_curate_library === 1) {
    return { canCurate: true, curatorTitle: row.title };
  }
  if (role === 'admin' || role === 'school' || role === 'teacher') {
    return {
      canCurate: true,
      curatorTitle: role === 'admin' ? 'App Admin' : role === 'school' ? 'School Director' : 'Classroom Educator',
    };
  }
  return { canCurate: false, curatorTitle: null };
}

function mapBookRow(row: any): LibraryBook {
  return {
    id: row.id,
    schoolId: row.school_id,
    title: row.title,
    subtitle: row.subtitle || '',
    author: row.author,
    readingStage: row.reading_stage as ReadingStage,
    skillFocus: row.skill_focus,
    category: row.category,
    estimatedMinutes: Number(row.estimated_minutes) || 4,
    coverImageKey: (VALID_COVERS.has(row.cover_image_key) ? row.cover_image_key : 'early') as LibraryBook['coverImageKey'],
    summary: row.summary,
    pages: safeJsonParse<LibraryBookPage[]>(row.pages_json, []),
    phonicsWords: safeJsonParse<LibraryPhonicsWord[]>(row.phonics_words_json, []),
    comprehension: safeJsonParse<LibraryComprehensionQuestion[]>(row.comprehension_json, []),
    isPublished: Boolean(row.is_published),
    curatedBy: row.curated_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapListRow(row: any): LibraryReadingList {
  return {
    id: row.id,
    schoolId: row.school_id,
    title: row.title,
    description: row.description,
    readingStage: row.reading_stage as ReadingStage | 'all',
    bookIds: safeJsonParse<string[]>(row.book_ids_json, []),
    activityPrompt: row.activity_prompt || '',
    curatedBy: row.curated_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validatePagesInput(rawPages: unknown): LibraryBookPage[] | null {
  if (!Array.isArray(rawPages) || rawPages.length === 0 || rawPages.length > 24) return null;
  const cleaned: LibraryBookPage[] = [];
  for (let i = 0; i < rawPages.length; i++) {
    const p = rawPages[i] as any;
    if (!p || typeof p.text !== 'string' || p.text.trim().length < 5) return null;
    cleaned.push({
      pageNum: i + 1,
      heading: typeof p.heading === 'string' && p.heading.trim() ? p.heading.trim().slice(0, 100) : `Page ${i + 1}`,
      text: p.text.trim().slice(0, 2400),
      focusWords: Array.isArray(p.focusWords)
        ? p.focusWords
            .filter((w: unknown): w is string => typeof w === 'string' && w.trim().length > 0)
            .map((w: string) => w.trim().slice(0, 40))
            .slice(0, 10)
        : [],
      readingTip: typeof p.readingTip === 'string' && p.readingTip.trim() ? p.readingTip.trim().slice(0, 240) : undefined,
    });
  }
  return cleaned;
}

function validateComprehensionInput(rawQuestions: unknown): LibraryComprehensionQuestion[] {
  if (!Array.isArray(rawQuestions)) return [];
  const cleaned: LibraryComprehensionQuestion[] = [];
  for (const item of rawQuestions.slice(0, 8)) {
    const q = item as any;
    if (!q || typeof q.prompt !== 'string' || !q.prompt.trim()) continue;
    if (!Array.isArray(q.choices) || q.choices.length < 2) continue;
    const choices = q.choices
      .filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      .map((c: string) => c.trim().slice(0, 220))
      .slice(0, 4);
    if (choices.length < 2) continue;
    const correctIndex =
      typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < choices.length
        ? Math.floor(q.correctIndex)
        : 0;
    cleaned.push({
      id: typeof q.id === 'string' && q.id.trim() ? q.id.trim().slice(0, 40) : `q-${crypto.randomUUID().slice(0, 8)}`,
      prompt: q.prompt.trim().slice(0, 300),
      choices,
      correctIndex,
      gentleHint:
        typeof q.gentleHint === 'string' && q.gentleHint.trim()
          ? q.gentleHint.trim().slice(0, 260)
          : 'Take another calm look back at the story—you’ve got this!',
      celebrationNote:
        typeof q.celebrationNote === 'string' && q.celebrationNote.trim()
          ? q.celebrationNote.trim().slice(0, 260)
          : 'Great thinking! You understood the heart of this section.',
    });
  }
  return cleaned;
}

function buildPhonicsWordsFromInput(rawPhonics: unknown, pages: LibraryBookPage[]): LibraryPhonicsWord[] {
  if (Array.isArray(rawPhonics) && rawPhonics.length > 0) {
    return rawPhonics
      .slice(0, 16)
      .map((item: any) => {
        if (typeof item === 'string') return analyzeWordPhonics(item);
        if (item && typeof item.word === 'string' && item.word.trim()) {
          const fallback = analyzeWordPhonics(item.word);
          return {
            word: item.word.trim().slice(0, 40),
            syllables: Array.isArray(item.syllables) && item.syllables.length > 0 ? item.syllables.slice(0, 8) : fallback.syllables,
            phonemes: Array.isArray(item.phonemes) && item.phonemes.length > 0 ? item.phonemes.slice(0, 16) : fallback.phonemes,
            hint: typeof item.hint === 'string' && item.hint.trim() ? item.hint.trim().slice(0, 220) : fallback.hint,
            isSightWord: Boolean(item.isSightWord ?? fallback.isSightWord),
          };
        }
        return null;
      })
      .filter((x): x is LibraryPhonicsWord => Boolean(x && x.word));
  }

  // Automatically derive phonics spotlights from page focusWords when librarian leaves phonics blank
  const seen = new Set<string>();
  const derived: LibraryPhonicsWord[] = [];
  for (const p of pages) {
    for (const w of p.focusWords ?? []) {
      const key = w.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        const analyzed = analyzeWordPhonics(w);
        if (analyzed.word) derived.push(analyzed);
      }
    }
  }
  return derived.slice(0, 12);
}

export function createLibraryRouter(): express.Router {
  const router = express.Router();

  // 1. Get school-scoped stigma-free catalog, reading lists, and private student reading progress
  router.get('/api/library/catalog', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const role = req.user!.role;
    const stageFilter = typeof req.query.stage === 'string' && VALID_STAGES.has(req.query.stage as ReadingStage)
      ? (req.query.stage as ReadingStage)
      : null;

    const { canCurate, curatorTitle } = getLibraryCuratorStatus(uid, schoolId, role);

    const bookRows = stageFilter
      ? db
          .prepare(
            `SELECT * FROM library_books
             WHERE school_id = ? AND reading_stage = ? ${canCurate ? '' : 'AND is_published = 1'}
             ORDER BY created_at DESC, title ASC`
          )
          .all(schoolId, stageFilter)
      : db
          .prepare(
            `SELECT * FROM library_books
             WHERE school_id = ? ${canCurate ? '' : 'AND is_published = 1'}
             ORDER BY
               CASE reading_stage WHEN 'early' THEN 1 WHEN 'developing' THEN 2 WHEN 'confident' THEN 3 ELSE 4 END,
               title ASC`
          )
          .all(schoolId);

    const listRows = db
      .prepare('SELECT * FROM library_reading_lists WHERE school_id = ? ORDER BY created_at DESC')
      .all(schoolId);

    const progressRows = db
      .prepare('SELECT * FROM student_reading_progress WHERE student_id = ? AND school_id = ?')
      .all(uid, schoolId) as any[];

    const progressByBook: Record<string, StudentReadingProgress> = {};
    for (const p of progressRows) {
      progressByBook[p.book_id] = {
        bookId: p.book_id,
        pagesRead: Number(p.pages_read) || 0,
        totalPages: Number(p.total_pages) || 1,
        wordsPracticed: safeJsonParse<string[]>(p.words_practiced_json, []),
        comprehensionScore: p.comprehension_score !== null ? Number(p.comprehension_score) : null,
        comprehensionTotal: p.comprehension_total !== null ? Number(p.comprehension_total) : null,
        completedAt: p.completed_at ?? null,
        lastReadAt: p.last_read_at,
      };
    }

    // Aggregate anonymized engagement summary for school librarian / staff (zero private per-student shaming)
    let schoolStats: { totalBooks: number; totalLists: number; totalCompletions: number; activeReaders: number } | undefined;
    if (canCurate) {
      const compRow = db
        .prepare('SELECT COUNT(*) as c, COUNT(DISTINCT student_id) as readers FROM student_reading_progress WHERE school_id = ? AND completed_at IS NOT NULL')
        .get(schoolId) as { c: number; readers: number };
      schoolStats = {
        totalBooks: bookRows.length,
        totalLists: listRows.length,
        totalCompletions: compRow?.c ?? 0,
        activeReaders: compRow?.readers ?? 0,
      };
    }

    res.json({
      schoolId,
      canCurate,
      curatorTitle,
      stigmaFreePolicy:
        'Every reader of any age can explore Early, Developing, Confident, and Older Student materials privately and without locks.',
      books: bookRows.map(mapBookRow),
      readingLists: listRows.map(mapListRow),
      progressByBook,
      schoolStats,
    });
  });

  // 2. Save private reading progress, phonics words practiced, and gentle comprehension completion
  router.post('/api/library/progress', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { bookId, pagesRead, wordsPracticed, comprehensionScore, comprehensionTotal, completed } = req.body ?? {};

    if (typeof bookId !== 'string' || !bookId.trim()) {
      res.status(400).json({ error: 'bookId is required.' });
      return;
    }

    const book = db
      .prepare('SELECT id, title, pages_json FROM library_books WHERE id = ? AND school_id = ?')
      .get(bookId.trim(), schoolId) as { id: string; title: string; pages_json: string } | undefined;
    if (!book) {
      res.status(404).json({ error: 'Book not found in your school library.' });
      return;
    }

    const pages = safeJsonParse<LibraryBookPage[]>(book.pages_json, []);
    const totalPages = Math.max(1, pages.length);
    const existing = db
      .prepare('SELECT * FROM student_reading_progress WHERE student_id = ? AND book_id = ?')
      .get(uid, book.id) as any;

    const prevWords = safeJsonParse<string[]>(existing?.words_practiced_json, []);
    const nextWordsSet = new Set<string>(prevWords);
    if (Array.isArray(wordsPracticed)) {
      for (const w of wordsPracticed.slice(0, 50)) {
        if (typeof w === 'string' && w.trim()) nextWordsSet.add(w.trim().toLowerCase().slice(0, 40));
      }
    }

    const safePagesRead = Math.min(
      totalPages,
      Math.max(Number(existing?.pages_read || 0), typeof pagesRead === 'number' ? Math.floor(pagesRead) : 1)
    );
    const now = new Date().toISOString();
    const isNowComplete = Boolean(completed || safePagesRead >= totalPages);
    const completedAt = existing?.completed_at || (isNowComplete ? now : null);
    const firstTimeCompletion = !existing?.completed_at && Boolean(completedAt);

    const score =
      typeof comprehensionScore === 'number'
        ? Math.max(0, Math.floor(comprehensionScore))
        : existing?.comprehension_score ?? null;
    const compTotal =
      typeof comprehensionTotal === 'number'
        ? Math.max(0, Math.floor(comprehensionTotal))
        : existing?.comprehension_total ?? null;

    db.prepare(
      `INSERT INTO student_reading_progress (
        id, student_id, school_id, book_id, pages_read, total_pages,
        words_practiced_json, comprehension_score, comprehension_total, completed_at, last_read_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, book_id) DO UPDATE SET
        pages_read = excluded.pages_read,
        total_pages = excluded.total_pages,
        words_practiced_json = excluded.words_practiced_json,
        comprehension_score = COALESCE(excluded.comprehension_score, student_reading_progress.comprehension_score),
        comprehension_total = COALESCE(excluded.comprehension_total, student_reading_progress.comprehension_total),
        completed_at = COALESCE(student_reading_progress.completed_at, excluded.completed_at),
        last_read_at = excluded.last_read_at`
    ).run(
      existing?.id ?? `srp-${crypto.randomUUID().slice(0, 10)}`,
      uid,
      schoolId,
      book.id,
      safePagesRead,
      totalPages,
      JSON.stringify(Array.from(nextWordsSet).slice(0, 80)),
      score,
      compTotal,
      completedAt,
      now
    );

    if (firstTimeCompletion && (req.user!.role === 'student' || req.user!.role === 'guest')) {
      db.prepare(
        `INSERT INTO growth_records (id, student_id, category, title, evidence_type, evidence_id, timeframe_tag, documented_at)
         VALUES (?, ?, 'Literacy & Reading', ?, 'library_book', ?, '30-day', ?)`
      ).run(`gr-${crypto.randomUUID().slice(0, 8)}`, uid, `Finished reading: ${book.title}`, book.id, now);

      db.prepare('UPDATE student_profiles SET weekly_credits = COALESCE(weekly_credits, 0) + 5, updated_at = ? WHERE student_id = ?').run(
        now,
        uid
      );
    }

    res.json({
      ok: true,
      firstTimeCompletion,
      progress: {
        bookId: book.id,
        pagesRead: safePagesRead,
        totalPages,
        wordsPracticed: Array.from(nextWordsSet),
        comprehensionScore: score,
        comprehensionTotal: compTotal,
        completedAt,
        lastReadAt: now,
      },
    });
  });

  // 3. Read With Mira: guided reading word coaching & gentle comprehension scaffolding
  router.post('/api/library/read-with-mira', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { bookId, word, question, pageText } = req.body ?? {};

    if (typeof bookId !== 'string' || !bookId.trim()) {
      res.status(400).json({ error: 'bookId is required.' });
      return;
    }

    const book = db
      .prepare('SELECT id, title, reading_stage, skill_focus FROM library_books WHERE id = ? AND school_id = ?')
      .get(bookId.trim(), schoolId) as { id: string; title: string; reading_stage: string; skill_focus: string } | undefined;
    if (!book) {
      res.status(404).json({ error: 'Book not found in your school library.' });
      return;
    }

    const targetWord = typeof word === 'string' ? word.trim().slice(0, 60) : '';
    const customQuestion = typeof question === 'string' ? question.trim().slice(0, 400) : '';
    const snippet = typeof pageText === 'string' ? pageText.trim().slice(0, 500) : '';
    if (!targetWord && !customQuestion) {
      res.status(400).json({ error: 'Please tap a word or type a reading question for Mira Reflecta.' });
      return;
    }

    const phonicsBreakdown = targetWord ? analyzeWordPhonics(targetWord) : null;

    const userRow = db
      .prepare(
        `SELECT u.display_name, sp.grade, ac.mira_name, ac.mira_tone, ac.mira_style
         FROM users u
         LEFT JOIN student_profiles sp ON sp.student_id = u.id
         LEFT JOIN avatar_customization ac ON ac.student_id = u.id
         WHERE u.id = ?`
      )
      .get(uid) as { display_name: string; grade?: string; mira_name?: string; mira_tone?: string; mira_style?: string } | undefined;

    const composedPrompt = targetWord
      ? `I am reading "${book.title}" (Reading Path: ${book.reading_stage}). Please help me work through the unfamiliar word "${targetWord}" step by step—show how to sound it out (${phonicsBreakdown?.syllables.join(' · ') || targetWord}), give a friendly everyday meaning from context, and ask me one encouraging try-it question.${snippet ? `\nSentence context: "${snippet}"` : ''}`
      : `I am reading "${book.title}" (Reading Path: ${book.reading_stage}). My question: ${customQuestion}${snippet ? `\nCurrent page excerpt: "${snippet}"` : ''}`;

    const result = await generateMiraReply({
      schoolId,
      context: {
        studentName: userRow?.display_name ?? 'Reader',
        grade: userRow?.grade ?? 'Student',
        miraName: userRow?.mira_name ?? 'Mira Reflecta',
        miraTone: userRow?.mira_tone ?? 'encouraging',
        miraStyle: userRow?.mira_style ?? 'warm-mentor',
        subject: `Mira's Learning Library — ${book.skill_focus}`,
        learningPrefs: [],
        memories: [],
        todayClasses: [],
        upcomingAssignments: [],
      },
      history: [],
      userMessage: composedPrompt,
      mode: 'literacy',
    });

    if (!result.ok) {
      res.status(503).json({
        error: result.error,
        unavailable: true,
        phonicsBreakdown,
        safetyGuidance: result.safetyGuidance,
        escalationResources: result.escalationResources ?? null,
      });
      return;
    }

    res.json({
      ok: true,
      reply: result.reply,
      phonicsBreakdown,
      safetyGuidance: result.safetyGuidance,
      escalationResources: result.escalationResources ?? null,
      latencyMs: result.latencyMs,
    });
  });

  // 4. Librarian Studio: Create a new curated book / literacy resource
  router.post('/api/library/books', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { canCurate } = getLibraryCuratorStatus(uid, schoolId, req.user!.role);
    if (!canCurate) {
      res.status(403).json({ error: 'Only the school librarian, teachers, or administrators can curate library books.' });
      return;
    }

    const {
      title,
      subtitle,
      author,
      readingStage,
      skillFocus,
      category,
      estimatedMinutes,
      coverImageKey,
      summary,
      pages,
      phonicsWords,
      comprehension,
      isPublished = true,
    } = req.body ?? {};

    if (typeof title !== 'string' || title.trim().length < 2) {
      res.status(400).json({ error: 'Book title is required (at least 2 characters).' });
      return;
    }
    if (typeof readingStage !== 'string' || !VALID_STAGES.has(readingStage as ReadingStage)) {
      res.status(400).json({ error: 'Valid readingStage is required (early, developing, confident, or older).' });
      return;
    }
    const cleanPages = validatePagesInput(pages);
    if (!cleanPages) {
      res.status(400).json({ error: 'At least one story page with readable text is required.' });
      return;
    }

    const now = new Date().toISOString();
    const id = `book-${schoolId}-${crypto.randomUUID().slice(0, 8)}`;
    const cleanPhonics = buildPhonicsWordsFromInput(phonicsWords, cleanPages);
    const cleanComp = validateComprehensionInput(comprehension);
    const safeCover =
      typeof coverImageKey === 'string' && VALID_COVERS.has(coverImageKey)
        ? coverImageKey
        : readingStage;

    db.prepare(
      `INSERT INTO library_books (
        id, school_id, title, subtitle, author, reading_stage, skill_focus, category,
        estimated_minutes, cover_image_key, summary, pages_json, phonics_words_json,
        comprehension_json, is_published, curated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      schoolId,
      title.trim().slice(0, 120),
      typeof subtitle === 'string' ? subtitle.trim().slice(0, 180) : '',
      typeof author === 'string' && author.trim() ? author.trim().slice(0, 100) : 'School Library Collection',
      readingStage,
      typeof skillFocus === 'string' && skillFocus.trim() ? skillFocus.trim().slice(0, 100) : 'Reading & Comprehension',
      typeof category === 'string' && category.trim() ? category.trim().slice(0, 80) : 'Curated Reading',
      typeof estimatedMinutes === 'number' && estimatedMinutes >= 1 && estimatedMinutes <= 45 ? Math.round(estimatedMinutes) : Math.max(2, cleanPages.length * 2),
      safeCover,
      typeof summary === 'string' && summary.trim() ? summary.trim().slice(0, 500) : cleanPages[0].text.slice(0, 180),
      JSON.stringify(cleanPages),
      JSON.stringify(cleanPhonics),
      JSON.stringify(cleanComp),
      isPublished ? 1 : 0,
      uid,
      now,
      now
    );

    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'LIBRARY_BOOK_CREATED',
      resourceType: 'library_book',
      resourceId: id,
      details: { title: title.trim().slice(0, 120), readingStage },
    });

    const created = db.prepare('SELECT * FROM library_books WHERE id = ?').get(id);
    res.status(201).json({ ok: true, book: mapBookRow(created) });
  });

  // 5. Librarian Studio: Update an existing school book
  router.put('/api/library/books/:id', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { canCurate } = getLibraryCuratorStatus(uid, schoolId, req.user!.role);
    if (!canCurate) {
      res.status(403).json({ error: 'Only authorized library staff can update library books.' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM library_books WHERE id = ? AND school_id = ?')
      .get(req.params.id, schoolId) as any;
    if (!existing) {
      res.status(404).json({ error: 'Book not found in your school library.' });
      return;
    }

    const body = req.body ?? {};
    const nextTitle = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : existing.title;
    const nextSubtitle = typeof body.subtitle === 'string' ? body.subtitle.trim().slice(0, 180) : existing.subtitle;
    const nextAuthor = typeof body.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 100) : existing.author;
    const nextStage =
      typeof body.readingStage === 'string' && VALID_STAGES.has(body.readingStage as ReadingStage)
        ? body.readingStage
        : existing.reading_stage;
    const nextSkillFocus =
      typeof body.skillFocus === 'string' && body.skillFocus.trim()
        ? body.skillFocus.trim().slice(0, 100)
        : existing.skill_focus;
    const nextCategory =
      typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 80) : existing.category;
    const nextSummary =
      typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim().slice(0, 500) : existing.summary;
    const nextPages = body.pages !== undefined ? validatePagesInput(body.pages) : safeJsonParse<LibraryBookPage[]>(existing.pages_json, []);
    if (!nextPages || nextPages.length === 0) {
      res.status(400).json({ error: 'Pages must contain at least one page with readable text.' });
      return;
    }
    const nextPhonics =
      body.phonicsWords !== undefined
        ? buildPhonicsWordsFromInput(body.phonicsWords, nextPages)
        : safeJsonParse<LibraryPhonicsWord[]>(existing.phonics_words_json, []);
    const nextComp =
      body.comprehension !== undefined
        ? validateComprehensionInput(body.comprehension)
        : safeJsonParse<LibraryComprehensionQuestion[]>(existing.comprehension_json, []);
    const nextPublished = typeof body.isPublished === 'boolean' ? (body.isPublished ? 1 : 0) : existing.is_published;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE library_books
       SET title = ?, subtitle = ?, author = ?, reading_stage = ?, skill_focus = ?, category = ?,
           summary = ?, pages_json = ?, phonics_words_json = ?, comprehension_json = ?, is_published = ?, updated_at = ?
       WHERE id = ? AND school_id = ?`
    ).run(
      nextTitle,
      nextSubtitle,
      nextAuthor,
      nextStage,
      nextSkillFocus,
      nextCategory,
      nextSummary,
      JSON.stringify(nextPages),
      JSON.stringify(nextPhonics),
      JSON.stringify(nextComp),
      nextPublished,
      now,
      existing.id,
      schoolId
    );

    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'LIBRARY_BOOK_UPDATED',
      resourceType: 'library_book',
      resourceId: existing.id,
      details: { title: nextTitle, readingStage: nextStage },
    });

    const updated = db.prepare('SELECT * FROM library_books WHERE id = ?').get(existing.id);
    res.json({ ok: true, book: mapBookRow(updated) });
  });

  // 6. Librarian Studio: Delete a school book
  router.delete('/api/library/books/:id', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { canCurate } = getLibraryCuratorStatus(uid, schoolId, req.user!.role);
    if (!canCurate) {
      res.status(403).json({ error: 'Only authorized library staff can delete library books.' });
      return;
    }
    const result = db.prepare('DELETE FROM library_books WHERE id = ? AND school_id = ?').run(req.params.id, schoolId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Book not found in your school library.' });
      return;
    }
    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'LIBRARY_BOOK_DELETED',
      resourceType: 'library_book',
      resourceId: req.params.id,
    });
    res.json({ ok: true });
  });

  // 7. Librarian Studio: Create a curated reading list & activity
  router.post('/api/library/lists', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { canCurate } = getLibraryCuratorStatus(uid, schoolId, req.user!.role);
    if (!canCurate) {
      res.status(403).json({ error: 'Only authorized library staff can curate reading lists.' });
      return;
    }

    const { title, description, readingStage = 'all', bookIds = [], activityPrompt = '' } = req.body ?? {};
    if (typeof title !== 'string' || title.trim().length < 2) {
      res.status(400).json({ error: 'Reading list title is required.' });
      return;
    }
    const safeStage = readingStage === 'all' || VALID_STAGES.has(readingStage) ? readingStage : 'all';

    // Keep only book IDs belonging to this school
    const validIds: string[] = [];
    if (Array.isArray(bookIds)) {
      const checkBook = db.prepare('SELECT id FROM library_books WHERE id = ? AND school_id = ?');
      for (const bid of bookIds.slice(0, 30)) {
        if (typeof bid === 'string' && checkBook.get(bid, schoolId)) {
          validIds.push(bid);
        }
      }
    }

    const id = `list-${schoolId}-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO library_reading_lists (
        id, school_id, title, description, reading_stage, book_ids_json, activity_prompt, curated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      schoolId,
      title.trim().slice(0, 120),
      typeof description === 'string' && description.trim() ? description.trim().slice(0, 400) : 'Curated reading shelf.',
      safeStage,
      JSON.stringify(validIds),
      typeof activityPrompt === 'string' ? activityPrompt.trim().slice(0, 360) : '',
      uid,
      now,
      now
    );

    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'LIBRARY_LIST_CREATED',
      resourceType: 'library_reading_list',
      resourceId: id,
      details: { title: title.trim().slice(0, 120), bookCount: validIds.length },
    });

    const created = db.prepare('SELECT * FROM library_reading_lists WHERE id = ?').get(id);
    res.status(201).json({ ok: true, readingList: mapListRow(created) });
  });

  // 8. Librarian Studio: Delete a curated reading list
  router.delete('/api/library/lists/:id', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const schoolId = req.user!.schoolId;
    const { canCurate } = getLibraryCuratorStatus(uid, schoolId, req.user!.role);
    if (!canCurate) {
      res.status(403).json({ error: 'Only authorized library staff can delete reading lists.' });
      return;
    }
    const result = db.prepare('DELETE FROM library_reading_lists WHERE id = ? AND school_id = ?').run(req.params.id, schoolId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Reading list not found in your school library.' });
      return;
    }
    logAudit({
      actorId: uid,
      actorRole: req.user!.role,
      schoolId,
      action: 'LIBRARY_LIST_DELETED',
      resourceType: 'library_reading_list',
      resourceId: req.params.id,
    });
    res.json({ ok: true });
  });

  return router;
}
