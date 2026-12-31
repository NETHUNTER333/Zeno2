import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Download,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '@/lib/apiBase';
import type { RssFeedSubscription } from '@/lib/distillThreadsStore';
import { getAuthHeaders } from '@/lib/firebase';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';
import type { ThreadVideoInfo } from '@/lib/videoEmbeds';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { Spinner, Thinking } from './ui/loader';

export type DiscoverPlatform =
  | 'x'
  | 'reddit'
  | 'youtube'
  | 'rss'
  | 'hn'
  | 'news'
  | 'tiktok'
  | 'instagram';

export interface DiscoverFeedItem {
  id: string;
  platform: DiscoverPlatform;
  platformLabel: string;
  topic: string;
  title: string;
  snippet?: string;
  url: string;
  domain: string;
  author?: string;
  thumbnailUrl?: string;
  score?: number;
  comments?: number;
  publishedAt?: number;
  video?: ThreadVideoInfo;
}

const FILTER_TABS: Array<{ id: 'all' | DiscoverPlatform; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'x', label: 'X' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'rss', label: 'RSS' },
  { id: 'news', label: 'News' },
  { id: 'hn', label: 'HN' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram' },
];

const BUILTIN_DEFAULT_RSS: Array<{ label: string; url: string; category: string }> = [
  { label: 'The Hindu', url: 'https://www.thehindu.com/news/feeder/default.rss', category: 'News' },
  { label: 'BBC News (World)', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'World' },
  { label: 'Al Jazeera English', url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'World' },
  { label: 'New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', category: 'News' },
  { label: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml', category: 'News' },
  { label: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', category: 'Tech' },
  { label: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', category: 'Tech' },
  { label: 'Wired', url: 'https://www.wired.com/feed/rss', category: 'Tech' },
  { label: 'OpenAI News', url: 'https://openai.com/news/rss.xml', category: 'AI' },
  { label: 'Hugging Face Blog', url: 'https://huggingface.co/blog/feed.xml', category: 'AI' },
  { label: 'MarkTechPost', url: 'https://www.marktechpost.com/feed/', category: 'AI' },
  { label: 'arXiv cs.AI', url: 'https://rss.arxiv.org/rss/cs.AI', category: 'AI' },
  { label: 'ScienceDaily', url: 'https://www.sciencedaily.com/rss/all.xml', category: 'Science' },
  { label: 'Nature', url: 'https://www.nature.com/nature.rss', category: 'Science' },
  { label: 'NASA Breaking News', url: 'https://www.nasa.gov/rss/dyn/breaking_news.rss', category: 'Space' },
  { label: 'GitHub Trending (All)', url: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/all.xml', category: 'GitHub' },
  { label: 'GitHub Trending (Python)', url: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/python.xml', category: 'GitHub' },
  { label: 'GitHub Trending (TS)', url: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/typescript.xml', category: 'GitHub' },
  { label: 'GitHub Trending (Rust)', url: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/rust.xml', category: 'GitHub' },
  { label: 'Hacker News (100+ pts)', url: 'https://hnrss.org/frontpage?points=100', category: 'HN' },
  { label: 'Product Hunt', url: 'https://www.producthunt.com/feed', category: 'Launch' },
  { label: 'Lobsters', url: 'https://lobste.rs/rss', category: 'Dev' },
  { label: 'TLDR Tech', url: 'https://tldr.tech/api/rss/tech', category: 'Tech' },
];

function XGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function formatCompactCount(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function formatRelativeTime(ts?: number): string {
  if (!ts) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

function safeFileSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'thread-post'
  );
}

function triggerBlobDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function itemToMarkdown(item: DiscoverFeedItem): string {
  const dateStr = item.publishedAt ? new Date(item.publishedAt).toISOString() : new Date().toISOString();
  return [
    `# ${item.title}`,
    '',
    `- **Source**: ${item.platformLabel} (${item.platform.toUpperCase()})`,
    item.author ? `- **Author**: ${item.author}` : '',
    `- **URL**: ${item.url}`,
    `- **Topic**: ${item.topic}`,
    `- **Saved**: ${dateStr}`,
    '',
    item.snippet ? `${item.snippet}\n` : '',
    item.video?.directVideoUrl ? `**Direct Video**: ${item.video.directVideoUrl}\n` : '',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');
}

interface SafeFeedThumbnailProps {
  src: string;
}

const SafeFeedThumbnail: React.FC<SafeFeedThumbnailProps> = ({ src }) => {
  const [hidden, setHidden] = useState(false);
  if (hidden || !src) return null;
  return (
    <div className="mt-3 overflow-hidden rounded-2xl aspect-[16/9] bg-zinc-100 dark:bg-white/[0.04]">
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) {
            setHidden(true);
          }
        }}
        onError={() => setHidden(true)}
        className="size-full object-cover grayscale contrast-[1.03]"
      />
    </div>
  );
};

interface ThreadsDiscoverFeedProps {
  items: DiscoverFeedItem[];
  loading: boolean;
  error?: string | null;
  topicLabel: string;
  isDark: boolean;
  rssFeeds?: RssFeedSubscription[];
  onAddRssFeed?: (feed: { title: string; url: string }) => void;
  onRemoveRssFeed?: (id: string) => void;
  onRefresh: () => void;
  onRead?: (item: DiscoverFeedItem) => void;
  onDiscuss: (item: DiscoverFeedItem) => void;
  onBookmark: (item: DiscoverFeedItem) => void;
  onDownloaded?: (msg: string) => void;
}

export const ThreadsDiscoverFeed: React.FC<ThreadsDiscoverFeedProps> = ({
  items,
  loading,
  error,
  topicLabel,
  isDark,
  rssFeeds = [],
  onAddRssFeed,
  onRemoveRssFeed,
  onRefresh,
  onRead,
  onDiscuss,
  onBookmark,
  onDownloaded,
}) => {
  const [platformFilter, setPlatformFilter] = useState<'all' | DiscoverPlatform>('all');
  const [visibleAllLimit, setVisibleAllLimit] = useState(30);
  const [rssOpen, setRssOpen] = useState(false);
  const [rssUrlDraft, setRssUrlDraft] = useState('');
  const [rssBusy, setRssBusy] = useState(false);
  const [rssErr, setRssErr] = useState<string | null>(null);

  useEffect(() => {
    setVisibleAllLimit(30);
  }, [topicLabel]);

  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const cardSurface = isDark
    ? 'bg-[#111114] border-white/[0.09] hover:border-white/[0.17]'
    : 'bg-white border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-black/[0.15]';

  const platformCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) {
      counts.set(it.platform, (counts.get(it.platform) || 0) + 1);
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    if (platformFilter === 'all') return items;
    return items.filter((it) => it.platform === platformFilter);
  }, [items, platformFilter]);

  const visibleItems = useMemo(() => {
    if (platformFilter === 'all') return filteredItems.slice(0, visibleAllLimit);
    return filteredItems;
  }, [filteredItems, platformFilter, visibleAllLimit]);

  const remainingAllCount = platformFilter === 'all' ? Math.max(0, filteredItems.length - visibleItems.length) : 0;

  const handleDownloadItem = (item: DiscoverFeedItem) => {
    const md = itemToMarkdown(item);
    triggerBlobDownload(`${safeFileSlug(item.title)}.md`, md, 'text/markdown;charset=utf-8');
    onDownloaded?.(`Downloaded ${item.platformLabel} note`);
  };

  const handleExportFeed = (format: 'md' | 'json') => {
    if (visibleItems.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') {
      triggerBlobDownload(
        `threads-feed-${stamp}.json`,
        JSON.stringify(visibleItems, null, 2),
        'application/json;charset=utf-8'
      );
    } else {
      const md = visibleItems.map(itemToMarkdown).join('\n---\n\n');
      triggerBlobDownload(`threads-feed-${stamp}.md`, md, 'text/markdown;charset=utf-8');
    }
    onDownloaded?.(`Exported ${visibleItems.length} posts (${format.toUpperCase()})`);
  };

  const handleSubscribeRss = async (rawUrl?: string) => {
    const target = (rawUrl ?? rssUrlDraft).trim();
    if (!target || rssBusy) return;
    setRssBusy(true);
    setRssErr(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/threads/rss-preview', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRssErr(json?.error || 'Could not validate RSS feed URL.');
        return;
      }
      onAddRssFeed?.({ title: json.title || target, url: json.url || target });
      setRssUrlDraft('');
      onDownloaded?.(`Subscribed to ${json.title || 'RSS feed'}`);
      onRefresh();
    } catch {
      setRssErr('Network error while checking feed.');
    } finally {
      setRssBusy(false);
    }
  };

  const availableFilterTabs = useMemo(() => {
    return FILTER_TABS.filter((t) => t.id === 'all' || (platformCounts.get(t.id) || 0) > 0);
  }, [platformCounts]);

  if (loading && items.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <Thinking
            size="sm"
            isDark={isDark}
            words={['Pulling YouTube & TikTok', 'Checking X & Reddit', 'Reading News & RSS', 'Scanning Hacker News']}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={cn(
                'rounded-[28px] border p-4 sm:p-5 min-h-[188px] flex flex-col justify-between animate-pulse',
                isDark ? 'bg-[#111114] border-white/[0.07]' : 'bg-zinc-50 border-black/[0.05]'
              )}
            >
              <div className="flex items-center gap-2">
                <div className={cn('size-6 rounded-full', isDark ? 'bg-white/[0.09]' : 'bg-zinc-200')} />
                <div className={cn('h-3 w-20 rounded-full', isDark ? 'bg-white/[0.08]' : 'bg-zinc-200')} />
              </div>
              <div className="space-y-2 my-3">
                <div className={cn('h-3.5 w-full rounded-full', isDark ? 'bg-white/[0.08]' : 'bg-zinc-200')} />
                <div className={cn('h-3.5 w-4/5 rounded-full', isDark ? 'bg-white/[0.06]' : 'bg-zinc-200/80')} />
              </div>
              <div className={cn('h-3 w-16 rounded-full', isDark ? 'bg-white/[0.05]' : 'bg-zinc-200/60')} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className={cn('rounded-[28px] border p-6 text-center space-y-3', cardSurface)}>
        <p className="text-[13.5px] font-semibold">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className={cn(
            'inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-[12.5px] font-bold cursor-pointer',
            isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
          )}
        >
          <RefreshCw className="size-3.5" strokeWidth={2.2} />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Header row with RSS manager, Export & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn('text-[12px] font-bold truncate', muted)}>{topicLabel}</span>
          {loading && <Thinking size="sm" isDark={isDark} words={['Refreshing']} />}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onAddRssFeed && (
            <button
              type="button"
              onClick={() => setRssOpen((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 h-7.5 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors',
                rssOpen
                  ? isDark
                    ? 'bg-white text-zinc-950'
                    : 'bg-zinc-950 text-white'
                  : isDark
                    ? 'text-zinc-300 hover:bg-white/[0.08]'
                    : 'text-zinc-600 hover:bg-zinc-100'
              )}
              title="Manage RSS feeds"
            >
              <Rss className="size-3" strokeWidth={2.2} />
              RSS ({BUILTIN_DEFAULT_RSS.length + rssFeeds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportFeed('md')}
            disabled={visibleItems.length === 0}
            className={cn(
              'inline-flex items-center gap-1 h-7.5 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-40',
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-600 hover:bg-zinc-100'
            )}
            title="Download visible feed as Markdown"
          >
            <Download className="size-3" strokeWidth={2.2} />
            Export
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className={cn(
              'inline-flex items-center gap-1 h-7.5 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50',
              isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-600 hover:bg-zinc-100'
            )}
          >
            <RefreshCw className={cn('size-3', loading && 'animate-spin')} strokeWidth={2.2} />
            Refresh
          </button>
        </div>
      </div>

      {/* Inline RSS Subscription Drawer */}
      <AnimatePresence initial={false}>
        {rssOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto', transition: { duration: 0.18, ease: EASE_OUT } }}
            exit={{ opacity: 0, height: 0, transition: { duration: 0.13 } }}
            className="overflow-hidden"
          >
            <div
              className={cn(
                'rounded-[24px] border p-4 space-y-3',
                isDark ? 'bg-[#111114] border-white/[0.1]' : 'bg-zinc-50/90 border-black/[0.08]'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12.5px] font-bold">Subscribe to any RSS / Atom / YouTube feed</div>
                <button
                  type="button"
                  onClick={() => setRssOpen(false)}
                  className={cn('size-6.5 rounded-full flex items-center justify-center cursor-pointer', muted)}
                  aria-label="Close RSS panel"
                >
                  <X className="size-3.5" strokeWidth={2.3} />
                </button>
              </div>

              <div
                className={cn(
                  'flex items-center gap-2 rounded-full border pl-3.5 pr-1.5 h-10',
                  isDark ? 'bg-[#09090b] border-white/[0.12]' : 'bg-white border-black/[0.09]'
                )}
              >
                <input
                  type="url"
                  value={rssUrlDraft}
                  onChange={(e) => setRssUrlDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubscribeRss();
                    }
                  }}
                  placeholder="https://hnrss.org/frontpage or YouTube/Subreddit RSS…"
                  className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] font-medium placeholder:text-zinc-400"
                />
                <button
                  type="button"
                  onClick={() => void handleSubscribeRss()}
                  disabled={!rssUrlDraft.trim() || rssBusy}
                  className={cn(
                    'h-7.5 px-3 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40',
                    isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                  )}
                >
                  {rssBusy ? <Spinner size="sm" /> : <Plus className="size-3.5" strokeWidth={2.4} />}
                  Add
                </button>
              </div>

              {rssErr && <p className="text-[11.5px] font-semibold text-zinc-500">{rssErr}</p>}

              <div className="space-y-2 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                <div className={cn('text-[11px] font-bold', muted)}>
                  Built-in default feeds ({BUILTIN_DEFAULT_RSS.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BUILTIN_DEFAULT_RSS.map((feed) => (
                    <a
                      key={feed.url}
                      href={feed.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        'inline-flex items-center gap-1 h-6.5 px-2.5 rounded-full border text-[11px] font-semibold transition-colors',
                        isDark
                          ? 'border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]'
                          : 'border-black/[0.07] bg-white text-zinc-700 hover:bg-zinc-100'
                      )}
                      title={feed.url}
                    >
                      <span>{feed.label}</span>
                      <span className={cn('text-[10px] font-medium', muted)}>{feed.category}</span>
                    </a>
                  ))}
                </div>
              </div>

              {rssFeeds.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                  <div className={cn('text-[11px] font-bold', muted)}>Your custom feeds ({rssFeeds.length})</div>
                  {rssFeeds.map((feed) => (
                    <div key={feed.id} className="flex items-center justify-between gap-2 text-[12px]">
                      <div className="min-w-0">
                        <span className="font-semibold truncate block">{feed.title}</span>
                        <span className={cn('text-[10.5px] truncate block', muted)}>{feed.url}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveRssFeed?.(feed.id)}
                        className={cn('size-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer', muted)}
                        aria-label={`Remove ${feed.title}`}
                      >
                        <Trash2 className="size-3.5" strokeWidth={2} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Platform filter chips */}
      {availableFilterTabs.length > 2 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5 pb-0.5">
          {availableFilterTabs.map((tab) => {
            const active = platformFilter === tab.id;
            const count = tab.id === 'all' ? items.length : platformCounts.get(tab.id) || 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPlatformFilter(tab.id);
                  if (tab.id === 'all') setVisibleAllLimit(30);
                }}
                className={cn(
                  'shrink-0 h-7.5 px-3 rounded-full text-[11.5px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5',
                  active
                    ? isDark
                      ? 'bg-white text-zinc-950 border-white'
                      : 'bg-zinc-950 text-white border-zinc-950'
                    : isDark
                      ? 'bg-transparent text-zinc-400 border-white/[0.1] hover:text-white'
                      : 'bg-transparent text-zinc-600 border-black/[0.08] hover:text-zinc-950'
                )}
              >
                <span>{tab.label}</span>
                {count > 0 && (
                  <span className={cn('text-[10.5px] font-semibold tabular-nums', active ? 'opacity-70' : 'opacity-60')}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Squarish rounded 2-column feed cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
        {visibleItems.map((item, idx) => {
          const isWide = Boolean(item.video) || item.title.length > 125;
          const scoreStr = formatCompactCount(item.score);
          const timeStr = formatRelativeTime(item.publishedAt);

          const badgeNode =
            item.platform === 'x' ? (
              <XGlyph className="size-3" />
            ) : item.platform === 'youtube' ? (
              <Play className="size-3 fill-current" />
            ) : item.platform === 'rss' ? (
              <Rss className="size-3" strokeWidth={2.2} />
            ) : item.platform === 'reddit' ? (
              'r/'
            ) : item.platform === 'hn' ? (
              'Y'
            ) : item.platform === 'tiktok' ? (
              'T'
            ) : item.platform === 'instagram' ? (
              'IG'
            ) : (
              'N'
            );

          return (
            <motion.article
              key={`${item.id}-${item.url || idx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.2, delay: Math.min(idx * 0.02, 0.14), ease: EASE_OUT },
              }}
              onClick={() => onRead?.(item)}
              className={cn(
                'rounded-[28px] border p-4 sm:p-5 flex flex-col justify-between transition-colors duration-150 min-h-[176px]',
                onRead && 'cursor-pointer',
                isWide ? 'col-span-2' : 'col-span-2 min-[430px]:col-span-1',
                cardSurface
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        'size-6 rounded-full border inline-flex items-center justify-center shrink-0 text-[9.5px] font-bold',
                        isDark
                          ? 'bg-white/[0.07] border-white/[0.12] text-zinc-100'
                          : 'bg-zinc-100 border-black/[0.07] text-zinc-900'
                      )}
                    >
                      {badgeNode}
                    </span>
                    <span
                      className={cn(
                        'text-[11.5px] font-bold truncate',
                        isDark ? 'text-zinc-100' : 'text-zinc-900'
                      )}
                    >
                      {item.platformLabel}
                    </span>
                  </div>
                  {timeStr && (
                    <span className={cn('text-[11px] font-medium tabular-nums shrink-0', muted)}>
                      {timeStr}
                    </span>
                  )}
                </div>

                <h3
                  className={cn(
                    'mt-3 font-bold leading-[1.35] tracking-[-0.015em]',
                    isWide ? 'text-[14.5px] line-clamp-3' : 'text-[13.5px] line-clamp-4',
                    isDark ? 'text-zinc-100' : 'text-zinc-950'
                  )}
                >
                  {item.title}
                </h3>

                {item.snippet && !item.video && (
                  <p className={cn('mt-1.5 text-[12px] leading-[1.45] line-clamp-2', muted)}>
                    {item.snippet}
                  </p>
                )}

                {item.thumbnailUrl && !item.video && <SafeFeedThumbnail src={item.thumbnailUrl} />}

                {item.video && (
                  <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                    <ThreadVideoPlayer
                      url={item.url}
                      title={item.title}
                      thumbnailUrl={item.thumbnailUrl}
                      video={item.video}
                      isDark={isDark}
                      onDiscuss={() => onDiscuss(item)}
                      onBookmark={() => onBookmark(item)}
                    />
                  </div>
                )}
              </div>

              {/* Action bar: Discuss, Bookmark, Download (.md), Open */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  'mt-3.5 pt-2.5 border-t flex items-center justify-between gap-2 text-[11.5px] font-semibold',
                  isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
                )}
              >
                <button
                  type="button"
                  onClick={() => onDiscuss(item)}
                  className={cn(
                    'inline-flex items-center gap-1 h-7 px-2.5 rounded-full cursor-pointer transition-colors',
                    isDark ? 'text-zinc-200 hover:bg-white/[0.09]' : 'text-zinc-800 hover:bg-zinc-100'
                  )}
                >
                  <MessageCircle className="size-3.5" strokeWidth={2.1} />
                  <span>Discuss</span>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  {scoreStr && (
                    <span className={cn('text-[11px] tabular-nums mr-1', muted)}>{scoreStr}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onBookmark(item)}
                    aria-label="Bookmark"
                    title="Bookmark"
                    className={cn(
                      'size-7 rounded-full flex items-center justify-center cursor-pointer transition-colors',
                      muted,
                      isDark ? 'hover:bg-white/[0.08] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                    )}
                  >
                    <Bookmark className="size-3.5" strokeWidth={2.1} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadItem(item)}
                    aria-label="Download clipping"
                    title="Download Markdown clipping"
                    className={cn(
                      'size-7 rounded-full flex items-center justify-center cursor-pointer transition-colors',
                      muted,
                      isDark ? 'hover:bg-white/[0.08] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                    )}
                  >
                    <Download className="size-3.5" strokeWidth={2.1} />
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open source"
                    title="Open source"
                    className={cn(
                      'size-7 rounded-full flex items-center justify-center transition-colors',
                      muted,
                      isDark ? 'hover:bg-white/[0.08] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                    )}
                  >
                    <ArrowUpRight className="size-3.5" strokeWidth={2.1} />
                  </a>
                </div>
              </div>
            </motion.article>
          );
        })}
      </div>

      {remainingAllCount > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleAllLimit((n) => n + 30)}
            className={cn(
              'h-9 px-5 rounded-full border text-[12px] font-bold transition-colors cursor-pointer',
              isDark
                ? 'border-white/[0.14] bg-[#111114] text-zinc-100 hover:bg-white/[0.08]'
                : 'border-black/[0.1] bg-white text-zinc-900 hover:bg-zinc-100'
            )}
          >
            Load more ({remainingAllCount} left)
          </button>
        </div>
      )}
    </div>
  );
};
