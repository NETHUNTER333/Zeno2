export type BlueprintPalette =
  | 'silicon'
  | 'oxide'
  | 'copper'
  | 'gold'
  | 'emerald'
  | 'crimson'
  | 'steel'
  | 'violet';

export type BlueprintShape =
  | 'slab'
  | 'cutaway_block'
  | 'ridge'
  | 'wells'
  | 'pins'
  | 'core'
  | 'fins';

export type ControlEffect =
  | 'explode'
  | 'flow_intensity'
  | 'cutaway_depth'
  | 'layer_scale'
  | 'thermal_glow';

export interface BlueprintLayer {
  id: string;
  label: string;
  detail: string;
  palette: BlueprintPalette;
  shape: BlueprintShape;
  thickness: number;
  widthRatio?: number;
  depthRatio?: number;
  xOffset?: number;
  yOffset?: number;
  hasSignalFlow?: boolean;
}

export interface BlueprintControl {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  effect: ControlEffect;
  targetLayerId?: string;
}

export interface IsometricBlueprint {
  title: string;
  subtitle?: string;
  exploded?: boolean;
  layers: BlueprintLayer[];
  controls?: BlueprintControl[];
}

interface PaletteTones {
  top: string;
  left: string;
  right: string;
  accent: string;
}

const PALETTES: Record<BlueprintPalette, PaletteTones> = {
  silicon: { top: '#e2e8f0', left: '#94a3b8', right: '#64748b', accent: '#38bdf8' },
  oxide: { top: '#bae6fd', left: '#38bdf8', right: '#0284c7', accent: '#7dd3fc' },
  copper: { top: '#fed7aa', left: '#f97316', right: '#c2410c', accent: '#fb923c' },
  gold: { top: '#fde68a', left: '#f59e0b', right: '#b45309', accent: '#fbbf24' },
  emerald: { top: '#a7f3d0', left: '#10b981', right: '#047857', accent: '#34d399' },
  crimson: { top: '#fecdd3', left: '#f43f5e', right: '#be123c', accent: '#fb7185' },
  steel: { top: '#d4d4d8', left: '#71717a', right: '#3f3f46', accent: '#a1a1aa' },
  violet: { top: '#ddd6fe', left: '#8b5cf6', right: '#5b21b6', accent: '#a78bfa' },
};

const VALID_PALETTES = new Set<string>(Object.keys(PALETTES));
const VALID_SHAPES = new Set<string>([
  'slab',
  'cutaway_block',
  'ridge',
  'wells',
  'pins',
  'core',
  'fins',
]);
const VALID_EFFECTS = new Set<string>([
  'explode',
  'flow_intensity',
  'cutaway_depth',
  'layer_scale',
  'thermal_glow',
]);

function escapeXml(raw: string): string {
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

function slugId(raw: string, fallback: string): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s || fallback;
}

