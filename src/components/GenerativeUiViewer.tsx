import React, { useMemo, useState, useRef, useEffect } from 'react';
import {
  Play,
  Code,
  Maximize2,
  Minimize2,
  RotateCcw,
  Copy,
  Check,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

interface GenerativeUiViewerProps {
  code: string;
  title?: string;
  isDark?: boolean;
  isStreaming?: boolean;
  onRegenerate?: () => void;
}

function extractModuleTitle(raw: string, fallback: string): string {
  const titleTag = raw.match(/<title[^>]*>([^<]{2,64})<\/title>/i);
  if (titleTag?.[1]?.trim()) return titleTag[1].trim();
  const ariaLabel = raw.match(/<svg\b[^>]*\baria-label=["']([^"']{2,64})["']/i);
  if (ariaLabel?.[1]?.trim()) return ariaLabel[1].trim();
  const heading = raw.match(/<h[1-3][^>]*>([^<]{2,64})<\/h[1-3]>/i);
  if (heading?.[1]?.trim()) return heading[1].trim();
  return fallback === 'Interactive Component' ? 'Interactive Sketch' : fallback;
}

export const GenerativeUiViewer: React.FC<GenerativeUiViewerProps> = ({
  code,
  title = 'Interactive Sketch',
  isDark: isDarkProp,
  isStreaming = false,
  onRegenerate,
}) => {
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [iframeHeight, setIframeHeight] = useState<number>(420);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const instanceId = useRef(`genui-${Math.random().toString(36).slice(2, 9)}`).current;

  const cleanCode = code.trim();
  const isDark =
    typeof isDarkProp === 'boolean'
      ? isDarkProp
      : document.documentElement.classList.contains('dark');

  const resolvedTitle = useMemo(
    () => extractModuleTitle(cleanCode, title),
    [cleanCode, title]
  );

  const isIncompleteCode = useMemo(() => {
    const hasOpenScript = /<script\b/i.test(cleanCode);
    const hasCloseScript = /<\/script>/i.test(cleanCode);
    const hasOpenSvg = /<svg\b/i.test(cleanCode);
    const hasCloseSvg = /<\/svg>/i.test(cleanCode);
    const hasCanvas = /<canvas\b/i.test(cleanCode);
    const hasInputs = /<input\b/i.test(cleanCode);

    if (hasOpenScript && !hasCloseScript) return true;
    if (hasOpenSvg && !hasCloseSvg) return true;
    if (hasInputs && !hasOpenScript && !hasOpenSvg && !hasCanvas) return true;
    if (!hasOpenSvg && !hasCanvas && cleanCode.length < 80) return true;
    return false;
  }, [cleanCode]);

  const isTruncatedOrBroken = !isStreaming && isIncompleteCode;
  const isDraftingLive = isStreaming && isIncompleteCode;

  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'GENUI_HEIGHT' && e.data.id === instanceId) {
        const nextHeight = Math.min(Math.max(Number(e.data.height) || 380, 260), 860);
        setIframeHeight(nextHeight);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [instanceId]);

  const getSanitizedDoc = () => {
    const baseBg = isDark ? '#0c0d10' : '#f8f7f3';
    const baseFg = isDark ? '#e4e4e7' : '#18181b';
    const baseSurface = isDark ? '#14161c' : '#ffffff';
    const baseBorder = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(24,24,27,0.1)';
    const trackBg = isDark ? '#27272a' : '#d4d4d8';
    const thumbBg = isDark ? '#f4f4f5' : '#18181b';

    const baseMuted = isDark ? '#a1a1aa' : '#52525b';

    const sharedResetStyles = `
      <style id="kinich-genui-theme">
        :root {
          color-scheme: ${isDark ? 'dark' : 'light'};
          --bg: ${baseBg};
          --surface: ${baseSurface};
          --fg: ${baseFg};
          --muted: ${baseMuted};
          --border: ${baseBorder};
          --accent: #fc4c01;
        }
        * { box-sizing: border-box; }
        body {
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          background-color: ${baseBg};
          color: ${baseFg};
          margin: 0;
          padding: 12px;
          overflow-x: hidden;
          font-variant-numeric: tabular-nums;
        }
        svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
        svg .iso-title { fill: ${baseFg}; }
        svg .iso-subtitle { fill: ${baseMuted}; }
        svg .iso-callout-box { fill: ${baseSurface}; stroke: ${isDark ? '#2d3343' : '#cbd5e1'}; }
        svg .iso-callout-text { fill: ${baseFg}; }
        svg .iso-callout-line { stroke: ${isDark ? '#94a3b8' : '#64748b'}; }
        .sim-card {
          background: ${baseSurface};
          border: 1px solid ${baseBorder};
          border-radius: 14px;
          padding: 12px;
        }
        .sim-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 10px;
          margin-top: 10px;
        }
        .sim-ctrl {
          background: ${baseBg};
          border: 1px solid ${baseBorder};
          border-radius: 10px;
          padding: 8px 10px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .sim-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11px;
          font-weight: 600;
          color: ${baseFg};
        }
        .sim-val {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11px;
          color: #fc4c01;
        }
        .sim-btns {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          margin-top: 10px;
        }
        input[type="range"] {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 4px;
          border-radius: 999px;
          background: ${trackBg};
          outline: none;
          cursor: pointer;
        }
        input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: ${thumbBg};
          border: 2px solid #fc4c01;
          cursor: pointer;
        }
        input[type="range"]::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: ${thumbBg};
          border: 2px solid #fc4c01;
          cursor: pointer;
        }
        button {
          font-family: inherit;
          font-size: 11px;
          font-weight: 600;
          padding: 6px 11px;
          border-radius: 8px;
          border: 1px solid ${baseBorder};
          background: ${baseBg};
          color: ${baseFg};
          cursor: pointer;
          transition: opacity 0.15s ease, border-color 0.15s ease;
        }
        button:hover {
          border-color: #fc4c01;
        }
      </style>
    `;

    const heightReporterScript = `
      <script>
        (function() {
          function reportHeight() {
            var h = Math.max(
              document.body ? document.body.scrollHeight : 0,
              document.documentElement ? document.documentElement.scrollHeight : 0
            );
            if (h > 40) {
              window.parent.postMessage({ type: 'GENUI_HEIGHT', id: '${instanceId}', height: h + 6 }, '*');
            }
          }
          window.addEventListener('load', function() {
            reportHeight();
            setTimeout(reportHeight, 120);
            setTimeout(reportHeight, 400);
          });
          if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(reportHeight).observe(document.documentElement);
          }
          document.addEventListener('click', function() { setTimeout(reportHeight, 60); });
          document.addEventListener('input', function() { setTimeout(reportHeight, 60); });
        })();
      </script>
    `;

    const normalizedCode = cleanCode.replace(
      /\.setAttribute\(\s*(['"])textContent\1\s*,\s*([^)]+)\)/g,
      '.textContent = $2'
    );

    const isFullDoc =
      normalizedCode.toLowerCase().includes('<!doctype') || normalizedCode.toLowerCase().includes('<html');

    if (isFullDoc) {
      let patched = normalizedCode;
      if (!isDark) {
        // Prevent hardcoded pitch-black document bodies inside light-mode viewports
        patched = patched.replace(
          /(body\s*\{[^}]*?)background(?:-color)?\s*:\s*(?:#0[0-9a-f]{2,5}|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))[^;]*;?/gi,
          '$1background-color: #f8f7f3; color: #18181b;'
        );
      }
      if (patched.includes('</head>')) {
        patched = patched.replace('</head>', `${sharedResetStyles}</head>`);
      } else {
        patched = `${sharedResetStyles}${patched}`;
      }
      if (patched.includes('</body>')) {
        return patched.replace('</body>', `${heightReporterScript}</body>`);
      }
      return patched + heightReporterScript;
    }

    return `<!DOCTYPE html>
<html lang="en" class="${isDark ? 'dark' : 'light'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  ${sharedResetStyles}
</head>
<body>
  ${normalizedCode}
  ${heightReporterScript}
</body>
</html>`;
  };

  const copyCode = () => {
    navigator.clipboard.writeText(cleanCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReset = () => {
    setIframeKey((prev) => prev + 1);
  };

  return (
    <div
      className={`my-4 rounded-2xl border overflow-hidden transition-all duration-200 ${
        isDark ? 'bg-[#0c0d10] border-white/[0.1]' : 'bg-[#f8f7f3] border-black/[0.09]'
      } ${
        isFullscreen
          ? `fixed inset-3 z-50 flex flex-col shadow-2xl ${isDark ? 'bg-[#0c0d10]' : 'bg-[#f8f7f3]'}`
          : 'w-full'
      }`}
    >
      {/* Clean Architectural Header */}
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2 border-b text-xs ${
          isDark
            ? 'bg-[#121318] border-white/[0.08] text-neutral-200'
            : 'bg-[#f4f3ee] border-black/[0.08] text-neutral-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
          <span className="font-semibold tracking-tight truncate">{resolvedTitle}</span>
          <span
            aria-hidden="true"
            className={`hidden sm:inline ${isDark ? 'text-neutral-600' : 'text-neutral-400'}`}
          >
            ·
          </span>
          <span
            className={`hidden sm:inline text-[11px] shrink-0 ${
              isDark ? 'text-neutral-400' : 'text-neutral-500'
            }`}
          >
            Interactive
          </span>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <div
            className={`flex items-center rounded-lg p-0.5 border ${
              isDark ? 'bg-[#0c0d10] border-white/[0.08]' : 'bg-white border-black/[0.08]'
            }`}
          >
            <button
              type="button"
              onClick={() => setView('preview')}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                view === 'preview'
                  ? isDark
                    ? 'bg-white text-black'
                    : 'bg-neutral-900 text-white'
                  : isDark
                  ? 'text-neutral-400 hover:text-white'
                  : 'text-neutral-600 hover:text-black'
              }`}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>View</span>
            </button>
            <button
              type="button"
              onClick={() => setView('code')}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                view === 'code'
                  ? isDark
                    ? 'bg-white text-black'
                    : 'bg-neutral-900 text-white'
                  : isDark
                  ? 'text-neutral-400 hover:text-white'
                  : 'text-neutral-600 hover:text-black'
              }`}
            >
              <Code className="w-3 h-3" />
              <span>Code</span>
            </button>
          </div>

          {view === 'preview' && !isTruncatedOrBroken && (
            <button
              type="button"
              onClick={handleReset}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isDark
                  ? 'border-white/[0.08] text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                  : 'border-black/[0.08] text-neutral-600 hover:text-black hover:bg-black/[0.05]'
              }`}
              title="Reset simulation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {view === 'code' && (
            <button
              type="button"
              onClick={copyCode}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isDark
                  ? 'border-white/[0.08] text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                  : 'border-black/[0.08] text-neutral-600 hover:text-black hover:bg-black/[0.05]'
              }`}
              title="Copy source code"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              isDark
                ? 'border-white/[0.08] text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                : 'border-black/[0.08] text-neutral-600 hover:text-black hover:bg-black/[0.05]'
            }`}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Component Viewport */}
      <div
        className={`relative ${isFullscreen ? 'flex-1' : ''} ${
          isDark ? 'bg-[#0c0d10]' : 'bg-[#f8f7f3]'
        } overflow-hidden`}
        style={
          !isFullscreen && view === 'preview' && !isTruncatedOrBroken && !isDraftingLive
            ? { height: `${iframeHeight}px` }
            : undefined
        }
      >
        {view === 'preview' ? (
          isDraftingLive ? (
            <div className="px-5 py-10 flex flex-col items-center justify-center text-center gap-2.5">
              <RefreshCw className="w-5 h-5 animate-spin text-[#FC4C01]" />
              <p className={`text-xs font-medium ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                Building interactive isometric controls...
              </p>
            </div>
          ) : isTruncatedOrBroken ? (
            <div className="px-5 py-8 flex flex-col items-center justify-center text-center gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <div className="space-y-1 max-w-sm">
                <p className={`text-xs font-semibold ${isDark ? 'text-neutral-200' : 'text-neutral-900'}`}>
                  Interactive diagram code was cut off before finishing
                </p>
                <p className={`text-[11px] leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Rebuild to regenerate the complete isometric SVG and interactive controls cleanly.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FC4C01] text-white text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Rebuild Interactive View</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView('code')}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    isDark
                      ? 'border-white/10 text-neutral-300 hover:bg-white/5'
                      : 'border-black/10 text-neutral-700 hover:bg-black/5'
                  }`}
                >
                  Inspect Code
                </button>
              </div>
            </div>
          ) : (
            <iframe
              key={iframeKey}
              ref={iframeRef}
              srcDoc={getSanitizedDoc()}
              sandbox="allow-scripts allow-forms allow-same-origin allow-modals"
              className="w-full h-full border-0 block"
              title={resolvedTitle}
            />
          )
        ) : (
          <div className="max-h-[520px] overflow-y-auto p-4">
            <pre
              className={`font-mono text-xs whitespace-pre-wrap leading-relaxed select-text ${
                isDark ? 'text-neutral-200' : 'text-neutral-800'
              }`}
            >
              {cleanCode}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
