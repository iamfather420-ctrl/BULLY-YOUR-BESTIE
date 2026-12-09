import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Library,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { apiFetch } from '../api';
import { speakNaturalVoice, stopNaturalVoice } from '../naturalVoice';
import {
  analyzeWordPhonics,
  cleanWordToken,
  PHONICS_WORKSHOP_SETS,
  READING_STAGES,
} from '../../shared/literacyPhonics';
import type {
  AuthUser,
  LibraryBook,
  LibraryPhonicsWord,
  LibraryReadingList,
  ReadingStage,
  StudentReadingProgress,
} from '../../shared/types';

const LIBRARY_IMAGES = {
  hero: '/src/assets/images/mira_library_hero_1796482449870.jpg',
  early: '/src/assets/images/library_early_phonics_1796482448554.jpg',
  developing: '/src/assets/images/library_developing_story_1796482450200.jpg',
  confident: '/src/assets/images/library_confident_research_1796482451904.jpg',
  older: '/src/assets/images/library_confident_research_1796482451904.jpg',
} as const;

interface LibraryCatalogPayload {
  schoolId: string;
  canCurate: boolean;
  curatorTitle: string | null;
  stigmaFreePolicy: string;
  books: LibraryBook[];
  readingLists: LibraryReadingList[];
  progressByBook: Record<string, StudentReadingProgress>;
  schoolStats?: {
    totalBooks: number;
    totalLists: number;
    totalCompletions: number;
    activeReaders: number;
  };
}

function getStageMeta(stage: ReadingStage) {
  return READING_STAGES.find((s) => s.id === stage) ?? READING_STAGES[0];
}

function speakText(text: string, rate = 0.92, onEnd?: () => void) {
  void speakNaturalVoice({
    text,
    context: 'phonics',
    rate,
    slow: rate < 0.86,
    onEnd,
  });
}

