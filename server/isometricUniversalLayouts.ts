import type {
  BlueprintLayer,
  BlueprintLayout,
  BlueprintPalette,
  IsometricBlueprint,
  ScenePrimitive,
} from './isometricBlueprintCompiler';

export interface PaletteTones {
  top: string;
  left: string;
  right: string;
  accent: string;
}

export const UNIVERSAL_PALETTES: Record<BlueprintPalette, PaletteTones> = {
  silicon: { top: '#e2e8f0', left: '#94a3b8', right: '#64748b', accent: '#38bdf8' },
  oxide: { top: '#bae6fd', left: '#38bdf8', right: '#0284c7', accent: '#7dd3fc' },
  copper: { top: '#fed7aa', left: '#f97316', right: '#c2410c', accent: '#fb923c' },
  gold: { top: '#fde68a', left: '#f59e0b', right: '#b45309', accent: '#fbbf24' },
  emerald: { top: '#a7f3d0', left: '#10b981', right: '#047857', accent: '#34d399' },
  crimson: { top: '#fecdd3', left: '#f43f5e', right: '#be123c', accent: '#fb7185' },
  steel: { top: '#d4d4d8', left: '#71717a', right: '#3f3f46', accent: '#a1a1aa' },
  violet: { top: '#ddd6fe', left: '#8b5cf6', right: '#5b21b6', accent: '#a78bfa' },
};

export interface CompiledSvgResult {
  svg: string;
  layerAnchors: Array<{
    id: string;
    label: string;
    x: number;
    y: number;
    flowStart: [number, number];
    flowEnd: [number, number];
  }>;
}

export interface CalloutAnchor {
  layer: BlueprintLayer;
  anchorX: number;
  anchorY: number;
  side: 'left' | 'right';
}

const COS30 = 0.8660254;
const SIN30 = 0.5;
const ISO_X_TOP_TAN = (3 * Math.PI) / 4;
const ISO_X_BOT_TAN = -Math.PI / 4;

function esc(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

function clip(raw: string, maxChars = 20): string {
  const s = String(raw || '').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars - 1).trim()}…`;
}

function pt(cx: number, cy: number, x: number, y: number, z: number): [number, number] {
  return [
    Math.round((cx + (x - y) * COS30) * 10) / 10,
    Math.round((cy + (x + y) * SIN30 - z) * 10) / 10,
  ];
}

function pts(list: Array<[number, number]>): string {
  return list.map(([px, py]) => `${px},${py}`).join(' ');
}

function pathPoly(list: Array<[number, number]>, close = true): string {
  if (!list.length) return '';
  return `M ${list.map(([px, py]) => `${px},${py}`).join(' L ')}${close ? ' Z' : ''}`;
}

function getTones(palette?: BlueprintPalette | string): PaletteTones {
  if (palette && palette in UNIVERSAL_PALETTES) {
    return UNIVERSAL_PALETTES[palette as BlueprintPalette];
  }
  return UNIVERSAL_PALETTES.silicon;
}

function findLayerForKeywords(
  layers: BlueprintLayer[],
  re: RegExp,
  fallbackIdx: number
): BlueprintLayer {
  const hit = layers.find((l) => re.test(`${l.id} ${l.label} ${l.detail}`));
  return hit || layers[Math.min(Math.max(0, fallbackIdx), layers.length - 1)] || layers[0];
}

// ---------- Core 30° Isometric Primitive Helpers ----------

export function renderBox(
  cx: number,
  cy: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  tones: PaletteTones,
  strokeWidth = 1.25,
  opacity = 1
): string {
  const t0 = pt(cx, cy, x0, y0, z1);
  const t1 = pt(cx, cy, x1, y0, z1);
  const t2 = pt(cx, cy, x1, y1, z1);
  const t3 = pt(cx, cy, x0, y1, z1);
  const b1 = pt(cx, cy, x1, y0, z0);
  const b2 = pt(cx, cy, x1, y1, z0);
  const b3 = pt(cx, cy, x0, y1, z0);
  const op = opacity < 0.999 ? ` opacity="${opacity}"` : '';
  return (
    `<g${op}>` +
    `<polygon points="${pts([t0, t1, t2, t3])}" fill="${tones.top}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>` +
    `<polygon points="${pts([t3, t2, b2, b3])}" fill="${tones.left}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>` +
    `<polygon points="${pts([t2, t1, b1, b2])}" fill="${tones.right}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>` +
    `</g>`
  );
}

/** Exact closed 30° isometric frustum / vertical cylinder along Z axis. */
export function renderFrustumZ(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z0: number,
  z1: number,
  r0: number,
  r1: number,
  tones: PaletteTones,
  opts?: { steps?: number; strokeWidth?: number; fillBody?: string; fillTop?: string; opacity?: number; cutaway?: boolean }
): string {
  const steps = opts?.steps ?? 28;
  const sw = opts?.strokeWidth ?? 1.25;
  const op = opts?.opacity !== undefined && opts.opacity < 0.999 ? ` opacity="${opts.opacity}"` : '';
  const bodyFill = opts?.fillBody || tones.left;
  const topFill = opts?.fillTop || tones.top;

  // Front-facing half of a Z-axis circle goes from -45° (x>0, y<0 -> right-most screen extreme)
  // through +45° (closest corner x>0, y>0) to +135° (left-most screen extreme).
  const aStart = -Math.PI / 4;
  const aEnd = (3 * Math.PI) / 4;
  const botArc: Array<[number, number]> = [];
  const topArc: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = aStart + ((aEnd - aStart) * i) / steps;
    botArc.push(pt(cx, cy, x + Math.cos(a) * r0, y + Math.sin(a) * r0, z0));
  }
  for (let i = steps; i >= 0; i--) {
    const a = aStart + ((aEnd - aStart) * i) / steps;
    topArc.push(pt(cx, cy, x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1));
  }

  const topCap: Array<[number, number]> = [];
  if (r1 > 0.4) {
    for (let i = 0; i <= steps; i++) {
      const a = (Math.PI * 2 * i) / steps;
      topCap.push(pt(cx, cy, x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1));
    }
  }

  // Right-side shading wedge for crisp 4-tone depth
  const shadeSteps = Math.max(8, Math.floor(steps / 2));
  const sBot: Array<[number, number]> = [];
  const sTop: Array<[number, number]> = [];
  for (let i = 0; i <= shadeSteps; i++) {
    const a = -Math.PI / 4 + ((Math.PI * 0.5) * i) / shadeSteps;
    sBot.push(pt(cx, cy, x + Math.cos(a) * r0, y + Math.sin(a) * r0, z0));
  }
  for (let i = shadeSteps; i >= 0; i--) {
    const a = -Math.PI / 4 + ((Math.PI * 0.5) * i) / shadeSteps;
    sTop.push(pt(cx, cy, x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1));
  }

  if (opts?.cutaway) {
    // Open front quadrant (-10° to +85°) revealing interior cavity wall
    const backArcBot: Array<[number, number]> = [];
    const backArcTop: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const a = (Math.PI * 0.55) + ((Math.PI * 1.45) * i) / steps;
      backArcBot.push(pt(cx, cy, x + Math.cos(a) * r0, y + Math.sin(a) * r0, z0));
    }
    for (let i = steps; i >= 0; i--) {
      const a = (Math.PI * 0.55) + ((Math.PI * 1.45) * i) / steps;
      backArcTop.push(pt(cx, cy, x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1));
    }
    const wallR0 = Math.max(2, r0 * 0.82);
    const wallR1 = Math.max(2, r1 * 0.82);
    const wLeft = [
      pt(cx, cy, x + Math.cos(Math.PI * 0.55) * r0, y + Math.sin(Math.PI * 0.55) * r0, z0),
      pt(cx, cy, x + Math.cos(Math.PI * 0.55) * wallR0, y + Math.sin(Math.PI * 0.55) * wallR0, z0),
      pt(cx, cy, x + Math.cos(Math.PI * 0.55) * wallR1, y + Math.sin(Math.PI * 0.55) * wallR1, z1),
      pt(cx, cy, x + Math.cos(Math.PI * 0.55) * r1, y + Math.sin(Math.PI * 0.55) * r1, z1),
    ];
    const wRight = [
      pt(cx, cy, x + Math.cos(0) * r0, y + Math.sin(0) * r0, z0),
      pt(cx, cy, x + Math.cos(0) * wallR0, y + Math.sin(0) * wallR0, z0),
      pt(cx, cy, x + Math.cos(0) * wallR1, y + Math.sin(0) * wallR1, z1),
      pt(cx, cy, x + Math.cos(0) * r1, y + Math.sin(0) * r1, z1),
    ];
    return (
      `<g${op}>` +
      `<path d="${pathPoly([...backArcBot, ...backArcTop])}" fill="${tones.right}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` +
      `<polygon points="${pts(wLeft)}" fill="${tones.top}" stroke="#18181b" stroke-width="${Math.max(0.9, sw * 0.85)}" stroke-linejoin="round"/>` +
      `<polygon points="${pts(wRight)}" fill="${tones.top}" stroke="#18181b" stroke-width="${Math.max(0.9, sw * 0.85)}" stroke-linejoin="round"/>` +
      `</g>`
    );
  }

  return (
    `<g${op}>` +
    `<path d="${pathPoly([...botArc, ...topArc])}" fill="${bodyFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` +
    `<path d="${pathPoly([...sBot, ...sTop])}" fill="${tones.right}" opacity="0.58"/>` +
    (topCap.length ? `<polygon points="${pts(topCap)}" fill="${topFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` : '') +
    `</g>`
  );
}

