import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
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
  type ThreadEntry,
  type ThreadReplySource,
} from '@/lib/distillThreadsStore';
import { drawerSpring, EASE_OUT } from '@/lib/motion-tokens';
import { onSavedItemsUpdated, SavedItemsStore, type SavedLibraryItem } from '@/lib/savedItemsStore';
import { ChatThreadsSwitcher } from './ChatThreadsSwitcher';
import { getPreferredDefaultModel, type ModelOption } from './GrokModelPicker';
import { ThreadsDiscoverFeed, type DiscoverFeedItem } from './ThreadsDiscoverFeed';
import { ThreadsOnboarding } from './ThreadsOnboarding';
import { Badge } from './ui/badge';
import { Bubble, BubbleContent } from './ui/bubble';
import { EmptyState } from './ui/empty-state';
import { Thinking } from './ui/loader';
import {
  type ComposerAttachmentItem,
  type PromptMenuMode,
} from './ui/liquid-glass-prompt-input';
import { Segmented } from './ui/segmented-control';
import { parseVideoUrl, type ThreadVideoSearchItem } from '@/lib/videoEmbeds';
import { ThreadAgentAvatar } from './ThreadAgentAvatar';
import { ThreadVideoPlayer } from './ThreadVideoPlayer';
import { ThreadVideosView } from './ThreadVideosView';
import { ThreadsReaderView, type ThreadsReaderTarget } from './ThreadsReaderView';
import { StudyFeedView } from './studyFeed/StudyFeedView';
import { DailyTop3ThreadCard } from './studyFeed/DailyTop3ThreadCard';

