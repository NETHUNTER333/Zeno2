import React, { useState, useMemo, useEffect, useRef, Suspense, lazy } from 'react';
import {
  Plus,
  Trash2,
  Search,
  Moon,
  Sun,
  Pencil,
  MoreHorizontal,
  Download,
  FileText,
  X,
  ChevronRight,
  Pin,
  Trophy,
  Calendar as CalendarIcon,
  Shield,
  Gift,
  Award,
  MessageSquare,
  Upload,
  Film,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { ChatMessage, SavedBookmark, KnowledgeVaultItem } from '../types';
import { BounceSidebar, BounceSidebarItem } from './ui/bounce-sidebar';
import {
  UserAccountStore,
  DailyStreakData,
  STREAK_MILESTONES,
  EvaluatedBadge,
} from '../lib/userAccountStore';
import { KnowledgeVaultStore } from '../lib/growthStore';
import {
  DistillThreadsStore,
  onDistillThreadsUpdated,
  type DistillAgent,
} from '../lib/distillThreadsStore';
import { ThreadAgentAvatar } from './ThreadAgentAvatar';
import { ChatAgentsModal } from './ChatAgentsModal';
import { auth } from '../lib/firebase';
import { ModalSkeleton } from './Skeleton';

const StreakModal = lazy(() =>
  import('./StreakModal').then((m) => ({ default: m.StreakModal }))
);


export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  preview?: string;
  messages?: ChatMessage[];
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  threads: ChatThread[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onNewChat: () => void;
  onDeleteThread: (threadId: string) => void;
  onUpdateThreadTitle: (threadId: string, newTitle: string) => void;
  onExportThread?: (threadId: string, format: 'markdown' | 'pdf') => void;
  archivedThreadIds?: string[];
  onToggleArchiveThread?: (threadId: string) => void;
  onOpenSettings: () => void;
  onOpenAccountModal?: (tab?: string) => void;
  onOpenOnboarding?: () => void;
  onOpenGrowthHub?: (tab: 'discover' | 'vault' | 'weekly' | 'passes' | 'feedback') => void;
  onOpenPricing?: (highlightPlan?: 'free' | 'spark' | 'fire') => void;
  onOpenHitaishi?: () => void;
  onOpenAutomations?: () => void;
  activeChatAgentId?: string | null;
  onSelectChatAgent?: (agent: DistillAgent | null) => void;
  onSelectPinnedMessage?: (threadId: string, messageId: string, snippet: string) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}


function getMatchingSnippet(thread: ChatThread, rawQuery: string): string | undefined {
  const q = rawQuery.trim().toLowerCase();
  if (!q || !thread.messages || thread.messages.length === 0) return undefined;

  for (const msg of thread.messages) {
    const content = (msg.content || '').replace(/\s+/g, ' ').trim();
    const idx = content.toLowerCase().indexOf(q);
    if (idx !== -1) {
      const start = Math.max(0, idx - 24);
      const end = Math.min(content.length, idx + q.length + 46);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < content.length ? '…' : '';
      return `${prefix}${content.slice(start, end)}${suffix}`;
    }

    if (msg.attachments) {
      const attMatch = msg.attachments.find((a) => (a.name || '').toLowerCase().includes(q));
      if (attMatch) return `Attachment: ${attMatch.name}`;
    }
  }
  return undefined;
}

const ThreadTrailingMenu: React.FC<{
  thread: ChatThread;
  isDark: boolean;
  isArchived?: boolean;
  onDeleteThread: (id: string) => void;
  onUpdateThreadTitle: (id: string, title: string) => void;
  onExportThread?: (id: string, format: 'markdown' | 'pdf') => void;
  onToggleArchiveThread?: (id: string) => void;
}> = ({
  thread,
  isDark,
  isArchived = false,
  onDeleteThread,
  onUpdateThreadTitle,
  onExportThread,
  onToggleArchiveThread,
}) => {
  const [showMenu, setShowMenu] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(thread.title);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!showMenu && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      // If within 230px of bottom, open upside above the item
      setOpenUpward(spaceBelow < 230);
    }
    setShowMenu((prev) => !prev);
  };

  const handleSaveTitle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (titleDraft.trim()) {
      onUpdateThreadTitle(thread.id, titleDraft.trim());
    }
    setIsEditingTitle(false);
    setShowMenu(false);
  };

  return (
    <div className="relative flex items-center">
      {isEditingTitle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-transparent"
          onClick={(e) => {
            e.stopPropagation();
            setIsEditingTitle(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-72 p-3.5 rounded-2xl border shadow-2xl ${
              isDark ? 'bg-[#18181b] border-white/15 text-white' : 'bg-white border-black/10 text-black'
            }`}
          >
            <div className="text-xs font-semibold mb-2">Rename conversation</div>
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (titleDraft.trim()) onUpdateThreadTitle(thread.id, titleDraft.trim());
                  setIsEditingTitle(false);
                } else if (e.key === 'Escape') {
                  setIsEditingTitle(false);
                }
              }}
              className={`w-full rounded-xl border px-2.5 py-1.5 text-xs mb-2.5 outline-none ${
                isDark ? 'bg-black/40 border-white/15 text-white' : 'bg-neutral-50 border-black/15 text-black'
              }`}
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setIsEditingTitle(false)}
                className="px-2.5 py-1 rounded-lg text-xs opacity-70 hover:opacity-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTitle}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-white text-black hover:bg-neutral-200'
                    : 'bg-black text-white hover:bg-neutral-800'
                }`}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        onClick={toggleMenu}
        className={`p-1 rounded-lg transition-colors cursor-pointer ${
          isDark
            ? 'text-[#8a8a8a] hover:text-white hover:bg-[#2c2c2c]'
            : 'text-[#666666] hover:text-[#0d0d0d] hover:bg-[#e0e0e0]'
        }`}
        title="Chat options"
        aria-label="Chat options"
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>

      {showMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(false);
            }}
          />
          <div
            className={`absolute right-0 z-50 w-44 rounded-2xl shadow-xl border py-1.5 ${
              openUpward ? 'bottom-full mb-1.5 origin-bottom-right' : 'top-7 origin-top-right'
            } ${
              isDark
                ? 'bg-[#18181b] border-white/[0.1] text-white'
                : 'bg-white border-zinc-200 text-zinc-900'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setTitleDraft(thread.title);
                setShowMenu(false);
                setIsEditingTitle(true);
              }}
              className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-[#f0f0f0]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5 opacity-80" />
              <span>Rename</span>
            </button>

            {onExportThread && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onExportThread(thread.id, 'markdown');
                  }}
                  className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-[#f0f0f0]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 opacity-80" />
                  <span>Export Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onExportThread(thread.id, 'pdf');
                  }}
                  className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-[#f0f0f0]'
                  }`}
                >
                  <Download className="w-3.5 h-3.5 opacity-80" />
                  <span>Export PDF</span>
                </button>
              </>
            )}

            {onToggleArchiveThread && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  onToggleArchiveThread(thread.id);
                }}
                className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                  isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-[#f0f0f0]'
                }`}
              >
                {isArchived ? (
                  <ArchiveRestore className="w-3.5 h-3.5 opacity-80" />
                ) : (
                  <Archive className="w-3.5 h-3.5 opacity-80" />
                )}
                <span>{isArchived ? 'Unarchive' : 'Archive'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(false);
                onDeleteThread(thread.id);
              }}
              className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                isDark ? 'text-white/80 hover:text-white hover:bg-[#2a2a2a]' : 'text-black/80 hover:text-black hover:bg-[#f0f0f0]'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5 opacity-80" />
              <span>Delete</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  threads,
  activeThreadId,
  onSelectThread,
  onNewChat,
  onDeleteThread,
  onUpdateThreadTitle,
  onExportThread,
  archivedThreadIds,
  onToggleArchiveThread,
  onOpenSettings,
  onOpenAccountModal,
  onOpenOnboarding,
  onOpenGrowthHub,
  onOpenPricing,
  onOpenHitaishi,
  onOpenAutomations,
  activeChatAgentId,
  onSelectChatAgent,
  onSelectPinnedMessage,
  theme,
  onToggleTheme,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isWorkspaceCollapsed, setIsWorkspaceCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kinich_sidebar_workspace_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isAgentsCollapsed, setIsAgentsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kinich_sidebar_agents_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [showAllChatAgents, setShowAllChatAgents] = useState(false);
  const [chatAgents, setChatAgents] = useState<DistillAgent[]>(() =>
    DistillThreadsStore.getState().agents
  );
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [editingChatAgent, setEditingChatAgent] = useState<DistillAgent | null>(null);
  const [isArchivesExpanded, setIsArchivesExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kinich_sidebar_archives_expanded') === 'true';
    } catch {
      return false;
    }
  });
  const [userProfile, setUserProfile] = useState(() => UserAccountStore.getProfile());
  const [userSub, setUserSub] = useState(() => UserAccountStore.getSubscription());
  const [usageQuota, setUsageQuota] = useState(() => UserAccountStore.getUsage());
  const [pinnedMessages, setPinnedMessages] = useState<SavedBookmark[]>(() =>
    UserAccountStore.getBookmarks()
  );
  const [vaultItems, setVaultItems] = useState<KnowledgeVaultItem[]>(() =>
    KnowledgeVaultStore.getAll()
  );
  const [dailyStreak, setDailyStreak] = useState<DailyStreakData>(() =>
    UserAccountStore.getDailyStreak(threads)
  );
  const [evaluatedBadges, setEvaluatedBadges] = useState<EvaluatedBadge[]>(() =>
    UserAccountStore.getEvaluatedBadges(threads)
  );
  const [showStreakPanel] = useState(false);
  const [showStreakModal, setShowStreakModal] = useState(false);
  const [streakModalTab, setStreakModalTab] = useState<
    'calendar' | 'badges' | 'milestones' | 'protection'
  >('calendar');
  const isDark = theme === 'dark';

  const openStreakCenter = (
    tab: 'calendar' | 'badges' | 'milestones' | 'protection' = 'calendar'
  ) => {
    if (UserAccountStore.isGuest()) {
      window.dispatchEvent(
        new CustomEvent('kinich-open-auth', {
          detail: { reason: 'Sign in or upgrade to unlock Streaks, Badges & cloud sync.' },
        })
      );
      return;
    }
    setStreakModalTab(tab);
    setShowStreakModal(true);
  };

  useEffect(() => {
    const handleOpenStreakEvent = (e: Event) => {
      const custom = e as CustomEvent<{
        tab?: 'calendar' | 'badges' | 'milestones' | 'protection';
      }>;
      openStreakCenter(custom.detail?.tab || 'calendar');
    };
    window.addEventListener('kinich-open-streak-modal', handleOpenStreakEvent);
    return () => window.removeEventListener('kinich-open-streak-modal', handleOpenStreakEvent);
  }, []);

  const toggleWorkspaceCollapsed = () => {
    setIsWorkspaceCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kinich_sidebar_workspace_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const toggleAgentsCollapsed = () => {
    setIsAgentsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kinich_sidebar_agents_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    return onDistillThreadsUpdated(() => {
      setChatAgents(DistillThreadsStore.getState().agents);
    });
  }, []);

  const toggleArchivesExpanded = () => {
    setIsArchivesExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kinich_sidebar_archives_expanded', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    setDailyStreak(UserAccountStore.getDailyStreak(threads));
    setEvaluatedBadges(UserAccountStore.getEvaluatedBadges(threads));
  }, [threads]);

  useEffect(() => {
    const syncProfile = () => {
      setUserProfile(UserAccountStore.getProfile());
      setUserSub(UserAccountStore.getSubscription());
      setUsageQuota(UserAccountStore.getUsage());
      setPinnedMessages(UserAccountStore.getBookmarks());
      setVaultItems(KnowledgeVaultStore.getAll());
      setDailyStreak(UserAccountStore.getDailyStreak(threads));
      setEvaluatedBadges(UserAccountStore.getEvaluatedBadges(threads));
    };
    window.addEventListener('kinich-account-updated', syncProfile);
    window.addEventListener('kinich-growth-updated', syncProfile);
    window.addEventListener('kinich-sage-organized', syncProfile);
    return () => {
      window.removeEventListener('kinich-account-updated', syncProfile);
      window.removeEventListener('kinich-growth-updated', syncProfile);
      window.removeEventListener('kinich-sage-organized', syncProfile);
    };
  }, [threads]);

  const unlockedBadgesCount = useMemo(
    () => evaluatedBadges.filter((b) => b.isUnlocked).length,
    [evaluatedBadges]
  );

  const featuredBadge = useMemo(
    () =>
      evaluatedBadges.find((b) => b.isFeatured && b.isUnlocked) ||
      evaluatedBadges.find((b) => b.isUnlocked) ||
      evaluatedBadges[0],
    [evaluatedBadges]
  );

  const last7DaysStrip = useMemo(() => {
    const activeSet = new Set(dailyStreak.activeDates || []);
    const frozenSet = new Set(dailyStreak.frozenDates || []);
    const days: Array<{
      key: string;
      label: string;
      isActive: boolean;
      isFrozen: boolean;
      goalMet: boolean;
      isToday: boolean;
    }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayNum = String(d.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${dayNum}`;
      const label = d.toLocaleDateString('en-US', { weekday: 'narrow' });
      const isActive = activeSet.has(key);
      const count = Number(dailyStreak.dailyCounts?.[key] || (isActive ? 1 : 0));
      days.push({
        key,
        label,
        isActive,
        isFrozen: frozenSet.has(key),
        goalMet: isActive && count >= (dailyStreak.dailyGoal || 3),
        isToday: i === 0,
      });
    }
    return days;
  }, [dailyStreak]);

  const nextStreakMilestone = useMemo(() => {
    const claimedSet = new Set(dailyStreak.claimedMilestones || []);
    const maxReached = Math.max(dailyStreak.currentStreak, dailyStreak.longestStreak);
    const unclaimedReady = STREAK_MILESTONES.find(
      (m) => maxReached >= m.days && !claimedSet.has(m.days)
    );
    if (unclaimedReady) return { milestone: unclaimedReady, canClaim: true };
    const upcoming =
      STREAK_MILESTONES.find((m) => m.days > dailyStreak.currentStreak) ||
      STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
    return { milestone: upcoming, canClaim: false };
  }, [dailyStreak]);


  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredThreads = useMemo(() => {
    if (!normalizedQuery) return threads;

    return threads.filter((t) => {
      if ((t.title || '').toLowerCase().includes(normalizedQuery)) return true;
      if ((t.preview || '').toLowerCase().includes(normalizedQuery)) return true;

      if (Array.isArray(t.messages)) {
        for (const m of t.messages) {
          if ((m.content || '').toLowerCase().includes(normalizedQuery)) return true;
          if (
            Array.isArray(m.attachments) &&
            m.attachments.some((a) => (a.name || '').toLowerCase().includes(normalizedQuery))
          ) {
            return true;
          }
          if (
            Array.isArray(m.sources) &&
            m.sources.some(
              (s) =>
                (s.title || '').toLowerCase().includes(normalizedQuery) ||
                (s.snippet || '').toLowerCase().includes(normalizedQuery)
            )
          ) {
            return true;
          }
          if (
            Array.isArray(m.videos) &&
            m.videos.some((v) => (v.title || '').toLowerCase().includes(normalizedQuery))
          ) {
            return true;
          }
          if (
            Array.isArray(m.arxivPapers) &&
            m.arxivPapers.some((p) => (p.title || '').toLowerCase().includes(normalizedQuery))
          ) {
            return true;
          }
          if (
            Array.isArray(m.githubRepos) &&
            m.githubRepos.some((r) => (r.name || r.description || '').toLowerCase().includes(normalizedQuery))
          ) {
            return true;
          }
        }
      }
      return false;
    });
  }, [threads, normalizedQuery]);

  const archivedIdSet = useMemo(
    () => new Set(archivedThreadIds || []),
    [archivedThreadIds]
  );

  const activeThreads = useMemo(
    () => filteredThreads.filter((t) => !archivedIdSet.has(t.id)),
    [filteredThreads, archivedIdSet]
  );

  const archivedThreads = useMemo(
    () => filteredThreads.filter((t) => archivedIdSet.has(t.id)),
    [filteredThreads, archivedIdSet]
  );

  const filteredPinnedMessages = useMemo(() => {
    if (!normalizedQuery) return pinnedMessages;
    return pinnedMessages.filter(
      (bm) =>
        (bm.snippet || '').toLowerCase().includes(normalizedQuery) ||
        (bm.threadTitle || '').toLowerCase().includes(normalizedQuery)
    );
  }, [pinnedMessages, normalizedQuery]);

  // Build Rare UI BounceSidebar items from workspace actions, pinned messages & categorized threads
  const { bounceItems, activeBounceIndex } = useMemo(() => {
    const items: BounceSidebarItem[] = [];
    let currentActiveIdx = isWorkspaceCollapsed ? -1 : 1; // Default to "New Conversation" when expanded and no thread is selected

    items.push({
      id: 'heading-workspace',
      label: 'Workspace',
      heading: true,
      onClick: toggleWorkspaceCollapsed,
      trailing: (
        <span className="inline-flex items-center gap-1 text-[10px] font-medium tracking-normal normal-case opacity-80">
          <span className="text-[10px]">{isWorkspaceCollapsed ? 'Show' : 'Hide'}</span>
          <ChevronRight
            className={`w-3.5 h-3.5 transition-transform duration-200 ${
              isWorkspaceCollapsed ? '' : 'rotate-90'
            }`}
          />
        </span>
      ),
    });

    if (!isWorkspaceCollapsed) {
      items.push({
        id: 'action-new-chat',
        label: 'New Conversation',
        icon: (
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
              isDark
                ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/25'
                : 'bg-indigo-100 text-indigo-600 ring-1 ring-indigo-200'
            }`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
          </span>
        ),
        onClick: () => {
          onNewChat();
          if (window.innerWidth < 768) onClose();
        },
      });
      items.push({
        id: 'action-video-studio',
        label: 'Video Studio',
        sublabel: 'Chaptered study videos',
        icon: (
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
              isDark
                ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/25'
                : 'bg-rose-100 text-rose-600 ring-1 ring-rose-200'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
          </span>
        ),
        onClick: () => {
          window.dispatchEvent(new CustomEvent('kinich-open-video-gen'));
          if (window.innerWidth < 768) onClose();
        },
      });
      if (onOpenHitaishi) {
        items.push({
          id: 'action-hitaishi',
          label: 'Hitaishi',
          sublabel: 'Voice companions & live stage',
          icon: (
            <img
              src="/hitaishi-assets/characters/n01/avatar.webp"
              alt="Hitaishi"
              className="w-6 h-6 rounded-lg object-cover shrink-0 ring-1 ring-amber-400/60"
            />
          ),
          onClick: () => {
            onOpenHitaishi();
            if (window.innerWidth < 768) onClose();
          },
        });
      }
      if (onOpenGrowthHub) {
        items.push({
          id: 'action-passes',
          label: 'Referrals',
          sublabel: 'Invite friends for rewards',
          icon: (
            <span
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/25'
                  : 'bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
            </span>
          ),
          onClick: () => {
            onOpenGrowthHub('passes');
            if (window.innerWidth < 768) onClose();
          },
        });
      }
    }

    // Agents section inside Chat sidebar
    items.push({
      id: 'heading-chat-agents',
      label: 'Agents',
      heading: true,
      onClick: toggleAgentsCollapsed,
      trailing: (
        <span className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditingChatAgent(null);
              setAgentModalOpen(true);
            }}
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              isDark
                ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                : 'text-zinc-500 hover:text-zinc-900 hover:bg-black/[0.06]'
            }`}
            title="Create agent"
            aria-label="Create agent"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
          </button>
          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium tracking-normal normal-case opacity-80">
            <span className="text-[10px]">{isAgentsCollapsed ? 'Show' : 'Hide'}</span>
            <ChevronRight
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                isAgentsCollapsed ? '' : 'rotate-90'
              }`}
            />
          </span>
        </span>
      ),
    });

    if (!isAgentsCollapsed) {
      const visibleAgents = showAllChatAgents ? chatAgents : chatAgents.slice(0, 6);
      visibleAgents.forEach((ag) => {
        const idx = items.length;
        const isSelected = activeChatAgentId === ag.id;
        if (isSelected) {
          currentActiveIdx = idx;
        }
        items.push({
          id: `chat-agent-${ag.id}`,
          label: ag.name,
          sublabel: ag.archetype,
          icon: <ThreadAgentAvatar name={ag.name} size={24} />,
          onClick: () => {
            if (onSelectChatAgent) {
              onSelectChatAgent(isSelected ? null : ag);
            }
            if (window.innerWidth < 768) onClose();
          },
          trailing: (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEditingChatAgent(ag);
                setAgentModalOpen(true);
              }}
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-zinc-500 hover:text-white hover:bg-white/[0.08]'
                  : 'text-zinc-400 hover:text-zinc-900 hover:bg-black/[0.06]'
              }`}
              title={`Edit ${ag.name}`}
              aria-label={`Edit ${ag.name}`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          ),
        });
      });

      if (chatAgents.length > 6) {
        items.push({
          id: 'action-toggle-all-agents',
          label: showAllChatAgents ? 'Show fewer agents' : `Show all agents (${chatAgents.length})`,
          onClick: () => setShowAllChatAgents((v) => !v),
        });
      }
    }

    if (filteredPinnedMessages.length > 0) {
      items.push({
        id: 'heading-pinned-messages',
        label: `Pinned Messages (${filteredPinnedMessages.length})`,
        heading: true,
      });

      filteredPinnedMessages.forEach((bm) => {
        items.push({
          id: `pin-${bm.id}`,
          label: bm.snippet,
          sublabel: bm.threadTitle,
          icon: <Pin className="w-3 h-3 fill-current text-amber-500" />,
          onClick: () => {
            if (onSelectPinnedMessage) {
              onSelectPinnedMessage(bm.threadId, bm.messageId, bm.snippet);
            } else {
              onSelectThread(bm.threadId);
            }
            if (window.innerWidth < 768) onClose();
          },
          trailing: (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                UserAccountStore.toggleBookmark(bm);
              }}
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-[#8a8a8a] hover:text-white hover:bg-[#2c2c2c]'
                  : 'text-[#666666] hover:text-[#0d0d0d] hover:bg-[#e0e0e0]'
              }`}
              title="Unpin message"
              aria-label="Unpin message"
            >
              <X className="w-3 h-3" />
            </button>
          ),
        });
      });
    }

    if (activeThreads.length > 0) {
      const now = Date.now();
      const oneDayMs = 24 * 60 * 60 * 1000;
      const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime();
      const yesterdayStart = todayStart - oneDayMs;
      const lastWeekStart = todayStart - 7 * oneDayMs;

      const groups: Record<string, ChatThread[]> = {
        Today: [],
        Yesterday: [],
        'Last Week': [],
        Older: [],
      };

      activeThreads.forEach((t) => {
        const ts = t.createdAt || now;
        if (ts >= todayStart) {
          groups['Today'].push(t);
        } else if (ts >= yesterdayStart) {
          groups['Yesterday'].push(t);
        } else if (ts >= lastWeekStart) {
          groups['Last Week'].push(t);
        } else {
          groups['Older'].push(t);
        }
      });

      Object.entries(groups).forEach(([category, groupThreads]) => {
        if (groupThreads.length === 0) return;
        items.push({
          id: `heading-${category}`,
          label: normalizedQuery ? `${category} (${groupThreads.length})` : category,
          heading: true,
        });

        groupThreads.forEach((thread) => {
          const idx = items.length;
          if (thread.id === activeThreadId) {
            currentActiveIdx = idx;
          }
          items.push({
            id: `thread-${thread.id}`,
            label: thread.title,
            sublabel: normalizedQuery ? getMatchingSnippet(thread, normalizedQuery) : undefined,
            onClick: () => {
              onSelectThread(thread.id);
              if (window.innerWidth < 768) onClose();
            },
            trailing: (
              <ThreadTrailingMenu
                thread={thread}
                isDark={isDark}
                isArchived={false}
                onDeleteThread={onDeleteThread}
                onUpdateThreadTitle={onUpdateThreadTitle}
                onExportThread={onExportThread}
                onToggleArchiveThread={onToggleArchiveThread}
              />
            ),
          });
        });
      });
    }

    if (onToggleArchiveThread) {
      const showArchivedList = isArchivesExpanded || (normalizedQuery.length > 0 && archivedThreads.length > 0);
      items.push({
        id: 'heading-archived',
        label: archivedThreads.length > 0 ? `Archived (${archivedThreads.length})` : 'Archived',
        heading: true,
        onClick: toggleArchivesExpanded,
        trailing: (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium tracking-normal normal-case opacity-80">
            <span className="text-[10px]">{showArchivedList ? 'Hide' : 'Show'}</span>
            <ChevronRight
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showArchivedList ? 'rotate-90' : ''
              }`}
            />
          </span>
        ),
      });

      if (showArchivedList) {
        archivedThreads.forEach((thread) => {
          const idx = items.length;
          if (thread.id === activeThreadId) {
            currentActiveIdx = idx;
          }
          items.push({
            id: `thread-archived-${thread.id}`,
            label: thread.title,
            sublabel: normalizedQuery ? getMatchingSnippet(thread, normalizedQuery) : undefined,
            icon: <Archive className="w-3.5 h-3.5 text-sky-500" />,
            onClick: () => {
              onSelectThread(thread.id);
              if (window.innerWidth < 768) onClose();
            },
            trailing: (
              <ThreadTrailingMenu
                thread={thread}
                isDark={isDark}
                isArchived
                onDeleteThread={onDeleteThread}
                onUpdateThreadTitle={onUpdateThreadTitle}
                onExportThread={onExportThread}
                onToggleArchiveThread={onToggleArchiveThread}
              />
            ),
          });
        });
      }
    }

    return { bounceItems: items, activeBounceIndex: currentActiveIdx };
  }, [
    activeThreads,
    archivedThreads,
    filteredPinnedMessages,
    activeThreadId,
    normalizedQuery,
    isDark,
    isWorkspaceCollapsed,
    isAgentsCollapsed,
    showAllChatAgents,
    chatAgents,
    activeChatAgentId,
    onSelectChatAgent,
    isArchivesExpanded,
    onNewChat,
    onClose,
    onSelectThread,
    onSelectPinnedMessage,
    onOpenGrowthHub,
    onOpenPricing,
    onOpenHitaishi,
    onOpenAutomations,
    onDeleteThread,
    onUpdateThreadTitle,
    onExportThread,
    onToggleArchiveThread,
    dailyStreak.currentStreak,
    unlockedBadgesCount,
    evaluatedBadges.length,
    vaultItems,
    onOpenAccountModal,
  ]);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-transparent md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        data-testid="compact-half-sidebar"
        className={`fixed md:static inset-y-0 left-0 z-50 w-[280px] max-w-[82vw] md:w-[280px] lg:w-[292px] xl:w-[300px] shrink-0 h-[100dvh] md:h-auto rounded-r-3xl md:rounded-none overflow-hidden border-r flex flex-col transition-transform md:transition-all duration-200 ease-in-out select-none shadow-2xl md:shadow-none ${
          isDark
            ? 'bg-[#111113] border-white/[0.08] text-zinc-100'
            : 'bg-[#fafafa] border-zinc-200/80 text-zinc-900'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full md:-ml-[280px] lg:-ml-[292px] xl:-ml-[300px]'}`}
      >
        <div className="px-3.5 pt-3 pb-1 flex items-center justify-end gap-1.5">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                onNewChat();
                if (window.innerWidth < 768) onClose();
              }}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                  : 'text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.06]'
              }`}
              title="New conversation"
              aria-label="New conversation"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-4 h-4"
              >
                <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
              </svg>
            </button>
            <button
              onClick={onClose}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                  : 'text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.06]'
              }`}
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-4 h-4"
              >
                <rect x="3" y="3" width="18" height="18" rx="4.5" />
                <path d="M9.5 3v18" />
                <path d="M6 8h1.5" />
                <path d="M6 11.5h1.5" />
                <path d="M15.5 9.5 13 12l2.5 2.5" />
              </svg>
            </button>
          </div>
        </div>

        {/* Expandable Daily Streak Breakdown Panel */}
        {showStreakPanel && (
          <div
            className={`mx-3 mt-2.5 p-3 rounded-xl border text-xs transition-all ${
              isDark
                ? 'bg-white/[0.03] border-white/10 text-neutral-200'
                : 'bg-neutral-50 border-black/10 text-neutral-800'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold tracking-tight">Daily Streak</span>
              <div className="flex items-center gap-2 font-mono tabular-nums text-[10px]">
                <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>
                  Best: {dailyStreak.longestStreak}d
                </span>
                <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>·</span>
                <span className="inline-flex items-center gap-0.5 opacity-80">
                  <Shield className="w-3 h-3" />
                  <span>
                    {dailyStreak.streakFreezes}/{dailyStreak.maxStreakFreezes || 3}
                  </span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-2.5">
              <div
                className={`p-2 rounded-lg border ${
                  isDark ? 'bg-white/[0.02] border-white/[0.06]' : 'bg-white border-black/[0.06]'
                }`}
              >
                <div
                  className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}
                >
                  Current Streak
                </div>
                <div className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                  {dailyStreak.currentStreak} {dailyStreak.currentStreak === 1 ? 'Day' : 'Days'}
                </div>
              </div>
              {(() => {
                const goalTarget = Math.max(1, dailyStreak.dailyGoal || 3);
                const isExceeded = dailyStreak.todayInteractions > goalTarget;
                const isMet = dailyStreak.todayInteractions >= goalTarget;
                const cappedPct = Math.min(
                  100,
                  Math.max(0, Math.round((dailyStreak.todayInteractions / goalTarget) * 100))
                );
                return (
                  <div
                    className={`p-2 rounded-lg border transition-colors ${
                      isExceeded
                        ? isDark
                          ? 'bg-white/[0.05] border-white/25'
                          : 'bg-black/[0.04] border-black/25'
                        : isDark
                        ? 'bg-white/[0.02] border-white/[0.06]'
                        : 'bg-white border-black/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}
                      >
                        Daily Goal
                      </span>
                      {isExceeded && (
                        <span className="text-[10px] font-medium opacity-80">
                          Bonus
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold font-mono tabular-nums mt-0.5 flex items-center justify-between">
                      <span>
                        {dailyStreak.todayInteractions} / {goalTarget}x
                      </span>
                      <span className={`text-[10px] ${isMet ? 'opacity-90 font-semibold' : 'opacity-60'}`}>
                        {cappedPct}%
                      </span>
                    </div>
                    <div
                      className={`w-full h-1 rounded-full overflow-hidden mt-1.5 ${
                        isDark ? 'bg-white/10' : 'bg-black/10'
                      }`}
                    >
                      <div
                        className={`h-full transition-all duration-300 ${
                          isDark ? 'bg-white' : 'bg-black'
                        }`}
                        style={{ width: `${cappedPct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 7-Day Activity Strip */}
            <div className="flex items-center justify-between gap-1 pt-0.5 mb-2.5">
              {last7DaysStrip.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => openStreakCenter('calendar')}
                  className="flex flex-col items-center gap-1 flex-1 cursor-pointer group"
                  title={`${day.key} — Click to view full Streak Calendar`}
                >
                  <span
                    className={`text-[9px] font-mono ${
                      day.isToday
                        ? 'font-semibold opacity-100'
                        : isDark
                        ? 'text-neutral-500'
                        : 'text-neutral-400'
                    }`}
                  >
                    {day.label}
                  </span>
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-mono tabular-nums border transition-colors ${
                      day.goalMet
                        ? isDark
                          ? 'bg-white border-white text-black font-semibold'
                          : 'bg-black border-black text-white font-semibold'
                        : day.isActive
                        ? isDark
                          ? 'bg-white/15 border-white/40 text-white'
                          : 'bg-black/10 border-black/40 text-black'
                        : day.isFrozen
                        ? isDark
                          ? 'bg-white/[0.06] border-white/25 text-neutral-300'
                          : 'bg-neutral-200 border-black/25 text-neutral-700'
                        : isDark
                        ? 'bg-white/[0.02] border-white/[0.06] text-neutral-600 group-hover:border-white/20'
                        : 'bg-white border-black/[0.06] text-neutral-300 group-hover:border-black/20'
                    }`}
                  >
                    {day.goalMet ? '★' : day.isActive ? '✓' : day.isFrozen ? 'F' : '·'}
                  </span>
                </button>
              ))}
            </div>

            {/* Milestone Progress / Claim Strip */}
            <div
              className={`p-2 rounded-lg border mb-2.5 ${
                nextStreakMilestone.canClaim
                  ? isDark
                    ? 'bg-white/[0.06] border-white/25'
                    : 'bg-black/[0.04] border-black/25'
                  : isDark
                  ? 'bg-white/[0.02] border-white/[0.06]'
                  : 'bg-white border-black/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold truncate">
                    {nextStreakMilestone.milestone.title} ({nextStreakMilestone.milestone.days}d)
                  </div>
                  <div
                    className={`flex items-center gap-2 mt-1 text-[10px] font-mono tabular-nums ${
                      isDark ? 'text-neutral-300' : 'text-neutral-600'
                    }`}
                  >
                    <span
                      className="inline-flex items-center gap-1"
                      title={`+${nextStreakMilestone.milestone.bonusMessages} Messages`}
                    >
                      <MessageSquare className="w-3 h-3 opacity-75 shrink-0" />
                      <span>+{nextStreakMilestone.milestone.bonusMessages}</span>
                    </span>
                    <span className="opacity-30">|</span>
                    <span
                      className="inline-flex items-center gap-1"
                      title={`+${nextStreakMilestone.milestone.bonusUploads} Uploads`}
                    >
                      <Upload className="w-3 h-3 opacity-75 shrink-0" />
                      <span>+{nextStreakMilestone.milestone.bonusUploads}</span>
                    </span>
                    {nextStreakMilestone.milestone.bonusShields > 0 && (
                      <>
                        <span className="opacity-30">|</span>
                        <span
                          className="inline-flex items-center gap-1"
                          title={`+${nextStreakMilestone.milestone.bonusShields} Streak Shield`}
                        >
                          <Shield className="w-3 h-3 opacity-75 shrink-0" />
                          <span>+{nextStreakMilestone.milestone.bonusShields}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {nextStreakMilestone.canClaim ? (
                  <button
                    type="button"
                    onClick={() =>
                      UserAccountStore.claimStreakMilestone(nextStreakMilestone.milestone.days)
                    }
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                      isDark
                        ? 'bg-white text-black hover:bg-neutral-200'
                        : 'bg-black text-white hover:bg-neutral-800'
                    }`}
                  >
                    <Gift className="w-3 h-3" />
                    <span>Claim</span>
                  </button>
                ) : (
                  <span className="text-[10px] font-mono tabular-nums opacity-80 font-semibold shrink-0">
                    {dailyStreak.currentStreak}/{nextStreakMilestone.milestone.days}d
                  </span>
                )}
              </div>
            </div>

            {/* Equipped Badge Row */}
            {featuredBadge && (
              <button
                type="button"
                onClick={() => openStreakCenter('badges')}
                className={`w-full p-2 rounded-lg border mb-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.08]'
                    : 'bg-white hover:bg-neutral-100 border-black/[0.08]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Award className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-semibold truncate">
                      Badge: {featuredBadge.title}
                    </div>
                    <div
                      className={`text-[9.5px] font-mono tabular-nums ${
                        isDark ? 'text-neutral-400' : 'text-neutral-500'
                      }`}
                    >
                      {unlockedBadgesCount}/{evaluatedBadges.length} unlocked
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 opacity-50 shrink-0" />
              </button>
            )}

            {/* Quick Open Tabs for Calendar, Badges, Milestones, Shield */}
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => openStreakCenter('calendar')}
                className={`py-1.5 px-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/10 hover:bg-white/[0.06] text-neutral-200'
                    : 'border-black/10 hover:bg-black/[0.04] text-neutral-800'
                }`}
              >
                <CalendarIcon className="w-3 h-3 opacity-75 shrink-0" />
                <span className="truncate">Cal</span>
              </button>
              <button
                type="button"
                onClick={() => openStreakCenter('badges')}
                className={`py-1.5 px-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/10 hover:bg-white/[0.06] text-neutral-200'
                    : 'border-black/10 hover:bg-black/[0.04] text-neutral-800'
                }`}
              >
                <Award className="w-3 h-3 opacity-75 shrink-0" />
                <span className="truncate">Badges</span>
              </button>
              <button
                type="button"
                onClick={() => openStreakCenter('milestones')}
                className={`py-1.5 px-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/10 hover:bg-white/[0.06] text-neutral-200'
                    : 'border-black/10 hover:bg-black/[0.04] text-neutral-800'
                }`}
              >
                <Trophy className="w-3 h-3 opacity-75 shrink-0" />
                <span className="truncate">Goals</span>
              </button>
              <button
                type="button"
                onClick={() => openStreakCenter('protection')}
                className={`py-1.5 px-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/10 hover:bg-white/[0.06] text-neutral-200'
                    : 'border-black/10 hover:bg-black/[0.04] text-neutral-800'
                }`}
              >
                <Shield className="w-3 h-3 opacity-75 shrink-0" />
                <span className="truncate">Shield</span>
              </button>
            </div>
          </div>
        )}

        {/* Always-visible Search Bar filtering threads by title & full message content */}
        <div className="px-3 pt-3 pb-2">
          <div className="relative">
            <Search
              className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isDark ? 'text-zinc-500' : 'text-zinc-400'
              }`}
            />
            <input
              type="text"
              value={searchTerm}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search messages & chats..."
              className={`w-full border rounded-xl pl-8 pr-7 py-2 text-[13px] focus:outline-none transition-colors ${
                isDark
                  ? 'bg-white/[0.04] border-white/[0.09] text-zinc-100 placeholder-zinc-500 focus:border-white/25 focus:bg-white/[0.06]'
                  : 'bg-white border-zinc-200 text-zinc-900 placeholder-zinc-400 focus:border-zinc-400 focus:bg-white'
              }`}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className={`absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full transition-colors cursor-pointer ${
                  isDark
                    ? 'text-zinc-400 hover:text-white hover:bg-white/[0.1]'
                    : 'text-zinc-500 hover:text-zinc-900 hover:bg-black/[0.06]'
                }`}
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Rare UI BounceSidebar with motion arc dot animation */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-1 pb-4 scrollbar-thin">
          <BounceSidebar
            items={bounceItems}
            value={activeBounceIndex}
            dotColor={isDark ? '#e4e4e7' : '#18181b'}
          />

          {onToggleArchiveThread && isArchivesExpanded && archivedThreads.length === 0 && (
            <div
              className={`px-3 py-2 text-[11px] ${
                isDark ? 'text-white/35' : 'text-black/40'
              }`}
            >
              No archived chats
            </div>
          )}

          {filteredThreads.length === 0 && (
            <div
              className={`px-3 py-6 text-center text-xs ${
                isDark ? 'text-white/35' : 'text-black/40'
              }`}
            >
              {threads.length === 0
                ? 'No conversations yet'
                : `No conversations matching "${searchTerm.trim()}"`}
            </div>
          )}
        </div>

        {/* Premium Padded Plan & Quota Chip */}
        <div
          className={`px-3.5 pt-2.5 pb-1.5 shrink-0 ${
            isSearchFocused ? 'hidden md:block' : 'block'
          } [@media(max-height:520px)]:hidden md:[@media(max-height:520px)]:block`}
        >
          {(() => {
            const planCheck = UserAccountStore.getNormalizedPlan(userSub.plan);
            const planLabel =
              planCheck === 'fire'
                ? 'Fire · $9/mo'
                : planCheck === 'spark'
                ? 'Spark'
                : 'Upgrade plan';
            const planSub =
              planCheck === 'fire'
                ? 'Unlimited access'
                : planCheck === 'spark'
                ? 'Active plan'
                : 'Unlock more';
            return (
              <button
                type="button"
                onClick={() => {
                  if (onOpenPricing) {
                    onOpenPricing(undefined);
                  } else if (typeof window !== 'undefined') {
                    window.dispatchEvent(
                      new CustomEvent('kinich-open-pricing', {
                        detail: {},
                      })
                    );
                  }
                  if (window.innerWidth < 768) onClose();
                }}
                className={`w-full px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-[#1a1a1f] border-white/[0.1] hover:bg-[#222228] hover:border-white/[0.16] text-zinc-100 shadow-[0_6px_20px_-8px_rgba(0,0,0,0.65)]'
                    : 'bg-white border-zinc-200/90 hover:bg-zinc-50 hover:border-zinc-300 text-zinc-900 shadow-[0_6px_20px_-10px_rgba(15,23,42,0.16)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        planCheck === 'fire'
                          ? 'bg-emerald-500'
                          : planCheck === 'spark'
                          ? 'bg-zinc-900 dark:bg-white'
                          : 'bg-zinc-400'
                      }`}
                    />
                    <span className="text-[13px] font-semibold tracking-[-0.01em] truncate">
                      {planLabel}
                    </span>
                  </div>
                  <div
                    className={`mt-0.5 pl-3.5 text-[11px] truncate ${
                      isDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`}
                  >
                    {planSub}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono tabular-nums ${
                      isDark
                        ? 'bg-white/[0.08] text-zinc-300'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    {usageQuota.messagesUsed}/{usageQuota.messageLimit}
                  </span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                  />
                </div>
              </button>
            );
          })()}
        </div>

        {/* User Account & Theme Row */}
        <div
          className={`px-2.5 pt-1 pb-2.5 flex items-center justify-between gap-1.5 text-xs ${
            isDark ? 'text-zinc-400' : 'text-zinc-600'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (UserAccountStore.isGuest()) {
                window.dispatchEvent(
                  new CustomEvent('kinich-open-auth', {
                    detail: {
                      reason: 'Sign in or upgrade to save history, streaks, and Vault items.',
                    },
                  })
                );
              } else if (onOpenAccountModal) {
                onOpenAccountModal('profile');
              } else {
                onOpenSettings();
              }
              if (window.innerWidth < 768) onClose();
            }}
            className={`flex items-center gap-2.5 min-w-0 flex-1 px-2 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
              isDark ? 'hover:text-white hover:bg-white/[0.06]' : 'hover:text-zinc-950 hover:bg-black/[0.04]'
            }`}
            title={
              UserAccountStore.isGuest()
                ? 'Sign in or upgrade from Guest Explorer'
                : 'Open Profile, AI Model Backend & Settings'
            }
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11.5px] font-medium shrink-0 ${
              isDark ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-900 text-white'
            }`}>
              {(userProfile.displayName || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div
                className={`truncate font-medium text-[12.5px] ${
                  isDark ? 'text-zinc-100' : 'text-zinc-900'
                }`}
              >
                {userProfile.displayName || 'User'}
              </div>
              {UserAccountStore.isGuest() ? (
                <div
                  className={`text-[10.5px] font-normal truncate hover:underline ${
                    isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                  title="Sign in to save your history & keep your research"
                >
                  Sign in to sync →
                </div>
              ) : (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    openStreakCenter('badges');
                  }}
                  className={`text-[10.5px] font-mono tabular-nums truncate transition-colors ${
                    isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                  title="Open Streak Calendar, Achievement Badges & Reminder Settings"
                >
                  {dailyStreak.currentStreak}d streak · {unlockedBadgesCount} badges
                </div>
              )}
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={onToggleTheme}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                  : 'text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.06]'
              }`}
              title={`Switch to ${isDark ? 'Light' : 'Dark'} mode`}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </aside>

      {showStreakModal && (
        <Suspense fallback={<ModalSkeleton isDark={isDark} />}>
          <StreakModal
            isOpen={showStreakModal}
            onClose={() => setShowStreakModal(false)}
            streak={dailyStreak}
            isDark={isDark}
            initialTab={streakModalTab}
          />
        </Suspense>
      )}

      <ChatAgentsModal
        isOpen={agentModalOpen}
        editingAgent={editingChatAgent}
        isDark={isDark}
        onClose={() => {
          setAgentModalOpen(false);
          setEditingChatAgent(null);
        }}
        onSaved={(saved) => {
          if (activeChatAgentId === saved.id) {
            onSelectChatAgent?.(saved);
          }
        }}
        onDeleted={(deletedId) => {
          if (activeChatAgentId === deletedId) {
            onSelectChatAgent?.(null);
          }
        }}
      />
    </>
  );
};
