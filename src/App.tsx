import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  Languages,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { FlashcardItem, QuizStatus } from './components/FlashcardItem';
import { TextToAudioStudio } from './components/TextToAudioStudio';
import {
  CATEGORY_LABELS,
  INITIAL_VOCABULARY,
  VocabularyItem,
  WordCategory,
} from './data/vocabulary';
import { useSpeechEngine } from './hooks/useSpeechEngine';

const DECK_STORAGE_KEY = 'lexiuz_vocabulary_deck_v2';
const LEGACY_CUSTOM_WORDS_KEY = 'lexiuz_custom_words_v1';

type CategoryFilter = 'all' | WordCategory;

function loadVocabularyDeck(): VocabularyItem[] {
  try {
    const savedDeck = localStorage.getItem(DECK_STORAGE_KEY);
    if (savedDeck !== null) {
      const parsed = JSON.parse(savedDeck);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is VocabularyItem =>
            typeof item?.id === 'string' &&
            typeof item?.english === 'string' &&
            typeof item?.uzbek === 'string'
        );
      }
    }

    // Migrate legacy custom words if user had added any before v2
    const legacyCustomRaw = localStorage.getItem(LEGACY_CUSTOM_WORDS_KEY);
    if (legacyCustomRaw) {
      const parsedCustom = JSON.parse(legacyCustomRaw);
      if (Array.isArray(parsedCustom) && parsedCustom.length > 0) {
        const validCustom = parsedCustom.filter(
          (item): item is VocabularyItem =>
            typeof item?.id === 'string' &&
            typeof item?.english === 'string' &&
            typeof item?.uzbek === 'string'
        );
        return [
          ...INITIAL_VOCABULARY,
          ...validCustom.map((item) => ({
            ...item,
            category: 'custom' as const,
            isCustom: true,
          })),
        ];
      }
    }
  } catch {
    // Fall back to default 50 words
  }
  return INITIAL_VOCABULARY;
}

