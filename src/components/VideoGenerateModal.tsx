import React, { useState, useEffect } from 'react';
import { ArrowLeft, Loader2, Download, ChevronDown } from 'lucide-react';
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

  const bdr = isDark ? 'border-white/[0.08]' : 'border-zinc-200';
  const btn = isDark
    ? 'border-white/[0.1] bg-transparent text-zinc-200 hover:bg-white/[0.06] hover:text-white'
    : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100';

  const triggerExport = (format: ExportFormat) => {
    setExportMenuOpen(false);
    setExportRequest((prev) => ({ seq: prev.seq + 1, format }));
  };

  return (
    <div
      className={`fixed inset-0 z-[120] w-screen h-[100dvh] flex flex-col overflow-hidden ${
        isDark ? 'bg-[#09090b] text-zinc-100' : 'bg-[#f8f8f9] text-zinc-950'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Video Studio"
    >
      <header
        className={`h-13 px-4 sm:px-6 border-b flex items-center justify-between gap-4 shrink-0 ${bdr} ${
          isDark ? 'bg-[#09090b]' : 'bg-white'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className={`size-8 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${btn}`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold tracking-[-0.02em] whitespace-nowrap truncate">
            Video Studio
          </span>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => setExportMenuOpen((v) => !v)}
            className={`h-8 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors ${btn}`}
          >
            {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>{isExporting ? 'Exporting...' : 'Export'}</span>
            {!isExporting && <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
          </button>

          {exportMenuOpen && !isExporting && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setExportMenuOpen(false)} />
              <div
                className={`absolute right-0 top-10 z-50 w-56 p-1 rounded-xl border shadow-xl ${
                  isDark ? 'bg-[#121215] border-white/[0.1] text-zinc-100' : 'bg-white border-zinc-200 text-zinc-950'
                }`}
              >
                {[
                  { format: 'both' as ExportFormat, title: 'MP4 + MP3', desc: 'Video and standalone audio' },
                  { format: 'mp4' as ExportFormat, title: 'MP4 Video', desc: 'HD video with captions' },
                  { format: 'mp3' as ExportFormat, title: 'MP3 Audio', desc: 'Voiceover audio track' },
                ].map((opt) => (
                  <button
                    key={opt.format}
                    type="button"
                    onClick={() => triggerExport(opt.format)}
                    className={`w-full px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-100'
                    }`}
                  >
                    <div className="text-xs font-medium">{opt.title}</div>
                    <div className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {opt.desc}
                    </div>
                  </button>
                ))}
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
