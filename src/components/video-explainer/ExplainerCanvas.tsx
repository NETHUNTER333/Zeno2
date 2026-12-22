import React, { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import type {
  ExplainerProject,
  ExplainerScene,
  ExplainerStyle,
  MapCollagePropType,
  MapWaypoint,
  ReviewComment,
} from './types';

interface ExplainerCanvasProps {
  project: ExplainerProject;
  currentTime: number;
  isPlaying: boolean;
  showCaptions: boolean;
  activeWordIndex?: number;
  comments: ReviewComment[];
  pinMode: boolean;
  selectedCommentId: string | null;
  onTogglePlay: () => void;
  onCanvasPin: (pin: { sceneId: string; sceneTitle: string; timeSec: number; xPct: number; yPct: number }) => void;
  onSelectComment: (id: string) => void;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}

const W = 1280;
const H = 720;

const generatedImageCache = new Map<string, HTMLImageElement>();
const generatedImageListeners = new Set<() => void>();

function getOrLoadGeneratedImage(url: string): HTMLImageElement | null {
  if (!url) return null;
  const cached = generatedImageCache.get(url);
  if (cached) {
    return cached.complete && cached.naturalWidth > 0 ? cached : null;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    generatedImageListeners.forEach((cb) => cb());
  };
  img.src = url;
  generatedImageCache.set(url, img);
  return null;
}

// Map Story Collage exact palette from SKILL.md
const COLLAGE_BOARD = '#EFEBE3';
const COLLAGE_INK = '#1D1C20';
const COLLAGE_SHEET = '#F1EDE4';
const COLLAGE_CREAM = '#ECE4D2';
const COLLAGE_WHITE = '#F6F4EE';
const COLLAGE_YELLOW = '#EDBD2E';

const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

// Slap arrival curve (1.12 -> 0.97 -> 1.0), never a fade
function slapScale(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  if (c <= 0) return 0.001;
  if (c < 0.55) {
    return 0.25 + (c / 0.55) * 0.87; // up to 1.12
  }
  if (c < 0.82) {
    return 1.12 - ((c - 0.55) / 0.27) * 0.15; // down to 0.97
  }
  return 0.97 + ((c - 0.82) / 0.18) * 0.03; // settle to 1.0
}

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function getActiveSceneAt(project: ExplainerProject, timeSec: number): {
  scene: ExplainerScene;
  prevScene: ExplainerScene;
  index: number;
  localTime: number;
  progress: number;
  startSec: number;
} {
  let acc = 0;
  for (let i = 0; i < project.scenes.length; i++) {
    const s = project.scenes[i];
    const dur = Math.max(1, s.durationSec);
    if (timeSec < acc + dur || i === project.scenes.length - 1) {
      const localTime = Math.max(0, Math.min(dur, timeSec - acc));
      const prevScene = project.scenes[Math.max(0, i - 1)] || s;
      return {
        scene: s,
        prevScene,
        index: i,
        localTime,
        progress: Math.min(1, localTime / dur),
        startSec: acc,
      };
    }
    acc += dur;
  }
  const fallback = project.scenes[0];
  return { scene: fallback, prevScene: fallback, index: 0, localTime: 0, progress: 0, startSec: 0 };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 3): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  family: string,
  weight = 700
): number {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawBoilRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  boilFrame: number,
  seed: number,
  fill: string,
  stroke: string
) {
  const j = (k: number) => (hash01(boilFrame * 17.3 + seed * 31.1 + k * 7.7) - 0.5) * 4.0;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + j(1), y + j(2));
  ctx.lineTo(x + w + j(3), y + j(4));
  ctx.lineTo(x + w + j(5), y + h + j(6));
  ctx.lineTo(x + j(7), y + h + j(8));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// MAP STORY COLLAGE ENGINE (Engraved Paper Atlas, Flying Camera, Cut-Outs & Ransom Type)
// ============================================================================

// Simplified public-domain Natural Earth continent polygons in (lon, lat) degrees
const CONTINENT_POLYGONS: ReadonlyArray<{
  id: string;
  label: string;
  labelLon: number;
  labelLat: number;
  points: ReadonlyArray< readonly [number, number] >;
}> = [
  {
    id: 'alaska',
    label: 'ALASKA TERRITORY',
    labelLon: -151,
    labelLat: 64,
    points: [
      [-168, 65], [-162, 71], [-141, 70], [-141, 60], [-133, 55],
      [-138, 57], [-152, 58], [-166, 54], [-161, 59], [-168, 65],
    ],
  },
  {
    id: 'north_america',
    label: 'NORTH AMERICA',
    labelLon: -102,
    labelLat: 44,
    points: [
      [-141, 70], [-115, 73], [-82, 71], [-62, 62], [-53, 47],
      [-70, 42], [-76, 35], [-81, 25], [-97, 26], [-105, 19],
      [-84, 9], [-117, 32], [-124, 48], [-133, 55], [-141, 60],
    ],
  },
  {
    id: 'south_america',
    label: 'SOUTH AMERICA',
    labelLon: -60,
    labelLat: -16,
    points: [
      [-80, 10], [-62, 11], [-35, -6], [-48, -28], [-68, -54],
      [-75, -46], [-71, -18], [-81, -4], [-80, 10],
    ],
  },
  {
    id: 'eurasia',
    label: 'RUSSIAN EMPIRE & EURASIA',
    labelLon: 55,
    labelLat: 56,
    points: [
      [-9, 38], [-5, 48], [10, 58], [28, 71], [68, 73],
      [135, 71], [178, 66], [160, 53], [142, 46], [122, 31],
      [104, 12], [78, 8], [62, 25], [48, 30], [32, 31],
      [26, 40], [12, 44], [-9, 38],
    ],
  },
  {
    id: 'africa',
    label: 'AFRICA',
    labelLon: 18,
    labelLat: 8,
    points: [
      [-17, 15], [-6, 35], [11, 37], [32, 31], [51, 12],
      [40, -11], [20, -34], [12, -17], [8, 4], [-17, 15],
    ],
  },
  {
    id: 'australia',
    label: 'AUSTRALIA',
    labelLon: 134,
    labelLat: -25,
    points: [
      [114, -22], [131, -12], [146, -16], [153, -28], [145, -38],
      [116, -34], [114, -22],
    ],
  },
];

const HISTORICAL_BORDERS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // 1867 Alaska - British North America border (141st meridian)
  [[-141, 70], [-141, 60], [-133, 55]],
  // US - British North America 49th parallel
  [[-124, 49], [-95, 49], [-75, 45]],
  // Russian Empire - Europe border
  [[24, 68], [22, 54], [28, 45]],
  // Suez Isthmus
  [[32.3, 31.3], [32.6, 29.9]],
];

function projectLonLatToScreen(
  lon: number,
  lat: number,
  camLon: number,
  camLat: number,
  camZoom: number
): { x: number; y: number } {
  const pxPerDeg = 12.5 * Math.max(0.24, Math.min(1.6, camZoom));
  let dLon = lon - camLon;
  if (dLon > 200) dLon -= 360;
  if (dLon < -200) dLon += 360;
  const dLat = lat - camLat;
  // Offset center slightly right & down so top-left title sheet never covers main action
  const cx = W * 0.56;
  const cy = H * 0.53;
  return {
    x: cx + dLon * pxPerDeg,
    y: cy - dLat * pxPerDeg * 1.15,
  };
}

function drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = COLLAGE_INK;
  ctx.fillStyle = COLLAGE_INK;
  ctx.lineWidth = 1.6;

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.22, 0);
    ctx.lineTo(0, -r * 0.18);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(-r * 0.22, 0);
    ctx.lineTo(0, -r * 0.18);
    ctx.closePath();
    ctx.fillStyle = COLLAGE_SHEET;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLLAGE_INK;
    ctx.restore();
  }

  ctx.font = '700 13px "Fraunces", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -r * 1.22);
  ctx.restore();
}