/** Exact closed 30° isometric cylinder extruded along the X axis. */
export function renderCylinderX(
  cx: number,
  cy: number,
  x0: number,
  x1: number,
  y: number,
  z: number,
  radius: number,
  tones: PaletteTones,
  opts?: { steps?: number; strokeWidth?: number; fillBody?: string; fillCap?: string; showFrontCap?: boolean; opacity?: number }
): string {
  const steps = opts?.steps ?? 28;
  const sw = opts?.strokeWidth ?? 1.25;
  const op = opts?.opacity !== undefined && opts.opacity < 0.999 ? ` opacity="${opts.opacity}"` : '';
  const bodyFill = opts?.fillBody || tones.left;
  const capFill = opts?.fillCap || tones.right;

  const backArc: Array<[number, number]> = [];
  const frontArc: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = ISO_X_BOT_TAN + ((ISO_X_TOP_TAN - ISO_X_BOT_TAN) * i) / steps;
    backArc.push(pt(cx, cy, x0, y + Math.cos(t) * radius, z + Math.sin(t) * radius));
  }
  for (let i = 0; i <= steps; i++) {
    const t = ISO_X_TOP_TAN + ((ISO_X_BOT_TAN - ISO_X_TOP_TAN) * i) / steps;
    frontArc.push(pt(cx, cy, x1, y + Math.cos(t) * radius, z + Math.sin(t) * radius));
  }

  const capPts: Array<[number, number]> = [];
  if (opts?.showFrontCap !== false) {
    for (let i = 0; i <= steps; i++) {
      const t = (Math.PI * 2 * i) / steps;
      capPts.push(pt(cx, cy, x1, y + Math.cos(t) * radius, z + Math.sin(t) * radius));
    }
  }

  return (
    `<g${op}>` +
    `<path d="${pathPoly([...backArc, ...frontArc])}" fill="${bodyFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` +
    (capPts.length ? `<polygon points="${pts(capPts)}" fill="${capFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` : '') +
    `</g>`
  );
}

/** Exact closed 30° isometric cylinder extruded along the Y axis (facing front-left). */
export function renderCylinderY(
  cx: number,
  cy: number,
  x: number,
  y0: number,
  y1: number,
  z: number,
  radius: number,
  tones: PaletteTones,
  opts?: { steps?: number; strokeWidth?: number; fillBody?: string; fillCap?: string; showFrontCap?: boolean; opacity?: number }
): string {
  const steps = opts?.steps ?? 28;
  const sw = opts?.strokeWidth ?? 1.25;
  const op = opts?.opacity !== undefined && opts.opacity < 0.999 ? ` opacity="${opts.opacity}"` : '';
  const bodyFill = opts?.fillBody || tones.right;
  const capFill = opts?.fillCap || tones.left;

  // Along Y axis: silhouette tangents at θ = π/4 and -3π/4 on the (x, z) circle.
  const tBot = -(3 * Math.PI) / 4;
  const tTop = Math.PI / 4;
  const backArc: Array<[number, number]> = [];
  const frontArc: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = tBot + ((tTop - tBot) * i) / steps;
    backArc.push(pt(cx, cy, x + Math.cos(t) * radius, y0, z + Math.sin(t) * radius));
  }
  for (let i = 0; i <= steps; i++) {
    const t = tTop + ((tBot - tTop) * i) / steps;
    frontArc.push(pt(cx, cy, x + Math.cos(t) * radius, y1, z + Math.sin(t) * radius));
  }

  const capPts: Array<[number, number]> = [];
  if (opts?.showFrontCap !== false) {
    for (let i = 0; i <= steps; i++) {
      const t = (Math.PI * 2 * i) / steps;
      capPts.push(pt(cx, cy, x + Math.cos(t) * radius, y1, z + Math.sin(t) * radius));
    }
  }

  return (
    `<g${op}>` +
    `<path d="${pathPoly([...backArc, ...frontArc])}" fill="${bodyFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` +
    (capPts.length ? `<polygon points="${pts(capPts)}" fill="${capFill}" stroke="#18181b" stroke-width="${sw}" stroke-linejoin="round"/>` : '') +
    `</g>`
  );
}

/** 3D isometric ring / bezel along Z or Y axis using an even-odd cutout polygon. */
export function renderRingZ(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke = '#18181b',
  strokeWidth = 1.15
): string {
  const steps = 36;
  const o: Array<[number, number]> = [];
  const inn: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * 2 * i) / steps;
    o.push(pt(cx, cy, x + Math.cos(a) * outerR, y + Math.sin(a) * outerR, z));
    inn.push(pt(cx, cy, x + Math.cos(a) * innerR, y + Math.sin(a) * innerR, z));
  }
  return `<path d="${pathPoly(o)} ${pathPoly(inn.reverse())}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`;
}

/** Open cutaway cooling-fin arc (matches cutaway cylinder wall opening). */
export function renderRingCutawayZ(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke = '#18181b',
  strokeWidth = 1.05
): string {
  const steps = 28;
  const a0 = Math.PI * 0.55;
  const a1 = Math.PI * 2.0;
  const o: Array<[number, number]> = [];
  const inn: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    o.push(pt(cx, cy, x + Math.cos(a) * outerR, y + Math.sin(a) * outerR, z));
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    inn.push(pt(cx, cy, x + Math.cos(a) * innerR, y + Math.sin(a) * innerR, z));
  }
  return `<path d="${pathPoly([...o, ...inn])}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`;
}

/** Rectangular 3D isometric pitched pyramid/roof primitive for houses, towers, monuments. */
export function renderPyramidZ(
  cx: number,
  cy: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  tones: PaletteTones,
  strokeWidth = 1.25
): string {
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const apex = pt(cx, cy, mx, my, z1);
  const c0 = pt(cx, cy, x0, y0, z0);
  const c1 = pt(cx, cy, x1, y0, z0);
  const c2 = pt(cx, cy, x1, y1, z0);
  const c3 = pt(cx, cy, x0, y1, z0);
  return (
    `<g>` +
    `<polygon points="${pts([c3, c2, apex])}" fill="${tones.left}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>` +
    `<polygon points="${pts([c2, c1, apex])}" fill="${tones.right}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>` +
    `<polygon points="${pts([c0, c1, apex])}" fill="${tones.top}" stroke="#18181b" stroke-width="${strokeWidth * 0.8}" stroke-linejoin="round" opacity="0.22"/>` +
    `<polygon points="${pts([c0, c3, apex])}" fill="${tones.top}" stroke="#18181b" stroke-width="${strokeWidth * 0.8}" stroke-linejoin="round" opacity="0.22"/>` +
    `</g>`
  );
}

export function renderGearZ(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z: number,
  rOuter: number,
  rInner: number,
  teeth: number,
  tones: PaletteTones,
  thickness = 5
): string {
  const makeTeeth = (zz: number): Array<[number, number]> => {
    const list: Array<[number, number]> = [];
    const total = teeth * 4;
    for (let i = 0; i < total; i++) {
      const a = (Math.PI * 2 * i) / total;
      const r = i % 4 === 1 || i % 4 === 2 ? rOuter : rOuter * 0.84;
      list.push(pt(cx, cy, x + Math.cos(a) * r, y + Math.sin(a) * r, zz));
    }
    return list;
  };
  const topPts = makeTeeth(z + thickness);
  const botPts = makeTeeth(z);
  const hub = pt(cx, cy, x, y, z + thickness);
  return (
    `<g>` +
    `<polygon points="${pts(botPts)}" fill="${tones.right}" stroke="#18181b" stroke-width="1" stroke-linejoin="round"/>` +
    `<polygon points="${pts(topPts)}" fill="${tones.top}" stroke="#18181b" stroke-width="1" stroke-linejoin="round"/>` +
    `<circle cx="${hub[0]}" cy="${hub[1]}" r="${Math.max(2.4, rInner * 0.65)}" fill="${tones.accent}" stroke="#18181b" stroke-width="1"/>` +
    `</g>`
  );
}

export function renderFanX(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  blades: number,
  tones: PaletteTones
): string {
  const parts: string[] = [];
  for (let i = 0; i < blades; i++) {
    const a0 = (Math.PI * 2 * i) / blades;
    const a1 = a0 + (Math.PI * 0.68) / blades;
    const p0 = pt(cx, cy, x - 3, y + Math.cos(a0) * radius * 0.25, z + Math.sin(a0) * radius * 0.25);
    const p1 = pt(cx, cy, x + 2, y + Math.cos(a0) * radius, z + Math.sin(a0) * radius);
    const p2 = pt(cx, cy, x + 4, y + Math.cos(a1) * radius, z + Math.sin(a1) * radius);
    const p3 = pt(cx, cy, x - 1, y + Math.cos(a1) * radius * 0.25, z + Math.sin(a1) * radius * 0.25);
    parts.push(
      `<polygon points="${pts([p0, p1, p2, p3])}" fill="${i % 2 === 0 ? tones.top : tones.left}" stroke="#18181b" stroke-width="0.95" stroke-linejoin="round"/>`
    );
  }
  const hub = pt(cx, cy, x + 3, y, z);
  parts.push(`<circle cx="${hub[0]}" cy="${hub[1]}" r="${Math.max(4, radius * 0.2)}" fill="${tones.right}" stroke="#18181b" stroke-width="1.1"/>`);
  return `<g>${parts.join('')}</g>`;
}

