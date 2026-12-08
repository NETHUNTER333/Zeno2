import React from 'react';
import {
  BookOpen,
  ChevronDown,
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
}) => {
  const sortedSpaces = [...spaces].sort((a, b) =>
    spacesSort === 'Newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt
  );

  return (
    <div className="space-y-2.5" data-testid="study-home-spaces-section">
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-1.5 text-xs">
          <h2 className="font-semibold tracking-tight">Spaces</h2>
          <span aria-hidden="true" className={textMuted}>
            ·
          </span>
          <span className={`font-mono tabular-nums text-[11px] ${textMuted}`}>
            {spaces.length}
          </span>
        </div>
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
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {sortedSpaces.map((sp) => {
          const isYt = sp.sourceType === 'youtube';
          const isPdf = sp.sourceType === 'pdf';
          return (
            <div
              key={sp.id}
              data-testid="study-space-card"
              onClick={() => onOpenSpace(sp, false)}
              className={`group relative min-h-[60px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                openSpaceMenuId === sp.id ? 'z-30' : 'z-10'
              } ${
                isDark
                  ? 'bg-[#121215] border-white/[0.08] hover:border-white/[0.2] hover:bg-[#16161a]'
                  : 'bg-white border-black/[0.08] hover:border-black/[0.2] hover:bg-neutral-50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={`size-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-black/[0.045] text-neutral-700'
                  }`}
                >
                  {isYt ? (
                    <Video className="w-4 h-4" />
                  ) : isPdf ? (
                    <FileText className="w-4 h-4" />
                  ) : (
                    <BookOpen className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-[13px] font-medium truncate leading-snug">
                    {sp.name}
                  </div>
                  <div className={`text-[11px] truncate mt-0.5 ${textMuted}`}>
                    {isYt ? 'YouTube' : isPdf ? 'PDF' : 'Topic'}
                  </div>
                </div>
              </div>

              <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setOpenSpaceMenuId((prev) => (prev === sp.id ? null : sp.id))}
                  className={`size-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-white/[0.08]' : 'hover:bg-black/[0.06]'
                  }`}
                  title="Space options"
                  aria-label="Space options"
                >
                  <MoreVertical className="w-3.5 h-3.5 opacity-60 hover:opacity-100" />
                </button>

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
    </div>
  );
};
