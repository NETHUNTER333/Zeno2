import React from 'react';
import {
  Activity,
  ArrowUpRight,
  Atom,
  BookOpen,
  Camera,
  ChevronDown,
  ClipboardPaste,
  Clock,
  Compass,
  Film,
  Layers,
  Link2,
  Mic2,
  Network,
  Pencil,
  Plus,
  Sigma,
  Upload,
} from 'lucide-react';
import type { StudyLabMode } from './studyTypes';

interface StudyHomeQuickActionsProps {
  isDark: boolean;
  textMuted: string;
  homeDropdown: 'add' | 'labs' | 'tools' | null;
  setHomeDropdown: React.Dispatch<React.SetStateAction<'add' | 'labs' | 'tools' | null>>;
  onOpenSnapSolve: () => void;
  onOpenVideoStudio: () => void;
  onUploadFile: () => void;
  onOpenLinkModal: () => void;
  onOpenPasteModal: () => void;
  onOpenArxivReader: () => void;
  onOpenPodcast: () => void;
  onLaunchLab: (mode: StudyLabMode, title: string) => void;
  onToggleStudyLoop: () => void;
}

const LAB_ITEMS: Array<{
  mode: StudyLabMode;
  title: string;
  sub: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { mode: 'sketch_tutor', title: 'Visual Whiteboard', sub: 'Drawn lessons & audio', Icon: Pencil },
  { mode: 'visualize', title: 'Physics Lab', sub: 'Interactive simulation', Icon: Atom },
  { mode: 'diagram', title: 'Concept Diagram', sub: 'Flows & SVG export', Icon: Network },
  { mode: 'mastery_path', title: 'Mastery Path', sub: 'Skill checkpoints', Icon: Compass },
  { mode: 'deep_solve', title: 'Deep Solve', sub: 'Step-by-step proofs', Icon: Sigma },
  { mode: 'plotter', title: 'Curve Plotter', sub: 'y(x) function graph', Icon: Activity },
];