export function renderHelix(
  cx: number,
  cy: number,
  x: number,
  y: number,
  z0: number,
  z1: number,
  radius: number,
  turns: number,
  color: string,
  strokeWidth = 2.2
): string {
  const list: Array<[number, number]> = [];
  const samples = turns * 12;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const a = u * turns * Math.PI * 2;
    list.push(pt(cx, cy, x + Math.cos(a) * radius, y + Math.sin(a) * radius, z0 + u * (z1 - z0)));
  }
  return `<path d="${pathPoly(list, false)}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function renderSphereDot(
  sx: number,
  sy: number,
  r: number,
  tones: PaletteTones,
  strokeWidth = 1.25
): string {
  return (
    `<g>` +
    `<circle cx="${sx}" cy="${sy}" r="${r}" fill="${tones.left}" stroke="#18181b" stroke-width="${strokeWidth}"/>` +
    `<circle cx="${(sx - r * 0.28).toFixed(1)}" cy="${(sy - r * 0.28).toFixed(1)}" r="${(r * 0.45).toFixed(1)}" fill="${tones.top}" opacity="0.72"/>` +
    `<circle cx="${(sx - r * 0.34).toFixed(1)}" cy="${(sy - r * 0.34).toFixed(1)}" r="${Math.max(1.5, r * 0.16).toFixed(1)}" fill="#ffffff" opacity="0.82"/>` +
    `</g>`
  );
}

// ---------- Shared Header + Non-Crossing Callout Renderer ----------

function finalizeSvg(
  blueprint: IsometricBlueprint,
  bodyXml: string,
  defsXml: string,
  calloutsRaw: CalloutAnchor[],
  subtitleTag: string,
  flowEndpoints: { start: [number, number]; end: [number, number] },
  options?: { liveReadoutText?: string }
): CompiledSvgResult {
  const leftItems = calloutsRaw.filter((c) => c.side === 'left').sort((a, b) => a.anchorY - b.anchorY);
  const rightItems = calloutsRaw.filter((c) => c.side === 'right').sort((a, b) => a.anchorY - b.anchorY);

  while (leftItems.length > rightItems.length + 2) {
    const moved = leftItems.pop()!;
    moved.side = 'right';
    rightItems.push(moved);
    rightItems.sort((a, b) => a.anchorY - b.anchorY);
  }
  while (rightItems.length > leftItems.length + 2) {
    const moved = rightItems.pop()!;
    moved.side = 'left';
    leftItems.push(moved);
    leftItems.sort((a, b) => a.anchorY - b.anchorY);
  }

  const distributeY = (items: CalloutAnchor[]): number[] => {
    if (!items.length) return [];
    const topBound = 80;
    const bottomBound = 382;
    const minSpacing = 44;
    if (items.length === 1) return [clamp(items[0].anchorY, topBound, bottomBound)];
    const step = Math.max(minSpacing, Math.floor((bottomBound - topBound) / Math.max(1, items.length - 1)));
    const startY = Math.max(topBound, Math.round(230 - ((items.length - 1) * step) / 2));
    return items.map((_, i) => Math.min(bottomBound, startY + i * step));
  };

  const leftYs = distributeY(leftItems);
  const rightYs = distributeY(rightItems);
  const calloutXml: string[] = [];

  leftItems.forEach((item, i) => {
    const labelY = leftYs[i];
    const elbowX = Math.min(item.anchorX - 20, 210);
    const labelX = 12;
    const lineStartX = 176;
    const tones = getTones(item.layer.palette);
    calloutXml.push(
      `<g class="iso-callout" data-for="${esc(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${item.anchorX},${item.anchorY} ${elbowX},${labelY} ${lineStartX},${labelY}" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${item.anchorX}" cy="${item.anchorY}" r="3.4" fill="${tones.left}" stroke="#18181b" stroke-width="1.2"/>` +
        `<rect class="iso-callout-box" x="${labelX}" y="${labelY - 12}" width="${lineStartX - labelX - 4}" height="24" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1"/>` +
        `<circle cx="${labelX + 10}" cy="${labelY}" r="3.2" fill="${tones.left}"/>` +
        `<text class="iso-callout-text" x="${labelX + 19}" y="${labelY + 4}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="600" fill="#18181b">${esc(clip(item.layer.label, 20))}</text>` +
      `</g>`
    );
  });

  rightItems.forEach((item, i) => {
    const labelY = rightYs[i];
    const elbowX = Math.max(item.anchorX + 20, 550);
    const lineEndX = 584;
    const labelX = 588;
    const tones = getTones(item.layer.palette);
    calloutXml.push(
      `<g class="iso-callout" data-for="${esc(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${item.anchorX},${item.anchorY} ${elbowX},${labelY} ${lineEndX},${labelY}" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${item.anchorX}" cy="${item.anchorY}" r="3.4" fill="${tones.left}" stroke="#18181b" stroke-width="1.2"/>` +
        `<rect class="iso-callout-box" x="${labelX}" y="${labelY - 12}" width="160" height="24" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1"/>` +
        `<circle cx="${labelX + 10}" cy="${labelY}" r="3.2" fill="${tones.left}"/>` +
        `<text class="iso-callout-text" x="${labelX + 19}" y="${labelY + 4}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="600" fill="#18181b">${esc(clip(item.layer.label, 20))}</text>` +
      `</g>`
    );
  });

  const headerTag =
    `<g id="diagram-legend">` +
      `<text x="20" y="28" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="13.5" font-weight="700" fill="#18181b" class="iso-title">${esc(blueprint.title)}</text>` +
      (blueprint.subtitle
        ? `<text x="20" y="45" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="500" fill="#64748b" class="iso-subtitle">${esc(blueprint.subtitle)}</text>`
        : '') +
      (options?.liveReadoutText
        ? `<text id="iso-live-readout" x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" font-weight="600" fill="#fc4c01">${esc(options.liveReadoutText)}</text>`
        : `<text x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="10" font-weight="600" fill="#64748b" class="iso-subtitle">${esc(subtitleTag)}</text>`) +
    `</g>`;

  const svg =
    `<svg viewBox="0 0 760 440" xmlns="http://www.w3.org/2000/svg" aria-label="${esc(blueprint.title)}">` +
      (defsXml ? `<defs>${defsXml}</defs>` : '') +
      bodyXml +
      `<g id="callout-labels">${calloutXml.join('')}</g>` +
      headerTag +
    `</svg>`;

  return {
    svg,
    layerAnchors: calloutsRaw.map((c) => ({
      id: c.layer.id,
      label: c.layer.label,
      x: c.anchorX,
      y: c.anchorY,
      flowStart: flowEndpoints.start,
      flowEnd: flowEndpoints.end,
    })),
  };
}

// ---------- 1. ROCKET / SPACECRAFT / TOWER CUTAWAY ----------

export function compileRocketBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const cx = 380;
  const baseCy = isExploded ? 356 : 338;
  const exp = isExploded ? 18 : 0;

  const layers = blueprint.layers;
  const noseLayer = findLayerForKeywords(layers, /nose|fairing|payload|cone|capsule|warhead|tip|satellite/i, layers.length - 1);
  const oxLayer = findLayerForKeywords(layers, /lox|oxidizer|oxygen|upper\s*tank|cryo|tank\s*1/i, Math.max(0, layers.length - 2));
  const fuelLayer = findLayerForKeywords(layers, /fuel|rp-1|methane|hydrogen|kerosene|propellant|tank\s*2|booster/i, Math.floor(layers.length / 2));
  const engineLayer = findLayerForKeywords(layers, /engine|nozzle|bell|thruster|combust|turbopump|exhaust|plume/i, 0);
  const finLayer = findLayerForKeywords(layers, /fin|wing|stabiliz|interstage|avionics|hull|casing|shell|fuselage/i, 1);

  const defs =
    `<linearGradient id="rkt-body" x1="0%" y1="0%" x2="100%" y2="0%">` +
      `<stop offset="0%" stop-color="#f8fafc"/><stop offset="52%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/>` +
    `</linearGradient>` +
    `<linearGradient id="rkt-lox" x1="0%" y1="0%" x2="100%" y2="0%">` +
      `<stop offset="0%" stop-color="#e0f2fe"/><stop offset="60%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0369a1"/>` +
    `</linearGradient>` +
    `<linearGradient id="rkt-fuel" x1="0%" y1="0%" x2="100%" y2="0%">` +
      `<stop offset="0%" stop-color="#ffedd5"/><stop offset="55%" stop-color="#fb923c"/><stop offset="100%" stop-color="#c2410c"/>` +
    `</linearGradient>` +
    `<linearGradient id="rkt-flame" x1="0%" y1="0%" x2="0%" y2="100%">` +
      `<stop offset="0%" stop-color="#fef08a"/><stop offset="45%" stop-color="#f97316"/><stop offset="100%" stop-color="#ef4444" stop-opacity="0"/>` +
    `</linearGradient>`;

  // Ground shadow / launch pad glow
  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${baseCy + 42}" rx="74" ry="20" fill="#090a0d" opacity="0.12"/></g>`;

  // Exhaust flame plume
  const plumeTop = pt(cx, baseCy, 0, 0, -4);
  const plumeXml =
    `<polygon points="${plumeTop[0] - 20},${plumeTop[1]} ${plumeTop[0] + 20},${plumeTop[1]} ${plumeTop[0]},${plumeTop[1] + 54}" fill="url(#rkt-flame)" opacity="0.88"/>` +
    `<polygon points="${plumeTop[0] - 9},${plumeTop[1]} ${plumeTop[0] + 9},${plumeTop[1]} ${plumeTop[0]},${plumeTop[1] + 32}" fill="#ffffff" opacity="0.8"/>`;

  // Aerodynamic fins
  const finBack = pt(cx, baseCy, -32, -24, 18);
  const finLeftPts: Array<[number, number]> = [
    pt(cx, baseCy, -28, 22, 66),
    pt(cx, baseCy, -58, 42, 16),
    pt(cx, baseCy, -58, 42, 2),
    pt(cx, baseCy, -26, 20, 20),
  ];
  const finRightPts: Array<[number, number]> = [
    pt(cx, baseCy, 28, -22, 66),
    pt(cx, baseCy, 58, -42, 16),
    pt(cx, baseCy, 58, -42, 2),
    pt(cx, baseCy, 26, -20, 20),
  ];
  void finBack;

  const engineXml =
    `<g id="${esc(engineLayer.id)}" data-layer="${esc(engineLayer.label)}">` +
      plumeXml +
      renderFrustumZ(cx, baseCy, 0, 0, -4, 34, 24, 11, UNIVERSAL_PALETTES.steel, { strokeWidth: 1.3 }) +
      renderFrustumZ(cx, baseCy, 0, 0, 34, 52, 14, 20, UNIVERSAL_PALETTES.copper, { strokeWidth: 1.1 }) +
      renderRingZ(cx, baseCy, 0, 0, 22, 22, 17, '#fb923c', '#18181b', 0.9) +
    `</g>`;

  const fuelZ0 = 52 + exp;
  const fuelXml =
    `<g id="${esc(fuelLayer.id)}" data-layer="${esc(fuelLayer.label)}">` +
      `<polygon points="${pts(finLeftPts)}" fill="#334155" stroke="#18181b" stroke-width="1.25" stroke-linejoin="round"/>` +
      `<polygon points="${pts(finRightPts)}" fill="#1e293b" stroke="#18181b" stroke-width="1.25" stroke-linejoin="round"/>` +
      renderFrustumZ(cx, baseCy, 0, 0, fuelZ0, fuelZ0 + 68, 30, 30, UNIVERSAL_PALETTES.copper, { fillBody: 'url(#rkt-fuel)', strokeWidth: 1.3 }) +
      renderFrustumZ(cx, baseCy, 0, 0, fuelZ0, fuelZ0 + 68, 33, 33, UNIVERSAL_PALETTES.steel, { cutaway: true, strokeWidth: 1.25 }) +
      // Downcomer pipe
      renderFrustumZ(cx, baseCy, 14, -8, fuelZ0 - 2, fuelZ0 + 70, 3.2, 3.2, UNIVERSAL_PALETTES.gold, { strokeWidth: 0.9 }) +
    `</g>`;

  const interZ0 = fuelZ0 + 68 + exp * 0.7;
  const interXml =
    `<g id="${esc(finLayer.id)}" data-layer="${esc(finLayer.label)}">` +
      renderFrustumZ(cx, baseCy, 0, 0, interZ0, interZ0 + 18, 33, 33, UNIVERSAL_PALETTES.steel, { fillBody: '#27272a', fillTop: '#52525b', strokeWidth: 1.25 }) +
      renderRingZ(cx, baseCy, 0, 0, interZ0 + 18, 33, 27, '#71717a', '#18181b', 1) +
    `</g>`;

  const oxZ0 = interZ0 + 18 + exp * 0.7;
  const oxXml =
    `<g id="${esc(oxLayer.id)}" data-layer="${esc(oxLayer.label)}">` +
      renderFrustumZ(cx, baseCy, 0, 0, oxZ0, oxZ0 + 66, 30, 30, UNIVERSAL_PALETTES.oxide, { fillBody: 'url(#rkt-lox)', strokeWidth: 1.3 }) +
      renderFrustumZ(cx, baseCy, 0, 0, oxZ0, oxZ0 + 66, 33, 33, UNIVERSAL_PALETTES.silicon, { cutaway: true, strokeWidth: 1.25 }) +
    `</g>`;

  const noseZ0 = oxZ0 + 66 + exp;
  const noseXml =
    `<g id="${esc(noseLayer.id)}" data-layer="${esc(noseLayer.label)}">` +
      renderFrustumZ(cx, baseCy, 0, 0, noseZ0, noseZ0 + 26, 33, 25, UNIVERSAL_PALETTES.silicon, { fillBody: 'url(#rkt-body)', strokeWidth: 1.25 }) +
      renderBox(cx, baseCy, -7, 7, -7, 7, noseZ0 + 4, noseZ0 + 20, UNIVERSAL_PALETTES.gold, 0.95) +
      renderFrustumZ(cx, baseCy, 0, 0, noseZ0 + 26, noseZ0 + 74, 25, 0.8, UNIVERSAL_PALETTES.crimson, { fillBody: 'url(#rkt-body)', strokeWidth: 1.25 }) +
    `</g>`;

  const body = sh + engineXml + fuelXml + interXml + oxXml + noseXml;

  const anchorList: CalloutAnchor[] = layers.map((layer, idx) => {
    const txt = `${layer.id} ${layer.label}`.toLowerCase();
    if (/nose|fairing|payload|cone|capsule|tip|satellite/.test(txt)) {
      const [ax, ay] = pt(cx, baseCy, 18, -10, noseZ0 + 36);
      return { layer, anchorX: ax, anchorY: ay, side: 'right' };
    }
    if (/lox|oxidizer|oxygen|upper\s*tank|cryo|tank\s*1/.test(txt)) {
      const [ax, ay] = pt(cx, baseCy, -28, 14, oxZ0 + 36);
      return { layer, anchorX: ax, anchorY: ay, side: 'left' };
    }
    if (/fuel|rp-1|methane|hydrogen|kerosene|propellant|tank\s*2|booster/.test(txt)) {
      const [ax, ay] = pt(cx, baseCy, 28, -14, fuelZ0 + 36);
      return { layer, anchorX: ax, anchorY: ay, side: 'right' };
    }
    if (/engine|nozzle|bell|thruster|combust|turbopump|exhaust|plume/.test(txt)) {
      const [ax, ay] = pt(cx, baseCy, -20, 12, 18);
      return { layer, anchorX: ax, anchorY: ay, side: 'left' };
    }
    if (/interstage|avionics|ring|stage|grid/.test(txt)) {
      const [ax, ay] = pt(cx, baseCy, -28, 14, interZ0 + 10);
      return { layer, anchorX: ax, anchorY: ay, side: 'left' };
    }
    const zSpread = 22 + (idx / Math.max(1, layers.length - 1)) * (noseZ0 + 28);
    const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left';
    const [ax, ay] = pt(cx, baseCy, side === 'right' ? 28 : -28, side === 'right' ? -10 : 10, zSpread);
    return { layer, anchorX: ax, anchorY: ay, side };
  });

  return finalizeSvg(
    blueprint,
    body,
    defs,
    anchorList,
    '30° ISOMETRIC · ROCKET CUTAWAY',
    { start: pt(cx, baseCy, 0, 0, oxZ0 + 50), end: pt(cx, baseCy, 0, 0, -4) },
    options
  );
}

