import React from 'react';
import { Film, Plus, Video, X } from 'lucide-react';
import type { OpenWorkspaceTab, WorkspaceTabType } from './studyTypes';

interface StudyWorkspaceTabBarProps {
  isDark: boolean;
  openTabs: OpenWorkspaceTab[];
  activeTabId?: string;
  sourceType: string;
  topicVideosCount: number;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string, e: React.MouseEvent) => void;
  onOpenTab: (type: WorkspaceTabType, title: string) => void;
  onOpenVideoStudio: () => void;
}

export const StudyWorkspaceTabBar: React.FC<StudyWorkspaceTabBarProps> = ({
  isDark,
  openTabs,
  activeTabId,
  sourceType,
  topicVideosCount,
  onSelectTab,
  onCloseTab,
  onOpenTab,
  onOpenVideoStudio,
}) => {
  return (
    <div
      data-testid="study-workspace-tab-bar"
      className="px-3 sm:px-5 py-2 bg-transparent flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0"
    >
      {openTabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            onClick={() => onSelectTab(tab.id)}
            className={`h-9 inline-flex items-center gap-2 px-3.5 rounded-xl border text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              isActive
                ? isDark
                  ? 'bg-white text-black border-white font-semibold shadow-xs'
                  : 'bg-black text-white border-black font-semibold shadow-xs'
                : isDark
                ? 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.05]'
                : 'border-black/10 text-neutral-600 hover:text-black hover:bg-black/[0.05]'
            }`}
          >
            <span className="max-w-[150px] truncate">{tab.title}</span>
            {openTabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => onCloseTab(tab.id, e)}
                aria-label={`Close ${tab.title} tab`}
                title={`Close ${tab.title} tab`}
                className="size-4 rounded-md flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/20 p-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      {sourceType === 'topic' &&
        topicVideosCount > 0 &&
        !openTabs.some((t) => t.type === 'videos') && (
          <button
            type="button"
            onClick={() => onOpenTab('videos', `Videos (${topicVideosCount})`)}
            className={`h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-black/10 dark:border-white/10 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'text-neutral-400 hover:text-white hover:bg-white/[0.05]'
                : 'text-neutral-600 hover:text-black hover:bg-black/[0.05]'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Videos ({topicVideosCount})</span>
          </button>
        )}

      <button
        type="button"
        data-testid="study-workspace-video-studio-btn"
        onClick={onOpenVideoStudio}
        className={`h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
          isDark
            ? 'bg-[#FC4C01]/15 border-[#FC4C01]/35 text-[#ff8652] hover:bg-[#FC4C01]/25'
            : 'bg-[#FC4C01]/10 border-[#FC4C01]/30 text-[#d93d00] hover:bg-[#FC4C01]/18'
        }`}
        title="Generate a full 1–10 min study video from this workspace"
      >
        <Film className="w-3.5 h-3.5 shrink-0" />
        <span>Video Studio</span>
      </button>

      <button
        type="button"
        onClick={() => onOpenTab('learn', 'Study Tools')}
        className={`size-9 inline-flex items-center justify-center rounded-xl border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
          isDark
            ? 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.12] text-neutral-300'
            : 'bg-black/[0.03] hover:bg-black/[0.07] border-black/[0.12] text-neutral-700'
        }`}
        title="Open Study Tools"
        aria-label="Open Study Tools"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
