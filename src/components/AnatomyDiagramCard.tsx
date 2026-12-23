import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';

interface AnatomyDiagramCardProps {
  svg: string;
  isDark: boolean;
}

function sanitizeSvgMarkup(rawSvg: string): { html: string; title: string } {
  const trimmed = rawSvg.trim();
  const labelMatch =
    trimmed.match(/\baria-label\s*=\s*["']([^"']+)["']/i) ||
    trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = (labelMatch?.[1] || 'Isometric Diagram').trim();

  // Strip unsafe tags and inline event handlers while keeping valid SVG geometry/filters intact
  let safe = trimmed
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');

  // Ensure the SVG scales cleanly inside its responsive frame while keeping its viewBox aspect ratio
  if (!/\bclass=/i.test(safe)) {
    safe = safe.replace(/<svg\b/i, '<svg class="w-full h-auto max-h-[540px] block mx-auto"');
  }

  return { html: safe, title };
}

export const AnatomyDiagramCard: React.FC<AnatomyDiagramCardProps> = ({ svg, isDark }) => {
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const { html, title } = useMemo(() => sanitizeSvgMarkup(svg), [svg]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(svg.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownload = () => {
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'anatomy-diagram';
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg.trim()}`], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  const borderCls = isDark ? 'border-white/[0.1]' : 'border-black/[0.09]';
  const barCls = isDark
    ? 'bg-[#121318] border-white/[0.08] text-neutral-300'
    : 'bg-[#f4f3ee] border-black/[0.08] text-neutral-700';
  const btnCls = isDark
    ? 'hover:bg-white/[0.08] text-neutral-300 hover:text-white'
    : 'hover:bg-black/[0.06] text-neutral-600 hover:text-neutral-950';

  const canvasBg = isDark ? '#0c0d10' : '#f8f7f3';
  const dotColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.09)';

  const content = (
    <div
      className={
        isFullscreen
          ? `fixed inset-0 z-[100] flex flex-col ${isDark ? 'bg-[#090a0d]' : 'bg-[#f3f2ed]'}`
          : `my-4 rounded-2xl border overflow-hidden shadow-xs ${borderCls}`
      }
    >
      {/* Sleek Architectural Header */}
      <div className={`px-3.5 py-2 border-b flex items-center justify-between gap-2 ${barCls}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="size-2 rounded-full bg-[#FC4C01] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-medium tracking-tight truncate">{title}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={`px-1.5 py-1 rounded-lg text-[11px] font-mono tabular-nums transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <span className={`mx-0.5 h-3.5 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />

          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Copy SVG"
            aria-label="Copy SVG"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Download SVG"
            aria-label="Download SVG"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Architectural Dot-Grid Canvas */}
      <div
        className={`overflow-auto ${isFullscreen ? 'flex-1 flex items-center justify-center p-6' : 'p-4'}`}
        style={{
          backgroundColor: canvasBg,
          backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`,
          backgroundSize: '20px 20px',
        }}
      >
        <div
          className="transition-transform duration-150 origin-center mx-auto"
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top center',
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );

  return content;
};

export default AnatomyDiagramCard;