// ---------- 2. ENGINE (PISTON IC ENGINE + JET TURBOFAN) ----------

export function compileEngineBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const combined = `${blueprint.title} ${blueprint.subtitle || ''} ${blueprint.layers.map((l) => l.label).join(' ')}`;
  const isJet = /\b(jet|turbofan|turbojet|turboprop|turbine|compressor|afterburner|nacelle|fan\s*blade)\b/i.test(combined);
  const cx = 380;
  const cy = 228;
  const exp = isExploded ? 22 : 0;

  if (isJet) {
    // Horizontal Axial Turbofan Jet Engine Cutaway along X axis
    const defs =
      `<linearGradient id="jet-nacelle" x1="0%" y1="0%" x2="0%" y2="100%">` +
        `<stop offset="0%" stop-color="#e2e8f0"/><stop offset="50%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/>` +
      `</linearGradient>` +
      `<linearGradient id="jet-combust" x1="0%" y1="0%" x2="100%" y2="0%">` +
        `<stop offset="0%" stop-color="#fde047"/><stop offset="55%" stop-color="#f97316"/><stop offset="100%" stop-color="#dc2626"/>` +
      `</linearGradient>`;

    const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 98}" rx="126" ry="26" fill="#090a0d" opacity="0.12"/></g>`;
    const intakeRimPts: Array<[number, number]> = [];
    for (let i = 0; i <= 32; i++) {
      const a = (Math.PI * 2 * i) / 32;
      intakeRimPts.push(pt(cx, cy, -124 - exp, Math.cos(a) * 56, Math.sin(a) * 56));
    }
    const intake =
      renderCylinderX(cx, cy, -124 - exp, -72 - exp, 0, 0, 56, UNIVERSAL_PALETTES.steel, { fillBody: 'url(#jet-nacelle)', fillCap: '#1e293b', showFrontCap: false, strokeWidth: 1.3 }) +
      `<polygon points="${pts(intakeRimPts)}" fill="#1e293b" fill-opacity="0.32" stroke="#18181b" stroke-width="1.35"/>` +
      renderFanX(cx, cy, -98 - exp, 0, 0, 48, 12, UNIVERSAL_PALETTES.silicon);
    const comp =
      renderCylinderX(cx, cy, -68, -12, 0, 0, 38, UNIVERSAL_PALETTES.oxide, { fillBody: '#64748b', showFrontCap: false, strokeWidth: 1.15 }) +
      [-58, -42, -26].map((xx) => renderFanX(cx, cy, xx, 0, 0, 34, 14, UNIVERSAL_PALETTES.gold)).join('');
    const combustor =
      renderCylinderX(cx, cy, -10, 48, 0, 0, 32, UNIVERSAL_PALETTES.copper, { fillBody: 'url(#jet-combust)', fillCap: '#9a3412', showFrontCap: false, strokeWidth: 1.25 }) +
      renderCylinderX(cx, cy, -6, 44, 0, 0, 14, UNIVERSAL_PALETTES.gold, { fillBody: '#fef08a', showFrontCap: false, strokeWidth: 0.9 });
    const turbine =
      [-1, 1].map((i) => renderFanX(cx, cy, 62 + exp * 0.5 + i * 10, 0, 0, 36, 12, UNIVERSAL_PALETTES.crimson)).join('');
    const exhaust =
      renderCylinderX(cx, cy, 86 + exp, 134 + exp, 0, 0, 30, UNIVERSAL_PALETTES.steel, { fillBody: '#52525b', fillCap: '#27272a', strokeWidth: 1.3 }) +
      `<polygon points="${pt(cx, cy, 134 + exp, 0, 22)[0]},${pt(cx, cy, 134 + exp, 0, 22)[1]} ${pt(cx, cy, 134 + exp, 0, -22)[0]},${pt(cx, cy, 134 + exp, 0, -22)[1]} ${pt(cx, cy, 178 + exp, 0, 0)[0]},${pt(cx, cy, 178 + exp, 0, 0)[1]}" fill="url(#jet-combust)" opacity="0.72"/>`;

    const shaft = renderCylinderX(cx, cy, -110, 108, 0, 0, 7, UNIVERSAL_PALETTES.gold, { strokeWidth: 1 });
    const body = sh + intake + comp + combustor + shaft + turbine + exhaust;

    const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
      const t = `${layer.id} ${layer.label}`.toLowerCase();
      if (/fan|intake|inlet|nacelle|bypass/.test(t)) {
        const [x, y] = pt(cx, cy, -98 - exp, -20, 42);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/comp/.test(t)) {
        const [x, y] = pt(cx, cy, -42, -16, 34);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/combust|burn|fuel|ignit|chamber/.test(t)) {
        const [x, y] = pt(cx, cy, 20, -10, 30);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      if (/turb|rotor/.test(t)) {
        const [x, y] = pt(cx, cy, 66 + exp * 0.5, 0, 36);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      if (/exhaust|nozzle|cone|afterburn/.test(t)) {
        const [x, y] = pt(cx, cy, 118 + exp, 12, -18);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      const xPos = -80 + (idx / Math.max(1, blueprint.layers.length - 1)) * 180;
      const side: 'left' | 'right' = idx % 2 === 0 ? 'left' : 'right';
      const [x, y] = pt(cx, cy, xPos, 0, side === 'left' ? 32 : -26);
      return { layer, anchorX: x, anchorY: y, side };
    });

    return finalizeSvg(
      blueprint,
      body,
      defs,
      anchors,
      '30° ISOMETRIC · TURBOFAN CUTAWAY',
      { start: pt(cx, cy, -104, 0, 0), end: pt(cx, cy, 126, 0, 0) },
      options
    );
  }

  // Reciprocating Piston IC Engine Cutaway
  const baseCy = isExploded ? 298 : 284;
  const defs =
    `<linearGradient id="eng-flame" x1="0%" y1="0%" x2="0%" y2="100%">` +
      `<stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#fb923c"/><stop offset="100%" stop-color="#dc2626" stop-opacity="0.25"/>` +
    `</linearGradient>`;
  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${baseCy + 42}" rx="108" ry="26" fill="#090a0d" opacity="0.12"/></g>`;

  // Crankcase base + flywheel gear + crankshaft
  const crankBlock =
    renderBox(cx, baseCy, -68, 68, -48, 48, -10, 32, UNIVERSAL_PALETTES.steel, 1.35) +
    renderGearZ(cx, baseCy, -72, 0, 12, 22, 9, 10, UNIVERSAL_PALETTES.gold, 8);
  const crankShaft = renderCylinderX(cx, baseCy, -62, 66, 0, 12, 10, UNIVERSAL_PALETTES.steel, { strokeWidth: 1.2 });
  // Cutaway cylinder sleeve + open cutaway cooling fins (never occlude the piston & flame!)
  const cylZ0 = 32 + exp * 0.6;
  const cylBlock =
    renderFrustumZ(cx, baseCy, 0, 0, cylZ0, cylZ0 + 96, 48, 48, UNIVERSAL_PALETTES.silicon, { cutaway: true, strokeWidth: 1.35 }) +
    [16, 36, 56, 76].map((fz) => renderRingCutawayZ(cx, baseCy, 0, 0, cylZ0 + fz, 55, 48, '#cbd5e1', '#18181b', 0.95)).join('');
  // Combustion glow chamber above piston
  const combGlow = renderFrustumZ(cx, baseCy, 0, 0, cylZ0 + 54, cylZ0 + 90, 36, 36, UNIVERSAL_PALETTES.copper, { fillBody: 'url(#eng-flame)', fillTop: '#fef08a', strokeWidth: 0.9, opacity: 0.85 });
  // Piston crown + connecting rod
  const pistonZ = cylZ0 + 30 + (isExploded ? 12 : 0);
  const pCenter = pt(cx, baseCy, 0, 0, pistonZ + 8);
  const cCenter = pt(cx, baseCy, 8, 0, 12);
  const rod =
    `<line x1="${pCenter[0]}" y1="${pCenter[1]}" x2="${cCenter[0]}" y2="${cCenter[1]}" stroke="#cbd5e1" stroke-width="10" stroke-linecap="round"/>` +
    `<line x1="${pCenter[0]}" y1="${pCenter[1]}" x2="${cCenter[0]}" y2="${cCenter[1]}" stroke="#18181b" stroke-width="1.3" stroke-linecap="round"/>`;
  const piston =
    renderFrustumZ(cx, baseCy, 0, 0, pistonZ, pistonZ + 26, 36, 36, UNIVERSAL_PALETTES.silicon, { fillTop: '#e2e8f0', strokeWidth: 1.25 }) +
    renderRingZ(cx, baseCy, 0, 0, pistonZ + 20, 36.6, 33, '#fbbf24', '#18181b', 0.85) +
    renderRingZ(cx, baseCy, 0, 0, pistonZ + 14, 36.6, 33, '#94a3b8', '#18181b', 0.85);
  // Cylinder head + valves + spark plug
  const headZ = cylZ0 + 96 + exp;
  const head =
    renderBox(cx, baseCy, -56, 56, -50, 50, headZ, headZ + 22, UNIVERSAL_PALETTES.steel, 1.3) +
    renderFrustumZ(cx, baseCy, 0, 0, headZ + 18, headZ + 48, 7, 5, UNIVERSAL_PALETTES.gold, { strokeWidth: 1.1 }) +
    renderFrustumZ(cx, baseCy, -24, 0, headZ + 14, headZ + 38, 4.5, 4.5, UNIVERSAL_PALETTES.oxide, { strokeWidth: 1 }) +
    renderFrustumZ(cx, baseCy, 24, 0, headZ + 14, headZ + 38, 4.5, 4.5, UNIVERSAL_PALETTES.crimson, { strokeWidth: 1 }) +
    renderCylinderX(cx, baseCy, -92, -52, -10, headZ + 10, 11, UNIVERSAL_PALETTES.oxide, { strokeWidth: 1.1 }) +
    renderCylinderX(cx, baseCy, 52, 92, -10, headZ + 10, 11, UNIVERSAL_PALETTES.crimson, { strokeWidth: 1.1 });

  const body = sh + crankBlock + crankShaft + cylBlock + rod + combGlow + piston + head;

  const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
    const t = `${layer.id} ${layer.label}`.toLowerCase();
    if (/spark|ignit|plug|head|cam/.test(t)) {
      const [x, y] = pt(cx, baseCy, 0, -4, headZ + 38);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/valve|intake|exhaust|manifold|port/.test(t)) {
      const [x, y] = pt(cx, baseCy, -78, -10, headZ + 12);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/combust|chamber|flame|fuel/.test(t)) {
      const [x, y] = pt(cx, baseCy, 18, 12, cylZ0 + 74);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/piston|ring|crown/.test(t)) {
      const [x, y] = pt(cx, baseCy, 10, 26, pistonZ + 16);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/crank|shaft|rod|flywheel|gear|block/.test(t)) {
      const [x, y] = pt(cx, baseCy, 42, 34, 14);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    const side: 'left' | 'right' = idx % 2 === 0 ? 'left' : 'right';
    const [x, y] = pt(cx, baseCy, side === 'left' ? -36 : 36, 0, 24 + idx * 24);
    return { layer, anchorX: x, anchorY: y, side };
  });

  return finalizeSvg(
    blueprint,
    body,
    defs,
    anchors,
    '30° ISOMETRIC · ENGINE CUTAWAY',
    { start: pt(cx, baseCy, 0, 0, cylZ0 + 82), end: pt(cx, baseCy, 0, 0, 14) },
    options
  );
}

