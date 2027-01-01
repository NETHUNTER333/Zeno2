import React, { useMemo, useState } from 'react';
import { Bookmark, MessageSquare, Play, Search, Video, X } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '@/lib/apiBase';
import { getAuthHeaders } from '@/lib/firebase';
import type { ThreadEntry } from '@/lib/distillThreadsStore';
import { EASE_OUT } from '@/lib/motion-tokens';
import {
  parseVideoUrl,
  PLATFORM_LABELS,
  type ThreadVideoSearchItem,
} from '@/lib/videoEmbeds';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { EmptyState } from './ui/empty-state';
import { Spinner } from './ui/loader';

type FilterPlatform =
  | 'all'
  | 'reddit'
  | 'x'
  | 'instagram'
  | 'threads'
  | 'bilibili'
  | 'youtube'
  | 'tiktok';

const PLATFORM_FILTERS: Array<{ id: FilterPlatform; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'x', label: 'X' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'threads', label: 'Threads' },
  { id: 'bilibili', label: 'Bilibili' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
];

interface ThreadVideosViewProps {
  entries: ThreadEntry[];
  isDark: boolean;
  onPostVideoToThread: (item: ThreadVideoSearchItem) => void;
  onBookmarkVideo: (item: ThreadVideoSearchItem) => void;
  onOpenEntry: (entry: ThreadEntry) => void;
}

