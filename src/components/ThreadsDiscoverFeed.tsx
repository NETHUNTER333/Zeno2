import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Download,
  Heart,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Rss,
  Send,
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
  { id: 'news', label: 'News' },
  { id: 'rss', label: 'Articles' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'x', label: 'X' },
  { id: 'reddit', label: 'Reddit' },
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
  { label: 'MedlinePlus Health', url: 'https://medlineplus.gov/feeds/news_en.xml', category: 'Medical' },
  { label: 'Medical News Today', url: 'https://rss.medicalnewstoday.com/featurednews.xml', category: 'Medical' },
  { label: 'WHO Global Health', url: 'https://www.who.int/rss-feeds/news-english.xml', category: 'Medical' },
  { label: 'STAT News', url: 'https://www.statnews.com/feed/', category: 'Medical' },
  { label: 'The BMJ', url: 'https://www.bmj.com/rss/current.xml', category: 'Medical' },
  { label: 'bioRxiv Preprints', url: 'https://connect.biorxiv.org/biorxiv_xml.php?subject=all', category: 'Biology' },
  { label: 'Nature Biotechnology', url: 'https://www.nature.com/nbt.rss', category: 'Biology' },
  { label: 'Chemistry World', url: 'https://www.chemistryworld.com/rss', category: 'Chemistry' },
  { label: 'Phys.org Physics', url: 'https://phys.org/rss-feed/physics-news/', category: 'Physics' },
  { label: 'Quanta Magazine', url: 'https://www.quantamagazine.org/feed/', category: 'Articles' },
  { label: 'Aeon Essays', url: 'https://aeon.co/feed.rss', category: 'Articles' },
  { label: 'MIT Tech Review', url: 'https://www.technologyreview.com/feed/', category: 'Articles' },
  { label: 'IEEE Spectrum', url: 'https://spectrum.ieee.org/feeds/feed.rss', category: 'Engineering' },
  { label: 'Engineering.com', url: 'https://www.engineering.com/feed', category: 'Engineering' },
  { label: 'SCOTUSblog', url: 'https://www.scotusblog.com/feed/', category: 'Law' },
  { label: 'Lawfare', url: 'https://www.lawfaremedia.org/feed', category: 'Law' },
  { label: 'NPR Business', url: 'https://feeds.npr.org/1006/rss.xml', category: 'Economics' },
  { label: 'Indian Express Ed.', url: 'https://indianexpress.com/section/education/feed/', category: 'Exams' },
  { label: 'The Hindu Education', url: 'https://www.thehindu.com/education/feeder/default.rss', category: 'Exams' },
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

function avatarColorClass(platform: DiscoverPlatform, isDark: boolean): string {
  switch (platform) {
    case 'hn':
      return 'bg-[#ff6600] text-white border-transparent';
    case 'youtube':
      return 'bg-[#ff0033] text-white border-transparent';
    case 'reddit':
      return 'bg-[#ff4500] text-white border-transparent';
    case 'x':
      return isDark ? 'bg-white text-zinc-950 border-transparent' : 'bg-zinc-950 text-white border-transparent';
    case 'tiktok':
      return isDark ? 'bg-zinc-900 text-white border-white/20' : 'bg-zinc-950 text-white border-transparent';
    case 'instagram':
      return 'bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white border-transparent';
    case 'news':
      return isDark ? 'bg-zinc-800 text-zinc-100 border-white/15' : 'bg-zinc-900 text-white border-transparent';
    default:
      return isDark ? 'bg-sky-400/20 text-sky-300 border-sky-400/25' : 'bg-sky-100 text-sky-700 border-sky-200';
  }
}

function handleAccentClass(platform: DiscoverPlatform, isDark: boolean): string {
  switch (platform) {
    case 'hn':
      return isDark ? 'text-orange-300' : 'text-orange-600';
    case 'youtube':
      return isDark ? 'text-rose-300' : 'text-rose-600';
    case 'reddit':
      return isDark ? 'text-orange-300' : 'text-[#e03e00]';
    case 'x':
      return isDark ? 'text-sky-300' : 'text-sky-700';
    case 'tiktok':
      return isDark ? 'text-fuchsia-300' : 'text-fuchsia-700';
    case 'instagram':
      return isDark ? 'text-pink-300' : 'text-pink-600';
    case 'news':
      return isDark ? 'text-emerald-300' : 'text-emerald-700';
    default:
      return isDark ? 'text-violet-300' : 'text-violet-700';
  }
}

interface SafeThreadsMediaProps {
  src: string;
  isDark: boolean;
}

