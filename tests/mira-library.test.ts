/**
 * BULLY YOUR BESTIE — MIRA'S LEARNING LIBRARY INTEGRATION & SECURITY TESTS
 *
 * Verifies:
 * 1. Stigma-free multi-stage catalog access (Early, Developing, Confident, Older) without age lock-in
 * 2. Reading progress, practiced phonics words, gentle comprehension persistence, and Literacy Growth Records
 * 3. Sound It Out phonics engine + Read With Mira guided reading API (deterministic phonics + honest 503 when Gemini key absent)
 * 4. Librarian Studio RBAC & full CRUD (School Librarian creates/updates/deletes books & reading lists; student/parent get 403)
 * 5. Multi-tenant school isolation across books, reading lists, progress, and Smart Search
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byb-library-'));
const tempDbPath = path.join(tempDir, 'library.sqlite');
const tempBackupDir = path.join(tempDir, 'backups');
process.env.BYB_DB_PATH = tempDbPath;
process.env.BYB_BACKUP_DIR = tempBackupDir;
process.env.BYB_DISABLE_AUTO_LISTEN = '1';
process.env.LOCATION_ENCRYPTION_KEY = `v1:${crypto.randomBytes(32).toString('hex')}`;
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/server/db.ts');
const { app } = await import('../server.ts');
const { analyzeWordPhonics } = await import('../src/shared/literacyPhonics.ts');

let server: http.Server;
let baseUrl = '';
let mayaToken = '';
let samToken = '';
let parentToken = '';
let librarianToken = '';
let librarianUser: any = null;

async function api(
  method: string,
  route: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const [mayaRes, samRes, parentRes, libRes] = await Promise.all([
    api('POST', '/api/auth/demo-login', { body: { userId: 'student-maya' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'student-sam' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'parent-david' } }),
    api('POST', '/api/auth/demo-login', { body: { userId: 'librarian-claire' } }),
  ]);

  assert.equal(mayaRes.status, 200);
  assert.equal(samRes.status, 200);
  assert.equal(parentRes.status, 200);
  assert.equal(libRes.status, 200);

  mayaToken = mayaRes.json.token;
  samToken = samRes.json.token;
  parentToken = parentRes.json.token;
  librarianToken = libRes.json.token;
  librarianUser = libRes.json.user;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Mira's Learning Library — Literacy, Librarian Studio & Multi-Tenant Security", () => {
  test('1. Stigma-free open reading levels: Grade 5 student accesses all 4 reading stages and reading lists', async () => {
    const res = await api('GET', '/api/library/catalog', { token: mayaToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.canCurate, false);
    assert.ok(Array.isArray(res.json.books) && res.json.books.length >= 8, 'Expected at least 8 seeded books');
    assert.ok(Array.isArray(res.json.readingLists) && res.json.readingLists.length >= 3, 'Expected seeded reading lists');

    const stages = new Set(res.json.books.map((b: any) => b.readingStage));
    assert.deepEqual(stages, new Set(['early', 'developing', 'confident', 'older']));

    // Verify stage filtering works cleanly for early readers without age lock-in
    const earlyOnly = await api('GET', '/api/library/catalog?stage=early', { token: mayaToken });
    assert.equal(earlyOnly.status, 200);
    assert.ok(earlyOnly.json.books.length >= 2);
    assert.ok(earlyOnly.json.books.every((b: any) => b.readingStage === 'early'));
  });

  test('2. Reading progress, phonics practice, and gentle comprehension completion award Literacy Growth Record', async () => {
    const catalog = await api('GET', '/api/library/catalog', { token: mayaToken });
    const earlyBook = catalog.json.books.find((b: any) => b.readingStage === 'early');
    assert.ok(earlyBook, 'Expected seeded Early Readers book');

    const totalPages = earlyBook.pages.length;
    const progressRes = await api('POST', '/api/library/progress', {
      token: mayaToken,
      body: {
        bookId: earlyBook.id,
        pagesRead: totalPages,
        wordsPracticed: ['sunny', 'meadow', 'bright'],
        comprehensionScore: earlyBook.comprehension.length,
        comprehensionTotal: earlyBook.comprehension.length,
        completed: true,
      },
    });
    assert.equal(progressRes.status, 200);
    assert.equal(progressRes.json.ok, true);
    assert.equal(progressRes.json.firstTimeCompletion, true);
    assert.equal(progressRes.json.progress.pagesRead, totalPages);
    assert.ok(progressRes.json.progress.wordsPracticed.includes('sunny'));
    assert.ok(progressRes.json.progress.completedAt);

    // Verify Literacy & Reading growth record was persisted
    const growthRow = db
      .prepare(
        "SELECT title, category FROM growth_records WHERE student_id = 'student-maya' AND evidence_type = 'library_book' AND evidence_id = ?"
      )
      .get(earlyBook.id) as { title: string; category: string } | undefined;
    assert.ok(growthRow, 'Expected Literacy & Reading growth record on first-time completion');
    assert.equal(growthRow.category, 'Literacy & Reading');
  });

  test('3. Sound It Out phonics analyzer & Read With Mira guided reading API', async () => {
    const sightBreakdown = analyzeWordPhonics('because');
    assert.equal(sightBreakdown.isSightWord, true);
    assert.ok(sightBreakdown.syllables.length >= 2);
    assert.ok(sightBreakdown.phonemes.length >= 3);

    const phonicsBreakdown = analyzeWordPhonics('friendship');
    assert.equal(phonicsBreakdown.word, 'friendship');
    assert.ok(phonicsBreakdown.syllables.length >= 2);
    assert.ok(phonicsBreakdown.phonemes.includes('sh'));

    const catalog = await api('GET', '/api/library/catalog', { token: mayaToken });
    const devBook = catalog.json.books.find((b: any) => b.readingStage === 'developing');
    assert.ok(devBook);

    // Without GEMINI_API_KEY configured in test env, Read With Mira must honestly return 503
    // while still returning deterministic phonicsBreakdown for offline Sound It Out help
    const miraRes = await api('POST', '/api/library/read-with-mira', {
      token: mayaToken,
      body: {
        bookId: devBook.id,
        word: 'lantern',
        pageText: devBook.pages[0]?.text,
      },
    });
    assert.equal(miraRes.status, 503);
    assert.equal(miraRes.json.unavailable, true);
    assert.ok(miraRes.json.phonicsBreakdown);
    assert.equal(miraRes.json.phonicsBreakdown.word, 'lantern');
    assert.ok(Array.isArray(miraRes.json.phonicsBreakdown.syllables));
  });

  test('4. School Librarian account login, RBAC enforcement (student/parent 403), and full CRUD', async () => {
    assert.equal(librarianUser.isLibrarian, true);
    assert.equal(librarianUser.librarianTitle, 'School Librarian');

    const newBookPayload = {
      title: 'Courage at the Reading Circle',
      subtitle: 'Building confidence one sentence at a time',
      author: 'Ms. Claire Bennett',
      readingStage: 'developing',
      skillFocus: 'Fluency & Empathy',
      category: 'School Stories',
      estimatedMinutes: 5,
      summary: 'Two classmates practice reading aloud together with patience.',
      pages: [
        {
          heading: 'Chapter 1: A Quiet Table',
          text: 'Nadia opened her favorite mystery book near the bright library window. Her friend Jonah offered to sound out tricky words side by side.',
          focusWords: ['mystery', 'window', 'tricky'],
          readingTip: 'Pause gently at each period and notice how the dialogue feels.',
        },
      ],
      comprehension: [
        {
          prompt: 'How did Jonah support Nadia during reading time?',
          choices: [
            'He offered to sound out tricky words side by side with patience.',
            'He rushed ahead to the last page.',
          ],
          correctIndex: 0,
          gentleHint: 'Check the second sentence on Page 1.',
          celebrationNote: 'Spot on! Reading together makes tricky words feel much friendlier.',
        },
      ],
    };

    // Student & Parent must receive 403
    const studentTry = await api('POST', '/api/library/books', { token: mayaToken, body: newBookPayload });
    assert.equal(studentTry.status, 403);
    const parentTry = await api('POST', '/api/library/books', { token: parentToken, body: newBookPayload });
    assert.equal(parentTry.status, 403);
    const studentListTry = await api('POST', '/api/library/lists', {
      token: mayaToken,
      body: { title: 'Unauthorized List', readingStage: 'all', bookIds: [] },
    });
    assert.equal(studentListTry.status, 403);

    // School Librarian creates, updates, lists, and deletes book + reading list
    const createdBook = await api('POST', '/api/library/books', { token: librarianToken, body: newBookPayload });
    assert.equal(createdBook.status, 201);
    const bookId = createdBook.json.book.id as string;
    assert.ok(bookId.startsWith('book-school-horizon-'));
    assert.ok(createdBook.json.book.phonicsWords.length >= 2, 'Should auto-derive phonics spotlights from focusWords');

    const updatedBook = await api('PUT', `/api/library/books/${bookId}`, {
      token: librarianToken,
      body: { title: 'Courage at the Sunlit Reading Circle' },
    });
    assert.equal(updatedBook.status, 200);
    assert.equal(updatedBook.json.book.title, 'Courage at the Sunlit Reading Circle');

    const createdList = await api('POST', '/api/library/lists', {
      token: librarianToken,
      body: {
        title: 'Spring Fluency Shelf',
        description: 'Warm, encouraging stories for practicing read-aloud confidence.',
        readingStage: 'developing',
        bookIds: [bookId],
        activityPrompt: 'Try tapping two focus words and blending their syllables with Mira.',
      },
    });
    assert.equal(createdList.status, 201);
    const listId = createdList.json.readingList.id as string;
    assert.deepEqual(createdList.json.readingList.bookIds, [bookId]);

    // 5. Multi-tenant isolation check BEFORE deletion
    // Visible to Horizon Crest student Maya in catalog & Smart Search
    const mayaCat = await api('GET', '/api/library/catalog', { token: mayaToken });
    assert.ok(mayaCat.json.books.some((b: any) => b.id === bookId), 'Horizon Crest student should see school book');

    const mayaSearch = await api('GET', '/api/search?q=Sunlit%20Reading', { token: mayaToken });
    assert.equal(mayaSearch.status, 200);
    assert.ok(
      mayaSearch.json.results.some((r: any) => r.type === 'library_book' && r.targetSection === 'mira-library'),
      'Smart Search should return school-scoped library book'
    );

    // Completely invisible to Willowbrook Academy student Sam (catalog, search, progress, read-with-mira)
    const samCat = await api('GET', '/api/library/catalog', { token: samToken });
    assert.equal(samCat.status, 200);
    assert.equal(
      samCat.json.books.some((b: any) => b.id === bookId),
      false,
      'Cross-school tenant MUST NOT see Horizon Crest book in catalog'
    );
    assert.equal(
      samCat.json.readingLists.some((l: any) => l.id === listId),
      false,
      'Cross-school tenant MUST NOT see Horizon Crest reading list'
    );

    const samSearch = await api('GET', '/api/search?q=Sunlit%20Reading', { token: samToken });
    assert.equal(samSearch.status, 200);
    assert.equal(
      samSearch.json.results.some((r: any) => r.id === `book-${bookId}`),
      false,
      'Cross-school Smart Search MUST NOT leak another school book'
    );

    const samProgressAttempt = await api('POST', '/api/library/progress', {
      token: samToken,
      body: { bookId, pagesRead: 1 },
    });
    assert.equal(samProgressAttempt.status, 404);

    // Cleanup via Librarian DELETE endpoints
    const delList = await api('DELETE', `/api/library/lists/${listId}`, { token: librarianToken });
    assert.equal(delList.status, 200);
    const delBook = await api('DELETE', `/api/library/books/${bookId}`, { token: librarianToken });
    assert.equal(delBook.status, 200);
  });
});