export const ThreadVideosView: React.FC<ThreadVideosViewProps> = ({
  entries,
  isDark,
  onPostVideoToThread,
  onBookmarkVideo,
  onOpenEntry,
}) => {
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<FilterPlatform>('all');
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ThreadVideoSearchItem[]>([]);
  const [activeVideo, setActiveVideo] = useState<ThreadVideoSearchItem | null>(null);

  const surfaceBg = isDark
    ? 'bg-[#111114] border-white/[0.09]'
    : 'bg-white border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.03)]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  // Extract all playable video links already posted inside Threads
  const timelineVideos = useMemo<Array<{ item: ThreadVideoSearchItem; entry: ThreadEntry }>>(() => {
    const out: Array<{ item: ThreadVideoSearchItem; entry: ThreadEntry }> = [];
    for (const e of entries) {
      const url = e.link?.url;
      if (!url) continue;
      const parsed = parseVideoUrl(url);
      if (!e.link?.video && !parsed) continue;
      const vid = e.link?.video;
      const plat = vid?.platform || parsed?.platform || 'direct';
      out.push({
        entry: e,
        item: {
          id: `entry-${e.id}`,
          platform: plat,
          platformLabel: vid?.platformLabel || parsed?.platformLabel || PLATFORM_LABELS[plat],
          title: e.link?.title || e.text.slice(0, 80) || 'Video post',
          url,
          embedUrl: vid?.embedUrl || parsed?.embedUrl,
          directVideoUrl: vid?.directVideoUrl || parsed?.directVideoUrl,
          thumbnailUrl: vid?.thumbnailUrl || e.link?.image,
          author: vid?.author || e.link?.domain,
          duration: vid?.duration,
          snippet: e.link?.summary || e.text,
          aspectRatio: vid?.aspectRatio || parsed?.aspectRatio || '16/9',
        },
      });
    }
    return out;
  }, [entries]);

  const filteredTimelineVideos = useMemo(
    () =>
      platform === 'all'
        ? timelineVideos
        : timelineVideos.filter((x) => x.item.platform === platform),
    [timelineVideos, platform]
  );

  const runSearch = async (targetQuery?: string, targetPlatform?: FilterPlatform) => {
    const q = (targetQuery ?? query).trim();
    const p = targetPlatform ?? platform;
    if (!q) return;

    setError(null);
    setHasSearched(true);

    // Instant client-side playback when the user pastes any video/post URL
    const directParsed = parseVideoUrl(q);
    if (directParsed) {
      const instantItem: ThreadVideoSearchItem = {
        id: `url-${Date.now()}`,
        platform: directParsed.platform,
        platformLabel: directParsed.platformLabel,
        title: `${directParsed.platformLabel} post`,
        url: directParsed.originalUrl,
        embedUrl: directParsed.embedUrl,
        directVideoUrl: directParsed.directVideoUrl,
        aspectRatio: directParsed.aspectRatio,
      };
      setActiveVideo(instantItem);
      setResults([instantItem]);

      // Enrich metadata in background via backend
      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: directParsed.originalUrl }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok) {
            const enriched: ThreadVideoSearchItem = {
              ...instantItem,
              title: data.title || instantItem.title,
              thumbnailUrl: data.image || data.video?.thumbnailUrl,
              author: data.video?.author || data.domain,
              duration: data.video?.duration,
              directVideoUrl: data.video?.directVideoUrl || instantItem.directVideoUrl,
              embedUrl: data.video?.embedUrl || instantItem.embedUrl,
              snippet: data.summary || data.description,
              aspectRatio: data.video?.aspectRatio || instantItem.aspectRatio,
            };
            setActiveVideo(enriched);
            setResults([enriched]);
          }
        }
      } catch {
        // Keep instant player working
      }
      return;
    }

    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/threads/videos/search', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, platform: p }),
      });
      const json = await res.json();
      if (res.ok && json?.ok && Array.isArray(json.items)) {
        setResults(json.items);
        if (json.items.length > 0) {
          setActiveVideo(json.items[0]);
        }
      } else {
        setError(json?.error || 'Could not pull videos right now.');
        setResults([]);
      }
    } catch {
      setError('Network error while pulling videos.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      key="videos"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
      className="max-w-3xl mx-auto space-y-5 pb-10"
    >
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-xl font-bold tracking-[-0.025em]">Videos</h1>
        <p className={`text-[13px] ${muted}`}>
          Pull videos by topic or paste any link from Reddit, X, Instagram, Threads, Bilibili, YouTube, or TikTok.
        </p>
      </div>

      {/* Rounded-pill Search / Paste URL Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
        className={`flex items-center gap-2 h-11 pl-4 pr-1.5 rounded-full border transition-colors ${surfaceBg} ${
          isDark ? 'focus-within:border-white/[0.24]' : 'focus-within:border-black/[0.2]'
        }`}
      >
        <Search className={`size-4 shrink-0 ${muted}`} strokeWidth={2.1} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a topic or paste a Reddit, X, Instagram, Bilibili, Threads URL…"
          className="flex-1 min-w-0 bg-transparent text-[13.5px] font-medium outline-none placeholder:text-zinc-400"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setHasSearched(false);
              setResults([]);
              setError(null);
            }}
            className={`size-7 rounded-full flex items-center justify-center cursor-pointer ${
              isDark ? 'text-zinc-400 hover:bg-white/[0.08]' : 'text-zinc-500 hover:bg-zinc-100'
            }`}
            aria-label="Clear"
          >
            <X className="size-3.5" strokeWidth={2.2} />
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className={`h-8 px-4 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors disabled:opacity-40 shrink-0 ${
            isDark
              ? 'bg-white text-zinc-950 hover:bg-zinc-200'
              : 'bg-zinc-900 text-white hover:bg-zinc-800'
          }`}
        >
          {loading ? <Spinner size="sm" /> : 'Play'}
        </button>
      </form>

      {/* Platform Filter Pills */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
        <div
          className={`inline-flex items-center gap-0.5 p-[3px] rounded-full ${
            isDark ? 'bg-white/[0.07]' : 'bg-[#f4f4f5]'
          }`}
        >
          {PLATFORM_FILTERS.map((pf) => {
            const active = platform === pf.id;
            return (
              <button
                key={pf.id}
                type="button"
                onClick={() => {
                  setPlatform(pf.id);
                  if (query.trim() && !parseVideoUrl(query.trim())) {
                    void runSearch(query, pf.id);
                  }
                }}
                className={`h-7 px-3 rounded-full text-[11.5px] whitespace-nowrap cursor-pointer transition-all ${
                  active
                    ? isDark
                      ? 'bg-[#1c1c1f] text-white font-semibold ring-1 ring-white/[0.08] shadow-sm'
                      : 'bg-white text-zinc-950 font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200 font-medium'
                      : 'text-zinc-500 hover:text-zinc-900 font-medium'
                }`}
              >
                {pf.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className={`p-3.5 rounded-2xl border text-[12.5px] font-medium ${surfaceBg} ${muted}`}>
          {error}
        </div>
      )}

      {/* Active Stage Player */}
      {activeVideo && (
        <div className={`rounded-[28px] border p-4 sm:p-5 space-y-3 ${surfaceBg}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14.5px] font-bold tracking-[-0.015em] leading-snug">
                {activeVideo.title}
              </div>
              {activeVideo.author && (
                <div className={`text-[12px] font-medium mt-0.5 ${muted}`}>
                  {activeVideo.platformLabel} · {activeVideo.author}
                  {activeVideo.duration ? ` · ${activeVideo.duration}` : ''}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveVideo(null)}
              className={`size-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                isDark ? 'text-zinc-400 hover:bg-white/[0.08]' : 'text-zinc-500 hover:bg-zinc-100'
              }`}
              aria-label="Close player"
            >
              <X className="size-3.5" strokeWidth={2.2} />
            </button>
          </div>

          <ThreadVideoPlayer
            key={activeVideo.id + activeVideo.url}
            url={activeVideo.url}
            title={activeVideo.title}
            thumbnailUrl={activeVideo.thumbnailUrl}
            video={{
              platform: activeVideo.platform,
              platformLabel: activeVideo.platformLabel,
              embedUrl: activeVideo.embedUrl,
              directVideoUrl: activeVideo.directVideoUrl,
              thumbnailUrl: activeVideo.thumbnailUrl,
              duration: activeVideo.duration,
              author: activeVideo.author,
              aspectRatio: activeVideo.aspectRatio,
            }}
            isDark={isDark}
            autoExpand
            onDiscuss={() => onPostVideoToThread(activeVideo)}
            onBookmark={() => onBookmarkVideo(activeVideo)}
          />

          {activeVideo.snippet && (
            <p className={`text-[12.5px] leading-relaxed ${muted}`}>
              {activeVideo.snippet}
            </p>
          )}
        </div>
      )}

      {/* Search Results Grid */}
      {hasSearched && (
        <div className="space-y-3">
          <div className={`text-[12px] font-bold px-0.5 ${muted}`}>
            {loading ? 'Pulling videos…' : `Results (${results.length})`}
          </div>
          {!loading && results.length === 0 ? (
            <EmptyState
              compact
              isDark={isDark}
              icon={Video}
              title="No playable videos found"
              description="Try another topic, pick All platforms, or paste a direct post URL above."
            />
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5 sm:gap-3.5">
              {results.map((item) => {
                const isActive = activeVideo?.url === item.url;
                return (
                  <div
                    key={item.id}
                    className={`rounded-[28px] border p-3 flex flex-col gap-2.5 transition-colors ${surfaceBg} ${
                      isActive
                        ? isDark
                          ? 'border-white/[0.28]'
                          : 'border-black/[0.28]'
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveVideo(item)}
                      className="group relative aspect-video w-full overflow-hidden rounded-xl bg-zinc-900 cursor-pointer flex items-center justify-center"
                    >
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                        />
                      ) : (
                        <Video className="size-7 text-zinc-500" strokeWidth={1.6} />
                      )}
                      <div className="absolute inset-0 bg-black/25 group-hover:bg-black/35 transition-colors" />
                      <span className="relative z-10 size-9 rounded-full bg-white/92 text-zinc-950 flex items-center justify-center shadow">
                        <Play className="size-4 ml-0.5 fill-zinc-950" strokeWidth={1.5} />
                      </span>
                      <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-black/70 text-white text-[10.5px] font-semibold">
                        {item.platformLabel}
                      </span>
                      {item.duration && (
                        <span className="absolute bottom-2 right-2 z-10 px-1.5 py-0.5 rounded-full bg-black/75 text-white text-[10.5px] font-semibold tabular-nums">
                          {item.duration}
                        </span>
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1 px-0.5">
                      <button
                        type="button"
                        onClick={() => setActiveVideo(item)}
                        className="text-left text-[13px] font-semibold leading-snug line-clamp-2 hover:underline cursor-pointer"
                      >
                        {item.title}
                      </button>
                      {item.author && (
                        <div className={`text-[11.5px] truncate ${muted}`}>{item.author}</div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onPostVideoToThread(item)}
                        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                          isDark
                            ? 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]'
                            : 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200/80'
                        }`}
                      >
                        <MessageSquare className="size-3" strokeWidth={2.1} />
                        Post &amp; discuss
                      </button>
                      <button
                        type="button"
                        onClick={() => onBookmarkVideo(item)}
                        className={`size-7 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
                          isDark
                            ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                            : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100'
                        }`}
                        title="Save to Bookmarks"
                        aria-label="Save to Bookmarks"
                      >
                        <Bookmark className="size-3.5" strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Timeline Videos Shelf */}
      {!hasSearched && (
        <div className="space-y-3">
          <div className={`text-[12px] font-bold px-0.5 ${muted}`}>
            From your threads ({filteredTimelineVideos.length})
          </div>
          {filteredTimelineVideos.length === 0 ? (
            <EmptyState
              isDark={isDark}
              icon={Video}
              title="No videos in your threads yet"
              description="Search a topic above or paste any video link from Reddit, X, Instagram, Threads, Bilibili, YouTube, or TikTok."
            />
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5 sm:gap-3.5">
              {filteredTimelineVideos.map(({ item, entry }) => (
                <div key={item.id} className={`rounded-[28px] border p-3 flex flex-col gap-2.5 ${surfaceBg}`}>
                  <ThreadVideoPlayer
                    url={item.url}
                    title={item.title}
                    thumbnailUrl={item.thumbnailUrl}
                    video={{
                      platform: item.platform,
                      platformLabel: item.platformLabel,
                      embedUrl: item.embedUrl,
                      directVideoUrl: item.directVideoUrl,
                      thumbnailUrl: item.thumbnailUrl,
                      duration: item.duration,
                      author: item.author,
                      aspectRatio: item.aspectRatio,
                    }}
                    isDark={isDark}
                    compact
                    showActions={false}
                  />
                  <div className="px-0.5 space-y-1">
                    <div className="text-[13px] font-semibold line-clamp-2">{item.title}</div>
                    <div className={`text-[11.5px] flex items-center justify-between gap-2 ${muted}`}>
                      <span className="truncate">{item.platformLabel}</span>
                      <button
                        type="button"
                        onClick={() => onOpenEntry(entry)}
                        className="font-semibold hover:underline cursor-pointer shrink-0"
                      >
                        Open thread
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
};
