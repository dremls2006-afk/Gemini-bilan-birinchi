import { useEffect, useRef } from 'react';
import { Check, Eye, EyeOff, Loader2, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import { CATEGORY_LABELS, VocabularyItem } from '../data/vocabulary';

export type QuizStatus = 'unanswered' | 'known' | 'review';

interface FlashcardItemProps {
  word: VocabularyItem;
  displayOrder: number;
  isActive: boolean;
  isLoading?: boolean;
  quizMode: boolean;
  isRevealed: boolean;
  quizStatus: QuizStatus;
  onSpeak: (word: VocabularyItem) => void;
  onToggleReveal: (wordId: string) => void;
  onSetQuizStatus: (wordId: string, status: QuizStatus) => void;
  onDelete: (wordId: string) => void;
}

export function FlashcardItem({
  word,
  displayOrder,
  isActive,
  isLoading = false,
  quizMode,
  isRevealed,
  quizStatus,
  onSpeak,
  onToggleReveal,
  onSetQuizStatus,
  onDelete,
}: FlashcardItemProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isActive && cardRef.current) {
      cardRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [isActive]);

  const formattedNumber = String(displayOrder).padStart(2, '0');

  return (
    <article
      ref={cardRef}
      onClick={() => onSpeak(word)}
      className={`group relative flex flex-col justify-between rounded-xl border p-5 text-left transition-all duration-150 cursor-pointer ${
        isActive
          ? 'border-sky-400 bg-[#15243D] ring-2 ring-sky-400/25 shadow-lg shadow-sky-950/40'
          : quizMode && quizStatus === 'known'
          ? 'border-emerald-500/45 bg-[#11222B] hover:border-emerald-400/70'
          : quizMode && quizStatus === 'review'
          ? 'border-amber-500/45 bg-[#1F1C18] hover:border-amber-400/70'
          : 'border-slate-800/90 bg-[#131C2E] hover:border-slate-600/90 hover:bg-[#172238]'
      }`}
    >
      <div>
        {/* Top row: Unboxed metadata + interactive audio & delete controls */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
            <span className="font-mono-tabular font-medium text-slate-300">
              {formattedNumber}
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="truncate">{CATEGORY_LABELS[word.category]}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isActive && (
              <span className="inline-flex items-center gap-1.5 mr-1 text-xs font-medium text-sky-300">
                {isLoading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
                    <span>Loading</span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
                      <span className="w-0.5 h-full bg-sky-400 rounded-xs origin-bottom animate-eq-1" />
                      <span className="w-0.5 h-full bg-sky-400 rounded-xs origin-bottom animate-eq-2" />
                      <span className="w-0.5 h-full bg-sky-400 rounded-xs origin-bottom animate-eq-3" />
                    </span>
                    <span>Speaking</span>
                  </>
                )}
              </span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(word.id);
              }}
              aria-label={`Delete ${word.english}`}
              title="Delete word"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSpeak(word);
              }}
              aria-label={`Listen to ${word.english}`}
              title="Pronounce audio"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                isActive
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-slate-800/70 text-slate-300 group-hover:bg-sky-500/15 group-hover:text-sky-300'
              }`}
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* English Word */}
        <h3 className="mt-3 text-xl font-semibold tracking-tight text-slate-50 leading-snug">
          {word.english}
        </h3>
      </div>

      {/* Uzbek Translation / Quiz Mode Zone */}
      <div className="mt-4 pt-3.5 border-t border-slate-800/80">
        {!quizMode ? (
          <p className="text-[15px] font-medium text-slate-300 leading-relaxed">
            {word.uzbek}
          </p>
        ) : !isRevealed ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleReveal(word.id);
            }}
            className="flex w-full min-h-[42px] items-center justify-between gap-2 rounded-lg border border-dashed border-slate-700/90 bg-[#0D1526] px-3.5 py-2 text-sm font-medium text-slate-400 transition-colors hover:border-sky-400/60 hover:text-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <span className="whitespace-nowrap">Reveal Uzbek</span>
            <Eye className="h-4 w-4 shrink-0 text-slate-500" />
          </button>
        ) : (
          <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-[15px] font-medium text-sky-100 leading-relaxed">
                {word.uzbek}
              </p>
              <button
                type="button"
                onClick={() => onToggleReveal(word.id)}
                aria-label={`Hide translation for ${word.english}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                title="Hide translation"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onSetQuizStatus(word.id, quizStatus === 'known' ? 'unanswered' : 'known')
                }
                className={`inline-flex flex-1 min-h-[36px] items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  quizStatus === 'known'
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-200'
                }`}
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>Got it</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetQuizStatus(word.id, quizStatus === 'review' ? 'unanswered' : 'review')
                }
                className={`inline-flex flex-1 min-h-[36px] items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  quizStatus === 'review'
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-amber-500/40 hover:text-amber-200'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Practice</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
