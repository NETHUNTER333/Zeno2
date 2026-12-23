import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Minimize2,
  RefreshCw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface AnatomyDiagramCardProps {
  svg: string;
  isDark: boolean;
  onAskKinich?: (prompt: string) => void;
  onRegenerate?: () => void;
}

interface DetectedLayer {
  index: number;
  label: string;
}

function sanitizeSvgMarkup(rawSvg: string): { html: string; title: string } {
  const trimmed = rawSvg.trim();
  const labelMatch =
    trimmed.match(/\baria-label\s*=\s*["']([^"']+)["']/i) ||
    trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = (labelMatch?.[1] || 'Isometric Sketch').trim();

  // Strip unsafe tags and inline event handlers while keeping valid SVG geometry/filters intact
  let safe = trimmed
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');

  if (/<svg\b/i.test(safe) && !/<\/svg>/i.test(safe)) {
    const lastClosedTag = safe.lastIndexOf('>');
    if (lastClosedTag > 0) {
      safe = `${safe.slice(0, lastClosedTag + 1)}</svg>`;
    }
  }

  // Ensure responsive sizing even if upstream emits fixed width/height attributes alongside viewBox
  if (/\bviewBox\s*=/i.test(safe)) {
    safe = safe.replace(
      /(<svg\b[^>]*?)\s+(?:width|height)\s*=\s*["'][^"']*["']/gi,
      '$1'
    );
    safe = safe.replace(
      /(<svg\b[^>]*?)\s+(?:width|height)\s*=\s*["'][^"']*["']/gi,
      '$1'
    );
  }

  if (/\bclass\s*=\s*["']/i.test(safe)) {
    safe = safe.replace(
      /\bclass\s*=\s*(["'])/i,
      'class=$1w-full h-auto max-w-full max-h-[540px] block mx-auto '
    );
  } else {
    safe = safe.replace(
      /<svg\b/i,
      '<svg class="w-full h-auto max-w-full max-h-[540px] block mx-auto"'
    );
  }

  return { html: safe, title };
}

function formatLayerLabel(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .replace(/[-_]+/g, ' ')
    .replace(/\b(layer|group|part|g)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return `Layer ${fallbackIndex + 1}`;
  return cleaned
    .split(' ')
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const AnatomySketchDraftingCard: React.FC<{
  isDark: boolean;
  subject?: string;
}> = ({ isDark, subject }) => {
  const borderCls = isDark ? 'border-white/[0.1]' : 'border-black/[0.09]';
  const barCls = isDark
    ? 'bg-[#121318] border-white/[0.08] text-neutral-300'
    : 'bg-[#f4f3ee] border-black/[0.08] text-neutral-700';
  const canvasBg = isDark ? '#0c0d10' : '#f8f7f3';
  const dotColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.09)';

  return (
    <div
      data-testid="anatomy-sketch-drafting"
      className={`my-3 rounded-2xl border overflow-hidden shadow-xs ${borderCls}`}
    >
      <div className={`px-3.5 py-2 border-b flex items-center justify-between gap-2 ${barCls}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-2 rounded-full bg-[#FC4C01] animate-pulse shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold tracking-tight truncate">
            Drafting 30° Isometric Sketch
          </span>
        </div>
        <span
          className={`text-[11px] font-mono shrink-0 ${
            isDark ? 'text-neutral-400' : 'text-neutral-500'
          }`}
        >
          4-Tone SVG
        </span>
      </div>

      <div
        className="px-4 py-8 flex flex-col items-center justify-center gap-3 text-center"
        style={{
          backgroundColor: canvasBg,
          backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`,
          backgroundSize: '20px 20px',
        }}
      >
        <div className="relative w-20 h-20 flex items-center justify-center">
          <svg
            viewBox="0 0 80 80"
            fill="none"
            className="w-20 h-20 animate-pulse"
            aria-hidden="true"
          >
            <polygon
              points="40,10 66,25 40,40 14,25"
              fill={isDark ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.14)'}
              stroke={isDark ? '#818cf8' : '#4f46e5'}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <polygon
              points="14,25 40,40 40,68 14,53"
              fill={isDark ? 'rgba(99,102,241,0.1)' : 'rgba(99,102,241,0.08)'}
              stroke={isDark ? '#818cf8' : '#4f46e5'}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <polygon
              points="40,40 66,25 66,53 40,68"
              fill={isDark ? 'rgba(99,102,241,0.05)' : 'rgba(99,102,241,0.04)'}
              stroke={isDark ? '#818cf8' : '#4f46e5'}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <circle cx="40" cy="25" r="2.5" fill="#FC4C01" />
            <path d="M42.5 23.5L58 14H72" stroke="#FC4C01" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </div>

        <div className="space-y-1 max-w-xs">
          <div
            className={`text-xs font-medium ${
              isDark ? 'text-neutral-200' : 'text-neutral-800'
            }`}
          >
            Constructing isometric geometry &amp; callout layers
          </div>
          {subject && (
            <div
              className={`text-[11px] truncate ${
                isDark ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              {subject}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const AnatomyDiagramCard: React.FC<AnatomyDiagramCardProps> = ({
  svg,
  isDark,
  onAskKinich,
  onRegenerate,
}) => {
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasMode, setCanvasMode] = useState<'auto' | 'paper' | 'blueprint'>('auto');
  const [inspectOpen, setInspectOpen] = useState(false);
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const [layers, setLayers] = useState<DetectedLayer[]>([]);
  const [activeLayerIdx, setActiveLayerIdx] = useState<number | null>(null);
  const svgContainerRef = useRef<HTMLDivElement>(null);

  const { html, title } = useMemo(() => sanitizeSvgMarkup(svg), [svg]);

  const effectiveDarkCanvas =
    canvasMode === 'blueprint' ? true : canvasMode === 'paper' ? false : isDark;

  // Inspect rendered SVG layers so users can explode, toggle callouts, and isolate parts directly at 60fps
  useEffect(() => {
    const container = svgContainerRef.current;
    if (!container) return;
    const svgEl = container.querySelector('svg');
    if (!svgEl) return;

    const childGroups = Array.from(svgEl.children).filter(
      (el) => el.tagName.toLowerCase() === 'g'
    ) as SVGGElement[];

    let targets: SVGElement[] = childGroups.filter(
      (g) => !/legend|shadow|bg|grid|callout|label|flow/i.test(g.getAttribute('id') || '')
    );

    if (targets.length < 2) {
      // Fallback: group primary geometry shapes if LLM didn't wrap them in <g>
      targets = Array.from(svgEl.children).filter((el) => {
        const tag = el.tagName.toLowerCase();
        return ['polygon', 'path', 'rect', 'circle', 'ellipse'].includes(tag);
      }) as SVGElement[];
    }

    const detected: DetectedLayer[] = [];
    const total = targets.length;
    const center = (total - 1) / 2;

    targets.forEach((el, idx) => {
      const explicitName =
        el.getAttribute('data-layer') ||
        el.getAttribute('aria-label') ||
        el.getAttribute('id') ||
        '';
      if (el.tagName.toLowerCase() === 'g' && explicitName && detected.length < 6) {
        detected.push({
          index: idx,
          label: formatLayerLabel(explicitName, idx),
        });
      }

      const prevTransform = el.dataset.kinichBaseTransform ?? el.getAttribute('transform') ?? '';
      if (el.dataset.kinichBaseTransform === undefined) {
        el.dataset.kinichBaseTransform = prevTransform;
      }

      const offsetY = total > 1 ? Math.round((idx - center) * explodeAmount * -0.55) : 0;
      el.style.transition = 'transform 160ms ease-out, opacity 160ms ease-out';
      el.style.cursor = 'pointer';
      if (offsetY !== 0) {
        el.setAttribute(
          'transform',
          prevTransform ? `${prevTransform} translate(0, ${offsetY})` : `translate(0, ${offsetY})`
        );
      } else if (prevTransform) {
        el.setAttribute('transform', prevTransform);
      } else {
        el.removeAttribute('transform');
      }

      if (activeLayerIdx === null) {
        el.style.opacity = '';
      } else {
        el.style.opacity = activeLayerIdx === idx ? '1' : '0.2';
      }
    });

    setLayers(detected);

    // Toggle callout text labels & adapt legend title color cleanly
    const calloutGroup = svgEl.querySelector('#callout-labels') as SVGElement | null;
    if (calloutGroup) {
      calloutGroup.style.transition = 'opacity 140ms ease-out';
      calloutGroup.style.opacity = showLabels ? '1' : '0';
      calloutGroup.style.pointerEvents = showLabels ? 'auto' : 'none';
    } else {
      const textEls = svgEl.querySelectorAll<SVGElement>('text:not(.iso-title)');
      textEls.forEach((t) => {
        t.style.transition = 'opacity 140ms ease-out';
        t.style.opacity = showLabels ? '1' : '0';
        t.style.pointerEvents = showLabels ? 'auto' : 'none';
      });
    }
    svgEl.querySelectorAll('.iso-title').forEach((el) => {
      (el as SVGElement).style.fill = effectiveDarkCanvas ? '#f4f4f5' : '#18181b';
    });
    svgEl.querySelectorAll('.iso-subtitle').forEach((el) => {
      (el as SVGElement).style.fill = effectiveDarkCanvas ? '#9ca3af' : '#64748b';
    });
    svgEl.querySelectorAll('.iso-callout-box').forEach((el) => {
      (el as SVGElement).style.fill = effectiveDarkCanvas ? '#151821' : '#ffffff';
      (el as SVGElement).style.stroke = effectiveDarkCanvas ? '#2d3343' : '#cbd5e1';
    });
    svgEl.querySelectorAll('.iso-callout-text').forEach((el) => {
      (el as SVGElement).style.fill = effectiveDarkCanvas ? '#f4f4f5' : '#18181b';
    });
    svgEl.querySelectorAll('.iso-callout-line').forEach((el) => {
      (el as SVGElement).style.stroke = effectiveDarkCanvas ? '#94a3b8' : '#64748b';
    });
  }, [html, explodeAmount, showLabels, activeLayerIdx, effectiveDarkCanvas]);

  const handleSvgClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const svgEl = svgContainerRef.current?.querySelector('svg');
    if (!svgEl) return;
    let node: Node | null = e.target as Node;
    while (node && node !== svgEl && node.parentNode !== svgEl) {
      node = node.parentNode;
    }
    if (!node || node === svgEl) {
      setActiveLayerIdx(null);
      return;
    }
    const childGroups = Array.from(svgEl.children).filter(
      (el) =>
        el.tagName.toLowerCase() === 'g' &&
        !/legend|shadow|bg|grid|callout|label|flow/i.test(el.getAttribute('id') || '')
    );
    const targets =
      childGroups.length >= 2
        ? childGroups
        : Array.from(svgEl.children).filter((el) =>
            ['polygon', 'path', 'rect', 'circle', 'ellipse'].includes(el.tagName.toLowerCase())
          );
    const idx = targets.indexOf(node as Element);
    if (idx >= 0) {
      setActiveLayerIdx((prev) => (prev === idx ? null : idx));
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(svg.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownload = () => {
    const slug =
      title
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
  const actionBtnCls = isDark
    ? 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.09] text-neutral-200'
    : 'bg-white hover:bg-neutral-100 border-black/[0.08] text-neutral-800';

  const canvasBg = effectiveDarkCanvas ? '#0c0d10' : '#f8f7f3';
  const dotColor = effectiveDarkCanvas ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.09)';

  return (
    <div
      data-testid="anatomy-diagram-card"
      className={
        isFullscreen
          ? `fixed inset-0 z-[100] flex flex-col ${isDark ? 'bg-[#090a0d]' : 'bg-[#f3f2ed]'}`
          : `my-3.5 rounded-2xl border overflow-hidden shadow-xs ${borderCls}`
      }
    >
      {/* Architectural Header */}
      <div className={`px-3.5 py-2 border-b flex items-center justify-between gap-2 ${barCls}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-2 rounded-full bg-[#FC4C01] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold tracking-tight truncate">{title}</span>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setInspectOpen((o) => !o)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-medium transition-colors cursor-pointer outline-none focus-visible:outline-none ${
              inspectOpen
                ? isDark
                  ? 'bg-white text-black'
                  : 'bg-neutral-900 text-white'
                : btnCls
            }`}
            title="Explode layers, isolate parts, and toggle labels"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Inspect</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setCanvasMode((prev) =>
                prev === 'auto'
                  ? isDark
                    ? 'paper'
                    : 'blueprint'
                  : prev === 'paper'
                  ? 'blueprint'
                  : 'paper'
              )
            }
            className={`hidden sm:inline-flex px-2 py-1 rounded-lg text-[10.5px] font-medium transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Switch sketch paper or dark blueprint surface"
          >
            {effectiveDarkCanvas ? 'Blueprint' : 'Paper'}
          </button>

          <span className={`mx-0.5 h-3.5 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className={`p-1 sm:p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={`px-1 py-1 rounded-lg text-[11px] font-mono tabular-nums transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className={`p-1 sm:p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <span className={`mx-0.5 h-3.5 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />

          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`p-1 sm:p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Copy SVG"
            aria-label="Copy SVG"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className={`p-1 sm:p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title="Download SVG"
            aria-label="Download SVG"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className={`p-1 sm:p-1.5 rounded-lg transition-colors cursor-pointer outline-none focus-visible:outline-none ${btnCls}`}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Native Real-Time SVG Inspector Strip */}
      {inspectOpen && (
        <div
          className={`px-3.5 py-2.5 border-b flex flex-col gap-2.5 ${
            isDark ? 'bg-[#0e1015] border-white/[0.08]' : 'bg-[#f1f0ea] border-black/[0.08]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <label className="flex items-center gap-2.5 flex-1 min-w-[180px] text-[11px] font-medium">
              <span className={isDark ? 'text-neutral-300' : 'text-neutral-700'}>
                Explode Layers
              </span>
              <input
                type="range"
                min={0}
                max={40}
                step={2}
                value={explodeAmount}
                onChange={(e) => setExplodeAmount(Number(e.target.value))}
                className={`flex-1 h-1 rounded-full appearance-none cursor-pointer ${
                  isDark ? 'bg-neutral-700' : 'bg-neutral-300'
                } [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#FC4C01] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white`}
              />
              <span className="font-mono tabular-nums w-8 text-right text-[10.5px] opacity-75">
                {Math.round((explodeAmount / 40) * 100)}%
              </span>
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowLabels((s) => !s)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${actionBtnCls}`}
              >
                {showLabels ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>{showLabels ? 'Labels On' : 'Labels Off'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setCanvasMode((prev) =>
                    prev === 'auto'
                      ? isDark
                        ? 'paper'
                        : 'blueprint'
                      : prev === 'paper'
                      ? 'blueprint'
                      : 'paper'
                  )
                }
                className={`sm:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${actionBtnCls}`}
              >
                <span>{effectiveDarkCanvas ? 'Blueprint' : 'Paper'}</span>
              </button>
              {activeLayerIdx !== null && (
                <button
                  type="button"
                  onClick={() => setActiveLayerIdx(null)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${actionBtnCls}`}
                >
                  Show All
                </button>
              )}
            </div>
          </div>

          {layers.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <span className="text-[10.5px] text-neutral-500 shrink-0">Layers:</span>
              {layers.map((layer) => {
                const selected = activeLayerIdx === layer.index;
                return (
                  <button
                    key={layer.index}
                    type="button"
                    onClick={() =>
                      setActiveLayerIdx((prev) => (prev === layer.index ? null : layer.index))
                    }
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#FC4C01] border-[#FC4C01] text-white'
                        : actionBtnCls
                    }`}
                  >
                    {layer.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Architectural Dot-Grid Canvas */}
      <div
        className={`overflow-auto ${isFullscreen ? 'flex-1 flex items-center justify-center p-6' : 'p-3 sm:p-4'}`}
        style={{
          backgroundColor: canvasBg,
          backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`,
          backgroundSize: '20px 20px',
        }}
      >
        <div
          ref={svgContainerRef}
          onClick={handleSvgClick}
          className="transition-transform duration-150 origin-center mx-auto"
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top center',
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>

      {/* Quick Inline Sketch Iteration Bar */}
      {!isFullscreen && (onAskKinich || onRegenerate) && (
        <div className={`px-3 py-2 border-t flex items-center gap-1.5 overflow-x-auto no-scrollbar ${barCls}`}>
          {onAskKinich && (
            <>
              <button
                type="button"
                onClick={() => {
                  setInspectOpen(true);
                  setExplodeAmount((prev) => (prev >= 20 ? 0 : 34));
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  explodeAmount >= 20
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : actionBtnCls
                }`}
              >
                <Layers className={`w-3 h-3 ${explodeAmount >= 20 ? 'text-white' : 'text-indigo-500'}`} />
                <span>{explodeAmount >= 20 ? 'Collapse View' : 'Exploded View'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskKinich(
                    `/anatomy Add deeper internal sub-component callouts, labels, and signal flow paths to "${title}".`
                  )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${actionBtnCls}`}
              >
                <Crosshair className="w-3 h-3 text-[#FC4C01]" />
                <span>Deepen Callouts</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskKinich(
                    `/anatomy Build an interactive simulation of "${title}" with working isometric SVG animation and live controls.`
                  )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${actionBtnCls}`}
              >
                <SlidersHorizontal className="w-3 h-3 text-emerald-500" />
                <span>Interactive Sim</span>
              </button>
            </>
          )}
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className={`ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${actionBtnCls}`}
            >
              <RefreshCw className="w-3 h-3" />
              <span>Redraw</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default AnatomyDiagramCard;
