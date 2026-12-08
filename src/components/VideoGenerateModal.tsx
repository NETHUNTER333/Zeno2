import React, { useState, useEffect } from 'react';
import { ArrowLeft, Loader2, Download, ChevronDown, Film, Music, Layers } from 'lucide-react';
import { VideoExplainerStudio, type ExportFormat } from './video-explainer/VideoExplainerStudio';

export interface VideoGenerateModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
  initialPrompt?: string;
  initialSourceText?: string;
}

export const VideoGenerateModal: React.FC<VideoGenerateModalProps> = ({
  isOpen,
  onClose,
  isDark = true,
  initialPrompt = '',
  initialSourceText = '',
}) => {
  const [exportRequest, setExportRequest] = useState<{ seq: number; format: ExportFormat }>({
    seq: 0,
    format: 'both',
  });
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (exportMenuOpen) setExportMenuOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, exportMenuOpen, onClose]);

  if (!isOpen) return null;

  const bdr = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const surfaceBtn = isDark
    ? 'border-white/[0.12] bg-[#151519] text-neutral-100 hover:bg-[#1d1d23]'
    : 'border-black/[0.1] bg-white text-neutral-900 hover:bg-neutral-100 shadow-xs';

  const triggerExport = (format: ExportFormat) => {
    setExportMenuOpen(false);
    setExportRequest((prev) => ({ seq: prev.seq + 1, format }));
  };

  return (
    <div
      className={`fixed inset-0 z-[120] w-screen h-[100dvh] flex flex-col overflow-hidden ${
        isDark ? 'bg-[#09090b] text-white' : 'bg-[#f4f4f6] text-neutral-950'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Video Studio"
    >
      <header
        className={`h-14 px-4 sm:px-6 border-b flex items-center justify-between gap-4 shrink-0 ${bdr} ${
          isDark ? 'bg-[#0d0d11]/95' : 'bg-white/95'
        } backdrop-blur-md`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to Study Workspace"
            className={`size-9 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${surfaceBtn}`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`size-8 rounded-xl inline-flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-[#FC4C01]/15 text-[#FC4C01] border border-[#FC4C01]/25'
                  : 'bg-[#FC4C01]/10 text-[#FC4C01] border border-[#FC4C01]/20'
              }`}
            >
              <Film className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight leading-tight truncate">
                Video Studio
              </div>
              <div
                className={`text-[11px] leading-tight hidden sm:block truncate ${
                  isDark ? 'text-neutral-400' : 'text-neutral-500'
                }`}
              >
                Full-length chaptered study lessons up to 10 min
              </div>
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => setExportMenuOpen((v) => !v)}
            className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors ${surfaceBtn}`}
          >
            {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>{isExporting ? 'Exporting…' : 'Export'}</span>
            {!isExporting && <ChevronDown className="w-3.5 h-3.5 opacity-70" />}
          </button>

          {exportMenuOpen && !isExporting && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setExportMenuOpen(false)} />
              <div
                className={`absolute right-0 top-11 z-50 w-64 p-1.5 rounded-2xl border shadow-2xl ${
                  isDark ? 'bg-[#141418] border-white/12 text-white' : 'bg-white border-black/10 text-neutral-950'
                }`}
              >
                <button
                  type="button"
                  onClick={() => triggerExport('both')}
                  className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <span
                    className={`size-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-white text-black' : 'bg-neutral-950 text-white'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">MP4 + MP3 Bundle</div>
                    <div className={`text-[10.5px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      HD video plus standalone audio
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => triggerExport('mp4')}
                  className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <span
                    className={`size-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-white/10 text-white' : 'bg-black/[0.06] text-neutral-900'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">MP4 Video + Voiceover</div>
                    <div className={`text-[10.5px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      16:9 HD video with synced captions
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => triggerExport('mp3')}
                  className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <span
                    className={`size-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-white/10 text-white' : 'bg-black/[0.06] text-neutral-900'
                    }`}
                  >
                    <Music className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">MP3 Audio Lesson</div>
                    <div className={`text-[10.5px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      Narrated study audio track
                    </div>
                  </div>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <VideoExplainerStudio
        isDark={isDark}
        initialPrompt={initialPrompt}
        initialSourceText={initialSourceText}
        exportRequest={exportRequest}
        onExportStateChange={setIsExporting}
      />
    </div>
  );
};