// ---------- 3. SCREEN / TV / MONITOR / SMARTPHONE / TABLET ----------

export function compileScreenBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const combined = `${blueprint.title} ${blueprint.subtitle || ''} ${blueprint.layers.map((l) => l.label).join(' ')}`;
  const isPhone = /\b(phone|smartphone|iphone|android|mobile|handset|pixel|galaxy)\b/i.test(combined);
  const cx = 382;
  const cy = isExploded ? 242 : 230;
  const exp = isExploded ? 28 : 0;

  const defs =
    `<linearGradient id="scr-oled" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="#0f172a"/><stop offset="42%" stop-color="#1d4ed8"/><stop offset="75%" stop-color="#7c3aed"/><stop offset="100%" stop-color="#0ea5e9"/>` +
    `</linearGradient>` +
    `<linearGradient id="scr-glass" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="#f0f9ff" stop-opacity="0.58"/><stop offset="100%" stop-color="#bae6fd" stop-opacity="0.22"/>` +
    `</linearGradient>`;

  if (isPhone) {
    // Sleek multi-layer exploded Smartphone cutaway stacked diagonally along Y axis (upright facing viewer!)
    const w = 52;
    const h = 104;
    const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 114}" rx="94" ry="20" fill="#090a0d" opacity="0.12"/></g>`;
    const dStep = isExploded ? 34 : 8;

    const yBack = -dStep * 1.5;
    const yBat = -dStep * 0.5;
    const yLogic = dStep * 0.5;
    const yDisp = dStep * 1.5;

    // 1. Rear titanium/glass backplate + camera bump
    const back =
      renderBox(cx, cy, -w, w, yBack - 4, yBack + 4, -h + 4, h - 4, UNIVERSAL_PALETTES.steel, 1.35) +
      renderBox(cx, cy, -w + 8, -10, yBack - 10, yBack - 3, h - 48, h - 10, UNIVERSAL_PALETTES.steel, 1.1) +
      renderCylinderY(cx, cy, -32, yBack - 13, yBack - 9, h - 22, 8.5, UNIVERSAL_PALETTES.silicon, { fillCap: '#0ea5e9', strokeWidth: 1 }) +
      renderCylinderY(cx, cy, -32, yBack - 13, yBack - 9, h - 40, 8.5, UNIVERSAL_PALETTES.silicon, { fillCap: '#0f172a', strokeWidth: 1 });

    // 2. Lithium-ion pouch battery
    const battery = renderBox(cx, cy, -w + 8, w - 8, yBat - 3, yBat + 3, -h + 18, 22, UNIVERSAL_PALETTES.emerald, 1.15);

    // 3. Logic board (PCB) + SoC chip + lower speaker/USB module (kept compact inside slab bounds)
    const pcb =
      renderBox(cx, cy, -w + 8, w - 8, yLogic - 2, yLogic + 2, 26, h - 14, UNIVERSAL_PALETTES.emerald, 1.1) +
      renderBox(cx, cy, -18, 18, yLogic, yLogic + 4, 42, 72, UNIVERSAL_PALETTES.gold, 1.1);

    // 4. OLED Display panel + Cover Glass + Dynamic Island
    const oPts = [
      pt(cx, cy, -w + 5, yDisp + 3, h - 10),
      pt(cx, cy, w - 5, yDisp + 3, h - 10),
      pt(cx, cy, w - 5, yDisp + 3, -h + 10),
      pt(cx, cy, -w + 5, yDisp + 3, -h + 10),
    ];
    const disp =
      renderBox(cx, cy, -w, w, yDisp - 3, yDisp + 3, -h + 4, h - 4, UNIVERSAL_PALETTES.silicon, 1.35) +
      `<polygon points="${pts(oPts)}" fill="url(#scr-oled)" stroke="#18181b" stroke-width="1"/>` +
      `<polygon points="${pts([oPts[0], oPts[1], oPts[2]])}" fill="url(#scr-glass)" opacity="0.48"/>` +
      renderBox(cx, cy, -14, 14, yDisp + 2.5, yDisp + 4.5, h - 22, h - 15, { top: '#09090b', left: '#09090b', right: '#09090b', accent: '#38bdf8' }, 0.8);

    const body = sh + back + battery + pcb + disp;

    const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
      const t = `${layer.id} ${layer.label}`.toLowerCase();
      if (/glass|oled|lcd|screen|display|panel|touch/.test(t)) {
        const [x, y] = pt(cx, cy, -w + 18, yDisp + 3, -44);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/chip|soc|cpu|logic|pcb|board|process|memory|motherboard/.test(t)) {
        const [x, y] = pt(cx, cy, 24, yLogic + 2, 58);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      if (/batt|power|cell|lithium/.test(t)) {
        const [x, y] = pt(cx, cy, w - 12, yBat + 3, -36);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      if (/cam|lens|sensor/.test(t)) {
        const [x, y] = pt(cx, cy, -32, yBack - 10, h - 22);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/chassis|frame|back|shell|titanium|body|housing|speaker|port/.test(t)) {
        const [x, y] = pt(cx, cy, w - 4, yBack + 2, 34);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left';
      const [x, y] = pt(cx, cy, side === 'right' ? w - 6 : -w + 6, side === 'right' ? yBat : yDisp, -40 + idx * 32);
      return { layer, anchorX: x, anchorY: y, side };
    });

    return finalizeSvg(
      blueprint,
      body,
      defs,
      anchors,
      '30° ISOMETRIC · SMARTPHONE CUTAWAY',
      { start: pt(cx, cy, -24, yLogic + 2, 56), end: pt(cx, cy, 24, yDisp + 3, -24) },
      options
    );
  }

  // Wide 16:9 TV / Monitor / Display Cutaway with pedestal stand
  const w = 108;
  const h = 64;
  const dStep = isExploded ? 36 : 10;
  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 114}" rx="120" ry="22" fill="#090a0d" opacity="0.12"/></g>`;
  const stand =
    renderBox(cx, cy, -42, 42, -26, 26, -h - 32, -h - 24, UNIVERSAL_PALETTES.steel, 1.25) +
    renderBox(cx, cy, -12, 12, -16, -2, -h - 24, -h + 4, UNIVERSAL_PALETTES.steel, 1.2);
  const backShell = renderBox(cx, cy, -w, w, -dStep * 1.4 - 6, -dStep * 1.4 + 4, -h, h, UNIVERSAL_PALETTES.steel, 1.35);
  const boardLayer =
    renderBox(cx, cy, -54, 54, -dStep * 0.45 - 3, -dStep * 0.45 + 3, -36, 36, UNIVERSAL_PALETTES.emerald, 1.15) +
    renderBox(cx, cy, -22, 16, -dStep * 0.45 + 2, -dStep * 0.45 + 6, -12, 18, UNIVERSAL_PALETTES.gold, 1.1) +
    renderBox(cx, cy, -94, -68, -dStep * 0.45 - 4, -dStep * 0.45 + 5, -h + 12, -h + 30, UNIVERSAL_PALETTES.copper, 1.05) +
    renderBox(cx, cy, 68, 94, -dStep * 0.45 - 4, -dStep * 0.45 + 5, -h + 12, -h + 30, UNIVERSAL_PALETTES.copper, 1.05);
  const backlight =
    renderBox(cx, cy, -w + 8, w - 8, dStep * 0.45 - 2, dStep * 0.45 + 2, -h + 8, h - 8, UNIVERSAL_PALETTES.oxide, 1.1, 0.86);
  const oPts = [
    pt(cx, cy, -w + 6, dStep * 1.4 + 4, h - 6),
    pt(cx, cy, w - 6, dStep * 1.4 + 4, h - 6),
    pt(cx, cy, w - 6, dStep * 1.4 + 4, -h + 6),
    pt(cx, cy, -w + 6, dStep * 1.4 + 4, -h + 6),
  ];
  const screenFront =
    renderBox(cx, cy, -w, w, dStep * 1.4 - 3, dStep * 1.4 + 3, -h, h, UNIVERSAL_PALETTES.silicon, 1.35) +
    `<polygon points="${pts(oPts)}" fill="url(#scr-oled)" stroke="#18181b" stroke-width="1"/>` +
    `<polygon points="${pts([oPts[0], oPts[1], oPts[2]])}" fill="url(#scr-glass)" opacity="0.44"/>` +
    // Subtle pixel scanline accents
    [-20, 0, 20]
      .map((zz) => {
        const a = pt(cx, cy, -w + 22, dStep * 1.4 + 4, zz);
        const b = pt(cx, cy, w - 22, dStep * 1.4 + 4, zz);
        return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#7dd3fc" stroke-width="0.9" stroke-opacity="0.35"/>`;
      })
      .join('');

  const body = sh + stand + backShell + boardLayer + backlight + screenFront;

  const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
    const t = `${layer.id} ${layer.label}`.toLowerCase();
    if (/panel|oled|lcd|screen|glass|display|pixel|polariz/.test(t)) {
      const [x, y] = pt(cx, cy, -w + 28, dStep * 1.4 + 4, -22);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/backlight|led|diffuser|light\s*guide/.test(t)) {
      const [x, y] = pt(cx, cy, 48, dStep * 0.45 + 2, 46);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/board|t-con|main|pcb|chip|soc|driver|power/.test(t)) {
      const [x, y] = pt(cx, cy, 12, -dStep * 0.45 + 4, 34);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/speaker|audio|sound/.test(t)) {
      const [x, y] = pt(cx, cy, 82, -dStep * 0.45 + 4, -h + 20);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/chassis|rear|back|shell|housing|stand|bezel/.test(t)) {
      const [x, y] = pt(cx, cy, w - 12, -dStep * 1.4 + 2, 40);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left';
    const [x, y] = pt(cx, cy, side === 'right' ? 62 : -62, 0, -24 + idx * 18);
    return { layer, anchorX: x, anchorY: y, side };
  });

  return finalizeSvg(
    blueprint,
    body,
    defs,
    anchors,
    '30° ISOMETRIC · DISPLAY CUTAWAY',
    { start: pt(cx, cy, -48, 0, 0), end: pt(cx, cy, 48, dStep * 1.2, 0) },
    options
  );
}