export default function App() {
  const [deckWords, setDeckWords] = useState<VocabularyItem[]>(loadVocabularyDeck);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [includeUzbekAudio, setIncludeUzbekAudio] = useState<boolean>(true);

  // Add word form state
  const [englishInput, setEnglishInput] = useState('');
  const [uzbekInput, setUzbekInput] = useState('');
  const [isTranslating, setIsTranslating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [justAddedSummary, setJustAddedSummary] = useState<string | null>(null);

  // Inline confirmation states (no window.confirm)
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Quiz mode state
  const [quizMode, setQuizMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [quizStatuses, setQuizStatuses] = useState<Record<string, QuizStatus>>({});
  const [shuffledOrderIds, setShuffledOrderIds] = useState<string[] | null>(null);

  const englishInputRef = useRef<HTMLInputElement>(null);
  const downloadSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(deckWords));
    } catch {
      // Ignore storage quota errors
    }
  }, [deckWords]);

  // Keep sequential numbering 1..N across the entire active deck
  const allWords = useMemo<VocabularyItem[]>(() => {
    return deckWords.map((item, idx) => ({
      ...item,
      index: idx + 1,
    }));
  }, [deckWords]);

  const customCount = useMemo(
    () => allWords.filter((w) => w.category === 'custom' || w.isCustom).length,
    [allWords]
  );

  // In Quiz Mode, keep live playback English-only so Uzbek answers aren't spoken aloud prematurely
  const effectiveIncludeUzbek = quizMode ? false : includeUzbekAudio;

  const {
    activeWordId,
    loadingWordId,
    isPlayingAll,
    playAllIndex,
    playAllTotal,
    isSpeechSupported,
    ttsError,
    clearTtsError,
    isCompilingAudio,
    downloadProgress,
    compiledAudioUrl,
    compiledAudioFilename,
    compiledWordCount,
    speakSingle,
    playAll,
    stop,
    compileAndDownloadAudio,
    cancelDownload,
  } = useSpeechEngine({
    speechRate,
    includeUzbek: effectiveIncludeUzbek,
    pauseMs: 1000,
  });

  const visibleWords = useMemo<VocabularyItem[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = allWords.filter((word) => {
      if (categoryFilter !== 'all' && word.category !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      return (
        word.english.toLowerCase().includes(query) ||
        word.uzbek.toLowerCase().includes(query)
      );
    });

    if (!shuffledOrderIds) return filtered;

    const orderMap = new Map(shuffledOrderIds.map((id, idx) => [id, idx]));
    return [...filtered].sort((a, b) => {
      const aPos = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const bPos = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return aPos - bPos;
    });
  }, [allWords, categoryFilter, searchQuery, shuffledOrderIds]);

  const activeWord = useMemo(
    () => allWords.find((w) => w.id === activeWordId) ?? null,
    [allWords, activeWordId]
  );

  const quizStats = useMemo(() => {
    let known = 0;
    let review = 0;
    for (const word of visibleWords) {
      const status = quizStatuses[word.id];
      if (status === 'known') known += 1;
      if (status === 'review') review += 1;
    }
    return { known, review, total: visibleWords.length };
  }, [visibleWords, quizStatuses]);

  const handleCategoryChange = (next: CategoryFilter) => {
    if (isPlayingAll) stop();
    setCategoryFilter(next);
  };

  const requestUzbekTranslation = async (englishText: string): Promise<string> => {
    const response = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: englishText }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      translation?: string;
      error?: string;
    };

    if (!response.ok || !data.translation) {
      throw new Error(data.error || 'Could not translate English text to Uzbek.');
    }

    return data.translation;
  };

  const handlePreviewTranslate = async () => {
    const eng = englishInput.trim();
    if (!eng || isTranslating) {
      if (!eng) setFormError('Enter an English word or phrase first.');
      return;
    }

    setFormError(null);
    setIsTranslating(true);
    try {
      const translated = await requestUzbekTranslation(eng);
      setUzbekInput(translated);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Auto-translation failed. You can enter Uzbek manually.'
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleAddWord = async (e: FormEvent) => {
    e.preventDefault();
    if (isTranslating) return;

    const eng = englishInput.trim();
    let uzb = uzbekInput.trim();

    if (!eng) {
      setFormError('Enter an English word or text to translate and add.');
      return;
    }

    setFormError(null);

    if (!uzb) {
      setIsTranslating(true);
      try {
        uzb = await requestUzbekTranslation(eng);
      } catch (err) {
        setFormError(
          err instanceof Error
            ? `${err.message} You can also type the Uzbek translation manually.`
            : 'Auto-translation failed. Please type the Uzbek translation.'
        );
        setIsTranslating(false);
        return;
      }
      setIsTranslating(false);
    }

    const newItem: VocabularyItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      index: allWords.length + 1,
      english: eng,
      uzbek: uzb,
      category: 'custom',
      isCustom: true,
    };

    setDeckWords((prev) => [...prev, newItem]);
    // Ensure new word is immediately visible in the main all-words list
    if (categoryFilter !== 'all' && categoryFilter !== 'custom') {
      setCategoryFilter('all');
    }
    setSearchQuery('');
    setEnglishInput('');
    setUzbekInput('');
    setFormError(null);

    const summary = `Added "${eng}" — "${uzb}"`;
    setJustAddedSummary(summary);
    if (shuffledOrderIds) {
      setShuffledOrderIds((prev) => (prev ? [...prev, newItem.id] : null));
    }
    englishInputRef.current?.focus();

    // Immediately generate and play its bilingual audio so it is added with audio ready
    speakSingle(newItem);

    window.setTimeout(() => {
      setJustAddedSummary((current) => (current === summary ? null : current));
    }, 3500);
  };

  const handleDeleteWord = (wordId: string) => {
    if (activeWordId === wordId) stop();
    setDeckWords((prev) => prev.filter((item) => item.id !== wordId));
    setRevealedIds((prev) => {
      const copy = { ...prev };
      delete copy[wordId];
      return copy;
    });
    setQuizStatuses((prev) => {
      const copy = { ...prev };
      delete copy[wordId];
      return copy;
    });
  };

  const handleClearAllWords = () => {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      setConfirmResetAll(false);
      return;
    }
    stop();
    setDeckWords([]);
    setRevealedIds({});
    setQuizStatuses({});
    setShuffledOrderIds(null);
    setSearchQuery('');
    setCategoryFilter('all');
    setConfirmClearAll(false);
  };

  const handleAllReset = () => {
    if (!confirmResetAll) {
      setConfirmResetAll(true);
      setConfirmClearAll(false);
      return;
    }
    stop();
    clearTtsError();
    setDeckWords(INITIAL_VOCABULARY);
    setCategoryFilter('all');
    setSearchQuery('');
    setQuizMode(false);
    setRevealedIds({});
    setQuizStatuses({});
    setShuffledOrderIds(null);
    setEnglishInput('');
    setUzbekInput('');
    setFormError(null);
    setJustAddedSummary('Deck reset to the original 50 vocabulary words.');
    setConfirmResetAll(false);

    window.setTimeout(() => {
      setJustAddedSummary((current) =>
        current === 'Deck reset to the original 50 vocabulary words.' ? null : current
      );
    }, 3000);
  };

  const handleToggleQuizMode = () => {
    if (isPlayingAll) stop();
    setQuizMode((prev) => {
      const next = !prev;
      if (next) {
        setRevealedIds({});
      } else {
        setShuffledOrderIds(null);
      }
      return next;
    });
  };

  const handleToggleReveal = (wordId: string) => {
    setRevealedIds((prev) => ({
      ...prev,
      [wordId]: !prev[wordId],
    }));
  };

  const handleSetQuizStatus = (wordId: string, status: QuizStatus) => {
    setQuizStatuses((prev) => ({
      ...prev,
      [wordId]: status,
    }));
  };

  const handleRevealAll = () => {
    const next: Record<string, boolean> = {};
    for (const w of visibleWords) {
      next[w.id] = true;
    }
    setRevealedIds(next);
  };

  const handleHideAll = () => {
    setRevealedIds({});
  };

  const handleShuffle = () => {
    if (isPlayingAll) stop();
    const ids = allWords.map((w) => w.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledOrderIds(ids);
  };

  const handleResetOrderAndQuiz = () => {
    if (isPlayingAll) stop();
    setShuffledOrderIds(null);
    setRevealedIds({});
    setQuizStatuses({});
  };

  const focusAddInput = () => {
    englishInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    englishInputRef.current?.focus();
  };

  const handleDownloadAllAudio = () => {
    downloadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    compileAndDownloadAudio(allWords, true);
  };

  const filterCategories: { id: CategoryFilter; label: string }[] = [
    { id: 'all', label: 'All Words' },
    { id: 'expressions', label: CATEGORY_LABELS.expressions },
    { id: 'technology', label: CATEGORY_LABELS.technology },
    { id: 'media', label: CATEGORY_LABELS.media },
    ...(customCount > 0 ? [{ id: 'custom' as const, label: 'Custom' }] : []),
  ];

  const allVisibleRevealed =
    visibleWords.length > 0 && visibleWords.every((w) => Boolean(revealedIds[w.id]));

  const playbackProgressPct =
    playAllTotal > 0 ? Math.round((playAllIndex / playAllTotal) * 100) : 0;

  const downloadProgressPct =
    downloadProgress && downloadProgress.totalWords > 0
      ? Math.round((downloadProgress.completedWords / downloadProgress.totalWords) * 100)
      : 0;

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Top Bar: Strict 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm"
          >
            LexiUz
          </a>

          {/* Zone 2: Clean single-line text links (max 5) */}
          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {[
              { id: 'all' as const, label: 'All Words' },
              { id: 'expressions' as const, label: 'Expressions' },
              { id: 'technology' as const, label: 'Technology' },
              { id: 'media' as const, label: 'Media' },
            ].map((cat) => {
              const isSelected = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryChange(cat.id)}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm ${
                    isSelected
                      ? 'text-sky-300'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {cat.label}
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-1 h-0.5 bg-sky-400 rounded-full"
                    />
                  )}
                </button>
              );
            })}

            <a
              href="#text-to-audio"
              className="py-1 text-slate-400 transition-colors hover:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm"
            >
              Text to Audio
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={focusAddInput}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-sky-500/60 hover:text-sky-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Plus className="h-3.5 w-3.5 text-sky-400" />
              <span>New Word</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Hero & Primary Audio/Quiz/Reset Controls */}
        <section aria-label="Deck controls" className="space-y-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 text-balance">
                English–Uzbek Audio Flashcards
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-400">
                <span className="font-mono-tabular text-slate-300">
                  {allWords.length} words
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span>
                  {effectiveIncludeUzbek
                    ? 'Pronounces English word & speaks Uzbek translation'
                    : 'Pronounces English word only (en-US)'}
                </span>
                {customCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="font-mono-tabular text-sky-300">
                      {customCount} custom added
                    </span>
                  </>
                )}
              </p>
            </div>

            {/* Primary Control Cluster */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => playAll(visibleWords)}
                disabled={visibleWords.length === 0 || isPlayingAll}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120] ${
                  isPlayingAll
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50 cursor-default'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{isPlayingAll ? 'Playing All' : 'Play All'}</span>
              </button>

              <button
                type="button"
                onClick={stop}
                disabled={!isPlayingAll && !activeWordId}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-700 bg-[#131C2E] px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-rose-400/60 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-40 disabled:hover:border-slate-700 disabled:hover:bg-[#131C2E] disabled:hover:text-slate-200 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>

              {/* Audio Language Mode Toggle */}
              <div
                role="group"
                aria-label="Audio voice mode"
                className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-800 bg-[#131C2E] p-1"
              >
                <button
                  type="button"
                  onClick={() => setIncludeUzbekAudio(true)}
                  disabled={quizMode}
                  title={
                    quizMode
                      ? 'Disabled during Quiz Mode'
                      : 'Speak both English word and Uzbek translation'
                  }
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-40 ${
                    effectiveIncludeUzbek
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  EN + UZ Audio
                </button>
                <button
                  type="button"
                  onClick={() => setIncludeUzbekAudio(false)}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    !effectiveIncludeUzbek
                      ? 'bg-slate-700/90 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  EN Only
                </button>
              </div>

              {/* Speech Rate Segmented Control */}
              <div
                role="group"
                aria-label="Speech speed"
                className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-800 bg-[#131C2E] p-1"
              >
                {[0.8, 1, 1.2].map((rate) => {
                  const selected = speechRate === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setSpeechRate(rate)}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-mono-tabular font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        selected
                          ? 'bg-slate-700/90 text-slate-50'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {rate}x
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleToggleQuizMode}
                aria-pressed={quizMode}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  quizMode
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-slate-700 bg-[#131C2E] text-slate-100 hover:border-slate-500 hover:bg-[#172238]'
                }`}
              >
                {quizMode ? (
                  <EyeOff className="h-4 w-4 text-amber-300" />
                ) : (
                  <Eye className="h-4 w-4 text-sky-400" />
                )}
                <span>{quizMode ? 'Exit Quiz Mode' : 'Quiz Mode'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadAllAudio}
                disabled={allWords.length === 0 || isCompilingAudio}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-200 transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {isCompilingAudio ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
                ) : (
                  <Download className="h-4 w-4 text-emerald-300" />
                )}
                <span>
                  {isCompilingAudio
                    ? `${downloadProgress?.completedWords ?? 0}/${downloadProgress?.totalWords ?? allWords.length}`
                    : 'Download All Audio'}
                </span>
              </button>

              {/* Clear All (empty deck) & All Reset (restore original 50) */}
              {allWords.length > 0 && (
                confirmClearAll ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-950/40 p-1">
                    <button
                      type="button"
                      onClick={handleClearAllWords}
                      className="min-h-[32px] rounded-md bg-rose-500 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-400 whitespace-nowrap"
                    >
                      Confirm Clear All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleClearAllWords}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-3.5 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-rose-500/50 hover:text-rose-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear All</span>
                  </button>
                )
              )}

              {confirmResetAll ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-950/40 p-1">
                  <button
                    type="button"
                    onClick={handleAllReset}
                    className="min-h-[32px] rounded-md bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
                  >
                    Confirm All Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    className="min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleAllReset}
                  title="Restore the original 50 vocabulary words and reset filters"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-3.5 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-amber-400/60 hover:text-amber-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>All Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Speech Error Alert Banner */}
          {ttsError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-sm text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-400" />
                <span>{ttsError}</span>
              </div>
              <button
                type="button"
                onClick={clearTtsError}
                aria-label="Dismiss audio message"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-rose-300 hover:bg-rose-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {!isSpeechSupported && !effectiveIncludeUzbek && (
            <p className="text-xs text-amber-300">
              Browser speech synthesis is unavailable in this environment. Switch to EN + UZ Audio to use server voice synthesis.
            </p>
          )}

          {/* Active Sequential Playback Progress Banner */}
          {isPlayingAll && activeWord && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-sky-500/40 bg-[#111E33] px-4 py-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Volume2 className="h-4 w-4 shrink-0 text-sky-400" />
                  <span className="font-mono-tabular text-xs font-medium text-sky-300 shrink-0">
                    {String(playAllIndex).padStart(2, '0')} /{' '}
                    {String(playAllTotal).padStart(2, '0')}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-semibold text-slate-50 truncate">
                    {activeWord.english}
                  </span>
                  {!quizMode && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">
                        —
                      </span>
                      <span className="text-slate-300 truncate">{activeWord.uzbek}</span>
                    </>
                  )}
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap">
                  1s pause between words
                </span>
              </div>
              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-400 transition-all duration-300"
                  style={{ width: `${playbackProgressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Quiz Mode Action Strip */}
          {quizMode && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/30 bg-[#181A24] px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold text-amber-200">
                  Quiz Mode Active
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="text-slate-300">
                  Translations hidden — tap any card to hear English, or reveal Uzbek to check
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-2 font-mono-tabular text-xs text-slate-300">
                  Got it: <strong className="text-emerald-300">{quizStats.known}</strong>
                  <span className="mx-1.5 text-slate-600">/</span>
                  {quizStats.total}
                  {quizStats.review > 0 && (
                    <>
                      <span className="mx-2 text-slate-600">·</span>
                      Practice: <strong className="text-amber-300">{quizStats.review}</strong>
                    </>
                  )}
                </span>

                <button
                  type="button"
                  onClick={handleShuffle}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
                >
                  <Shuffle className="h-3.5 w-3.5 text-sky-400" />
                  <span>Shuffle</span>
                </button>

                <button
                  type="button"
                  onClick={allVisibleRevealed ? handleHideAll : handleRevealAll}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
                >
                  {allVisibleRevealed ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                      <span>Hide All</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 text-slate-400" />
                      <span>Reveal All</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleResetOrderAndQuiz}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2E] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}

          {/* Add New Word Form (Auto-translates English -> Uzbek & plays audio immediately) */}
          <form
            onSubmit={handleAddWord}
            aria-label="Add a new English-Uzbek vocabulary word"
            className="rounded-xl border border-slate-800/90 bg-[#11192B] p-4 sm:p-5"
          >
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="english-word-input"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  English word or phrase
                </label>
                <input
                  ref={englishInputRef}
                  id="english-word-input"
                  type="text"
                  value={englishInput}
                  onChange={(e) => {
                    setEnglishInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Achieve or Never give up"
                  className="w-full min-h-[42px] rounded-lg border border-slate-700/90 bg-[#0B1120] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/25"
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="uzbek-translation-input"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Uzbek translation (auto-translated if blank)
                  </label>
                  <button
                    type="button"
                    onClick={handlePreviewTranslate}
                    disabled={!englishInput.trim() || isTranslating}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Languages className="h-3 w-3" />
                    <span>Translate</span>
                  </button>
                </div>
                <input
                  id="uzbek-translation-input"
                  type="text"
                  value={uzbekInput}
                  onChange={(e) => {
                    setUzbekInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Leave blank to auto-translate to Uzbek"
                  className="w-full min-h-[42px] rounded-lg border border-slate-700/90 bg-[#0B1120] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/25"
                />
              </div>

              <button
                type="submit"
                disabled={isTranslating}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-slate-100 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-white disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#11192B]"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Translating...</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>Add Word</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              {formError || justAddedSummary ? (
                <p
                  role="status"
                  aria-live="polite"
                  className={`font-medium ${
                    formError ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {formError || justAddedSummary}
                </p>
              ) : (
                <p className="text-slate-400">
                  Type English text and press Add Word — it auto-translates to Uzbek, appends to your main list, and plays audio.
                </p>
              )}
              <span className="font-mono-tabular text-slate-400">
                Total deck: {allWords.length} words
              </span>
            </div>
          </form>
        </section>

        {/* Category Filter Strip + Search Bar */}
        <section
          aria-label="Filter and search"
          className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2">
            {filterCategories.map((cat) => {
              const selected = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryChange(cat.id)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                      : 'bg-[#131C2E] text-slate-400 border border-slate-800 hover:text-slate-200'
                  } ${cat.id !== 'custom' ? 'md:hidden' : ''}`}
                >
                  {cat.label}
                  {cat.id === 'custom' && ` (${customCount})`}
                </button>
              );
            })}

            <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
              <span className="font-mono-tabular text-slate-200 font-medium">
                {visibleWords.length}
              </span>
              <span>
                {visibleWords.length === 1 ? 'flashcard' : 'flashcards'} shown
              </span>
              {shuffledOrderIds && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-sky-300">Shuffled order</span>
                </>
              )}
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search English or Uzbek..."
              aria-label="Search vocabulary"
              className="w-full min-h-[40px] rounded-lg border border-slate-800 bg-[#131C2E] pl-9 pr-9 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/25"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* Flashcard Grid */}
        <section aria-label="Vocabulary flashcards" className="mt-5">
          {visibleWords.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#131C2E] px-6 py-12 text-center">
              <p className="text-base font-medium text-slate-200">
                {allWords.length === 0
                  ? 'Your vocabulary deck is empty.'
                  : 'No vocabulary cards match your filter.'}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {allWords.length === 0
                  ? 'Add new English words using the form above, or restore the original 50 words with All Reset.'
                  : 'Try clearing your search or switching back to All Words.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {allWords.length === 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={focusAddInput}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add First Word</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeckWords(INITIAL_VOCABULARY);
                        setCategoryFilter('all');
                        setSearchQuery('');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/60"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore 50 Words</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('all');
                    }}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/60"
                  >
                    Show all words
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleWords.map((word) => (
                <FlashcardItem
                  key={word.id}
                  word={word}
                  displayOrder={word.index}
                  isActive={activeWordId === word.id}
                  isLoading={loadingWordId === word.id}
                  quizMode={quizMode}
                  isRevealed={Boolean(revealedIds[word.id])}
                  quizStatus={quizStatuses[word.id] ?? 'unanswered'}
                  onSpeak={speakSingle}
                  onToggleReveal={handleToggleReveal}
                  onSetQuizStatus={handleSetQuizStatus}
                  onDelete={handleDeleteWord}
                />
              ))}
            </div>
          )}
        </section>

        {/* Long Text-to-Audio Converter (10+ sentences / passages + direct Download) */}
        <TextToAudioStudio />

        {/* Bottom Combined Audio Export Section */}
        <section
          id="audio-export"
          ref={downloadSectionRef}
          aria-label="Download full vocabulary audio"
          className="mt-8 rounded-xl border border-slate-800 bg-[#11192B] p-6 sm:p-7"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-50">
                Download Full Vocabulary Audio
              </h2>
              <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                Combine all{' '}
                <span className="font-mono-tabular text-slate-200 font-medium">
                  {allWords.length}
                </span>{' '}
                words and their Uzbek translations into a single{' '}
                <span className="font-mono-tabular text-slate-300">.wav</span>{' '}
                audio track for offline listening.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isCompilingAudio ? (
                <button
                  type="button"
                  onClick={cancelDownload}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-5 py-2.5 text-sm font-semibold text-rose-200 transition-colors hover:bg-rose-500/20 whitespace-nowrap"
                >
                  <X className="h-4 w-4" />
                  <span>Cancel Compilation</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => compileAndDownloadAudio(allWords, true)}
                  disabled={allWords.length === 0}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#11192B]"
                >
                  <Download className="h-4 w-4" />
                  <span>Download All ({allWords.length} Words)</span>
                </button>
              )}
            </div>
          </div>

          {isCompilingAudio && downloadProgress && (
            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                  Synthesizing bilingual English + Uzbek audio batches...
                </span>
                <span className="font-mono-tabular text-emerald-300">
                  {downloadProgress.completedWords} / {downloadProgress.totalWords} words ({downloadProgressPct}%)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${downloadProgressPct}%` }}
                />
              </div>
            </div>
          )}

          {compiledAudioUrl && !isCompilingAudio && (
            <div className="mt-5 flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-[#0B1120] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-emerald-300 mb-2">
                  Ready · Combined audio ({compiledWordCount} words, English + Uzbek)
                </p>
                <audio
                  controls
                  src={compiledAudioUrl}
                  className="w-full h-10"
                />
              </div>
              <a
                href={compiledAudioUrl}
                download={compiledAudioFilename}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#131C2E] px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-emerald-400/60 hover:text-emerald-200 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                <span>Save .WAV File</span>
              </a>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
