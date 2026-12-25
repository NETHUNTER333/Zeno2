import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  Check,
  Clock,
  Download,
  MessageCircle,
  Sparkles,
  Type,
} from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '@/lib/apiBase';
import type { ThreadEntry } from '@/lib/distillThreadsStore';
import { getAuthHeaders } from '@/lib/firebase';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';
import type { ThreadVideoInfo } from '@/lib/videoEmbeds';
import { MathMarkdown } from './MathMarkdown';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { Spinner, Thinking } from './ui/loader';

export interface ThreadsReaderTarget {
  kind: 'discover' | 'bookmark' | 'entry';
  id: string;
  title: string;
  url?: string;
  domain?: string;
  platform?: string;
  platformLabel?: string;
  topic?: string;
  author?: string;
  publishedAt?: number | string;
  snippet?: string;
  summary?: string;
  imageUrl?: string;
  video?: ThreadVideoInfo;
  entry?: ThreadEntry;
}

interface ExtractedArticle {
  title?: string;
  domain?: string;
  siteName?: string;
  author?: string;
  publishedTime?: string;
  readingMinutes?: number;
  description?: string;
  excerpt?: string;
  articleMarkdown?: string;
  image?: string;
  summary?: string;
  video?: ThreadVideoInfo;
  warning?: string;
}

interface ThreadsReaderViewProps {
  target: ThreadsReaderTarget;
  isDark: boolean;
  isBookmarked?: boolean;
  selectedModel?: string;
  onClose: () => void;
  onBookmark: () => void;
  onDiscuss: (customQuestion?: string) => void;
  onReplyEntry?: (entry: ThreadEntry, text: string) => Promise<void>;
  onNotice?: (msg: string) => void;
}

