import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Heart,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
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
  const base = 'size-8 rounded-full inline-flex items-center justify-center shrink-0 font-toon';
  if (kind === 'github') {
    return (
      <span
        className={cn(base, isDark ? 'bg-violet-400 text-zinc-950' : 'bg-violet-600 text-white')}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="size-4 fill-current">
          <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.34-1.28-1.7-1.28-1.7-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.75 2.68 1.25 3.34.95.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.13v3.15c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
        </svg>
      </span>
    );
  }
  if (kind === 'hn') {
    return (
      <span
        className={cn(base, 'font-bold text-[12.5px] tracking-tight text-white bg-[#ff6b35]')}
        aria-hidden="true"
      >
        Y
      </span>
    );
  }
  if (kind === 'producthunt') {
    return (
      <span
        className={cn(base, 'font-bold text-[12.5px] text-white bg-[#f43f5e]')}
        aria-hidden="true"
      >
        P
      </span>
    );
  }
  const short = kind === 'lobsters' ? 'L' : kind === 'tldr' ? 'T' : 'AI';
  return (
    <span
      className={cn(
        base,
        'text-[10.5px] font-bold',
        isDark ? 'bg-emerald-400/20 text-emerald-300' : 'bg-emerald-100 text-emerald-700'
      )}
      aria-hidden="true"
    >
      {short}
    </span>
  );
}

function sourceLabelAccent(kind: Top3Kind, isDark: boolean): string {
  switch (kind) {
    case 'github':
      return isDark ? 'text-violet-300' : 'text-violet-700';
    case 'hn':
      return isDark ? 'text-orange-300' : 'text-orange-600';
    case 'producthunt':
      return isDark ? 'text-rose-300' : 'text-rose-600';
    case 'lobsters':
      return isDark ? 'text-amber-300' : 'text-amber-700';
    case 'tldr':
      return isDark ? 'text-sky-300' : 'text-sky-700';
    default:
      return isDark ? 'text-emerald-300' : 'text-emerald-700';
  }
}