// ---------- 4. WATCH / CLOCK / GAUGE / CAMERA LENS ----------

export function compileDialBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const combined = `${blueprint.title} ${blueprint.subtitle || ''} ${blueprint.layers.map((l) => l.label).join(' ')}`;
  const isCameraLens = /\b(camera\s*lens|dslr|mirrorless|aperture|telephoto|optical\s*lens|zoom\s*lens|shutter|objective)\b/i.test(combined);
  const isWatch = /\b(watch|wristwatch|chronograph|rolex|mechanical\s*watch|smartwatch|tourbillon)\b/i.test(combined);
  const cx = 382;
  const cy = isExploded ? 268 : 254;
  const exp = isExploded ? 26 : 0;

  if (isCameraLens) {
    // Horizontal optical multi-element lens cutaway along X axis
    const defs =
      `<linearGradient id="lens-glass" x1="0%" y1="0%" x2="100%" y2="100%">` +
        `<stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.88"/><stop offset="55%" stop-color="#38bdf8" stop-opacity="0.45"/><stop offset="100%" stop-color="#6366f1" stop-opacity="0.65"/>` +
      `</linearGradient>`;
    const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 68}" rx="128" ry="24" fill="#090a0d" opacity="0.12"/></g>`;
    const barrelBack = renderCylinderX(cx, cy, -110 - exp * 0.6, -68 - exp * 0.6, 0, 0, 46, UNIVERSAL_PALETTES.steel, { strokeWidth: 1.3 });
    const sensor = renderBox(cx, cy, -118 - exp, -110 - exp, -24, 24, -18, 18, UNIVERSAL_PALETTES.gold, 1.15);
    const lens1 = renderCylinderX(cx, cy, -52, -38, 0, 0, 40, UNIVERSAL_PALETTES.oxide, { fillBody: 'url(#lens-glass)', fillCap: 'url(#lens-glass)', strokeWidth: 1.1 });
    const iris = renderFanX(cx, cy, 0, 0, 0, 42, 8, UNIVERSAL_PALETTES.steel);
    const lens2 = renderCylinderX(cx, cy, 34, 48, 0, 0, 44, UNIVERSAL_PALETTES.oxide, { fillBody: 'url(#lens-glass)', fillCap: 'url(#lens-glass)', strokeWidth: 1.1 });
    const frontBarrel = renderCylinderX(cx, cy, 62 + exp * 0.6, 108 + exp * 0.6, 0, 0, 52, UNIVERSAL_PALETTES.steel, { fillCap: 'url(#lens-glass)', strokeWidth: 1.35 });
    const focusRing = renderRingZ(cx, cy, 80, 0, 0, 0, 0, 'none', 'none', 0);
    void focusRing;
    const body = sh + sensor + barrelBack + lens1 + iris + lens2 + frontBarrel;

    const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
      const t = `${layer.id} ${layer.label}`.toLowerCase();
      if (/sensor|cmos|ccd|back|mount/.test(t)) {
        const [x, y] = pt(cx, cy, -112 - exp, 0, 12);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/rear|element|glass|doublet|optic/.test(t)) {
        const [x, y] = pt(cx, cy, -44, -10, 28);
        return { layer, anchorX: x, anchorY: y, side: 'left' };
      }
      if (/iris|aperture|blade|diaphragm|shutter/.test(t)) {
        const [x, y] = pt(cx, cy, 0, 0, -24);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      if (/front|barrel|hood|ring|focus|zoom/.test(t)) {
        const [x, y] = pt(cx, cy, 86 + exp * 0.6, 12, 30);
        return { layer, anchorX: x, anchorY: y, side: 'right' };
      }
      const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left';
      const xp = -95 + (idx / Math.max(1, blueprint.layers.length - 1)) * 185;
      const [x, y] = pt(cx, cy, xp, side === 'left' ? -18 : 18, side === 'left' ? 38 : -32);
      return { layer, anchorX: x, anchorY: y, side };
    });
    return finalizeSvg(
      blueprint,
      body,
      defs,
      anchors,
      '30° ISOMETRIC · OPTICS CUTAWAY',
      { start: pt(cx, cy, 104, 0, 0), end: pt(cx, cy, -108, 0, 0) },
      options
    );
  }

  // Classic Mechanical Watch / Wall Clock Isometric Exploded Cutaway
  const defs =
    `<linearGradient id="wtc-crystal" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="#f0f9ff" stop-opacity="0.62"/><stop offset="100%" stop-color="#7dd3fc" stop-opacity="0.22"/>` +
    `</linearGradient>` +
    `<linearGradient id="wtc-case" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="#f4f4f5"/><stop offset="52%" stop-color="#a1a1aa"/><stop offset="100%" stop-color="#3f3f46"/>` +
    `</linearGradient>`;

  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 62}" rx="108" ry="44" fill="#090a0d" opacity="0.12"/></g>`;
  const r = 74;

  // Watch strap lugs if watch
  const lugs = isWatch
    ? renderBox(cx, cy, -24, 24, -108, -68, -6, 18, UNIVERSAL_PALETTES.steel, 1.2) +
      renderBox(cx, cy, -24, 24, 68, 108, -6, 18, UNIVERSAL_PALETTES.steel, 1.2)
    : '';

  // 1. Lower machined caseback + crown at 3 o'clock
  const caseXml =
    lugs +
    renderFrustumZ(cx, cy, 0, 0, -6, 26, r, r, UNIVERSAL_PALETTES.steel, { fillBody: 'url(#wtc-case)', fillTop: '#e4e4e7', strokeWidth: 1.35 }) +
    renderCylinderX(cx, cy, r - 4, r + 20, 0, 10, 11, UNIVERSAL_PALETTES.gold, { strokeWidth: 1.15 });

  // 2. Exposed brass mechanical gear train + balance wheel + coiled mainspring
  const movZ = 24 + exp * 0.8;
  const movXml =
    renderFrustumZ(cx, cy, 0, 0, movZ - 4, movZ + 4, r - 10, r - 10, UNIVERSAL_PALETTES.steel, { fillBody: '#3f3f46', fillTop: '#27272a', strokeWidth: 1.1 }) +
    renderGearZ(cx, cy, -24, -14, movZ + 2, 24, 8, 12, UNIVERSAL_PALETTES.gold, 5) +
    renderGearZ(cx, cy, 18, -16, movZ + 4, 20, 7, 10, UNIVERSAL_PALETTES.copper, 5) +
    renderGearZ(cx, cy, 2, 24, movZ + 4, 18, 6, 9, UNIVERSAL_PALETTES.gold, 5) +
    renderRingZ(cx, cy, -22, 24, movZ + 11, 16, 11, '#f59e0b', '#18181b', 1);

  // 3. Cutaway dial face with 12 hour markers + hands
  const dialZ = movZ + 16 + exp;
  const ticks: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12;
    const p0 = pt(cx, cy, Math.cos(a) * (r - 18), Math.sin(a) * (r - 18), dialZ + 2);
    const p1 = pt(cx, cy, Math.cos(a) * (r - 10), Math.sin(a) * (r - 10), dialZ + 2);
    ticks.push(`<line x1="${p0[0]}" y1="${p0[1]}" x2="${p1[0]}" y2="${p1[1]}" stroke="#18181b" stroke-width="${i % 3 === 0 ? 2.2 : 1.2}" stroke-linecap="round"/>`);
  }
  const cHand = pt(cx, cy, 0, 0, dialZ + 5);
  const hrTip = pt(cx, cy, -24, -22, dialZ + 5);
  const mnTip = pt(cx, cy, 32, -26, dialZ + 6);
  const scTip = pt(cx, cy, 18, 42, dialZ + 7);
  const dialXml =
    // Semi-transparent cutaway dial so gears stay visible underneath!
    renderRingZ(cx, cy, 0, 0, dialZ, r - 2, r - 12, '#d4d4d8', '#18181b', 1.2) +
    ticks.join('') +
    `<line x1="${cHand[0]}" y1="${cHand[1]}" x2="${hrTip[0]}" y2="${hrTip[1]}" stroke="#18181b" stroke-width="3.2" stroke-linecap="round"/>` +
    `<line x1="${cHand[0]}" y1="${cHand[1]}" x2="${mnTip[0]}" y2="${mnTip[1]}" stroke="#18181b" stroke-width="2.2" stroke-linecap="round"/>` +
    `<line x1="${cHand[0]}" y1="${cHand[1]}" x2="${scTip[0]}" y2="${scTip[1]}" stroke="#fc4c01" stroke-width="1.3" stroke-linecap="round"/>` +
    `<circle cx="${cHand[0]}" cy="${cHand[1]}" r="3.4" fill="#fc4c01" stroke="#18181b" stroke-width="0.9"/>`;

  // 4. Domed sapphire crystal + stepped bezel (light transparency so dial hands & gear train read crisply)
  const glassZ = dialZ + 18 + exp;
  const crystalXml =
    renderFrustumZ(cx, cy, 0, 0, glassZ - 4, glassZ + 4, r - 2, r - 2, UNIVERSAL_PALETTES.oxide, { fillBody: 'url(#wtc-crystal)', fillTop: 'url(#wtc-crystal)', opacity: 0.34, strokeWidth: 1.05 }) +
    renderRingZ(cx, cy, 0, 0, glassZ + 4, r + 2, r - 9, '#f4f4f5', '#18181b', 1.2);

  const body = sh + caseXml + movXml + dialXml + crystalXml;

  const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
    const t = `${layer.id} ${layer.label}`.toLowerCase();
    if (/crystal|glass|bezel|cover/.test(t)) {
      const [x, y] = pt(cx, cy, -r * 0.68, -r * 0.45, glassZ + 4);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/hand|dial|face|index|hour|minute|second/.test(t)) {
      const [x, y] = pt(cx, cy, 32, -26, dialZ + 6);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/gear|train|escap|balance|wheel|spring|movement|rotor|jewel/.test(t)) {
      const [x, y] = pt(cx, cy, -24, 24, movZ + 8);
      return { layer, anchorX: x, anchorY: y, side: 'left' };
    }
    if (/crown|stem|winder|button/.test(t)) {
      const [x, y] = pt(cx, cy, r + 14, 0, 10);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    if (/case|back|housing|lug|strap|frame/.test(t)) {
      const [x, y] = pt(cx, cy, 42, 58, 8);
      return { layer, anchorX: x, anchorY: y, side: 'right' };
    }
    const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left';
    const [x, y] = pt(cx, cy, side === 'right' ? 48 : -48, 0, 10 + idx * 18);
    return { layer, anchorX: x, anchorY: y, side };
  });

  return finalizeSvg(
    blueprint,
    body,
    defs,
    anchors,
    isWatch ? '30° ISOMETRIC · WATCH CUTAWAY' : '30° ISOMETRIC · CLOCK CUTAWAY',
    { start: pt(cx, cy, -22, 24, movZ + 11), end: pt(cx, cy, 32, -26, dialZ + 6) },
    options
  );
}

