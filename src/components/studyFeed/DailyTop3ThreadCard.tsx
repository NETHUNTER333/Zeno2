import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '@/lib/apiBase';
import { StudyFeedStore } from '@/lib/studyFeedStore';
import { cn } from '@/lib/utils';
import { Spinner } from '../ui/loader';

type GithubLang = 'all' | 'python' | 'typescript' | 'rust';
type Top3Kind = 'github' | 'hn' | 'producthunt' | 'lobsters' | 'tldr' | 'opensource-ai';

interface RawItem {
  id: string;
  kind: Top3Kind;
  sourceLabel: string;
  title: string;
  description: string;
  url: string;
  domain: string;
  publishedAt?: number;
  points?: number;
  commentsCount?: number;
  commentsUrl?: string;
}

type FormattedThread =
  | {
      kind: 'github';
      hook: string;
      techStack: string[];
      bestUseCase: string;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      weekendIdea: string;
    }
  | {
      kind: 'hn';
      tldr: string;
      whyItMatters: string;
    }
  | {
      kind: 'producthunt';
      plainEnglish: string;
      audienceAndPricing: string;
      verdict: string;
    }
  | {
      kind: 'bonus';
      tldr: string;
      whyItMatters: string;
    };

interface DailyTop3ThreadCardProps {
  isDark: boolean;
  onDiscuss?: (title: string, url: string, context: string) => void;
  onNotice?: (msg: string) => void;
}

const LANG_OPTIONS: Array<{ id: GithubLang; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'python', label: 'Python' },
  { id: 'typescript', label: 'TS' },
  { id: 'rust', label: 'Rust' },
];

function SourceMark({ kind, isDark }: { kind: Top3Kind; isDark: boolean }) {
  const box = cn(
    'size-7 rounded-lg inline-flex items-center justify-center shrink-0',
    isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
  );
  if (kind === 'github') {
    return (
      <span className={box} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="size-4 fill-current">
          <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.34-1.28-1.7-1.28-1.7-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.75 2.68 1.25 3.34.95.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.13v3.15c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
        </svg>
      </span>
    );
  }
  if (kind === 'hn') {
    return (
      <span className={cn('size-7 rounded-lg inline-flex items-center justify-center shrink-0 font-bold text-[12px] tracking-tight', isDark ? 'bg-orange-500 text-white' : 'bg-[#ff6600] text-white')} aria-hidden="true">
        Y
      </span>
    );
  }
  if (kind === 'producthunt') {
    return (
      <span className={cn('size-7 rounded-lg inline-flex items-center justify-center shrink-0 font-bold text-[12px]', isDark ? 'bg-rose-500 text-white' : 'bg-[#da552f] text-white')} aria-hidden="true">
        P
      </span>
    );
  }
  const short = kind === 'lobsters' ? 'L' : kind === 'tldr' ? 'T' : 'AI';
  return (
    <span className={cn('size-7 rounded-lg inline-flex items-center justify-center shrink-0 font-mono text-[11px] font-bold', isDark ? 'bg-white/[0.12] text-zinc-100' : 'bg-zinc-200 text-zinc-900')} aria-hidden="true">
      {short}
    </span>
  );
}

function renderRepoTitle(title: string, isDark: boolean) {
  const parts = title.split('/');
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return (
      <span>
        <span className={cn('font-medium', isDark ? 'text-zinc-400' : 'text-zinc-500')}>
          {parts[0].trim()} /{' '}
        </span>
        <span className="font-bold">{parts[1].trim()}</span>
      </span>
    );
  }
  return <span className="font-bold">{title}</span>;
}