export const MiraLibraryView: React.FC<{
  user: AuthUser;
  onRefreshDashboard?: () => void;
}> = ({ user, onRefreshDashboard }) => {
  const [catalog, setCatalog] = useState<LibraryCatalogPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Main workspace tabs
  const [activeTab, setActiveTab] = useState<'browse' | 'reader' | 'phonics' | 'librarian'>(
    user.isLibrarian ? 'librarian' : 'browse'
  );
  const [stageFilter, setStageFilter] = useState<ReadingStage | 'all'>('all');
  const [listFilterId, setListFilterId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Active reader state (Listen & Read + Read With Mira + Comprehension)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [readerTextSize, setReaderTextSize] = useState<'md' | 'lg' | 'xl'>('lg');
  const [readSpeed, setReadSpeed] = useState<number>(0.92);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingVoice, setIsLoadingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);
  const playbackTimerRef = useRef<number | null>(null);

  // Selected word for Sound It Out + Read With Mira
  const [selectedWordInfo, setSelectedWordInfo] = useState<LibraryPhonicsWord | null>(null);
  const [blendedSteps, setBlendedSteps] = useState<number[]>([]);
  const [miraQuestion, setMiraQuestion] = useState('');
  const [miraBusy, setMiraBusy] = useState(false);
  const [miraReply, setMiraReply] = useState<{
    text?: string;
    error?: string;
    unavailable?: boolean;
    phonics?: LibraryPhonicsWord | null;
  } | null>(null);

  // Gentle comprehension state
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [progressBanner, setProgressBanner] = useState<string | null>(null);

  // Sound It Out standalone lab state
  const [customPhonicsInput, setCustomPhonicsInput] = useState('');
  const [labWord, setLabWord] = useState<LibraryPhonicsWord>(PHONICS_WORKSHOP_SETS[0].words[0]);
  const [labLitIndices, setLabLitIndices] = useState<number[]>([]);

  // Librarian Studio form state
  const [bookTitle, setBookTitle] = useState('');
  const [bookSubtitle, setBookSubtitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState(user.displayName);
  const [bookStage, setBookStage] = useState<ReadingStage>('early');
  const [bookSkill, setBookSkill] = useState('Phonics & Sight Words');
  const [bookCategory, setBookCategory] = useState('Curated Story');
  const [bookSummary, setBookSummary] = useState('');
  const [bookPage1Heading, setBookPage1Heading] = useState('Opening Scene');
  const [bookPage1Text, setBookPage1Text] = useState('');
  const [bookPage1Focus, setBookPage1Focus] = useState('');
  const [bookPage2Heading, setBookPage2Heading] = useState('Next Step');
  const [bookPage2Text, setBookPage2Text] = useState('');
  const [bookCompPrompt, setBookCompPrompt] = useState('');
  const [bookCompChoiceA, setBookCompChoiceA] = useState('');
  const [bookCompChoiceB, setBookCompChoiceB] = useState('');
  const [listTitle, setListTitle] = useState('');
  const [listDesc, setListDesc] = useState('');
  const [listStage, setListStage] = useState<ReadingStage | 'all'>('all');
  const [listActivity, setListActivity] = useState('');
  const [listBookIds, setListBookIds] = useState<string[]>([]);
  const [librarianFeedback, setLibrarianFeedback] = useState<string | null>(null);
  const [librarianBusy, setLibrarianBusy] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<LibraryCatalogPayload>('/api/library/catalog');
      setCatalog(data);
      if (!selectedBookId && data.books.length > 0) {
        setSelectedBookId(data.books[0].id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load Mira's Learning Library.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
    return () => {
      stopPlayback();
    };
  }, []);

  const stopPlayback = () => {
    if (playbackTimerRef.current !== null) {
      window.clearInterval(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    stopNaturalVoice();
    setIsLoadingVoice(false);
    setIsSpeaking(false);
    setActiveWordIdx(-1);
  };

  const selectedBook = useMemo(() => {
    if (!catalog) return null;
    return catalog.books.find((b) => b.id === selectedBookId) ?? catalog.books[0] ?? null;
  }, [catalog, selectedBookId]);

  const currentPage = useMemo(() => {
    if (!selectedBook || selectedBook.pages.length === 0) return null;
    return selectedBook.pages[Math.min(pageIdx, selectedBook.pages.length - 1)];
  }, [selectedBook, pageIdx]);

  const pageTokens = useMemo(() => {
    if (!currentPage) return [];
    return currentPage.text.split(/\s+/).filter(Boolean);
  }, [currentPage]);

  const filteredBooks = useMemo(() => {
    if (!catalog) return [];
    const activeList = listFilterId
      ? catalog.readingLists.find((l) => l.id === listFilterId) ?? null
      : null;
    const q = searchQuery.trim().toLowerCase();
    return catalog.books.filter((b) => {
      if (stageFilter !== 'all' && b.readingStage !== stageFilter) return false;
      if (activeList && activeList.bookIds.length > 0 && !activeList.bookIds.includes(b.id)) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.subtitle.toLowerCase().includes(q) ||
        b.skillFocus.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q)
      );
    });
  }, [catalog, stageFilter, listFilterId, searchQuery]);

  const persistProgress = async (
    book: LibraryBook,
    opts: {
      pagesRead?: number;
      wordsPracticed?: string[];
      comprehensionScore?: number;
      comprehensionTotal?: number;
      completed?: boolean;
    }
  ) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        firstTimeCompletion?: boolean;
        progress: StudentReadingProgress;
      }>('/api/library/progress', {
        method: 'POST',
        body: JSON.stringify({
          bookId: book.id,
          ...opts,
        }),
      });
      setCatalog((prev) =>
        prev
          ? {
              ...prev,
              progressByBook: {
                ...prev.progressByBook,
                [book.id]: res.progress,
              },
            }
          : prev
      );
      if (res.firstTimeCompletion) {
        setProgressBanner(`Wonderful reading! You finished "${book.title}" and added a Literacy Growth Record (+5 credits).`);
        onRefreshDashboard?.();
      }
    } catch {
      // non-fatal progress sync error
    }
  };

  const openBookInReader = (book: LibraryBook) => {
    stopPlayback();
    setSelectedBookId(book.id);
    setPageIdx(0);
    setSelectedAnswers({});
    setMiraReply(null);
    setProgressBanner(null);
    const firstWord = book.phonicsWords[0] ?? analyzeWordPhonics(book.pages[0]?.focusWords?.[0] || 'kind');
    setSelectedWordInfo(firstWord);
    setBlendedSteps([]);
    setActiveTab('reader');
    void persistProgress(book, { pagesRead: 1 });
  };

  const startListenAndRead = () => {
    if (!currentPage || pageTokens.length === 0) return;
    stopPlayback();
    setVoiceError(null);
    setIsSpeaking(true);
    setIsLoadingVoice(true);
    setActiveWordIdx(0);

    // Character-weighted cumulative thresholds so word highlights track natural storytelling rhythm
    const weights = pageTokens.map((tok) => Math.max(2, tok.replace(/[^a-z0-9]/gi, '').length) + (/[.!?]$/.test(tok) ? 4 : /[,;:]$/.test(tok) ? 2 : 0));
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    const cumulative: number[] = [];
    let running = 0;
    for (const w of weights) {
      running += w;
      cumulative.push(running / totalWeight);
    }

    void speakNaturalVoice({
      text: currentPage.text,
      context: 'story',
      rate: readSpeed,
      slow: readSpeed < 0.85,
      onLoading: () => setIsLoadingVoice(true),
      onStart: () => {
        setIsLoadingVoice(false);
        setActiveWordIdx(0);
      },
      onProgress: (ratio) => {
        const idx = cumulative.findIndex((c) => ratio <= c);
        setActiveWordIdx(idx === -1 ? pageTokens.length - 1 : idx);
      },
      onEnd: () => {
        setIsLoadingVoice(false);
        setIsSpeaking(false);
        setActiveWordIdx(-1);
      },
      onError: (msg) => {
        setIsLoadingVoice(false);
        setIsSpeaking(false);
        setActiveWordIdx(-1);
        setVoiceError(msg);
      },
    });
  };

  const handleTapStoryWord = (rawToken: string) => {
    const cleaned = cleanWordToken(rawToken);
    if (!cleaned) return;
    const fromBook = selectedBook?.phonicsWords.find((w) => w.word.toLowerCase() === cleaned.toLowerCase());
    const info = fromBook ?? analyzeWordPhonics(cleaned);
    setSelectedWordInfo(info);
    setBlendedSteps([]);
    setMiraReply(null);
    speakText(info.word, 0.85);
    if (selectedBook) {
      void persistProgress(selectedBook, {
        pagesRead: pageIdx + 1,
        wordsPracticed: [info.word],
      });
    }
  };

  const handleAskMiraInReader = async (opts: { word?: string; question?: string }) => {
    if (!selectedBook || !currentPage) return;
    setMiraBusy(true);
    setMiraReply(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        reply?: string;
        phonicsBreakdown?: LibraryPhonicsWord | null;
      }>('/api/library/read-with-mira', {
        method: 'POST',
        body: JSON.stringify({
          bookId: selectedBook.id,
          word: opts.word,
          question: opts.question,
          pageText: currentPage.text,
        }),
      });
      setMiraReply({
        text: res.reply,
        phonics: res.phonicsBreakdown ?? null,
      });
      if (opts.question) setMiraQuestion('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mira Reflecta is unavailable right now.';
      setMiraReply({
        error: msg,
        unavailable: true,
        phonics: opts.word ? analyzeWordPhonics(opts.word) : selectedWordInfo,
      });
    } finally {
      setMiraBusy(false);
    }
  };

  const handleChangePage = (nextIndex: number) => {
    if (!selectedBook) return;
    stopPlayback();
    const clamped = Math.max(0, Math.min(selectedBook.pages.length - 1, nextIndex));
    setPageIdx(clamped);
    void persistProgress(selectedBook, {
      pagesRead: clamped + 1,
      completed: clamped === selectedBook.pages.length - 1 && selectedBook.comprehension.length === 0,
    });
  };

  const handleSelectComprehensionChoice = (qId: string, choiceIdx: number) => {
    if (!selectedBook) return;
    const nextAnswers = { ...selectedAnswers, [qId]: choiceIdx };
    setSelectedAnswers(nextAnswers);

    const total = selectedBook.comprehension.length;
    const answeredCount = Object.keys(nextAnswers).length;
    if (answeredCount === total && total > 0) {
      const correctCount = selectedBook.comprehension.filter(
        (q) => nextAnswers[q.id] === q.correctIndex
      ).length;
      void persistProgress(selectedBook, {
        pagesRead: selectedBook.pages.length,
        comprehensionScore: correctCount,
        comprehensionTotal: total,
        completed: true,
      });
    }
  };

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setLibrarianFeedback(null);
    if (!bookTitle.trim() || !bookPage1Text.trim()) {
      setLibrarianFeedback('Please enter a book title and at least Page 1 story text.');
      return;
    }
    setLibrarianBusy(true);
    try {
      const pages: Array<{ heading: string; text: string; focusWords: string[] }> = [
        {
          heading: bookPage1Heading.trim() || 'Page 1',
          text: bookPage1Text.trim(),
          focusWords: bookPage1Focus
            .split(',')
            .map((w) => w.trim())
            .filter(Boolean),
        },
      ];
      if (bookPage2Text.trim().length >= 5) {
        pages.push({
          heading: bookPage2Heading.trim() || 'Page 2',
          text: bookPage2Text.trim(),
          focusWords: [],
        });
      }
      const comprehension =
        bookCompPrompt.trim() && bookCompChoiceA.trim() && bookCompChoiceB.trim()
          ? [
              {
                prompt: bookCompPrompt.trim(),
                choices: [bookCompChoiceA.trim(), bookCompChoiceB.trim()],
                correctIndex: 0,
                gentleHint: 'Re-read the story page gently and spot the key clue!',
                celebrationNote: 'Great reading! You understood the main idea.',
              },
            ]
          : [];

      const res = await apiFetch<{ ok: boolean; book: LibraryBook }>('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          title: bookTitle.trim(),
          subtitle: bookSubtitle.trim(),
          author: bookAuthor.trim() || user.displayName,
          readingStage: bookStage,
          skillFocus: bookSkill.trim(),
          category: bookCategory.trim(),
          summary: bookSummary.trim() || bookPage1Text.trim().slice(0, 160),
          pages,
          comprehension,
        }),
      });
      setLibrarianFeedback(`Published "${res.book.title}" to your school library.`);
      setBookTitle('');
      setBookSubtitle('');
      setBookSummary('');
      setBookPage1Text('');
      setBookPage1Focus('');
      setBookPage2Text('');
      setBookCompPrompt('');
      setBookCompChoiceA('');
      setBookCompChoiceB('');
      await loadCatalog();
    } catch (err) {
      setLibrarianFeedback(err instanceof Error ? err.message : 'Unable to publish book.');
    } finally {
      setLibrarianBusy(false);
    }
  };

  const handleCreateReadingList = async (e: React.FormEvent) => {
    e.preventDefault();
    setLibrarianFeedback(null);
    if (!listTitle.trim()) {
      setLibrarianFeedback('Please enter a reading list title.');
      return;
    }
    setLibrarianBusy(true);
    try {
      await apiFetch('/api/library/lists', {
        method: 'POST',
        body: JSON.stringify({
          title: listTitle.trim(),
          description: listDesc.trim() || 'Curated school reading shelf.',
          readingStage: listStage,
          bookIds: listBookIds,
          activityPrompt: listActivity.trim(),
        }),
      });
      setLibrarianFeedback(`Created reading list "${listTitle.trim()}".`);
      setListTitle('');
      setListDesc('');
      setListActivity('');
      setListBookIds([]);
      await loadCatalog();
    } catch (err) {
      setLibrarianFeedback(err instanceof Error ? err.message : 'Unable to create reading list.');
    } finally {
      setLibrarianBusy(false);
    }
  };

  const handleDeleteBook = async (bookId: string, title: string) => {
    setLibrarianFeedback(null);
    try {
      await apiFetch(`/api/library/books/${encodeURIComponent(bookId)}`, { method: 'DELETE' });
      setLibrarianFeedback(`Removed "${title}" from the library catalog.`);
      await loadCatalog();
    } catch (err) {
      setLibrarianFeedback(err instanceof Error ? err.message : 'Could not delete book.');
    }
  };

  const handleTogglePublished = async (book: LibraryBook) => {
    try {
      await apiFetch(`/api/library/books/${encodeURIComponent(book.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ isPublished: !book.isPublished }),
      });
      await loadCatalog();
    } catch {
      // handled cleanly
    }
  };

  const handleDeleteList = async (id: string) => {
    try {
      await apiFetch(`/api/library/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadCatalog();
    } catch {
      // handled cleanly
    }
  };

  const completedCount = useMemo(() => {
    if (!catalog) return 0;
    return Object.values(catalog.progressByBook).filter((p) => Boolean(p.completedAt)).length;
  }, [catalog]);

  const totalPracticedWords = useMemo(() => {
    if (!catalog) return 0;
    const s = new Set<string>();
    Object.values(catalog.progressByBook).forEach((p) => p.wordsPracticed.forEach((w) => s.add(w)));
    return s.size;
  }, [catalog]);

  if (loading && !catalog) {
    return (
      <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
        Opening Mira’s Learning Library…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 space-y-3">
        <div>{loadError}</div>
        <button
          type="button"
          onClick={loadCatalog}
          className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Sunlit Library Hero Header */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
        <img
          src={LIBRARY_IMAGES.hero}
          alt="Warm sunlit Scandinavian school library with curved birchwood bookshelves and cozy reading nooks"
          referrerPolicy="no-referrer"
          className="w-full h-56 sm:h-64 object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/20 flex flex-col justify-end p-6 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-medium text-sky-200">
                Mira’s Learning Library · Literacy &amp; Learning Pillar · Open Access for Every Reader
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight text-balance">
                Read at your own pace, sound out new words, and grow with Mira Reflecta.
              </h1>
              <p className="text-sm text-slate-200 leading-relaxed">
                Every path—from foundational phonics and sight words to research and leadership—is open privately to any student of any age, with zero age locks and zero stigma.
              </p>
            </div>
            <div className="flex items-center gap-5 text-white tabular-nums">
              <div>
                <div className="text-xl font-bold">{catalog?.books.length ?? 0}</div>
                <div className="text-xs text-slate-300">Library Titles</div>
              </div>
              <div className="h-8 w-px bg-white/20" aria-hidden="true" />
              <div>
                <div className="text-xl font-bold">{completedCount}</div>
                <div className="text-xs text-slate-300">Finished</div>
              </div>
              <div className="h-8 w-px bg-white/20" aria-hidden="true" />
              <div>
                <div className="text-xl font-bold">{totalPracticedWords}</div>
                <div className="text-xs text-slate-300">Words Sounded Out</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Primary Workspace Mode Segmented Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex-wrap">
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              setActiveTab('browse');
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] ${
              activeTab === 'browse'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Library &amp; Lists</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reader')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] ${
              activeTab === 'reader'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Headphones className="w-4 h-4 shrink-0" />
            <span>Listen &amp; Read</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              setActiveTab('phonics');
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] ${
              activeTab === 'phonics'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>Sound It Out Lab</span>
          </button>
          {catalog?.canCurate && (
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                setActiveTab('librarian');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px] ${
                activeTab === 'librarian'
                  ? 'bg-[#1D4ED8] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Library className="w-4 h-4 shrink-0" />
              <span>Librarian Studio</span>
            </button>
          )}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          {catalog?.curatorTitle ? `Signed in as ${catalog.curatorTitle}` : 'Private self-paced reading'}
        </div>
      </div>

      {/* TAB 1: BROWSE LIBRARY & CURATED READING LISTS */}
      {activeTab === 'browse' && catalog && (
        <div className="space-y-8">
          {/* 4 Stigma-Free Ability-Based Reading Paths */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Choose Any Reading Path
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Switch freely between stages anytime—your reading choices stay private.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search stories, skills, or authors…"
                  aria-label="Search library books"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[40px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <button
                type="button"
                onClick={() => {
                  setStageFilter('all');
                  setListFilterId(null);
                }}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  stageFilter === 'all' && !listFilterId
                    ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/35'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-sm text-slate-900 dark:text-white">All Paths</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Full school collection ({catalog.books.length})
                </div>
              </button>
              {READING_STAGES.map((stage) => {
                const count = catalog.books.filter((b) => b.readingStage === stage.id).length;
                const active = stageFilter === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => {
                      setStageFilter(stage.id);
                      setListFilterId(null);
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/35'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">{stage.label}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">{count}</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {stage.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Librarian-Curated Reading Lists & Activities */}
          {catalog.readingLists.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Librarian-Curated Reading Lists
                </h2>
                {listFilterId && (
                  <button
                    type="button"
                    onClick={() => setListFilterId(null)}
                    className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300 hover:underline"
                  >
                    Show all books
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {catalog.readingLists.map((list) => {
                  const selected = listFilterId === list.id;
                  return (
                    <button
                      key={list.id}
                      type="button"
                      onClick={() => setListFilterId(selected ? null : list.id)}
                      className={`text-left p-5 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                        selected
                          ? 'border-[#1D4ED8] bg-blue-50/60 dark:bg-blue-950/35'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {list.readingStage === 'all' ? 'All Paths' : getStageMeta(list.readingStage).label}
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{list.bookIds.length} titles</span>
                        </div>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                          {list.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {list.description}
                        </p>
                      </div>
                      {list.activityPrompt && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                          {list.activityPrompt}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Book Catalog Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Books &amp; Guided Lessons
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Showing {filteredBooks.length} {filteredBooks.length === 1 ? 'title' : 'titles'}
              </span>
            </div>

            {filteredBooks.length === 0 ? (
              <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm text-slate-500">
                No books match that filter yet. Try clearing your search or choosing another reading path.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredBooks.map((book) => {
                  const stageMeta = getStageMeta(book.readingStage);
                  const prog = catalog.progressByBook[book.id];
                  const coverSrc = LIBRARY_IMAGES[book.coverImageKey] ?? LIBRARY_IMAGES.early;
                  return (
                    <article
                      key={book.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <img
                            src={coverSrc}
                            alt={`Illustration for ${book.title}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-5 space-y-2.5">
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-200">{stageMeta.label}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{book.estimatedMinutes} min read</span>
                            <span aria-hidden="true"> · </span>
                            <span>{book.pages.length} pages</span>
                          </div>
                          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white leading-snug">
                            {book.title}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {book.summary}
                          </p>
                          <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                            Focus: {book.skillFocus}
                          </div>
                        </div>
                      </div>
                      <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {prog?.completedAt ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Finished
                            </span>
                          ) : prog ? (
                            <span className="tabular-nums">
                              Page {prog.pagesRead} of {prog.totalPages}
                            </span>
                          ) : (
                            <span>Ready to read</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openBookInReader(book)}
                          className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap min-h-[40px]"
                        >
                          {prog && !prog.completedAt ? 'Continue Reading' : 'Open & Listen'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INTERACTIVE LISTEN & READ + READ WITH MIRA + COMPREHENSION */}
      {activeTab === 'reader' && selectedBook && currentPage && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Primary Reading Stage (65%) */}
          <div className="lg:col-span-8 space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
              {/* Book Title & Quick Switcher */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {getStageMeta(selectedBook.readingStage).label}
                    <span aria-hidden="true"> · </span>
                    <span>{selectedBook.skillFocus}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{selectedBook.author}</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    {selectedBook.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    setActiveTab('browse');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap min-h-[40px]"
                >
                  All Books
                </button>
              </div>

              {/* Listen & Read Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {!isSpeaking ? (
                    <button
                      type="button"
                      onClick={startListenAndRead}
                      className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px]"
                    >
                      <Play className="w-4 h-4" /> Listen &amp; Read
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopPlayback}
                      className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 inline-flex items-center gap-1.5 whitespace-nowrap min-h-[40px]"
                    >
                      <Pause className="w-4 h-4" /> {isLoadingVoice ? 'Preparing Voice…' : 'Pause Reading'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopPlayback();
                      startListenAndRead();
                    }}
                    aria-label="Restart page narration"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <label className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                    <span>Pace:</span>
                    <select
                      value={readSpeed}
                      onChange={(e) => setReadSpeed(Number(e.target.value))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium min-h-[36px]"
                    >
                      <option value={0.72}>0.7x Gentle</option>
                      <option value={0.92}>0.9x Steady</option>
                      <option value={1.0}>1.0x Natural</option>
                      <option value={1.18}>1.2x Brisk</option>
                    </select>
                  </label>
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    {(['md', 'lg', 'xl'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setReaderTextSize(sz)}
                        className={`px-2.5 py-1 rounded text-xs font-semibold ${
                          readerTextSize === sz
                            ? 'bg-slate-900 dark:bg-sky-500 text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {sz === 'md' ? 'A' : sz === 'lg' ? 'A+' : 'A++'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {voiceError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                  {voiceError}
                </div>
              )}

              {/* Interactive Synchronized Word-by-Word Page Body */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-800 dark:text-slate-100">
                    {currentPage.heading || `Page ${currentPage.pageNum}`}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Page {pageIdx + 1} of {selectedBook.pages.length}
                  </span>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tap any word to hear it, break it into syllables, or ask Mira Reflecta for help.
                </p>

                <div
                  className={`leading-[2.05] text-slate-900 dark:text-slate-100 select-text ${
                    readerTextSize === 'xl'
                      ? 'text-2xl'
                      : readerTextSize === 'lg'
                      ? 'text-xl'
                      : 'text-base'
                  }`}
                >
                  {pageTokens.map((token, idx) => {
                    const cleaned = cleanWordToken(token).toLowerCase();
                    const isHighlighted = idx === activeWordIdx;
                    const isSelectedWord =
                      selectedWordInfo && cleaned === selectedWordInfo.word.toLowerCase();
                    const isFocusWord = (currentPage.focusWords ?? []).some(
                      (fw) => fw.toLowerCase() === cleaned
                    );
                    return (
                      <React.Fragment key={`${idx}-${token}`}>
                        <button
                          type="button"
                          onClick={() => handleTapStoryWord(token)}
                          className={`inline px-1 py-0.5 rounded-md transition-colors text-left ${
                            isHighlighted
                              ? 'bg-amber-300 dark:bg-amber-400 text-slate-950 font-semibold'
                              : isSelectedWord
                              ? 'bg-blue-100 dark:bg-blue-900/70 text-blue-900 dark:text-sky-200 underline decoration-2'
                              : isFocusWord
                              ? 'underline decoration-dotted decoration-sky-500 underline-offset-4 hover:bg-sky-50 dark:hover:bg-slate-800'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {token}
                        </button>{' '}
                      </React.Fragment>
                    );
                  })}
                </div>

                {currentPage.readingTip && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-800 dark:text-slate-100">Reading Tip: </strong>
                    {currentPage.readingTip}
                  </div>
                )}
              </div>

              {/* Page Stepper */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={pageIdx === 0}
                  onClick={() => handleChangePage(pageIdx - 1)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 min-h-[40px]"
                >
                  <ChevronLeft className="w-4 h-4" /> Previous Page
                </button>
                <div className="text-xs text-slate-500 tabular-nums">
                  {pageIdx + 1} / {selectedBook.pages.length}
                </div>
                <button
                  type="button"
                  disabled={pageIdx >= selectedBook.pages.length - 1}
                  onClick={() => handleChangePage(pageIdx + 1)}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 min-h-[40px]"
                >
                  Next Page <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Gentle Reading Comprehension Check-In */}
            {selectedBook.comprehension.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    Gentle Reading Comprehension Check-In
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Reflect on what you just read—no timers, no harsh grades, just supportive hints.
                  </p>
                </div>

                {progressBanner && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{progressBanner}</span>
                  </div>
                )}

                <div className="space-y-5">
                  {selectedBook.comprehension.map((q, qIndex) => {
                    const chosen = selectedAnswers[q.id];
                    const isAnswered = typeof chosen === 'number';
                    const isRight = chosen === q.correctIndex;
                    return (
                      <div key={q.id} className="space-y-2.5">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {qIndex + 1}. {q.prompt}
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {q.choices.map((choice, cIdx) => {
                            const selected = chosen === cIdx;
                            return (
                              <button
                                key={choice}
                                type="button"
                                onClick={() => handleSelectComprehensionChoice(q.id, cIdx)}
                                className={`text-left px-4 py-3 rounded-xl border text-xs sm:text-sm transition-colors ${
                                  selected && isRight
                                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold'
                                    : selected
                                    ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {choice}
                              </button>
                            );
                          })}
                        </div>
                        {isAnswered && (
                          <div
                            className={`p-3 rounded-xl text-xs ${
                              isRight
                                ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200'
                                : 'bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                            }`}
                          >
                            {isRight ? q.celebrationNote : q.gentleHint}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Companion Deck (35%): Sound It Out Word Inspector + Read With Mira */}
          <aside className="lg:col-span-4 space-y-5">
            {/* Sound It Out Word Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Sound It Out
                </h3>
                {selectedWordInfo?.word && (
                  <button
                    type="button"
                    onClick={() => speakText(selectedWordInfo.word, 0.8)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 min-h-[36px]"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Hear Word
                  </button>
                )}
              </div>

              {selectedWordInfo && selectedWordInfo.word ? (
                <div className="space-y-4">
                  <div>
                    <div className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {selectedWordInfo.word}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Syllables: <strong className="text-slate-700 dark:text-slate-200">{selectedWordInfo.syllables.join(' · ')}</strong>
                      {selectedWordInfo.isSightWord ? ' · Everyday Sight Word' : ''}
                    </div>
                  </div>

                  {/* Interactive Phoneme Tiles */}
                  <div className="space-y-1.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Tap each sound tile in order to blend:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedWordInfo.phonemes.map((ph, idx) => {
                        const lit = blendedSteps.includes(idx);
                        return (
                          <button
                            key={`${idx}-${ph}`}
                            type="button"
                            onClick={() => {
                              setBlendedSteps((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
                              speakText(ph.replace('_', ''), 0.72);
                            }}
                            className={`px-3 py-2 rounded-xl border text-sm font-mono font-bold min-w-[42px] min-h-[42px] transition-colors ${
                              lit
                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white hover:border-[#1D4ED8]'
                            }`}
                          >
                            {ph}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedWordInfo.hint}
                  </p>

                  <button
                    type="button"
                    disabled={miraBusy}
                    onClick={() => handleAskMiraInReader({ word: selectedWordInfo.word })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                  >
                    <Sparkles className="w-4 h-4" />
                    {miraBusy ? 'Mira is thinking…' : `Read "${selectedWordInfo.word}" With Mira`}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Tap any word on the page to see its syllables, sound chunks, and pronunciation.
                </p>
              )}
            </div>

            {/* Read With Mira Guided Companion */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Read With Mira Reflecta
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Ask about any word, sentence, or idea on this page.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!miraQuestion.trim()) return;
                  void handleAskMiraInReader({ question: miraQuestion.trim() });
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={miraQuestion}
                  onChange={(e) => setMiraQuestion(e.target.value)}
                  placeholder="Ask Mira about this page…"
                  aria-label="Ask Mira Reflecta about this reading page"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                />
                <button
                  type="submit"
                  disabled={miraBusy || !miraQuestion.trim()}
                  aria-label="Send question to Mira Reflecta"
                  className="p-2.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-white disabled:opacity-40 min-h-[40px] min-w-[40px] flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>

              {miraReply && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2 text-xs leading-relaxed">
                  {miraReply.text ? (
                    <div className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                      {miraReply.text}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-amber-800 dark:text-amber-300 font-medium">
                        {miraReply.error}
                      </div>
                      {miraReply.phonics && miraReply.phonics.word && (
                        <div className="text-slate-700 dark:text-slate-300">
                          Sound It Out guide for <strong>{miraReply.phonics.word}</strong>:{' '}
                          {miraReply.phonics.syllables.join(' · ')} — {miraReply.phonics.hint}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Focus words quick strip for this book */}
              {selectedBook.phonicsWords.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Spotlight words in this book:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedBook.phonicsWords.map((pw) => (
                      <button
                        key={pw.word}
                        type="button"
                        onClick={() => handleTapStoryWord(pw.word)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#1D4ED8]"
                      >
                        {pw.word}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* TAB 3: SOUND IT OUT INTERACTIVE PHONICS LAB */}
      {activeTab === 'phonics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Interactive Word Blender Stage */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Sound It Out · Letter Sounds, Phonics Blends &amp; Syllables
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Interactive Word Blender
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Type any unfamiliar word or pick a practice word on the right. Tap each sound tile from left to right, then blend the full word aloud.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customPhonicsInput.trim()) return;
                const analyzed = analyzeWordPhonics(customPhonicsInput);
                if (analyzed.word) {
                  setLabWord(analyzed);
                  setLabLitIndices([]);
                  speakText(analyzed.word, 0.82);
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={customPhonicsInput}
                onChange={(e) => setCustomPhonicsInput(e.target.value)}
                placeholder="Type any word to sound out (e.g., courage, bright, empathy)…"
                aria-label="Enter any word to sound out"
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm min-h-[44px]"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5"
              >
                <Wand2 className="w-4 h-4" /> Sound Out
              </button>
            </form>

            {/* Large Tactile Sound Tiles */}
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">
                    {labWord.word}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Syllable Beats: <strong className="text-slate-800 dark:text-slate-200">{labWord.syllables.join(' · ')}</strong>
                    {labWord.isSightWord ? ' · Frequent Sight Word' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLabLitIndices(labWord.phonemes.map((_, i) => i));
                    speakText(labWord.word, 0.82);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1.5 min-h-[42px]"
                >
                  <Volume2 className="w-4 h-4" /> Blend Whole Word
                </button>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {labWord.phonemes.map((ph, idx) => {
                  const lit = labLitIndices.includes(idx);
                  return (
                    <button
                      key={`${labWord.word}-${idx}-${ph}`}
                      type="button"
                      onClick={() => {
                        setLabLitIndices((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
                        speakText(ph.replace('_', ''), 0.72);
                      }}
                      className={`px-4 py-3 rounded-xl border text-lg font-mono font-bold min-w-[52px] min-h-[52px] transition-colors ${
                        lit
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white hover:border-[#1D4ED8]'
                      }`}
                    >
                      {ph}
                    </button>
                  );
                })}
              </div>

              {/* Syllable Clap Buttons */}
              {labWord.syllables.length > 1 && (
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Clap and listen to each syllable beat:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {labWord.syllables.map((syl, idx) => (
                      <button
                        key={`${idx}-${syl}`}
                        type="button"
                        onClick={() => speakText(syl, 0.78)}
                        className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-[#1D4ED8]"
                      >
                        {idx + 1}. {syl}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-sm text-slate-700 dark:text-slate-200">{labWord.hint}</p>
            </div>
          </div>

          {/* Right Practice Decks across all levels */}
          <div className="lg:col-span-5 space-y-4">
            {PHONICS_WORKSHOP_SETS.map((deck) => (
              <div
                key={deck.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {getStageMeta(deck.stage).label} · {deck.focus}
                  </div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {deck.title}
                  </h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  {deck.words.map((w) => {
                    const active = labWord.word.toLowerCase() === w.word.toLowerCase();
                    return (
                      <button
                        key={w.word}
                        type="button"
                        onClick={() => {
                          setLabWord(w);
                          setLabLitIndices([]);
                          speakText(w.word, 0.82);
                        }}
                        className={`px-3 py-2 rounded-lg border text-xs font-semibold min-h-[38px] transition-colors ${
                          active
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {w.word}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: LIBRARIAN MANAGEMENT STUDIO */}
      {activeTab === 'librarian' && catalog?.canCurate && (
        <div className="space-y-6">
          {/* Aggregate School Literacy Overview */}
          {catalog.schoolStats && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-xs text-slate-500 dark:text-slate-400">School Library Titles</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {catalog.schoolStats.totalBooks}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-xs text-slate-500 dark:text-slate-400">Curated Reading Lists</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {catalog.schoolStats.totalLists}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-xs text-slate-500 dark:text-slate-400">Books Completed</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {catalog.schoolStats.totalCompletions}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-xs text-slate-500 dark:text-slate-400">Active School Readers</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {catalog.schoolStats.activeReaders}
                </div>
              </div>
            </div>
          )}

          {librarianFeedback && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              {librarianFeedback}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Publish New Book / Reading Lesson */}
            <form
              onSubmit={handleCreateBook}
              className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Curate &amp; Publish New Book or Reading Lesson
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add stories, phonics guides, or research lessons for your school’s library. Phonics breakdowns are generated automatically for any focus words you list.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    required
                    value={bookTitle}
                    onChange={(e) => setBookTitle(e.target.value)}
                    placeholder="e.g., Courage on the Trail"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Reading Path
                  </label>
                  <select
                    value={bookStage}
                    onChange={(e) => setBookStage(e.target.value as ReadingStage)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  >
                    {READING_STAGES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label} ({st.shortLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Author / Source
                  </label>
                  <input
                    type="text"
                    value={bookAuthor}
                    onChange={(e) => setBookAuthor(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Skill Focus
                  </label>
                  <input
                    type="text"
                    value={bookSkill}
                    onChange={(e) => setBookSkill(e.target.value)}
                    placeholder="Phonics, Comprehension, Research…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subtitle
                  </label>
                  <input
                    type="text"
                    value={bookSubtitle}
                    onChange={(e) => setBookSubtitle(e.target.value)}
                    placeholder="Short helpful description"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={bookCategory}
                    onChange={(e) => setBookCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Summary
                </label>
                <input
                  type="text"
                  value={bookSummary}
                  onChange={(e) => setBookSummary(e.target.value)}
                  placeholder="What will students discover in this book?"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Page 1 Heading
                    </label>
                    <input
                      type="text"
                      value={bookPage1Heading}
                      onChange={(e) => setBookPage1Heading(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Focus Phonics Words (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={bookPage1Focus}
                      onChange={(e) => setBookPage1Focus(e.target.value)}
                      placeholder="bright, friend, courage"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Page 1 Story Text
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={bookPage1Text}
                    onChange={(e) => setBookPage1Text(e.target.value)}
                    placeholder="Write clear, warm story or lesson text for Listen & Read…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Page 2 Story Text (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={bookPage2Text}
                    onChange={(e) => setBookPage2Text(e.target.value)}
                    placeholder="Continue the story on Page 2…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Optional Gentle Comprehension Question
                </div>
                <input
                  type="text"
                  value={bookCompPrompt}
                  onChange={(e) => setBookCompPrompt(e.target.value)}
                  placeholder="Question prompt (e.g., What helped the characters work together?)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={bookCompChoiceA}
                    onChange={(e) => setBookCompChoiceA(e.target.value)}
                    placeholder="Best answer choice"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                  <input
                    type="text"
                    value={bookCompChoiceB}
                    onChange={(e) => setBookCompChoiceB(e.target.value)}
                    placeholder="Alternate choice"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={librarianBusy}
                className="px-5 py-2.5 rounded-xl bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60 inline-flex items-center gap-1.5 min-h-[42px]"
              >
                <Plus className="w-4 h-4" /> Publish to School Library
              </button>
            </form>

            {/* Curate Reading List & Activity */}
            <form
              onSubmit={handleCreateReadingList}
              className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Create Reading List &amp; Activity
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Group school titles around a theme, empathy goal, or weekly library challenge.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reading List Title
                </label>
                <input
                  type="text"
                  required
                  value={listTitle}
                  onChange={(e) => setListTitle(e.target.value)}
                  placeholder="e.g., Kindness & Courage Week"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reading Path Focus
                </label>
                <select
                  value={listStage}
                  onChange={(e) => setListStage(e.target.value as ReadingStage | 'all')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                >
                  <option value="all">All Paths</option>
                  {READING_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={listDesc}
                  onChange={(e) => setListDesc(e.target.value)}
                  placeholder="Why this shelf helps students grow…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reading Activity Prompt
                </label>
                <input
                  type="text"
                  value={listActivity}
                  onChange={(e) => setListActivity(e.target.value)}
                  placeholder="e.g., Practice 3 words in Sound It Out and share one takeaway."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs min-h-[40px]"
                />
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Include Titles ({listBookIds.length} selected)
                </div>
                <div className="max-h-40 overflow-auto space-y-1.5 p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  {catalog.books.map((b) => {
                    const checked = listBookIds.includes(b.id);
                    return (
                      <label key={b.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setListBookIds((prev) =>
                              checked ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                            )
                          }
                        />
                        <span className="truncate">{b.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <button
                type="submit"
                disabled={librarianBusy}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 min-h-[42px]"
              >
                Save Reading List
              </button>
            </form>
          </div>

          {/* Manage Existing Catalog & Lists */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Manage School Catalog ({catalog.books.length} Titles)
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {catalog.books.map((b) => (
                <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {b.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {getStageMeta(b.readingStage).label} · {b.skillFocus} ·{' '}
                      {b.isPublished ? 'Published' : 'Hidden Draft'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openBookInReader(b)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium min-h-[36px]"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePublished(b)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium min-h-[36px]"
                    >
                      {b.isPublished ? 'Hide' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBook(b.id, b.title)}
                      aria-label={`Delete ${b.title}`}
                      className="p-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 min-h-[36px] min-w-[36px] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {catalog.readingLists.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Active Reading Lists ({catalog.readingLists.length})
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {catalog.readingLists.map((list) => (
                    <div key={list.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{list.title}</div>
                        <div className="text-xs text-slate-500">{list.bookIds.length} books · {list.description}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteList(list.id)}
                        aria-label={`Delete reading list ${list.title}`}
                        className="p-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
