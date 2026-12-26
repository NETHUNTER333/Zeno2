import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GalleryVerticalEnd,
  Home,
  Link2,
  ListTodo,
  MessageSquare,
  PlaySquare,
  Plus,
  Search,
  Sparkles,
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
  pickRelevantAgent,
  type ChatHistorySnapshot,
  type DistillAgent,
  type EngagementStyle,
  type PlannerRepeat,
  type SidecarBriefArtifact,
  type ThreadEntry,
  type ThreadReplySource,
} from '@/lib/distillThreadsStore';
import { drawerSpring, EASE_OUT } from '@/lib/motion-tokens';
import { onSavedItemsUpdated, SavedItemsStore, type SavedLibraryItem } from '@/lib/savedItemsStore';
import { ChatThreadsSwitcher } from './ChatThreadsSwitcher';
import { getPreferredDefaultModel, type ModelOption } from './GrokModelPicker';
import { MathMarkdown } from './MathMarkdown';
import { ThreadsDiscoverFeed, type DiscoverFeedItem } from './ThreadsDiscoverFeed';
import { ThreadsOnboarding } from './ThreadsOnboarding';
import { AgentQuestion } from './ui/agent-question';
import { Badge } from './ui/badge';
import { Bubble, BubbleContent, BubbleGroup } from './ui/bubble';
import { EmptyState } from './ui/empty-state';
import { Spinner, Thinking } from './ui/loader';
import {
  LiquidGlassPromptInput,
  type ComposerAttachmentItem,
  type PromptMenuMode,
} from './ui/liquid-glass-prompt-input';
import { Segmented } from './ui/segmented-control';
import { Trace, TraceCollapsible, TraceLine } from './ui/trace';
import { parseVideoUrl, type ThreadVideoSearchItem } from '@/lib/videoEmbeds';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { ThreadVideosView } from './ThreadVideosView';
import { ThreadsReaderView, type ThreadsReaderTarget } from './ThreadsReaderView';

type CenterMode = 'home' | 'list' | 'videos' | 'planner' | 'bookmarks' | 'chats';
type PlannerFilter = 'today' | 'scheduled' | 'all' | 'completed';

interface SidecarTab {
  id: string;
  kind: 'hub' | 'entry' | 'brief' | 'calendar';
  title: string;
  entryId?: string;
  briefId?: string;
}