export function extractBlueprintJson(rawText: string): IsometricBlueprint | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const candidates: string[] = [];
  const fenceMatch = text.match(/```(?:json|anatomy-blueprint)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    const cleaned = cand
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.layers) && parsed.layers.length >= 2) {
        return normalizeBlueprint(parsed);
      }
    } catch {}
  }

  return null;
}

export function normalizeBlueprint(raw: any): IsometricBlueprint {
  const title = String(raw?.title || 'Isometric Technical Cutaway').trim().slice(0, 72);
  const subtitle = raw?.subtitle ? String(raw.subtitle).trim().slice(0, 64) : undefined;
  const exploded = Boolean(raw?.exploded);

  const rawLayers = Array.isArray(raw?.layers) ? raw.layers.slice(0, 8) : [];
  const paletteCycle: BlueprintPalette[] = ['silicon', 'oxide', 'emerald', 'copper', 'gold', 'violet', 'steel', 'crimson'];

  const layers: BlueprintLayer[] = rawLayers.map((l: any, idx: number) => {
    const label = String(l?.label || `Layer ${idx + 1}`).trim().slice(0, 32);
    const paletteRaw = String(l?.palette || '').toLowerCase();
    const palette: BlueprintPalette = VALID_PALETTES.has(paletteRaw)
      ? (paletteRaw as BlueprintPalette)
      : paletteCycle[idx % paletteCycle.length];
    const shapeRaw = String(l?.shape || '').toLowerCase();
    const shape: BlueprintShape = VALID_SHAPES.has(shapeRaw)
      ? (shapeRaw as BlueprintShape)
      : 'slab';

    return {
      id: slugId(l?.id || label, `layer-${idx + 1}`),
      label,
      detail: String(l?.detail || `${label} structural layer.`).trim().slice(0, 180),
      palette,
      shape,
      thickness: clamp(Number(l?.thickness ?? 1.4), 0.6, 3.2),
      widthRatio: clamp(Number(l?.widthRatio ?? 1), 0.28, 1.05),
      depthRatio: clamp(Number(l?.depthRatio ?? 1), 0.28, 1.05),
      xOffset: clamp(Number(l?.xOffset ?? 0), -0.25, 0.25),
      yOffset: clamp(Number(l?.yOffset ?? 0), -0.25, 0.25),
      hasSignalFlow: Boolean(l?.hasSignalFlow),
    };
  });

  const rawControls = Array.isArray(raw?.controls) ? raw.controls.slice(0, 3) : [];
  const controls: BlueprintControl[] = rawControls
    .map((c: any, idx: number) => {
      const min = Number(c?.min);
      const max = Number(c?.max);
      const step = Number(c?.step);
      const def = Number(c?.defaultValue);
      const safeMin = Number.isFinite(min) ? min : 0;
      const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
      const safeStep = Number.isFinite(step) && step > 0 ? step : (safeMax - safeMin) / 20;
      const safeDefault = Number.isFinite(def)
        ? clamp(def, safeMin, safeMax)
        : Number(((safeMin + safeMax) / 2).toFixed(2));
      const effRaw = String(c?.effect || '').toLowerCase();
      const effect: ControlEffect = VALID_EFFECTS.has(effRaw)
        ? (effRaw as ControlEffect)
        : 'flow_intensity';

      return {
        id: slugId(c?.id || c?.label, `ctrl-${idx + 1}`),
        label: String(c?.label || `Parameter ${idx + 1}`).trim().slice(0, 28),
        unit: String(c?.unit || '').trim().slice(0, 8),
        min: safeMin,
        max: safeMax,
        step: Number(safeStep.toFixed(3)),
        defaultValue: safeDefault,
        effect,
        targetLayerId: c?.targetLayerId ? String(c.targetLayerId) : undefined,
      };
    });

  return { title, subtitle, exploded, layers, controls };
}

// True 30-degree isometric projection: cos(30°) = 0.8660254, sin(30°) = 0.5
const COS30 = 0.8660254;
const SIN30 = 0.5;

function isoPt(cx: number, cy: number, x: number, y: number, z: number): [number, number] {
  return [
    Math.round((cx + (x - y) * COS30) * 10) / 10,
    Math.round((cy + (x + y) * SIN30 - z) * 10) / 10,
  ];
}

function ptsAttr(pts: Array<[number, number]>): string {
  return pts.map(([px, py]) => `${px},${py}`).join(' ');
}

function renderIsoPrism(
  cx: number,
  cy: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  tones: PaletteTones,
  strokeWidth = 1.4
): string {
  const t0 = isoPt(cx, cy, x0, y0, z1);
  const t1 = isoPt(cx, cy, x1, y0, z1);
  const t2 = isoPt(cx, cy, x1, y1, z1);
  const t3 = isoPt(cx, cy, x0, y1, z1);

  const b1 = isoPt(cx, cy, x1, y0, z0);
  const b2 = isoPt(cx, cy, x1, y1, z0);
  const b3 = isoPt(cx, cy, x0, y1, z0);

  return [
    `<polygon points="${ptsAttr([t0, t1, t2, t3])}" fill="${tones.top}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
    `<polygon points="${ptsAttr([t3, t2, b2, b3])}" fill="${tones.left}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
    `<polygon points="${ptsAttr([t2, t1, b1, b2])}" fill="${tones.right}" stroke="#18181b" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
  ].join('');
}

