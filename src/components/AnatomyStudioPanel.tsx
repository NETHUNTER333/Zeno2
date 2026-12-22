import React, { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

interface AnatomyStudioPanelProps {
  isDark?: boolean;
}

type FigureId = 'token-bucket' | 'dial-indicator';

// Exact 30-degree isometric projection helpers inspired by wheresryan22/anatomy
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = Math.sin(Math.PI / 6);

function iso(x: number, y: number, z: number, ox: number, oy: number, scale = 1): [number, number] {
  return [ox + (x - y) * COS30 * scale, oy + (x + y) * SIN30 * scale - z * scale];
}

function pts(list: Array<[number, number]>): string {
  return list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

interface BoxColors {
  top: string;
  left: string;
  right: string;
  stroke: string;
}

function IsoBox({
  x,
  y,
  z,
  dx,
  dy,
  dz,
  ox,
  oy,
  scale = 1,
  colors,
  strokeWidth = 1.15,
}: {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  ox: number;
  oy: number;
  scale?: number;
  colors: BoxColors;
  strokeWidth?: number;
}) {
  const p = (ix: number, iy: number, iz: number) => iso(ix, iy, iz, ox, oy, scale);
  const topFace = [p(x, y, z + dz), p(x + dx, y, z + dz), p(x + dx, y + dy, z + dz), p(x, y + dy, z + dz)];
  const leftFace = [p(x, y + dy, z), p(x + dx, y + dy, z), p(x + dx, y + dy, z + dz), p(x, y + dy, z + dz)];
  const rightFace = [p(x + dx, y, z), p(x + dx, y + dy, z), p(x + dx, y + dy, z + dz), p(x + dx, y, z + dz)];

  return (
    <g stroke={colors.stroke} strokeWidth={strokeWidth} strokeLinejoin="round">
      <polygon points={pts(leftFace)} fill={colors.left} />
      <polygon points={pts(rightFace)} fill={colors.right} />
      <polygon points={pts(topFace)} fill={colors.top} />
    </g>
  );
}

const GAUGE_BLOCKS = [
  { id: 0, label: '10 mm', height: 22 },
  { id: 1, label: '22 mm', height: 48 },
  { id: 2, label: '34 mm', height: 74 },
];

export const AnatomyStudioPanel: React.FC<AnatomyStudioPanelProps> = ({ isDark = true }) => {
  const [figure, setFigure] = useState<FigureId>('token-bucket');
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Token Bucket live mechanical state
  const [capacity, setCapacity] = useState(100);
  const [refillRate, setRefillRate] = useState(12);
  const [tokens, setTokens] = useState(68);
  const [allowedCount, setAllowedCount] = useState(24);
  const [droppedCount, setDroppedCount] = useState(2);

  // Dial Indicator live mechanical state
  const [activeBlock, setActiveBlock] = useState(1);
  const [displayHeight, setDisplayHeight] = useState(GAUGE_BLOCKS[1].height);

  // Smooth refill loop for Token Bucket
  useEffect(() => {
    if (figure !== 'token-bucket') return;
    const id = window.setInterval(() => {
      setTokens((prev) => Math.min(capacity, +(prev + refillRate * 0.1).toFixed(1)));
    }, 100);
    return () => window.clearInterval(id);
  }, [figure, capacity, refillRate]);

  // Smooth eased motion for Dial Indicator plunger & needle
  useEffect(() => {
    if (figure !== 'dial-indicator') return;
    const target = GAUGE_BLOCKS[activeBlock].height;
    let raf = 0;
    const step = () => {
      setDisplayHeight((prev) => {
        const next = prev + (target - prev) * 0.14;
        if (Math.abs(target - next) < 0.15) return target;
        raf = requestAnimationFrame(step);
        return next;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [figure, activeBlock]);

  const sendBurst = (cost: number) => {
    setTokens((prev) => {
      if (prev >= cost) {
        setAllowedCount((c) => c + 1);
        return +(prev - cost).toFixed(1);
      }
      setDroppedCount((d) => d + 1);
      return prev;
    });
  };

  const handleDownloadSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svg);
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${raw}`], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anatomy-${figure}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  // Four-tone Anatomy palettes (light paper-first + crisp dark blueprint)
  const palette = isDark
    ? {
        bg: '#0c0d10',
        frame: '#262932',
        stroke: '#090a0d',
        ink: '#f4f4f5',
        muted: '#9ca3af',
        base: { top: '#2b2f3a', left: '#1f222a', right: '#16181f', stroke: '#090a0d' },
        metal: { top: '#4a5060', left: '#363b47', right: '#272b35', stroke: '#090a0d' },
        fluid: { top: '#38bdf8', left: '#0284c7', right: '#0369a1', stroke: '#082f49' },
        accent: { top: '#fbbf24', left: '#d97706', right: '#b45309', stroke: '#451a03' },
        block: { top: '#64748b', left: '#475569', right: '#334155', stroke: '#0f172a' },
        blockActive: { top: '#34d399', left: '#059669', right: '#047857', stroke: '#022c22' },
        glass: 'rgba(148, 163, 184, 0.14)',
        glassEdge: 'rgba(226, 232, 240, 0.35)',
        dialFace: '#181a20',
      }
    : {
        bg: '#f8f7f3',
        frame: '#d7d3c8',
        stroke: '#1f2328',
        ink: '#16181c',
        muted: '#5d636d',
        base: { top: '#e7e3d8', left: '#d2cdc0', right: '#b9b3a4', stroke: '#1f2328' },
        metal: { top: '#c7cdd6', left: '#a6aeb9', right: '#868f9c', stroke: '#1f2328' },
        fluid: { top: '#7dd3fc', left: '#38bdf8', right: '#0284c7', stroke: '#0c4a6e' },
        accent: { top: '#fde047', left: '#facc15', right: '#ca8a04', stroke: '#422006' },
        block: { top: '#d6d3d1', left: '#a8a29e', right: '#78716c', stroke: '#292524' },
        blockActive: { top: '#6ee7b7', left: '#34d399', right: '#059669', stroke: '#064e3b' },
        glass: 'rgba(255, 255, 255, 0.38)',
        glassEdge: 'rgba(31, 35, 40, 0.45)',
        dialFace: '#ffffff',
      };

  const border = isDark ? 'border-white/[0.1]' : 'border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const track = isDark ? 'bg-white/[0.05] border-white/[0.08]' : 'bg-neutral-100 border-neutral-200';
  const activeTab = isDark ? 'bg-neutral-800 text-white shadow-xs' : 'bg-white text-neutral-950 shadow-xs';
  const ghostBtn = isDark
    ? 'border-white/[0.14] text-neutral-200 hover:bg-white/[0.07]'
    : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';

  // Derived isometric geometries
  const fillRatio = Math.max(0, Math.min(1, tokens / Math.max(1, capacity)));
  const fluidHeight = 96 * fillRatio;

  const dialAngleDeg = -135 + (displayHeight / 80) * 270;
  const dialRad = ((dialAngleDeg - 90) * Math.PI) / 180;
  const carriageOffset = activeBlock === 0 ? -42 : activeBlock === 1 ? 0 : 42;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Anatomy Isometric Studio</h3>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Four-tone isometric SVG figures driven by live mechanical state (wheresryan22/anatomy).
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadSvg}
          className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${ghostBtn}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export SVG</span>
        </button>
      </div>

      {/* Figure Switcher */}
      <div className={`inline-flex p-0.5 rounded-lg border ${track}`}>
        {([
          ['token-bucket', 'Token Bucket'],
          ['dial-indicator', 'Dial Indicator'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFigure(id)}
            className={`h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              figure === id ? activeTab : muted
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Framed Isometric SVG Canvas */}
      <div className={`rounded-xl border overflow-hidden ${border}`} style={{ backgroundColor: palette.bg }}>
        <svg
          ref={svgRef}
          viewBox="0 0 640 340"
          className="w-full h-auto block"
          role="img"
          aria-label={figure === 'token-bucket' ? 'Isometric Token Bucket Rate Limiter' : 'Isometric Dial Indicator Gauge'}
        >
          {/* Subtle architectural dot grid */}
          <defs>
            <pattern id="iso-dots" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="0.8" fill={palette.frame} opacity="0.7" />
            </pattern>
          </defs>
          <rect width="640" height="340" fill={palette.bg} />
          <rect width="640" height="340" fill="url(#iso-dots)" />

          {figure === 'token-bucket' ? (
            <g>
              {/* Base plinth */}
              <IsoBox x={-70} y={-70} z={0} dx={140} dy={140} dz={16} ox={320} oy={235} colors={palette.base} />
              {/* Supply pipe entering left */}
              <IsoBox x={-110} y={-10} z={105} dx={60} dy={20} dz={16} ox={320} oy={235} colors={palette.metal} />
              {/* Valve knob */}
              <IsoBox x={-86} y={-6} z={121} dx={14} dy={12} dz={18} ox={320} oy={235} colors={palette.accent} />
              {/* Outflow drain pipe right */}
              <IsoBox x={48} y={-10} z={26} dx={60} dy={20} dz={16} ox={320} oy={235} colors={palette.metal} />
              {/* Tank back frame */}
              <IsoBox x={-50} y={-50} z={16} dx={100} dy={100} dz={8} ox={320} oy={235} colors={palette.metal} />
              {/* Live fluid volume */}
              {fluidHeight > 1 && (
                <IsoBox
                  x={-44}
                  y={-44}
                  z={24}
                  dx={88}
                  dy={88}
                  dz={fluidHeight}
                  ox={320}
                  oy={235}
                  colors={palette.fluid}
                  strokeWidth={0.9}
                />
              )}
              {/* Translucent cutaway glass walls */}
              <polygon
                points={pts([
                  iso(-48, 48, 24, 320, 235),
                  iso(48, 48, 24, 320, 235),
                  iso(48, 48, 128, 320, 235),
                  iso(-48, 48, 128, 320, 235),
                ])}
                fill={palette.glass}
                stroke={palette.glassEdge}
                strokeWidth="1.2"
              />
              <polygon
                points={pts([
                  iso(48, -48, 24, 320, 235),
                  iso(48, 48, 24, 320, 235),
                  iso(48, 48, 128, 320, 235),
                  iso(48, -48, 128, 320, 235),
                ])}
                fill={palette.glass}
                stroke={palette.glassEdge}
                strokeWidth="1.2"
              />
              {/* Top rim collar */}
              <polygon
                points={pts([
                  iso(-48, -48, 128, 320, 235),
                  iso(48, -48, 128, 320, 235),
                  iso(48, 48, 128, 320, 235),
                  iso(-48, 48, 128, 320, 235),
                ])}
                fill="none"
                stroke={palette.stroke}
                strokeWidth="1.6"
              />
              {/* Technical readout callout */}
              <text x="24" y="34" fill={palette.muted} fontSize="10" fontFamily="JetBrains Mono, monospace">
                FIG. 01 — TOKEN BUCKET MODEL
              </text>
              <text x="24" y="56" fill={palette.ink} fontSize="18" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                {Math.round(tokens)} / {capacity} tokens
              </text>
              <text x="616" y="34" textAnchor="end" fill={palette.muted} fontSize="10" fontFamily="JetBrains Mono, monospace">
                {Math.round(fillRatio * 100)}% FULL
              </text>
            </g>
          ) : (
            <g>
              {/* Base plate */}
              <IsoBox x={-110} y={-65} z={0} dx={220} dy={130} dz={16} ox={320} oy={245} colors={palette.base} />
              {/* Vertical stand column */}
              <IsoBox x={-10} y={-55} z={16} dx={20} dy={20} dz={150} ox={320} oy={245} colors={palette.metal} />
              {/* Horizontal arm */}
              <IsoBox x={-8} y={-40} z={142} dx={16} dy={68} dz={16} ox={320} oy={245} colors={palette.metal} />
              {/* Sliding carriage */}
              <IsoBox x={-78 + carriageOffset} y={-2} z={16} dx={156} dy={44} dz={10} ox={320} oy={245} colors={palette.metal} />
              {/* Three stepped gauge blocks */}
              {GAUGE_BLOCKS.map((blk, i) => {
                const bx = -64 + i * 48 + carriageOffset;
                const isActive = i === activeBlock;
                return (
                  <IsoBox
                    key={blk.id}
                    x={bx}
                    y={6}
                    z={26}
                    dx={32}
                    dy={28}
                    dz={blk.height}
                    ox={320}
                    oy={245}
                    colors={isActive ? palette.blockActive : palette.block}
                  />
                );
              })}
              {/* Moving vertical plunger resting exactly on active block */}
              <IsoBox
                x={-3}
                y={17}
                z={26 + displayHeight}
                dx={6}
                dy={6}
                dz={116 - displayHeight}
                ox={320}
                oy={245}
                colors={palette.accent}
              />
              {/* Dial face housing (screen-facing precision gauge) */}
              <circle cx="320" cy="86" r="34" fill={palette.dialFace} stroke={palette.stroke} strokeWidth="2.4" />
              <circle cx="320" cy="86" r="27" fill="none" stroke={palette.muted} strokeWidth="1" strokeDasharray="2 5" />
              <line
                x1="320"
                y1="86"
                x2={320 + Math.cos(dialRad) * 22}
                y2={86 + Math.sin(dialRad) * 22}
                stroke="#ef4444"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="320" cy="86" r="3.5" fill={palette.ink} />
              <text x="24" y="34" fill={palette.muted} fontSize="10" fontFamily="JetBrains Mono, monospace">
                FIG. 02 — DIAL INDICATOR
              </text>
              <text x="24" y="56" fill={palette.ink} fontSize="18" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                {GAUGE_BLOCKS[activeBlock].label}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Live Controls & Readouts */}
      {figure === 'token-bucket' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span>Refill rate</span>
                <span className="font-mono tabular-nums">{refillRate}/s</span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                value={refillRate}
                onChange={(e) => setRefillRate(Number(e.target.value))}
                className="w-full accent-neutral-900 dark:accent-white cursor-pointer"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span>Capacity</span>
                <span className="font-mono tabular-nums">{capacity}</span>
              </div>
              <input
                type="range"
                min={40}
                max={160}
                step={10}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="w-full accent-neutral-900 dark:accent-white cursor-pointer"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={`text-xs font-mono tabular-nums ${muted}`}>
              Allowed {allowedCount} · Dropped {droppedCount}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sendBurst(15)}
                className={`h-8 px-3 rounded-lg border text-xs font-medium cursor-pointer ${ghostBtn}`}
              >
                Request (15)
              </button>
              <button
                type="button"
                onClick={() => sendBurst(40)}
                className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${primaryBtn}`}
              >
                Burst (40)
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`text-xs font-mono tabular-nums ${muted}`}>
            Block {activeBlock + 1} · Reading {Math.round(displayHeight)} px travel
          </div>
          <div className="flex items-center gap-1.5">
            {GAUGE_BLOCKS.map((blk) => (
              <button
                key={blk.id}
                type="button"
                onClick={() => setActiveBlock(blk.id)}
                className={`h-8 px-3 rounded-lg border text-xs font-medium tabular-nums cursor-pointer ${
                  activeBlock === blk.id ? primaryBtn : ghostBtn
                }`}
              >
                {blk.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AnatomyStudioPanel;
