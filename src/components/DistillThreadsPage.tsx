import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChevronLeft,
  Globe,
  Heart,
  Home,
  MessageCircle,
  PlaySquare,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '@/lib/apiBase';
import { getAuthHeaders } from '@/lib/firebase';
import {
  DEFAULT_THREAD_TOPICS,
  DistillThreadsStore,
  initDistillThreadsCloudSync,
  onDistillThreadsUpdated,
  type ChatHistorySnapshot,
  type ThreadEntry,
} from '@/lib/distillThreadsStore';
import { drawerSpring, EASE_OUT } from '@/lib/motion-tokens';
import { onSavedItemsUpdated, SavedItemsStore, type SavedLibraryItem } from '@/lib/savedItemsStore';
import { cn } from '@/lib/utils';
import { parseVideoUrl, type ThreadVideoSearchItem } from '@/lib/videoEmbeds';
import { ChatThreadsSwitcher } from './ChatThreadsSwitcher';
import { getPreferredDefaultModel, type ModelOption } from './GrokModelPicker';
import { ThreadsDiscoverFeed, type DiscoverFeedItem } from './ThreadsDiscoverFeed';
import { ThreadsOnboarding } from './ThreadsOnboarding';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { ThreadVideosView } from './ThreadVideosView';
import { ThreadsReaderView, type ThreadsReaderTarget } from './ThreadsReaderView';
import { EmptyState } from './ui/empty-state';
import { DailyTop3ThreadCard } from './studyFeed/DailyTop3ThreadCard';
import { StudyFeedView } from './studyFeed/StudyFeedView';

const PageExtractModal = lazy(() =>
  import('./PageExtractModal').then((m) => ({ default: m.PageExtractModal }))
);

type CenterMode = 'home' | 'study' | 'videos' | 'bookmarks';

interface DistillThreadsPageProps {
  isDark: boolean;
  chatThreads: ChatHistorySnapshot[];
  selectedModel?: ModelOption;
  onSelectModel?: (model: ModelOption) => void;
  onSwitchToChat: () => void;
  onOpenChatThread?: (threadId: string) => void;
  onChatWithPage?: (url: string, title: string, extractedMarkdown: string, userQuestion?: string) => void;
  onStudyPage?: (url: string, title: string, extractedMarkdown: string) => void;
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function formatRelativeTime(ts?: number): string {
  if (!ts) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

async function safeReadJson(res: Response): Promise<{ ok: boolean; data: any; error?: string }> {
  try {
    const data = await res.json();
    return { ok: res.ok, data, error: data?.error };
  } catch {
    return { ok: false, data: null, error: `HTTP ${res.status}` };
  }
}

export const DistillThreadsPage: React.FC<DistillThreadsPageProps> = ({
  isDark,
  selectedModel,
  onSwitchToChat,
  onChatWithPage,
  onStudyPage,
}) => {
  const [state, setState] = useState(() => DistillThreadsStore.getState());
  const [bookmarks, setBookmarks] = useState<SavedLibraryItem[]>(() => SavedItemsStore.getAll());
  const activeModel = selectedModel || getPreferredDefaultModel();

  const [centerMode, setCenterMode] = useState<CenterMode>('home');
  const [activeFeedTab, setActiveFeedTab] = useState<string>('for-you');

  const [discoverItems, setDiscoverItems] = useState<DiscoverFeedItem[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverKeyLoaded, setDiscoverKeyLoaded] = useState<string>('');

  const [topicsModalOpen, setTopicsModalOpen] = useState(false);
  const [topicMenuOpen, setTopicMenuOpen] = useState(false);
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);

  const [extractorState, setExtractorState] = useState<{ open: boolean; url: string | null }>({
    open: false,
    url: null,
  });
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());