interface CompiledLayerGeometry {
  layer: BlueprintLayer;
  index: number;
  groupXml: string;
  anchorX: number;
  anchorY: number;
  flowStart: [number, number];
  flowEnd: [number, number];
  side: 'left' | 'right';
}

function compileLayerGeometry(
  layer: BlueprintLayer,
  index: number,
  cx: number,
  cy: number,
  z0: number,
  z1: number
): CompiledLayerGeometry {
  const tones = PALETTES[layer.palette] || PALETTES.silicon;
  const baseHalfW = 92 * (layer.widthRatio ?? 1);
  const baseHalfD = 78 * (layer.depthRatio ?? 1);
  const offX = (layer.xOffset ?? 0) * 140;
  const offY = (layer.yOffset ?? 0) * 120;

  const x0 = -baseHalfW + offX;
  const x1 = baseHalfW + offX;
  const y0 = -baseHalfD + offY;
  const y1 = baseHalfD + offY;

  const parts: string[] = [];

  if (layer.shape === 'cutaway_block') {
    // Draw rear L-block + cutaway notched front section revealing inner accent core
    const xm = x0 + (x1 - x0) * 0.55;
    const ym = y0 + (y1 - y0) * 0.55;
    const coreTones = PALETTES.oxide;
    parts.push(renderIsoPrism(cx, cy, x0, x1, y0, ym, z0, z1, tones));
    parts.push(renderIsoPrism(cx, cy, x0, xm, ym, y1, z0, z1, tones));
    parts.push(
      renderIsoPrism(
        cx,
        cy,
        xm - 6,
        x1 - 8,
        ym - 6,
        y1 - 8,
        z0 + 2,
        z0 + (z1 - z0) * 0.72,
        {
          top: tones.accent,
          left: coreTones.left,
          right: coreTones.right,
          accent: tones.accent,
        },
        1.2
      )
    );
  } else if (layer.shape === 'wells') {
    // Base bed + left/right doped/active pockets + conductive bridge channel
    parts.push(renderIsoPrism(cx, cy, x0, x1, y0, y1, z0, z1, tones));
    const pocketTones = PALETTES.copper;
    const chanTones = PALETTES.emerald;
    const span = x1 - x0;
    const wLen = span * 0.28;
    const zTop = z1 + 4;
    parts.push(
      renderIsoPrism(cx, cy, x0 + 10, x0 + 10 + wLen, y0 + 14, y1 - 14, z1 - 3, zTop, pocketTones, 1.2)
    );
    parts.push(
      renderIsoPrism(cx, cy, x1 - 10 - wLen, x1 - 10, y0 + 14, y1 - 14, z1 - 3, zTop, pocketTones, 1.2)
    );
    parts.push(
      renderIsoPrism(
        cx,
        cy,
        x0 + 10 + wLen + 2,
        x1 - 10 - wLen - 2,
        y0 + 24,
        y1 - 24,
        z1 - 2,
        z1 + 2,
        chanTones,
        1.1
      )
    );
  } else if (layer.shape === 'ridge') {
    // Raised central ridge / gate / stator bar
    const rx0 = x0 + (x1 - x0) * 0.28;
    const rx1 = x1 - (x1 - x0) * 0.28;
    parts.push(renderIsoPrism(cx, cy, rx0, rx1, y0 + 8, y1 - 8, z0, z1 + 6, tones));
  } else if (layer.shape === 'pins' || layer.shape === 'fins') {
    // Array of crisp isometric pillars/vias/cooling fins
    const countX = 3;
    const countY = 2;
    const dx = (x1 - x0) / (countX + 0.5);
    const dy = (y1 - y0) / (countY + 0.5);
    const colW = Math.max(14, dx * 0.48);
    const colD = layer.shape === 'fins' ? (y1 - y0) * 0.78 : Math.max(14, dy * 0.48);
    if (layer.shape === 'fins') {
      for (let i = 0; i < 4; i++) {
        const fx0 = x0 + 12 + i * ((x1 - x0 - 24) / 3.6);
        parts.push(renderIsoPrism(cx, cy, fx0, fx0 + 14, y0 + 12, y1 - 12, z0, z1 + 5, tones, 1.2));
      }
    } else {
      for (let ix = 0; ix < countX; ix++) {
        for (let iy = 0; iy < countY; iy++) {
          const px0 = x0 + 16 + ix * dx;
          const py0 = y0 + 16 + iy * dy;
          parts.push(
            renderIsoPrism(cx, cy, px0, px0 + colW, py0, py0 + colD, z0, z1 + 4, tones, 1.15)
          );
        }
      }
    }
  } else if (layer.shape === 'core') {
    const padX = (x1 - x0) * 0.22;
    const padY = (y1 - y0) * 0.22;
    parts.push(renderIsoPrism(cx, cy, x0 + padX, x1 - padX, y0 + padY, y1 - padY, z0, z1 + 4, tones));
  } else {
    parts.push(renderIsoPrism(cx, cy, x0, x1, y0, y1, z0, z1, tones));
  }

  const flowStart = isoPt(cx, cy, x0 + 16, (y0 + y1) / 2, z1 + 3);
  const flowEnd = isoPt(cx, cy, x1 - 16, (y0 + y1) / 2, z1 + 3);

  // Optional signal/carrier flow track rendered visibly inside the layer
  if (layer.hasSignalFlow) {
    parts.push(
      `<line x1="${flowStart[0]}" y1="${flowStart[1]}" x2="${flowEnd[0]}" y2="${flowEnd[1]}" stroke="#fc4c01" stroke-width="2.2" stroke-dasharray="5 4" stroke-linecap="round"/>`
    );
  }

  const side: 'left' | 'right' = index % 2 === 0 ? 'right' : 'left';
  const anchor3dX = side === 'right' ? x1 - 6 : x0 + 6;
  const anchor3dY = (y0 + y1) * 0.55;
  const anchor3dZ = (z0 + z1) * 0.55;
  const [anchorX, anchorY] = isoPt(cx, cy, anchor3dX, anchor3dY, anchor3dZ);

  const groupXml = `<g id="${escapeXml(layer.id)}" data-layer="${escapeXml(layer.label)}">${parts.join('')}</g>`;

  return { layer, index, groupXml, anchorX, anchorY, flowStart, flowEnd, side };
}