const SafeThreadsMedia: React.FC<SafeThreadsMediaProps> = ({ src, isDark }) => {
  const [hidden, setHidden] = useState(false);
  if (hidden || !src) return null;
  return (
    <div
      className={cn(
        'mt-2.5 overflow-hidden rounded-[14px] border max-h-[380px]',
        isDark ? 'border-white/[0.1] bg-white/[0.03]' : 'border-black/[0.08] bg-zinc-100'
      )}
    >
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
        className="w-full h-full max-h-[380px] object-cover"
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
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setVisibleAllLimit(30);
  }, [topicLabel]);

  const divider = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-[#8e8e93]' : 'text-[#737373]';
  const iconBtn = isDark
    ? 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.08]'
    : 'text-[#52525b] hover:text-black hover:bg-black/[0.05]';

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

  const handleToggleLike = (id: string) => {
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = (item: DiscoverFeedItem) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    onBookmark(item);
  };

  const handleShare = async (item: DiscoverFeedItem) => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: item.title, url: item.url });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard?.writeText(item.url);
      onDownloaded?.('Link copied');
    } catch {
      window.open(item.url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadItem = (item: DiscoverFeedItem) => {
    const md = itemToMarkdown(item);
    triggerBlobDownload(`${safeFileSlug(item.title)}.md`, md, 'text/markdown;charset=utf-8');
    onDownloaded?.(`Saved ${item.platformLabel} markdown`);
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
    onDownloaded?.(`Exported ${visibleItems.length} posts`);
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
      <div>
        <div className={cn('flex items-center justify-between px-4 py-3 border-b', divider)}>
          <Thinking
            size="sm"
            isDark={isDark}
            words={['Pulling YouTube & TikTok', 'Checking X & Reddit', 'Reading News & RSS', 'Scanning Hacker News']}
          />
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn('flex gap-3 px-4 py-3.5 border-b animate-pulse', divider)}>
            <div className={cn('size-9 rounded-full shrink-0', isDark ? 'bg-white/[0.09]' : 'bg-zinc-200')} />
            <div className="flex-1 space-y-2 pt-0.5">
              <div className={cn('h-3 w-28 rounded-full', isDark ? 'bg-white/[0.08]' : 'bg-zinc-200')} />
              <div className={cn('h-3.5 w-full rounded-full', isDark ? 'bg-white/[0.07]' : 'bg-zinc-200')} />
              <div className={cn('h-3.5 w-4/5 rounded-full', isDark ? 'bg-white/[0.05]' : 'bg-zinc-200/80')} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className={cn('px-4 py-10 text-center space-y-3 border-b', divider)}>
        <p className="text-[14px] font-medium">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className={cn(
            'inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-[13px] font-semibold cursor-pointer',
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
    <div>
      {/* Minimal Meta-style stream toolbar */}
      <div className={cn('flex items-center justify-between gap-2 px-3.5 py-1.5 border-b font-threads', divider)}>
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn('font-toon text-[12px] font-semibold truncate', isDark ? 'text-sky-300' : 'text-sky-600')}>{topicLabel}</span>
          {loading && <Thinking size="sm" isDark={isDark} words={['Refreshing']} />}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {onAddRssFeed && (
            <button
              type="button"
              onClick={() => setRssOpen((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 h-6.5 px-2 rounded-full text-[10.5px] font-bold cursor-pointer transition-colors',
                rssOpen
                  ? isDark
                    ? 'bg-orange-400 text-zinc-950'
                    : 'bg-orange-500 text-white'
                  : iconBtn
              )}
              title="Manage RSS feeds"
            >
              <Rss className="size-3" strokeWidth={2.2} />
              <span>RSS</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportFeed('md')}
            disabled={visibleItems.length === 0}
            className={cn(
              'inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-40',
              iconBtn
            )}
            title="Export feed as Markdown"
            aria-label="Export feed"
          >
            <Download className="size-3.5" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className={cn(
              'inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50',
              iconBtn
            )}
            title="Refresh feed"
            aria-label="Refresh feed"
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} strokeWidth={2} />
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
            className={cn('overflow-hidden border-b', divider)}
          >
            <div className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold">Manage RSS &amp; YouTube feeds</span>
                <button
                  type="button"
                  onClick={() => setRssOpen(false)}
                  className={cn('size-7 rounded-full flex items-center justify-center cursor-pointer', iconBtn)}
                  aria-label="Close RSS panel"
                >
                  <X className="size-3.5" strokeWidth={2.3} />
                </button>
              </div>

              <div
                className={cn(
                  'flex items-center gap-2 rounded-full border pl-3.5 pr-1 h-9.5',
                  isDark ? 'bg-white/[0.04] border-white/[0.12]' : 'bg-zinc-50 border-black/[0.1]'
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
                  placeholder="https://hnrss.org/frontpage or YouTube RSS…"
                  className="flex-1 min-w-0 bg-transparent outline-none text-[13px] placeholder:text-zinc-400"
                />
                <button
                  type="button"
                  onClick={() => void handleSubscribeRss()}
                  disabled={!rssUrlDraft.trim() || rssBusy}
                  className={cn(
                    'h-7.5 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40',
                    isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                  )}
                >
                  {rssBusy ? <Spinner size="sm" /> : <Plus className="size-3.5" strokeWidth={2.4} />}
                  Add
                </button>
              </div>

              {rssErr && <p className={cn('text-[12px] font-medium', muted)}>{rssErr}</p>}

              <div className="space-y-1.5">
                <div className={cn('text-[11px] font-semibold', muted)}>
                  Built-in sources ({BUILTIN_DEFAULT_RSS.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BUILTIN_DEFAULT_RSS.map((feed) => (
                    <a
                      key={feed.url}
                      href={feed.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        'inline-flex items-center gap-1 h-6.5 px-2.5 rounded-full border text-[11px] font-medium transition-colors',
                        isDark
                          ? 'border-white/[0.1] text-zinc-200 hover:bg-white/[0.06]'
                          : 'border-black/[0.08] text-zinc-700 hover:bg-zinc-100'
                      )}
                    >
                      <span>{feed.label}</span>
                    </a>
                  ))}
                </div>
              </div>

              {rssFeeds.length > 0 && (
                <div className={cn('space-y-1.5 pt-2 border-t', divider)}>
                  <div className={cn('text-[11px] font-semibold', muted)}>Custom ({rssFeeds.length})</div>
                  {rssFeeds.map((feed) => (
                    <div key={feed.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                      <div className="min-w-0">
                        <span className="font-semibold truncate block">{feed.title}</span>
                        <span className={cn('text-[11px] truncate block', muted)}>{feed.url}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveRssFeed?.(feed.id)}
                        className={cn('size-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer', iconBtn)}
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
        <div className={cn('flex items-center gap-1 overflow-x-auto no-scrollbar px-3.5 py-1.5 border-b font-threads', divider)}>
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
                  'shrink-0 h-6.5 px-2.5 rounded-full text-[10.5px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1',
                  active
                    ? isDark
                      ? 'bg-sky-400 text-zinc-950 border-sky-400'
                      : 'bg-sky-600 text-white border-sky-600'
                    : isDark
                      ? 'bg-transparent text-zinc-300 border-white/[0.12] hover:bg-white/[0.06]'
                      : 'bg-transparent text-zinc-700 border-black/[0.1] hover:bg-zinc-100'
                )}
              >
                <span>{tab.label}</span>
                {count > 0 && (
                  <span className={cn('text-[9.5px] tabular-nums', active ? 'opacity-75' : muted)}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Authentic Threads by Meta single-column post stream */}
      <div className="font-threads">
        {visibleItems.map((item, idx) => {
          const liked = likedIds.has(item.id);
          const saved = savedIds.has(item.id);
          const likeCount = (item.score || 0) + (liked ? 1 : 0);
          const replyCount = item.comments || 0;
          const timeStr = formatRelativeTime(item.publishedAt);
          const handle = (item.author || item.platformLabel).replace(/^@/, '');

          const badgeNode =
            item.platform === 'x' ? (
              <XGlyph className="size-3" />
            ) : item.platform === 'youtube' ? (
              <Play className="size-3 fill-current ml-0.5" />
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
              handle.slice(0, 1).toUpperCase()
            );

          return (
            <motion.article
              key={`${item.id}-${item.url || idx}`}
              initial={{ opacity: 0, y: 5 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.15, delay: Math.min(idx * 0.012, 0.1), ease: EASE_OUT },
              }}
              className={cn(
                'flex gap-2.5 px-3.5 py-2.5 border-b transition-colors',
                divider,
                isDark ? 'hover:bg-white/[0.018]' : 'hover:bg-black/[0.012]'
              )}
            >
              {/* Left Avatar Column */}
              <div className="flex flex-col items-center shrink-0 pt-0.5">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    'size-8 rounded-full border inline-flex items-center justify-center text-[10.5px] font-bold font-toon select-none',
                    avatarColorClass(item.platform, isDark)
                  )}
                  aria-label={item.platformLabel}
                >
                  {badgeNode}
                </a>
                {item.video && (
                  <span
                    className={cn(
                      'w-[2px] flex-1 mt-1.5 rounded-full min-h-[14px]',
                      isDark ? 'bg-white/[0.14]' : 'bg-black/[0.1]'
                    )}
                    aria-hidden="true"
                  />
                )}
              </div>

              {/* Right Post Content Column */}
              <div className="flex-1 min-w-0">
                {/* Post header: handle + time + open icon */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] leading-tight">
                    <span
                      className={cn(
                        'font-extrabold truncate tracking-[-0.01em]',
                        handleAccentClass(item.platform, isDark)
                      )}
                    >
                      {handle}
                    </span>
                    {timeStr && (
                      <span className={cn('text-[10.5px] font-semibold tabular-nums shrink-0', muted)}>
                        {timeStr}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadItem(item);
                      }}
                      className={cn('size-6 rounded-full flex items-center justify-center cursor-pointer transition-colors', iconBtn)}
                      aria-label="Download markdown"
                      title="Download Markdown"
                    >
                      <Download className="size-3" strokeWidth={2} />
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className={cn('size-6 rounded-full flex items-center justify-center transition-colors', iconBtn)}
                      aria-label="Open original"
                      title="Open original"
                    >
                      <ArrowUpRight className="size-3.5" strokeWidth={2} />
                    </a>
                  </div>
                </div>

                {/* Clickable headline + snippet body */}
                <div
                  onClick={() => onRead?.(item)}
                  className={cn('mt-0.5 space-y-0.5', onRead && 'cursor-pointer')}
                >
                  <p
                    className={cn(
                      'text-[13px] leading-[1.35] tracking-[-0.005em] font-bold',
                      isDark ? 'text-[#f3f5f7]' : 'text-[#111827]'
                    )}
                  >
                    {item.title}
                  </p>
                  {item.snippet && !item.video && (
                    <p className={cn('text-[11.5px] leading-[1.38] line-clamp-3 font-medium', muted)}>
                      {item.snippet}
                    </p>
                  )}
                </div>

                {/* Media attachment */}
                {item.thumbnailUrl && !item.video && (
                  <div onClick={() => onRead?.(item)} className={cn(onRead && 'cursor-pointer')}>
                    <SafeThreadsMedia src={item.thumbnailUrl} isDark={isDark} />
                  </div>
                )}

                {item.video && (
                  <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                    <ThreadVideoPlayer
                      url={item.url}
                      title={item.title}
                      thumbnailUrl={item.thumbnailUrl}
                      video={item.video}
                      isDark={isDark}
                      onDiscuss={() => onDiscuss(item)}
                      onBookmark={() => handleSave(item)}
                    />
                  </div>
                )}

                {/* Domain subtitle for articles without media */}
                {!item.video && item.domain && (
                  <div className={cn('mt-1 text-[10.5px] font-medium truncate', muted)}>{item.domain}</div>
                )}

                {/* Signature Threads by Meta Action Row */}
                <div className="mt-1.5 -ml-1.5 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(item.id)}
                    aria-label={liked ? 'Unlike' : 'Like'}
                    className={cn(
                      'h-7 px-1.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold tabular-nums cursor-pointer transition-colors',
                      liked ? 'text-[#ff3040]' : iconBtn
                    )}
                  >
                    <Heart
                      className={cn('size-[15px]', liked && 'fill-[#ff3040]')}
                      strokeWidth={1.9}
                    />
                    {likeCount > 0 && <span>{formatCompactCount(likeCount)}</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDiscuss(item)}
                    aria-label="Discuss"
                    className={cn(
                      'h-7 px-1.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold tabular-nums cursor-pointer transition-colors',
                      iconBtn
                    )}
                  >
                    <MessageCircle className="size-[15px]" strokeWidth={1.9} />
                    {replyCount > 0 && <span>{formatCompactCount(replyCount)}</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSave(item)}
                    aria-label="Save"
                    title="Save"
                    className={cn(
                      'h-7 px-1.5 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors',
                      saved ? (isDark ? 'text-sky-300' : 'text-sky-600') : iconBtn
                    )}
                  >
                    <Bookmark
                      className={cn('size-[15px]', saved && 'fill-current')}
                      strokeWidth={1.9}
                    />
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
              </div>
            </motion.article>
          );
        })}
      </div>

      {remainingAllCount > 0 && (
        <div className={cn('flex justify-center py-4 border-b font-threads', divider)}>
          <button
            type="button"
            onClick={() => setVisibleAllLimit((n) => n + 30)}
            className={cn(
              'h-8 px-4 rounded-full border text-[11.5px] font-bold transition-colors cursor-pointer',
              isDark
                ? 'border-sky-400/30 text-sky-300 hover:bg-sky-400/10'
                : 'border-sky-300 text-sky-700 hover:bg-sky-50'
            )}
          >
            Load more ({remainingAllCount})
          </button>
        </div>
      )}
    </div>
  );
};