// ---------- 5. SPHERE / PLANET / ATOM / CELL / EYE / GLOBE ----------

export function compileSphereBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const combined = `${blueprint.title} ${blueprint.subtitle || ''} ${blueprint.layers.map((l) => l.label).join(' ')}`;
  const isAtom = /\b(atom|electron|proton|neutron|orbital|nucleus|bohr|quantum)\b/i.test(combined);
  const cx = 380;
  const cy = 224;
  const R = 108;

  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + R + 32}" rx="98" ry="20" fill="#090a0d" opacity="0.12"/></g>`;
  const layers = blueprint.layers;
  const n = Math.max(2, layers.length);

  if (isAtom) {
    const orbits = [
      { rx: 126, ry: 44, rot: -26, col: '#38bdf8' },
      { rx: 126, ry: 44, rot: 34, col: '#8b5cf6' },
      { rx: 122, ry: 42, rot: 88, col: '#10b981' },
    ];
    const orbitXml = orbits
      .map(
        (o, idx) =>
          `<g transform="rotate(${o.rot} ${cx} ${cy})">` +
            `<ellipse cx="${cx}" cy="${cy}" rx="${o.rx}" ry="${o.ry}" fill="none" stroke="${o.col}" stroke-width="2" stroke-dasharray="6 4"/>` +
            `<circle cx="${cx + o.rx * (idx === 0 ? 0.85 : -0.75)}" cy="${cy + o.ry * (idx === 1 ? 0.65 : -0.52)}" r="8" fill="${o.col}" stroke="#18181b" stroke-width="1.2"/>` +
          `</g>`
      )
      .join('');
    const nuc =
      renderSphereDot(cx - 14, cy - 8, 17, UNIVERSAL_PALETTES.crimson) +
      renderSphereDot(cx + 12, cy - 10, 17, UNIVERSAL_PALETTES.silicon) +
      renderSphereDot(cx - 4, cy + 12, 17, UNIVERSAL_PALETTES.crimson) +
      renderSphereDot(cx + 10, cy + 10, 15, UNIVERSAL_PALETTES.silicon);
    const body = sh + orbitXml + nuc;
    const anchors: CalloutAnchor[] = layers.map((layer, idx) => {
      const side: 'left' | 'right' = idx % 2 === 0 ? 'left' : 'right';
      const ang = (idx / n) * Math.PI * 1.4 - 0.6;
      const rr = /electron|orbit|shell|cloud/i.test(layer.label) ? 105 : 22;
      return {
        layer,
        anchorX: Math.round(cx + (side === 'right' ? Math.abs(Math.cos(ang)) : -Math.abs(Math.cos(ang))) * rr),
        anchorY: Math.round(cy + Math.sin(ang) * (rr * 0.6)),
        side,
      };
    });
    return finalizeSvg(
      blueprint,
      body,
      '',
      anchors,
      '30° ISOMETRIC · ORBITAL MODEL',
      { start: [cx - 100, cy - 28], end: [cx + 100, cy + 28] },
      options
    );
  }

  // Concentric cutaway sphere (Earth, Sun, Cell, Eye, Globe, Planet, Fruit, Ball)
  // Full outer sphere with clean front-right 90° isometric quadrant cutaway revealing concentric layers!
  const outerLayer = layers[layers.length - 1];
  const outerTones = getTones(outerLayer.palette);
  const wedgeShift = isExploded ? 18 : 0;

  const concentricSlices: string[] = [];
  // Draw outer sphere first
  concentricSlices.push(
    `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${outerTones.left}" stroke="#18181b" stroke-width="1.5"/>` +
    `<circle cx="${cx - 28}" cy="${cy - 30}" r="${R * 0.62}" fill="${outerTones.top}" opacity="0.45"/>`
  );

  // Clean dark cutaway cavity in upper-right / front-right quadrant
  const cutPath = `M ${cx},${cy} L ${cx},${cy - R} A ${R} ${R} 0 0 1 ${cx + R},${cy} Z`;
  concentricSlices.push(`<path d="${cutPath}" fill="#0f172a" stroke="#18181b" stroke-width="1.4" stroke-linejoin="round"/>`);

  // Concentric glowing quarter-disc layers from largest (mantle) down to inner core!
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    const t = getTones(l.palette);
    const rr = Math.max(18, (R * (i + 1)) / layers.length);
    const ox = isExploded ? i * 3 : 0;
    const oy = isExploded ? -i * 2 : 0;
    concentricSlices.push(
      `<path d="M ${cx + ox},${cy + oy} L ${cx + ox},${cy + oy - rr} A ${rr} ${rr} 0 0 1 ${cx + ox + rr},${cy + oy} Z" fill="${t.left}" stroke="#18181b" stroke-width="1.15" stroke-linejoin="round"/>`
    );
  }
  // Core orb seated right at the center corner
  const coreTones = getTones(layers[0].palette);
  concentricSlices.push(renderSphereDot(cx + wedgeShift * 0.15, cy - wedgeShift * 0.1, Math.max(20, R / layers.length + 6), coreTones, 1.3));

  const body = sh + concentricSlices.join('');

  const anchors: CalloutAnchor[] = layers.map((layer, idx) => {
    const t = `${layer.id} ${layer.label}`.toLowerCase();
    if (/inner/.test(t) || idx === 0) {
      return { layer, anchorX: cx + 8, anchorY: cy + 6, side: 'right' };
    }
    if (idx === layers.length - 1 || /crust|surface|shell|membrane/.test(t)) {
      return { layer, anchorX: Math.round(cx - R * 0.72), anchorY: Math.round(cy - R * 0.32), side: 'left' };
    }
    const rr = (R * (idx + 0.55)) / layers.length;
    const ang = -Math.PI * 0.14 - (idx / Math.max(1, layers.length)) * (Math.PI * 0.28);
    return {
      layer,
      anchorX: Math.round(cx + Math.cos(ang) * rr),
      anchorY: Math.round(cy + Math.sin(ang) * rr),
      side: idx % 2 === 1 ? 'right' : 'left',
    };
  });

  return finalizeSvg(
    blueprint,
    body,
    '',
    anchors,
    '30° ISOMETRIC · SPHERE CUTAWAY',
    { start: [cx, cy], end: [cx + R * 0.78, cy - R * 0.4] },
    options
  );
}

