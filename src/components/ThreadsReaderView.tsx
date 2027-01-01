import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Download,
  FileText,
  MessageCircle,
  Sparkles,
  Type,
} from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '@/lib/apiBase';
import type { ThreadEntry } from '@/lib/distillThreadsStore';
import {
  buildEditorialArticle,
  type ExtractedEditorialData,
} from '@/lib/editorialArticleAdapter';
import { getAuthHeaders } from '@/lib/firebase';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';
import type { ThreadVideoInfo } from '@/lib/videoEmbeds';
import EditorialReader, { type Article } from './EditorialReader';
import { MathMarkdown } from './MathMarkdown';
import { ThreadAgentAvatar } from './ThreadAgentAvatar';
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

interface ExtractedArticle extends ExtractedEditorialData {
  summary?: string;
  video?: ThreadVideoInfo;
  warning?: string;
}

interface ThreadsReaderViewProps {
  target: ThreadsReaderTarget;
  queue?: ThreadsReaderTarget[];
  isDark: boolean;
  isBookmarked?: boolean;
  isTargetBookmarked?: (target: ThreadsReaderTarget) => boolean;
  selectedModel?: string;
  onClose: () => void;
  onSelectTarget?: (next: ThreadsReaderTarget) => void;
  onBookmark: (item?: ThreadsReaderTarget) => void;
  onDiscuss: (customQuestion?: string, item?: ThreadsReaderTarget) => void;
  onReplyEntry?: (entry: ThreadEntry, text: string) => Promise<void>;
  onNotice?: (msg: string) => void;
}

const LIKES_STORAGE_KEY = 'kinich_editorial_likes_v1';

function readLikedMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LIKES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLikedMap(map: Record<string, boolean>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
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
  queue,
  isDark,
  isBookmarked = false,
  isTargetBookmarked,
  selectedModel,
  onClose,
  onSelectTarget,
  onBookmark,
  onDiscuss,
  onReplyEntry,
  onNotice,
}) => {
  const [internalTarget, setInternalTarget] = useState<ThreadsReaderTarget>(target);
  const activeTarget = onSelectTarget ? target : internalTarget;

  const [viewMode, setViewMode] = useState<'magazine' | 'full'>(() =>
    target.video ? 'full' : 'magazine'
  );
  const [extractedById, setExtractedById] = useState<Record<string, ExtractedArticle>>({});
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const [aiBriefById, setAiBriefById] = useState<Record<string, string>>({});
  const [distilling, setDistilling] = useState(false);
  const [fontMode, setFontMode] = useState<'sans' | 'serif'>('serif');
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [followUpText, setFollowUpText] = useState('');
  const [followUpBusy, setFollowUpBusy] = useState(false);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>(() => readLikedMap());

  useEffect(() => {
    setInternalTarget(target);
  }, [target]);

  // Switch back to full mode if navigating onto a playable video item
  useEffect(() => {
    if (activeTarget.video && viewMode === 'magazine') {
      setViewMode('full');
    }
    setHeroImgFailed(false);
  }, [activeTarget.id, activeTarget.video]);

  // Close with Escape & lock body scroll so underlying page stays still
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const effectiveQueue = useMemo(() => {
    const raw = queue && queue.length > 0 ? queue : [activeTarget];
    const hasActive = raw.some((item) => item.id === activeTarget.id);
    return hasActive ? raw : [activeTarget, ...raw];
  }, [queue, activeTarget]);

  const activeQueueIndex = Math.max(
    0,
    effectiveQueue.findIndex((item) => item.id === activeTarget.id)
  );

  // Fetch readable content for an item into cache
  const fetchArticleForTarget = useCallback(
    async (item: ThreadsReaderTarget) => {
      if (!item.url) return;
      if (extractedById[item.id] || loadingById[item.id]) return;

      setLoadingById((prev) => ({ ...prev, [item.id]: true }));
      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: item.url,
            skipSummary: true,
            selectedModel,
            fallbackTitle: item.title,
            fallbackSnippet: item.snippet || item.summary || '',
          }),
        });
        const json = await res.json().catch(() => null);
        if (json?.ok) {
          setExtractedById((prev) => ({
            ...prev,
            [item.id]: {
              url: json.url,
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
            },
          }));
        }
      } catch {
        // Keep snippet fallback cleanly
      } finally {
        setLoadingById((prev) => ({ ...prev, [item.id]: false }));
      }
    },
    [extractedById, loadingById, selectedModel]
  );

  // Load active article immediately
  useEffect(() => {
    void fetchArticleForTarget(activeTarget);
  }, [activeTarget.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prefetch next article in queue once active article finishes loading
  useEffect(() => {
    if (effectiveQueue.length <= 1) return;
    const isLoadingActive = Boolean(loadingById[activeTarget.id]);
    if (isLoadingActive) return;
    const nextItem = effectiveQueue[(activeQueueIndex + 1) % effectiveQueue.length];
    if (nextItem && nextItem.url && !extractedById[nextItem.id] && !loadingById[nextItem.id]) {
      const timer = window.setTimeout(() => {
        void fetchArticleForTarget(nextItem);
      }, 650);
      return () => window.clearTimeout(timer);
    }
  }, [activeQueueIndex, activeTarget.id, effectiveQueue, extractedById, fetchArticleForTarget, loadingById]);

  const article = extractedById[activeTarget.id] || null;
  const loadingArticle = Boolean(activeTarget.url && !article && loadingById[activeTarget.id]);
  const aiBrief =
    aiBriefById[activeTarget.id] ??
    activeTarget.summary ??
    activeTarget.entry?.link?.summary ??
    '';

  const editorialArticles = useMemo<Article[]>(
    () =>
      effectiveQueue.map((item) =>
        buildEditorialArticle(item, extractedById[item.id] || null, isDark)
      ),
    [effectiveQueue, extractedById, isDark]
  );

  const activeBookmarked = isTargetBookmarked ? isTargetBookmarked(activeTarget) : isBookmarked;

  const handleSelectByIndex = useCallback(
    (nextIndex: number) => {
      const next = effectiveQueue[nextIndex];
      if (!next) return;
      if (onSelectTarget) {
        onSelectTarget(next);
      } else {
        setInternalTarget(next);
      }
    },
    [effectiveQueue, onSelectTarget]
  );

  const handleToggleLike = useCallback((art: Article, liked: boolean) => {
    setLikedMap((prev) => {
      const next = { ...prev, [art.id]: liked };
      writeLikedMap(next);
      return next;
    });
  }, []);

  const handleShareEditorial = useCallback(
    (art: Article) => {
      const item = effectiveQueue.find((t) => t.id === art.id) || activeTarget;
      const shareUrl = item.url || (typeof window !== 'undefined' ? window.location.href : '');
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && shareUrl) {
        navigator
          .share({
            title: item.title,
            text: item.snippet || item.title,
            url: shareUrl,
          })
          .catch(() => {
            // user canceled share sheet
          });
        return true;
      }
      return false;
    },
    [activeTarget, effectiveQueue]
  );

  const resolvedUrl = article?.url || activeTarget.url;
  const resolvedTitle =
    (article?.title && article.title !== article.domain ? article.title : '') ||
    activeTarget.title;
  const resolvedDomain = article?.domain || activeTarget.domain || '';
  const resolvedSource =
    activeTarget.platformLabel || article?.siteName || resolvedDomain || 'Threads';
  const resolvedAuthor = article?.author || activeTarget.author || '';
  const resolvedDate = formatReaderDate(article?.publishedTime || activeTarget.publishedAt);
  const resolvedHero = article?.image || activeTarget.imageUrl || '';
  const resolvedVideo = article?.video || activeTarget.video;
  const resolvedBody = article?.articleMarkdown || activeTarget.snippet || '';
  const readTime =
    article?.readingMinutes ||
    Math.max(1, Math.round((resolvedBody.split(/\s+/).length || 80) / 220));

  const handleDistillBrief = async () => {
    if (distilling) return;
    setDistilling(true);
    try {
      const headers = await getAuthHeaders();
      if (activeTarget.url) {
        const res = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: activeTarget.url,
            skipSummary: false,
            selectedModel,
          }),
        });
        const json = await res.json().catch(() => null);
        if (json?.ok && json.summary) {
          setAiBriefById((prev) => ({ ...prev, [activeTarget.id]: String(json.summary) }));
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
            activeTarget.url ? ` (${activeTarget.url})` : ''
          }.\nContext: ${(
            article?.articleMarkdown ||
            activeTarget.snippet ||
            activeTarget.entry?.text ||
            ''
          ).slice(0, 3200)}`,
          selectedModel,
        }),
      });
      const json = await res.json().catch(() => null);
      if (json?.ok && json.reply) {
        setAiBriefById((prev) => ({ ...prev, [activeTarget.id]: String(json.reply) }));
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
    if (activeTarget.entry && onReplyEntry) {
      setFollowUpBusy(true);
      try {
        await onReplyEntry(activeTarget.entry, q);
        setFollowUpText('');
      } finally {
        setFollowUpBusy(false);
      }
      return;
    }
    setFollowUpText('');
    onDiscuss(q, activeTarget);
  };

  const pageBg = isDark ? 'bg-[#0f0f11] text-[#f2f1ee]' : 'bg-[#fdfcfa] text-[#1a1917]';
  const muted = isDark ? 'text-[#9b9891]' : 'text-[#6b6760]';
  const surfaceCard = isDark
    ? 'bg-[#161619] border-[#242327]'
    : 'bg-[#f4f1eb] border-[#e6e2da]';
  const borderCol = isDark ? 'border-[#242327]' : 'border-[#e6e2da]';

  const proseScaleClass =
    fontSize === 'sm'
      ? 'text-[14.5px] leading-[1.72]'
      : fontSize === 'lg'
        ? 'text-[18px] sm:text-[18.5px] leading-[1.82]'
        : 'text-[16px] sm:text-[16.5px] leading-[1.78]';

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
      activeTarget.url ? `- **URL**: ${activeTarget.url}` : '',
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

  const content = (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.14 } }}
      className={cn('fixed inset-0 z-[90] flex flex-col overflow-hidden', pageBg)}
    >
      {/* Clean Single-Row Reader Header */}
      <header
        className={cn(
          'shrink-0 h-11 px-2.5 sm:px-5 border-b flex items-center justify-between gap-2 z-20',
          borderCol,
          isDark ? 'bg-[#0f0f11]' : 'bg-[#fdfcfa]'
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className={cn(
              'inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0',
              isDark ? 'text-zinc-200 hover:bg-white/[0.08]' : 'text-zinc-800 hover:bg-zinc-200/60'
            )}
          >
            <ArrowLeft className="size-4 sm:size-3.5" strokeWidth={2.2} />
            <span className="hidden sm:inline">Back</span>
          </button>

          <div
            className={cn(
              'hidden md:flex items-center gap-1.5 text-[12px] font-medium truncate',
              muted
            )}
          >
            <span className="truncate">{resolvedSource}</span>
            {effectiveQueue.length > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums whitespace-nowrap">
                  {activeQueueIndex + 1} / {effectiveQueue.length}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Mode Switch: Magazine / Full text */}
        <div
          className={cn(
            'flex items-center p-0.5 rounded-lg border shrink-0',
            borderCol,
            isDark ? 'bg-white/[0.04]' : 'bg-zinc-200/50'
          )}
          role="tablist"
          aria-label="Reading mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'magazine'}
            onClick={() => setViewMode('magazine')}
            className={cn(
              'inline-flex items-center gap-1 h-7 px-2 sm:px-2.5 rounded-md text-[11.5px] sm:text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0',
              viewMode === 'magazine'
                ? isDark
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'bg-white text-zinc-950 shadow-xs'
                : isDark
                  ? 'text-zinc-400 hover:text-zinc-200'
                  : 'text-zinc-600 hover:text-zinc-950'
            )}
          >
            <BookOpen className="size-3.5" strokeWidth={2} />
            <span>Magazine</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'full'}
            onClick={() => setViewMode('full')}
            className={cn(
              'inline-flex items-center gap-1 h-7 px-2 sm:px-2.5 rounded-md text-[11.5px] sm:text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0',
              viewMode === 'full'
                ? isDark
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'bg-white text-zinc-950 shadow-xs'
                : isDark
                  ? 'text-zinc-400 hover:text-zinc-200'
                  : 'text-zinc-600 hover:text-zinc-950'
            )}
          >
            <FileText className="size-3.5" strokeWidth={2} />
            <span>Full text</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {viewMode === 'full' && (
            <>
              <button
                type="button"
                onClick={() => setFontMode((m) => (m === 'sans' ? 'serif' : 'sans'))}
                className={cn(
                  'inline-flex h-8 px-2 rounded-lg text-[11.5px] font-medium items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-200/60'
                )}
                title="Switch font (Sans / Serif)"
                aria-label="Switch font"
              >
                <Type className="size-3.5" strokeWidth={2} />
                <span className="hidden sm:inline">{fontMode === 'serif' ? 'Serif' : 'Sans'}</span>
              </button>

              <button
                type="button"
                onClick={() => setFontSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'))}
                className={cn(
                  'inline-flex h-8 px-1.5 sm:px-2 rounded-lg text-[11px] font-semibold items-center cursor-pointer transition-colors uppercase whitespace-nowrap shrink-0',
                  isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-200/60'
                )}
                title="Cycle text size"
                aria-label="Cycle text size"
              >
                {fontSize === 'sm' ? 'A-' : fontSize === 'lg' ? 'A+' : 'A'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onDiscuss(undefined, activeTarget)}
            className={cn(
              'hidden sm:inline-flex h-8 px-2.5 rounded-lg text-[12px] font-medium items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0',
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title="Discuss in Threads"
          >
            <MessageCircle className="size-3.5" strokeWidth={2} />
            <span>Discuss</span>
          </button>

          <button
            type="button"
            onClick={() => onBookmark(activeTarget)}
            className={cn(
              'size-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors shrink-0',
              activeBookmarked
                ? isDark
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'bg-zinc-950 text-white'
                : isDark
                  ? 'text-zinc-300 hover:bg-white/[0.08]'
                  : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title={activeBookmarked ? 'Saved' : 'Save'}
            aria-label={activeBookmarked ? 'Saved' : 'Save'}
          >
            {activeBookmarked ? (
              <Check className="size-3.5" strokeWidth={2.3} />
            ) : (
              <Bookmark className="size-3.5" strokeWidth={2} />
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className={cn(
              'size-8 rounded-lg hidden sm:flex items-center justify-center cursor-pointer transition-colors shrink-0',
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-100'
            )}
            title="Download Markdown"
            aria-label="Download Markdown"
          >
            <Download className="size-3.5" strokeWidth={2} />
          </button>

          {resolvedUrl && (
            <a
              href={resolvedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'size-8 rounded-lg flex items-center justify-center transition-colors shrink-0',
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

      {/* MAGAZINE READING VIEW (EditorialReader) */}
      {viewMode === 'magazine' ? (
        <div className="flex-1 min-h-0 relative overflow-hidden">
          <EditorialReader
            backdrop={false}
            fill
            maxColumnWidth={660}
            topInset={14}
            theme={isDark ? 'dark' : 'light'}
            articles={editorialArticles}
            activeIndex={activeQueueIndex}
            subscribed={activeBookmarked}
            showSubscribe={Boolean(activeTarget.url)}
            likedMap={likedMap}
            loadingBody={loadingArticle}
            bodyNotice={article?.warning}
            text={{
              subscribe: 'Save',
              subscribed: 'Saved',
              subscribeFailed: 'Could not save, try again',
              next: 'Next reading',
              release: 'Let go to open',
            }}
            shareUrl={(art) => {
              const found = effectiveQueue.find((t) => t.id === art.id);
              const extractedItem = extractedById[art.id];
              return (
                extractedItem?.url ||
                found?.url ||
                (typeof window !== 'undefined' ? window.location.href : '')
              );
            }}
            onSubscribe={() => {
              onBookmark(activeTarget);
            }}
            onLike={handleToggleLike}
            onShare={handleShareEditorial}
            onArticleChange={(_, nextIndex) => {
              handleSelectByIndex(nextIndex);
            }}
          />
        </div>
      ) : (
        /* FULL TEXT / VIDEO / DISCUSSION VIEW */
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch]">
          <article
            className={cn(
              'max-w-[660px] mx-auto px-5 sm:px-8 pt-6 sm:pt-9 pb-24 space-y-5',
              fontMode === 'serif' ? 'font-serif' : 'font-sans'
            )}
          >
            {/* Meta Eyebrow (unboxed typographic separators) */}
            <div className={cn('flex flex-wrap items-center gap-2 text-[12px] font-medium font-sans', muted)}>
              <span className={cn('font-semibold', isDark ? 'text-zinc-200' : 'text-zinc-900')}>
                {resolvedSource}
              </span>
              {activeTarget.topic && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeTarget.topic}</span>
                </>
              )}
              {resolvedAuthor && resolvedAuthor !== resolvedSource && (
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
              style={{ fontFamily: '"Fraunces", "Source Serif 4", Georgia, serif' }}
              className={cn(
                'text-[26px] sm:text-[36px] font-semibold tracking-[-0.025em] leading-[1.14] text-balance',
                isDark ? 'text-[#f2f1ee]' : 'text-[#1a1917]'
              )}
            >
              {resolvedTitle}
            </h1>

            {/* Description / Subtitle Lead */}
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
                  'inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-lg text-[12px] font-semibold cursor-pointer transition-all active:scale-[0.97] disabled:opacity-60 whitespace-nowrap shrink-0',
                  isDark
                    ? 'bg-zinc-100 text-zinc-950 hover:bg-zinc-200'
                    : 'bg-zinc-950 text-white hover:bg-zinc-800'
                )}
              >
                {distilling ? <Spinner size="sm" /> : <Sparkles className="size-3.5" strokeWidth={2.1} />}
                <span>{aiBrief ? 'Refresh Brief' : 'Key Takeaways'}</span>
              </button>

              <button
                type="button"
                onClick={() => onDiscuss(undefined, activeTarget)}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-lg border text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  borderCol,
                  isDark
                    ? 'bg-white/[0.04] text-zinc-100 hover:bg-white/[0.09]'
                    : 'bg-white text-zinc-900 hover:bg-zinc-100'
                )}
              >
                <MessageCircle className="size-3.5" strokeWidth={2.1} />
                <span>Discuss in Threads</span>
              </button>
            </div>

            {/* Embedded Video OR Hero Image */}
            {resolvedVideo && activeTarget.url ? (
              <div className="font-sans">
                <ThreadVideoPlayer
                  url={activeTarget.url}
                  title={resolvedTitle}
                  thumbnailUrl={resolvedHero || undefined}
                  video={resolvedVideo}
                  isDark={isDark}
                  autoExpand
                  onDiscuss={() => onDiscuss(undefined, activeTarget)}
                  onBookmark={() => onBookmark(activeTarget)}
                />
              </div>
            ) : (
              resolvedHero &&
              !heroImgFailed && (
                <div className="overflow-hidden rounded-[20px] border border-black/[0.06] dark:border-white/[0.08] max-h-[380px]">
                  <img
                    src={resolvedHero}
                    alt={resolvedTitle}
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
              <div className={cn('rounded-[20px] border p-4 sm:p-5 space-y-2 font-sans', surfaceCard)}>
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold tracking-[0.02em]">
                  <Sparkles className="size-3.5 opacity-80" strokeWidth={2.2} />
                  <span>Key Takeaways</span>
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
            {activeTarget.entry &&
              activeTarget.entry.text &&
              activeTarget.entry.text !== resolvedTitle && (
                <div className={cn('rounded-[18px] border p-4 space-y-1.5 font-sans', surfaceCard)}>
                  <div className={cn('text-[11px] font-semibold', muted)}>Your note</div>
                  <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap">
                    {activeTarget.entry.text}
                  </p>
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
                  {activeTarget.snippet && (
                    <p className={cn(proseScaleClass, 'font-normal opacity-80')}>
                      {activeTarget.snippet}
                    </p>
                  )}
                  <div className="space-y-2.5 animate-pulse pt-2">
                    <div
                      className={cn(
                        'h-3.5 w-full rounded-full',
                        isDark ? 'bg-white/[0.07]' : 'bg-zinc-200'
                      )}
                    />
                    <div
                      className={cn(
                        'h-3.5 w-11/12 rounded-full',
                        isDark ? 'bg-white/[0.06]' : 'bg-zinc-200/80'
                      )}
                    />
                    <div
                      className={cn(
                        'h-3.5 w-4/5 rounded-full',
                        isDark ? 'bg-white/[0.05]' : 'bg-zinc-200/60'
                      )}
                    />
                  </div>
                </div>
              ) : resolvedBody ? (
                <div
                  className={cn(
                    'reader-prose max-w-none space-y-4 break-words',
                    isDark ? 'text-[#dedcd7]' : 'text-[#272522]',
                    fontMode === 'serif' ? 'font-serif' : 'font-sans',
                    proseScaleClass
                  )}
                >
                  <MathMarkdown
                    content={resolvedBody}
                    isDark={isDark}
                    className={cn(
                      'space-y-4',
                      '[&_h1]:text-[1.35em] [&_h1]:font-semibold [&_h1]:tracking-[-0.02em] [&_h1]:mt-7 [&_h1]:mb-2',
                      '[&_h2]:text-[1.22em] [&_h2]:font-semibold [&_h2]:tracking-[-0.015em] [&_h2]:mt-6 [&_h2]:mb-2',
                      '[&_h3]:text-[1.08em] [&_h3]:font-semibold [&_h3]:mt-5 [&_h3]:mb-1.5',
                      '[&_p]:leading-[1.78] [&_p]:mb-0',
                      '[&_blockquote]:italic [&_blockquote]:py-2 [&_blockquote]:border-y [&_blockquote]:my-5',
                      isDark
                        ? '[&_blockquote]:border-[#242327] [&_blockquote]:text-[#f2f1ee]'
                        : '[&_blockquote]:border-[#e6e2da] [&_blockquote]:text-[#1a1917]',
                      '[&_a]:underline [&_a]:underline-offset-2'
                    )}
                  />
                </div>
              ) : (
                <div className={cn('rounded-[18px] border p-5 space-y-2 font-sans', surfaceCard)}>
                  <p className="text-[14px] font-semibold">
                    {article?.warning || 'Only headline preview is available from this publisher.'}
                  </p>
                  {activeTarget.url && (
                    <a
                      href={activeTarget.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        'inline-flex items-center gap-1.5 text-[12.5px] font-semibold underline',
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
            {activeTarget.entry && activeTarget.entry.replies.length > 0 && (
              <div className={cn('pt-5 border-t space-y-3 font-sans', borderCol)}>
                <div className={cn('text-[11.5px] font-semibold', muted)}>
                  Thread discussion ({activeTarget.entry.replies.length})
                </div>
                {activeTarget.entry.replies.map((r) => (
                  <div key={r.id} className={cn('rounded-[18px] border p-4 space-y-1.5', surfaceCard)}>
                    <div className="flex items-center gap-2 text-[11.5px]">
                      {r.role === 'agent' && (
                        <ThreadAgentAvatar name={r.agentName || 'Agent'} size={20} />
                      )}
                      <span className="font-semibold">
                        {r.role === 'user' ? 'You' : r.agentName || 'Agent'}
                      </span>
                      <span className={muted}>
                        {new Date(r.createdAt).toLocaleTimeString(undefined, {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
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
                  isDark
                    ? 'bg-[#121216] border-white/[0.12]'
                    : 'bg-zinc-50 border-black/[0.09]'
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
                  {followUpBusy ? (
                    <Spinner size="sm" />
                  ) : (
                    <ArrowUp className="size-4" strokeWidth={2.3} />
                  )}
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

