import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Compass,
  FileText,
  Globe,
  Search,
  Sparkles,
  Sun,
  Target,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { AppSection, AuthUser, SmartSearchResult } from '../../shared/types';

export interface SearchableNavItem {
  id: AppSection;
  label: string;
  group: string;
}

type SearchFilterKey = 'all' | 'pages' | 'school' | 'growth' | 'curriculum' | 'rewards';

const FILTER_TABS: Array<{ key: SearchFilterKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pages', label: 'Pages' },
  { key: 'school', label: 'Classes & Work' },
  { key: 'growth', label: 'Goals & Growth' },
  { key: 'curriculum', label: 'Curriculum' },
  { key: 'rewards', label: 'Badges & Worlds' },
];

const RECENT_STORAGE_KEY = 'byb_recent_smart_searches_v1';

function readRecentQueries(): string[] {
  try {
    const raw = sessionStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentQuery(q: string) {
  const clean = q.trim();
  if (clean.length < 2) return;
  try {
    const existing = readRecentQueries().filter((item) => item.toLowerCase() !== clean.toLowerCase());
    sessionStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify([clean, ...existing].slice(0, 5)));
  } catch {
    // ignore storage errors
  }
}

function matchesFilter(r: SmartSearchResult, filter: SearchFilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'pages') return r.type === 'section';
  if (filter === 'school') return ['timetable', 'class', 'assignment', 'announcement', 'library_book'].includes(r.type);
  if (filter === 'growth') return ['smart_goal', 'loop_breaker', 'affirmation', 'friend'].includes(r.type);
  if (filter === 'curriculum') return ['curriculum_flaw', 'curriculum_fix', 'scenario', 'library_book'].includes(r.type);
  if (filter === 'rewards') return ['badge', 'world'].includes(r.type);
  return true;
}

function iconForType(type: SmartSearchResult['type']) {
  switch (type) {
    case 'timetable':
      return Calendar;
    case 'class':
    case 'library_book':
      return BookOpen;
    case 'assignment':
      return FileText;
    case 'smart_goal':
      return Target;
    case 'loop_breaker':
    case 'scenario':
      return Compass;
    case 'badge':
      return Award;
    case 'affirmation':
      return Sun;
    case 'world':
      return Globe;
    case 'friend':
      return Users;
    default:
      return Sparkles;
  }
}