function drawHalftoneCutoutProp(
  ctx: CanvasRenderingContext2D,
  prop: MapCollagePropType | string,
  x: number,
  y: number,
  scale: number,
  boilStep: number,
  seed: number,
  tagText?: string,
  subTagText?: string
) {
  if (scale <= 0.05) return;
  const jx = (hash01(boilStep * 19.3 + seed * 11.7) - 0.5) * 3.0;
  const jy = (hash01(boilStep * 29.1 + seed * 23.3) - 0.5) * 3.0;
  const jRot = ((hash01(boilStep * 13.1 + seed * 7.9) - 0.5) * 0.8 * Math.PI) / 180;

  ctx.save();
  ctx.translate(x + jx, y + jy);
  ctx.rotate(jRot);
  ctx.scale(scale, scale);

  // Soft drop shadow + 7px white scissor-cut edge
  ctx.save();
  ctx.shadowColor = 'rgba(29, 28, 32, 0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 6;

  // Scissor-cut polygon backing
  ctx.beginPath();
  const r = 36;
  const points = 12;
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const rad = r + (i % 2 === 0 ? 4 : -2);
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = COLLAGE_WHITE;
  ctx.fill();
  ctx.restore();

  // Inner dark halftone medallion
  ctx.beginPath();
  ctx.arc(0, 0, 29, 0, Math.PI * 2);
  ctx.fillStyle = COLLAGE_CREAM;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = COLLAGE_INK;
  ctx.stroke();

  // 45-degree 5px halftone dot pattern inside cut-out
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(29, 28, 32, 0.16)';
  for (let gx = -28; gx <= 28; gx += 6) {
    for (let gy = -28; gy <= 28; gy += 6) {
      ctx.beginPath();
      ctx.arc(gx + (gy % 12 === 0 ? 2 : 0), gy, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Code-drawn vector prop figure in #1D1C20 ink & #EDBD2E yellow
  ctx.strokeStyle = COLLAGE_INK;
  ctx.fillStyle = COLLAGE_INK;
  ctx.lineWidth = 2.4;

  const p = String(prop || 'flag').toLowerCase();
  if (p.includes('money') || p.includes('coin')) {
    // Money bag / coin pouch with $
    ctx.beginPath();
    ctx.arc(0, 4, 15, 0, Math.PI * 2);
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, -11);
    ctx.lineTo(7, -11);
    ctx.lineTo(4, -5);
    ctx.lineTo(-4, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLLAGE_INK;
    ctx.font = '800 17px "Fraunces", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 5);
  } else if (p.includes('king') || p.includes('crown')) {
    // Crown + royal figure
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.lineTo(-16, -8);
    ctx.lineTo(-7, 1);
    ctx.lineTo(0, -12);
    ctx.lineTo(7, 1);
    ctx.lineTo(16, -8);
    ctx.lineTo(14, 10);
    ctx.closePath();
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fill();
    ctx.stroke();
    if (p.includes('sad')) {
      ctx.beginPath();
      ctx.arc(0, 17, 5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  } else if (p.includes('derrick')) {
    // Oil derrick tower + gusher plume
    ctx.beginPath();
    ctx.moveTo(-11, 16);
    ctx.lineTo(-3, -12);
    ctx.lineTo(3, -12);
    ctx.lineTo(11, 16);
    ctx.moveTo(-8, 4);
    ctx.lineTo(8, 4);
    ctx.moveTo(-6, -4);
    ctx.lineTo(6, -4);
    ctx.stroke();
    ctx.fillStyle = COLLAGE_INK;
    ctx.beginPath();
    ctx.arc(0, -16, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.includes('gold')) {
    // Gold pan with nuggets
    ctx.beginPath();
    ctx.ellipse(0, 6, 17, 7, 0, 0, Math.PI);
    ctx.fillStyle = COLLAGE_INK;
    ctx.fill();
    ctx.fillStyle = COLLAGE_YELLOW;
    [[-6, 3], [1, 4], [7, 2]].forEach(([nx, ny]) => {
      ctx.beginPath();
      ctx.arc(nx, ny, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  } else if (p.includes('ship')) {
    // Tall ship hull + sail
    ctx.beginPath();
    ctx.moveTo(-15, 6);
    ctx.lineTo(15, 6);
    ctx.lineTo(10, 14);
    ctx.lineTo(-10, 14);
    ctx.closePath();
    ctx.fillStyle = COLLAGE_INK;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(0, -15);
    ctx.lineTo(12, -3);
    ctx.closePath();
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fill();
    ctx.stroke();
  } else if (p.includes('quill') || p.includes('document')) {
    // Treaty scroll + quill nib
    drawRoundedRect(ctx, -12, -13, 24, 26, 3);
    ctx.fillStyle = COLLAGE_WHITE;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, -5);
    ctx.lineTo(7, -5);
    ctx.moveTo(-7, 1);
    ctx.lineTo(7, 1);
    ctx.moveTo(-7, 7);
    ctx.lineTo(3, 7);
    ctx.stroke();
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.beginPath();
    ctx.arc(6, 8, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (p.includes('clock')) {
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = COLLAGE_WHITE;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -9);
    ctx.moveTo(0, 0);
    ctx.lineTo(7, 3);
    ctx.stroke();
  } else {
    // Flag / Outpost pin
    ctx.beginPath();
    ctx.moveTo(-8, 15);
    ctx.lineTo(-8, -14);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-8, -14);
    ctx.lineTo(13, -7);
    ctx.lineTo(-8, 1);
    ctx.closePath();
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fill();
    ctx.stroke();
  }

  // Yellow Special-Elite paper tag pinned below cut-out
  if (tagText) {
    ctx.font = '700 12px "JetBrains Mono", monospace';
    const labelStr = subTagText ? `${tagText} · ${subTagText}` : tagText;
    const tw = Math.min(220, ctx.measureText(labelStr).width + 20);
    const tx = -tw / 2;
    const ty = 38;
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fillRect(tx, ty, tw, 22);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = COLLAGE_INK;
    ctx.strokeRect(tx, ty, tw, 22);
    ctx.fillStyle = COLLAGE_INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelStr, 0, ty + 11);
  }

  ctx.restore();
}

function drawRansomLetters(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  animTime: number,
  boilStep: number
) {
  const clean = String(text || '').trim().slice(0, 18);
  if (!clean) return;
  const chars = Array.from(clean);
  const tileW = chars.length > 12 ? 32 : 38;
  const tileH = chars.length > 12 ? 44 : 50;
  const gap = 5;
  const totalW = chars.length * (tileW + gap) - gap;
  const startX = centerX - totalW / 2;

  chars.forEach((ch, idx) => {
    if (ch === ' ') return;
    // Ransom letters land every 2-4 frames (~0.07s per letter)
    const charLocal = (animTime - 0.18 - idx * 0.055) / 0.24;
    if (charLocal <= 0) return;
    const scale = slapScale(Math.min(1, charLocal));
    const x = startX + idx * (tileW + gap) + tileW / 2;
    const y = centerY;
    const tilt = ((hash01(idx * 37.1 + boilStep * 3.1) - 0.5) * 9 * Math.PI) / 180;
    const jx = (hash01(boilStep * 11.3 + idx * 19.7) - 0.5) * 2.2;
    const jy = (hash01(boilStep * 17.9 + idx * 29.3) - 0.5) * 2.2;

    const styleVariant = idx % 3;
    const bg =
      styleVariant === 0 ? COLLAGE_INK : styleVariant === 1 ? COLLAGE_YELLOW : COLLAGE_WHITE;
    const fg = styleVariant === 0 ? COLLAGE_WHITE : COLLAGE_INK;

    ctx.save();
    ctx.translate(x + jx, y + jy);
    ctx.rotate(tilt);
    ctx.scale(scale, scale);

    // Scissor white outer trim
    ctx.fillStyle = COLLAGE_WHITE;
    ctx.fillRect(-tileW / 2 - 3, -tileH / 2 - 3, tileW + 6, tileH + 6);

    ctx.fillStyle = bg;
    ctx.fillRect(-tileW / 2, -tileH / 2, tileW, tileH);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = COLLAGE_INK;
    ctx.strokeRect(-tileW / 2, -tileH / 2, tileW, tileH);

    ctx.fillStyle = fg;
    ctx.font =
      idx % 2 === 0
        ? `800 ${Math.round(tileH * 0.62)}px "Outfit", "Plus Jakarta Sans", sans-serif`
        : `700 ${Math.round(tileH * 0.6)}px "Fraunces", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, 2);
    ctx.restore();
  });
}

function drawMarkerArrowAndTag(
  ctx: CanvasRenderingContext2D,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  revealProgress: number,
  boilStep: number,
  isDashedArc: boolean,
  tagLabel?: string
) {
  const rev = Math.max(0, Math.min(1, revealProgress));
  if (rev <= 0.02) return;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) return;

  // Control point arched perpendicular to segment
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2 - Math.min(130, dist * 0.26);

  ctx.save();
  ctx.strokeStyle = COLLAGE_INK;
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isDashedArc) {
    ctx.setLineDash([12, 9]);
  }

  const steps = Math.max(8, Math.floor(28 * rev));
  ctx.beginPath();
  for (let s = 0; s <= steps; s++) {
    const t = (s / 28);
    const u = 1 - t;
    const jitter = (hash01((boilStep % 3) * 41.2 + s * 13.7) - 0.5) * 2.4;
    const x = u * u * p1.x + 2 * u * t * midX + t * t * p2.x + jitter;
    const y = u * u * p1.y + 2 * u * t * midY + t * t * p2.y + jitter;
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Arrowhead at current tip
  if (rev > 0.25) {
    const tTip = rev;
    const tPrev = Math.max(0, rev - 0.08);
    const pt = (t: number) => {
      const u = 1 - t;
      return {
        x: u * u * p1.x + 2 * u * t * midX + t * t * p2.x,
        y: u * u * p1.y + 2 * u * t * midY + t * t * p2.y,
      };
    };
    const tip = pt(tTip);
    const prev = pt(tPrev);
    const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - Math.cos(angle - 0.45) * 16, tip.y - Math.sin(angle - 0.45) * 16);
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - Math.cos(angle + 0.45) * 16, tip.y - Math.sin(angle + 0.45) * 16);
    ctx.stroke();
  }

  // Distance or cause tag at arc apex
  if (tagLabel && rev > 0.45) {
    const apexX = 0.25 * p1.x + 0.5 * midX + 0.25 * p2.x;
    const apexY = 0.25 * p1.y + 0.5 * midY + 0.25 * p2.y - 10;
    ctx.font = '700 13px "JetBrains Mono", monospace';
    const tw = ctx.measureText(tagLabel).width + 22;
    ctx.save();
    ctx.translate(apexX, apexY);
    ctx.rotate(-0.04);
    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fillRect(-tw / 2, -13, tw, 26);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLLAGE_INK;
    ctx.strokeRect(-tw / 2, -13, tw, 26);
    ctx.fillStyle = COLLAGE_INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagLabel, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

function drawConsequenceInkX(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  boilStep: number,
  seed: number
) {
  if (scale <= 0.05) return;
  const j = (k: number) => (hash01(boilStep * 23.1 + seed * 17.5 + k * 9.1) - 0.5) * 3.0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Yellow highlight circle behind X
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(237, 189, 46, 0.88)';
  ctx.fill();

  ctx.strokeStyle = COLLAGE_INK;
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-20 + j(1), -20 + j(2));
  ctx.lineTo(20 + j(3), 20 + j(4));
  ctx.moveTo(20 + j(5), -20 + j(6));
  ctx.lineTo(-20 + j(7), 20 + j(8));
  ctx.stroke();
  ctx.restore();
}

function renderMapStoryCollageFrame(
  ctx: CanvasRenderingContext2D,
  project: ExplainerProject,
  currentTime: number,
  isPlaying: boolean,
  showCaptions: boolean,
  activeWordIndex?: number
) {
  const { scene, prevScene, index, localTime, progress } = getActiveSceneAt(project, currentTime);
  const animTime = !isPlaying && localTime < 0.08 ? 1.35 : localTime;
  // Animate on twos (~12-15 Hz boil)
  const boilStep = Math.floor((isPlaying ? currentTime : 1.2) * 12);

  const curMeta = scene.mapMeta || {
    figLabel: `FIG. ${String(index + 1).padStart(2, '0')}`,
    regionName: scene.title.toUpperCase().slice(0, 28),
    periodLabel: scene.kicker,
    cameraLon: -135,
    cameraLat: 57,
    cameraZoom: 0.72,
    ransomHeadline: `FIG. ${index + 1}`,
    markerNote: scene.subtitle || '',
    waypoints: [],
  };
  const prevMeta = prevScene.mapMeta || curMeta;

  // Keyframed flying camera with midpoint zoom-out on long pans
  const camT = isPlaying ? easeOutCubic(Math.min(1, animTime / 0.75)) : 1;
  const camLon = prevMeta.cameraLon + (curMeta.cameraLon - prevMeta.cameraLon) * camT;
  const camLat = prevMeta.cameraLat + (curMeta.cameraLat - prevMeta.cameraLat) * camT;
  const panDist = Math.hypot(curMeta.cameraLon - prevMeta.cameraLon, curMeta.cameraLat - prevMeta.cameraLat);
  const midDip = panDist > 35 ? Math.sin(camT * Math.PI) * 0.18 : 0;
  const camZoom = Math.max(
    0.24,
    prevMeta.cameraZoom + (curMeta.cameraZoom - prevMeta.cameraZoom) * camT - midDip
  );

  // 1. Engraved Paper Board Background (#EFEBE3) — NEVER dark background in Map Story Collage
  ctx.fillStyle = COLLAGE_BOARD;
  ctx.fillRect(0, 0, W, H);

  // Sea wavy engraving lines every 22px across the board
  ctx.save();
  ctx.strokeStyle = 'rgba(29, 28, 32, 0.11)';
  ctx.lineWidth = 1.1;
  for (let sy = 14; sy < H; sy += 22) {
    ctx.beginPath();
    for (let sx = 0; sx <= W; sx += 24) {
      const waveY = sy + Math.sin(sx * 0.045 + sy * 0.1) * 2.2;
      if (sx === 0) ctx.moveTo(sx, waveY);
      else ctx.lineTo(sx, waveY);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Dotted 10-degree graticule (lon/lat grid)
  ctx.save();
  ctx.strokeStyle = 'rgba(29, 28, 32, 0.22)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 6]);
  for (let lon = -180; lon <= 180; lon += 20) {
    const pTop = projectLonLatToScreen(lon, 78, camLon, camLat, camZoom);
    const pBot = projectLonLatToScreen(lon, -68, camLon, camLat, camZoom);
    if (pTop.x >= -60 && pTop.x <= W + 60) {
      ctx.beginPath();
      ctx.moveTo(pTop.x, Math.max(0, pTop.y));
      ctx.lineTo(pBot.x, Math.min(H, pBot.y));
      ctx.stroke();
    }
  }
  for (let lat = -60; lat <= 70; lat += 15) {
    const pLeft = projectLonLatToScreen(-180, lat, camLon, camLat, camZoom);
    const pRight = projectLonLatToScreen(180, lat, camLon, camLat, camZoom);
    if (pLeft.y >= -40 && pLeft.y <= H + 40) {
      ctx.beginPath();
      ctx.moveTo(0, pLeft.y);
      ctx.lineTo(W, pRight.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();

  // 2. Engraved Landmasses: 4 coast-parallel sea lines, 22px land hatch, 13px featured cross-hatch + yellow sweep, 6px ink coasts
  const isAlaskaFocused =
    /alaska|sitka|seward|bering|yukon|russian america|klondike|prudhoe/i.test(
      `${project.title} ${scene.title} ${curMeta.regionName}`
    );

  CONTINENT_POLYGONS.forEach((poly) => {
    const screenPts = poly.points.map(([ln, lt]) =>
      projectLonLatToScreen(ln, lt, camLon, camLat, camZoom)
    );
    const isFeaturedPoly =
      (isAlaskaFocused && poly.id === 'alaska') ||
      (!isAlaskaFocused &&
        poly.points.some(
          ([ln, lt]) => Math.hypot(ln - curMeta.cameraLon, lt - curMeta.cameraLat) < 28
        ));

    const tracePoly = () => {
      ctx.beginPath();
      screenPts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
    };

    // 4 coast-parallel sea ripple lines (8 / 15 / 22 / 30 px outside coast)
    [26, 19, 13, 7].forEach((expandPx, ri) => {
      ctx.save();
      tracePoly();
      ctx.lineJoin = 'round';
      ctx.lineWidth = expandPx * 2;
      ctx.strokeStyle = COLLAGE_BOARD;
      ctx.stroke();
      ctx.lineWidth = expandPx * 2 + 1.4;
      ctx.strokeStyle = `rgba(29, 28, 32, ${0.12 + ri * 0.05})`;
      ctx.stroke();
      ctx.restore();
    });

    // Land fill (#F1EDE4 beige sheet)
    ctx.save();
    tracePoly();
    ctx.fillStyle = COLLAGE_SHEET;
    ctx.fill();

    // Clip inside landmass for hatching and yellow south-to-north sweep
    ctx.clip();

    // South-to-north yellow paint sweep on featured region (#EDBD2E at 90%)
    if (isFeaturedPoly) {
      const ys = screenPts.map((p) => p.y);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const sweepRatio = isPlaying ? easeOutCubic(Math.min(1, animTime / 0.85)) : 1;
      const sweepTopY = maxY - (maxY - minY) * sweepRatio;
      ctx.fillStyle = 'rgba(237, 189, 46, 0.86)';
      ctx.fillRect(0, sweepTopY, W, maxY - sweepTopY + 20);
    }

    // Land hatch every 22px (or 13px cross-hatch for featured region)
    const stepPx = isFeaturedPoly ? 13 : 22;
    ctx.strokeStyle = 'rgba(29, 28, 32, 0.17)';
    ctx.lineWidth = 1;
    for (let d = -H; d < W + H; d += stepPx) {
      ctx.beginPath();
      ctx.moveTo(d, 0);
      ctx.lineTo(d - H, H);
      ctx.stroke();
      if (isFeaturedPoly) {
        ctx.beginPath();
        ctx.moveTo(d - H, 0);
        ctx.lineTo(d, H);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 5.5px engraved ink coastline (#1D1C20)
    ctx.save();
    tracePoly();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5.2;
    ctx.strokeStyle = COLLAGE_INK;
    ctx.stroke();
    ctx.restore();

    // Engraved Caslon spaced-capital territory label
    const lblPos = projectLonLatToScreen(poly.labelLon, poly.labelLat, camLon, camLat, camZoom);
    if (lblPos.x > 120 && lblPos.x < W - 120 && lblPos.y > 90 && lblPos.y < H - 100) {
      ctx.save();
      ctx.fillStyle = 'rgba(29, 28, 32, 0.55)';
      ctx.font = '700 13px "Fraunces", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(poly.label, lblPos.x, lblPos.y);
      ctx.restore();
    }
  });

  // Dashed historical borders
  ctx.save();
  ctx.strokeStyle = COLLAGE_INK;
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  HISTORICAL_BORDERS.forEach((bLine) => {
    ctx.beginPath();
    bLine.forEach(([ln, lt], bi) => {
      const pt = projectLonLatToScreen(ln, lt, camLon, camLat, camZoom);
      if (bi === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.restore();

  // Italic engraved sea labels
  const seaLabels: ReadonlyArray<readonly [string, number, number]> = [
    ['NORTH PACIFIC OCEAN', -155, 42],
    ['ATLANTIC OCEAN', -38, 28],
    ['ARCTIC SEA', -150, 74],
    ['INDIAN OCEAN', 72, -14],
  ];
  ctx.save();
  ctx.fillStyle = 'rgba(29, 28, 32, 0.44)';
  ctx.font = 'italic 600 14px "Fraunces", Georgia, serif';
  ctx.textAlign = 'center';
  seaLabels.forEach(([txt, ln, lt]) => {
    const pos = projectLonLatToScreen(ln, lt, camLon, camLat, camZoom);
    if (pos.x > 100 && pos.x < W - 100 && pos.y > 80 && pos.y < H - 90) {
      ctx.fillText(txt, pos.x, pos.y);
    }
  });
  ctx.restore();

  // Compass rose in top-right corner of the map
  drawCompassRose(ctx, W - 78, 92, 28);

  // 3. Project Waypoints, Marker Ink Arrows/Arcs, Consequence X Marks, and Halftone Cut-Out Figures
  const waypoints: MapWaypoint[] =
    curMeta.waypoints && curMeta.waypoints.length > 0
      ? curMeta.waypoints
      : [
          {
            name: curMeta.regionName,
            lon: curMeta.cameraLon,
            lat: curMeta.cameraLat,
            year: curMeta.periodLabel,
            prop: 'flag',
          },
        ];

  const projectedWps = waypoints.map((wp, wi) => {
    const raw = projectLonLatToScreen(wp.lon, wp.lat, camLon, camLat, camZoom);
    // Keep pinned pieces in the right/center action zone so the top-left title sheet never overlaps them
    const clampedX = Math.max(460, Math.min(W - 110, raw.x + (wi === 1 && Math.abs(raw.x - 580) < 60 ? 130 : 0)));
    const clampedY = Math.max(150, Math.min(H - 165, raw.y + (wi % 2 === 1 ? 26 : -14)));
    return { wp, x: clampedX, y: clampedY };
  });

  // Draw marker ink spline / dashed great-circle arc between waypoints
  if (projectedWps.length >= 2) {
    for (let i = 0; i < projectedWps.length - 1; i++) {
      const arrowReveal = isPlaying ? Math.max(0, Math.min(1, (animTime - 0.22 - i * 0.2) / 0.55)) : 1;
      drawMarkerArrowAndTag(
        ctx,
        projectedWps[i],
        projectedWps[i + 1],
        arrowReveal,
        boilStep,
        scene.visualType === 'map-arc',
        i === 0 ? curMeta.distanceTag : undefined
      );
    }
  }

  // Draw pinned consequence X marks and halftone cut-out props with slap arrival
  projectedWps.forEach(({ wp, x, y }, wi) => {
    const pieceScale = isPlaying
      ? slapScale(Math.max(0, Math.min(1, (animTime - 0.14 - wi * 0.18) / 0.36)))
      : 1;
    if (wp.isConsequenceX || scene.visualType === 'map-consequences') {
      drawConsequenceInkX(ctx, x, y - 48, pieceScale, boilStep, wi + 10);
    }
    drawHalftoneCutoutProp(
      ctx,
      wp.prop || 'flag',
      x,
      y,
      pieceScale,
      boilStep,
      wi + 1,
      wp.name,
      wp.year || wp.tag
    );
  });

  // Newspaper clipping card on "map-reaction" beats
  if (scene.visualType === 'map-reaction' && scene.quote) {
    const clipScale = isPlaying ? slapScale(Math.min(1, (animTime - 0.25) / 0.38)) : 1;
    ctx.save();
    ctx.translate(W * 0.67, H * 0.44);
    ctx.rotate(0.025);
    ctx.scale(clipScale, clipScale);
    const cw = 490;
    const ch = 175;
    ctx.fillStyle = 'rgba(29, 28, 32, 0.22)';
    ctx.fillRect(-cw / 2 + 6, -ch / 2 + 8, cw, ch);
    drawBoilRect(ctx, -cw / 2, -ch / 2, cw, ch, boilStep, 88, COLLAGE_WHITE, COLLAGE_INK);

    ctx.fillStyle = COLLAGE_YELLOW;
    ctx.fillRect(-cw / 2 + 18, -ch / 2 + 16, 178, 22);
    ctx.fillStyle = COLLAGE_INK;
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(scene.quote.author.toUpperCase().slice(0, 24), -cw / 2 + 24, -ch / 2 + 31);

    ctx.font = 'italic 600 19px "Fraunces", Georgia, serif';
    const qLines = wrapLines(ctx, `“${scene.quote.text}”`, cw - 44, 3);
    qLines.forEach((ln, li) => {
      ctx.fillText(ln, -cw / 2 + 22, -ch / 2 + 68 + li * 27);
    });
    ctx.restore();
  }

  // 4. Top-Left Beige Title Sheet (FIG. 01 tag, Caslon headline typed 1 letter/frame, yellow highlighter, marker note)
  const sheetX = 42;
  const sheetY = 36;
  const sheetW = 415;
  const sheetH = curMeta.markerNote ? 210 : 178;
  const sheetScale = isPlaying ? slapScale(Math.min(1, animTime / 0.28)) : 1;

  ctx.save();
  ctx.translate(sheetX + sheetW / 2, sheetY + sheetH / 2);
  ctx.scale(sheetScale, sheetScale);
  ctx.translate(-(sheetX + sheetW / 2), -(sheetY + sheetH / 2));

  // Paper drop shadow
  ctx.fillStyle = 'rgba(29, 28, 32, 0.2)';
  ctx.fillRect(sheetX + 6, sheetY + 7, sheetW, sheetH);

  drawBoilRect(ctx, sheetX, sheetY, sheetW, sheetH, boilStep, 101, COLLAGE_SHEET, COLLAGE_INK);

  // Yellow FIG tag top-left
  const figTag = `${curMeta.figLabel} · ${curMeta.periodLabel || curMeta.regionName}`.slice(0, 32);
  ctx.font = '700 13px "JetBrains Mono", monospace';
  const figW = Math.min(sheetW - 36, ctx.measureText(figTag).width + 22);
  ctx.fillStyle = COLLAGE_YELLOW;
  ctx.fillRect(sheetX + 18, sheetY + 16, figW, 25);
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLLAGE_INK;
  ctx.strokeRect(sheetX + 18, sheetY + 16, figW, 25);
  ctx.fillStyle = COLLAGE_INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(figTag, sheetX + 28, sheetY + 28.5);

  // Caslon headline typed 1 letter/frame with yellow highlighter bar under first line
  ctx.font = '700 26px "Fraunces", Georgia, serif';
  ctx.textBaseline = 'alphabetic';
  const titleLines = wrapLines(ctx, scene.title, sheetW - 38, 2);
  const firstLineW = Math.min(sheetW - 44, ctx.measureText(titleLines[0] || '').width);
  const hlRatio = isPlaying ? easeOutCubic(Math.min(1, animTime / 0.55)) : 1;
  ctx.fillStyle = 'rgba(237, 189, 46, 0.72)';
  ctx.fillRect(sheetX + 18, sheetY + 66, firstLineW * hlRatio, 13);

  ctx.fillStyle = COLLAGE_INK;
  titleLines.forEach((ln, li) => {
    const typedChars = isPlaying
      ? Math.max(1, Math.floor((animTime - li * 0.18) * 38))
      : ln.length;
    ctx.fillText(ln.slice(0, typedChars), sheetX + 18, sheetY + 75 + li * 31);
  });

  // Marker note in handwritten style at bottom of sheet
  if (curMeta.markerNote) {
    ctx.fillStyle = '#3f3d46';
    ctx.font = 'italic 700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`✎ ${curMeta.markerNote.slice(0, 40)}`, sheetX + 18, sheetY + sheetH - 20);
  }
  ctx.restore();

  // 5. Ransom-Note Letters for the Big True Number / Year / Payoff
  if (curMeta.ransomHeadline) {
    drawRansomLetters(
      ctx,
      curMeta.ransomHeadline,
      W * 0.68,
      H - 168,
      animTime,
      boilStep
    );
  }

  // 6. Paper Tape Captions Bar (when showCaptions is enabled)
  if (showCaptions && scene.narration) {
    const words = scene.narration.split(/\s+/).filter(Boolean);
    const activeIdx =
      typeof activeWordIndex === 'number' && activeWordIndex >= 0
        ? Math.min(words.length - 1, activeWordIndex)
        : Math.min(words.length - 1, Math.floor(progress * words.length));
    const windowSize = 9;
    const chunkStart = Math.floor(activeIdx / windowSize) * windowSize;
    const visibleWords = words.slice(chunkStart, chunkStart + windowSize);

    ctx.save();
    ctx.font = '700 21px "Plus Jakarta Sans", system-ui, sans-serif';
    const fullStr = visibleWords.join(' ');
    const barW = Math.min(W - 160, ctx.measureText(fullStr).width + 48);
    const barH = 48;
    const barX = (W - barW) / 2;
    const barY = H - 84;

    ctx.fillStyle = 'rgba(29, 28, 32, 0.22)';
    ctx.fillRect(barX + 4, barY + 5, barW, barH);
    drawBoilRect(ctx, barX, barY, barW, barH, boilStep, 202, COLLAGE_INK, COLLAGE_INK);

    let cursorX = barX + 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    visibleWords.forEach((word, wi) => {
      const globalWordIdx = chunkStart + wi;
      const isCurrent = globalWordIdx === activeIdx;
      const isSpoken = globalWordIdx < activeIdx;
      ctx.fillStyle = isCurrent
        ? COLLAGE_YELLOW
        : isSpoken
        ? COLLAGE_WHITE
        : 'rgba(246, 244, 238, 0.55)';
      ctx.fillText(word, cursorX, barY + barH / 2);
      cursorX += ctx.measureText(`${word} `).width;
    });
    ctx.restore();
  }

  // 7. Engraved Frame Border & Bottom Ink Progress Bar
  ctx.save();
  ctx.strokeStyle = COLLAGE_INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = 'rgba(29, 28, 32, 0.16)';
  ctx.fillRect(14, H - 20, W - 28, 6);
  ctx.fillStyle = COLLAGE_YELLOW;
  ctx.fillRect(14, H - 20, (W - 28) * progress, 6);
  ctx.restore();
}

function drawIllustratedNarrator(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  boilFrame: number,
  accent: string,
  isPlaying: boolean
) {
  const j = (k: number) => (hash01(boilFrame * 13.7 + k * 5.3) - 0.5) * 2.2;
  const bob = isPlaying ? Math.sin(t * 3.8) * 3.5 : 0;
  const mouthOpen = isPlaying ? Math.abs(Math.sin(t * 11)) * 6.5 + 2 : 2.5;

  ctx.save();
  ctx.translate(x + j(1), y + bob + j(2));

  ctx.beginPath();
  ctx.ellipse(0, 74, 44, 30, 0, Math.PI, 0);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#1f2937';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 12, 33, 0, Math.PI * 2);
  ctx.fillStyle = '#fde6c4';
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(-2, 4, 34, Math.PI * 1.05, Math.PI * 1.98);
  ctx.fillStyle = '#292524';
  ctx.fill();

  const blink = isPlaying && t % 3.6 > 3.45;
  ctx.fillStyle = '#1f2937';
  [-11, 11].forEach((ex) => {
    if (blink) {
      ctx.beginPath();
      ctx.moveTo(ex - 5, 11);
      ctx.lineTo(ex + 5, 11);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(ex, 11, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  ctx.fillStyle = 'rgba(244, 114, 182, 0.34)';
  ctx.beginPath(); ctx.arc(-18, 19, 6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(18, 19, 6, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#be123c';
  ctx.beginPath();
  ctx.ellipse(0, 24, 6, mouthOpen * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function draw3DStudioBackdrop(ctx: CanvasRenderingContext2D, t: number, sceneIdx: number, accent: string) {
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.36, 40, W * 0.5, H * 0.5, W * 0.78);
  bg.addColorStop(0, '#131b2e');
  bg.addColorStop(0.55, '#090d18');
  bg.addColorStop(1, '#04060c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.65, H * 0.35, 10, W * 0.65, H * 0.35, 420);
  glow.addColorStop(0, `${accent}30`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const horizonY = H * 0.64;
  const camX = Math.sin(t * 0.45 + sceneIdx * 1.1) * 90;
  ctx.save();
  ctx.strokeStyle = `${accent}26`;
  ctx.lineWidth = 1.2;

  for (let i = -10; i <= 10; i++) {
    const topX = W * 0.5 + i * 38 + camX * 0.22;
    const botX = W * 0.5 + i * 175 + camX;
    ctx.beginPath();
    ctx.moveTo(topX, horizonY);
    ctx.lineTo(botX, H + 40);
    ctx.stroke();
  }
  const scroll = (t * 0.55) % 1;
  for (let r = 0; r < 10; r++) {
    const p = (r + scroll) / 10;
    const y = horizonY + Math.pow(p, 1.9) * (H - horizonY + 20);
    ctx.globalAlpha = 0.08 + p * 0.32;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();
}

function draw3DOrbitCenterpiece(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, accent: string, labels: string[]) {
  ctx.save();
  const radiusX = 225;
  const radiusY = 72;

  for (let r = 0; r < 2; r++) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, radiusX * (1 - r * 0.24), radiusY * (1 - r * 0.24), r === 0 ? -0.16 : 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = r === 0 ? `${accent}66` : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  const coreGrad = ctx.createRadialGradient(cx - 22, cy - 24, 8, cx, cy, 64);
  coreGrad.addColorStop(0, '#ffffff');
  coreGrad.addColorStop(0.32, accent);
  coreGrad.addColorStop(1, '#0f172a');
  ctx.beginPath();
  ctx.arc(cx, cy, 56 + Math.sin(t * 2.5) * 2.5, 0, Math.PI * 2);
  ctx.fillStyle = coreGrad;
  ctx.fill();

  const count = Math.max(3, labels.length);
  const nodes = Array.from({ length: count }, (_, i) => {
    const angle = t * 0.65 + (i / count) * Math.PI * 2;
    const z = Math.sin(angle);
    const scale = 0.78 + (z + 1) * 0.16;
    return {
      x: cx + Math.cos(angle) * radiusX,
      y: cy + Math.sin(angle) * radiusY - 10,
      z,
      scale,
      label: labels[i % labels.length] || `Node ${i + 1}`,
    };
  }).sort((a, b) => a.z - b.z);

  for (const n of nodes) {
    const cw = 170 * n.scale;
    const ch = 48 * n.scale;
    ctx.save();
    ctx.globalAlpha = 0.56 + (n.z + 1) * 0.22;
    drawRoundedRect(ctx, n.x - cw / 2, n.y - ch / 2, cw, ch, 12 * n.scale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    const fs = fitFontSize(ctx, n.label, cw - 20, Math.round(15 * n.scale), 11, '"Plus Jakarta Sans", system-ui, sans-serif', 600);
    ctx.font = `600 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(n.label, n.x, n.y);
    ctx.restore();
  }

  ctx.restore();
}

function drawCrosshatchRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spacing = 9,
  doubleCross = false,
  alpha = 0.28
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = `rgba(18, 13, 10, ${alpha})`;
  ctx.lineWidth = 1.6;
  for (let d = -h; d < w + h; d += spacing) {
    ctx.beginPath();
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
    ctx.stroke();
    if (doubleCross) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d + h * 0.7, y + h);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCelDockWorker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  boilFrame: number,
  bracing = true
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  const j = (s: number) => (hash01(boilFrame * 13.7 + s * 19.3) - 0.5) * 2.2;

  // Soot-smudged wool coat torso
  ctx.beginPath();
  ctx.moveTo(-64 + j(1), 130);
  ctx.lineTo(-52 + j(2), 16);
  ctx.lineTo(54 + j(3), 18);
  ctx.lineTo(68 + j(4), 130);
  ctx.closePath();
  ctx.fillStyle = '#382B24';
  ctx.fill();
  drawCrosshatchRect(ctx, -64, 16, 132, 114, 10, true, 0.35);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = '#110D0A';
  ctx.stroke();

  // Bright red neckerchief (#D92B2B) flapping in wind
  ctx.beginPath();
  ctx.moveTo(-26, 18);
  ctx.lineTo(28, 18);
  ctx.lineTo(64 + j(5), 42);
  ctx.lineTo(22, 54);
  ctx.lineTo(-18, 40);
  ctx.closePath();
  ctx.fillStyle = '#D92B2B';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#110D0A';
  ctx.stroke();

  // Angular expressive head & jaw
  ctx.beginPath();
  ctx.moveTo(-24, -42);
  ctx.lineTo(26, -42);
  ctx.lineTo(30, 6);
  ctx.lineTo(0, 22);
  ctx.lineTo(-28, 6);
  ctx.closePath();
  ctx.fillStyle = '#E8B088';
  ctx.fill();
  drawCrosshatchRect(ctx, -28, -10, 24, 30, 7, false, 0.25);
  ctx.lineWidth = 4.2;
  ctx.strokeStyle = '#110D0A';
  ctx.stroke();

  // Weathered flat cap
  ctx.beginPath();
  ctx.moveTo(-36, -36);
  ctx.quadraticCurveTo(-4, -68, 34, -40);
  ctx.lineTo(44, -34);
  ctx.lineTo(-36, -36);
  ctx.closePath();
  ctx.fillStyle = '#2B221D';
  ctx.fill();
  ctx.lineWidth = 4.2;
  ctx.strokeStyle = '#110D0A';
  ctx.stroke();

  // Wide-eyed expression staring up
  [-11, 12].forEach((ex) => {
    ctx.beginPath();
    ctx.ellipse(ex, -16, 7.5, 9, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF9F0';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#110D0A';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ex + 1.5, -19, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#110D0A';
    ctx.fill();
  });

  // Bracing arms raised if bracing
  if (bracing) {
    ctx.beginPath();
    ctx.moveTo(-50, 44);
    ctx.lineTo(-86, -8 + j(6));
    ctx.moveTo(52, 44);
    ctx.lineTo(88, -12 + j(7));
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#110D0A';
    ctx.stroke();
  }
  ctx.restore();
}

function renderBurnedInPopCaptions(
  ctx: CanvasRenderingContext2D,
  narration: string,
  progress: number,
  localTime: number,
  activeWordIndex?: number
) {
  const words = String(narration || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const activeIdx =
    typeof activeWordIndex === 'number' && activeWordIndex >= 0
      ? Math.min(words.length - 1, activeWordIndex)
      : Math.min(words.length - 1, Math.floor(progress * words.length));

  // 1-3 words at a time as specified in the FFmpeg .ass caption spec
  const chunkSize = 3;
  const chunkIndex = Math.floor(activeIdx / chunkSize);
  const chunkStart = chunkIndex * chunkSize;
  const chunkWords = words.slice(chunkStart, chunkStart + chunkSize);
  const text = chunkWords.join(' ').toUpperCase();

  // Pop-in 100% -> 110% -> 100% in 0.1s at the start of each chunk
  const wordsPerSec = Math.max(1.8, words.length / 4);
  const estChunkDuration = chunkSize / wordsPerSec;
  const chunkElapsed = Math.max(0, (localTime % estChunkDuration));
  let popScale = 1.0;
  if (chunkElapsed < 0.05) {
    popScale = 1.0 + (chunkElapsed / 0.05) * 0.1;
  } else if (chunkElapsed < 0.11) {
    popScale = 1.1 - ((chunkElapsed - 0.05) / 0.06) * 0.1;
  }

  const centerY = H * 0.72; // Centered at ~70% of screen height

  ctx.save();
  ctx.translate(W / 2, centerY);
  ctx.scale(popScale, popScale);
  ctx.font = '900 44px "Plus Jakarta Sans", "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // Thick black stroke + drop shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.lineWidth = 11;
  ctx.strokeStyle = '#0B0908';
  ctx.strokeText(text, 0, 0);

  // Yellow #FFD60A fill
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#FFD60A';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function renderCelStoryFrame(
  ctx: CanvasRenderingContext2D,
  project: ExplainerProject,
  currentTime: number,
  isPlaying: boolean,
  showCaptions: boolean,
  activeWordIndex?: number
) {
  const { scene, index, localTime, progress } = getActiveSceneAt(project, currentTime);
  const boilFrame = Math.floor((isPlaying ? currentTime : 1) * 8);
  const cel = scene.celMeta;
  const move = cel?.cameraMove || (index === 0 || index === 4 ? 'crash-zoom' : index % 2 === 1 ? 'slow-push-in' : 'static');
  const motif =
    cel?.motif ||
    ([
      'wave-brace',
      'tank-wide',
      'paint-leak',
      'rivet-groan',
      'tank-burst',
      'firehouse-tracks',
      'rescuers-lantern',
      'suit-blame',
      'courtroom-gavel',
      'golden-street',
    ] as const)[index % 10];

  ctx.clearRect(0, 0, W, H);

  // 1. Flat painted background with warm dusty gradient (peach -> ochre -> burnt orange)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
  skyGrad.addColorStop(0, '#B54B24');
  skyGrad.addColorStop(0.48, '#D98A3C');
  skyGrad.addColorStop(1, '#F3C69F');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, H);

  // One strong warm light source (golden sun / rim glow)
  const sunGrad = ctx.createRadialGradient(W * 0.76, H * 0.24, 14, W * 0.76, H * 0.24, 390);
  sunGrad.addColorStop(0, 'rgba(255, 224, 130, 0.92)');
  sunGrad.addColorStop(0.45, 'rgba(243, 172, 88, 0.35)');
  sunGrad.addColorStop(1, 'rgba(181, 75, 36, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle paper/cel film grain & crosshatch vignette
  drawCrosshatchRect(ctx, 0, 0, W, 90, 14, false, 0.14);

  // 2. Apply Camera Move transform (crash-zoom, slow-push-in, quick-pan, slow-pull-back, static)
  ctx.save();
  let camScale = 1.0;
  let camPanX = 0;
  let camPanY = 0;

  if (move === 'crash-zoom') {
    const spike = easeOutCubic(Math.min(1, localTime / 0.48));
    camScale = 1.0 + spike * 0.32;
    if (localTime < 0.45 && isPlaying) {
      camPanX = (hash01(localTime * 91) - 0.5) * 14;
      camPanY = (hash01(localTime * 53) - 0.5) * 14;
    }
  } else if (move === 'slow-push-in') {
    camScale = 1.0 + progress * 0.16;
  } else if (move === 'slow-pull-back') {
    camScale = 1.18 - progress * 0.18;
  } else if (move === 'quick-pan') {
    camScale = 1.08;
    camPanX = (0.5 - progress) * 110;
  }

  ctx.translate(W / 2 + camPanX, H / 2 + camPanY);
  ctx.scale(camScale, camScale);
  ctx.translate(-W / 2, -H / 2);

  // 3. Draw 2D Cel Animation Scene Motif with bold uneven black ink outlines (#110D0A)
  const ink = '#110D0A';

  if (motif === 'wave-brace') {
    // Narrow Boston brick street buildings left & right
    ctx.fillStyle = '#7A311B';
    ctx.fillRect(40, 60, 230, H - 60);
    ctx.fillRect(W - 270, 60, 230, H - 60);
    drawCrosshatchRect(ctx, 40, 60, 230, H - 60, 11, true, 0.32);
    drawCrosshatchRect(ctx, W - 270, 60, 230, H - 60, 11, true, 0.32);
    ctx.lineWidth = 5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(40, 60, 230, H - 60);
    ctx.strokeRect(W - 270, 60, 230, H - 60);

    // Towering 25-foot glossy brown molasses wave roaring down the street
    const waveSurge = Math.sin(localTime * 3.5) * 8;
    ctx.beginPath();
    ctx.moveTo(220, H);
    ctx.lineTo(220, 175 + waveSurge);
    ctx.bezierCurveTo(380, 75, 580, 95, 680, 165 - waveSurge);
    ctx.bezierCurveTo(790, 90, 960, 120, W - 210, 195 + waveSurge);
    ctx.lineTo(W - 210, H);
    ctx.closePath();
    const molGrad = ctx.createLinearGradient(0, 110, 0, H);
    molGrad.addColorStop(0, '#5A2B18');
    molGrad.addColorStop(0.45, '#36180C');
    molGrad.addColorStop(1, '#1E0C06');
    ctx.fillStyle = molGrad;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Warm golden rim-light specular crests on the molasses wave
    ctx.strokeStyle = '#FFD60A';
    ctx.lineWidth = 4.5;
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      const wx = 310 + c * 175;
      const wy = 195 + (c % 2) * 45 + waveSurge * 0.5;
      ctx.arc(wx, wy, 48, Math.PI * 1.08, Math.PI * 1.88);
      ctx.stroke();
    }

    // Foreground dock worker with red neckerchief bracing
    drawCelDockWorker(ctx, W * 0.5, H - 155, 1.18, boilFrame, true);
  } else if (motif === 'tank-wide') {
    // Boston Harbor pier silhouette & brick tenements
    ctx.fillStyle = '#2B1B14';
    ctx.fillRect(0, H - 150, W, 150);

    // Brick tenements on left
    ctx.fillStyle = '#8C3B23';
    ctx.fillRect(90, 250, 290, 320);
    drawCrosshatchRect(ctx, 90, 250, 290, 320, 12, false, 0.35);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(90, 250, 290, 320);

    // Giant 50-foot riveted steel molasses tank looming over North End
    const tx = 470;
    const ty = 115;
    const tw = 470;
    const th = 455;

    // Long shadow cast across the street
    ctx.beginPath();
    ctx.moveTo(tx, ty + th);
    ctx.lineTo(120, H);
    ctx.lineTo(tx + tw, H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(17, 13, 10, 0.55)';
    ctx.fill();

    ctx.fillStyle = '#4B362A';
    ctx.fillRect(tx, ty, tw, th);
    drawCrosshatchRect(ctx, tx, ty, tw * 0.38, th, 9, true, 0.42);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(tx, ty, tw, th);

    // Conical roof & steel plate bands with rivets
    ctx.beginPath();
    ctx.moveTo(tx - 16, ty);
    ctx.lineTo(tx + tw / 2, ty - 52);
    ctx.lineTo(tx + tw + 16, ty);
    ctx.closePath();
    ctx.fillStyle = '#36261E';
    ctx.fill();
    ctx.stroke();

    for (let r = 1; r <= 4; r++) {
      const ry = ty + (th / 5) * r;
      ctx.beginPath();
      ctx.moveTo(tx, ry);
      ctx.lineTo(tx + tw, ry);
      ctx.lineWidth = 3.5;
      ctx.stroke();
      for (let rx = tx + 24; rx < tx + tw - 16; rx += 32) {
        ctx.beginPath();
        ctx.arc(rx, ry - 7, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.fill();
      }
    }
  } else if (motif === 'paint-leak') {
    // Close-up of steel tank wall with leaking dark syrup streak being painted brown
    ctx.fillStyle = '#6E5546';
    ctx.fillRect(140, 60, W - 280, H - 120);
    drawCrosshatchRect(ctx, 140, 60, W - 280, H - 120, 14, false, 0.22);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(140, 60, W - 280, H - 120);

    // Dark molasses leak streak running down seam
    ctx.beginPath();
    ctx.moveTo(W * 0.48, 95);
    ctx.bezierCurveTo(W * 0.45, 240, W * 0.53, 390, W * 0.49, 590);
    ctx.lineWidth = 36;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#210D06';
    ctx.stroke();

    // Fresh brown paint strokes brushed over the leak
    const strokeSpread = 90 + progress * 160;
    ctx.fillStyle = '#5C2F18';
    drawBoilRect(ctx, W * 0.48 - 110, 210, strokeSpread, 175, boilFrame, 31, '#5C2F18', ink);

    // Worker's hand & wooden paintbrush
    const bx = W * 0.48 - 70 + progress * 120;
    const by = 275 + Math.sin(localTime * 6) * 14;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-0.35);
    ctx.fillStyle = '#3E2213';
    ctx.fillRect(-55, -24, 55, 48);
    ctx.strokeRect(-55, -24, 55, 48);
    ctx.fillStyle = '#C98A4B';
    ctx.fillRect(0, -14, 110, 28);
    ctx.strokeRect(0, -14, 110, 28);
    ctx.restore();

    // Year "1919" goes on screen in Shot 3 (per cut reasons spec)
    const yearLabel = cel?.onScreenYear || '1919';
    ctx.save();
    ctx.font = '900 118px "Fraunces", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.lineWidth = 10;
    ctx.strokeStyle = ink;
    ctx.strokeText(yearLabel, 185, 220);
    ctx.fillStyle = '#FFD60A';
    ctx.fillText(yearLabel, 185, 220);
    ctx.restore();
  } else if (motif === 'rivet-groan') {
    // Macro close-up of steel seam and trembling rivets seeping syrup
    ctx.fillStyle = '#523C30';
    ctx.fillRect(100, 50, W - 200, H - 100);
    drawCrosshatchRect(ctx, 100, 50, W - 200, H - 100, 11, true, 0.34);
    ctx.lineWidth = 6;
    ctx.strokeStyle = ink;
    ctx.strokeRect(100, 50, W - 200, H - 100);

    // Vertical overlapping steel plate seam
    ctx.beginPath();
    ctx.moveTo(W / 2, 50);
    ctx.lineTo(W / 2, H - 50);
    ctx.lineWidth = 7;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // 3 large rivets — middle rivet trembling violently & seeping glossy syrup
    [175, 355, 535].forEach((ry, i) => {
      const isCenter = i === 1;
      const jx = isCenter ? (hash01(localTime * 75 + i) - 0.5) * 11 : 0;
      const jy = isCenter ? (hash01(localTime * 61 + i) - 0.5) * 11 : 0;

      if (isCenter) {
        // Seeping line of dark glossy syrup with amber rim light
        ctx.beginPath();
        ctx.moveTo(W / 2, ry + 26);
        ctx.quadraticCurveTo(W / 2 - 14, ry + 95, W / 2 - 4, ry + 150);
        ctx.lineWidth = 16;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#240E06';
        ctx.stroke();

        // Stress vibration arcs around the groaning rivet
        ctx.strokeStyle = '#FFD60A';
        ctx.lineWidth = 3.5;
        [-1, 1].forEach((dir) => {
          ctx.beginPath();
          ctx.arc(W / 2 + jx, ry + jy, 58, dir > 0 ? -0.6 : 2.5, dir > 0 ? 0.6 : 3.7);
          ctx.stroke();
        });
      }

      ctx.beginPath();
      ctx.arc(W / 2 + jx, ry + jy, 36, 0, Math.PI * 2);
      ctx.fillStyle = isCenter ? '#7C351D' : '#3A2A22';
      ctx.fill();
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = ink;
      ctx.stroke();
    });
  } else if (motif === 'tank-burst') {
    // Tank wall splits open along jagged crack, brown wave erupts outward, rivets flying
    ctx.fillStyle = '#3E2A20';
    ctx.fillRect(260, 70, W - 520, H - 110);
    ctx.lineWidth = 6;
    ctx.strokeStyle = ink;
    ctx.strokeRect(260, 70, W - 520, H - 110);

    // Explosive brown molasses eruption bursting from the split center
    ctx.beginPath();
    ctx.moveTo(W / 2, 130);
    ctx.lineTo(130, 290);
    ctx.lineTo(95, H);
    ctx.lineTo(W - 95, H);
    ctx.lineTo(W - 130, 280);
    ctx.closePath();
    ctx.fillStyle = '#2E140B';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Jagged golden highlight burst lines
    ctx.strokeStyle = '#FFD60A';
    ctx.lineWidth = 4.5;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(ang) * 45, 320 + Math.sin(ang) * 35);
      ctx.lineTo(W / 2 + Math.cos(ang) * 240, 320 + Math.sin(ang) * 165);
      ctx.stroke();
    }

    // Sheared rivets & steel debris hanging mid-air
    for (let r = 0; r < 10; r++) {
      const ang = (r / 10) * Math.PI * 2 + 0.3;
      const dist = 140 + (r % 3) * 85 + progress * 55;
      const rx = W / 2 + Math.cos(ang) * dist;
      const ry = 315 + Math.sin(ang) * (dist * 0.65);
      ctx.beginPath();
      ctx.arc(rx, ry, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#1B1410';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#FFD60A';
      ctx.stroke();
    }
  } else if (motif === 'firehouse-tracks') {
    // Tilted wooden Engine 31 firehouse slammed sideways + elevated steel train tracks bending like wire
    ctx.save();
    ctx.translate(360, 360);
    ctx.rotate(-0.22);
    ctx.fillStyle = '#8F3922';
    ctx.fillRect(-150, -140, 280, 240);
    drawCrosshatchRect(ctx, -150, -140, 280, 240, 10, false, 0.34);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(-150, -140, 280, 240);
    ctx.restore();

    // Bending elevated railway steel girders
    ctx.beginPath();
    ctx.moveTo(60, 195);
    ctx.bezierCurveTo(420, 185, 640, 410, W - 60, 315);
    ctx.lineWidth = 18;
    ctx.strokeStyle = '#2B221E';
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFD60A';
    ctx.stroke();

    // Roaring molasses surge across lower frame
    ctx.fillStyle = '#2A1209';
    ctx.fillRect(0, 430, W, H - 430);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(0, 430, W, H - 430);
  } else if (motif === 'rescuers-lantern') {
    // Dusk overlay + rescuers wading waist-deep with glowing lanterns
    ctx.fillStyle = 'rgba(26, 20, 18, 0.42)';
    ctx.fillRect(0, 0, W, H);

    // Waist-deep syrup sea
    ctx.fillStyle = '#241008';
    ctx.fillRect(0, 395, W, H - 395);
    ctx.lineWidth = 5;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(0, 395);
    ctx.lineTo(W, 395);
    ctx.stroke();

    // 3 Rescuers in coats wading with warm glowing lanterns
    [340, 640, 930].forEach((rx, idx) => {
      const ry = 390 + (idx % 2) * 18;
      // Coat upper body above the syrup line
      ctx.fillStyle = '#332822';
      ctx.beginPath();
      ctx.moveTo(rx - 44, ry);
      ctx.lineTo(rx - 32, ry - 115);
      ctx.lineTo(rx + 32, ry - 115);
      ctx.lineTo(rx + 44, ry);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = ink;
      ctx.stroke();

      // Head & flat cap
      ctx.beginPath();
      ctx.arc(rx, ry - 142, 22, 0, Math.PI * 2);
      ctx.fillStyle = '#DFA57D';
      ctx.fill();
      ctx.stroke();

      // Glowing lantern held forward
      const lx = rx + 58;
      const ly = ry - 78;
      const lGlow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 95);
      lGlow.addColorStop(0, 'rgba(255, 214, 10, 0.95)');
      lGlow.addColorStop(0.45, 'rgba(245, 158, 11, 0.35)');
      lGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lGlow;
      ctx.beginPath();
      ctx.arc(lx, ly, 95, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFD60A';
      ctx.fillRect(lx - 11, ly - 16, 22, 32);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3.5;
      ctx.strokeRect(lx - 11, ly - 16, 22, 32);
    });
  } else if (motif === 'suit-blame') {
    // Stern executive in suit pointing an accusing finger under harsh side light
    ctx.fillStyle = '#231A16';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 190, H);
    ctx.lineTo(W / 2 - 140, 290);
    ctx.lineTo(W / 2 + 140, 290);
    ctx.lineTo(W / 2 + 190, H);
    ctx.closePath();
    ctx.fill();
    drawCrosshatchRect(ctx, W / 2 - 190, 290, 190, H - 290, 8, true, 0.48);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Stiff white collar & tie
    ctx.fillStyle = '#F5EFE6';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 42, 290);
    ctx.lineTo(W / 2, 355);
    ctx.lineTo(W / 2 + 42, 290);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Angular stern face with harsh side shadow & sweat drops
    ctx.fillStyle = '#E5AB82';
    ctx.fillRect(W / 2 - 64, 130, 128, 155);
    drawCrosshatchRect(ctx, W / 2 - 64, 130, 64, 155, 7, true, 0.45);
    ctx.strokeRect(W / 2 - 64, 130, 128, 155);

    // Accusing pointing hand & extended index finger
    ctx.fillStyle = '#E5AB82';
    ctx.fillRect(W / 2 + 95, 315, 190, 36);
    ctx.strokeRect(W / 2 + 95, 315, 190, 36);
  } else if (motif === 'courtroom-gavel') {
    // Packed courtroom benches + judge's gavel mid-air
    for (let row = 0; row < 3; row++) {
      const by = 365 + row * 105;
      ctx.fillStyle = '#5C341E';
      ctx.fillRect(110, by, W - 220, 56);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = ink;
      ctx.strokeRect(110, by, W - 220, 56);

      for (let p = 0; p < 9; p++) {
        const px = 175 + p * 115;
        ctx.beginPath();
        ctx.arc(px, by - 22, 20, 0, Math.PI * 2);
        ctx.fillStyle = p % 2 === 0 ? '#3A2820' : '#4E3629';
        ctx.fill();
        ctx.stroke();
      }
    }

    // Judge's gavel mid-air in foreground
    ctx.save();
    ctx.translate(W / 2, 205);
    ctx.rotate(-0.32 + Math.sin(localTime * 4) * 0.08);
    ctx.fillStyle = '#4A2511';
    ctx.fillRect(-130, -14, 180, 28);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.strokeRect(-130, -14, 180, 28);
    ctx.fillRect(30, -56, 56, 112);
    ctx.strokeRect(30, -56, 56, 112);
    ctx.restore();
  } else {
    // Shot 10: Golden-hour brick street, child holding lollipop, faint amber haze drifting
    ctx.fillStyle = '#8C3B23';
    ctx.fillRect(70, 90, 210, H - 170);
    ctx.fillRect(W - 280, 90, 210, H - 170);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = ink;
    ctx.strokeRect(70, 90, 210, H - 170);
    ctx.strokeRect(W - 280, 90, 210, H - 170);

    // Cobblestone street in warm golden light
    ctx.fillStyle = '#C97B3B';
    ctx.fillRect(0, H - 170, W, 170);
    ctx.strokeRect(0, H - 170, W, 170);

    // Child silhouette with glowing amber lollipop
    const cx = W / 2;
    const cy = H - 170;
    ctx.fillStyle = '#2B1D16';
    ctx.fillRect(cx - 26, cy - 110, 52, 110);
    ctx.strokeRect(cx - 26, cy - 110, 52, 110);
    ctx.beginPath();
    ctx.arc(cx, cy - 136, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#E8B088';
    ctx.fill();
    ctx.stroke();

    // Lollipop
    ctx.beginPath();
    ctx.moveTo(cx + 26, cy - 92);
    ctx.lineTo(cx + 58, cy - 128);
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 62, cy - 134, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#FFD60A';
    ctx.fill();
    ctx.stroke();

    // Faint translucent amber haze drifting over the brick street
    const hazeGrad = ctx.createLinearGradient(200, H - 260, W - 200, H - 90);
    hazeGrad.addColorStop(0, 'rgba(255, 214, 10, 0.05)');
    hazeGrad.addColorStop(0.5, 'rgba(255, 214, 10, 0.34)');
    hazeGrad.addColorStop(1, 'rgba(255, 214, 10, 0.05)');
    ctx.fillStyle = hazeGrad;
    ctx.fillRect(140, H - 260, W - 280, 145);
  }

  ctx.restore(); // End camera transform

  // 4. Cinematic 2D Cel Frame Border & Top Shot Slate Header
  ctx.save();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#110D0A';
  ctx.strokeRect(16, 16, W - 32, H - 32);

  // Top-left cel production badge
  const shotTag = `SHOT ${String(index + 1).padStart(2, '0')}/${String(project.scenes.length).padStart(2, '0')} · ${(cel?.cameraMove || move).toUpperCase()}${cel?.timeRange ? ` · ${cel.timeRange}` : ''}`;
  ctx.fillStyle = 'rgba(17, 13, 10, 0.88)';
  drawRoundedRect(ctx, 40, 36, Math.min(520, shotTag.length * 11 + 36), 40, 10);
  ctx.fill();
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillStyle = '#FFD60A';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(shotTag, 56, 56);
  ctx.restore();

  // 5. Burned-In .ass Style Pop-In Captions (1-3 words, yellow #FFD60A, thick black stroke, 70% height)
  if (showCaptions && scene.narration) {
    renderBurnedInPopCaptions(ctx, scene.narration, progress, localTime, activeWordIndex);
  }

  // 6. Bottom progress bar
  ctx.fillStyle = 'rgba(17, 13, 10, 0.35)';
  ctx.fillRect(20, H - 24, W - 40, 5);
  ctx.fillStyle = '#FFD60A';
  ctx.fillRect(20, H - 24, (W - 40) * progress, 5);
}

function renderStickmanExplainerFrame(
  ctx: CanvasRenderingContext2D,
  project: ExplainerProject,
  currentTime: number,
  isPlaying: boolean,
  showCaptions: boolean,
  activeWordIndex?: number
) {
  const { scene, index, localTime, progress } = getActiveSceneAt(project, currentTime);
  const boilFrame = Math.floor((isPlaying ? currentTime : 1) * 10);

  ctx.clearRect(0, 0, W, H);
  // Crisp off-white sketchbook paper canvas
  ctx.fillStyle = '#F7F4EC';
  ctx.fillRect(0, 0, W, H);

  // Subtle graph grid
  ctx.strokeStyle = 'rgba(25, 25, 28, 0.055)';
  ctx.lineWidth = 1;
  for (let x = 64; x < W; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 64; y < H; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  drawBoilRect(ctx, 28, 28, W - 56, H - 56, boilFrame, index + 7, 'rgba(255,255,255,0.4)', '#141416');

  // Top Header
  ctx.fillStyle = '#141416';
  ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(scene.title, 72, 96);

  if (scene.subtitle) {
    ctx.fillStyle = '#52525B';
    ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(scene.subtitle, 72, 132);
  }

  // Expressive Hand-Inked 2D Stickman Character on Left
  const sx = 245;
  const sy = 365;
  const bob = Math.sin(localTime * 4) * 4;
  ctx.save();
  ctx.strokeStyle = '#141416';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Head
  ctx.beginPath();
  ctx.arc(sx, sy - 95 + bob, 42, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.stroke();

  // Eyes & expressive eyebrow
  ctx.fillStyle = '#141416';
  ctx.beginPath();
  ctx.arc(sx - 12, sy - 102 + bob, 4.5, 0, Math.PI * 2);
  ctx.arc(sx + 14, sy - 102 + bob, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Spine
  ctx.beginPath();
  ctx.moveTo(sx, sy - 53 + bob);
  ctx.lineTo(sx, sy + 75);
  ctx.stroke();

  // Left arm on hip, right arm pointing with pointer stick at diagram board
  ctx.beginPath();
  ctx.moveTo(sx, sy - 22 + bob);
  ctx.lineTo(sx - 48, sy + 22);
  ctx.lineTo(sx - 18, sy + 48);
  ctx.moveTo(sx, sy - 22 + bob);
  ctx.lineTo(sx + 68, sy - 42 + bob);
  ctx.lineTo(sx + 135, sy - 68 + bob);
  ctx.stroke();

  // Legs
  ctx.beginPath();
  ctx.moveTo(sx, sy + 75);
  ctx.lineTo(sx - 44, sy + 185);
  ctx.moveTo(sx, sy + 75);
  ctx.lineTo(sx + 44, sy + 185);
  ctx.stroke();
  ctx.restore();

  // Whiteboard Diagram Box on Right
  const bx = 430;
  const by = 175;
  const bw = 750;
  const bh = 330;
  drawBoilRect(ctx, bx, by, bw, bh, boilFrame, index + 33, '#FFFFFF', '#141416');

  const bulletLines =
    scene.steps?.map((st, i) => `${i + 1}. ${st.label}: ${st.detail}`) ||
    scene.deviceLines ||
    wrapLines(ctx, scene.narration, bw - 90, 4);

  ctx.textAlign = 'left';
  bulletLines.slice(0, 4).forEach((line, li) => {
    ctx.fillStyle = li === 0 ? '#141416' : '#27272A';
    ctx.font = li === 0 ? '700 24px "Plus Jakarta Sans", sans-serif' : '600 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(String(line).slice(0, 62), bx + 42, by + 76 + li * 66);
  });

  if (showCaptions && scene.narration) {
    renderBurnedInPopCaptions(ctx, scene.narration, progress, localTime, activeWordIndex);
  }
}

function renderGeneratedImageFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  scene: ExplainerScene,
  index: number,
  localTime: number,
  progress: number,
  showCaptions: boolean,
  activeWordIndex?: number
) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, W, H);

  // Subtle Ken Burns zoom & alternating drift based on shot index
  const zoomIn = index % 2 === 0;
  const scale = zoomIn ? 1.0 + progress * 0.075 : 1.075 - progress * 0.065;
  const panDir = index % 3 === 0 ? 1 : index % 3 === 1 ? -1 : 0;
  const driftX = panDir * (progress - 0.5) * 28;
  const driftY = (index % 2 === 0 ? -1 : 1) * (progress - 0.5) * 14;

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasRatio = W / H;
  let drawW = W;
  let drawH = H;
  if (imgRatio > canvasRatio) {
    drawH = H * scale;
    drawW = drawH * imgRatio;
  } else {
    drawW = W * scale;
    drawH = drawW / imgRatio;
  }
  const dx = (W - drawW) / 2 + driftX;
  const dy = (H - drawH) / 2 + driftY;

  ctx.save();
  ctx.drawImage(img, dx, dy, drawW, drawH);

  // Subtle top & bottom gradient scrims for caption legibility
  const bottomScrim = ctx.createLinearGradient(0, H * 0.55, 0, H);
  bottomScrim.addColorStop(0, 'rgba(0,0,0,0)');
  bottomScrim.addColorStop(1, 'rgba(0,0,0,0.72)');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);

  // Minimal shot index label in top-left corner
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fillRect(24, 22, 86, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText(`SHOT ${String(index + 1).padStart(2, '0')}`, 36, 29);

  // Year overlay on shot 3 if specified
  if (scene.celMeta?.onScreenYear) {
    ctx.font = '900 96px "Fraunces", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#111111';
    ctx.strokeText(scene.celMeta.onScreenYear, 40, 128);
    ctx.fillStyle = '#FFD60A';
    ctx.fillText(scene.celMeta.onScreenYear, 40, 128);
  }
  ctx.restore();

  if (showCaptions && scene.narration) {
    renderBurnedInPopCaptions(ctx, scene.narration, progress, localTime, activeWordIndex);
  }

  // Bottom progress hairline
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, H - 4, W, 4);
  ctx.fillStyle = scene.accentColor || '#FFD60A';
  ctx.fillRect(0, H - 4, W * progress, 4);
}

function renderExplainerFrame(
  ctx: CanvasRenderingContext2D,
  project: ExplainerProject,
  currentTime: number,
  isPlaying: boolean,
  showCaptions: boolean,
  activeWordIndex?: number
) {
  const activeCheck = getActiveSceneAt(project, currentTime);
  if (activeCheck.scene.generatedImageUrl) {
    const loadedImg = getOrLoadGeneratedImage(activeCheck.scene.generatedImageUrl);
    if (loadedImg) {
      renderGeneratedImageFrame(
        ctx,
        loadedImg,
        activeCheck.scene,
        activeCheck.index,
        activeCheck.localTime,
        activeCheck.progress,
        showCaptions,
        activeWordIndex
      );
      return;
    }
  }

  const style: ExplainerStyle = project.style;
  if (style === 'cel-story' || project.scenes[0]?.visualType === 'cel-shot') {
    renderCelStoryFrame(ctx, project, currentTime, isPlaying, showCaptions, activeWordIndex);
    return;
  }
  if (style === 'stickman' || project.scenes[0]?.visualType === 'stickman-scene') {
    renderStickmanExplainerFrame(ctx, project, currentTime, isPlaying, showCaptions, activeWordIndex);
    return;
  }
  if (style === 'map-collage' || String(project.scenes[0]?.visualType || '').startsWith('map-')) {
    renderMapStoryCollageFrame(ctx, project, currentTime, isPlaying, showCaptions, activeWordIndex);
    return;
  }

  const { scene, index, localTime, progress } = getActiveSceneAt(project, currentTime);
  const animTime = !isPlaying && localTime < 0.08 ? 1.2 : localTime;
  const enter = isPlaying ? 0.35 + 0.65 * easeOutCubic(Math.min(1, animTime / 0.42)) : 1;
  const accent = scene.accentColor || '#38bdf8';
  const isIllustrated = style === 'illustrated';
  const is3D = style === '3d';
  const boilFrame = Math.floor((isPlaying ? currentTime : 1) * 10);

  ctx.clearRect(0, 0, W, H);

  // 1. Style Backdrop
  if (isIllustrated) {
    ctx.fillStyle = '#f6efe2';
    ctx.fillRect(0, 0, W, H);
    const w1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 380);
    w1.addColorStop(0, `${accent}26`);
    w1.addColorStop(1, 'rgba(246,239,226,0)');
    ctx.fillStyle = w1;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(120, 100, 75, 0.075)';
    for (let g = 0; g < 150; g++) {
      ctx.fillRect(hash01(g * 19.1) * W, hash01(g * 47.3) * H, 2, 2);
    }
    drawBoilRect(ctx, 28, 28, W - 56, H - 56, boilFrame, 99, 'rgba(255,255,255,0.22)', '#292524');
  } else if (is3D) {
    draw3DStudioBackdrop(ctx, isPlaying ? currentTime : 1.4, index, accent);
  } else {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#090b10');
    bg.addColorStop(1, '#10141f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255,255,255,0.032)';
    ctx.lineWidth = 1;
    for (let x = 80; x < W; x += 80) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 80; y < H; y += 80) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    const rad = ctx.createRadialGradient(W * 0.82, H * 0.18, 10, W * 0.82, H * 0.18, 420);
    rad.addColorStop(0, `${accent}22`);
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);
  }

  const fgPrimary = isIllustrated ? '#1c1917' : '#f8fafc';
  const fgMuted = isIllustrated ? '#57534e' : '#94a3b8';
  const cardBg = isIllustrated ? '#fffdf8' : is3D ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.045)';
  const cardBorder = isIllustrated ? '#292524' : 'rgba(255, 255, 255, 0.13)';

  // 2. Top Editorial Kicker & Scene Counter
  ctx.save();
  ctx.globalAlpha = enter;
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillStyle = isIllustrated ? '#7c2d12' : accent;
  ctx.textAlign = 'left';
  ctx.fillText(scene.kicker || `Scene ${index + 1}`, 76, 84);

  ctx.textAlign = 'right';
  ctx.fillStyle = fgMuted;
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(
    `${String(index + 1).padStart(2, '0')} / ${String(project.scenes.length).padStart(2, '0')}`,
    W - 76,
    84
  );

  ctx.strokeStyle = isIllustrated ? 'rgba(41,37,36,0.16)' : 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(76, 102);
  ctx.lineTo(W - 76, 102);
  ctx.stroke();
  ctx.restore();

  // 3. Scene Visual Composition
  const slideY = (1 - enter) * 18;
  ctx.save();
  ctx.globalAlpha = enter;

  const isHeroCentered = scene.visualType === 'kinetic-title';
  if (!isHeroCentered) {
    ctx.fillStyle = fgPrimary;
    const titleFamily = isIllustrated ? '"Fraunces", Georgia, serif' : '"Plus Jakarta Sans", "Outfit", system-ui, sans-serif';
    ctx.font = `700 40px ${titleFamily}`;
    ctx.textAlign = 'left';
    const titleLines = wrapLines(ctx, scene.title, isIllustrated ? 860 : 1040, 2);
    titleLines.forEach((ln, i) => ctx.fillText(ln, 76, 160 + i * 48 + slideY * 0.4));

    if (scene.subtitle) {
      ctx.fillStyle = fgMuted;
      ctx.font = '400 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(scene.subtitle, 76, 160 + titleLines.length * 48 + 8 + slideY * 0.4);
    }
  }

  if (scene.visualType === 'kinetic-title') {
    ctx.textAlign = 'center';
    ctx.fillStyle = fgPrimary;
    const heroFamily = isIllustrated ? '"Fraunces", Georgia, serif' : '"Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.font = `700 62px ${heroFamily}`;
    const lines = wrapLines(ctx, scene.title, 980, 3);
    const startY = 308 - ((lines.length - 1) * 74) / 2;
    lines.forEach((ln, i) => {
      const lineEnter = isPlaying ? 0.35 + 0.65 * easeOutCubic(Math.min(1, (animTime - i * 0.1) / 0.45)) : 1;
      ctx.save();
      ctx.globalAlpha = lineEnter;
      ctx.fillText(ln, W / 2, startY + i * 74 + (1 - lineEnter) * 20);
      ctx.restore();
    });

    const barW = 140 * (isPlaying ? easeOutCubic(Math.min(1, animTime / 0.65)) : 1);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, W / 2 - barW / 2, startY + lines.length * 74 - 26, barW, 5, 3);
    ctx.fill();

    if (scene.subtitle) {
      ctx.fillStyle = fgMuted;
      ctx.font = '400 25px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(scene.subtitle, W / 2, startY + lines.length * 74 + 22);
    }

    if (is3D) {
      draw3DOrbitCenterpiece(ctx, W / 2, 505, isPlaying ? currentTime : 1.4, accent, [scene.kicker, '3D', 'LIVE']);
    }
  } else if (scene.visualType === 'bar-chart') {
    const bars = scene.bars?.length
      ? scene.bars
      : [
          { label: 'Clarity', value: 94, displayValue: '94%' },
          { label: 'Speed', value: 86, displayValue: '4.2x' },
          { label: 'Retention', value: 91, displayValue: '91%' },
          { label: 'Accuracy', value: 96, displayValue: '96%' },
        ];
    const startX = 76;
    const baseY = 278;
    const rowH = 66;
    const maxBarW = isIllustrated ? 580 : 710;

    bars.forEach((bar, i) => {
      const p = isPlaying ? 0.2 + 0.8 * easeOutCubic(Math.min(1, (animTime - i * 0.12) / 0.7)) : 1;
      const y = baseY + i * rowH;

      ctx.fillStyle = fgPrimary;
      const lblSize = fitFontSize(ctx, bar.label, 196, 19, 14, '"Plus Jakarta Sans", system-ui, sans-serif', 600);
      ctx.font = `600 ${lblSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(bar.label, startX, y + 26);

      const trackX = startX + 216;
      const barW = Math.max(16, (bar.value / 100) * maxBarW * p);

      if (isIllustrated) {
        drawBoilRect(ctx, trackX, y + 4, maxBarW, 34, boilFrame, i + 10, 'rgba(41,37,36,0.06)', 'rgba(41,37,36,0.22)');
        drawBoilRect(ctx, trackX, y + 4, barW, 34, boilFrame, i + 40, accent, '#1c1917');
      } else {
        drawRoundedRect(ctx, trackX, y + 4, maxBarW, 34, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fill();
        drawRoundedRect(ctx, trackX, y + 4, barW, 34, 8);
        const grad = ctx.createLinearGradient(trackX, y, trackX + barW, y);
        grad.addColorStop(0, accent);
        grad.addColorStop(1, '#e0f2fe');
        ctx.fillStyle = grad;
        ctx.fill();
      }

      ctx.fillStyle = fgPrimary;
      ctx.font = '700 19px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(bar.displayValue, trackX + barW + 16, y + 27);
    });
  } else if (scene.visualType === 'flow-route') {
    const steps = scene.steps?.length
      ? scene.steps
      : [
          { label: 'Input', detail: 'Topic, doc, or live URL' },
          { label: 'Director', detail: 'Scene timing & narration' },
          { label: 'Renderer', detail: 'Deterministic HD canvas' },
          { label: 'Review', detail: 'Pin comments & revise' },
        ];
    const count = steps.length;
    const totalW = isIllustrated ? 930 : 1128;
    const gap = 34;
    const boxW = (totalW - gap * (count - 1)) / count;
    const startX = 76;
    const boxY = 296;
    const boxH = 205;

    steps.forEach((st, i) => {
      const p = isPlaying ? 0.55 + 0.45 * easeOutCubic(Math.min(1, (animTime - i * 0.14) / 0.48)) : 1;
      const x = startX + i * (boxW + gap);
      const y = boxY + (1 - p) * 14;
      const isActiveStep = !isPlaying ? i === 0 : progress >= i / count;

      ctx.save();
      ctx.globalAlpha = p;
      if (isIllustrated) {
        drawBoilRect(ctx, x, y, boxW, boxH, boilFrame, i + 20, isActiveStep ? '#fffbeb' : cardBg, isActiveStep ? '#1c1917' : '#78716c');
      } else {
        drawRoundedRect(ctx, x, y, boxW, boxH, 16);
        ctx.fillStyle = isActiveStep ? `${accent}18` : cardBg;
        ctx.fill();
        ctx.lineWidth = isActiveStep ? 2 : 1;
        ctx.strokeStyle = isActiveStep ? accent : cardBorder;
        ctx.stroke();
      }

      if (i < count - 1) {
        const ax1 = x + boxW + 6;
        const ax2 = x + boxW + gap - 6;
        const ay = boxY + boxH * 0.5;
        ctx.save();
        ctx.strokeStyle = isActiveStep ? accent : fgMuted;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(ax1, ay);
        ctx.lineTo(ax2, ay);
        ctx.moveTo(ax2 - 6, ay - 5);
        ctx.lineTo(ax2, ay);
        ctx.lineTo(ax2 - 6, ay + 5);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = isIllustrated ? '#9a3412' : accent;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`0${i + 1}`, x + 22, y + 38);

      ctx.fillStyle = fgPrimary;
      const stepFs = fitFontSize(ctx, st.label, boxW - 44, 23, 16, '"Plus Jakarta Sans", system-ui, sans-serif', 700);
      ctx.font = `700 ${stepFs}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(st.label, x + 22, y + 82);

      ctx.fillStyle = fgMuted;
      ctx.font = '400 15.5px "Plus Jakarta Sans", system-ui, sans-serif';
      wrapLines(ctx, st.detail, boxW - 44, 3).forEach((ln, li) => {
        ctx.fillText(ln, x + 22, y + 118 + li * 23);
      });
      ctx.restore();
    });
  } else if (scene.visualType === 'quote-clipping') {
    const q = scene.quote || {
      text: scene.narration,
      author: scene.sourceAttribution || 'Editorial Source',
      publication: project.title,
    };
    const qx = 96;
    const qy = 285;
    const qw = isIllustrated ? 920 : 1080;
    const qh = 235;

    if (isIllustrated) {
      drawBoilRect(ctx, qx, qy, qw, qh, boilFrame, 77, '#fffdf8', '#1c1917');
    } else {
      drawRoundedRect(ctx, qx, qy, qw, qh, 20);
      ctx.fillStyle = cardBg;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = cardBorder;
      ctx.stroke();
    }

    ctx.fillStyle = accent;
    ctx.font = '700 72px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('“', qx + 34, qy + 78);

    ctx.fillStyle = fgPrimary;
    ctx.font = '500 28px "Fraunces", Georgia, serif';
    const qLines = wrapLines(ctx, q.text, qw - 130, 3);
    qLines.forEach((ln, i) => ctx.fillText(ln, qx + 88, qy + 82 + i * 40));

    ctx.fillStyle = fgMuted;
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(`— ${q.author} · ${q.publication}`, qx + 88, qy + qh - 32);
  } else if (scene.visualType === 'device-card') {
    const lines = scene.deviceLines?.length
      ? scene.deviceLines
      : [
          `$ explainer direct "${project.title.slice(0, 34)}"`,
          `✓ Grounded ${project.sources.length || 3} sources · Style: ${project.style}`,
          `✓ Generated ${project.scenes.length} timed scenes`,
          `→ Ready for pinned review & export`,
        ];
    const cx = 130;
    const cy = 278;
    const cw = isIllustrated ? 860 : 1020;
    const ch = 260;

    ctx.save();
    if (!isIllustrated && isPlaying) {
      ctx.translate(W / 2, cy + ch / 2);
      ctx.rotate(Math.sin(currentTime * 0.8) * 0.008);
      ctx.translate(-W / 2, -(cy + ch / 2));
    }

    if (isIllustrated) {
      drawBoilRect(ctx, cx, cy, cw, ch, boilFrame, 55, '#1c1917', '#1c1917');
    } else {
      drawRoundedRect(ctx, cx, cy, cw, ch, 18);
      ctx.fillStyle = '#070a12';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `${accent}66`;
      ctx.stroke();
    }

    ['#f87171', '#fbbf24', '#34d399'].forEach((c, i) => {
      ctx.beginPath();
      ctx.arc(cx + 28 + i * 20, cy + 26, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    });

    ctx.textAlign = 'left';
    lines.forEach((line, i) => {
      const lp = isPlaying ? easeOutCubic(Math.min(1, (animTime - 0.1 - i * 0.28) / 0.45)) : 1;
      if (lp <= 0.02) return;
      ctx.save();
      ctx.globalAlpha = lp;
      ctx.fillStyle = line.startsWith('✓') ? '#34d399' : line.startsWith('→') ? accent : '#e2e8f0';
      const fs = fitFontSize(ctx, line, cw - 64, 19, 14, '"JetBrains Mono", monospace', 500);
      ctx.font = `500 ${fs}px "JetBrains Mono", monospace`;
      const visibleChars = isPlaying ? Math.max(1, Math.floor(line.length * Math.min(1, lp * 1.25))) : line.length;
      ctx.fillText(line.slice(0, visibleChars), cx + 32, cy + 82 + i * 44);
      ctx.restore();
    });
    ctx.restore();
  } else if (scene.visualType === '3d-orbit' || is3D) {
    const labels =
      scene.metrics?.map((m) => `${m.value} ${m.label}`) ||
      scene.steps?.map((s) => s.label) ||
      ['Grounded', 'Deterministic', 'Synced Audio', 'Reviewable'];
    draw3DOrbitCenterpiece(ctx, W * 0.5, 420, isPlaying ? currentTime : 1.4, accent, labels);
  } else {
    const metrics = scene.metrics?.length
      ? scene.metrics
      : [
          { value: '60s', label: 'Tight editorial runtime' },
          { value: '4 Modes', label: 'Map Story, Motion, Illustrated, 3D' },
          { value: '100%', label: 'Crisp vector typography' },
        ];
    const count = metrics.length;
    const totalW = isIllustrated ? 930 : 1128;
    const gap = 24;
    const cardW = (totalW - gap * (count - 1)) / count;
    const startX = 76;
    const cardY = 296;
    const cardH = 210;

    metrics.forEach((m, i) => {
      const p = isPlaying ? 0.5 + 0.5 * easeOutCubic(Math.min(1, (animTime - i * 0.12) / 0.5)) : 1;
      const x = startX + i * (cardW + gap);
      const y = cardY + (1 - p) * 16;
      ctx.save();
      ctx.globalAlpha = p;
      if (isIllustrated) {
        drawBoilRect(ctx, x, y, cardW, cardH, boilFrame, i + 66, '#fffdf8', '#1c1917');
      } else {
        drawRoundedRect(ctx, x, y, cardW, cardH, 18);
        ctx.fillStyle = cardBg;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = cardBorder;
        ctx.stroke();
      }

      ctx.fillStyle = isIllustrated ? '#9a3412' : accent;
      const valFs = fitFontSize(ctx, m.value, cardW - 48, 48, 22, '"JetBrains Mono", monospace', 700);
      ctx.font = `700 ${valFs}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(m.value, x + 24, y + 92);

      ctx.fillStyle = fgPrimary;
      ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
      wrapLines(ctx, m.label, cardW - 48, 2).forEach((ln, li) => {
        ctx.fillText(ln, x + 24, y + 138 + li * 26);
      });
      ctx.restore();
    });
  }

  ctx.restore();

  if (isIllustrated) {
    drawIllustratedNarrator(ctx, W - 122, H - 188, isPlaying ? currentTime : 1, boilFrame, accent, isPlaying);
  }

  // 4. Source Attribution
  if (scene.sourceAttribution) {
    ctx.save();
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = fgMuted;
    ctx.textAlign = 'left';
    ctx.fillText(`Source: ${scene.sourceAttribution}`, 76, H - 24);
    ctx.restore();
  }

  // 5. Word-for-Word Synced Captions
  if (showCaptions && scene.narration) {
    const words = scene.narration.split(/\s+/).filter(Boolean);
    const activeIdx =
      typeof activeWordIndex === 'number' && activeWordIndex >= 0
        ? Math.min(words.length - 1, activeWordIndex)
        : Math.min(words.length - 1, Math.floor(progress * words.length));
    const windowSize = 9;
    const chunkStart = Math.floor(activeIdx / windowSize) * windowSize;
    const visibleWords = words.slice(chunkStart, chunkStart + windowSize);

    ctx.save();
    ctx.font = '600 23px "Plus Jakarta Sans", system-ui, sans-serif';
    const fullStr = visibleWords.join(' ');
    const pillW = Math.min(W - 180, ctx.measureText(fullStr).width + 52);
    const pillH = 52;
    const pillX = (W - pillW) / 2;
    const pillY = H - 100;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 13);
    ctx.fillStyle = isIllustrated ? 'rgba(28, 25, 23, 0.92)' : 'rgba(6, 8, 14, 0.86)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.stroke();

    let cursorX = pillX + 26;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    visibleWords.forEach((word, wi) => {
      const globalWordIdx = chunkStart + wi;
      const isCurrent = globalWordIdx === activeIdx;
      const isSpoken = globalWordIdx < activeIdx;
      ctx.fillStyle = isCurrent ? accent : isSpoken ? '#ffffff' : 'rgba(255,255,255,0.52)';
      ctx.fillText(word, cursorX, pillY + pillH / 2);
      cursorX += ctx.measureText(`${word} `).width;
    });
    ctx.restore();
  }

  // 6. Subtle bottom scene progress hairline
  ctx.fillStyle = isIllustrated ? 'rgba(28,25,23,0.12)' : 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, H - 4, W, 4);
  ctx.fillStyle = accent;
  ctx.fillRect(0, H - 4, W * progress, 4);
}

export const ExplainerCanvas: React.FC<ExplainerCanvasProps> = ({
  project,
  currentTime,
  isPlaying,
  showCaptions,
  activeWordIndex,
  comments,
  pinMode,
  selectedCommentId,
  onTogglePlay,
  onCanvasPin,
  onSelectComment,
  canvasRef: externalRef,
}) => {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = externalRef || internalRef;
  const [imageTick, setImageTick] = useState(0);

  const active = getActiveSceneAt(project, currentTime);

  useEffect(() => {
    const onLoad = () => setImageTick((v) => v + 1);
    generatedImageListeners.add(onLoad);
    return () => {
      generatedImageListeners.delete(onLoad);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderExplainerFrame(ctx, project, currentTime, isPlaying, showCaptions, activeWordIndex);
  }, [project, currentTime, isPlaying, showCaptions, activeWordIndex, canvasRef, imageTick]);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinMode) {
      onTogglePlay();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(6, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
    onCanvasPin({
      sceneId: active.scene.id,
      sceneTitle: active.scene.title,
      timeSec: Number(currentTime.toFixed(1)),
      xPct: Number(xPct.toFixed(1)),
      yPct: Number(yPct.toFixed(1)),
    });
  };

  const sceneComments = comments.filter((c) => c.sceneId === active.scene.id);

  return (
    <div
      onClick={handleStageClick}
      className={`group relative w-full h-full aspect-video overflow-hidden bg-black select-none ${
        pinMode ? 'cursor-crosshair ring-2 ring-white/80' : 'cursor-pointer'
      }`}
    >
      <canvas ref={canvasRef} width={W} height={H} className="w-full h-full block" />

      {!isPlaying && !pinMode && (
        <div className="absolute bottom-3.5 right-3.5 pointer-events-none">
          <span className="h-10 px-4 rounded-xl bg-black/80 backdrop-blur-md border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xl group-hover:bg-black transition-colors">
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play</span>
          </span>
        </div>
      )}

      {pinMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-2 rounded-xl bg-black/90 text-white text-xs font-medium border border-white/25 pointer-events-none whitespace-nowrap shadow-lg">
          Tap anywhere on the frame to drop a review pin
        </div>
      )}

      {sceneComments.map((c, idx) => {
        const isSelected = c.id === selectedCommentId;
        return (
          <button
            key={c.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectComment(c.id);
            }}
            style={{ left: `${c.xPct}%`, top: `${c.yPct}%` }}
            title={`${c.sceneTitle} @ ${c.timeSec}s: ${c.text}`}
            className={`absolute -translate-x-1/2 -translate-y-1/2 size-7 rounded-full text-[11px] font-mono font-bold flex items-center justify-center shadow-lg border-2 transition-transform cursor-pointer ${
              c.resolved
                ? 'bg-neutral-800 text-neutral-300 border-white/60 opacity-85'
                : isSelected
                ? 'bg-white text-black border-black scale-115'
                : 'bg-black text-white border-white hover:scale-110'
            }`}
          >
            {idx + 1}
          </button>
        );
      })}
    </div>
  );
};