function clipCalloutLabel(raw: string, maxChars = 20): string {
  const s = String(raw || '').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars - 1).trim()}…`;
}

export function compileBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): {
  svg: string;
  layerAnchors: Array<{ id: string; label: string; x: number; y: number; flowStart: [number, number]; flowEnd: [number, number] }>;
} {
  const isExploded = options?.explodedOverride ?? Boolean(blueprint.exploded);
  const cx = 380;
  const layers = blueprint.layers;
  const count = layers.length;

  const thicknessPxUnit = 15;
  const layerGap = isExploded ? 26 : 5;
  const totalHeight = layers.reduce(
    (sum, l, i) => sum + l.thickness * thicknessPxUnit + (i < count - 1 ? layerGap : 0),
    0
  );
  const baseCy = Math.min(345, Math.max(255, 225 + totalHeight * 0.44));

  // Ground cast shadow polygon underneath bottom slab
  const sh0 = isoPt(cx, baseCy + 14, -98, -84, 0);
  const sh1 = isoPt(cx, baseCy + 14, 98, -84, 0);
  const sh2 = isoPt(cx, baseCy + 14, 98, 84, 0);
  const sh3 = isoPt(cx, baseCy + 14, -98, 84, 0);
  const groundShadow = `<g id="ground-shadow"><polygon points="${ptsAttr([sh0, sh1, sh2, sh3])}" fill="#090a0d" opacity="0.12"/></g>`;

  let cursorZ = 0;
  const compiled: CompiledLayerGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const l = layers[i];
    const h = l.thickness * thicknessPxUnit;
    const z0 = cursorZ;
    const z1 = cursorZ + h;
    compiled.push(compileLayerGeometry(l, i, cx, baseCy, z0, z1));
    cursorZ = z1 + layerGap;
  }

  // Spread left & right callouts evenly by vertical screen Y so leader lines NEVER collide or cross
  const leftItems = compiled.filter((c) => c.side === 'left').sort((a, b) => a.anchorY - b.anchorY);
  const rightItems = compiled.filter((c) => c.side === 'right').sort((a, b) => a.anchorY - b.anchorY);

  const distributeCalloutYs = (items: CompiledLayerGeometry[]): number[] => {
    if (items.length === 0) return [];
    const topBound = 76;
    const bottomBound = 376;
    const minSpacing = 44;
    const span = bottomBound - topBound;
    if (items.length === 1) return [clamp(items[0].anchorY, topBound, bottomBound)];
    const step = Math.max(minSpacing, Math.floor(span / Math.max(1, items.length - 1)));
    const startY = Math.max(topBound, Math.round(226 - ((items.length - 1) * step) / 2));
    return items.map((_, i) => Math.min(bottomBound, startY + i * step));
  };

  const leftYs = distributeCalloutYs(leftItems);
  const rightYs = distributeCalloutYs(rightItems);

  const callouts: string[] = [];

  leftItems.forEach((item, i) => {
    const labelY = leftYs[i];
    const elbowX = Math.min(item.anchorX - 24, 212);
    const labelX = 12;
    const lineStartX = 176;
    const tones = PALETTES[item.layer.palette] || PALETTES.silicon;
    const displayLabel = clipCalloutLabel(item.layer.label, 20);
    callouts.push(
      `<g class="iso-callout" data-for="${escapeXml(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${item.anchorX},${item.anchorY} ${elbowX},${labelY} ${lineStartX},${labelY}" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${item.anchorX}" cy="${item.anchorY}" r="3.4" fill="${tones.left}" stroke="#18181b" stroke-width="1.2"/>` +
        `<rect class="iso-callout-box" x="${labelX}" y="${labelY - 12}" width="${lineStartX - labelX - 4}" height="24" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1"/>` +
        `<circle cx="${labelX + 10}" cy="${labelY}" r="3.2" fill="${tones.left}"/>` +
        `<text class="iso-callout-text" x="${labelX + 19}" y="${labelY + 4}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="600" fill="#18181b">${escapeXml(displayLabel)}</text>` +
        `</g>`
    );
  });

  rightItems.forEach((item, i) => {
    const labelY = rightYs[i];
    const elbowX = Math.max(item.anchorX + 24, 548);
    const lineEndX = 584;
    const labelX = 588;
    const tones = PALETTES[item.layer.palette] || PALETTES.silicon;
    const displayLabel = clipCalloutLabel(item.layer.label, 20);
    callouts.push(
      `<g class="iso-callout" data-for="${escapeXml(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${item.anchorX},${item.anchorY} ${elbowX},${labelY} ${lineEndX},${labelY}" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${item.anchorX}" cy="${item.anchorY}" r="3.4" fill="${tones.left}" stroke="#18181b" stroke-width="1.2"/>` +
        `<rect class="iso-callout-box" x="${labelX}" y="${labelY - 12}" width="160" height="24" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1"/>` +
        `<circle cx="${labelX + 10}" cy="${labelY}" r="3.2" fill="${tones.left}"/>` +
        `<text class="iso-callout-text" x="${labelX + 19}" y="${labelY + 4}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="600" fill="#18181b">${escapeXml(displayLabel)}</text>` +
        `</g>`
    );
  });

  const headerTag = `<g id="diagram-legend">` +
    `<text x="20" y="28" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="13.5" font-weight="700" fill="#18181b" class="iso-title">${escapeXml(blueprint.title)}</text>` +
    (blueprint.subtitle
      ? `<text x="20" y="45" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="500" fill="#64748b" class="iso-subtitle">${escapeXml(blueprint.subtitle)}</text>`
      : '') +
    (options?.liveReadoutText
      ? `<text id="iso-live-readout" x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" font-weight="600" fill="#fc4c01">${escapeXml(options.liveReadoutText)}</text>`
      : `<text x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="10" font-weight="600" fill="#64748b" class="iso-subtitle">30° ISOMETRIC · 4-TONE</text>`) +
    `</g>`;

  const svg =
    `<svg viewBox="0 0 760 440" xmlns="http://www.w3.org/2000/svg" aria-label="${escapeXml(blueprint.title)}">` +
    groundShadow +
    compiled.map((c) => c.groupXml).join('') +
    `<g id="callout-labels">${callouts.join('')}</g>` +
    headerTag +
    `</svg>`;

  return {
    svg,
    layerAnchors: compiled.map((c) => ({
      id: c.layer.id,
      label: c.layer.label,
      x: c.anchorX,
      y: c.anchorY,
      flowStart: c.flowStart,
      flowEnd: c.flowEnd,
    })),
  };
}