export const SmartSearchModal: React.FC<{
  open: boolean;
  user: AuthUser;
  navItems: SearchableNavItem[];
  onClose: () => void;
  onSelectResult: (result: SmartSearchResult) => void;
  onAskMira?: (query: string) => void;
}> = ({ open, user, navItems, onClose, onSelectResult, onAskMira }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilterKey>('all');
  const [remoteResults, setRemoteResults] = useState<SmartSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setRecentQueries(readRecentQueries());
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
      setFilter('all');
      setRemoteResults([]);
    }
  }, [open]);

  // Debounced server search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ results: SmartSearchResult[] }>(
          `/api/search?q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setRemoteResults(res.results || []);
        }
      } catch {
        if (!cancelled) setRemoteResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const localNavResults = useMemo<SmartSearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    const matched = q
      ? navItems.filter(
          (item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
        )
      : navItems.slice(0, 6);
    return matched.map((item) => ({
      id: `nav-${item.id}`,
      type: 'section',
      title: item.label,
      subtitle: `${item.group} · Open page`,
      categoryLabel: 'Page',
      targetSection: item.id,
    }));
  }, [navItems, query]);

  const combinedResults = useMemo(() => {
    const merged = [...localNavResults, ...remoteResults];
    return merged.filter((r) => matchesFilter(r, filter));
  }, [localNavResults, remoteResults, filter]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter, combinedResults.length]);

  const handleSelect = (res: SmartSearchResult) => {
    if (query.trim().length >= 2) {
      saveRecentQuery(query.trim());
    }
    onSelectResult(res);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (combinedResults.length > 0 ? (prev + 1) % combinedResults.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        combinedResults.length > 0 ? (prev - 1 + combinedResults.length) % combinedResults.length : 0
      );
    } else if (e.key === 'Enter' && combinedResults[activeIndex]) {
      e.preventDefault();
      handleSelect(combinedResults[activeIndex]);
    }
  };

  if (!open) return null;

  const quickSuggestions =
    user.role === 'student' || user.role === 'guest'
      ? ['Lantern', 'Library', 'Fractions', 'EAST-204', 'SMART', 'Badge', 'Affirmation']
      : user.role === 'teacher' || user.role === 'school'
      ? ['Library', 'Mathematics', 'Bridge', 'Showcase', 'Attendance']
      : user.role === 'parent'
      ? ['Library', 'Schedule', 'Fractions', 'Showcase']
      : ['Library', 'Feature', 'Approval', 'Badges'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:pt-16 bg-slate-950/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#071535] rounded-3xl border border-slate-200 dark:border-sky-400/35 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-blue-900/70 flex items-center gap-3">
          <Search className="w-5 h-5 text-[#1D4ED8] dark:text-sky-300 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search library books, classes, rooms, SMART goals, badges, or Fixes..."
            aria-label="Smart search query"
            className="flex-1 bg-transparent text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none min-h-[40px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close smart search"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-sky-400/30 text-[11px] font-mono text-slate-500 dark:text-sky-200 shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Filter Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 dark:border-blue-900/60 flex items-center gap-1.5 overflow-x-auto">
          {FILTER_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                filter === t.key
                  ? 'byb-glossy-btn text-white'
                  : 'text-slate-600 dark:text-blue-200 hover:bg-slate-100 dark:hover:bg-[#10285C]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Results Body */}
        <div className="p-3 sm:p-4 overflow-y-auto flex-1 space-y-3">
          {!query.trim() && (
            <div className="px-2 space-y-2.5">
              {recentQueries.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-400 font-medium mr-1">Recent:</span>
                  {recentQueries.map((rq) => (
                    <button
                      key={rq}
                      type="button"
                      onClick={() => setQuery(rq)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#0B1E47] border border-slate-200 dark:border-sky-400/25 text-slate-700 dark:text-sky-200 hover:border-sky-400"
                    >
                      {rq}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-medium mr-1">Try searching:</span>
                {quickSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setQuery(s)}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-[#0E2454] border border-blue-200 dark:border-sky-400/25 text-[#1D4ED8] dark:text-sky-200 hover:bg-blue-100 dark:hover:bg-[#133273]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading && (
            <div className="px-3 py-2 text-xs text-slate-500 dark:text-sky-200/80">
              Searching authorized {user.role} workspace...
            </div>
          )}

          {combinedResults.length === 0 && !loading ? (
            <div className="p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-700 dark:text-white">
                No exact matches for “{query}”
              </div>
              <p className="text-xs text-slate-500 dark:text-blue-200/75">
                Try a class name, room code, SMART goal, badge title, or switch the filter to All.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {combinedResults.map((res, idx) => {
                const Icon = iconForType(res.type);
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={res.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(res)}
                    className={`w-full px-3.5 py-2.5 rounded-2xl text-left flex items-center justify-between gap-3 transition-colors min-h-[48px] ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-[#10285C] border border-sky-400/45'
                        : 'border border-transparent hover:bg-slate-50 dark:hover:bg-[#0B1E47]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/25 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {res.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-blue-200/80 truncate">
                          {res.categoryLabel} · {res.subtitle}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {(user.role === 'student' || user.role === 'guest') && query.trim().length >= 3 && onAskMira && (
            <div className="pt-2 border-t border-slate-100 dark:border-blue-900/60">
              <button
                type="button"
                onClick={() => {
                  saveRecentQuery(query.trim());
                  onAskMira(query.trim());
                  onClose();
                }}
                className="w-full px-4 py-3 rounded-2xl bg-sky-50 dark:bg-[#0D2354] border border-sky-300/50 dark:border-sky-400/35 text-left flex items-center justify-between gap-3 hover:bg-sky-100 dark:hover:bg-[#122E6B]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-[#1D4ED8] dark:text-sky-200 truncate">
                    Ask Mira Reflecta to teach me about “{query.trim()}”
                  </span>
                </div>
                <ArrowRight className="w-4 h-4 text-[#1D4ED8] dark:text-sky-300 shrink-0" />
              </button>
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-5 py-2.5 bg-slate-50 dark:bg-[#051029] border-t border-slate-200 dark:border-blue-900/70 flex items-center justify-between text-[11px] text-slate-500 dark:text-blue-200/70">
          <span>Role-scoped & school-isolated search · Private journals stay private</span>
          <span className="hidden sm:inline font-mono">↑↓ navigate · Enter open · Esc close</span>
        </div>
      </div>
    </div>
  );
};