function renderRepoTitle(title: string, isDark: boolean) {
  const parts = title.split('/');
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return (
      <span>
        <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>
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
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());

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
    setSavedIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    StudyFeedStore.saveNoteOrFlashcard({
      kind: 'note',
      title: item.title,
      topic: item.kind === 'github' ? 'Python' : item.kind === 'hn' ? 'Tech' : 'CurrentAffairs',
      body,
      sourceUrl: item.url,
      sourceLabel: item.sourceLabel,
    });
    onNotice?.(`Saved ${item.sourceLabel}`);
  };

  const handleShare = async (item: RawItem) => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: item.title, url: item.url });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard?.writeText(item.url);
      onNotice?.('Link copied');
    } catch {
      window.open(item.url, '_blank', 'noopener,noreferrer');
    }
  };

  const divider = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-[#8e8e93]' : 'text-[#737373]';
  const iconBtn = isDark
    ? 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.08]'
    : 'text-[#52525b] hover:text-black hover:bg-black/[0.05]';

  const visibleTargets = showBonus ? [...primary, ...bonus] : primary;
  const hasUnformatted = visibleTargets.some((it) => !formatted[it.id]);

  const renderPost = (item: RawItem, idx: number) => {
    const fmt = formatted[item.id];
    const liked = likedIds.has(item.id);
    const saved = savedIds.has(item.id);
    const pts = (item.points || 0) + (liked ? 1 : 0);

    return (
      <article
        key={item.id}
        className={cn(
          'flex gap-2.5 px-3.5 py-2.5 border-b transition-colors font-threads',
          divider,
          isDark ? 'hover:bg-white/[0.018]' : 'hover:bg-black/[0.012]'
        )}
      >
        {/* Left Avatar + signature Threads connector spine */}
        <div className="flex flex-col items-center shrink-0 pt-0.5">
          <SourceMark kind={item.kind} isDark={isDark} />
          {fmt && (
            <>
              <span
                className={cn(
                  'w-[2px] flex-1 my-1 rounded-full min-h-[16px]',
                  isDark ? 'bg-white/[0.16]' : 'bg-black/[0.12]'
                )}
                aria-hidden="true"
              />
              <span
                className={cn(
                  'size-4.5 rounded-full inline-flex items-center justify-center shrink-0',
                  isDark ? 'bg-violet-400/20 text-violet-300' : 'bg-violet-100 text-violet-700'
                )}
                aria-hidden="true"
              >
                <Sparkles className="size-2.5" />
              </span>
            </>
          )}
        </div>

        {/* Right Post Column */}
        <div className="flex-1 min-w-0">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] leading-tight">
              <span
                className={cn(
                  'font-extrabold truncate tracking-[-0.01em]',
                  sourceLabelAccent(item.kind, isDark)
                )}
              >
                {item.sourceLabel}
              </span>
              <span className={cn('text-[10.5px] font-semibold tabular-nums shrink-0', muted)}>
                #{idx + 1}
              </span>
            </div>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${item.title}`}
              className={cn('size-6 rounded-full flex items-center justify-center shrink-0 transition-colors', iconBtn)}
            >
              <ArrowUpRight className="size-3.5" strokeWidth={2} />
            </a>
          </div>

          {/* Post Headline / Title */}
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'mt-0.5 block text-[13px] leading-[1.34] tracking-[-0.005em] hover:underline',
              isDark ? 'text-[#f3f5f7]' : 'text-[#111827]'
            )}
          >
            {item.kind === 'github' ? renderRepoTitle(item.title, isDark) : <span className="font-bold">{item.title}</span>}
          </a>

          {!fmt && item.description && (
            <p className={cn('mt-0.5 text-[11.5px] leading-[1.38] line-clamp-2', muted)}>
              {item.description}
            </p>
          )}

          {!fmt && (
            <div className={cn('mt-1 text-[10.5px] font-medium truncate', muted)}>
              {item.domain}
              {typeof item.points === 'number' ? ` · ${item.points} pts` : ''}
              {typeof item.commentsCount === 'number' ? ` · ${item.commentsCount} comments` : ''}
            </div>
          )}

          {/* Action Row (Meta Threads style icons) */}
          <div className="mt-1.5 -ml-1.5 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() =>
                setLikedIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(item.id)) next.delete(item.id);
                  else next.add(item.id);
                  return next;
                })
              }
              aria-label={liked ? 'Unlike' : 'Like'}
              className={cn(
                'h-7 px-1.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold tabular-nums cursor-pointer transition-colors',
                liked ? 'text-[#ff3040]' : iconBtn
              )}
            >
              <Heart className={cn('size-[15px]', liked && 'fill-[#ff3040]')} strokeWidth={1.9} />
              {pts > 0 && <span>{pts}</span>}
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
                aria-label="Discuss"
                className={cn(
                  'h-7 px-1.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold tabular-nums cursor-pointer transition-colors',
                  iconBtn
                )}
              >
                <MessageCircle className="size-[15px]" strokeWidth={1.9} />
                {typeof item.commentsCount === 'number' && item.commentsCount > 0 && (
                  <span>{item.commentsCount}</span>
                )}
              </button>
            )}

            {item.commentsUrl && (
              <a
                href={item.commentsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open thread"
                title="Open original thread"
                className={cn(
                  'h-7 px-1.5 rounded-full inline-flex items-center justify-center transition-colors',
                  iconBtn
                )}
              >
                <MessageSquare className="size-[14.5px]" strokeWidth={1.9} />
              </a>
            )}

            <button
              type="button"
              onClick={() => handleSave(item, fmt)}
              aria-label="Save"
              title="Save"
              className={cn(
                'h-7 px-1.5 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors',
                saved ? (isDark ? 'text-sky-300' : 'text-sky-600') : iconBtn
              )}
            >
              <Bookmark className={cn('size-[15px]', saved && 'fill-current')} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => void handleShare(item)}
              aria-label="Share"
              title="Share"
              className={cn(
                'h-7 px-1.5 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors',
                iconBtn
              )}
            >
              <Send className="size-[14.5px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Connected AI Thread Breakdown Reply */}
          {fmt?.kind === 'github' && (
            <div className="mt-1.5 space-y-0.5 text-[12px] leading-[1.4]">
              <p className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>{fmt.hook}</p>
              <p className={cn('text-[11px]', muted)}>
                {fmt.techStack.join(' · ') || 'See repo'} · {fmt.difficulty} setup
                {fmt.bestUseCase ? ` · ${fmt.bestUseCase}` : ''}
              </p>
              <p className={cn('text-[11px] font-semibold', isDark ? 'text-emerald-300/90' : 'text-emerald-700')}>
                Try: {fmt.weekendIdea}
              </p>
            </div>
          )}

          {(fmt?.kind === 'hn' || fmt?.kind === 'bonus') && (
            <div className="mt-1.5 space-y-0.5 text-[12px] leading-[1.4]">
              <p className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>{fmt.tldr}</p>
              <p className={cn('text-[11px]', muted)}>Why it matters: {fmt.whyItMatters}</p>
            </div>
          )}

          {fmt?.kind === 'producthunt' && (
            <div className="mt-1.5 space-y-0.5 text-[12px] leading-[1.4]">
              <p className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>{fmt.plainEnglish}</p>
              <p className={cn('text-[11px]', muted)}>
                {fmt.audienceAndPricing} · {fmt.verdict}
              </p>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="font-threads">
      {/* Compact two-part responsive header so nothing clips on narrow phones */}
      <div className={cn('flex flex-col gap-1.5 px-3.5 py-2 border-b', divider)}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-toon text-[14px] font-semibold tracking-[-0.01em] whitespace-nowrap">
            <span className={isDark ? 'text-orange-300' : 'text-orange-500'}>Daily</span>{' '}
            <span>{count === 1 ? 'Top 3' : 'Top 9'}</span>
          </h2>

          <div className="flex items-center gap-1 shrink-0">
            <div
              className={cn(
                'flex items-center gap-0.5 p-0.5 rounded-full',
                isDark ? 'bg-white/[0.08]' : 'bg-black/[0.06]'
              )}
              role="group"
              aria-label="Items per source"
            >
              {([1, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={cn(
                    'px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums cursor-pointer transition-colors',
                    count === n
                      ? isDark
                        ? 'bg-zinc-950 text-sky-300'
                        : 'bg-white text-sky-600 shadow-xs'
                      : muted
                  )}
                >
                  {n === 1 ? 'Top 1' : 'Top 3'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleFormatItems(visibleTargets, false)}
              disabled={formatting || !hasUnformatted || primary.length === 0}
              className={cn(
                'h-6.5 px-2.5 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-45 whitespace-nowrap',
                isDark
                  ? 'bg-violet-400 text-zinc-950 hover:bg-violet-300'
                  : 'bg-violet-600 text-white hover:bg-violet-700'
              )}
            >
              {formatting ? <Spinner size="sm" /> : <Sparkles className="size-2.5" />}
              <span>{formatting ? '…' : hasUnformatted ? 'AI' : 'Done'}</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchTop3(lang, count, true)}
              disabled={loading}
              aria-label="Refresh Daily Top 3"
              className={cn('size-6.5 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50', iconBtn)}
            >
              <RefreshCw className={cn('size-3', loading && 'animate-spin')} />
            </button>
          </div>
        </div>

        <div
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
          role="group"
          aria-label="GitHub language filter"
        >
          {LANG_OPTIONS.map((opt) => {
            const active = lang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                className={cn(
                  'px-2 py-0.5 rounded-full text-[10.5px] cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  active
                    ? isDark
                      ? 'bg-sky-400/20 text-sky-300 font-bold'
                      : 'bg-sky-100 text-sky-700 font-bold'
                    : cn(muted, 'font-semibold hover:text-zinc-900 dark:hover:text-white')
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Posts stream */}
      {error && primary.length === 0 ? (
        <div className={cn('flex items-center justify-center gap-2 py-3 px-4 border-b text-[11.5px] font-medium', divider, muted)}>
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchTop3(lang, count, true)}
            className={cn('font-bold underline underline-offset-2 cursor-pointer', isDark ? 'text-sky-300' : 'text-sky-600')}
          >
            Retry
          </button>
        </div>
      ) : loading && primary.length === 0 ? (
        <div>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn('flex gap-2.5 px-3.5 py-2.5 border-b animate-pulse', divider)}>
              <div className={cn('size-8 rounded-full shrink-0', isDark ? 'bg-white/[0.09]' : 'bg-zinc-200')} />
              <div className="flex-1 space-y-1.5 pt-0.5">
                <div className={cn('h-2.5 w-24 rounded-full', isDark ? 'bg-white/[0.08]' : 'bg-zinc-200')} />
                <div className={cn('h-3 w-4/5 rounded-full', isDark ? 'bg-white/[0.07]' : 'bg-zinc-200')} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div>
          {primary.map((item, idx) => renderPost(item, idx))}
          {showBonus && bonus.map((item, idx) => renderPost(item, primary.length + idx))}
        </div>
      )}

      {formatError && (
        <p className={cn('text-[11px] font-medium px-3.5 py-1.5 border-b', divider, isDark ? 'text-amber-300' : 'text-amber-700')}>
          {formatError}
        </p>
      )}

      {bonus.length > 0 && (
        <button
          type="button"
          onClick={() => setShowBonus((v) => !v)}
          className={cn(
            'w-full h-8.5 border-b text-[11.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors',
            divider,
            isDark ? 'text-emerald-300/90 hover:bg-white/[0.03]' : 'text-emerald-700 hover:bg-black/[0.02]'
          )}
        >
          {showBonus ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          <span>{showBonus ? 'Hide more signals' : 'Show Lobsters, TLDR & AI'}</span>
        </button>
      )}
    </section>
  );
};