interface DistillThreadsPageProps {
  isDark: boolean;
  chatThreads: ChatHistorySnapshot[];
  selectedModel?: ModelOption;
  onSelectModel?: (model: ModelOption) => void;
  onSwitchToChat: () => void;
  onOpenChatThread?: (threadId: string) => void;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const URL_REGEX = /https?:\/\/[^\s<>"')]+/i;

function getAgentMonogram(name: string): string {
  const clean = name.trim();
  if (!clean) return 'A';
  if (clean.toUpperCase() === 'MP3') return 'M3';
  if (clean.length <= 2) return clean.toUpperCase();
  return clean[0].toUpperCase();
}

function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatDayDivider(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}`;
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function safeReadJson(res: Response): Promise<{ ok: boolean; data: any; error?: string }> {
  try {
    const data = await res.json();
    return { ok: res.ok, data, error: data?.error };
  } catch {
    return { ok: false, data: null, error: `HTTP ${res.status}` };
  }
}

const SafeEntryLinkThumb: React.FC<{ src: string; monoTile: string }> = ({ src, monoTile }) => {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <div className={`size-8 rounded-full flex items-center justify-center shrink-0 border ${monoTile}`}>
        <Link2 className="size-3.5 opacity-75" strokeWidth={2} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) {
          setFailed(true);
        }
      }}
      onError={() => setFailed(true)}
      className="w-12 h-9 rounded-xl object-cover shrink-0 grayscale contrast-105"
    />
  );
};

export const DistillThreadsPage: React.FC<DistillThreadsPageProps> = ({
  isDark,
  chatThreads,
  selectedModel,
  onSelectModel,
  onSwitchToChat,
  onOpenChatThread,
}) => {
  const [state, setState] = useState(() => DistillThreadsStore.getState());
  const [bookmarks, setBookmarks] = useState<SavedLibraryItem[]>(() => SavedItemsStore.getAll());
  const [localModel, setLocalModel] = useState<ModelOption>(() => getPreferredDefaultModel());
  const activeModel = selectedModel || localModel;
  const handleSelectModel = (model: ModelOption) => {
    setLocalModel(model);
    onSelectModel?.(model);
  };

  const [centerMode, setCenterMode] = useState<CenterMode>('home');
  const [activeFeedTab, setActiveFeedTab] = useState<string>('for-you');
  const [activeListId, setActiveListId] = useState<string>('ideas');
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth());
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [showAllAgents, setShowAllAgents] = useState(false);

  const [discoverItems, setDiscoverItems] = useState<DiscoverFeedItem[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverKeyLoaded, setDiscoverKeyLoaded] = useState<string>('');
  const [topicsModalOpen, setTopicsModalOpen] = useState(false);

  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [sidecarOpen, setSidecarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1100 : true
  );
  const [sidecarTabs, setSidecarTabs] = useState<SidecarTab[]>([
    { id: 'hub', kind: 'hub', title: 'Context' },
  ]);
  const [activeSidecarTabId, setActiveSidecarTabId] = useState<string>('hub');
  const [sidecarSearch, setSidecarSearch] = useState('');
  const [briefLoadingKind, setBriefLoadingKind] = useState<string | null>(null);

  const [composerText, setComposerText] = useState('');
  const [composerAgentId, setComposerAgentId] = useState<string>('auto');
  const [isSending, setIsSending] = useState(false);
  const [pendingEntryIds, setPendingEntryIds] = useState<Set<string>>(() => new Set());
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const monthPickerRef = useRef<HTMLDivElement>(null);

  const [sidecarReplyText, setSidecarReplyText] = useState('');
  const [sidecarReplyBusy, setSidecarReplyBusy] = useState(false);

  const [plannerFilter, setPlannerFilter] = useState<PlannerFilter>('today');
  const [newTodoTitle, setNewTodoTitle] = useState('');
  const [newTodoDue, setNewTodoDue] = useState<string>(todayIso());
  const [newTodoRepeat, setNewTodoRepeat] = useState<PlannerRepeat>('none');
  const [newTodoHigh, setNewTodoHigh] = useState(false);

  const [bookmarkQuery, setBookmarkQuery] = useState('');
  const [chatQuery, setChatQuery] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [readerTarget, setReaderTarget] = useState<ThreadsReaderTarget | null>(null);

  // Modals
  const [editingAgent, setEditingAgent] = useState<DistillAgent | null>(null);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [agentDraftName, setAgentDraftName] = useState('');
  const [agentDraftArchetype, setAgentDraftArchetype] = useState('');
  const [agentDraftPersona, setAgentDraftPersona] = useState('');
  const [agentDraftGoals, setAgentDraftGoals] = useState('');
  const [agentDraftStyle, setAgentDraftStyle] = useState<EngagementStyle>('relevant');
  const [agentDraftTraits, setAgentDraftTraits] = useState('');
  const [agentDraftKeywords, setAgentDraftKeywords] = useState('');

  const [createListOpen, setCreateListOpen] = useState(false);
  const [listDraftName, setListDraftName] = useState('');
  const [listDraftDesc, setListDraftDesc] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 2800);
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
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    if (!monthPickerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (monthPickerRef.current && !monthPickerRef.current.contains(e.target as Node)) {
        setMonthPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [monthPickerOpen]);

  const setEntryPending = (entryId: string, pending: boolean) => {
    setPendingEntryIds((prev) => {
      const next = new Set(prev);
      if (pending) next.add(entryId);
      else next.delete(entryId);
      return next;
    });
  };

  const getTopicLabel = (topicKey: string) => {
    if (topicKey === 'for-you') return 'For you';
    if (topicKey === 'following') return 'Following';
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
    if (centerMode !== 'home' || activeFeedTab === 'following' || !state.onboardingDone) return;
    const key = `${activeFeedTab}:${state.selectedTopics.join(',')}:${state.rssFeeds.length}`;
    if (discoverKeyLoaded === key && discoverItems.length > 0) return;
    void fetchDiscoverFeed(activeFeedTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerMode, activeFeedTab, state.onboardingDone, state.selectedTopics.join(','), state.rssFeeds.length]);

  const agentById = useMemo(
    () => new Map(state.agents.map((a) => [a.id, a])),
    [state.agents]
  );
  const listById = useMemo(
    () => new Map(state.lists.map((l) => [l.id, l])),
    [state.lists]
  );

  const monthCountsForYear = useMemo(() => {
    const counts = Array<number>(12).fill(0);
    const bump = (ts: number) => {
      const d = new Date(ts);
      if (d.getFullYear() === selectedYear) counts[d.getMonth()] += 1;
    };
    state.entries.forEach((e) => bump(e.createdAt));
    bookmarks.forEach((b) => bump(b.savedAt || b.updatedAt));
    chatThreads.forEach((c) => bump(c.updatedAt || c.createdAt));
    return counts;
  }, [state.entries, bookmarks, chatThreads, selectedYear]);

  const activeMonthKey = `${selectedYear}-${selectedMonth}`;
  const activeMonthCount = monthCountsForYear[selectedMonth] || 0;
  const videosCount = useMemo(
    () =>
      state.entries.filter((e) => Boolean(e.link?.video || (e.link?.url && parseVideoUrl(e.link.url)))).length,
    [state.entries]
  );

  const visibleEntries = useMemo(() => {
    const base =
      centerMode === 'list'
        ? state.entries.filter((e) => e.listId === activeListId)
        : state.entries;
    if (centerMode === 'home') {
      return base.filter((e) => monthKey(e.createdAt) === activeMonthKey);
    }
    return base;
  }, [state.entries, centerMode, activeListId, activeMonthKey]);

  const groupedEntries = useMemo(() => {
    const groups: Array<{ dayLabel: string; key: string; items: ThreadEntry[] }> = [];
    const seen = new Map<string, number>();
    for (const e of visibleEntries) {
      const d = new Date(e.createdAt);
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const idx = seen.get(k);
      if (idx === undefined) {
        seen.set(k, groups.length);
        groups.push({ dayLabel: formatDayDivider(e.createdAt), key: k, items: [e] });
      } else {
        groups[idx].items.push(e);
      }
    }
    return groups;
  }, [visibleEntries]);

  const openTodosCount = useMemo(
    () => state.todos.filter((t) => !t.completed).length,
    [state.todos]
  );

  const filteredTodos = useMemo(() => {
    const today = todayIso();
    return state.todos.filter((t) => {
      if (plannerFilter === 'completed') return t.completed;
      if (t.completed) return false;
      if (plannerFilter === 'today') return !t.dueDate || t.dueDate <= today;
      if (plannerFilter === 'scheduled') return Boolean(t.dueDate);
      return true;
    });
  }, [state.todos, plannerFilter]);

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

  const filteredChats = useMemo(() => {
    const q = chatQuery.trim().toLowerCase();
    const sorted = [...chatThreads].sort(
      (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
    );
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.preview || '').toLowerCase().includes(q)
    );
  }, [chatThreads, chatQuery]);

  const sidecarSearchResults = useMemo(() => {
    const q = sidecarSearch.trim().toLowerCase();
    if (!q) return null;
    return {
      entries: state.entries
        .filter((e) => e.text.toLowerCase().includes(q) || (e.link?.title || '').toLowerCase().includes(q))
        .slice(0, 6),
      bookmarks: bookmarks
        .filter(
          (b) =>
            b.title.toLowerCase().includes(q) ||
            b.url.toLowerCase().includes(q) ||
            (b.text || '').toLowerCase().includes(q)
        )
        .slice(0, 6),
      chats: chatThreads
        .filter((c) => c.title.toLowerCase().includes(q) || (c.preview || '').toLowerCase().includes(q))
        .slice(0, 6),
    };
  }, [sidecarSearch, state.entries, bookmarks, chatThreads]);

  const openEntryTab = (entry: ThreadEntry) => {
    const id = `entry:${entry.id}`;
    setSidecarTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, kind: 'entry', title: entry.link?.title || entry.text.slice(0, 24), entryId: entry.id }]
    );
    setActiveSidecarTabId(id);
    setSidecarOpen(true);
  };

  const openBriefTab = (brief: SidecarBriefArtifact) => {
    const id = `brief:${brief.id}`;
    setSidecarTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, kind: 'brief', title: brief.title.slice(0, 24), briefId: brief.id }]
    );
    setActiveSidecarTabId(id);
    setSidecarOpen(true);
  };

  const openCalendarTab = () => {
    setSidecarTabs((prev) =>
      prev.some((t) => t.id === 'calendar')
        ? prev
        : [...prev, { id: 'calendar', kind: 'calendar', title: 'Schedule' }]
    );
    setActiveSidecarTabId('calendar');
    setSidecarOpen(true);
  };

  const closeSidecarTab = (id: string) => {
    if (id === 'hub') return;
    setSidecarTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeSidecarTabId === id) {
        setActiveSidecarTabId(next[next.length - 1]?.id || 'hub');
      }
      return next;
    });
  };

  const handleSubmitEntry = async (
    overrideText?: string,
    modes: PromptMenuMode[] = [],
    attachments: ComposerAttachmentItem[] = []
  ) => {
    const baseText = (overrideText ?? composerText).trim();
    const attachmentNote =
      attachments.length > 0
        ? `[Attached: ${attachments.map((a) => a.file.name).join(', ')}]`
        : '';
    const raw = [baseText, attachmentNote].filter(Boolean).join('\n');
    if (!raw || isSending) return;
    setIsSending(true);
    setComposerText('');
    const modePrefix = modes.length > 0 ? `[Mode: ${modes.join(', ')}] ` : '';
    const modelId = activeModel.geminiModel || activeModel.id;
    const forceSearch = modes.includes('Search');

    const targetListId = activeListId || 'ideas';
    const targetListName = listById.get(targetListId)?.name || 'Ideas';
    const chosenAgent = pickRelevantAgent(
      raw,
      state.agents,
      composerAgentId === 'auto' ? undefined : composerAgentId
    );
    const created = DistillThreadsStore.addEntry({
      text: raw,
      listId: targetListId,
      agentId: chosenAgent.id,
    });
    setEntryPending(created.id, true);

    if (centerMode === 'home') {
      setActiveFeedTab('following');
      setSelectedYear(new Date().getFullYear());
      setSelectedMonth(new Date().getMonth());
    } else if (centerMode !== 'list') {
      setCenterMode('home');
      setActiveFeedTab('following');
      setSelectedYear(new Date().getFullYear());
      setSelectedMonth(new Date().getMonth());
    }

    try {
      const headers = await getAuthHeaders();
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId: targetListId,
        chatThreads,
        savedItems: bookmarks,
      });

      const urlMatch = raw.match(URL_REGEX);
      if (urlMatch) {
        const detectedUrl = urlMatch[0];
        const instantVideo = parseVideoUrl(detectedUrl);
        if (instantVideo) {
          DistillThreadsStore.updateEntryLink(created.id, {
            url: instantVideo.originalUrl,
            domain: (() => {
              try {
                return new URL(instantVideo.originalUrl).hostname.replace(/^www\./, '');
              } catch {
                return instantVideo.platformLabel;
              }
            })(),
            title: `${instantVideo.platformLabel} video`,
            video: {
              platform: instantVideo.platform,
              platformLabel: instantVideo.platformLabel,
              embedUrl: instantVideo.embedUrl,
              directVideoUrl: instantVideo.directVideoUrl,
              aspectRatio: instantVideo.aspectRatio,
            },
            ingestedAt: Date.now(),
          });
        }
        const ingestRes = await apiFetch('/api/threads/ingest-url', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: detectedUrl,
            listName: targetListName,
            memoryContext: unifiedMemory.slice(0, 2600),
            selectedModel: modelId,
          }),
        });
        const ingested = await safeReadJson(ingestRes);
        if (ingested.ok && ingested.data?.ok) {
          const d = ingested.data;
          DistillThreadsStore.updateEntryLink(created.id, {
            url: d.url,
            domain: d.domain,
            title: d.title,
            description: d.description,
            excerpt: d.excerpt,
            image: d.image,
            summary: d.summary,
            video: d.video || (instantVideo ? {
              platform: instantVideo.platform,
              platformLabel: instantVideo.platformLabel,
              embedUrl: instantVideo.embedUrl,
              directVideoUrl: instantVideo.directVideoUrl,
              aspectRatio: instantVideo.aspectRatio,
            } : undefined),
            ingestedAt: d.ingestedAt || Date.now(),
          });
          void SavedItemsStore.saveItem({
            title: d.title || d.domain,
            url: d.url,
            text: d.summary || d.description || '',
            notes: raw !== detectedUrl ? raw.replace(detectedUrl, '').trim() : undefined,
            thumbnail: d.image || d.video?.thumbnailUrl,
            tags: [targetListName, 'threads', ...(d.video || instantVideo ? ['video'] : [])],
          });
          const arch = state.agents.find((a) => a.id === 'archimedes') || chosenAgent;
          DistillThreadsStore.addReply(created.id, {
            role: 'agent',
            agentId: arch.id,
            agentName: arch.name,
            agentDotColor: '#a1a1aa',
            modelName: d.model || activeModel.name,
            text: d.summary || `Saved **${d.title}** to Bookmarks.`,
          });
          showNotice(d.video || instantVideo ? `Added playable ${d.video?.platformLabel || instantVideo?.platformLabel} video` : `Saved ${d.domain} to Bookmarks`);
          return;
        }
        if (instantVideo) {
          showNotice(`Embedded ${instantVideo.platformLabel} video`);
          return;
        }
      }

      if (state.quietMode && composerAgentId === 'auto') {
        showNotice('Saved quietly');
        return;
      }

      const res = await apiFetch('/api/threads/respond', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName: chosenAgent.name,
          agentArchetype: chosenAgent.archetype,
          agentPersona: chosenAgent.persona,
          agentGoals: chosenAgent.goals,
          engagementStyle: chosenAgent.engagementStyle,
          listName: targetListName,
          userMessage: `${modePrefix}${raw}`,
          unifiedMemory,
          selectedModel: modelId,
          forceSearch,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && json.data?.reply) {
        DistillThreadsStore.addReply(created.id, {
          role: 'agent',
          agentId: chosenAgent.id,
          agentName: chosenAgent.name,
          agentDotColor: '#a1a1aa',
          modelName: json.data.model || activeModel.name,
          text: json.data.reply,
          suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
          sources: Array.isArray(json.data.sources) ? (json.data.sources as ThreadReplySource[]) : undefined,
          toolsUsed: Array.isArray(json.data.toolsUsed) ? json.data.toolsUsed : undefined,
        });
      } else {
        showNotice(json.error || 'Saved to timeline');
      }
    } catch {
      showNotice('Saved offline');
    } finally {
      setEntryPending(created.id, false);
      setIsSending(false);
    }
  };

  const sendReplyTextToEntry = async (entry: ThreadEntry, rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    setSidecarReplyBusy(true);
    setEntryPending(entry.id, true);

    DistillThreadsStore.addReply(entry.id, { role: 'user', text });
    const ag = pickRelevantAgent(text, state.agents, entry.agentId);
    try {
      const headers = await getAuthHeaders();
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId: entry.listId,
        chatThreads,
        savedItems: bookmarks,
      });
      const threadContext = [
        `Entry: ${entry.text}`,
        entry.link?.video
          ? `Attached video: ${entry.link.video.platformLabel} — ${entry.link.title} (${entry.link.url})`
          : entry.link
            ? `Attached link: ${entry.link.title} (${entry.link.url})`
            : '',
        ...entry.replies
          .slice(-8)
          .map((r) => `${r.role === 'user' ? 'User' : r.agentName || 'Agent'}: ${r.text}`),
      ]
        .filter(Boolean)
        .join('\n');
      const res = await apiFetch('/api/threads/respond', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName: ag.name,
          agentArchetype: ag.archetype,
          agentPersona: ag.persona,
          agentGoals: ag.goals,
          engagementStyle: ag.engagementStyle,
          listName: listById.get(entry.listId)?.name || 'Everything',
          userMessage: text,
          threadContext,
          unifiedMemory,
          selectedModel: activeModel.geminiModel || activeModel.id,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && json.data?.reply) {
        DistillThreadsStore.addReply(entry.id, {
          role: 'agent',
          agentId: ag.id,
          agentName: ag.name,
          agentDotColor: '#a1a1aa',
          modelName: json.data.model || activeModel.name,
          text: json.data.reply,
          suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
          sources: Array.isArray(json.data.sources) ? (json.data.sources as ThreadReplySource[]) : undefined,
          toolsUsed: Array.isArray(json.data.toolsUsed) ? json.data.toolsUsed : undefined,
        });
      } else {
        showNotice(json.error || 'Could not reach agent');
      }
    } catch {
      showNotice('Reply saved');
    } finally {
      setEntryPending(entry.id, false);
      setSidecarReplyBusy(false);
    }
  };

  const handleSidecarReply = async (entry: ThreadEntry) => {
    const text = sidecarReplyText.trim();
    if (!text || sidecarReplyBusy) return;
    setSidecarReplyText('');
    await sendReplyTextToEntry(entry, text);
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
      platformLabel: listById.get(entry.listId)?.name || 'Threads',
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
      tags: [item.platform, item.topic, 'discover'],
    });
    showNotice(`Bookmarked from ${item.platformLabel}`);
  };

  const handleDiscussDiscoverItem = async (item: DiscoverFeedItem, customQuestion?: string) => {
    const targetListId = activeListId || 'ideas';
    const targetListName = listById.get(targetListId)?.name || 'Ideas';
    const chosenAgent = pickRelevantAgent(`${item.title} ${item.snippet || ''} ${customQuestion || ''}`, state.agents, composerAgentId === 'auto' ? undefined : composerAgentId);
    const created = DistillThreadsStore.addEntry({
      text: customQuestion ? `${item.title}\n\nQuestion: ${customQuestion}` : item.title,
      listId: targetListId,
      agentId: chosenAgent.id,
      tags: [item.platform, item.topic],
    });
    const linkPayload = {
      url: item.url,
      domain: item.domain,
      title: item.title,
      description: item.snippet,
      image: item.thumbnailUrl,
      summary: item.snippet,
      video: item.video,
      ingestedAt: Date.now(),
    };
    DistillThreadsStore.updateEntryLink(created.id, linkPayload);
    setEntryPending(created.id, true);
    setActiveFeedTab('following');
    openEntryTab({ ...created, link: linkPayload });

    try {
      const headers = await getAuthHeaders();
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId: targetListId,
        chatThreads,
        savedItems: bookmarks,
      });
      const res = await apiFetch('/api/threads/respond', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName: chosenAgent.name,
          agentArchetype: chosenAgent.archetype,
          agentPersona: chosenAgent.persona,
          agentGoals: chosenAgent.goals,
          engagementStyle: chosenAgent.engagementStyle,
          listName: targetListName,
          userMessage: customQuestion
            ? `Regarding this ${item.platformLabel} post "${item.title}" (${item.url}): ${customQuestion}${item.snippet ? `\nContext: ${item.snippet}` : ''}`
            : `Let's discuss this ${item.platformLabel} post: "${item.title}" (${item.url}).${item.snippet ? ` Context: ${item.snippet}` : ''} Give a sharp, concise breakdown and one smart follow-up question.`,
          unifiedMemory,
          selectedModel: activeModel.geminiModel || activeModel.id,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && json.data?.reply) {
        DistillThreadsStore.addReply(created.id, {
          role: 'agent',
          agentId: chosenAgent.id,
          agentName: chosenAgent.name,
          agentDotColor: '#a1a1aa',
          modelName: json.data.model || activeModel.name,
          text: json.data.reply,
          suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
          sources: Array.isArray(json.data.sources) ? (json.data.sources as ThreadReplySource[]) : undefined,
          toolsUsed: Array.isArray(json.data.toolsUsed) ? json.data.toolsUsed : undefined,
        });
      }
    } catch {
      // Keep entry visible
    } finally {
      setEntryPending(created.id, false);
    }
  };

  const handleBookmarkVideo = (item: ThreadVideoSearchItem) => {
    void SavedItemsStore.saveItem({
      title: item.title,
      url: item.url,
      text: item.snippet || `${item.platformLabel} video`,
      thumbnail: item.thumbnailUrl,
      tags: ['video', item.platform, 'threads'],
    });
    showNotice(`Saved ${item.platformLabel} video to Bookmarks`);
  };

  const handlePostVideoToThread = async (item: ThreadVideoSearchItem) => {
    const targetListId = activeListId || 'everything';
    const targetListName = listById.get(targetListId)?.name || 'Ideas';
    const chosenAgent = pickRelevantAgent(`${item.title} ${item.snippet || ''}`, state.agents, composerAgentId);
    const created = DistillThreadsStore.addEntry({
      text: item.title,
      listId: targetListId,
      agentId: chosenAgent.id,
      tags: ['video', item.platform],
    });
    const domain = (() => {
      try {
        return new URL(item.url).hostname.replace(/^www\./, '');
      } catch {
        return item.platformLabel;
      }
    })();
    const videoLink = {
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
    };
    DistillThreadsStore.updateEntryLink(created.id, videoLink);
    setEntryPending(created.id, true);
    openEntryTab({ ...created, link: videoLink });
    showNotice(`Posted ${item.platformLabel} video to ${targetListName}`);

    try {
      const headers = await getAuthHeaders();
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId: targetListId,
        chatThreads,
        savedItems: bookmarks,
      });
      const res = await apiFetch('/api/threads/respond', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName: chosenAgent.name,
          agentArchetype: chosenAgent.archetype,
          agentPersona: chosenAgent.persona,
          agentGoals: chosenAgent.goals,
          engagementStyle: chosenAgent.engagementStyle,
          listName: targetListName,
          userMessage: `I just shared this ${item.platformLabel} video: "${item.title}" (${item.url}).${item.snippet ? ` Context: ${item.snippet}` : ''} Give a sharp take on why it matters and ask one smart follow-up question.`,
          unifiedMemory,
          selectedModel: activeModel.geminiModel || activeModel.id,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && json.data?.reply) {
        DistillThreadsStore.addReply(created.id, {
          role: 'agent',
          agentId: chosenAgent.id,
          agentName: chosenAgent.name,
          agentDotColor: '#a1a1aa',
          modelName: json.data.model || activeModel.name,
          text: json.data.reply,
          suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
          sources: Array.isArray(json.data.sources) ? (json.data.sources as ThreadReplySource[]) : undefined,
          toolsUsed: Array.isArray(json.data.toolsUsed) ? json.data.toolsUsed : undefined,
        });
      }
    } catch {
      // Video remains posted and playable even if LLM is unavailable
    } finally {
      setEntryPending(created.id, false);
    }
  };

  const handleRunSidecarBrief = async (kind: 'weekly_distill' | 'reading_review' | 'focus_next') => {
    if (briefLoadingKind) return;
    setBriefLoadingKind(kind);
    const listId = centerMode === 'list' ? activeListId : 'everything';
    const listName = listId === 'everything' ? 'Everything' : listById.get(listId)?.name || 'Everything';
    const agentName = kind === 'reading_review' ? 'Archimedes' : 'Neo';
    try {
      const headers = await getAuthHeaders();
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId,
        chatThreads,
        savedItems: bookmarks,
        maxChars: 17000,
      });
      const res = await apiFetch('/api/threads/sidecar-brief', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          listName,
          agentName,
          unifiedMemory,
          selectedModel: activeModel.geminiModel || activeModel.id,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && json.data?.content) {
        const artifact = DistillThreadsStore.addBrief({
          kind,
          title: json.data.title || `${kind.replace('_', ' ')} · ${listName}`,
          listId,
          agentName,
          content: json.data.content,
          suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
        });
        openBriefTab(artifact);
      } else {
        showNotice(json.error || 'Could not generate brief');
      }
    } catch {
      showNotice('Network error while generating brief');
    } finally {
      setBriefLoadingKind(null);
    }
  };

  const toggleVoiceDictation = () => {
    if (isRecording && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setIsRecording(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      showNotice('Voice dictation unavailable in this browser');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setComposerText((prev) => `${prev ? `${prev} ` : ''}${transcript}`);
      }
    };
    rec.onerror = () => setIsRecording(false);
    rec.onend = () => setIsRecording(false);
    recognitionRef.current = rec;
    setIsRecording(true);
    rec.start();
  };

  const openAgentEditor = (agent?: DistillAgent) => {
    if (agent) {
      setEditingAgent(agent);
      setCreatingAgent(false);
      setAgentDraftName(agent.name);
      setAgentDraftArchetype(agent.archetype);
      setAgentDraftPersona(agent.persona);
      setAgentDraftGoals(agent.goals);
      setAgentDraftStyle(agent.engagementStyle);
      setAgentDraftTraits((agent.traits || []).join(', '));
      setAgentDraftKeywords((agent.keywords || []).join(', '));
    } else {
      setEditingAgent(null);
      setCreatingAgent(true);
      setAgentDraftName('');
      setAgentDraftArchetype('');
      setAgentDraftPersona('');
      setAgentDraftGoals('');
      setAgentDraftStyle('relevant');
      setAgentDraftTraits('');
      setAgentDraftKeywords('');
    }
  };

  const saveAgentDraft = () => {
    if (!agentDraftName.trim()) return;
    DistillThreadsStore.saveAgent({
      id: editingAgent?.id,
      name: agentDraftName.trim(),
      archetype: agentDraftArchetype.trim() || 'Personal Agent',
      persona: agentDraftPersona.trim() || 'Calm, concise, and grounded in your history.',
      goals: agentDraftGoals.trim(),
      engagementStyle: agentDraftStyle,
      orbGradient: 'linear-gradient(135deg, #3f3f46 0%, #09090b 100%)',
      dotColor: '#d4d4d8',
      traits: agentDraftTraits.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5),
      keywords: agentDraftKeywords.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 14),
    });
    setEditingAgent(null);
    setCreatingAgent(false);
    showNotice(`Saved ${agentDraftName.trim()}`);
  };

  // Pure obsidian monochrome surfaces matching Chat home page & Sidebar.tsx
  const pageBg = isDark ? 'bg-[#000000] text-zinc-100' : 'bg-white text-zinc-950';
  const railBg = isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-black/[0.07]';
  const surfaceBg = isDark
    ? 'bg-[#111114] border-white/[0.09]'
    : 'bg-white border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.03)]';
  const elevatedBg = isDark
    ? 'bg-[#141418] border-white/[0.11]'
    : 'bg-white border-black/[0.09] shadow-[0_1px_2px_rgba(0,0,0,0.04)]';
  const borderLine = isDark ? 'border-white/[0.08]' : 'border-black/[0.07]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const subtleBtn = isDark
    ? 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
    : 'text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100/90';
  const activeNav = isDark
    ? 'bg-white/[0.09] text-white font-semibold'
    : 'bg-[#f4f4f5] text-zinc-950 font-semibold';
  const monoTile = isDark
    ? 'bg-white/[0.08] border-white/[0.12] text-zinc-100'
    : 'bg-zinc-100 border-black/[0.07] text-zinc-900';
  const primaryBtn = isDark
    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
    : 'bg-zinc-900 text-white hover:bg-zinc-800';

  const activeSidecarTab = sidecarTabs.find((t) => t.id === activeSidecarTabId) || sidecarTabs[0];
  const activeTabEntry =
    activeSidecarTab?.kind === 'entry'
      ? state.entries.find((e) => e.id === activeSidecarTab.entryId)
      : undefined;
  const activeTabBrief =
    activeSidecarTab?.kind === 'brief'
      ? state.briefs.find((b) => b.id === activeSidecarTab.briefId)
      : undefined;
  const activeListObj = listById.get(activeListId);

  const composerAgents = useMemo(
    () =>
      state.agents.map((a) => ({
        id: a.id,
        name: a.name,
        archetype: a.archetype,
        monogram: getAgentMonogram(a.name),
      })),
    [state.agents]
  );

  const composerLists = useMemo(
    () => state.lists.map((l) => ({ id: l.id, name: l.name })),
    [state.lists]
  );

  const sidebarAgents = useMemo(() => {
    if (showAllAgents) return state.agents;
    const coreIds = new Set(['neo', 'dexter', 'heisenberg', 'archimedes']);
    const featured = state.agents.filter((a) => coreIds.has(a.id) || a.isCustom);
    return featured.length > 0 ? featured : state.agents.slice(0, 4);
  }, [state.agents, showAllAgents]);
  const hiddenAgentsCount = Math.max(0, state.agents.length - sidebarAgents.length);

  const renderLeftRailContent = (isMobileDrawer = false) => (
    <div className="flex flex-col h-full overflow-y-auto px-3.5 py-4 gap-5 select-none">
      {isMobileDrawer && (
        <div className="flex items-center justify-between px-1 pb-1">
          <div className="flex items-center gap-2.5">
            <span
              className={`size-7 rounded-full border inline-flex items-center justify-center ${monoTile}`}
            >
              <GalleryVerticalEnd className="size-3.5" strokeWidth={2.25} />
            </span>
            <span className="text-[15.5px] font-bold tracking-[-0.025em]">Threads</span>
          </div>
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(false)}
            className={`size-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${subtleBtn}`}
            aria-label="Close menu"
          >
            <X className="size-3.5" strokeWidth={2.3} />
          </button>
        </div>
      )}

      {/* Inline Calendar / Month Picker */}
      <div ref={monthPickerRef}>
        <button
          type="button"
          onClick={() => setMonthPickerOpen((v) => !v)}
          className={`w-full flex items-center justify-between px-3 h-9 rounded-full border text-[12.5px] font-bold cursor-pointer transition-colors ${
            isDark
              ? 'bg-white/[0.05] border-white/[0.1] text-white hover:bg-white/[0.08]'
              : 'bg-zinc-100/80 border-black/[0.06] text-zinc-950 hover:bg-zinc-200/70'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Calendar className="size-3.5 shrink-0 opacity-80" strokeWidth={2.25} />
            <span className="truncate">
              {MONTH_NAMES[selectedMonth]} {selectedYear}
            </span>
          </span>
          <ChevronDown
            strokeWidth={2.3}
            className={`size-3.5 shrink-0 opacity-65 transition-transform duration-150 ${
              monthPickerOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <AnimatePresence initial={false}>
          {monthPickerOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto', transition: { duration: 0.18, ease: EASE_OUT } }}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.14 } }}
              className="overflow-hidden"
            >
              <div className={`mt-2 p-2.5 rounded-2xl border ${elevatedBg}`}>
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    onClick={() => setSelectedYear((y) => y - 1)}
                    className={`size-7 rounded-full flex items-center justify-center cursor-pointer ${subtleBtn}`}
                    aria-label="Previous year"
                  >
                    <ChevronLeft className="size-3.5" strokeWidth={2.3} />
                  </button>
                  <span className="text-[12.5px] font-bold tabular-nums">{selectedYear}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedYear((y) => y + 1)}
                    className={`size-7 rounded-full flex items-center justify-center cursor-pointer ${subtleBtn}`}
                    aria-label="Next year"
                  >
                    <ChevronRight className="size-3.5" strokeWidth={2.3} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MONTH_NAMES.map((m, idx) => {
                    const active = idx === selectedMonth;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setSelectedMonth(idx);
                          setCenterMode('home');
                          setMonthPickerOpen(false);
                          setLeftDrawerOpen(false);
                        }}
                        className={`flex flex-col items-center py-1.5 rounded-xl text-[11.5px] font-bold cursor-pointer transition-colors ${
                          active ? primaryBtn : subtleBtn
                        }`}
                      >
                        <span>{m}</span>
                        <span className="text-[10px] opacity-65 tabular-nums">
                          {monthCountsForYear[idx]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Primary views */}
      <nav className="space-y-0.5" aria-label="Threads navigation">
        {([
          { id: 'home', label: 'Feed', icon: Home, count: activeMonthCount },
          { id: 'videos', label: 'Videos', icon: PlaySquare, count: videosCount },
          { id: 'planner', label: 'Planner', icon: ListTodo, count: openTodosCount },
          { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark, count: bookmarks.length },
          { id: 'chats', label: 'Chats', icon: MessageSquare, count: chatThreads.length },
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
              className={`w-full flex items-center justify-between px-3 h-9 rounded-xl text-[13.5px] font-bold transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                active ? activeNav : subtleBtn
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="size-4 shrink-0" strokeWidth={active ? 2.35 : 2.15} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count > 0 && (
                <span className={`text-[11.5px] font-bold tabular-nums ${active ? '' : muted}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Lists */}
      <div>
        <div className="flex items-center justify-between px-3 mb-1.5">
          <span className={`text-[11px] font-bold uppercase tracking-[0.04em] ${muted}`}>Lists</span>
          <button
            type="button"
            onClick={() => setCreateListOpen(true)}
            className={`size-6 rounded-full flex items-center justify-center cursor-pointer transition-colors ${subtleBtn}`}
            title="Create list"
            aria-label="Create list"
          >
            <Plus className="size-3.5" strokeWidth={2.4} />
          </button>
        </div>
        <div className="space-y-0.5">
          {state.lists.slice(0, 5).map((list) => {
            const active = centerMode === 'list' && activeListId === list.id;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => {
                  setCenterMode('list');
                  setActiveListId(list.id);
                  setLeftDrawerOpen(false);
                }}
                className={`w-full flex items-center px-3 h-8.5 rounded-xl text-[13px] font-semibold transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                  active ? activeNav : subtleBtn
                }`}
              >
                <span className="truncate">{list.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Agents (simplified) */}
      <div className="flex-1 min-h-0">
        <div className="flex items-center justify-between px-3 mb-1.5">
          <span className={`text-[11px] font-bold uppercase tracking-[0.04em] ${muted}`}>Agents</span>
          <button
            type="button"
            onClick={() => openAgentEditor()}
            className={`size-6 rounded-full flex items-center justify-center cursor-pointer transition-colors ${subtleBtn}`}
            title="New agent"
            aria-label="New agent"
          >
            <Plus className="size-3.5" strokeWidth={2.4} />
          </button>
        </div>
        <div className="space-y-0.5 pb-4">
          {sidebarAgents.map((ag) => (
            <button
              key={ag.id}
              type="button"
              onClick={() => {
                openAgentEditor(ag);
                setLeftDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 h-9 rounded-xl text-[13px] font-semibold transition-all duration-150 cursor-pointer active:scale-[0.98] ${subtleBtn}`}
            >
              <span
                className={`size-5.5 rounded-full border inline-flex items-center justify-center text-[9.5px] font-bold shrink-0 ${monoTile}`}
              >
                {getAgentMonogram(ag.name)}
              </span>
              <span className="truncate">{ag.name}</span>
            </button>
          ))}
          {(hiddenAgentsCount > 0 || showAllAgents) && (
            <button
              type="button"
              onClick={() => setShowAllAgents((v) => !v)}
              className={`w-full text-left px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer ${muted} hover:opacity-100`}
            >
              {showAllAgents ? 'Show less' : `Show all (${state.agents.length})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const renderSidecarContent = () => (
    <div className="flex flex-col h-full min-h-0">
      {/* Sidecar Tab Bar */}
      <div className={`flex items-center gap-1.5 px-4 h-14 border-b overflow-x-auto no-scrollbar ${borderLine}`}>
        {sidecarTabs.map((tab) => {
          const active = tab.id === activeSidecarTabId;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveSidecarTabId(tab.id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12.5px] font-semibold shrink-0 transition-colors cursor-pointer ${
                active ? activeNav : subtleBtn
              }`}
            >
              <span className="max-w-[120px] truncate">{tab.title}</span>
              {tab.id !== 'hub' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeSidecarTab(tab.id);
                  }}
                  className="opacity-60 hover:opacity-100 cursor-pointer"
                  aria-label="Close tab"
                >
                  <X className="size-3.5" strokeWidth={2.2} />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setSidecarOpen(false)}
          className={`ml-auto size-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${subtleBtn}`}
          aria-label="Close panel"
        >
          <X className="size-4" strokeWidth={2.2} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
        <AnimatePresence mode="wait" initial={false}>
          {activeSidecarTab?.kind === 'hub' && (
            <motion.div
              key="hub"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.18, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
              className="space-y-5"
            >
              {/* Search */}
              <div className="relative">
                <Search className={`size-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${muted}`} strokeWidth={2.1} />
                <input
                  type="text"
                  value={sidecarSearch}
                  onChange={(e) => setSidecarSearch(e.target.value)}
                  placeholder="Search everything…"
                  className={`w-full h-9 pl-9 pr-3.5 rounded-full border text-[13px] font-medium outline-none transition-colors ${
                    isDark
                      ? 'bg-[#111114] border-white/[0.1] text-white placeholder:text-zinc-500 focus:border-white/[0.25]'
                      : 'bg-[#f4f4f5]/80 border-black/[0.06] text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:border-black/[0.2]'
                  }`}
                />
              </div>

              {sidecarSearchResults ? (
                <div className="space-y-3 text-[12.5px]">
                  {sidecarSearchResults.entries.length > 0 && (
                    <div className="space-y-1">
                      <div className={`text-[11px] font-medium px-0.5 ${muted}`}>Threads</div>
                      {sidecarSearchResults.entries.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => openEntryTab(e)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${surfaceBg}`}
                        >
                          <div className="line-clamp-2">{e.text}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {sidecarSearchResults.bookmarks.length > 0 && (
                    <div className="space-y-1">
                      <div className={`text-[11px] font-medium px-0.5 ${muted}`}>Bookmarks</div>
                      {sidecarSearchResults.bookmarks.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => openReaderForBookmark(b)}
                          className={`w-full text-left block p-2.5 rounded-xl border cursor-pointer transition-colors ${surfaceBg}`}
                        >
                          <div className="font-medium truncate">{b.title}</div>
                          <div className={`text-[11px] truncate ${muted}`}>{extractDomain(b.url)}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {sidecarSearchResults.chats.length > 0 && (
                    <div className="space-y-1">
                      <div className={`text-[11px] font-medium px-0.5 ${muted}`}>Chat history</div>
                      {sidecarSearchResults.chats.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onOpenChatThread?.(c.id)}
                          className={`w-full text-left p-2.5 rounded-xl border cursor-pointer ${surfaceBg}`}
                        >
                          <div className="font-medium truncate">{c.title}</div>
                          {c.preview && <div className={`text-[11px] truncate ${muted}`}>{c.preview}</div>}
                        </button>
                      ))}
                    </div>
                  )}
                  {sidecarSearchResults.entries.length === 0 &&
                    sidecarSearchResults.bookmarks.length === 0 &&
                    sidecarSearchResults.chats.length === 0 && (
                      <EmptyState
                        compact
                        isDark={isDark}
                        icon={Search}
                        title="No matches"
                        description={`Nothing matched “${sidecarSearch}”.`}
                      />
                    )}
                </div>
              ) : (
                <>
                  {/* Intelligence Actions */}
                  <AgentQuestion
                    isDark={isDark}
                    title="Reviews & synthesis"
                    subtitle="Run grounded briefs across your full history"
                    actionIcon="arrow"
                    options={[
                      {
                        id: 'weekly_distill',
                        label: briefLoadingKind === 'weekly_distill' ? 'Generating weekly distill…' : 'Weekly distill',
                        description: 'Themes, connections, open loops',
                      },
                      {
                        id: 'reading_review',
                        label: briefLoadingKind === 'reading_review' ? 'Generating reading review…' : 'Reading review',
                        description: 'Synthesize saved URLs and bookmarks',
                      },
                      {
                        id: 'focus_next',
                        label: briefLoadingKind === 'focus_next' ? 'Finding next priorities…' : 'What should I focus on next?',
                        description: 'Ranked moves for this list',
                      },
                      {
                        id: 'calendar',
                        label: 'Schedule',
                        description: `${openTodosCount} open planner items`,
                      },
                    ]}
                    onSelect={(opt) => {
                      if (opt.id === 'calendar') {
                        openCalendarTab();
                      } else {
                        void handleRunSidecarBrief(opt.id as 'weekly_distill' | 'reading_review' | 'focus_next');
                      }
                    }}
                  />

                  {briefLoadingKind && (
                    <div className="px-1">
                      <Thinking size="sm" isDark={isDark} words={['Reading memory', 'Connecting notes', 'Drafting brief']} />
                    </div>
                  )}

                  {/* Recent briefs */}
                  {state.briefs.length > 0 && (
                    <div className="space-y-1.5">
                      <div className={`text-[11px] font-medium px-0.5 ${muted}`}>Recent briefs</div>
                      {state.briefs.slice(0, 6).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => openBriefTab(b)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${surfaceBg} ${
                            isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-zinc-100'
                          }`}
                        >
                          <div className="text-[12.5px] font-medium truncate">{b.title}</div>
                          <div className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>
                            {b.agentName} · {formatDateShort(b.createdAt)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Memory Trace */}
                  <div className={`pt-3 border-t ${borderLine}`}>
                    <Trace>
                      <TraceCollapsible
                        defaultOpen
                        label="Active memory context"
                        meta={`${state.entries.length + bookmarks.length + chatThreads.length} items`}
                      >
                        <TraceLine title="Living threads" meta={`${state.entries.length}`} />
                        <TraceLine title="Saved bookmarks" meta={`${bookmarks.length}`} />
                        <TraceLine title="Chat conversations" meta={`${chatThreads.length}`} />
                        <TraceLine title="Open planner tasks" meta={`${openTodosCount}`} />
                        <TraceLine title="Configured agents" meta={`${state.agents.length}`} />
                      </TraceCollapsible>
                    </Trace>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {activeSidecarTab?.kind === 'entry' && activeTabEntry && (
            <motion.div
              key={activeSidecarTab.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              className="space-y-4"
            >
              {/* Root post */}
              <div className={`p-4 rounded-[26px] border space-y-2.5 ${surfaceBg}`}>
                <div className={`flex items-center justify-between text-[11px] font-semibold tabular-nums ${muted}`}>
                  <span>
                    {formatDateShort(activeTabEntry.createdAt)} · {formatTimeShort(activeTabEntry.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      DistillThreadsStore.deleteEntry(activeTabEntry.id);
                      closeSidecarTab(activeSidecarTab.id);
                    }}
                    className={`hover:underline inline-flex items-center gap-1 cursor-pointer ${muted}`}
                  >
                    <Trash2 className="size-3" /> Delete
                  </button>
                </div>
                <p className="text-[13.5px] font-medium leading-relaxed whitespace-pre-wrap">
                  {activeTabEntry.text}
                </p>
                {activeTabEntry.link && (() => {
                  const sideVid = activeTabEntry.link.video || parseVideoUrl(activeTabEntry.link.url);
                  if (sideVid) {
                    return (
                      <ThreadVideoPlayer
                        url={activeTabEntry.link.url}
                        title={activeTabEntry.link.title}
                        thumbnailUrl={activeTabEntry.link.image}
                        video={activeTabEntry.link.video}
                        isDark={isDark}
                        autoExpand
                        onBookmark={() => {
                          void SavedItemsStore.saveItem({
                            title: activeTabEntry.link!.title,
                            url: activeTabEntry.link!.url,
                            text: activeTabEntry.link!.summary || activeTabEntry.text,
                            thumbnail: activeTabEntry.link!.image,
                            tags: ['video', 'threads'],
                          });
                          showNotice('Saved video to Bookmarks');
                        }}
                      />
                    );
                  }
                  return (
                    <a
                      href={activeTabEntry.link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`block p-3 rounded-2xl border text-[12px] transition-colors ${elevatedBg}`}
                    >
                      <div className="font-semibold flex items-center gap-1">
                        <span className="truncate">{activeTabEntry.link.title}</span>
                        <ExternalLink className="size-3 opacity-55 shrink-0" />
                      </div>
                      <div className={`text-[11px] ${muted}`}>{activeTabEntry.link.domain}</div>
                    </a>
                  );
                })()}
              </div>

              {/* Replies: shadcn Bubble + Reddit-style hairline nested thread connectors */}
              <BubbleGroup className="gap-3.5">
                {activeTabEntry.replies.map((r) => {
                  if (r.role === 'user') {
                    return (
                      <Bubble key={r.id} align="end" variant="default" className="max-w-[88%]">
                        <BubbleContent
                          className={`rounded-[22px] rounded-br-md px-3.5 py-2.5 text-[13px] font-medium leading-relaxed ${
                            isDark
                              ? 'bg-white text-zinc-950'
                              : 'bg-zinc-950 text-white'
                          }`}
                        >
                          {r.text}
                        </BubbleContent>
                        <span className={`self-end text-[10px] font-medium tabular-nums pr-1 ${muted}`}>
                          You · {formatTimeShort(r.createdAt)}
                        </span>
                      </Bubble>
                    );
                  }

                  return (
                    <div key={r.id} className="flex gap-2.5 items-stretch">
                      {/* Reddit-style subtle vertical hairline rail */}
                      <div className="flex flex-col items-center shrink-0">
                        <span
                          className={`size-6 rounded-full border inline-flex items-center justify-center text-[9.5px] font-bold shrink-0 ${monoTile}`}
                        >
                          {getAgentMonogram(r.agentName || 'A')}
                        </span>
                        <div
                          className={`w-px flex-1 mt-1.5 rounded-full ${
                            isDark ? 'bg-white/[0.11]' : 'bg-black/[0.09]'
                          }`}
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5 pb-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          <span className="font-bold">{r.agentName || 'Agent'}</span>
                          {r.modelName && (
                            <span className={`text-[10.5px] font-medium truncate max-w-[120px] ${muted}`}>
                              · {r.modelName.replace(/\s+(Flash|Free|Pro|Max|VL)$/i, '')}
                            </span>
                          )}
                          <span className={`text-[10.5px] tabular-nums ${muted}`}>
                            · {formatTimeShort(r.createdAt)}
                          </span>
                        </div>

                        {r.toolsUsed && r.toolsUsed.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pb-0.5">
                            {r.toolsUsed.map((t, ti) => (
                              <span
                                key={`${r.id}-tool-${ti}`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                                  isDark
                                    ? 'bg-white/[0.05] border-white/[0.1] text-zinc-300'
                                    : 'bg-zinc-100 border-black/[0.06] text-zinc-600'
                                }`}
                              >
                                <Search className="size-2.5 opacity-70" strokeWidth={2.3} />
                                {t.label} ({t.count})
                              </span>
                            ))}
                          </div>
                        )}

                        <Bubble align="start" variant="muted" className="max-w-full w-full">
                          <BubbleContent
                            className={`w-full rounded-[22px] rounded-tl-md border px-3.5 py-2.5 text-[13px] ${
                              isDark
                                ? 'bg-[#141418] border-white/[0.09] text-zinc-100'
                                : 'bg-zinc-100/80 border-black/[0.06] text-zinc-900'
                            }`}
                          >
                            <div className="prose prose-sm max-w-none dark:prose-invert">
                              <MathMarkdown content={r.text} isDark={isDark} />
                            </div>
                          </BubbleContent>
                        </Bubble>

                        {r.sources && r.sources.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {r.sources.slice(0, 6).map((src, si) => (
                              <a
                                key={`${r.id}-src-${si}`}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1.5 max-w-[200px] h-6.5 px-2.5 rounded-full border text-[10.5px] font-semibold transition-colors ${
                                  isDark
                                    ? 'bg-white/[0.05] border-white/[0.1] text-zinc-200 hover:bg-white/[0.1]'
                                    : 'bg-white border-black/[0.08] text-zinc-700 hover:bg-zinc-100'
                                }`}
                                title={src.title}
                              >
                                <span className="truncate">{src.domain || src.title}</span>
                                <ExternalLink className="size-2.5 shrink-0 opacity-55" />
                              </a>
                            ))}
                          </div>
                        )}

                        {r.suggestedTodos && r.suggestedTodos.length > 0 && (
                          <AgentQuestion
                            isDark={isDark}
                            className="mt-2"
                            title="Suggested actions"
                            options={r.suggestedTodos.map((t, i) => ({ id: `${r.id}-${i}`, label: t }))}
                            onSelect={(opt) => {
                              DistillThreadsStore.addTodo({
                                title: opt.label,
                                listId: activeTabEntry.listId,
                                dueDate: todayIso(),
                                sourceEntryId: activeTabEntry.id,
                              });
                              showNotice('Added to Planner');
                            }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}

                {(sidecarReplyBusy || pendingEntryIds.has(activeTabEntry.id)) && (
                  <div className="flex gap-2.5 items-center pt-1">
                    <span
                      className={`size-6 rounded-full border inline-flex items-center justify-center text-[9.5px] font-bold shrink-0 ${monoTile}`}
                    >
                      {getAgentMonogram(agentById.get(activeTabEntry.agentId)?.name || 'N')}
                    </span>
                    <Bubble align="start" variant="muted">
                      <BubbleContent
                        className={`rounded-[20px] rounded-tl-md border px-3.5 py-2 ${
                          isDark
                            ? 'bg-[#141418] border-white/[0.09]'
                            : 'bg-zinc-100/80 border-black/[0.06]'
                        }`}
                      >
                        <Thinking
                          size="sm"
                          isDark={isDark}
                          words={['Searching X', 'Checking Reddit', 'Thinking', `Writing · ${activeModel.name.split(' ')[0]}`]}
                        />
                      </BubbleContent>
                    </Bubble>
                  </div>
                )}
              </BubbleGroup>

              {/* Inline rounded follow-up */}
              <div className={`flex items-end gap-2 p-2 pl-3 rounded-[24px] border ${elevatedBg}`}>
                <textarea
                  rows={2}
                  value={sidecarReplyText}
                  onChange={(e) => setSidecarReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSidecarReply(activeTabEntry);
                    }
                  }}
                  placeholder="Reply to this thread…"
                  className="flex-1 bg-transparent outline-none text-[13px] font-medium resize-none py-1"
                />
                <button
                  type="button"
                  disabled={!sidecarReplyText.trim() || sidecarReplyBusy}
                  onClick={() => void handleSidecarReply(activeTabEntry)}
                  className={`size-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 transition-all active:scale-[0.95] ${primaryBtn}`}
                  aria-label="Send reply"
                >
                  {sidecarReplyBusy ? <Spinner size="sm" /> : <ArrowUp className="size-3.5" strokeWidth={2.4} />}
                </button>
              </div>
            </motion.div>
          )}

          {activeSidecarTab?.kind === 'brief' && activeTabBrief && (
            <motion.div
              key={activeSidecarTab.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              className="space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[14px] font-semibold tracking-[-0.015em]">{activeTabBrief.title}</div>
                  <div className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>
                    {activeTabBrief.agentName} · {formatDateShort(activeTabBrief.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    DistillThreadsStore.deleteBrief(activeTabBrief.id);
                    closeSidecarTab(activeSidecarTab.id);
                  }}
                  className={`text-[11.5px] hover:underline cursor-pointer ${muted}`}
                >
                  Delete
                </button>
              </div>
              <div className={`p-3.5 rounded-xl border text-[13px] ${surfaceBg}`}>
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <MathMarkdown content={activeTabBrief.content} isDark={isDark} />
                </div>
              </div>
              {activeTabBrief.suggestedTodos && activeTabBrief.suggestedTodos.length > 0 && (
                <AgentQuestion
                  isDark={isDark}
                  title="Commit to Planner"
                  options={activeTabBrief.suggestedTodos.map((t, i) => ({ id: `${activeTabBrief.id}-${i}`, label: t }))}
                  onSelect={(opt) => {
                    DistillThreadsStore.addTodo({
                      title: opt.label,
                      dueDate: todayIso(),
                      listId: activeTabBrief.listId === 'everything' ? undefined : activeTabBrief.listId,
                    });
                    showNotice('Added to Planner');
                  }}
                />
              )}
            </motion.div>
          )}

          {activeSidecarTab?.kind === 'calendar' && (
            <motion.div
              key="calendar"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              className="space-y-3"
            >
              <div className="text-[13.5px] font-semibold">Scheduled commitments</div>
              {state.todos.filter((t) => !t.completed && (t.dueDate || t.repeat !== 'none')).length === 0 ? (
                <EmptyState
                  compact
                  isDark={isDark}
                  icon={Calendar}
                  title="No scheduled items"
                  description="Tasks with due dates or repeats appear here."
                />
              ) : (
                <div className="space-y-2">
                  {state.todos
                    .filter((t) => !t.completed && (t.dueDate || t.repeat !== 'none'))
                    .map((t) => (
                      <div key={t.id} className={`p-3 rounded-xl border text-[12.5px] ${surfaceBg}`}>
                        <div className="font-medium">{t.title}</div>
                        <div className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>
                          {t.dueDate || 'Unscheduled'}
                          {t.repeat !== 'none' ? ` · repeats ${t.repeat}` : ''}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col h-full w-full overflow-hidden ${pageBg}`}>
      {/* Top Floating Bar: zero scrim, zero divider */}
      <header className="shrink-0 h-14 px-4 sm:px-6 flex items-center justify-between gap-2 relative z-30 bg-transparent">
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(true)}
            className={`lg:hidden size-8.5 p-2 rounded-full border flex items-center justify-center cursor-pointer shrink-0 transition-colors active:scale-[0.95] ${
              isDark
                ? 'bg-[#09090b] hover:bg-white/[0.07] border-white/[0.12] text-neutral-200'
                : 'bg-white hover:bg-black/[0.04] border-black/[0.1] text-neutral-900'
            }`}
            aria-label="Open menu"
            title="Open menu"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3.5 h-3.5 opacity-85"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="4.5" />
              <path d="M9.5 3v18" />
              <path d="M6 8h1.5" />
              <path d="M6 11.5h1.5" />
              {leftDrawerOpen ? (
                <path d="M15.5 9.5 13 12l2.5 2.5" />
              ) : (
                <path d="M13.5 9.5 16 12l-2.5 2.5" />
              )}
            </svg>
          </button>
        </div>

        {/* Pill Chat | Threads Switcher */}
        <div className="md:absolute md:left-1/2 md:-translate-x-1/2 pointer-events-none flex items-center justify-center min-w-0">
          <ChatThreadsSwitcher
            active="threads"
            isDark={isDark}
            onChange={(view) => {
              if (view === 'chat') onSwitchToChat();
            }}
          />
        </div>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setSidecarOpen((v) => !v)}
            className={`size-8.5 p-2 rounded-full border flex items-center justify-center cursor-pointer shrink-0 transition-colors active:scale-[0.95] ${
              isDark
                ? 'bg-[#09090b] hover:bg-white/[0.07] border-white/[0.12] text-neutral-200'
                : 'bg-white hover:bg-black/[0.04] border-black/[0.1] text-neutral-900'
            }`}
            title={sidecarOpen ? 'Hide context panel' : 'Show context panel'}
            aria-label={sidecarOpen ? 'Hide context panel' : 'Show context panel'}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3.5 h-3.5 opacity-85"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="4.5" />
              <path d="M14.5 3v18" />
              <path d="M16.5 8H18" />
              <path d="M16.5 11.5H18" />
              {sidecarOpen ? (
                <path d="M8.5 9.5 11 12l-2.5 2.5" />
              ) : (
                <path d="M10.5 9.5 8 12l2.5 2.5" />
              )}
            </svg>
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Desktop Left Rail */}
        <aside className={`hidden lg:flex lg:flex-col w-60 xl:w-64 shrink-0 border-r ${railBg}`}>
          {renderLeftRailContent(false)}
        </aside>

        {/* Main Center Area */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
          <AnimatePresence>
            {notice && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
                exit={{ opacity: 0, y: -6, scale: 0.96, transition: { duration: 0.12 } }}
                className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg border text-[12px] font-medium shadow-xl ${
                  isDark ? 'bg-[#18181b] border-white/[0.14] text-white' : 'bg-zinc-900 border-black/10 text-white'
                }`}
              >
                {notice}
              </motion.div>
            )}
          </AnimatePresence>

          {/* X-style scrollable topic tabs bar (no bottom nav bar) */}
          {centerMode === 'home' && (
            <div
              className={`shrink-0 border-b flex items-center gap-0.5 px-3 sm:px-6 overflow-x-auto no-scrollbar ${borderLine}`}
              role="tablist"
              aria-label="Feed topics"
            >
              {(['for-you', 'following', ...state.selectedTopics] as string[]).map((tabKey) => {
                const isActive = activeFeedTab === tabKey;
                const label = getTopicLabel(tabKey);
                return (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveFeedTab(tabKey)}
                    className={`relative shrink-0 px-3.5 h-11 flex items-center justify-center text-[13.5px] tracking-[-0.01em] cursor-pointer transition-colors whitespace-nowrap ${
                      isActive
                        ? isDark
                          ? 'text-white font-bold'
                          : 'text-zinc-950 font-bold'
                        : isDark
                          ? 'text-zinc-400 font-semibold hover:text-zinc-200'
                          : 'text-zinc-500 font-semibold hover:text-zinc-900'
                    }`}
                  >
                    <span>{label}</span>
                    {isActive && (
                      <motion.span
                        layoutId="threads-topic-underline"
                        transition={{ duration: 0.2, ease: EASE_OUT }}
                        className={`absolute bottom-0 left-3 right-3 h-[3px] rounded-full ${
                          isDark ? 'bg-white' : 'bg-zinc-950'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setTopicsModalOpen(true)}
                aria-label="Customize feed topics"
                title="Customize feed topics"
                className={`ml-auto shrink-0 size-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${subtleBtn}`}
              >
                <Plus className="size-4" strokeWidth={2.2} />
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-6 lg:px-10 pt-5 pb-28 sm:pb-32">
            <AnimatePresence mode="wait" initial={false}>
              {centerMode === 'home' && activeFeedTab !== 'following' && (
                <motion.div
                  key={`discover-${activeFeedTab}-${state.onboardingDone ? 'ready' : 'onboard'}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-2xl mx-auto pb-8"
                >
                  {!state.onboardingDone ? (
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
                  ) : (
                    <ThreadsDiscoverFeed
                      items={discoverItems}
                      loading={discoverLoading}
                      error={discoverError}
                      topicLabel={
                        activeFeedTab === 'for-you'
                          ? 'For you · YouTube, X, Reddit, RSS, News, HN & TikTok'
                          : `${getTopicLabel(activeFeedTab)} · Live`
                      }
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
                      onDiscuss={(item) => void handleDiscussDiscoverItem(item)}
                      onBookmark={handleBookmarkDiscoverItem}
                      onDownloaded={(msg) => showNotice(msg)}
                    />
                  )}
                </motion.div>
              )}

              {((centerMode === 'home' && activeFeedTab === 'following') || centerMode === 'list') && (
                <motion.div
                  key={centerMode === 'home' ? `following-${activeMonthKey}` : `list-${activeListId}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-2xl mx-auto pb-8"
                >
                  {centerMode === 'list' && activeListObj && (
                    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
                      <div>
                        <h1 className="text-xl font-bold tracking-[-0.025em]">{activeListObj.name}</h1>
                        {activeListObj.description && (
                          <p className={`text-[13px] mt-1 ${muted}`}>{activeListObj.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRunSidecarBrief('focus_next')}
                        disabled={Boolean(briefLoadingKind)}
                        className={`inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full border text-[12px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${elevatedBg} ${subtleBtn}`}
                      >
                        {briefLoadingKind === 'focus_next' ? (
                          <Spinner size="sm" />
                        ) : (
                          <Sparkles className="size-3.5 opacity-75" strokeWidth={2} />
                        )}
                        Focus next
                      </button>
                    </div>
                  )}

                  {groupedEntries.length === 0 ? (
                    <EmptyState
                      isDark={isDark}
                      icon={GalleryVerticalEnd}
                      title={
                        centerMode === 'home'
                          ? `Nothing in ${MONTH_NAMES[selectedMonth]} ${selectedYear} yet`
                          : `${activeListObj?.name || 'List'} is empty`
                      }
                      description="Capture a thought below, paste any URL or video link, or ask about latest X and Reddit posts."
                      action={{
                        label: 'Explore For you',
                        onClick: () => {
                          setCenterMode('home');
                          setActiveFeedTab('for-you');
                        },
                      }}
                    />
                  ) : (
                    <div className="space-y-6">
                      {groupedEntries.map((group) => (
                        <section key={group.key}>
                          <div className={`text-[12px] font-bold tracking-[-0.01em] px-1 mb-3 ${muted}`}>
                            {group.dayLabel}
                          </div>
                          {/* Cute squarish rounded 2-column card grid */}
                          <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
                            {group.items.map((entry, idx) => {
                              const ag = agentById.get(entry.agentId) || state.agents[0];
                              const lastAgentReply = [...entry.replies]
                                .reverse()
                                .find((r) => r.role === 'agent');
                              const entryVid = entry.link
                                ? entry.link.video || parseVideoUrl(entry.link.url)
                                : null;
                              const isEntryPending = pendingEntryIds.has(entry.id);
                              const isWide =
                                Boolean(entryVid) ||
                                entry.text.length > 150 ||
                                Boolean(lastAgentReply && lastAgentReply.text.length > 110) ||
                                isEntryPending;

                              return (
                                <motion.article
                                  key={entry.id}
                                  initial={{ opacity: 0, y: 6 }}
                                  animate={{
                                    opacity: 1,
                                    y: 0,
                                    transition: { duration: 0.2, delay: Math.min(idx * 0.025, 0.14), ease: EASE_OUT },
                                  }}
                                  onClick={() => openReaderForEntry(entry)}
                                  className={`rounded-[28px] border p-4 sm:p-5 flex flex-col justify-between min-h-[176px] cursor-pointer transition-colors duration-150 ${
                                    isWide ? 'col-span-2' : 'col-span-2 min-[430px]:col-span-1'
                                  } ${surfaceBg} ${
                                    isDark
                                      ? 'hover:border-white/[0.18] hover:bg-[#141418]'
                                      : 'hover:border-black/[0.16] hover:bg-zinc-50/50'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className={`size-6 rounded-full border inline-flex items-center justify-center text-[9.5px] font-bold shrink-0 ${monoTile}`}
                                        >
                                          {getAgentMonogram(ag?.name || 'Neo')}
                                        </span>
                                        <div className="flex items-center gap-1 min-w-0 text-[11.5px]">
                                          <span className={isDark ? 'text-white font-bold truncate' : 'text-zinc-950 font-bold truncate'}>
                                            {ag?.name || 'Neo'}
                                          </span>
                                          <span className={muted} aria-hidden="true">·</span>
                                          <span className={`font-semibold truncate ${muted}`}>
                                            {listById.get(entry.listId)?.name || 'Ideas'}
                                          </span>
                                        </div>
                                      </div>
                                      <span className={`text-[10.5px] font-semibold tabular-nums shrink-0 ${muted}`}>
                                        {formatTimeShort(entry.createdAt)}
                                      </span>
                                    </div>

                                    <p
                                      className={`mt-3 text-[13.5px] sm:text-[14px] font-medium leading-[1.5] whitespace-pre-wrap tracking-[-0.01em] ${
                                        isWide ? '' : 'line-clamp-4'
                                      } ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}
                                    >
                                      {entry.text}
                                    </p>

                                    {entry.link && (() => {
                                      if (entryVid) {
                                        return (
                                          <div className="mt-3.5">
                                            <ThreadVideoPlayer
                                              url={entry.link.url}
                                              title={entry.link.title}
                                              thumbnailUrl={entry.link.image}
                                              video={entry.link.video}
                                              isDark={isDark}
                                              onDiscuss={() => openEntryTab(entry)}
                                              onBookmark={() => {
                                                void SavedItemsStore.saveItem({
                                                  title: entry.link!.title,
                                                  url: entry.link!.url,
                                                  text: entry.link!.summary || entry.text,
                                                  thumbnail: entry.link!.image,
                                                  tags: ['video', 'threads'],
                                                });
                                                showNotice('Saved video to Bookmarks');
                                              }}
                                            />
                                          </div>
                                        );
                                      }
                                      return (
                                        <div
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openReaderForEntry(entry);
                                          }}
                                          className={`mt-3 flex items-center gap-2.5 p-2.5 rounded-2xl border transition-colors cursor-pointer ${elevatedBg}`}
                                        >
                                          {entry.link.image ? (
                                            <SafeEntryLinkThumb src={entry.link.image} monoTile={monoTile} />
                                          ) : (
                                            <div
                                              className={`size-8 rounded-full flex items-center justify-center shrink-0 border ${monoTile}`}
                                            >
                                              <Link2 className="size-3.5 opacity-75" strokeWidth={2} />
                                            </div>
                                          )}
                                          <div className="min-w-0 flex-1">
                                            <div className="text-[12px] font-bold truncate">{entry.link.title}</div>
                                            <div className={`text-[10.5px] truncate ${muted}`}>{entry.link.domain}</div>
                                          </div>
                                          <a
                                            href={entry.link.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label="Open original page"
                                            className={`size-7 rounded-full flex items-center justify-center shrink-0 ${subtleBtn}`}
                                          >
                                            <ExternalLink className="size-3 opacity-60" strokeWidth={2} />
                                          </a>
                                        </div>
                                      );
                                    })()}
                                  </div>

                                  {/* Inline animated Thinking loader inside pending card */}
                                  {isEntryPending && (
                                    <div className="mt-3.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
                                      <Bubble align="start" variant="muted" className="max-w-full">
                                        <BubbleContent
                                          className={`rounded-[18px] rounded-tl-md border px-3 py-1.5 ${
                                            isDark
                                              ? 'bg-white/[0.05] border-white/[0.09]'
                                              : 'bg-zinc-100/90 border-black/[0.05]'
                                          }`}
                                        >
                                          <Thinking
                                            size="sm"
                                            isDark={isDark}
                                            words={[
                                              'Searching X',
                                              'Checking Reddit',
                                              'Thinking',
                                              `Writing · ${activeModel.name.split(' ')[0]}`,
                                            ]}
                                          />
                                        </BubbleContent>
                                      </Bubble>
                                    </div>
                                  )}

                                  {/* Compact cute Bubble preview of latest agent reply */}
                                  {!isEntryPending && lastAgentReply && (
                                    <div className="mt-3.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
                                      <Bubble align="start" variant="muted" className="max-w-full w-full">
                                        <BubbleContent
                                          className={`w-full rounded-[20px] rounded-tl-md border px-3 py-2 text-[12.5px] leading-[1.45] line-clamp-3 ${
                                            isDark
                                              ? 'bg-white/[0.04] border-white/[0.08] text-zinc-200'
                                              : 'bg-zinc-100/80 border-black/[0.05] text-zinc-800'
                                          }`}
                                        >
                                          <span className={isDark ? 'text-white font-bold mr-1.5' : 'text-zinc-950 font-bold mr-1.5'}>
                                            {lastAgentReply.agentName || ag?.name}
                                          </span>
                                          {lastAgentReply.text.replace(/[#*`]/g, '')}
                                        </BubbleContent>
                                      </Bubble>
                                      <div
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openEntryTab(entry);
                                        }}
                                        className={`flex items-center justify-between mt-2 px-1 text-[11px] font-semibold tabular-nums hover:underline ${muted}`}
                                      >
                                        <span>
                                          {entry.replies.length > 1
                                            ? `${entry.replies.length} replies`
                                            : 'Open thread'}
                                        </span>
                                        {lastAgentReply.sources && lastAgentReply.sources.length > 0 && (
                                          <span>{lastAgentReply.sources.length} sources</span>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </motion.article>
                              );
                            })}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {centerMode === 'videos' && (
                <ThreadVideosView
                  entries={state.entries}
                  isDark={isDark}
                  onPostVideoToThread={(item) => void handlePostVideoToThread(item)}
                  onBookmarkVideo={handleBookmarkVideo}
                  onOpenEntry={openEntryTab}
                />
              )}

              {centerMode === 'planner' && (
                <motion.div
                  key="planner"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-2xl mx-auto space-y-5 pb-8"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-xl font-semibold tracking-[-0.02em]">Planner</h1>
                    <Segmented<PlannerFilter>
                      label="Filter tasks"
                      size="xs"
                      isDark={isDark}
                      value={plannerFilter}
                      onValueChange={setPlannerFilter}
                      options={[
                        { value: 'today', label: 'Today' },
                        { value: 'scheduled', label: 'Scheduled' },
                        { value: 'all', label: 'All' },
                        { value: 'completed', label: 'Done' },
                      ]}
                    />
                  </div>

                  {/* Quick add */}
                  <div className={`p-4 rounded-[26px] border space-y-2.5 ${surfaceBg}`}>
                    <input
                      type="text"
                      value={newTodoTitle}
                      onChange={(e) => setNewTodoTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newTodoTitle.trim()) {
                          DistillThreadsStore.addTodo({
                            title: newTodoTitle,
                            dueDate: newTodoDue || undefined,
                            repeat: newTodoRepeat,
                            priority: newTodoHigh ? 'high' : 'normal',
                          });
                          setNewTodoTitle('');
                        }
                      }}
                      placeholder="Add a commitment or weekly habit…"
                      className="w-full bg-transparent outline-none text-[14px] font-medium"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <input
                        type="date"
                        value={newTodoDue}
                        onChange={(e) => setNewTodoDue(e.target.value)}
                        className={`h-7.5 px-2.5 rounded-full border bg-transparent ${borderLine}`}
                      />
                      <select
                        value={newTodoRepeat}
                        onChange={(e) => setNewTodoRepeat(e.target.value as PlannerRepeat)}
                        className={`h-7.5 px-2.5 rounded-full border bg-transparent ${borderLine}`}
                      >
                        <option value="none">No repeat</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setNewTodoHigh((v) => !v)}
                        className={`h-7.5 px-3 rounded-full border font-semibold cursor-pointer transition-colors ${
                          newTodoHigh ? primaryBtn : `${borderLine} ${muted}`
                        }`}
                      >
                        Priority
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTodoTitle.trim()) return;
                          DistillThreadsStore.addTodo({
                            title: newTodoTitle,
                            dueDate: newTodoDue || undefined,
                            repeat: newTodoRepeat,
                            priority: newTodoHigh ? 'high' : 'normal',
                          });
                          setNewTodoTitle('');
                        }}
                        className={`ml-auto h-7.5 px-4 rounded-full font-bold cursor-pointer transition-colors ${primaryBtn}`}
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  {filteredTodos.length === 0 ? (
                    <EmptyState
                      isDark={isDark}
                      icon={ListTodo}
                      title="No tasks here"
                      description="Add a commitment above or commit suggestions directly from agent replies."
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {filteredTodos.map((t) => (
                        <div key={t.id} className={`flex items-center gap-3.5 p-4 rounded-[26px] border ${surfaceBg}`}>
                          <button
                            type="button"
                            onClick={() => DistillThreadsStore.toggleTodo(t.id)}
                            className={`size-5 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                              t.completed ? primaryBtn : isDark ? 'border-white/[0.25]' : 'border-black/[0.25]'
                            }`}
                            aria-label={t.completed ? 'Mark incomplete' : 'Mark complete'}
                          >
                            {t.completed && <Check className="size-3" strokeWidth={2.5} />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className={`text-[13.5px] font-semibold ${t.completed ? 'line-through opacity-50' : ''}`}>
                              {t.title}
                            </div>
                            <div className={`text-[11.5px] font-medium flex items-center gap-2 mt-0.5 tabular-nums ${muted}`}>
                              {t.dueDate && <span>{t.dueDate}</span>}
                              {t.repeat !== 'none' && <span>· Repeats {t.repeat}</span>}
                              {t.priority === 'high' && <Badge variant="outline">Priority</Badge>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => DistillThreadsStore.deleteTodo(t.id)}
                            className={`size-8 rounded-full flex items-center justify-center cursor-pointer ${subtleBtn}`}
                            aria-label="Delete task"
                          >
                            <Trash2 className="size-3.5 opacity-65" strokeWidth={2} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {centerMode === 'bookmarks' && (
                <motion.div
                  key="bookmarks"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-3xl mx-auto space-y-5 pb-8"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-bold tracking-[-0.025em]">Bookmarks</h1>
                      <p className={`text-[13px] mt-0.5 ${muted}`}>
                        Saved URLs and summaries across months.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className={`size-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${muted}`} strokeWidth={2.1} />
                      <input
                        type="text"
                        value={bookmarkQuery}
                        onChange={(e) => setBookmarkQuery(e.target.value)}
                        placeholder="Filter bookmarks…"
                        className={`w-full h-9 pl-9 pr-3.5 rounded-full border text-[13px] font-medium outline-none ${surfaceBg}`}
                      />
                    </div>
                  </div>
                  {filteredBookmarks.length === 0 ? (
                    <EmptyState
                      isDark={isDark}
                      icon={Bookmark}
                      title="No saved bookmarks"
                      description="Paste any URL in Threads to save and summarize it here."
                    />
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
                      {filteredBookmarks.map((b) => (
                        <div
                          key={b.id}
                          onClick={() => openReaderForBookmark(b)}
                          className={`col-span-2 min-[430px]:col-span-1 p-4 sm:p-5 rounded-[28px] border flex flex-col justify-between min-h-[168px] gap-2 cursor-pointer transition-colors ${surfaceBg} ${
                            isDark ? 'hover:border-white/[0.18]' : 'hover:border-black/[0.15]'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13.5px] font-bold line-clamp-2 leading-snug">
                                {b.title}
                              </span>
                              <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <a
                                  href={b.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`size-7 rounded-full flex items-center justify-center shrink-0 ${subtleBtn}`}
                                  aria-label="Open original page"
                                  title="Open original page"
                                >
                                  <ExternalLink className="size-3.5 opacity-60" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => void SavedItemsStore.removeItem(b.id)}
                                  className={`size-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${subtleBtn}`}
                                  aria-label="Delete bookmark"
                                >
                                  <Trash2 className="size-3.5 opacity-60" />
                                </button>
                              </div>
                            </div>
                            {b.text && (
                              <p className={`text-[12px] line-clamp-3 leading-relaxed ${muted}`}>
                                {b.text.replace(/[#*`]/g, '')}
                              </p>
                            )}
                          </div>
                          <div className={`text-[11px] font-semibold tabular-nums pt-2 border-t ${borderLine} ${muted}`}>
                            {extractDomain(b.url)} · {formatDateShort(b.savedAt || b.updatedAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {centerMode === 'chats' && (
                <motion.div
                  key="chats"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-2xl mx-auto space-y-5 pb-8"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-bold tracking-[-0.025em]">Chat history</h1>
                      <p className={`text-[13px] mt-0.5 ${muted}`}>
                        Indexed automatically for every agent.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className={`size-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${muted}`} strokeWidth={2.1} />
                      <input
                        type="text"
                        value={chatQuery}
                        onChange={(e) => setChatQuery(e.target.value)}
                        placeholder="Filter chats…"
                        className={`w-full h-9 pl-9 pr-3.5 rounded-full border text-[13px] font-medium outline-none ${surfaceBg}`}
                      />
                    </div>
                  </div>
                  {filteredChats.length === 0 ? (
                    <EmptyState
                      isDark={isDark}
                      icon={MessageSquare}
                      title="No chat history"
                      description="Conversations from Chat appear here."
                    />
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
                      {filteredChats.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onOpenChatThread?.(c.id)}
                          className={`col-span-2 min-[430px]:col-span-1 text-left p-4 sm:p-5 rounded-[28px] border flex flex-col justify-between min-h-[144px] transition-colors cursor-pointer ${surfaceBg} ${
                            isDark ? 'hover:border-white/[0.16]' : 'hover:border-black/[0.15]'
                          }`}
                        >
                          <div>
                            <span className="text-[13.5px] font-bold line-clamp-2 leading-snug block">
                              {c.title}
                            </span>
                            {c.preview && (
                              <p className={`text-[12px] mt-1.5 line-clamp-2 ${muted}`}>{c.preview}</p>
                            )}
                          </div>
                          <span className={`text-[11px] font-semibold mt-3 tabular-nums ${muted}`}>
                            {formatDateShort(c.updatedAt || c.createdAt)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Floating dynamic-grow prompt bar: zero scrim, zero background strip */}
          {(centerMode === 'home' || centerMode === 'list') && (
            <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-none bg-transparent px-3.5 sm:px-6 lg:px-10 pb-[max(0.95rem,env(safe-area-inset-bottom))] pt-2">
              <div className="max-w-2xl mx-auto">
                <LiquidGlassPromptInput
                  value={composerText}
                  onChange={setComposerText}
                  onSubmit={(val, modes, atts) => void handleSubmitEntry(val, modes, atts)}
                  placeholder="Ask anything, search X/Reddit, or @agent…"
                  isDark={isDark}
                  isSending={isSending}
                  agents={composerAgents}
                  selectedAgentId={composerAgentId}
                  onSelectAgent={setComposerAgentId}
                  lists={composerLists}
                  selectedListId={activeListId}
                  onSelectList={(id) => {
                    setActiveListId(id);
                    if (centerMode === 'list') setCenterMode('list');
                  }}
                  selectedModel={activeModel}
                  onSelectModel={handleSelectModel}
                  isRecording={isRecording}
                  onToggleVoice={toggleVoiceDictation}
                  onQuickCreateAgent={() => openAgentEditor()}
                  onOpenTopics={() => setTopicsModalOpen(true)}
                />
              </div>
            </div>
          )}
        </main>

        {/* Desktop Sidecar */}
        <AnimatePresence initial={false}>
          {sidecarOpen && (
            <motion.aside
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
              exit={{ opacity: 0, x: 24, transition: { duration: 0.14, ease: EASE_OUT } }}
              className={`hidden lg:flex lg:flex-col w-80 xl:w-96 shrink-0 border-l ${railBg}`}
            >
              {renderSidecarContent()}
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Mobile Left Drawer */}
        <AnimatePresence>
          {leftDrawerOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18 } }}
                exit={{ opacity: 0, transition: { duration: 0.14 } }}
                className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
                onClick={() => setLeftDrawerOpen(false)}
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0, transition: drawerSpring }}
                exit={{ x: '-100%', transition: { duration: 0.18, ease: EASE_OUT } }}
                className={`relative w-[248px] max-w-[76vw] h-full rounded-r-3xl overflow-hidden border-r shadow-2xl ${railBg}`}
              >
                {renderLeftRailContent(true)}
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Mobile Sidecar Sheet */}
        <AnimatePresence>
          {sidecarOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18 } }}
                exit={{ opacity: 0, transition: { duration: 0.14 } }}
                className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
                onClick={() => setSidecarOpen(false)}
              />
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0, transition: drawerSpring }}
                exit={{ x: '100%', transition: { duration: 0.18, ease: EASE_OUT } }}
                className={`relative w-[86vw] max-w-[332px] h-full rounded-l-3xl overflow-hidden border-l shadow-2xl ${railBg}`}
              >
                {renderSidecarContent()}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Create / Edit Agent Modal */}
      <AnimatePresence>
        {(editingAgent || creatingAgent) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16 } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => {
              setEditingAgent(null);
              setCreatingAgent(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.14, ease: EASE_OUT } }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border p-5 space-y-4 shadow-2xl ${elevatedBg}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`size-7 rounded-lg border inline-flex items-center justify-center text-[11px] font-semibold ${monoTile}`}
                  >
                    {getAgentMonogram(agentDraftName || 'A')}
                  </span>
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em]">
                    {editingAgent ? `Edit ${editingAgent.name}` : 'Create agent'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingAgent(null);
                    setCreatingAgent(false);
                  }}
                  className={`size-7 rounded-lg flex items-center justify-center cursor-pointer ${subtleBtn}`}
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="space-y-3 text-[13px]">
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Name</label>
                  <input
                    value={agentDraftName}
                    onChange={(e) => setAgentDraftName(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                    placeholder="e.g., MP3, Dexter, Heisenberg"
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Role</label>
                  <input
                    value={agentDraftArchetype}
                    onChange={(e) => setAgentDraftArchetype(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                    placeholder="e.g., Voice & Audio Producer"
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1.5 ${muted}`}>Engagement</label>
                  <Segmented<EngagementStyle>
                    label="Engagement style"
                    size="sm"
                    isDark={isDark}
                    value={agentDraftStyle}
                    onValueChange={setAgentDraftStyle}
                    className="w-full"
                    itemClassName="flex-1"
                    options={[
                      { value: 'invoked', label: 'Invoked' },
                      { value: 'relevant', label: 'Relevant' },
                      { value: 'engaged', label: 'Engaged' },
                    ]}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Personality & instructions</label>
                  <textarea
                    rows={3}
                    value={agentDraftPersona}
                    onChange={(e) => setAgentDraftPersona(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Goals</label>
                  <textarea
                    rows={2}
                    value={agentDraftGoals}
                    onChange={(e) => setAgentDraftGoals(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Trigger keywords (comma-separated)
                  </label>
                  <input
                    value={agentDraftKeywords}
                    onChange={(e) => setAgentDraftKeywords(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                    placeholder="audio, voice, podcast, mp3"
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Traits</label>
                  <input
                    value={agentDraftTraits}
                    onChange={(e) => setAgentDraftTraits(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                    placeholder="Calm, Precise, Voice-first"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                {editingAgent && !editingAgent.isPrimary ? (
                  <button
                    type="button"
                    onClick={() => {
                      DistillThreadsStore.deleteAgent(editingAgent.id);
                      setEditingAgent(null);
                      showNotice(`Removed ${editingAgent.name}`);
                    }}
                    className={`text-[12.5px] hover:underline cursor-pointer ${muted}`}
                  >
                    Delete agent
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={saveAgentDraft}
                  className={`h-8 px-4 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${primaryBtn}`}
                >
                  Save
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create List Modal */}
      <AnimatePresence>
        {createListOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16 } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setCreateListOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.14, ease: EASE_OUT } }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border p-5 space-y-4 shadow-2xl ${elevatedBg}`}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[15.5px] font-semibold tracking-[-0.015em]">Create list</h2>
                <button
                  type="button"
                  onClick={() => setCreateListOpen(false)}
                  className={`size-7 rounded-lg flex items-center justify-center cursor-pointer ${subtleBtn}`}
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="space-y-3 text-[13px]">
                <input
                  value={listDraftName}
                  onChange={(e) => setListDraftName(e.target.value)}
                  placeholder="List name"
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                />
                <input
                  value={listDraftDesc}
                  onChange={(e) => setListDraftDesc(e.target.value)}
                  placeholder="Short description"
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!listDraftName.trim()) return;
                  const created = DistillThreadsStore.addList({
                    name: listDraftName,
                    description: listDraftDesc,
                    accentColor: '#71717a',
                  });
                  setListDraftName('');
                  setListDraftDesc('');
                  setCreateListOpen(false);
                  setCenterMode('list');
                  setActiveListId(created.id);
                }}
                className={`w-full h-9 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${primaryBtn}`}
              >
                Create
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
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
              if (activeFeedTab !== 'for-you' && activeFeedTab !== 'following' && !topics.includes(activeFeedTab)) {
                setActiveFeedTab('for-you');
              }
              showNotice('Updated feed topics');
              void fetchDiscoverFeed('for-you', topics);
            }}
          />
        )}
      </AnimatePresence>

      {/* Full-Screen Editorial In-App Reader */}
      <AnimatePresence>
        {readerTarget && (
          <ThreadsReaderView
            target={
              readerTarget.kind === 'entry' && readerTarget.entry
                ? {
                    ...readerTarget,
                    entry: state.entries.find((e) => e.id === readerTarget.entry!.id) || readerTarget.entry,
                  }
                : readerTarget
            }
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
                  : state.entries.map((entry) => ({
                      kind: 'entry' as const,
                      id: entry.id,
                      title: entry.link?.title || entry.text.split('\n')[0].slice(0, 140),
                      url: entry.link?.url,
                      domain: entry.link?.domain,
                      platformLabel: listById.get(entry.listId)?.name || 'Threads',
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
                tags: [cur.topic || 'threads', 'reader'],
              });
              showNotice('Saved to Bookmarks');
            }}
            onReplyEntry={sendReplyTextToEntry}
            onDiscuss={(customQuestion, item) => {
              const cur = item || readerTarget;
              setReaderTarget(null);
              if (cur.kind === 'entry' && cur.entry) {
                const freshEntry = state.entries.find((e) => e.id === cur.entry!.id) || cur.entry;
                openEntryTab(freshEntry);
                if (customQuestion) {
                  void sendReplyTextToEntry(freshEntry, customQuestion);
                }
                return;
              }
              const discoverLike: DiscoverFeedItem = {
                id: cur.id,
                platform: (cur.platform as DiscoverFeedItem['platform']) || 'news',
                platformLabel: cur.platformLabel || cur.domain || 'Web',
                topic: cur.topic || 'reading',
                title: cur.title,
                snippet: cur.snippet,
                url: cur.url || '',
                domain: cur.domain || '',
                author: cur.author,
                thumbnailUrl: cur.imageUrl,
                video: cur.video,
              };
              void handleDiscussDiscoverItem(discoverLike, customQuestion);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