type CenterMode = 'home' | 'study' | 'list' | 'videos' | 'planner' | 'bookmarks' | 'chats';
type PlannerFilter = 'today' | 'scheduled' | 'all' | 'completed';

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
  const [topicMenuOpen, setTopicMenuOpen] = useState(false);

  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [composerAgentId, setComposerAgentId] = useState<string>('auto');
  const [isSending, setIsSending] = useState(false);
  const [pendingEntryIds, setPendingEntryIds] = useState<Set<string>>(() => new Set());
  const [entryErrors, setEntryErrors] = useState<Record<string, string>>({});
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const monthPickerRef = useRef<HTMLDivElement>(null);
  const topicMenuRef = useRef<HTMLDivElement>(null);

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
  const [agentDraftSystemPrompt, setAgentDraftSystemPrompt] = useState('');
  const [agentDraftSearchWebsites, setAgentDraftSearchWebsites] = useState('');
  const [agentDraftAutoSearch, setAgentDraftAutoSearch] = useState(true);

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

  const openEntryTab = (entry: ThreadEntry) => {
    setLeftDrawerOpen(false);
    openReaderForEntry(entry);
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
      setCenterMode('list');
      setActiveListId(targetListId || 'ideas');
    } else if (centerMode !== 'list') {
      setCenterMode('list');
      setActiveListId(targetListId || 'ideas');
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

      await requestReplyForEntry({
        entry: created,
        agent: chosenAgent,
        listName: targetListName,
        userMessage: `${modePrefix}${raw}`,
        unifiedMemory,
        modelId,
        forceSearch,
      });
    } catch {
      setEntryErrors((prev) => ({
        ...prev,
        [created.id]: 'Could not reach agent right now. Tap Retry to try again.',
      }));
      showNotice('Could not reach agent');
    } finally {
      setEntryPending(created.id, false);
      setIsSending(false);
    }
  };

  const requestReplyForEntry = async (opts: {
    entry: ThreadEntry;
    agent: DistillAgent;
    listName: string;
    userMessage: string;
    unifiedMemory: string;
    modelId: string;
    forceSearch?: boolean;
  }) => {
    const { entry, agent, listName, userMessage, unifiedMemory, modelId, forceSearch = false } = opts;
    setEntryErrors((prev) => {
      if (!prev[entry.id]) return prev;
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    const headers = await getAuthHeaders();
    const payload = JSON.stringify({
      agentName: agent.name,
      agentArchetype: agent.archetype,
      agentPersona: agent.persona,
      agentGoals: agent.goals,
      agentSystemPrompt: agent.systemPrompt || '',
      searchWebsites: Array.isArray(agent.searchWebsites) ? agent.searchWebsites : [],
      autoSearch: agent.autoSearch !== false,
      engagementStyle: agent.engagementStyle,
      listName,
      userMessage: userMessage.slice(0, 3900),
      unifiedMemory: unifiedMemory.slice(0, 13000),
      selectedModel: modelId,
      forceSearch,
    });

    let lastError = 'Could not get a reply. Tap Retry.';
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45_000);
      try {
        const res = await apiFetch('/api/threads/respond', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal,
        });
        const json = await safeReadJson(res);
        if (json.ok && typeof json.data?.reply === 'string' && json.data.reply.trim()) {
          DistillThreadsStore.addReply(entry.id, {
            role: 'agent',
            agentId: agent.id,
            agentName: agent.name,
            agentDotColor: '#a1a1aa',
            modelName: json.data.model || activeModel.name,
            text: json.data.reply,
            suggestedTodos: Array.isArray(json.data.suggestedTodos) ? json.data.suggestedTodos : [],
            sources: Array.isArray(json.data.sources) ? (json.data.sources as ThreadReplySource[]) : undefined,
            toolsUsed: Array.isArray(json.data.toolsUsed) ? json.data.toolsUsed : undefined,
            searchTrace: json.data.searchTrace || undefined,
          });
          return;
        }
        lastError = json.error || `HTTP ${res.status || 503}`;
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      } catch (err: any) {
        const isAbort = err?.name === 'AbortError';
        lastError = isAbort
          ? 'Request timed out. Tap Retry.'
          : 'Network error. Tap Retry.';
        if (!isAbort && attempt === 0) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    setEntryErrors((prev) => ({ ...prev, [entry.id]: lastError }));
    showNotice(lastError);
  };

  const handleRetryEntry = async (entry: ThreadEntry) => {
    if (pendingEntryIds.has(entry.id)) return;
    const chosenAgent = pickRelevantAgent(entry.text, state.agents, entry.agentId);
    const listName = listById.get(entry.listId)?.name || 'Ideas';
    const modelId = activeModel.geminiModel || activeModel.id;
    setEntryPending(entry.id, true);
    try {
      const unifiedMemory = DistillThreadsStore.buildUnifiedContext({
        listId: entry.listId,
        chatThreads,
        savedItems: bookmarks,
      });
      await requestReplyForEntry({
        entry,
        agent: chosenAgent,
        listName,
        userMessage: entry.text,
        unifiedMemory,
        modelId,
        forceSearch: false,
      });
    } finally {
      setEntryPending(entry.id, false);
    }
  };

  const sendReplyTextToEntry = async (entry: ThreadEntry, rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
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
          agentSystemPrompt: ag.systemPrompt || '',
          searchWebsites: Array.isArray(ag.searchWebsites) ? ag.searchWebsites : [],
          autoSearch: ag.autoSearch !== false,
          engagementStyle: ag.engagementStyle,
          listName: listById.get(entry.listId)?.name || 'Everything',
          userMessage: text.slice(0, 3900),
          threadContext: threadContext.slice(0, 9500),
          unifiedMemory: unifiedMemory.slice(0, 13000),
          selectedModel: activeModel.geminiModel || activeModel.id,
        }),
      });
      const json = await safeReadJson(res);
      if (json.ok && typeof json.data?.reply === 'string' && json.data.reply.trim()) {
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
          searchTrace: json.data.searchTrace || undefined,
        });
      } else {
        const msg = json.error || `HTTP ${res.status || 503}`;
        setEntryErrors((prev) => ({ ...prev, [entry.id]: msg }));
        showNotice(msg);
      }
    } catch {
      const msg = 'Network error. Tap Retry.';
      setEntryErrors((prev) => ({ ...prev, [entry.id]: msg }));
      showNotice(msg);
    } finally {
      setEntryPending(entry.id, false);
    }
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
    setCenterMode('list');
    setActiveListId(targetListId);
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
      setAgentDraftSystemPrompt(agent.systemPrompt || '');
      setAgentDraftSearchWebsites((agent.searchWebsites || []).join(', '));
      setAgentDraftAutoSearch(agent.autoSearch !== false);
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
      setAgentDraftSystemPrompt('');
      setAgentDraftSearchWebsites('reuters.com, apnews.com, news.ycombinator.com');
      setAgentDraftAutoSearch(true);
    }
  };

  const saveAgentDraft = () => {
    if (!agentDraftName.trim()) return;
    DistillThreadsStore.saveAgent({
      id: editingAgent?.id,
      name: agentDraftName.trim(),
      archetype: agentDraftArchetype.trim() || 'Personal Agent',
      persona: agentDraftPersona.trim() || 'Calm, concise, and grounded in live sources.',
      goals: agentDraftGoals.trim(),
      systemPrompt: agentDraftSystemPrompt.trim(),
      searchWebsites: agentDraftSearchWebsites
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12),
      autoSearch: agentDraftAutoSearch,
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
          { id: 'study', label: 'Study Feed', icon: BookOpen, count: 0 },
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
      <div className="flex-1 min-h-0">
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
        <div className="space-y-0.5 pb-4">
          {state.lists.map((list) => {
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

        <div className="size-8.5 shrink-0" aria-hidden="true" />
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

          {/* Clean scrollable topic tabs bar with compact overflow menu */}
          {centerMode === 'home' && (
            <div className={`shrink-0 border-b flex items-center gap-1 pl-3 pr-2.5 sm:px-6 relative z-20 ${borderLine}`}>
              <div className="relative flex-1 min-w-0">
                <div
                  className="flex items-center gap-0.5 overflow-x-auto no-scrollbar pr-6"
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
                        className={`relative shrink-0 px-3 h-11 flex items-center justify-center text-[13.5px] tracking-[-0.01em] cursor-pointer transition-colors whitespace-nowrap ${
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
                            className={`absolute bottom-0 left-3 right-3 h-[2.5px] rounded-full ${
                              isDark ? 'bg-white' : 'bg-zinc-950'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l ${
                    isDark ? 'from-[#000000] to-transparent' : 'from-white to-transparent'
                  }`}
                />
              </div>

              <div ref={topicMenuRef} className="relative shrink-0 flex items-center">
                <button
                  type="button"
                  onClick={() => setTopicMenuOpen((v) => !v)}
                  aria-label="Feed options and topics"
                  aria-haspopup="menu"
                  aria-expanded={topicMenuOpen}
                  title="Topics & views"
                  className={`shrink-0 size-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    topicMenuOpen
                      ? isDark
                        ? 'bg-white/[0.12] text-white'
                        : 'bg-zinc-900/[0.08] text-zinc-950'
                      : subtleBtn
                  }`}
                >
                  <Plus
                    className={`size-4 transition-transform duration-150 ${topicMenuOpen ? 'rotate-45' : ''}`}
                    strokeWidth={2.2}
                  />
                </button>

                <AnimatePresence>
                  {topicMenuOpen && (
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, y: -4, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.14, ease: EASE_OUT } }}
                      exit={{ opacity: 0, y: -4, scale: 0.97, transition: { duration: 0.1 } }}
                      className={`absolute right-0 top-10 w-48 rounded-xl border p-1.5 shadow-lg z-40 ${
                        isDark
                          ? 'bg-[#141418] border-white/[0.12] text-zinc-100'
                          : 'bg-white border-black/[0.09] text-zinc-900'
                      }`}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTopicMenuOpen(false);
                          setTopicsModalOpen(true);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${subtleBtn}`}
                      >
                        <Plus className="size-3.5 shrink-0 opacity-80" strokeWidth={2.2} />
                        <span className="truncate">Customize topics</span>
                      </button>
                      <div className={`my-1 border-t ${borderLine}`} />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTopicMenuOpen(false);
                          setCenterMode('study');
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${subtleBtn}`}
                      >
                        <BookOpen className="size-3.5 shrink-0 opacity-80" strokeWidth={2.1} />
                        <span className="truncate">Study Feed</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTopicMenuOpen(false);
                          setCenterMode('videos');
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${subtleBtn}`}
                      >
                        <PlaySquare className="size-3.5 shrink-0 opacity-80" strokeWidth={2.1} />
                        <span className="truncate">Videos</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTopicMenuOpen(false);
                          setCenterMode('planner');
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${subtleBtn}`}
                      >
                        <ListTodo className="size-3.5 shrink-0 opacity-80" strokeWidth={2.1} />
                        <span className="truncate">Planner</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-6 lg:px-10 pt-5 pb-6 sm:pb-8">
            <AnimatePresence mode="wait" initial={false}>
              {centerMode === 'home' && (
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
                    <div className="space-y-4">
                      {activeFeedTab === 'for-you' && (
                        <DailyTop3ThreadCard
                          isDark={isDark}
                          onNotice={showNotice}
                          onDiscuss={(title, url, context) =>
                            void handleDiscussDiscoverItem(
                              {
                                id: `top3-${Date.now()}`,
                                platform: 'rss',
                                platformLabel: 'Daily Top 3',
                                topic: 'tech',
                                title,
                                snippet: context,
                                url,
                                domain: extractDomain(url),
                              },
                              context
                            )
                          }
                        />
                      )}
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
                    </div>
                  )}
                </motion.div>
              )}

              {centerMode === 'study' && (
                <motion.div
                  key="study-feed"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                >
                  <div className="max-w-2xl mx-auto mb-3">
                    <button
                      type="button"
                      onClick={() => setCenterMode('home')}
                      className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${subtleBtn}`}
                    >
                      <ChevronLeft className="size-4" strokeWidth={2} />
                      <span>Back to Feed</span>
                    </button>
                  </div>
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
                    onDiscuss={(title, url, context) =>
                      void handleDiscussDiscoverItem(
                        {
                          id: `study-discuss-${Date.now()}`,
                          platform: 'rss',
                          platformLabel: 'Study Feed',
                          topic: 'study',
                          title,
                          snippet: context,
                          url: url || 'https://en.wikipedia.org/wiki/Active_recall',
                          domain: url ? extractDomain(url) : 'study-feed',
                        },
                        context
                      )
                    }
                  />
                </motion.div>
              )}

              {centerMode === 'list' && (
                <motion.div
                  key={`list-${activeListId}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  className="max-w-2xl mx-auto pb-8"
                >
                  {centerMode === 'list' && activeListObj && (
                    <div className="mb-6">
                      <h1 className="text-xl font-bold tracking-[-0.025em]">{activeListObj.name}</h1>
                      {activeListObj.description && (
                        <p className={`text-[13px] mt-1 ${muted}`}>{activeListObj.description}</p>
                      )}
                    </div>
                  )}

                  {groupedEntries.length === 0 ? (
                    <EmptyState
                      isDark={isDark}
                      icon={GalleryVerticalEnd}
                      title={`${activeListObj?.name || 'List'} is empty`}
                      description="Discuss any post from For you to save threads and notes into this list."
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
                                  onClick={() => openEntryTab(entry)}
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
                                        <ThreadAgentAvatar name={ag?.name || 'Neo'} size={24} />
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
                                              ag?.searchWebsites && ag.searchWebsites.length > 0
                                                ? `Searching ${ag.searchWebsites.slice(0, 2).join(', ')}`
                                                : 'Searching news & web',
                                              'Checking sources',
                                              `Writing · ${activeModel.name.split(' ')[0]}`,
                                            ]}
                                          />
                                        </BubbleContent>
                                      </Bubble>
                                    </div>
                                  )}

                                  {/* Empty / Failed reply state with Retry */}
                                  {!isEntryPending && !lastAgentReply && (
                                    <div className="mt-3.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2">
                                      <span className={`text-[11.5px] truncate ${muted}`}>
                                        {entryErrors[entry.id] || `No reply from ${ag?.name || 'agent'} yet`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleRetryEntry(entry);
                                        }}
                                        className={`h-7 px-3 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                                          isDark
                                            ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                                            : 'bg-zinc-950 text-white hover:bg-zinc-800'
                                        }`}
                                      >
                                        {entryErrors[entry.id] ? 'Retry' : `Ask ${ag?.name || 'agent'}`}
                                      </button>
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
                                      {lastAgentReply.searchTrace?.queries?.[0] && (
                                        <div className={`mt-1.5 px-1 text-[10.5px] truncate ${muted}`}>
                                          Searched “{lastAgentReply.searchTrace.queries[0]}”
                                          {lastAgentReply.searchTrace.sites.length > 0
                                            ? ` · ${lastAgentReply.searchTrace.sites.slice(0, 3).join(', ')}`
                                            : ''}
                                        </div>
                                      )}
                                      <div
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openEntryTab(entry);
                                        }}
                                        className={`flex items-center justify-between mt-1.5 px-1 text-[11px] font-semibold tabular-nums hover:underline ${muted}`}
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

        </main>

        {/* Mobile Left Drawer */}
        <AnimatePresence>
          {leftDrawerOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18 } }}
                exit={{ opacity: 0, transition: { duration: 0.14 } }}
                className="absolute inset-0 bg-black/65"
                onClick={() => setLeftDrawerOpen(false)}
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0, transition: drawerSpring }}
                exit={{ x: '-100%', transition: { duration: 0.16, ease: EASE_OUT } }}
                className={`relative w-[248px] max-w-[76vw] h-full rounded-r-3xl overflow-hidden border-r shadow-xl ${railBg}`}
              >
                {renderLeftRailContent(true)}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Create List Modal */}
      <AnimatePresence>
        {createListOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16 } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75"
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
