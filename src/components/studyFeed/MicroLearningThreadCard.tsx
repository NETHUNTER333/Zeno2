import React, { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import type { MicroLearningThread } from '@/lib/studyFeedStore';
import { cn } from '@/lib/utils';

interface MicroLearningThreadCardProps {
  thread: MicroLearningThread;
  isMastered: boolean;
  isDark: boolean;
  onToggleMastered: (id: string, mastered: boolean) => void;
  onSaveNote: (payload: {
    kind: 'note' | 'flashcard';
    title: string;
    topic: string;
    front?: string;
    body: string;
    sourceLabel: string;
  }) => void;
  onDiscuss: (title: string, context: string) => void;
}

export const MicroLearningThreadCard: React.FC<MicroLearningThreadCardProps> = ({
  thread,
  isMastered,
  isDark,
  onToggleMastered,
  onSaveNote,
  onDiscuss,
}) => {
  const [revealedSteps, setRevealedSteps] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  const surface = isDark ? 'bg-[#111114] border-white/[0.09]' : 'bg-white border-black/[0.08]';
  const subtle = isDark ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-zinc-50 border-black/[0.06]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const lineBg = isDark ? 'bg-white/[0.12]' : 'bg-zinc-200';

  const formatLabel =
    thread.format === 'flashcard'
      ? 'Flashcard Thread'
      : thread.format === 'cheatsheet'
        ? 'Cheat-Sheet Carousel'
        : 'Daily Study Prompt';

  if (thread.format === 'flashcard') {
    const allRevealed = revealedSteps >= thread.steps.length + 1;
    const totalReplies = thread.steps.length + 1;

    return (
      <article className={cn('rounded-[24px] border p-5 space-y-4', surface)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
            <span>{formatLabel}</span>
            <span aria-hidden="true">·</span>
            <span>#{thread.topic}</span>
            {isMastered && (
              <>
                <span aria-hidden="true">·</span>
                <span className={cn('font-semibold', isDark ? 'text-emerald-400' : 'text-emerald-700')}>
                  Reviewed
                </span>
              </>
            )}
          </div>
          <span className={cn('text-[12px] tabular-nums', muted)}>
            {Math.min(revealedSteps, totalReplies)} / {totalReplies} steps shown
          </span>
        </div>

        {/* Connected thread layout */}
        <div className="space-y-0">
          {/* Root Question Post */}
          <div className="flex gap-3">
            <div className="flex flex-col items-center shrink-0 pt-0.5">
              <span
                className={cn(
                  'size-7 rounded-full text-[11px] font-semibold inline-flex items-center justify-center',
                  isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                )}
              >
                Q
              </span>
              {revealedSteps > 0 && <div className={cn('w-px flex-1 mt-1.5 min-h-[16px]', lineBg)} />}
            </div>
            <div className="flex-1 min-w-0 pb-3 space-y-2">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] leading-snug">
                {thread.title}
              </h3>
              <p className={cn('text-[14px] leading-relaxed', isDark ? 'text-zinc-200' : 'text-zinc-800')}>
                {thread.question}
              </p>
              {thread.hint && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className={cn(
                      'inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer hover:underline',
                      muted
                    )}
                  >
                    {showHint ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    {showHint ? 'Hide hint' : 'Show hint'}
                  </button>
                  {showHint && (
                    <p className={cn('mt-1.5 text-[13px] rounded-xl border px-3 py-2', subtle, muted)}>
                      {thread.hint}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Step-by-step reply posts */}
          {thread.steps.slice(0, revealedSteps).map((step, i) => (
            <div key={step.label} className="flex gap-3">
              <div className="flex flex-col items-center shrink-0 pt-0.5">
                <span
                  className={cn(
                    'size-7 rounded-full border text-[11px] font-mono tabular-nums font-semibold inline-flex items-center justify-center',
                    isDark
                      ? 'bg-[#09090b] border-white/[0.16] text-zinc-200'
                      : 'bg-zinc-50 border-black/[0.12] text-zinc-700'
                  )}
                >
                  {i + 1}
                </span>
                {(i < revealedSteps - 1 || allRevealed) && (
                  <div className={cn('w-px flex-1 mt-1.5 min-h-[14px]', lineBg)} />
                )}
              </div>
              <div className="flex-1 min-w-0 pb-3">
                <div className={cn('text-[12px] font-semibold', muted)}>{step.label}</div>
                <p className={cn('text-[13.5px] leading-relaxed mt-0.5', isDark ? 'text-zinc-200' : 'text-zinc-800')}>
                  {step.text}
                </p>
              </div>
            </div>
          ))}

          {/* Final Answer Post */}
          {allRevealed && (
            <div className="flex gap-3">
              <div className="flex flex-col items-center shrink-0 pt-0.5">
                <span
                  className={cn(
                    'size-7 rounded-full text-[11px] font-semibold inline-flex items-center justify-center',
                    isDark ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-800'
                  )}
                >
                  A
                </span>
              </div>
              <div className={cn('flex-1 min-w-0 rounded-xl border p-3.5', subtle)}>
                <div className={cn('text-[12px] font-semibold mb-1', isDark ? 'text-emerald-300' : 'text-emerald-800')}>
                  Takeaway
                </div>
                <p className={cn('text-[13.5px] leading-relaxed', isDark ? 'text-zinc-100' : 'text-zinc-900')}>
                  {thread.answer}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div
          className={cn(
            'pt-3 border-t flex flex-wrap items-center justify-between gap-2',
            isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
          )}
        >
          <div className="flex items-center gap-2">
            {!allRevealed ? (
              <>
                <button
                  type="button"
                  onClick={() => setRevealedSteps((n) => Math.min(totalReplies, n + 1))}
                  className={cn(
                    'h-9 px-4 rounded-xl text-[12.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap',
                    isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
                  )}
                >
                  {revealedSteps === 0 ? 'Reveal Step 1' : revealedSteps === thread.steps.length ? 'Show Answer' : `Reveal Step ${revealedSteps + 1}`}
                </button>
                <button
                  type="button"
                  onClick={() => setRevealedSteps(totalReplies)}
                  className={cn(
                    'h-9 px-3 rounded-xl text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    isDark ? 'text-zinc-300 hover:bg-white/[0.07]' : 'text-zinc-600 hover:bg-zinc-100'
                  )}
                >
                  Show all
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onToggleMastered(thread.id, !isMastered)}
                  className={cn(
                    'h-9 px-3.5 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors whitespace-nowrap',
                    isMastered
                      ? isDark
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : isDark
                        ? 'border-white/[0.12] text-zinc-100 hover:bg-white/[0.06]'
                        : 'border-black/[0.1] text-zinc-900 hover:bg-zinc-100'
                  )}
                >
                  <Check className="size-3.5" />
                  {isMastered ? 'Got it' : 'Mark Got it'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRevealedSteps(0);
                    setShowHint(false);
                  }}
                  className={cn(
                    'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                    muted,
                    isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-zinc-100'
                  )}
                >
                  <RotateCcw className="size-3.5" />
                  Hide steps
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onSaveNote({
                  kind: 'flashcard',
                  title: thread.title,
                  topic: thread.topic,
                  front: thread.question,
                  body: `${thread.steps.map((s) => `${s.label}: ${s.text}`).join('\n')}\n\nAnswer: ${thread.answer}`,
                  sourceLabel: 'Flashcard Thread',
                })
              }
              className={cn(
                'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                muted,
                isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
              )}
            >
              <Layers className="size-3.5" />
              Save card
            </button>
            <button
              type="button"
              onClick={() =>
                onDiscuss(
                  thread.title,
                  `Practice question: ${thread.question}\nKey answer: ${thread.answer}`
                )
              }
              className={cn(
                'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                muted,
                isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
              )}
            >
              <MessageCircle className="size-3.5" />
              Discuss
            </button>
          </div>
        </div>
      </article>
    );
  }

  if (thread.format === 'cheatsheet') {
    const safeIdx = Math.min(Math.max(0, slideIdx), Math.max(0, thread.slides.length - 1));
    const currentSlide = thread.slides[safeIdx];

    return (
      <article className={cn('rounded-[24px] border p-5 space-y-4', surface)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
            <span>{formatLabel}</span>
            <span aria-hidden="true">·</span>
            <span>#{thread.topic}</span>
          </div>
          <span className={cn('text-[12px] font-mono tabular-nums', muted)}>
            {safeIdx + 1} / {thread.slides.length}
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="text-[16px] font-semibold tracking-[-0.015em]">{thread.title}</h3>
          <p className={cn('text-[13px]', muted)}>{thread.subtitle}</p>
        </div>

        {currentSlide && (
          <div className={cn('rounded-2xl border p-5 min-h-[132px] flex flex-col justify-center space-y-2', subtle)}>
            <div className={cn('text-[12px] font-medium', muted)}>{currentSlide.label}</div>
            <div className="text-[19px] sm:text-[21px] font-semibold font-mono tracking-[-0.02em]">
              {currentSlide.formulaOrTerm}
            </div>
            <p className={cn('text-[13.5px] leading-relaxed', isDark ? 'text-zinc-300' : 'text-zinc-700')}>
              {currentSlide.explanation}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeIdx <= 0}
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
              aria-label="Previous slide"
              className={cn(
                'size-9 rounded-xl border inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors',
                isDark ? 'border-white/[0.12] hover:bg-white/[0.06]' : 'border-black/[0.1] hover:bg-zinc-100'
              )}
            >
              <ChevronLeft className="size-4" />
            </button>
            <div className="flex items-center gap-1.5">
              {thread.slides.map((s, idx) => (
                <button
                  key={s.label}
                  type="button"
                  aria-label={`Go to slide ${idx + 1}`}
                  onClick={() => setSlideIdx(idx)}
                  className={cn(
                    'h-1.5 rounded-full transition-all cursor-pointer',
                    idx === safeIdx
                      ? isDark
                        ? 'w-5 bg-white'
                        : 'w-5 bg-zinc-950'
                      : isDark
                        ? 'w-1.5 bg-white/25 hover:bg-white/45'
                        : 'w-1.5 bg-zinc-300 hover:bg-zinc-500'
                  )}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={safeIdx >= thread.slides.length - 1}
              onClick={() => setSlideIdx((i) => Math.min(thread.slides.length - 1, i + 1))}
              aria-label="Next slide"
              className={cn(
                'size-9 rounded-xl border inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors',
                isDark ? 'border-white/[0.12] hover:bg-white/[0.06]' : 'border-black/[0.1] hover:bg-zinc-100'
              )}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onSaveNote({
                  kind: 'note',
                  title: `${thread.title} (Cheat Sheet)`,
                  topic: thread.topic,
                  body: thread.slides
                    .map((s) => `- **${s.label}**: \`${s.formulaOrTerm}\` — ${s.explanation}`)
                    .join('\n'),
                  sourceLabel: 'Cheat-Sheet Carousel',
                })
              }
              className={cn(
                'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                muted,
                isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
              )}
            >
              <BookmarkPlus className="size-3.5" />
              Save sheet
            </button>
            {currentSlide && (
              <button
                type="button"
                onClick={() =>
                  onSaveNote({
                    kind: 'flashcard',
                    title: currentSlide.label,
                    topic: thread.topic,
                    front: `${thread.title}: What is ${currentSlide.label}?`,
                    body: `${currentSlide.formulaOrTerm}\n\n${currentSlide.explanation}`,
                    sourceLabel: 'Cheat-Sheet Card',
                  })
                }
                className={cn(
                  'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  muted,
                  isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                )}
              >
                <Layers className="size-3.5" />
                Save card
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }

  // Daily Study Prompt format
  return (
    <article className={cn('rounded-[24px] border p-5 space-y-3', surface)}>
      <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
        <span>{formatLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{thread.topic}</span>
        {thread.sourceNote && (
          <>
            <span aria-hidden="true">·</span>
            <span>{thread.sourceNote}</span>
          </>
        )}
      </div>
      <h3 className="text-[16px] font-semibold tracking-[-0.015em]">{thread.title}</h3>
      <p className={cn('text-[14.5px] leading-relaxed', isDark ? 'text-zinc-200' : 'text-zinc-800')}>
        {thread.prompt}
      </p>
      <p className={cn('text-[13px] leading-relaxed', muted)}>{thread.actionTip}</p>
      <div
        className={cn(
          'pt-3 border-t flex flex-wrap items-center gap-2',
          isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
        )}
      >
        <button
          type="button"
          onClick={() =>
            onDiscuss(thread.title, `${thread.prompt}\nHelp me do this in 2 minutes right now.`)
          }
          className={cn(
            'h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
            isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
          )}
        >
          <MessageCircle className="size-3.5" />
          Start prompt
        </button>
        <button
          type="button"
          onClick={() =>
            onSaveNote({
              kind: 'note',
              title: thread.title,
              topic: thread.topic,
              body: `${thread.prompt}\n\nTip: ${thread.actionTip}`,
              sourceLabel: 'Daily Study Prompt',
            })
          }
          className={cn(
            'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
            muted,
            isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
          )}
        >
          <BookmarkPlus className="size-3.5" />
          Save note
        </button>
      </div>
    </article>
  );
};