export const DailyTop3ThreadCard: React.FC<DailyTop3ThreadCardProps> = ({
  isDark,
  onDiscuss,
  onNotice,
}) => {
  const [lang, setLang] = useState<GithubLang>('all');
  const [count, setCount] = useState<1 | 3>(1);
  const [primary, setPrimary] = useState<RawItem[]>([]);
  const [bonus, setBonus] = useState<RawItem[]>([]);
  const [formatted, setFormatted] = useState<Record<string, FormattedThread>>({});
  const [loading, setLoading] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [showBonus, setShowBonus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formatError, setFormatError] = useState<string | null>(null);

  const fetchTop3 = useCallback(
    async (targetLang: GithubLang, targetCount: 1 | 3, refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          `/api/daily-top3?lang=${encodeURIComponent(targetLang)}&count=${targetCount}${refresh ? '&refresh=1' : ''}`
        );
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setError(json?.error || 'Could not load Daily Top 3 feeds.');
          return;
        }
        setPrimary(Array.isArray(json.primary) ? json.primary : []);
        setBonus(Array.isArray(json.bonus) ? json.bonus : []);
        if (json.formatted && typeof json.formatted === 'object') {
          setFormatted((prev) => ({ ...prev, ...json.formatted }));
        }
      } catch {
        setError('Network error while loading Daily Top 3.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchTop3(lang, count, false);
  }, [lang, count, fetchTop3]);

  const handleFormatItems = useCallback(
    async (targets: RawItem[], silent = false) => {
      const unformatted = targets.filter((it) => !formatted[it.id]);
      if (unformatted.length === 0 || formatting) return;
      setFormatting(true);
      if (!silent) setFormatError(null);
      try {
        const res = await apiFetch('/api/daily-top3/format', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: unformatted.slice(0, 9).map((it) => ({
              id: it.id,
              kind: it.kind,
              title: it.title,
              description: it.description,
              url: it.url,
            })),
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          if (!silent) setFormatError(json?.error || 'Could not generate AI summaries right now.');
          return;
        }
        if (json?.formatted) {
          setFormatted((prev) => ({ ...prev, ...json.formatted }));
          if (!silent) onNotice?.('Updated AI thread summaries');
        }
        const errValues = json?.errors ? Object.values(json.errors).filter(Boolean) : [];
        if (errValues.length > 0 && !silent) {
          setFormatError(String(errValues[0]));
        }
      } catch {
        if (!silent) setFormatError('Network error while summarizing.');
      } finally {
        setFormatting(false);
      }
    },
    [formatted, formatting, onNotice]
  );

  const handleSave = (item: RawItem, fmt?: FormattedThread) => {
    let body = item.description || item.title;
    if (fmt?.kind === 'github') {
      body = `Hook: ${fmt.hook}\nStack: ${fmt.techStack.join(', ')} (${fmt.difficulty})\nUse Case: ${fmt.bestUseCase}\nWeekend Idea: ${fmt.weekendIdea}`;
    } else if (fmt?.kind === 'hn' || fmt?.kind === 'bonus') {
      body = `TL;DR: ${fmt.tldr}\nWhy It Matters: ${fmt.whyItMatters}`;
    } else if (fmt?.kind === 'producthunt') {
      body = `What it does: ${fmt.plainEnglish}\nWho & Pricing: ${fmt.audienceAndPricing}\nVerdict: ${fmt.verdict}`;
    }
    StudyFeedStore.saveNoteOrFlashcard({
      kind: 'note',
      title: item.title,
      topic: item.kind === 'github' ? 'Python' : item.kind === 'hn' ? 'Tech' : 'CurrentAffairs',
      body,
      sourceUrl: item.url,
      sourceLabel: item.sourceLabel,
    });
    onNotice?.(`Saved ${item.sourceLabel} to Notes`);
  };

  const outerSurface = isDark
    ? 'bg-[#111114] border-white/[0.09]'
    : 'bg-white border-black/[0.07] shadow-[0_1px_2px_rgba(0,0,0,0.03)]';
  const itemSurface = isDark
    ? 'bg-white/[0.03] border-white/[0.07] hover:border-white/[0.13]'
    : 'bg-zinc-50/80 border-black/[0.05] hover:border-black/[0.1]';
  const innerNoteSurface = isDark
    ? 'bg-[#0b0b0e] border-white/[0.08]'
    : 'bg-white border-black/[0.06]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const subtleBtn = isDark
    ? 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
    : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950';

  const visibleTargets = showBonus ? [...primary, ...bonus] : primary;
  const hasUnformatted = visibleTargets.some((it) => !formatted[it.id]);

  const renderCard = (item: RawItem, idx: number) => {
    const fmt = formatted[item.id];
    const hasMeta =
      typeof item.points === 'number' || typeof item.commentsCount === 'number';

    return (
      <article
        key={item.id}
        className={cn(
          'rounded-2xl border p-4 space-y-2.5 transition-colors duration-150',
          itemSurface
        )}
      >
        {/* Top Source Row */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <SourceMark kind={item.kind} isDark={isDark} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12px] leading-tight truncate">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {item.sourceLabel}
                </span>
                <span aria-hidden="true" className={muted}>·</span>
                <span className={cn('truncate', muted)}>{item.domain}</span>
              </div>
              {hasMeta && (
                <div className={cn('text-[11.5px] leading-tight mt-0.5 tabular-nums', muted)}>
                  {typeof item.points === 'number' && <span>{item.points} pts</span>}
                  {typeof item.points === 'number' && typeof item.commentsCount === 'number' && (
                    <span aria-hidden="true"> · </span>
                  )}
                  {typeof item.commentsCount === 'number' && (
                    <span>{item.commentsCount} comments</span>
                  )}
                </div>
              )}
            </div>
          </div>
          <span className={cn('text-[11.5px] font-mono tabular-nums shrink-0', muted)}>
            {String(idx + 1).padStart(2, '0')}
          </span>
        </div>

        {/* Title */}
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block text-[15.5px] leading-[1.35] tracking-[-0.015em] hover:underline pt-0.5"
        >
          {item.kind === 'github' ? renderRepoTitle(item.title, isDark) : <span className="font-bold">{item.title}</span>}
        </a>

        {/* AI Micro-Thread Breakdown */}
        {fmt?.kind === 'github' && (
          <div className={cn('rounded-xl border p-3.5 space-y-2 text-[13px] leading-[1.5]', innerNoteSurface)}>
            <p>{fmt.hook}</p>
            <div className={cn('text-[12.5px] space-y-0.5', muted)}>
              <div>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">Stack: </span>
                <span>{fmt.techStack.join(' · ') || 'See repo'}</span>
                <span aria-hidden="true"> · </span>
                <span>{fmt.difficulty} setup</span>
              </div>
              {fmt.bestUseCase && (
                <div>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">Best for: </span>
                  <span>{fmt.bestUseCase}</span>
                </div>
              )}
            </div>
            <div className={cn('pt-2 border-t text-[12.5px]', isDark ? 'border-white/[0.07]' : 'border-black/[0.06]')}>
              <span className="font-semibold">Try this: </span>
              <span className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>{fmt.weekendIdea}</span>
            </div>
          </div>
        )}

        {(fmt?.kind === 'hn' || fmt?.kind === 'bonus') && (
          <div className={cn('rounded-xl border p-3.5 space-y-2 text-[13px] leading-[1.5]', innerNoteSurface)}>
            <p>{fmt.tldr}</p>
            <div className={cn('pt-2 border-t text-[12.5px]', isDark ? 'border-white/[0.07]' : 'border-black/[0.06]')}>
              <span className="font-semibold">Why it matters: </span>
              <span className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>{fmt.whyItMatters}</span>
            </div>
          </div>
        )}

        {fmt?.kind === 'producthunt' && (
          <div className={cn('rounded-xl border p-3.5 space-y-2 text-[13px] leading-[1.5]', innerNoteSurface)}>
            <p>{fmt.plainEnglish}</p>
            <p className={cn('text-[12.5px]', muted)}>{fmt.audienceAndPricing}</p>
            <div className={cn('pt-2 border-t text-[12.5px]', isDark ? 'border-white/[0.07]' : 'border-black/[0.06]')}>
              <span className="font-semibold">Verdict: </span>
              <span className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>{fmt.verdict}</span>
            </div>
          </div>
        )}

        {/* Clean fallback description (zero raw RSS garbage!) */}
        {!fmt && item.description && (
          <p className={cn('text-[13.5px] leading-[1.5] line-clamp-2', isDark ? 'text-zinc-300' : 'text-zinc-600')}>
            {item.description}
          </p>
        )}

        {/* Compact Single-Row Actions */}
        <div
          className={cn(
            'pt-2 mt-1 border-t flex items-center justify-between gap-2',
            isDark ? 'border-white/[0.06]' : 'border-black/[0.05]'
          )}
        >
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              onClick={() => handleSave(item, fmt)}
              className={cn(
                'h-8 px-2.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                subtleBtn
              )}
            >
              <BookmarkPlus className="size-3.5" />
              <span>Save</span>
            </button>
            {onDiscuss && (
              <button
                type="button"
                onClick={() =>
                  onDiscuss(
                    item.title,
                    item.url,
                    fmt?.kind === 'github'
                      ? `${fmt.hook} ${fmt.weekendIdea}`
                      : fmt?.kind === 'hn' || fmt?.kind === 'bonus'
                        ? `${fmt.tldr} ${fmt.whyItMatters}`
                        : fmt?.kind === 'producthunt'
                          ? `${fmt.plainEnglish} ${fmt.verdict}`
                          : item.description || item.title
                  )
                }
                className={cn(
                  'h-8 px-2.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  subtleBtn
                )}
              >
                <MessageCircle className="size-3.5" />
                <span>Discuss</span>
              </button>
            )}
            {item.commentsUrl && (
              <a
                href={item.commentsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  'h-8 px-2.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap',
                  subtleBtn
                )}
              >
                <MessageSquare className="size-3.5" />
                <span>Thread</span>
              </a>
            )}
          </div>

          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${item.title}`}
            className={cn(
              'h-8 px-2.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap',
              subtleBtn
            )}
          >
            <span>Open</span>
            <ArrowUpRight className="size-3.5" />
          </a>
        </div>
      </article>
    );
  };

  return (
    <section className={cn('rounded-[24px] border p-4 sm:p-5 space-y-3.5', outerSurface)}>
      {/* Compact Header Row */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold tracking-[-0.025em] whitespace-nowrap">
          {count === 1 ? 'Daily Top 3' : 'Daily Top 9'}
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={cn(
              'flex items-center gap-0.5 p-0.5 rounded-lg',
              isDark ? 'bg-white/[0.06]' : 'bg-zinc-100'
            )}
            role="group"
            aria-label="Items per source"
          >
            {([1, 3] as const).map((n) => {
              const active = count === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11.5px] font-semibold tabular-nums cursor-pointer transition-colors whitespace-nowrap',
                    active
                      ? isDark
                        ? 'bg-zinc-950 text-white'
                        : 'bg-white text-zinc-950 shadow-sm'
                      : muted
                  )}
                >
                  Top {n}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void fetchTop3(lang, count, true)}
            disabled={loading}
            aria-label="Refresh Daily Top 3"
            className={cn(
              'size-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50 shrink-0',
              isDark ? 'border-white/[0.12] hover:bg-white/[0.08]' : 'border-black/[0.09] hover:bg-zinc-100'
            )}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Subtle GitHub Language Tabs */}
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-black/[0.05] dark:border-white/[0.06]">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar" role="group" aria-label="GitHub language filter">
          {LANG_OPTIONS.map((opt) => {
            const active = lang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[12px] cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  active
                    ? isDark
                      ? 'bg-white/[0.12] text-white font-semibold'
                      : 'bg-zinc-900/[0.08] text-zinc-950 font-semibold'
                    : cn(muted, 'font-medium hover:text-zinc-900 dark:hover:text-zinc-100')
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleFormatItems(visibleTargets, false)}
          disabled={formatting || !hasUnformatted || primary.length === 0}
          className={cn(
            'shrink-0 h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap',
            isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
          )}
        >
          {formatting ? <Spinner size="sm" /> : <Sparkles className="size-3" />}
          <span>{formatting ? 'Summarizing' : hasUnformatted ? 'AI Thread' : 'Ready'}</span>
        </button>
      </div>

      {/* Content Cards */}
      {error && primary.length === 0 ? (
        <p className={cn('text-[13px] py-3 text-center', muted)}>{error}</p>
      ) : loading && primary.length === 0 ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={cn(
                'h-28 rounded-2xl border animate-pulse',
                isDark ? 'bg-white/[0.03] border-white/[0.06]' : 'bg-zinc-50 border-black/[0.04]'
              )}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {primary.map((item, idx) => renderCard(item, idx))}

          {showBonus && bonus.length > 0 && (
            <div className="pt-2 space-y-2.5">
              <div className={cn('text-[11.5px] font-semibold px-1', muted)}>
                More Dev &amp; AI Signals
              </div>
              {bonus.map((item, idx) => renderCard(item, primary.length + idx))}
            </div>
          )}
        </div>
      )}

      {formatError && (
        <p className={cn('text-[12px] px-1', isDark ? 'text-amber-300' : 'text-amber-700')}>
          {formatError}
        </p>
      )}

      {bonus.length > 0 && (
        <button
          type="button"
          onClick={() => setShowBonus((v) => !v)}
          className={cn(
            'w-full h-9 rounded-xl border text-[12px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors',
            isDark
              ? 'border-white/[0.08] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
              : 'border-black/[0.06] text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'
          )}
        >
          {showBonus ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          <span>{showBonus ? 'Hide Lobsters, TLDR & AI' : 'Show Lobsters, TLDR & AI'}</span>
        </button>
      )}
    </section>
  );
};
