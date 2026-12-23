import React from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  MessageSquare,
  MoreVertical,
  Trash2,
  Video,
} from 'lucide-react';
import type { StudySpaceItem } from './studyTypes';

interface StudyHomeSpacesListProps {
  isDark: boolean;
  textMuted: string;
  spaces: StudySpaceItem[];
  spacesSort: 'Newest' | 'Oldest';
  setSpacesSort: React.Dispatch<React.SetStateAction<'Newest' | 'Oldest'>>;
  openSpaceMenuId: string | null;
  setOpenSpaceMenuId: React.Dispatch<React.SetStateAction<string | null>>;
  onOpenSpace: (space: StudySpaceItem, focusTutor?: boolean) => void;
  onDeleteSpace: (spaceId: string) => void;
  onPickStarterTopic?: (topic: string) => void;
}

const STARTER_TOPICS = [
  'Fourier Transforms',
  'CRISPR-Cas9 Gene Editing',
  'Thermodynamics Laws',
];

function formatRelativeDate(ts: number): string {
  if (!ts) return 'Saved';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const StudyHomeSpacesList: React.FC<StudyHomeSpacesListProps> = ({
  isDark,
  textMuted,
  spaces,
  spacesSort,
  setSpacesSort,
  openSpaceMenuId,
  setOpenSpaceMenuId,
  onOpenSpace,
  onDeleteSpace,
  onPickStarterTopic,
}) => {
  const sortedSpaces = [...spaces].sort((a, b) =>
    spacesSort === 'Newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt
  );

  return (
    <div className="space-y-3" data-testid="study-home-spaces-section">
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-1.5 text-xs">
          <h2 className="font-semibold tracking-tight">Recent Spaces</h2>
          <span aria-hidden="true" className={textMuted}>
            ·
          </span>
          <span className={`font-mono tabular-nums text-[11px] ${textMuted}`}>
            {spaces.length}
          </span>
        </div>
        {spaces.length > 1 && (
          <button
            type="button"
            onClick={() => setSpacesSort((s) => (s === 'Newest' ? 'Oldest' : 'Newest'))}
            className={`h-7 px-2 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
              isDark
                ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                : 'text-neutral-600 hover:text-black hover:bg-black/[0.05]'
            }`}
          >
            <span>{spacesSort}</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>
        )}
      </div>

      {sortedSpaces.length === 0 ? (
        <div
          className={`rounded-2xl border p-5 space-y-3 ${
            isDark
              ? 'bg-[#121215]/70 border-white/[0.07]'
              : 'bg-neutral-50/80 border-black/[0.07]'
          }`}
        >
          <div className="space-y-1">
            <div className="text-xs sm:text-[13px] font-medium">No saved spaces yet</div>
            <p className={`text-[11px] ${textMuted}`}>
              Start from a topic below, or import a YouTube video or PDF above.
            </p>
          </div>
          {onPickStarterTopic && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {STARTER_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => onPickStarterTopic(topic)}
                  className={`h-8 px-3 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-white/[0.04] border-white/[0.1] hover:bg-white/[0.09] text-neutral-200'
                      : 'bg-white border-black/[0.1] hover:bg-black/[0.04] text-neutral-800'
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {sortedSpaces.map((sp) => {
            const isYt = sp.sourceType === 'youtube';
            const isPdf = sp.sourceType === 'pdf';
            const sourceLabel = isYt ? 'YouTube' : isPdf ? 'PDF' : 'Topic';
            return (
              <div
                key={sp.id}
                data-testid="study-space-card"
                onClick={() => onOpenSpace(sp, false)}
                className={`group relative min-h-[68px] px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  openSpaceMenuId === sp.id ? 'z-30' : 'z-10'
                } ${
                  isDark
                    ? 'bg-[#121215] border-white/[0.08] hover:border-white/[0.18] hover:bg-[#16161a]'
                    : 'bg-white border-black/[0.08] hover:border-black/[0.18] hover:bg-neutral-50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`size-7 rounded-lg flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-black/[0.045] text-neutral-700'
                    }`}
                  >
                    {isYt ? (
                      <Video className="w-3.5 h-3.5" />
                    ) : isPdf ? (
                      <FileText className="w-3.5 h-3.5" />
                    ) : (
                      <BookOpen className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium truncate leading-snug">
                      {sp.name}
                    </div>
                    <div className={`text-[11px] truncate mt-0.5 ${textMuted}`}>
                      {sourceLabel} · {formatRelativeDate(sp.createdAt)}
                    </div>
                  </div>
                </div>

                <div className="relative flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setOpenSpaceMenuId((prev) => (prev === sp.id ? null : sp.id))}
                    className={`size-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-white/[0.08]' : 'hover:bg-black/[0.06]'
                    }`}
                    title="Space options"
                    aria-label="Space options"
                  >
                    <MoreVertical className="w-3.5 h-3.5 opacity-55 hover:opacity-100" />
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 opacity-25 hidden sm:block pointer-events-none" />

                  {openSpaceMenuId === sp.id && (
                    <div
                      className={`absolute right-0 top-full mt-1.5 w-40 rounded-2xl border p-1.5 z-40 shadow-xl ${
                        isDark
                          ? 'bg-[#18181b] border-white/[0.12] text-white'
                          : 'bg-white border-black/[0.1] text-black'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setOpenSpaceMenuId(null);
                          onOpenSpace(sp, true);
                        }}
                        className="w-full px-2.5 py-2 rounded-xl text-xs text-left flex items-center gap-2 hover:bg-current/5 cursor-pointer transition-colors font-medium"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Study Tutor</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSpace(sp.id);
                          setOpenSpaceMenuId(null);
                        }}
                        className="w-full px-2.5 py-2 rounded-xl text-xs text-left flex items-center gap-2 text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Space</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
