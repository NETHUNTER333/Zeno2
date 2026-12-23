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
      className={`px-3 sm:px-5 pt-0.5 pb-1 bg-transparent flex items-center gap-1 overflow-x-auto scrollbar-none shrink-0 border-b ${
        isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'
      }`}
    >
      {openTabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            onClick={() => onSelectTab(tab.id)}
            className={`relative h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isActive
                ? isDark
                  ? 'text-white font-semibold'
                  : 'text-black font-semibold'
                : isDark
                ? 'text-neutral-500 hover:text-neutral-200 font-medium'
                : 'text-neutral-500 hover:text-neutral-900 font-medium'
            }`}
          >
            <span className="max-w-[130px] truncate">{tab.title}</span>
            {openTabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => onCloseTab(tab.id, e)}
                aria-label={`Close ${tab.title} tab`}
                title={`Close ${tab.title} tab`}
                className="size-3.5 rounded flex items-center justify-center opacity-45 hover:opacity-100 cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
            {isActive && (
              <span
                className={`absolute bottom-0 inset-x-2 h-[2px] rounded-full ${
                  isDark ? 'bg-white' : 'bg-black'
                }`}
              />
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
            className={`h-8 inline-flex items-center gap-1 px-2.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'text-neutral-500 hover:text-white'
                : 'text-neutral-500 hover:text-black'
            }`}
          >
            <Video className="w-3 h-3" />
            <span>Videos ({topicVideosCount})</span>
          </button>
        )}

      <div className="ml-auto flex items-center gap-1 pl-2 shrink-0">
        <button
          type="button"
          data-testid="study-workspace-video-studio-btn"
          onClick={onOpenVideoStudio}
          className={`h-7 inline-flex items-center gap-1 px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
              : 'text-neutral-600 hover:text-black hover:bg-black/[0.05]'
          }`}
          title="Generate a full 1–10 min study video from this workspace"
        >
          <Film className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">Video Studio</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenTab('learn', 'Study Tools')}
          className={`size-7 inline-flex items-center justify-center rounded-lg text-xs transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
              : 'text-neutral-600 hover:text-black hover:bg-black/[0.05]'
          }`}
          title="Open Study Tools"
          aria-label="Open Study Tools"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