export const StudyHomeQuickActions: React.FC<StudyHomeQuickActionsProps> = ({
  isDark,
  textMuted,
  homeDropdown,
  setHomeDropdown,
  onOpenSnapSolve,
  onOpenVideoStudio,
  onUploadFile,
  onOpenLinkModal,
  onOpenPasteModal,
  onOpenArxivReader,
  onOpenPodcast,
  onLaunchLab,
  onToggleStudyLoop,
}) => {
  const menuPanelClass = isDark
    ? 'bg-[#141417] border-white/[0.12] text-neutral-100'
    : 'bg-white border-black/[0.1] text-neutral-900';

  const menuRowClass = isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.045]';

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="study-home-quick-actions">
      <button
        type="button"
        onClick={() => {
          setHomeDropdown(null);
          onOpenSnapSolve();
        }}
        data-testid="study-home-snap-solve-btn"
        className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap active:scale-[0.98] ${
          isDark
            ? 'bg-white text-black border-white hover:bg-neutral-200'
            : 'bg-black text-white border-black hover:bg-neutral-800'
        }`}
      >
        <Camera className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Snap &amp; Solve</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setHomeDropdown(null);
          onOpenVideoStudio();
        }}
        data-testid="study-home-video-studio-btn"
        className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap active:scale-[0.98] ${
          isDark
            ? 'bg-[#FC4C01]/15 border-[#FC4C01]/35 text-[#ff8652] hover:bg-[#FC4C01]/25'
            : 'bg-[#FC4C01]/10 border-[#FC4C01]/30 text-[#d93d00] hover:bg-[#FC4C01]/18'
        }`}
      >
        <Film className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Video Studio</span>
      </button>

      {/* Add Source Dropdown */}
      <div className="relative min-w-0">
        <button
          type="button"
          onClick={() => setHomeDropdown((prev) => (prev === 'add' ? null : 'add'))}
          data-testid="study-home-add-dropdown"
          aria-expanded={homeDropdown === 'add'}
          className={`w-full h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            homeDropdown === 'add'
              ? isDark
                ? 'bg-white/[0.12] border-white/30 text-white'
                : 'bg-black/[0.08] border-black/30 text-black'
              : isDark
              ? 'bg-[#121215] border-white/[0.1] hover:border-white/[0.22] text-neutral-200'
              : 'bg-white border-black/[0.1] hover:border-black/[0.22] text-neutral-800'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Add</span>
          <ChevronDown
            className={`w-3 h-3 opacity-60 transition-transform duration-150 ${
              homeDropdown === 'add' ? 'rotate-180' : ''
            }`}
          />
        </button>

        {homeDropdown === 'add' && (
          <div
            data-testid="study-home-add-menu"
            className={`absolute left-0 top-full mt-2 w-[min(16rem,calc(100vw-2rem))] rounded-2xl border p-1.5 shadow-2xl z-40 ${menuPanelClass}`}
          >
            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onUploadFile();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <Upload className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">Upload File</div>
                <div className={`text-[10px] truncate ${textMuted}`}>PDF, audio, or slides</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenLinkModal();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">YouTube / Web Link</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Import video or article</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenPasteModal();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <ClipboardPaste className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">Paste Notes</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Turn raw text into study pack</div>
              </div>
            </button>

            <div className={`my-1 h-px ${isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]'}`} />

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenArxivReader();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">arXiv Paper Reader</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Long-form typography &amp; notes</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenVideoStudio();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <Film className="w-3.5 h-3.5 shrink-0 text-[#FC4C01]" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">Video Studio</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Generate 1–10 min study video</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenPodcast();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <Mic2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">2-Host Podcast</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Generate dual-voice episode</div>
              </div>
            </button>
          </div>
        )}
      </div>

      {/* Study Labs Dropdown */}
      <div className="relative min-w-0" data-testid="study-home-deeptutor-bar">
        <button
          type="button"
          onClick={() => setHomeDropdown((prev) => (prev === 'labs' ? null : 'labs'))}
          data-testid="study-home-labs-dropdown"
          aria-expanded={homeDropdown === 'labs'}
          className={`w-full h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            homeDropdown === 'labs'
              ? isDark
                ? 'bg-white/[0.12] border-white/30 text-white'
                : 'bg-black/[0.08] border-black/30 text-black'
              : isDark
              ? 'bg-[#121215] border-white/[0.1] hover:border-white/[0.22] text-neutral-200'
              : 'bg-white border-black/[0.1] hover:border-black/[0.22] text-neutral-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>Labs</span>
          <ChevronDown
            className={`w-3 h-3 opacity-60 transition-transform duration-150 ${
              homeDropdown === 'labs' ? 'rotate-180' : ''
            }`}
          />
        </button>

        {homeDropdown === 'labs' && (
          <div
            data-testid="study-home-labs-menu"
            className={`absolute right-0 top-full mt-2 w-[min(16rem,calc(100vw-2rem))] rounded-2xl border p-1.5 shadow-2xl z-40 ${menuPanelClass}`}
          >
            {LAB_ITEMS.map((lab) => {
              const Icon = lab.Icon;
              return (
                <button
                  key={lab.mode}
                  type="button"
                  onClick={() => {
                    setHomeDropdown(null);
                    onLaunchLab(lab.mode, lab.title);
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 shrink-0 opacity-75" strokeWidth={1.9} />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate">{lab.title}</div>
                      <div className={`text-[10px] truncate ${textMuted}`}>{lab.sub}</div>
                    </div>
                  </div>
                  <ArrowUpRight className="w-3 h-3 shrink-0 opacity-40" />
                </button>
              );
            })}

            <div className={`my-1 h-px ${isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]'}`} />

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onOpenArxivReader();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-75" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold">arXiv Reader</div>
                  <div className={`text-[10px] truncate ${textMuted}`}>Full HTML papers, notes &amp; TOC</div>
                </div>
              </div>
              <ArrowUpRight className="w-3 h-3 shrink-0 opacity-40" />
            </button>

            <button
              type="button"
              onClick={() => {
                setHomeDropdown(null);
                onToggleStudyLoop();
              }}
              className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${menuRowClass}`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold">Daily Recall &amp; Exam Plan</div>
                <div className={`text-[10px] truncate ${textMuted}`}>Spaced review &amp; schedule</div>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