function formatReaderDate(val?: number | string): string {
  if (!val) return '';
  try {
    const d = typeof val === 'number' ? new Date(val) : new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

function triggerDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ThreadsReaderView: React.FC<ThreadsReaderViewProps> = ({
  target,
  isDark,
  isBookmarked = false,
  selectedModel,
  onClose,
  onBookmark,
  onDiscuss,
  onReplyEntry,
  onNotice,
}) => {
  const [article, setArticle] = useState<ExtractedArticle | null>(null);
  const [loadingArticle, setLoadingArticle] = useState<boolean>(Boolean(target.url));
  const [aiBrief, setAiBrief] = useState<string>(target.summary || target.entry?.link?.summary || '');
  const [distilling, setDistilling] = useState(false);
  const [fontMode, setFontMode] = useState<'sans' | 'serif'>('sans');
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [followUpText, setFollowUpText] = useState('');
  const [followUpBusy, setFollowUpBusy] = useState(false);

  // Close with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Fetch full readable article content immediately on mount when URL exists
  useEffect(() => {
    setHeroImgFailed(false);
    setAiBrief(target.summary || target.entry?.link?.summary || '');
    if (!target.url) {
      setArticle(null);
      setLoadingArticle(false);
      return;
    }

    let cancelled = false;
    setLoadingArticle(true);
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: target.url,
            skipSummary: true,
            selectedModel,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!cancelled && json?.ok) {
          setArticle({
            title: json.title,
            domain: json.domain,
            siteName: json.siteName,
            author: json.author,
            publishedTime: json.publishedTime,
            readingMinutes: json.readingMinutes,
            description: json.description,
            excerpt: json.excerpt,
            articleMarkdown: json.articleMarkdown,
            image: json.image,
            video: json.video,
            warning: json.warning,
          });
        }
      } catch {
        // Keep snippet fallback cleanly
      } finally {
        if (!cancelled) setLoadingArticle(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [target.id, target.url, target.summary, target.entry?.link?.summary, selectedModel]);

  const handleDistillBrief = async () => {
    if (distilling) return;
    setDistilling(true);
    try {
      const headers = await getAuthHeaders();
      if (target.url) {
        const res = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: target.url,
            skipSummary: false,
            selectedModel,
          }),
        });
        const json = await res.json().catch(() => null);
        if (json?.ok && json.summary) {
          setAiBrief(String(json.summary));
          onNotice?.('Distilled key takeaways');
          return;
        }
      }
      const res = await apiFetch('/api/threads/respond', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName: 'Archimedes',
          agentArchetype: 'Reading Synthesizer',
          engagementStyle: 'invoked',
          listName: 'Reading',
          userMessage: `Give a crisp 3-bullet executive brief of "${resolvedTitle}"${
            target.url ? ` (${target.url})` : ''
          }.\nContext: ${(article?.articleMarkdown || target.snippet || target.entry?.text || '').slice(0, 3200)}`,
          selectedModel,
        }),
      });
      const json = await res.json().catch(() => null);
      if (json?.ok && json.reply) {
        setAiBrief(String(json.reply));
        onNotice?.('Distilled key takeaways');
      }
    } catch {
      onNotice?.('Could not generate brief right now');
    } finally {
      setDistilling(false);
    }
  };

  const handleSendFollowUp = async () => {
    const q = followUpText.trim();
    if (!q || followUpBusy) return;
    if (target.entry && onReplyEntry) {
      setFollowUpBusy(true);
      try {
        await onReplyEntry(target.entry, q);
        setFollowUpText('');
      } finally {
        setFollowUpBusy(false);
      }
      return;
    }
    setFollowUpText('');
    onDiscuss(q);
  };

  const resolvedTitle =
    (article?.title && article.title !== article.domain ? article.title : '') ||
    target.title;
  const resolvedDomain = article?.domain || target.domain || '';
  const resolvedSource =
    target.platformLabel || article?.siteName || resolvedDomain || 'Threads';
  const resolvedAuthor = article?.author || target.author || '';
  const resolvedDate = formatReaderDate(article?.publishedTime || target.publishedAt);
  const resolvedHero = article?.image || target.imageUrl || '';
  const resolvedVideo = article?.video || target.video;
  const resolvedBody = article?.articleMarkdown || target.snippet || '';
  const readTime = article?.readingMinutes || Math.max(1, Math.round((resolvedBody.split(/\s+/).length || 80) / 220));

  const pageBg = isDark ? 'bg-[#09090b] text-zinc-100' : 'bg-[#ffffff] text-zinc-950';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const surfaceCard = isDark
    ? 'bg-[#121216] border-white/[0.09]'
    : 'bg-zinc-50/90 border-black/[0.08]';
  const borderCol = isDark ? 'border-white/[0.08]' : 'border-black/[0.07]';

  const proseScaleClass =
    fontSize === 'sm'
      ? 'text-[14.5px] leading-[1.72]'
      : fontSize === 'lg'
        ? 'text-[18px] sm:text-[18.5px] leading-[1.82]'
        : 'text-[16px] leading-[1.76]';

  const handleDownloadMd = () => {
    const slug =
      resolvedTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'article';
    const md = [
      `# ${resolvedTitle}`,
      '',
      `- **Source**: ${resolvedSource}${resolvedDomain ? ` (${resolvedDomain})` : ''}`,
      resolvedAuthor ? `- **Author**: ${resolvedAuthor}` : '',
      target.url ? `- **URL**: ${target.url}` : '',
      resolvedDate ? `- **Published**: ${resolvedDate}` : '',
      '',
      aiBrief ? `## Key Takeaways\n\n${aiBrief}\n` : '',
      resolvedBody ? `## Article\n\n${resolvedBody}\n` : '',
    ]
      .filter(Boolean)
      .join('\n');
    triggerDownload(`${slug}.md`, md);
    onNotice?.('Saved article as Markdown');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.14 } }}
      className={cn('fixed inset-0 z-50 flex flex-col overflow-hidden', pageBg)}
    >
      {/* Floating Minimal Reader Header */}
      <header
        className={cn(
          'shrink-0 h-14 px-3 sm:px-6 border-b flex items-center justify-between gap-2 backdrop-blur-2xl',
          borderCol,
          isDark ? 'bg-[#09090b]/90' : 'bg-white/92'
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'inline-flex items-center gap-1.5 h-8.5 px-3 rounded-full border text-[12.5px] font-semibold cursor-pointer transition-colors active:scale-[0.97]',
              isDark
                ? 'bg-white/[0.06] border-white/[0.1] text-zinc-100 hover:bg-white/[0.12]'
                : 'bg-zinc-100 border-black/[0.07] text-zinc-900 hover:bg-zinc-200/80'
            )}
          >
            <ArrowLeft className="size-3.5" strokeWidth={2.2} />
            <span>Back</span>
          </button>

          <div className={cn('hidden sm:flex items-center gap-1.5 text-[12px] font-semibold truncate', muted)}>
            <span className="truncate">{resolvedSource}</span>
            {resolvedDomain && resolvedDomain !== resolvedSource && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{resolvedDomain}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Sans / Serif & Size Cycle */}
          <button
            type="button"
            onClick={() => setFontMode((m) => (m === 'sans' ? 'serif' : 'sans'))}
            className={cn(
              'h-8 px-2.5 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors',
              borderCol,
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title="Switch font (Sans / Serif)"
          >
            <Type className="size-3.5" strokeWidth={2} />
            <span>{fontMode === 'serif' ? 'Serif' : 'Sans'}</span>
          </button>

          <button
            type="button"
            onClick={() => setFontSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'))}
            className={cn(
              'h-8 px-2.5 rounded-full border text-[11.5px] font-semibold cursor-pointer transition-colors uppercase',
              borderCol,
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title="Cycle text size"
          >
            {fontSize}
          </button>

          <button
            type="button"
            onClick={onBookmark}
            className={cn(
              'size-8 rounded-full border flex items-center justify-center cursor-pointer transition-colors',
              isBookmarked
                ? isDark
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-zinc-950 text-white border-zinc-950'
                : cn(borderCol, isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100')
            )}
            title={isBookmarked ? 'Bookmarked' : 'Bookmark'}
            aria-label="Bookmark"
          >
            {isBookmarked ? <Check className="size-3.5" strokeWidth={2.3} /> : <Bookmark className="size-3.5" strokeWidth={2} />}
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className={cn(
              'size-8 rounded-full border flex items-center justify-center cursor-pointer transition-colors',
              borderCol,
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title="Download Markdown"
            aria-label="Download Markdown"
          >
            <Download className="size-3.5" strokeWidth={2} />
          </button>

          {target.url && (
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'size-8 rounded-full border flex items-center justify-center transition-colors',
                borderCol,
                isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
              )}
              title="Open original page"
              aria-label="Open original page"
            >
              <ArrowUpRight className="size-3.5" strokeWidth={2.1} />
            </a>
          )}
        </div>
      </header>

      {/* Scrollable Editorial Article Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <article
          className={cn(
            'max-w-[720px] mx-auto px-5 sm:px-8 pt-7 sm:pt-10 pb-28 space-y-6',
            fontMode === 'serif' ? 'font-serif' : 'font-sans'
          )}
        >
          {/* Meta Eyebrow */}
          <div className={cn('flex flex-wrap items-center gap-2 text-[12px] font-semibold font-sans', muted)}>
            <span
              className={cn(
                'px-2.5 py-0.5 rounded-full border text-[11px] font-bold',
                isDark ? 'bg-white/[0.06] border-white/[0.1] text-zinc-200' : 'bg-zinc-100 border-black/[0.06] text-zinc-800'
              )}
            >
              {resolvedSource}
            </span>
            {target.topic && (
              <>
                <span aria-hidden="true">·</span>
                <span>{target.topic}</span>
              </>
            )}
            {resolvedAuthor && (
              <>
                <span aria-hidden="true">·</span>
                <span>{resolvedAuthor}</span>
              </>
            )}
            {resolvedDate && (
              <>
                <span aria-hidden="true">·</span>
                <span>{resolvedDate}</span>
              </>
            )}
            <span className="inline-flex items-center gap-1 ml-auto tabular-nums">
              <Clock className="size-3" strokeWidth={2.1} />
              {readTime} min read
            </span>
          </div>

          {/* Headline */}
          <h1
            className={cn(
              'text-[25px] sm:text-[33px] font-bold tracking-[-0.028em] leading-[1.18]',
              isDark ? 'text-white' : 'text-zinc-950'
            )}
          >
            {resolvedTitle}
          </h1>

          {/* Description / Subtitle Lead (only if distinct from body) */}
          {article?.description &&
            article.description.length > 35 &&
            !resolvedBody.startsWith(article.description.slice(0, 60)) && (
              <p className={cn('text-[16.5px] leading-[1.55] font-medium font-sans', muted)}>
                {article.description}
              </p>
            )}

          {/* Action Strip: Distill & Discuss */}
          <div className="flex flex-wrap items-center gap-2 font-sans pt-0.5">
            <button
              type="button"
              onClick={() => void handleDistillBrief()}
              disabled={distilling}
              className={cn(
                'inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-[12px] font-bold cursor-pointer transition-all active:scale-[0.97] disabled:opacity-60',
                isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
              )}
            >
              {distilling ? <Spinner size="sm" /> : <Sparkles className="size-3.5" strokeWidth={2.1} />}
              <span>{aiBrief ? 'Refresh AI Brief' : 'AI Key Takeaways'}</span>
            </button>

            <button
              type="button"
              onClick={() => onDiscuss()}
              className={cn(
                'inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full border text-[12px] font-bold cursor-pointer transition-colors',
                borderCol,
                isDark ? 'bg-white/[0.04] text-zinc-100 hover:bg-white/[0.09]' : 'bg-white text-zinc-900 hover:bg-zinc-100'
              )}
            >
              <MessageCircle className="size-3.5" strokeWidth={2.1} />
              <span>Discuss in Threads</span>
            </button>
          </div>

          {/* Embedded Video OR Hero Image (automatically hidden if hotlink fails) */}
          {resolvedVideo && target.url ? (
            <div className="font-sans">
              <ThreadVideoPlayer
                url={target.url}
                title={resolvedTitle}
                thumbnailUrl={resolvedHero || undefined}
                video={resolvedVideo}
                isDark={isDark}
                autoExpand
                onDiscuss={() => onDiscuss()}
                onBookmark={onBookmark}
              />
            </div>
          ) : (
            resolvedHero &&
            !heroImgFailed && (
              <div className="overflow-hidden rounded-[24px] border border-black/[0.06] dark:border-white/[0.08] max-h-[380px]">
                <img
                  src={resolvedHero}
                  alt=""
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) {
                      setHeroImgFailed(true);
                    }
                  }}
                  onError={() => setHeroImgFailed(true)}
                  className="w-full max-h-[380px] object-cover"
                />
              </div>
            )
          )}

          {/* On-demand AI Key Takeaways Card */}
          {(distilling || aiBrief) && (
            <div className={cn('rounded-[24px] border p-4 sm:p-5 space-y-2 font-sans', surfaceCard)}>
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.04em]">
                <Sparkles className="size-3.5 opacity-80" strokeWidth={2.2} />
                <span>AI Key Takeaways</span>
              </div>
              {distilling ? (
                <Thinking
                  size="sm"
                  isDark={isDark}
                  words={['Reading full text', 'Synthesizing key points', 'Formatting takeaways']}
                />
              ) : (
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <MathMarkdown content={aiBrief} isDark={isDark} />
                </div>
              )}
            </div>
          )}

          {/* User note block when opened from Following / Lists */}
          {target.entry && target.entry.text && target.entry.text !== resolvedTitle && (
            <div className={cn('rounded-[22px] border p-4 space-y-1.5 font-sans', surfaceCard)}>
              <div className={cn('text-[11px] font-bold uppercase tracking-[0.04em]', muted)}>Your Note</div>
              <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap">{target.entry.text}</p>
            </div>
          )}

          {/* Full Extracted Article Prose */}
          <div className={cn('pt-2 border-t', borderCol)}>
            {loadingArticle ? (
              <div className="space-y-4 py-3 font-sans">
                <Thinking
                  size="sm"
                  isDark={isDark}
                  words={['Loading full article', 'Cleaning layout', 'Preparing reader view']}
                />
                {target.snippet && (
                  <p className={cn(proseScaleClass, 'font-normal opacity-80')}>{target.snippet}</p>
                )}
                <div className="space-y-2.5 animate-pulse pt-2">
                  <div className={cn('h-3.5 w-full rounded-full', isDark ? 'bg-white/[0.07]' : 'bg-zinc-200')} />
                  <div className={cn('h-3.5 w-11/12 rounded-full', isDark ? 'bg-white/[0.06]' : 'bg-zinc-200/80')} />
                  <div className={cn('h-3.5 w-4/5 rounded-full', isDark ? 'bg-white/[0.05]' : 'bg-zinc-200/60')} />
                </div>
              </div>
            ) : resolvedBody ? (
              <div
                className={cn(
                  'reader-prose prose max-w-none dark:prose-invert prose-headings:tracking-[-0.02em] prose-a:underline prose-blockquote:border-l-2 prose-blockquote:pl-4',
                  proseScaleClass
                )}
              >
                <MathMarkdown content={resolvedBody} isDark={isDark} />
              </div>
            ) : (
              <div className={cn('rounded-[22px] border p-5 space-y-2 font-sans', surfaceCard)}>
                <p className="text-[14px] font-semibold">
                  {article?.warning || 'Only headline preview is available from this publisher.'}
                </p>
                {target.url && (
                  <a
                    href={target.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12.5px] font-bold underline',
                      isDark ? 'text-white' : 'text-zinc-950'
                    )}
                  >
                    <span>Read full piece on {resolvedDomain || resolvedSource}</span>
                    <ArrowUpRight className="size-3.5" />
                  </a>
                )}
              </div>
            )}

            {article?.warning && resolvedBody && (
              <p className={cn('mt-4 text-[12px] font-sans', muted)}>{article.warning}</p>
            )}
          </div>

          {/* Agent Replies when opened from an existing Thread Entry */}
          {target.entry && target.entry.replies.length > 0 && (
            <div className={cn('pt-5 border-t space-y-3 font-sans', borderCol)}>
              <div className={cn('text-[11.5px] font-bold uppercase tracking-[0.04em]', muted)}>
                Thread Discussion ({target.entry.replies.length})
              </div>
              {target.entry.replies.map((r) => (
                <div key={r.id} className={cn('rounded-[22px] border p-4 space-y-1.5', surfaceCard)}>
                  <div className="flex items-center gap-2 text-[11.5px]">
                    <span className="font-bold">{r.role === 'user' ? 'You' : r.agentName || 'Agent'}</span>
                    <span className={muted}>
                      {new Date(r.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="prose prose-sm max-w-none dark:prose-invert">
                    <MathMarkdown content={r.text} isDark={isDark} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Ask / Reply Dock at End of Read */}
          <div className="pt-4 font-sans">
            <div
              className={cn(
                'flex items-center gap-2 rounded-full border pl-4 pr-1.5 h-12',
                isDark ? 'bg-[#121216] border-white/[0.12]' : 'bg-zinc-50 border-black/[0.09]'
              )}
            >
              <input
                type="text"
                value={followUpText}
                onChange={(e) => setFollowUpText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSendFollowUp();
                  }
                }}
                placeholder="Ask an agent about what you just read…"
                className="flex-1 min-w-0 bg-transparent outline-none text-[13.5px] font-medium placeholder:text-zinc-400"
              />
              <button
                type="button"
                disabled={!followUpText.trim() || followUpBusy}
                onClick={() => void handleSendFollowUp()}
                className={cn(
                  'size-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-35 transition-transform active:scale-95',
                  isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                )}
                aria-label="Send question"
              >
                {followUpBusy ? <Spinner size="sm" /> : <ArrowUp className="size-4" strokeWidth={2.3} />}
              </button>
            </div>
          </div>
        </article>
      </div>
    </motion.div>
  );
};