  const [bookmarkQuery, setBookmarkQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topicMenuRef = useRef<HTMLDivElement>(null);
  const [readerTarget, setReaderTarget] = useState<ThreadsReaderTarget | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 2400);
  };

  useEffect(() => {
    const unsubThreads = onDistillThreadsUpdated(() => setState(DistillThreadsStore.getState()));
    const unsubSaved = onSavedItemsUpdated(() => setBookmarks(SavedItemsStore.getAll()));
    void initDistillThreadsCloudSync();
    void SavedItemsStore.syncFromFirestore().catch(() => {});
    return () => {
      unsubThreads();
      unsubSaved();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!topicMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (topicMenuRef.current && !topicMenuRef.current.contains(e.target as Node)) {
        setTopicMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTopicMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [topicMenuOpen]);

  const getTopicLabel = (topicKey: string) => {
    if (topicKey === 'for-you') return 'For you';
    return DEFAULT_THREAD_TOPICS.find((t) => t.id === topicKey)?.label || topicKey;
  };

  const fetchDiscoverFeed = async (
    topicKey: string,
    topicsOverride?: string[],
    customRssOverride?: string[],
    forceRefresh = false
  ) => {
    const topicsList = topicsOverride && topicsOverride.length > 0 ? topicsOverride : state.selectedTopics;
    const rssUrls = customRssOverride ?? state.rssFeeds.map((f) => f.url);
    const cacheKey = `${topicKey}:${topicsList.join(',')}:${rssUrls.length}`;
    setDiscoverLoading(true);
    setDiscoverError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/threads/discover', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topics: topicsList,
          activeTopic: topicKey,
          limit: 160,
          minPerPlatform: 15,
          forceRefresh,
          customRssUrls: rssUrls,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && Array.isArray(json.data?.items)) {
        setDiscoverItems(json.data.items);
        setDiscoverKeyLoaded(cacheKey);
      } else {
        setDiscoverError(json.error || 'Could not load fresh posts right now.');
      }
    } catch {
      setDiscoverError('Network error while loading feed.');
    } finally {
      setDiscoverLoading(false);
    }
  };

  useEffect(() => {
    if (centerMode !== 'home' || !state.onboardingDone) return;
    const key = `${activeFeedTab}:${state.selectedTopics.join(',')}:${state.rssFeeds.length}`;
    if (discoverKeyLoaded === key && discoverItems.length > 0) return;
    void fetchDiscoverFeed(activeFeedTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerMode, activeFeedTab, state.onboardingDone, state.selectedTopics.join(','), state.rssFeeds.length]);

  const feedLinkEntries = useMemo(
    () => state.entries.filter((e) => Boolean(e.link?.url || e.link?.video)),
    [state.entries]
  );

  const videosCount = useMemo(
    () =>
      feedLinkEntries.filter((e) => Boolean(e.link?.video || (e.link?.url && parseVideoUrl(e.link.url)))).length,
    [feedLinkEntries]
  );

  const filteredBookmarks = useMemo(() => {
    const q = bookmarkQuery.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        (b.text || '').toLowerCase().includes(q) ||
        (b.notes || '').toLowerCase().includes(q)
    );
  }, [bookmarks, bookmarkQuery]);

  const openExtractor = (url?: string | null) => {
    setExtractorState({ open: true, url: url || null });
  };

  const handleDeleteEntry = (entryId: string) => {
    DistillThreadsStore.deleteEntry(entryId);
    showNotice('Removed');
  };

  const openReaderForDiscover = (item: DiscoverFeedItem) => {
    setReaderTarget({
      kind: 'discover',
      id: item.id,
      title: item.title,
      url: item.url,
      domain: item.domain,
      platform: item.platform,
      platformLabel: item.platformLabel,
      topic: item.topic,
      author: item.author,
      publishedAt: item.publishedAt,
      snippet: item.snippet,
      imageUrl: item.thumbnailUrl,
      video: item.video,
    });
  };

  const openReaderForEntry = (entry: ThreadEntry) => {
    const linkVid = entry.link?.video || (entry.link?.url ? parseVideoUrl(entry.link.url) : null);
    setReaderTarget({
      kind: 'entry',
      id: entry.id,
      title: entry.link?.title || entry.text.split('\n')[0].slice(0, 140),
      url: entry.link?.url,
      domain: entry.link?.domain,
      platformLabel: linkVid?.platformLabel || entry.link?.domain || 'Saved',
      publishedAt: entry.createdAt,
      snippet: entry.link?.summary || entry.link?.description || entry.text,
      summary: entry.link?.summary,
      imageUrl: entry.link?.image,
      video: linkVid
        ? {
            platform: linkVid.platform,
            platformLabel: linkVid.platformLabel,
            embedUrl: linkVid.embedUrl,
            directVideoUrl: linkVid.directVideoUrl,
            thumbnailUrl: entry.link?.image,
            aspectRatio: linkVid.aspectRatio,
          }
        : undefined,
      entry,
    });
  };

  const openReaderForBookmark = (b: SavedLibraryItem) => {
    const domain = extractDomain(b.url);
    const vid = parseVideoUrl(b.url);
    setReaderTarget({
      kind: 'bookmark',
      id: b.id,
      title: b.title,
      url: b.url,
      domain,
      platformLabel: domain,
      topic: b.tags?.[0],
      publishedAt: b.savedAt || b.updatedAt,
      snippet: b.notes || b.text,
      summary: b.text,
      imageUrl: b.thumbnail,
      video: vid
        ? {
            platform: vid.platform,
            platformLabel: vid.platformLabel,
            embedUrl: vid.embedUrl,
            directVideoUrl: vid.directVideoUrl,
            thumbnailUrl: b.thumbnail,
            aspectRatio: vid.aspectRatio,
          }
        : undefined,
    });
  };

  const handleBookmarkDiscoverItem = (item: DiscoverFeedItem) => {
    void SavedItemsStore.saveItem({
      title: item.title,
      url: item.url,
      text: item.snippet || `${item.platformLabel} post`,
      thumbnail: item.thumbnailUrl,
      tags: [item.platform, item.topic, 'feed'],
    });
    showNotice('Saved');
  };

  const handleBookmarkVideo = (item: ThreadVideoSearchItem) => {
    void SavedItemsStore.saveItem({
      title: item.title,
      url: item.url,
      text: item.snippet || `${item.platformLabel} video`,
      thumbnail: item.thumbnailUrl,
      tags: ['video', item.platform, 'feed'],
    });
    showNotice('Saved video');
  };

  const handlePostVideoToFeed = (item: ThreadVideoSearchItem) => {
    const domain = extractDomain(item.url);
    const created = DistillThreadsStore.addEntry({
      text: item.title,
      listId: 'everything',
      agentId: state.agents[0]?.id || 'neo',
      tags: ['video', item.platform],
    });
    DistillThreadsStore.updateEntryLink(created.id, {
      url: item.url,
      domain,
      title: item.title,
      description: item.snippet,
      image: item.thumbnailUrl,
      summary: item.snippet,
      video: {
        platform: item.platform,
        platformLabel: item.platformLabel,
        embedUrl: item.embedUrl,
        directVideoUrl: item.directVideoUrl,
        thumbnailUrl: item.thumbnailUrl,
        duration: item.duration,
        author: item.author,
        aspectRatio: item.aspectRatio,
      },
      ingestedAt: Date.now(),
    });
    setCenterMode('home');
    showNotice(`Posted ${item.platformLabel} video`);
  };

  const handleDiscussInChat = (title: string, url?: string, context?: string) => {
    if (onChatWithPage) {
      const body = [context || '', url ? `Source: ${url}` : ''].filter(Boolean).join('\n\n');
      onChatWithPage(url || '', title, body);
      return;
    }
    openExtractor(url || null);
  };

  const handleShareUrl = async (title: string, url: string) => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard?.writeText(url);
      showNotice('Link copied');
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  // Authentic Threads by Meta colors
  const pageBg = isDark ? 'bg-[#0a0a0a] text-[#f3f5f7]' : 'bg-white text-black';
  const railBg = isDark ? 'bg-[#0a0a0a] border-white/[0.1]' : 'bg-white border-black/[0.08]';
  const divider = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-[#8e8e93]' : 'text-[#737373]';
  const iconBtn = isDark
    ? 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.08]'
    : 'text-[#52525b] hover:text-black hover:bg-black/[0.05]';
  const activeNav = isDark
    ? 'bg-white/[0.09] text-white font-semibold'
    : 'bg-black/[0.05] text-black font-semibold';
  const primaryBtn = isDark
    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
    : 'bg-black text-white hover:bg-zinc-800';

  const renderLeftRailContent = (isMobileDrawer = false) => (
    <div className="flex flex-col h-full overflow-y-auto px-3 py-4 gap-2 select-none">
      {isMobileDrawer && (
        <div className="flex items-center justify-between px-2 pb-2">
          <span className="text-[16px] font-bold tracking-[-0.025em]">Threads</span>
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(false)}
            className={cn('size-8 rounded-full flex items-center justify-center cursor-pointer transition-colors', iconBtn)}
            aria-label="Close menu"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>
      )}

      <nav className="space-y-1" aria-label="Threads navigation">
        {([
          { id: 'home', label: 'For you', icon: Home, count: 0 },
          { id: 'videos', label: 'Videos', icon: PlaySquare, count: videosCount },
          { id: 'bookmarks', label: 'Saved', icon: Bookmark, count: bookmarks.length },
          { id: 'study', label: 'Study', icon: BookOpen, count: 0 },
        ] as const).map((item) => {
          const Icon = item.icon;
          const active = centerMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setCenterMode(item.id);
                setLeftDrawerOpen(false);
              }}
              className={cn(
                'w-full flex items-center justify-between px-3 h-9.5 rounded-xl text-[13px] tracking-[-0.005em] transition-colors cursor-pointer',
                active ? activeNav : cn(muted, 'font-semibold hover:bg-black/[0.04] dark:hover:bg-white/[0.06]')
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="size-[18px] shrink-0" strokeWidth={active ? 2.3 : 1.9} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count > 0 && (
                <span className={cn('text-[10.5px] font-bold tabular-nums', muted)}>{item.count}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className={cn('pt-2 mt-2 border-t', divider)}>
        <button
          type="button"
          onClick={() => {
            setLeftDrawerOpen(false);
            openExtractor(null);
          }}
          className={cn(
            'w-full flex items-center justify-center gap-1.5 h-9 rounded-full text-[12px] font-bold cursor-pointer transition-colors',
            primaryBtn
          )}
        >
          <Globe className="size-3.5" strokeWidth={2.2} />
          <span>Extract URL</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className={cn('flex flex-col h-full w-full overflow-hidden font-threads', pageBg)}>
      {/* Minimal Threads Top Header */}
      <header className={cn('shrink-0 h-13 px-3 sm:px-5 flex items-center justify-between gap-2 relative z-30 border-b', divider)}>
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(true)}
            className={cn(
              'lg:hidden size-8.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition-colors',
              iconBtn
            )}
            aria-label="Open menu"
            title="Open menu"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              className="size-5"
              aria-hidden="true"
            >
              <path d="M4 8h16" />
              <path d="M4 16h11" />
            </svg>
          </button>
        </div>

        <div className="md:absolute md:left-1/2 md:-translate-x-1/2 pointer-events-none flex items-center justify-center min-w-0">
          <ChatThreadsSwitcher
            active="threads"
            isDark={isDark}
            onChange={(view) => {
              if (view === 'chat') onSwitchToChat();
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => openExtractor(null)}
          aria-label="Extract URL"
          title="Extract URL"
          className={cn('size-8.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition-colors', iconBtn)}
        >
          <Globe className="size-[19px]" strokeWidth={1.9} />
        </button>
      </header>

      {/* Body: compact left nav + centered 640px Threads stream column */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <aside className={cn('hidden lg:flex lg:flex-col w-56 shrink-0 border-r', railBg)}>
          {renderLeftRailContent(false)}
        </aside>

        <main className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
          <AnimatePresence>
            {notice && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.15, ease: EASE_OUT } }}
                exit={{ opacity: 0, y: -6, scale: 0.96, transition: { duration: 0.1 } }}
                className={cn(
                  'absolute top-3 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full text-[12.5px] font-semibold shadow-lg',
                  isDark ? 'bg-white text-black' : 'bg-black text-white'
                )}
              >
                {notice}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Edge-to-edge on mobile, crisp bordered 640px column on desktop (exact Threads by Meta frame) */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className={cn('max-w-[640px] mx-auto min-h-full sm:border-x', divider)}>
              {/* Topic Tabs inside the Threads column */}
              {centerMode === 'home' && (
                <div className={cn('sticky top-0 z-20 flex items-center border-b backdrop-blur-md', divider, isDark ? 'bg-[#0a0a0a]/92' : 'bg-white/92')}>
                  <div className="relative flex-1 min-w-0">
                    <div
                      className="flex items-center overflow-x-auto no-scrollbar px-2"
                      role="tablist"
                      aria-label="Feed topics"
                    >
                      {(['for-you', ...state.selectedTopics] as string[]).map((tabKey) => {
                        const isActive = activeFeedTab === tabKey;
                        const label = getTopicLabel(tabKey);
                        return (
                          <button
                            key={tabKey}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => setActiveFeedTab(tabKey)}
                            className={cn(
                              'relative shrink-0 px-2.5 h-9.5 flex items-center justify-center text-[12.5px] font-toon tracking-[0.005em] cursor-pointer transition-colors whitespace-nowrap',
                              isActive
                                ? isDark
                                  ? 'text-sky-300 font-semibold'
                                  : 'text-sky-600 font-semibold'
                                : cn(muted, 'font-medium hover:text-black dark:hover:text-white')
                            )}
                          >
                            <span>{label}</span>
                            {isActive && (
                              <motion.span
                                layoutId="threads-meta-underline"
                                transition={{ duration: 0.18, ease: EASE_OUT }}
                                className={cn(
                                  'absolute bottom-0 left-2 right-2 h-[2px] rounded-full',
                                  isDark ? 'bg-sky-300' : 'bg-sky-500'
                                )}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div ref={topicMenuRef} className="relative shrink-0 pr-2 flex items-center">
                    <button
                      type="button"
                      onClick={() => setTopicMenuOpen((v) => !v)}
                      aria-label="More options"
                      aria-haspopup="menu"
                      aria-expanded={topicMenuOpen}
                      className={cn('size-8 rounded-full flex items-center justify-center cursor-pointer transition-colors', iconBtn)}
                    >
                      <Plus
                        className={cn('size-4.5 transition-transform duration-150', topicMenuOpen && 'rotate-45')}
                        strokeWidth={2}
                      />
                    </button>

                    <AnimatePresence>
                      {topicMenuOpen && (
                        <motion.div
                          role="menu"
                          initial={{ opacity: 0, y: -4, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.13, ease: EASE_OUT } }}
                          exit={{ opacity: 0, y: -4, scale: 0.97, transition: { duration: 0.1 } }}
                          className={cn(
                            'absolute right-2 top-10 w-48 rounded-2xl border p-1.5 shadow-xl z-40',
                            isDark ? 'bg-[#181818] border-white/[0.12] text-white' : 'bg-white border-black/[0.1] text-black'
                          )}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTopicMenuOpen(false);
                              setTopicsModalOpen(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 h-9.5 rounded-xl text-[13.5px] font-medium cursor-pointer hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <Plus className="size-4 opacity-75" strokeWidth={2} />
                            <span>Customize topics</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTopicMenuOpen(false);
                              openExtractor(null);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 h-9.5 rounded-xl text-[13.5px] font-medium cursor-pointer hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <Globe className="size-4 opacity-75" strokeWidth={2} />
                            <span>Extract URL</span>
                          </button>
                          <div className={cn('my-1 border-t', divider)} />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTopicMenuOpen(false);
                              setCenterMode('videos');
                            }}
                            className="w-full flex items-center gap-2.5 px-3 h-9.5 rounded-xl text-[13.5px] font-medium cursor-pointer hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <PlaySquare className="size-4 opacity-75" strokeWidth={2} />
                            <span>Videos</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTopicMenuOpen(false);
                              setCenterMode('bookmarks');
                            }}
                            className="w-full flex items-center gap-2.5 px-3 h-9.5 rounded-xl text-[13.5px] font-medium cursor-pointer hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <Bookmark className="size-4 opacity-75" strokeWidth={2} />
                            <span>Saved</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTopicMenuOpen(false);
                              setCenterMode('study');
                            }}
                            className="w-full flex items-center gap-2.5 px-3 h-9.5 rounded-xl text-[13.5px] font-medium cursor-pointer hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <BookOpen className="size-4 opacity-75" strokeWidth={2} />
                            <span>Study Feed</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              )}

              <AnimatePresence mode="wait" initial={false}>
                {centerMode === 'home' && (
                  <motion.div
                    key={`discover-${activeFeedTab}-${state.onboardingDone ? 'ready' : 'onboard'}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.15 } }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  >
                    {!state.onboardingDone ? (
                      <div className="px-4">
                        <ThreadsOnboarding
                          isDark={isDark}
                          initialTopics={state.selectedTopics}
                          mode="onboarding"
                          onSave={(topics) => {
                            DistillThreadsStore.completeOnboarding(topics);
                            showNotice('Feed ready');
                            void fetchDiscoverFeed('for-you', topics);
                          }}
                        />
                      </div>
                    ) : (
                      <div>
                        {/* User-added video & extracted link posts rendered natively in the Threads stream */}
                        {activeFeedTab === 'for-you' && feedLinkEntries.length > 0 && (
                          <div>
                            {feedLinkEntries.slice(0, 6).map((entry) => {
                              const link = entry.link!;
                              const entryVid = link.video || parseVideoUrl(link.url);
                              const liked = likedIds.has(entry.id);
                              return (
                                <article
                                  key={entry.id}
                                  className={cn('flex gap-2.5 px-3.5 py-2.5 border-b', divider)}
                                >
                                  <div className="flex flex-col items-center shrink-0 pt-0.5">
                                    <span
                                      className={cn(
                                        'size-8 rounded-full font-toon inline-flex items-center justify-center text-[11px] font-bold',
                                        isDark ? 'bg-amber-400 text-zinc-950' : 'bg-orange-500 text-white'
                                      )}
                                    >
                                      {(entryVid?.platformLabel || link.domain).slice(0, 1).toUpperCase()}
                                    </span>
                                  </div>

                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] leading-tight">
                                        <span className={cn('font-extrabold truncate', isDark ? 'text-amber-300' : 'text-orange-600')}>
                                          {entryVid?.platformLabel || link.domain}
                                        </span>
                                        <span className={cn('text-[10.5px] font-semibold shrink-0 tabular-nums', muted)}>
                                          {formatRelativeTime(entry.createdAt)}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteEntry(entry.id)}
                                        className={cn('size-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors', iconBtn)}
                                        aria-label="Remove post"
                                      >
                                        <Trash2 className="size-3" strokeWidth={2} />
                                      </button>
                                    </div>

                                    <p
                                      onClick={() => openReaderForEntry(entry)}
                                      className="mt-0.5 text-[13px] font-bold leading-[1.35] cursor-pointer hover:underline"
                                    >
                                      {link.title || entry.text}
                                    </p>

                                    {entryVid ? (
                                      <div className="mt-2.5">
                                        <ThreadVideoPlayer
                                          url={link.url}
                                          title={link.title}
                                          thumbnailUrl={link.image}
                                          video={{
                                            platform: entryVid.platform,
                                            platformLabel: entryVid.platformLabel,
                                            embedUrl: entryVid.embedUrl,
                                            directVideoUrl: entryVid.directVideoUrl,
                                            thumbnailUrl: link.image,
                                            aspectRatio: entryVid.aspectRatio,
                                          }}
                                          isDark={isDark}
                                          autoExpand
                                          onDiscuss={() =>
                                            handleDiscussInChat(link.title, link.url, link.summary || link.description)
                                          }
                                          onBookmark={() => {
                                            void SavedItemsStore.saveItem({
                                              title: link.title,
                                              url: link.url,
                                              text: link.summary || link.description || '',
                                              thumbnail: link.image,
                                              tags: ['video', 'feed'],
                                            });
                                            showNotice('Saved video');
                                          }}
                                        />
                                      </div>
                                    ) : (
                                      <>
                                        {link.summary && (
                                          <p className={cn('mt-0.5 text-[11.5px] leading-[1.38] font-medium line-clamp-3', muted)}>
                                            {link.summary}
                                          </p>
                                        )}
                                        <div className="mt-1.5 -ml-1.5 flex items-center gap-0.5">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLikedIds((prev) => {
                                                const next = new Set(prev);
                                                if (next.has(entry.id)) next.delete(entry.id);
                                                else next.add(entry.id);
                                                return next;
                                              })
                                            }
                                            className={cn(
                                              'h-7 px-1.5 rounded-full inline-flex items-center cursor-pointer transition-colors',
                                              liked ? 'text-[#ff3040]' : iconBtn
                                            )}
                                            aria-label="Like"
                                          >
                                            <Heart className={cn('size-[15px]', liked && 'fill-[#ff3040]')} strokeWidth={1.9} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleDiscussInChat(link.title, link.url, link.summary || link.description)
                                            }
                                            className={cn('h-7 px-1.5 rounded-full inline-flex items-center cursor-pointer transition-colors', iconBtn)}
                                            aria-label="Discuss"
                                          >
                                            <MessageCircle className="size-[15px]" strokeWidth={1.9} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => void handleShareUrl(link.title, link.url)}
                                            className={cn('h-7 px-1.5 rounded-full inline-flex items-center cursor-pointer transition-colors', iconBtn)}
                                            aria-label="Share"
                                          >
                                            <Send className="size-[14.5px]" strokeWidth={1.9} />
                                          </button>
                                          <a
                                            href={link.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={cn('h-7 px-1.5 rounded-full inline-flex items-center transition-colors', iconBtn)}
                                            aria-label="Open"
                                          >
                                            <ArrowUpRight className="size-[14.5px]" strokeWidth={2} />
                                          </a>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        )}

                        {activeFeedTab === 'for-you' && (
                          <DailyTop3ThreadCard
                            isDark={isDark}
                            onNotice={showNotice}
                            onDiscuss={(title, url, context) => handleDiscussInChat(title, url, context)}
                          />
                        )}

                        <ThreadsDiscoverFeed
                          items={discoverItems}
                          loading={discoverLoading}
                          error={discoverError}
                          topicLabel={activeFeedTab === 'for-you' ? 'Latest' : getTopicLabel(activeFeedTab)}
                          isDark={isDark}
                          rssFeeds={state.rssFeeds}
                          onAddRssFeed={(feed) => {
                            const created = DistillThreadsStore.addRssFeed(feed);
                            const nextUrls = [
                              created.url,
                              ...state.rssFeeds.filter((f) => f.id !== created.id).map((f) => f.url),
                            ];
                            void fetchDiscoverFeed(activeFeedTab, undefined, nextUrls, true);
                          }}
                          onRemoveRssFeed={(id) => {
                            const nextUrls = state.rssFeeds.filter((f) => f.id !== id).map((f) => f.url);
                            DistillThreadsStore.removeRssFeed(id);
                            showNotice('Removed RSS feed');
                            void fetchDiscoverFeed(activeFeedTab, undefined, nextUrls, true);
                          }}
                          onRefresh={() => void fetchDiscoverFeed(activeFeedTab, undefined, undefined, true)}
                          onRead={openReaderForDiscover}
                          onDiscuss={(item) => handleDiscussInChat(item.title, item.url, item.snippet)}
                          onBookmark={handleBookmarkDiscoverItem}
                          onDownloaded={(msg) => showNotice(msg)}
                        />
                      </div>
                    )}
                  </motion.div>
                )}

                {centerMode === 'study' && (
                  <motion.div
                    key="study-feed"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.15 } }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                    className="px-3.5 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => setCenterMode('home')}
                      className={cn('inline-flex items-center gap-1 px-2 h-8 rounded-full text-[13px] font-semibold cursor-pointer mb-2', iconBtn)}
                    >
                      <ChevronLeft className="size-4" strokeWidth={2.1} />
                      <span>For you</span>
                    </button>
                    <StudyFeedView
                      isDark={isDark}
                      onNotice={showNotice}
                      onReadArticle={(item) =>
                        openReaderForDiscover({
                          id: `study-${item.url}`,
                          platform: 'rss',
                          platformLabel: item.domain,
                          topic: 'study',
                          title: item.title,
                          snippet: item.snippet,
                          url: item.url,
                          domain: item.domain,
                        })
                      }
                      onDiscuss={(title, url, context) => handleDiscussInChat(title, url, context)}
                    />
                  </motion.div>
                )}

                {centerMode === 'videos' && (
                  <motion.div
                    key="videos"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.15 } }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                    className="px-3.5 py-4"
                  >
                    <ThreadVideosView
                      entries={feedLinkEntries}
                      isDark={isDark}
                      onPostVideoToThread={handlePostVideoToFeed}
                      onBookmarkVideo={handleBookmarkVideo}
                      onOpenEntry={openReaderForEntry}
                    />
                  </motion.div>
                )}

                {centerMode === 'bookmarks' && (
                  <motion.div
                    key="bookmarks"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.15 } }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  >
                    <div className={cn('px-3.5 py-2.5 border-b space-y-2', divider)}>
                      <h1 className={cn('font-toon text-[15px] font-semibold tracking-[-0.01em]', isDark ? 'text-violet-300' : 'text-violet-600')}>Saved</h1>
                      <div
                        className={cn(
                          'flex items-center gap-2 h-8.5 px-3 rounded-full border',
                          isDark ? 'bg-white/[0.04] border-white/[0.1]' : 'bg-zinc-100/70 border-black/[0.06]'
                        )}
                      >
                        <Search className={cn('size-3.5 shrink-0', muted)} strokeWidth={2} />
                        <input
                          type="text"
                          value={bookmarkQuery}
                          onChange={(e) => setBookmarkQuery(e.target.value)}
                          placeholder="Search saved…"
                          className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] placeholder:text-[#8e8e93]"
                        />
                      </div>
                    </div>

                    {filteredBookmarks.length === 0 ? (
                      <div className="px-4 py-8">
                        <EmptyState
                          isDark={isDark}
                          icon={Bookmark}
                          title="Nothing saved yet"
                          description="Bookmark any post or paste a video link in For you to keep it here."
                        />
                      </div>
                    ) : (
                      <div>
                        {filteredBookmarks.map((b) => {
                          const domain = extractDomain(b.url);
                          return (
                            <article
                              key={b.id}
                              onClick={() => openReaderForBookmark(b)}
                              className={cn(
                                'flex gap-2.5 px-3.5 py-2.5 border-b cursor-pointer transition-colors',
                                divider,
                                isDark ? 'hover:bg-white/[0.018]' : 'hover:bg-black/[0.012]'
                              )}
                            >
                              <span
                                className={cn(
                                  'size-8 rounded-full font-toon shrink-0 inline-flex items-center justify-center text-[11px] font-bold',
                                  isDark ? 'bg-violet-400/20 text-violet-300' : 'bg-violet-100 text-violet-700'
                                )}
                              >
                                {domain.slice(0, 1).toUpperCase()}
                              </span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0 text-[11.5px]">
                                    <span className={cn('font-extrabold truncate', isDark ? 'text-violet-300' : 'text-violet-700')}>{domain}</span>
                                    <span className={cn('text-[10.5px] font-semibold shrink-0 tabular-nums', muted)}>
                                      {formatRelativeTime(b.savedAt || b.updatedAt)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    <a
                                      href={b.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={cn('size-6 rounded-full flex items-center justify-center', iconBtn)}
                                      aria-label="Open original"
                                    >
                                      <ArrowUpRight className="size-3.5" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void SavedItemsStore.removeItem(b.id)}
                                      className={cn('size-6 rounded-full flex items-center justify-center cursor-pointer', iconBtn)}
                                      aria-label="Remove"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                </div>
                                <p className="mt-0.5 text-[13px] font-bold leading-[1.35]">{b.title}</p>
                                {b.text && (
                                  <p className={cn('mt-0.5 text-[11.5px] font-medium line-clamp-2 leading-[1.38]', muted)}>
                                    {b.text.replace(/[#*`]/g, '')}
                                  </p>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </main>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {leftDrawerOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.16 } }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                className="absolute inset-0 bg-black/65"
                onClick={() => setLeftDrawerOpen(false)}
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0, transition: drawerSpring }}
                exit={{ x: '-100%', transition: { duration: 0.15, ease: EASE_OUT } }}
                className={cn('relative w-[240px] max-w-[74vw] h-full border-r shadow-xl', railBg)}
              >
                {renderLeftRailContent(true)}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Manage Feed Topics Modal */}
      <AnimatePresence>
        {topicsModalOpen && (
          <ThreadsOnboarding
            isDark={isDark}
            initialTopics={state.selectedTopics}
            mode="manage"
            onClose={() => setTopicsModalOpen(false)}
            onSave={(topics) => {
              DistillThreadsStore.completeOnboarding(topics);
              setTopicsModalOpen(false);
              if (activeFeedTab !== 'for-you' && !topics.includes(activeFeedTab)) {
                setActiveFeedTab('for-you');
              }
              showNotice('Updated topics');
              void fetchDiscoverFeed('for-you', topics);
            }}
          />
        )}
      </AnimatePresence>

      {/* Moved URL / Website Extractor Modal inside Threads */}
      {extractorState.open && (
        <Suspense fallback={null}>
          <PageExtractModal
            isOpen={extractorState.open}
            url={extractorState.url}
            isDark={isDark}
            onClose={() => setExtractorState({ open: false, url: null })}
            onChatWithPage={(pageUrl, title, extractedMarkdown, userQuestion) => {
              setExtractorState({ open: false, url: null });
              onChatWithPage?.(pageUrl, title, extractedMarkdown, userQuestion);
            }}
            onStudyPage={(pageUrl, title, extractedMarkdown) => {
              setExtractorState({ open: false, url: null });
              onStudyPage?.(pageUrl, title, extractedMarkdown);
            }}
          />
        </Suspense>
      )}

      {/* Full-Screen Editorial Reader */}
      <AnimatePresence>
        {readerTarget && (
          <ThreadsReaderView
            target={readerTarget}
            queue={
              readerTarget.kind === 'discover'
                ? discoverItems
                    .filter((item) => !item.video)
                    .map((item) => ({
                      kind: 'discover' as const,
                      id: item.id,
                      title: item.title,
                      url: item.url,
                      domain: item.domain,
                      platform: item.platform,
                      platformLabel: item.platformLabel,
                      topic: item.topic,
                      author: item.author,
                      publishedAt: item.publishedAt,
                      snippet: item.snippet,
                      imageUrl: item.thumbnailUrl,
                      video: item.video,
                    }))
                : readerTarget.kind === 'bookmark'
                  ? bookmarks.map((b) => {
                      const domain = extractDomain(b.url);
                      return {
                        kind: 'bookmark' as const,
                        id: b.id,
                        title: b.title,
                        url: b.url,
                        domain,
                        platformLabel: domain,
                        topic: b.tags?.[0],
                        publishedAt: b.savedAt || b.updatedAt,
                        snippet: b.notes || b.text,
                        summary: b.text,
                        imageUrl: b.thumbnail,
                      };
                    })
                  : feedLinkEntries.map((entry) => ({
                      kind: 'entry' as const,
                      id: entry.id,
                      title: entry.link?.title || entry.text.split('\n')[0].slice(0, 140),
                      url: entry.link?.url,
                      domain: entry.link?.domain,
                      platformLabel: entry.link?.domain || 'Saved',
                      publishedAt: entry.createdAt,
                      snippet: entry.link?.summary || entry.link?.description || entry.text,
                      summary: entry.link?.summary,
                      imageUrl: entry.link?.image,
                      entry,
                    }))
            }
            isDark={isDark}
            isBookmarked={Boolean(readerTarget.url && bookmarks.some((b) => b.url === readerTarget.url))}
            isTargetBookmarked={(item) => Boolean(item.url && bookmarks.some((b) => b.url === item.url))}
            selectedModel={activeModel.geminiModel || activeModel.id}
            onClose={() => setReaderTarget(null)}
            onSelectTarget={(next) => setReaderTarget(next)}
            onNotice={showNotice}
            onBookmark={(item) => {
              const cur = item || readerTarget;
              if (!cur.url) return;
              void SavedItemsStore.saveItem({
                title: cur.title,
                url: cur.url,
                text: cur.summary || cur.snippet || cur.title,
                thumbnail: cur.imageUrl,
                tags: [cur.topic || 'feed', 'reader'],
              });
              showNotice('Saved');
            }}
            onDiscuss={(customQuestion, item) => {
              const cur = item || readerTarget;
              setReaderTarget(null);
              handleDiscussInChat(cur.title, cur.url, customQuestion || cur.summary || cur.snippet);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