// ---------- 6. UNIVERSAL FREEFORM 3D ISOMETRIC SCENE COMPOSER ----------

export function compileSceneBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const prims = Array.isArray(blueprint.primitives) ? blueprint.primitives.slice(0, 48) : [];
  const cx = 380;
  const cy = 248;

  if (prims.length === 0) {
    return compileSphereBlueprintToSvg(blueprint, options);
  }

  // Painter's algorithm depth sort: vertical base Z dominates slightly so floors/bases never occlude walls/structures seated atop them
  const depthOf = (p: ScenePrimitive): number => {
    const x = Number(p.x ?? 0);
    const y = Number(p.y ?? 0);
    const z = Number(p.z ?? 0);
    const h = Number(p.h ?? 24);
    return (z + h * 0.45) * 1.65 + (x + y) * 0.72;
  };
  const sorted = prims.slice().sort((a, b) => depthOf(a) - depthOf(b));

  const sh = `<g id="ground-shadow"><ellipse cx="${cx}" cy="${cy + 108}" rx="122" ry="28" fill="#090a0d" opacity="0.11"/></g>`;
  const layerBounds = new Map<string, { sx: number; sy: number; count: number }>();

  const drawn = sorted.map((p) => {
    const tones = getTones(p.palette);
    const ex = isExploded ? Number(p.explodeX ?? 0) : 0;
    const ey = isExploded ? Number(p.explodeY ?? 0) : 0;
    const ez = isExploded ? Number(p.explodeZ ?? 0) : 0;
    const x = clamp(Number(p.x ?? 0), -160, 160) + ex;
    const y = clamp(Number(p.y ?? 0), -160, 160) + ey;
    const z = clamp(Number(p.z ?? 0), -120, 180) + ez;
    const w = clamp(Number(p.w ?? 36), 4, 240);
    const d = clamp(Number(p.d ?? 36), 4, 240);
    const h = clamp(Number(p.h ?? 24), 4, 240);
    const r = clamp(Number(p.r ?? 22), 2, 130);
    const r2 = clamp(Number(p.r2 ?? r), 0.5, 130);
    const op = p.opacity !== undefined ? clamp(Number(p.opacity), 0.12, 1) : 1;

    const [sx, sy] = pt(cx, cy, x, y, z + h * 0.35);
    const lid = p.layerId || blueprint.layers[0]?.id || 'scene';
    const prev = layerBounds.get(lid);
    if (prev) {
      prev.sx += sx;
      prev.sy += sy;
      prev.count += 1;
    } else {
      layerBounds.set(lid, { sx, sy, count: 1 });
    }

    let shapeSvg = '';
    switch (p.kind) {
      case 'box':
      case 'cutaway_box':
        shapeSvg = renderBox(cx, cy, x - w / 2, x + w / 2, y - d / 2, y + d / 2, z, z + h, tones, 1.25, op);
        break;
      case 'cyl_z':
      case 'frustum_z':
        shapeSvg = renderFrustumZ(cx, cy, x, y, z, z + h, r, r2, tones, { opacity: op });
        break;
      case 'cutaway_cyl_z':
        shapeSvg = renderFrustumZ(cx, cy, x, y, z, z + h, r, r2, tones, { cutaway: true, opacity: op });
        break;
      case 'cone_z':
        shapeSvg = renderFrustumZ(cx, cy, x, y, z, z + h, r, 0.8, tones, { opacity: op });
        break;
      case 'pyramid_z':
        shapeSvg = renderPyramidZ(cx, cy, x - w / 2, x + w / 2, y - d / 2, y + d / 2, z, z + h, tones, 1.25);
        break;
      case 'cyl_x':
        shapeSvg = renderCylinderX(cx, cy, x - w / 2, x + w / 2, y, z, r, tones, { opacity: op });
        break;
      case 'cyl_y':
        shapeSvg = renderCylinderY(cx, cy, x, y - d / 2, y + d / 2, z, r, tones, { opacity: op });
        break;
      case 'ring_z':
        shapeSvg = renderRingZ(cx, cy, x, y, z, r, Math.max(2, r * 0.72), tones.top);
        break;
      case 'gear_z':
        shapeSvg = renderGearZ(cx, cy, x, y, z, r, Math.max(4, r * 0.35), clamp(Math.round(Number(p.count ?? 10)), 6, 18), tones, clamp(h, 3, 14));
        break;
      case 'fan_x':
        shapeSvg = renderFanX(cx, cy, x, y, z, r, clamp(Math.round(Number(p.count ?? 8)), 4, 16), tones);
        break;
      case 'helix_z':
        shapeSvg = renderHelix(cx, cy, x, y, z, z + h, r, clamp(Math.round(Number(p.count ?? 4)), 2, 10), tones.accent, 2.4);
        break;
      case 'sphere':
      case 'dome_z':
        shapeSvg = renderSphereDot(sx, sy, r, tones);
        break;
      case 'wire': {
        const [tx, ty] = pt(cx, cy, Number(p.x2 ?? x + 28) + ex, Number(p.y2 ?? y) + ey, Number(p.z2 ?? z + 18) + ez);
        shapeSvg = `<line x1="${sx}" y1="${sy}" x2="${tx}" y2="${ty}" stroke="${tones.accent}" stroke-width="2" stroke-dasharray="4 3" stroke-linecap="round"/>`;
        break;
      }
      default:
        shapeSvg = renderBox(cx, cy, x - w / 2, x + w / 2, y - d / 2, y + d / 2, z, z + h, tones, 1.25, op);
    }

    return `<g id="${esc(lid)}" data-layer="${esc(p.label || lid)}">${shapeSvg}</g>`;
  });

  const anchors: CalloutAnchor[] = blueprint.layers.map((layer, idx) => {
    const b = layerBounds.get(layer.id);
    const ax = b ? Math.round(b.sx / b.count) : cx;
    const ay = b ? Math.round(b.sy / b.count) : 130 + idx * 40;
    const side: 'left' | 'right' = ax >= cx ? 'right' : 'left';
    return { layer, anchorX: ax, anchorY: ay, side };
  });

  return finalizeSvg(
    blueprint,
    sh + drawn.join(''),
    '',
    anchors,
    '30° ISOMETRIC · CUSTOM 3D SCENE',
    { start: [cx - 60, cy], end: [cx + 60, cy - 30] },
    options
  );
}

// ---------- Subject Auto-Detection ----------

export const LAYOUT_DETECT_PATTERNS: Array<{ layout: BlueprintLayout; re: RegExp }> = [
  {
    layout: 'rocket',
    re: /\b(rocket|missile|spacecraft|starship|falcon\s*9|saturn\s*v|booster|launch\s*vehicle|shuttle|space\s*capsule|nuclear\s*reactor|lighthouse|silo)\b/i,
  },
  {
    layout: 'engine',
    re: /\b(engine|piston|internal\s*combustion|v8|v6|4-stroke|four-stroke|two-stroke|turbofan|turbojet|jet\s*engine|turbine|carburetor|crankshaft|compressor|alternator|diesel)\b/i,
  },
  {
    layout: 'screen',
    re: /\b(tv|television|smart\s*tv|oled|qled|lcd\s*monitor|monitor|display\s*panel|smartphone|iphone|android\s*phone|mobile\s*phone|phone\s*cutaway|tablet|ipad|laptop|screen)\b/i,
  },
  {
    layout: 'dial',
    re: /\b(watch|wristwatch|chronograph|smartwatch|pocket\s*watch|tourbillon|clock|wall\s*clock|alarm\s*clock|speedometer|compass|gauge|camera\s*lens|dslr\s*lens|mirrorless\s*lens|aperture|telephoto)\b/i,
  },
  {
    layout: 'sphere',
    re: /\b(planet|earth|mars|sun|jupiter|saturn|globe|solar\s*core|atom|electron|orbital|bohr\s*model|animal\s*cell|plant\s*cell|cell\s*structure|eyeball|human\s*eye|eye\s*anatomy|brain\s*core|volcano\s*core|sphere)\b/i,
  },
];

export function detectUniversalLayout(blueprint: IsometricBlueprint): BlueprintLayout | null {
  if (
    blueprint.layout &&
    blueprint.layout !== 'stack' &&
    blueprint.layout !== 'tube'
  ) {
    return blueprint.layout;
  }
  if (Array.isArray(blueprint.primitives) && blueprint.primitives.length >= 2) {
    return 'scene';
  }
  if (blueprint.layout === 'stack') return null;
  const combined = `${blueprint.title} ${blueprint.subtitle || ''} ${blueprint.layers.map((l) => l.label).join(' ')}`;
  for (const entry of LAYOUT_DETECT_PATTERNS) {
    if (entry.re.test(combined)) return entry.layout;
  }
  return null;
}