export function compileBlueprintToInteractiveHtml(blueprint: IsometricBlueprint): string {
  const safeControls: BlueprintControl[] =
    blueprint.controls && blueprint.controls.length > 0
      ? blueprint.controls.slice(0, 2)
      : [
          {
            id: 'drive',
            label: 'Signal / Flow Drive',
            unit: '%',
            min: 0,
            max: 100,
            step: 5,
            defaultValue: 65,
            effect: 'flow_intensity',
          },
        ];

  const primaryCtrl = safeControls[0];
  const secondaryCtrl = safeControls[1] || null;
  const initialReadout = `${primaryCtrl.label}: ${primaryCtrl.defaultValue}${primaryCtrl.unit ? ' ' + primaryCtrl.unit : ''}`;

  const { svg, layerAnchors } = compileBlueprintToSvg(
    { ...blueprint, exploded: false },
    { liveReadoutText: initialReadout }
  );

  // Inject an animated flow dot group right before </svg> bound to the active layer's exact 30° isometric axis
  const flowLayerIds = blueprint.layers.map((l) => l.id);
  const topLayerId = flowLayerIds[flowLayerIds.length - 1] || '';
  const activeLayerId =
    primaryCtrl.targetLayerId ||
    blueprint.layers.find((l) => l.hasSignalFlow)?.id ||
    flowLayerIds[Math.floor(flowLayerIds.length / 2)] ||
    '';

  const activeAnchor =
    layerAnchors.find((a) => a.id === activeLayerId) ||
    layerAnchors[Math.floor(layerAnchors.length / 2)];
  const flowEndpoints = activeAnchor
    ? { x0: activeAnchor.flowStart[0], y0: activeAnchor.flowStart[1], x1: activeAnchor.flowEnd[0], y1: activeAnchor.flowEnd[1] }
    : { x0: 310, y0: 192, x1: 450, y1: 232 };

  const svgWithFlow = svg.replace(
    '</svg>',
    `<g id="iso-flow-dots" opacity="0.92"></g></svg>`
  );

  const controlsHtml = [
    `<div class="sim-ctrl">` +
      `<div class="sim-row"><span>Explode Layers</span><span class="sim-val" id="val-explode">15%</span></div>` +
      `<input id="ctrl-explode" type="range" min="0" max="100" step="2" value="15" />` +
      `</div>`,
    `<div class="sim-ctrl">` +
      `<div class="sim-row"><span>${escapeXml(primaryCtrl.label)}</span><span class="sim-val" id="val-primary">${primaryCtrl.defaultValue}${escapeXml(primaryCtrl.unit)}</span></div>` +
      `<input id="ctrl-primary" type="range" min="${primaryCtrl.min}" max="${primaryCtrl.max}" step="${primaryCtrl.step}" value="${primaryCtrl.defaultValue}" />` +
      `</div>`,
    secondaryCtrl
      ? `<div class="sim-ctrl">` +
        `<div class="sim-row"><span>${escapeXml(secondaryCtrl.label)}</span><span class="sim-val" id="val-secondary">${secondaryCtrl.defaultValue}${escapeXml(secondaryCtrl.unit)}</span></div>` +
        `<input id="ctrl-secondary" type="range" min="${secondaryCtrl.min}" max="${secondaryCtrl.max}" step="${secondaryCtrl.step}" value="${secondaryCtrl.defaultValue}" />` +
        `</div>`
      : `<div class="sim-ctrl">` +
        `<div class="sim-row"><span>Outer Casing Cutaway</span><span class="sim-val" id="val-cutaway">100%</span></div>` +
        `<input id="ctrl-cutaway" type="range" min="15" max="100" step="5" value="100" />` +
        `</div>`,
  ].join('');

  const layerIdsJson = JSON.stringify(flowLayerIds);
  const topLayerJson = JSON.stringify(topLayerId);
  const activeLayerJson = JSON.stringify(activeLayerId);
  const flowPtsJson = JSON.stringify(flowEndpoints);
  const primaryMetaJson = JSON.stringify({
    label: primaryCtrl.label,
    unit: primaryCtrl.unit,
    min: primaryCtrl.min,
    max: primaryCtrl.max,
  });
  const secondaryMetaJson = JSON.stringify(
    secondaryCtrl
      ? {
          label: secondaryCtrl.label,
          unit: secondaryCtrl.unit,
          min: secondaryCtrl.min,
          max: secondaryCtrl.max,
          effect: secondaryCtrl.effect,
        }
      : null
  );

  const scriptBlock = `<script>
(function(){
  var layerIds = ${layerIdsJson};
  var topLayerId = ${topLayerJson};
  var activeLayerId = ${activeLayerJson};
  var flowPts = ${flowPtsJson};
  var pMeta = ${primaryMetaJson};
  var sMeta = ${secondaryMetaJson};

  var sExplode = document.getElementById('ctrl-explode');
  var sPrimary = document.getElementById('ctrl-primary');
  var sSecondary = document.getElementById('ctrl-secondary');
  var sCutaway = document.getElementById('ctrl-cutaway');

  var vExplode = document.getElementById('val-explode');
  var vPrimary = document.getElementById('val-primary');
  var vSecondary = document.getElementById('val-secondary');
  var vCutaway = document.getElementById('val-cutaway');
  var readout = document.getElementById('iso-live-readout');
  var callouts = document.getElementById('callout-labels');
  var flowGroup = document.getElementById('iso-flow-dots');
  var btnAnim = document.getElementById('btn-animate');
  var btnLabels = document.getElementById('btn-labels');
  var btnReset = document.getElementById('btn-reset');

  var animating = true;
  var showLabels = true;
  var phase = 0;

  function num(el, fallback) {
    if (!el) return fallback;
    var v = Number(el.value);
    return isFinite(v) ? v : fallback;
  }

  function render() {
    var expPct = num(sExplode, 15);
    var pVal = num(sPrimary, ${primaryCtrl.defaultValue});
    var pSpan = Math.max(0.0001, pMeta.max - pMeta.min);
    var pNorm = Math.max(0, Math.min(1, (pVal - pMeta.min) / pSpan));

    if (vExplode) vExplode.textContent = Math.round(expPct) + '%';
    if (vPrimary) vPrimary.textContent = pVal + (pMeta.unit ? ' ' + pMeta.unit : '');

    var total = layerIds.length;
    var center = (total - 1) / 2;
    for (var i = 0; i < total; i++) {
      var g = document.getElementById(layerIds[i]);
      if (!g) continue;
      var dy = total > 1 ? Math.round((i - center) * (expPct * 0.28) * -1) : 0;
      g.setAttribute('transform', 'translate(0,' + dy + ')');
      if (layerIds[i] === activeLayerId) {
        g.style.opacity = String(0.55 + pNorm * 0.45);
      }
    }

    if (sCutaway && topLayerId) {
      var cutPct = num(sCutaway, 100);
      if (vCutaway) vCutaway.textContent = Math.round(cutPct) + '%';
      var topG = document.getElementById(topLayerId);
      if (topG) topG.style.opacity = String(cutPct / 100);
    }

    if (sSecondary && sMeta) {
      var sVal = num(sSecondary, 50);
      if (vSecondary) vSecondary.textContent = sVal + (sMeta.unit ? ' ' + sMeta.unit : '');
      if (sMeta.effect === 'cutaway_depth' && topLayerId) {
        var sNorm = (sVal - sMeta.min) / Math.max(0.0001, sMeta.max - sMeta.min);
        var tg = document.getElementById(topLayerId);
        if (tg) tg.style.opacity = String(Math.max(0.18, sNorm));
      }
    }

    if (readout) {
      var stateTag = pNorm > 0.15 ? 'ACTIVE' : 'IDLE';
      readout.textContent = pMeta.label + ': ' + pVal + (pMeta.unit ? ' ' + pMeta.unit : '') + ' (' + stateTag + ')';
    }

    if (callouts) {
      callouts.style.opacity = showLabels ? '1' : '0';
    }

    if (flowGroup) {
      if (pNorm <= 0.04) {
        flowGroup.innerHTML = '';
      } else {
        var activeEl = document.getElementById(activeLayerId || layerIds[Math.floor(total / 2)]);
        var yShift = 0;
        if (activeEl) {
          var tr = activeEl.getAttribute('transform') || '';
          var m = tr.match(/translate\\([^,]+,\\s*([-0-9.]+)\\)/);
          if (m) yShift = Number(m[1]) || 0;
        }
        var dots = '';
        var nDots = 5;
        for (var k = 0; k < nDots; k++) {
          var u = ((phase + k / nDots) % 1);
          var dx = flowPts.x0 + u * (flowPts.x1 - flowPts.x0);
          var dy = flowPts.y0 + u * (flowPts.y1 - flowPts.y0) + yShift;
          dots += '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="3.4" fill="#fc4c01" stroke="#ffffff" stroke-width="1"/>';
        }
        flowGroup.innerHTML = dots;
      }
    }
  }

  function tick() {
    if (animating) {
      var pVal = num(sPrimary, ${primaryCtrl.defaultValue});
      var pSpan = Math.max(0.0001, pMeta.max - pMeta.min);
      var pNorm = Math.max(0, Math.min(1, (pVal - pMeta.min) / pSpan));
      phase = (phase + 0.006 + pNorm * 0.018) % 1;
      render();
    }
    requestAnimationFrame(tick);
  }

  if (sExplode) sExplode.addEventListener('input', render);
  if (sPrimary) sPrimary.addEventListener('input', render);
  if (sSecondary) sSecondary.addEventListener('input', render);
  if (sCutaway) sCutaway.addEventListener('input', render);

  if (btnAnim) {
    btnAnim.addEventListener('click', function() {
      animating = !animating;
      btnAnim.textContent = animating ? 'Pause Flow' : 'Resume Flow';
    });
  }
  if (btnLabels) {
    btnLabels.addEventListener('click', function() {
      showLabels = !showLabels;
      btnLabels.textContent = showLabels ? 'Hide Labels' : 'Show Labels';
      render();
    });
  }
  if (btnReset) {
    btnReset.addEventListener('click', function() {
      if (sExplode) sExplode.value = '15';
      if (sPrimary) sPrimary.value = '${primaryCtrl.defaultValue}';
      if (sSecondary && sMeta) sSecondary.value = '${secondaryCtrl ? secondaryCtrl.defaultValue : 50}';
      if (sCutaway) sCutaway.value = '100';
      showLabels = true;
      animating = true;
      if (btnAnim) btnAnim.textContent = 'Pause Flow';
      if (btnLabels) btnLabels.textContent = 'Hide Labels';
      render();
    });
  }

  render();
  requestAnimationFrame(tick);
})();
</script>`;

  return [
    `<div class="sim-card">`,
    svgWithFlow,
    `<div class="sim-grid">${controlsHtml}</div>`,
    `<div class="sim-btns">`,
    `<button type="button" id="btn-animate">Pause Flow</button>`,
    `<button type="button" id="btn-labels">Hide Labels</button>`,
    `<button type="button" id="btn-reset">Reset</button>`,
    `</div>`,
    `</div>`,
    scriptBlock,
  ].join('\n');
}

export function buildBlueprintBreakdownBullets(blueprint: IsometricBlueprint): string {
  return blueprint.layers
    .slice()
    .reverse()
    .map((l) => `- **${l.label}**: ${l.detail}`)
    .join('\n');
}
