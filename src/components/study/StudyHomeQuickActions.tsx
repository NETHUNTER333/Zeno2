import React from 'react';
import {
  Activity,
  ArrowUpRight,
  Atom,
  BookOpen,
  Camera,
  ClipboardPaste,
  Clock,
  Compass,
  Film,
  GraduationCap,
  Layers,
  Link2,
  Mic2,
  Network,
  Pencil,
  Sigma,
  Upload,
  X,
} from 'lucide-react';
import type { StudyLabMode } from './studyTypes';

interface StudyHomeQuickActionsProps {
  isDark: boolean;
  textMuted: string;
  homeDropdown: 'add' | 'labs' | 'tools' | null;
  setHomeDropdown: React.Dispatch<React.SetStateAction<'add' | 'labs' | 'tools' | null>>;
  resolvedTitle?: string;
  onOpenSnapSolve: () => void;
  onOpenExamAgent: () => void;
  onOpenVideoStudio: () => void;
  onUploadFile: () => void;
  onOpenLinkModal: () => void;
  onOpenPasteModal: () => void;
  onOpenArxivReader: () => void;
  onOpenPodcast: () => void;
  onOpenFormulaSheet: () => void;
  onOpenHitaishiVoice: () => void;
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
  onOpenExamAgent,
  onOpenVideoStudio,
  onUploadFile,
  onOpenLinkModal,
  onOpenPasteModal,
  onOpenArxivReader,
  onOpenPodcast,
  onOpenFormulaSheet,
  onOpenHitaishiVoice,
  onLaunchLab,
  onToggleStudyLoop,
}) => {
  React.useEffect(() => {
    if (!homeDropdown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHomeDropdown(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [homeDropdown, setHomeDropdown]);

  const sheetSurface = isDark
    ? 'bg-[#121215] border-white/[0.1] text-neutral-100'
    : 'bg-white border-black/[0.08] text-neutral-900';

  const rowSurface = isDark
    ? 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07]'
    : 'bg-black/[0.02] hover:bg-black/[0.05] border-black/[0.07]';

  const tileBase = isDark
    ? 'bg-[#121215] border-white/[0.09] hover:border-white/[0.2] hover:bg-[#17171b] text-neutral-100'
    : 'bg-white border-black/[0.08] hover:border-black/[0.2] hover:bg-neutral-50 text-neutral-900';

  return (
    <>
      {/* 4 Calm, Balanced Primary Actions — 2×2 Mobile, 4×1 Desktop */}
      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3"
        data-testid="study-home-quick-actions"
      >
        <button
          type="button"
          onClick={() => {
            setHomeDropdown(null);
            onOpenExamAgent();
          }}
          data-testid="study-home-exam-agent-btn"
          className={`group rounded-2xl border px-3 py-3 sm:px-4 sm:py-3.5 text-left transition-all cursor-pointer active:scale-[0.98] ${
            isDark
              ? 'bg-white text-black border-white hover:bg-neutral-100'
              : 'bg-neutral-950 text-white border-neutral-950 hover:bg-neutral-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <GraduationCap className="w-3.5 h-3.5 shrink-0" />
            <ArrowUpRight className="w-3 h-3 opacity-45 shrink-0 hidden sm:block" />
          </div>
          <div className="mt-2.5 text-xs sm:text-[13px] font-semibold tracking-tight truncate">
            Exam Agent
          </div>
          <div
            className={`text-[10px] sm:text-[11px] truncate mt-0.5 ${
              isDark ? 'text-black/65' : 'text-white/70'
            }`}
          >
            PDFs &amp; mock tests
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setHomeDropdown(null);
            onOpenSnapSolve();
          }}
          data-testid="study-home-snap-solve-btn"
          className={`group rounded-2xl border px-3 py-3 sm:px-4 sm:py-3.5 text-left transition-all cursor-pointer active:scale-[0.98] ${tileBase}`}
        >
          <div className="flex items-center justify-between gap-2">
            <Camera className="w-3.5 h-3.5 shrink-0 opacity-80" />
            <ArrowUpRight className="w-3 h-3 opacity-35 shrink-0 hidden sm:block" />
          </div>
          <div className="mt-2.5 text-xs sm:text-[13px] font-semibold tracking-tight truncate">
            Snap &amp; Solve
          </div>
          <div className={`text-[10px] sm:text-[11px] truncate mt-0.5 ${textMuted}`}>
            Scan problem
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setHomeDropdown(null);
            onOpenVideoStudio();
          }}
          data-testid="study-home-video-studio-btn"
          className={`group rounded-2xl border px-3 py-3 sm:px-4 sm:py-3.5 text-left transition-all cursor-pointer active:scale-[0.98] ${tileBase}`}
        >
          <div className="flex items-center justify-between gap-2">
            <Film className="w-3.5 h-3.5 shrink-0 opacity-80" />
            <ArrowUpRight className="w-3 h-3 opacity-35 shrink-0 hidden sm:block" />
          </div>
          <div className="mt-2.5 text-xs sm:text-[13px] font-semibold tracking-tight truncate">
            Video Studio
          </div>
          <div className={`text-[10px] sm:text-[11px] truncate mt-0.5 ${textMuted}`}>
            Study video
          </div>
        </button>

        <div className="min-w-0" data-testid="study-home-deeptutor-bar">
          <button
            type="button"
            onClick={() => setHomeDropdown((prev) => (prev === 'labs' ? null : 'labs'))}
            data-testid="study-home-labs-dropdown"
            aria-expanded={homeDropdown === 'labs'}
            className={`w-full h-full group rounded-2xl border px-3 py-3 sm:px-4 sm:py-3.5 text-left transition-all cursor-pointer active:scale-[0.98] ${
              homeDropdown === 'labs'
                ? isDark
                  ? 'bg-white/[0.1] border-white/25 text-white'
                  : 'bg-black/[0.06] border-black/25 text-black'
                : tileBase
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <Layers className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <ArrowUpRight className="w-3 h-3 opacity-35 shrink-0 hidden sm:block" />
            </div>
            <div className="mt-2.5 text-xs sm:text-[13px] font-semibold tracking-tight truncate">
              Labs
            </div>
            <div className={`text-[10px] sm:text-[11px] truncate mt-0.5 ${textMuted}`}>
              Tools &amp; audio
            </div>
          </button>
        </div>
      </div>

      {/* Add Source Bottom Sheet (Mobile) / Centered Sheet (Desktop) */}
      {homeDropdown === 'add' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setHomeDropdown(null)}
        >
          <div
            data-testid="study-home-add-menu"
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-4 sm:p-5 pb-7 sm:pb-5 shadow-2xl space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-150 ${sheetSurface}`}
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-current/20 mx-auto mb-1" />
            <div className="flex items-center justify-between px-0.5">
              <div>
                <h3 className="text-sm font-semibold tracking-tight">Add Study Source</h3>
                <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                  Import a file, video link, paper, or raw notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHomeDropdown(null)}
                aria-label="Close"
                className="size-8 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-current/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onUploadFile();
                }}
                className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${rowSurface}`}
              >
                <Upload className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold">Upload File</div>
                  <div className={`text-[11px] truncate ${textMuted}`}>PDF, audio, or slides</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenLinkModal();
                }}
                className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${rowSurface}`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold">YouTube / Web Link</div>
                  <div className={`text-[11px] truncate ${textMuted}`}>Import video or article</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenPasteModal();
                }}
                className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${rowSurface}`}
              >
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold">Paste Notes</div>
                  <div className={`text-[11px] truncate ${textMuted}`}>
                    Turn raw text into summary, quiz &amp; cards
                  </div>
                </div>
              </button>

              <button
                type="button"
                data-testid="study-home-arxiv-reader-btn"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenArxivReader();
                }}
                className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${rowSurface}`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold">arXiv Paper Reader</div>
                  <div className={`text-[11px] truncate ${textMuted}`}>
                    Long-form papers, highlights &amp; notes
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Labs & Studio Sheet (Zero Duplicate Menus) */}
      {(homeDropdown === 'labs' || homeDropdown === 'tools') && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setHomeDropdown(null)}
        >
          <div
            data-testid="study-home-labs-menu"
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg max-h-[82dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border p-4 sm:p-5 pb-7 sm:pb-5 shadow-2xl space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-150 ${sheetSurface}`}
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-current/20 mx-auto" />
            <div className="flex items-center justify-between px-0.5">
              <div>
                <h3 className="text-sm font-semibold tracking-tight">Study Labs &amp; Studio</h3>
                <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                  Interactive whiteboards, simulations, podcasts, and review plans
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHomeDropdown(null)}
                aria-label="Close"
                className="size-8 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-current/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                    className={`px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${rowSurface}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0 opacity-75" strokeWidth={1.9} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{lab.title}</div>
                        <div className={`text-[10.5px] truncate ${textMuted}`}>{lab.sub}</div>
                      </div>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-40" />
                  </button>
                );
              })}
            </div>

            <div className={`h-px ${isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]'}`} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="study-home-podcast-btn"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenPodcast();
                }}
                className={`px-3.5 py-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${rowSurface}`}
              >
                <Mic2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">2-Host Podcast</div>
                  <div className={`text-[10.5px] truncate ${textMuted}`}>Dual-voice episode</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenFormulaSheet();
                }}
                className={`px-3.5 py-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${rowSurface}`}
              >
                <Sigma className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Formula Sheet</div>
                  <div className={`text-[10.5px] truncate ${textMuted}`}>STEM scratchpad</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onToggleStudyLoop();
                }}
                className={`px-3.5 py-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${rowSurface}`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Daily Recall</div>
                  <div className={`text-[10.5px] truncate ${textMuted}`}>Spaced review &amp; plan</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setHomeDropdown(null);
                  onOpenHitaishiVoice();
                }}
                className={`px-3.5 py-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${rowSurface}`}
              >
                <img
                  src="/hitaishi-assets/characters/n01/avatar.webp"
                  alt="Hitaishi"
                  className="w-4 h-4 rounded-full object-cover shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Hitaishi Voice</div>
                  <div className={`text-[10.5px] truncate ${textMuted}`}>Live voice companion</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
