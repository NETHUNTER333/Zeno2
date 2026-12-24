import type { BlueprintLayer, IsometricBlueprint } from './isometricBlueprintCompiler';
import type { CompiledSvgResult } from './isometricUniversalLayouts';

export type BioSubject =
  | 'brain'
  | 'heart'
  | 'hand'
  | 'vascular'
  | 'lungs'
  | 'eye'
  | 'kidney'
  | 'digestive'
  | 'bone'
  | 'cell'
  | 'dna'
  | 'neuron'
  | 'leaf'
  | 'fish'
  | 'bird'
  | 'insect'
  | 'mammal';

const INK = '#18181b';

function esc(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clip(raw: string, maxChars = 22): string {
  const s = String(raw || '').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars - 1).trim()}…`;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

function matchLayer(layers: BlueprintLayer[], re: RegExp, fallbackIdx: number): BlueprintLayer {
  const hit = layers.find((l) => re.test(`${l.id} ${l.label} ${l.detail}`));
  return hit || layers[Math.min(Math.max(0, fallbackIdx), Math.max(0, layers.length - 1))] || layers[0];
}

function dotColorForPalette(palette?: string): string {
  switch (palette) {
    case 'crimson': return '#e11d48';
    case 'oxide': return '#0284c7';
    case 'emerald': return '#059669';
    case 'gold': return '#d97706';
    case 'copper': return '#ea580c';
    case 'violet': return '#7c3aed';
    case 'steel': return '#52525b';
    default: return '#475569';
  }
}

function matchBioText(text: string): BioSubject | null {
  // Specific whole organisms & limbs first
  if (/\b(hand|palm|wrist|finger|fingers|knuckle|metacarpal|phalang|carpal|forearm\s*vein|dorsal\s*vein)\b/.test(text)) return 'hand';
  if (/\b(fish|salmon|shark|tuna|trout|gill|gills|swim\s*bladder|operculum|fin\s*ray|marine\s*anatomy)\b/.test(text)) return 'fish';
  if (/\b(bird|eagle|pigeon|chicken|owl|falcon|parrot|wing\s*anatomy|air\s*sac|gizzard|keel|avian|feather\s*anatomy)\b/.test(text)) return 'bird';
  if (/\b(insect|bee|honeybee|ant|butterfly|beetle|grasshopper|fly|mosquito|cockroach|thorax|abdomen|spiracle|antenna|exoskeleton|compound\s*eye|entomology)\b/.test(text)) return 'insect';
  if (/\b(dog|cat|horse|cow|rabbit|mouse|rat|lion|tiger|wolf|whale|dolphin|frog|amphibian|mammal|reptile|snake|lizard|turtle|animal\s*anatomy|vertebrate|quadruped|body\s*anatomy|human\s*body|torso)\b/.test(text)) return 'mammal';
  // Cellular, molecular, botanical
  if (/\b(neuron|synapse|axon|dendrite|myelin|schwann|nerve\s*cell|ranvier|action\s*potential)\b/.test(text)) return 'neuron';
  if (/\b(dna|double\s*helix|rna|nucleotide|chromosome|base\s*pair|adenine|guanine|cytosine|thymine|genome|gene\s*structure)\b/.test(text)) return 'dna';
  if (/\b(animal\s*cell|plant\s*cell|eukaryotic|prokaryotic|mitochondri|golgi|ribosome|chloroplast|endoplasmic|vacuole|nucleus|lysosome|cytoplasm|cell\s*membrane|cell\s*wall|cell\s*structure)\b/.test(text)) return 'cell';
  if (/\b(leaf|photosynthesis|stomata|stoma|palisade|mesophyll|xylem|phloem|cuticle|epidermis|chlorophyll|plant\s*anatomy|flower\s*anatomy)\b/.test(text)) return 'leaf';
  // Organs & systems (before generic vascular so "heart with aorta/artery" or "kidney with renal artery" stays heart/kidney)
  if (/\b(brain|cerebrum|cerebellum|frontal\s*lobe|cortex|hippocampus|amygdala|brainstem|corpus\s*callosum|thalamus|medulla|pons|skull\s*cutaway)\b/.test(text)) return 'brain';
  if (/\b(kidney|renal|nephron|glomerul|ureter|medulla\s*pyramid|calyx|henle)\b/.test(text)) return 'kidney';
  if (/\b(heart|ventricle|atrium|aorta|myocardium|cardiac|vena\s*cava|pulmonary\s*artery|bicuspid|tricuspid)\b/.test(text)) return 'heart';
  if (/\b(lung|lungs|trachea|bronch|alveol|diaphragm|respiratory|pleura|windpipe)\b/.test(text)) return 'lungs';
  if (/\b(eye|eyeball|retina|cornea|iris|pupil|optic\s*nerve|crystalline\s*lens|sclera|vitreous|fovea)\b/.test(text)) return 'eye';
  if (/\b(stomach|digestive|intestine|colon|liver|gallbladder|pancreas|esophagus|duodenum|gut|gastro)\b/.test(text)) return 'digestive';
  if (/\b(bone|femur|skeleton|skeletal|marrow|osteon|haversian|periosteum|cartilage|joint|muscle|sarcomere|bicep|tendon|ligament)\b/.test(text)) return 'bone';
  if (/\b(vein|veins|artery|arteries|blood\s*vessel|capillary|capillaries|circulat|venous\s*valve|red\s*blood|vascular|tunica)\b/.test(text)) return 'vascular';
  return null;
}

export function detectBioSubject(blueprint: IsometricBlueprint): BioSubject | null {
  const titleText = `${blueprint.title} ${blueprint.subtitle || ''}`.toLowerCase();
  const titleHit = matchBioText(titleText);
  if (titleHit) return titleHit;
  const fullText = `${titleText} ${blueprint.layers.map((l) => l.label).join(' ')}`.toLowerCase();
  return matchBioText(fullText);
}

function finalizeBioSvg(
  blueprint: IsometricBlueprint,
  bodyXml: string,
  defsXml: string,
  anchorsRaw: Array<{ layer: BlueprintLayer; x: number; y: number; side: 'left' | 'right'; color?: string }>,
  tag: string,
  flowStart: [number, number],
  flowEnd: [number, number],
  options?: { liveReadoutText?: string }
): CompiledSvgResult {
  // Deduplicate layers so every layer gets at most one clean callout
  const seen = new Set<string>();
  const anchors = anchorsRaw.filter((a) => {
    if (!a.layer || seen.has(a.layer.id)) return false;
    seen.add(a.layer.id);
    return true;
  });

  // Append any unmapped layers neatly on alternating sides
  blueprint.layers.forEach((layer, idx) => {
    if (seen.has(layer.id)) return;
    seen.add(layer.id);
    const side: 'left' | 'right' = idx % 2 === 0 ? 'left' : 'right';
    anchors.push({
      layer,
      x: side === 'left' ? 290 : 470,
      y: clamp(130 + idx * 36, 100, 360),
      side,
      color: dotColorForPalette(layer.palette),
    });
  });

  const leftItems = anchors.filter((a) => a.side === 'left').sort((a, b) => a.y - b.y);
  const rightItems = anchors.filter((a) => a.side === 'right').sort((a, b) => a.y - b.y);

  while (leftItems.length > rightItems.length + 2) {
    const m = leftItems.pop()!;
    m.side = 'right';
    rightItems.push(m);
    rightItems.sort((a, b) => a.y - b.y);
  }
  while (rightItems.length > leftItems.length + 2) {
    const m = rightItems.pop()!;
    m.side = 'left';
    leftItems.push(m);
    leftItems.sort((a, b) => a.y - b.y);
  }

  const spreadY = (items: typeof anchors): number[] => {
    if (!items.length) return [];
    const top = 86;
    const bot = 384;
    if (items.length === 1) return [clamp(items[0].y, top, bot)];
    const step = Math.min(54, Math.max(36, Math.floor((bot - top) / (items.length - 1))));
    const start = Math.max(top, Math.round(234 - ((items.length - 1) * step) / 2));
    return items.map((_, i) => Math.min(bot, start + i * step));
  };

  const leftYs = spreadY(leftItems);
  const rightYs = spreadY(rightItems);
  const calloutXml: string[] = [];

  leftItems.forEach((item, i) => {
    const ly = leftYs[i];
    const ex = Math.min(item.x - 18, 206);
    const boxX = 12;
    const boxW = 162;
    const dotCol = item.color || dotColorForPalette(item.layer.palette);
    calloutXml.push(
      `<g class="iso-callout" data-for="${esc(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${Math.round(item.x)},${Math.round(item.y)} ${Math.round(ex)},${ly} ${boxX + boxW},${ly}" fill="none" stroke="#64748b" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${Math.round(item.x)}" cy="${Math.round(item.y)}" r="3.2" fill="${dotCol}" stroke="#ffffff" stroke-width="1.1"/>` +
        `<rect class="iso-callout-box" x="${boxX}" y="${ly - 12}" width="${boxW}" height="24" rx="7" fill="#ffffff" fill-opacity="0.94" stroke="#d4d4d8" stroke-width="1"/>` +
        `<circle cx="${boxX + 10}" cy="${ly}" r="3" fill="${dotCol}"/>` +
        `<text class="iso-callout-text" x="${boxX + 19}" y="${ly + 3.8}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.2" font-weight="600" fill="${INK}">${esc(clip(item.layer.label, 21))}</text>` +
      `</g>`
    );
  });

  rightItems.forEach((item, i) => {
    const ly = rightYs[i];
    const ex = Math.max(item.x + 18, 554);
    const boxX = 586;
    const boxW = 162;
    const dotCol = item.color || dotColorForPalette(item.layer.palette);
    calloutXml.push(
      `<g class="iso-callout" data-for="${esc(item.layer.id)}">` +
        `<polyline class="iso-callout-line" points="${Math.round(item.x)},${Math.round(item.y)} ${Math.round(ex)},${ly} ${boxX},${ly}" fill="none" stroke="#64748b" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${Math.round(item.x)}" cy="${Math.round(item.y)}" r="3.2" fill="${dotCol}" stroke="#ffffff" stroke-width="1.1"/>` +
        `<rect class="iso-callout-box" x="${boxX}" y="${ly - 12}" width="${boxW}" height="24" rx="7" fill="#ffffff" fill-opacity="0.94" stroke="#d4d4d8" stroke-width="1"/>` +
        `<circle cx="${boxX + 10}" cy="${ly}" r="3" fill="${dotCol}"/>` +
        `<text class="iso-callout-text" x="${boxX + 19}" y="${ly + 3.8}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.2" font-weight="600" fill="${INK}">${esc(clip(item.layer.label, 21))}</text>` +
      `</g>`
    );
  });

  const header =
    `<g id="diagram-legend">` +
      `<text x="20" y="28" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="13.5" font-weight="700" fill="${INK}" class="iso-title">${esc(blueprint.title)}</text>` +
      (blueprint.subtitle
        ? `<text x="20" y="45" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="10.5" font-weight="500" fill="#64748b" class="iso-subtitle">${esc(blueprint.subtitle)}</text>`
        : '') +
      (options?.liveReadoutText
        ? `<text id="iso-live-readout" x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" font-weight="600" fill="#e11d48">${esc(options.liveReadoutText)}</text>`
        : `<text x="740" y="28" text-anchor="end" font-family="ui-monospace, monospace" font-size="9.5" font-weight="600" fill="#64748b" class="iso-subtitle">${esc(tag)}</text>`) +
    `</g>`;

  const svg =
    `<svg viewBox="0 0 760 440" xmlns="http://www.w3.org/2000/svg" aria-label="${esc(blueprint.title)}">` +
      `<defs>${defsXml}</defs>` +
      bodyXml +
      `<g id="callout-labels">${calloutXml.join('')}</g>` +
      header +
    `</svg>`;

  return {
    svg,
    layerAnchors: anchors.map((a) => ({
      id: a.layer.id,
      label: a.layer.label,
      x: Math.round(a.x),
      y: Math.round(a.y),
      flowStart,
      flowEnd,
    })),
  };
}

// =====================================================================
// 1. HUMAN BRAIN (Sagittal Cutaway with gyri, corpus callosum, cerebellum, stem)
// =====================================================================
function compileBrainSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lCereb = matchLayer(L, /cerebrum|cortex|frontal|parietal|lobe/i, L.length - 1);
  const lCall = matchLayer(L, /corpus|callosum|white\s*matter|bridge/i, 2);
  const lThal = matchLayer(L, /thalamus|limbic|hippocampus|amygdala|basal|hypothalamus/i, 1);
  const lCbm = matchLayer(L, /cerebellum|arbor/i, 3);
  const lStem = matchLayer(L, /stem|pons|medulla|spinal|cord/i, 0);
  const lPit = matchLayer(L, /pituitary|occipital|temporal|ventricle/i, Math.max(0, L.length - 2));

  const defs = `
    <radialGradient id="bio-cortex" cx="42%" cy="35%" r="68%">
      <stop offset="0%" stop-color="#fde4e8"/><stop offset="65%" stop-color="#f3b6c0"/><stop offset="100%" stop-color="#d48494"/>
    </radialGradient>
    <linearGradient id="bio-callosum" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fff8eb"/><stop offset="100%" stop-color="#e7d3b1"/>
    </linearGradient>
    <linearGradient id="bio-stem" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f6e3d3"/><stop offset="100%" stop-color="#cfa98f"/>
    </linearGradient>
    <radialGradient id="bio-cbm" cx="50%" cy="40%" r="65%">
      <stop offset="0%" stop-color="#efc3b5"/><stop offset="100%" stop-color="#b9786b"/>
    </radialGradient>
  `;

  const body = `
    <ellipse cx="380" cy="392" rx="105" ry="12" fill="#0f172a" opacity="0.09"/>
    <g id="${esc(lStem.id)}">
      <path d="M 358,255 C 350,276 346,304 352,326 L 356,374 C 366,380 384,380 392,374 L 392,320 C 402,298 400,268 392,250 Z" fill="url(#bio-stem)" stroke="${INK}" stroke-width="1.35"/>
      <ellipse cx="364" cy="285" rx="14" ry="18" fill="#ebd0ba" stroke="${INK}" stroke-width="1"/>
      <path d="M 366,315 C 368,340 370,360 372,375" fill="none" stroke="#9f7a62" stroke-width="1" stroke-dasharray="3 3"/>
    </g>
    <g id="${esc(lCbm.id)}">
      <path d="M 392,262 C 424,254 468,266 476,296 C 482,320 456,342 426,338 C 402,334 388,314 390,290 Z" fill="url(#bio-cbm)" stroke="${INK}" stroke-width="1.35"/>
      <path d="M 404,296 C 420,290 442,292 464,298 M 406,282 C 424,274 446,276 468,284 M 406,310 C 424,306 444,308 462,314 M 422,296 L 448,274 M 426,298 L 452,324 M 418,298 L 404,316" fill="none" stroke="#fff2ec" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/>
    </g>
    <g id="${esc(lCereb.id)}">
      <path d="M 244,244 C 232,202 252,142 296,112 C 344,78 422,78 470,112 C 514,142 528,200 506,246 C 492,272 464,278 440,264 C 414,258 386,262 362,258 C 334,268 296,268 272,256 C 258,256 248,252 244,244 Z" fill="url(#bio-cortex)" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M 272,158 C 292,146 314,158 330,142 C 348,124 374,132 392,114 C 414,126 436,112 456,128 C 474,144 488,166 482,190 M 258,198 C 282,184 304,198 326,182 M 462,216 C 482,204 498,214 504,228 M 368,94 C 378,108 370,124 382,138 M 316,114 C 326,130 318,144 332,158 M 436,98 C 428,116 440,128 432,144 M 266,228 C 288,218 308,230 326,222" fill="none" stroke="#a65265" stroke-width="1.35" stroke-linecap="round" opacity="0.72"/>
      <path d="M 284,218 C 304,204 342,194 372,202" fill="none" stroke="#dc2626" stroke-width="1.3" opacity="0.55" stroke-linecap="round"/>
    </g>
    <g id="${esc(lCall.id)}">
      <path d="M 310,204 C 318,166 364,148 416,162 C 446,170 458,196 442,210 C 426,204 414,186 382,182 C 350,180 328,194 322,214 C 314,216 308,212 310,204 Z" fill="url(#bio-callosum)" stroke="${INK}" stroke-width="1.25"/>
    </g>
    <g id="${esc(lThal.id)}">
      <ellipse cx="386" cy="218" rx="34" ry="20" fill="#e6a5b2" stroke="${INK}" stroke-width="1.2"/>
      <path d="M 358,216 C 374,208 400,208 414,218" fill="none" stroke="#9f3a52" stroke-width="1" opacity="0.7"/>
      <circle cx="378" cy="224" r="7" fill="#c084fc" fill-opacity="0.55" stroke="${INK}" stroke-width="0.9"/>
    </g>
    <g id="${esc(lPit.id)}">
      <path d="M 340,248 L 336,268" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>
      <circle cx="336" cy="272" r="7.5" fill="#fbbf24" stroke="${INK}" stroke-width="1.15"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lCereb, x: 312, y: 126, side: 'left', color: '#e11d48' },
      { layer: lCall, x: 344, y: 174, side: 'left', color: '#d97706' },
      { layer: lPit, x: 336, y: 272, side: 'left', color: '#f59e0b' },
      { layer: lThal, x: 404, y: 214, side: 'right', color: '#a855f7' },
      { layer: lCbm, x: 454, y: 298, side: 'right', color: '#c2410c' },
      { layer: lStem, x: 382, y: 346, side: 'right', color: '#78716c' },
    ],
    'SAGITTAL SECTION · HUMAN BRAIN',
    [336, 260],
    [400, 155],
    opts
  );
}

// =====================================================================
// 2. HUMAN HEART (Coronal Cutaway — chambers, aorta, vena cava, valves)
// =====================================================================
function compileHeartSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lAorta = matchLayer(L, /aorta|arch|artery/i, L.length - 1);
  const lVena = matchLayer(L, /vena\s*cava|right\s*atrium|superior/i, 1);
  const lRV = matchLayer(L, /right\s*ventricle|pulmonary/i, 2);
  const lLV = matchLayer(L, /left\s*ventricle|myocard|muscle|wall/i, 0);
  const lLA = matchLayer(L, /left\s*atrium|mitral|bicuspid/i, 3);
  const lSep = matchLayer(L, /septum|valve|tricuspid/i, Math.max(0, L.length - 2));

  const defs = `
    <linearGradient id="ht-art" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f43f5e"/><stop offset="100%" stop-color="#9f1239"/>
    </linearGradient>
    <linearGradient id="ht-vein" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#1e40af"/>
    </linearGradient>
    <linearGradient id="ht-muscle" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fda4af"/><stop offset="100%" stop-color="#be123c"/>
    </linearGradient>
  `;

  const body = `
    <ellipse cx="384" cy="390" rx="92" ry="11" fill="#0f172a" opacity="0.1"/>
    <g id="${esc(lVena.id)}">
      <path d="M 316,96 L 348,96 L 350,206 L 314,206 Z" fill="url(#ht-vein)" stroke="${INK}" stroke-width="1.35"/>
      <path d="M 316,312 L 348,312 L 348,368 L 316,368 Z" fill="url(#ht-vein)" stroke="${INK}" stroke-width="1.35"/>
      <path d="M 294,196 C 294,166 336,158 362,184 C 368,214 356,238 334,244 C 304,242 292,222 294,196 Z" fill="#60a5fa" stroke="${INK}" stroke-width="1.3"/>
    </g>
    <g id="${esc(lAorta.id)}">
      <path d="M 366,184 C 360,118 392,82 436,92 C 470,100 482,134 468,176 L 444,174 C 452,144 446,122 426,116 C 402,110 390,136 392,186 Z" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.35"/>
      <rect x="394" y="68" width="12" height="28" rx="3" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.15"/>
      <rect x="414" y="66" width="12" height="28" rx="3" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.15"/>
      <rect x="434" y="72" width="12" height="26" rx="3" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.15"/>
    </g>
    <g id="${esc(lRV.id)}">
      <path d="M 378,196 C 378,154 410,134 468,144 L 468,168 C 424,162 406,174 406,204 Z" fill="url(#ht-vein)" stroke="${INK}" stroke-width="1.25"/>
      <path d="M 304,236 C 296,296 330,350 388,370 C 392,318 386,266 376,226 Z" fill="#1d4ed8" stroke="${INK}" stroke-width="1.35"/>
    </g>
    <g id="${esc(lLV.id)}">
      <path d="M 388,370 C 446,356 488,302 478,224 C 472,188 450,174 426,184 L 402,226 C 396,278 398,324 388,370 Z" fill="url(#ht-muscle)" stroke="${INK}" stroke-width="1.4"/>
      <path d="M 404,238 C 422,232 452,240 454,282 C 454,316 428,338 408,342 C 402,310 400,270 404,238 Z" fill="#be123c" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lLA.id)}">
      <path d="M 412,182 C 436,166 472,178 474,208 C 474,228 454,240 426,236 C 408,226 404,198 412,182 Z" fill="#fb7185" stroke="${INK}" stroke-width="1.3"/>
      <rect x="466" y="190" width="24" height="10" rx="3" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.1"/>
      <rect x="466" y="208" width="22" height="10" rx="3" fill="url(#ht-art)" stroke="${INK}" stroke-width="1.1"/>
    </g>
    <g id="${esc(lSep.id)}">
      <path d="M 378,224 C 388,266 392,318 388,370 L 408,366 C 408,314 404,264 396,222 Z" fill="#fecdd3" stroke="${INK}" stroke-width="1.25"/>
      <path d="M 318,238 L 352,250 L 368,232" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M 412,234 L 434,250 L 456,236" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>
    </g>
    <path d="M 332,126 L 332,178 M 346,280 L 360,320" fill="none" stroke="#e0f2fe" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 3"/>
    <path d="M 426,296 L 420,256 M 404,132 L 422,102" fill="none" stroke="#ffe4e6" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 3"/>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lVena, x: 316, y: 146, side: 'left', color: '#0284c7' },
      { layer: lRV, x: 334, y: 294, side: 'left', color: '#1d4ed8' },
      { layer: lSep, x: 392, y: 342, side: 'left', color: '#fb7185' },
      { layer: lAorta, x: 438, y: 102, side: 'right', color: '#e11d48' },
      { layer: lLA, x: 468, y: 204, side: 'right', color: '#f43f5e' },
      { layer: lLV, x: 458, y: 300, side: 'right', color: '#9f1239' },
    ],
    'CORONAL CUTAWAY · HUMAN HEART',
    [332, 130],
    [426, 290],
    opts
  );
}

// =====================================================================
// 3. HUMAN HAND (Bones, Arteries, Veins, Nerves & Tendons)
// =====================================================================
function compileHandSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lSkin = matchLayer(L, /skin|epiderm|palm|tissue|fascia/i, L.length - 1);
  const lVein = matchLayer(L, /vein|venous|dorsal|basilic|cephalic/i, 1);
  const lArt = matchLayer(L, /arter|palmar\s*arch|radial|ulnar|blood/i, 2);
  const lBone = matchLayer(L, /bone|phalang|metacarp|carpal|radius|ulna|skelet/i, 0);
  const lNerve = matchLayer(L, /nerve|median|tendon|ligament|flexor/i, 3);
  const lNail = matchLayer(L, /muscle|thenar|joint|capillar/i, Math.max(0, L.length - 2));

  const defs = `
    <linearGradient id="hnd-skin" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f8e8dc" stop-opacity="0.92"/><stop offset="100%" stop-color="#e5c8b4" stop-opacity="0.9"/>
    </linearGradient>
    <linearGradient id="hnd-bone" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#fffdf8"/><stop offset="100%" stop-color="#dfd7c7"/>
    </linearGradient>
  `;

  // Palm & 5 finger silhouette centered around x=380
  const body = `
    <ellipse cx="380" cy="404" rx="88" ry="9" fill="#0f172a" opacity="0.08"/>
    <g id="${esc(lSkin.id)}">
      <path d="M 332,400 L 332,320 C 314,306 286,282 268,258 C 258,244 268,228 282,238 L 316,268 L 314,198 C 312,170 314,118 320,98 C 325,84 342,86 344,102 L 348,176 L 354,78 C 356,60 374,60 376,78 L 378,170 L 386,80 C 388,62 406,64 406,82 L 404,176 L 418,108 C 424,90 442,96 438,114 L 424,198 C 430,240 426,294 416,326 L 416,400 Z" fill="url(#hnd-skin)" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    </g>
    <g id="${esc(lBone.id)}">
      <!-- Radius & Ulna forearm bones -->
      <rect x="342" y="324" width="22" height="74" rx="8" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1.15"/>
      <rect x="382" y="324" width="19" height="74" rx="7" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1.15"/>
      <!-- Carpals -->
      <circle cx="350" cy="306" r="8" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1"/>
      <circle cx="368" cy="308" r="8.5" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1"/>
      <circle cx="386" cy="306" r="8" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1"/>
      <circle cx="399" cy="296" r="7" fill="url(#hnd-bone)" stroke="#78716c" stroke-width="1"/>
      <!-- Metacarpals & Phalanges -->
      <g stroke="#78716c" stroke-width="1" fill="url(#hnd-bone)">
        <!-- Thumb -->
        <line x1="336" y1="294" x2="298" y2="262" stroke="#dfd7c7" stroke-width="9" stroke-linecap="round"/>
        <line x1="336" y1="294" x2="298" y2="262" stroke="#78716c" stroke-width="1.1" stroke-dasharray="1 0"/>
        <line x1="292" y1="258" x2="274" y2="242" stroke="#dfd7c7" stroke-width="7.5" stroke-linecap="round"/>
        <!-- Index -->
        <rect x="330" y="206" width="9" height="82" rx="4"/>
        <rect x="328" y="148" width="8.5" height="50" rx="4"/>
        <rect x="327" y="102" width="7.5" height="38" rx="3.5"/>
        <!-- Middle -->
        <rect x="360" y="196" width="9.5" height="94" rx="4"/>
        <rect x="360" y="128" width="9" height="60" rx="4"/>
        <rect x="361" y="76" width="8" height="44" rx="3.5"/>
        <!-- Ring -->
        <rect x="388" y="202" width="9" height="88" rx="4"/>
        <rect x="391" y="136" width="8.5" height="58" rx="4"/>
        <rect x="394" y="86" width="7.5" height="42" rx="3.5"/>
        <!-- Pinky -->
        <rect x="408" y="218" width="8" height="72" rx="4"/>
        <rect x="415" y="164" width="7.5" height="48" rx="3.5"/>
        <rect x="421" y="120" width="7" height="36" rx="3.5"/>
      </g>
    </g>
    <g id="${esc(lArt.id)}" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <!-- Radial & Ulnar arteries + palmar arch + digital branches -->
      <path d="M 340,398 L 340,280 C 344,242 368,236 396,246 L 406,274 L 406,398" stroke="#dc2626" stroke-width="3.2"/>
      <path d="M 340,262 L 284,238" stroke="#dc2626" stroke-width="1.9"/>
      <path d="M 344,248 L 336,108" stroke="#dc2626" stroke-width="1.9"/>
      <path d="M 370,240 L 368,84" stroke="#dc2626" stroke-width="1.9"/>
      <path d="M 392,244 L 399,94" stroke="#dc2626" stroke-width="1.8"/>
      <path d="M 402,254 L 427,124" stroke="#dc2626" stroke-width="1.7"/>
    </g>
    <g id="${esc(lVein.id)}" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <!-- Dorsal venous arch + cephalic/basilic veins -->
      <path d="M 352,398 C 350,342 332,300 326,256 C 346,214 388,214 410,254 C 414,296 398,342 396,398" stroke="#2563eb" stroke-width="3" opacity="0.92"/>
      <path d="M 326,248 L 318,128" stroke="#2563eb" stroke-width="1.7" opacity="0.88"/>
      <path d="M 356,224 L 354,96" stroke="#2563eb" stroke-width="1.8" opacity="0.88"/>
      <path d="M 382,222 L 385,102" stroke="#2563eb" stroke-width="1.7" opacity="0.88"/>
      <path d="M 408,244 L 418,136" stroke="#2563eb" stroke-width="1.6" opacity="0.88"/>
      <path d="M 332,276 L 278,248" stroke="#2563eb" stroke-width="1.6" opacity="0.88"/>
    </g>
    <g id="${esc(lNerve.id)}" fill="none" stroke-linecap="round">
      <!-- Median nerve (gold) -->
      <path d="M 372,398 L 372,262 M 372,262 L 348,224 M 372,262 L 374,196 M 372,262 L 394,218" stroke="#d97706" stroke-width="2.2" stroke-dasharray="5 3"/>
    </g>
    <g id="${esc(lNail.id)}">
      <ellipse cx="328" cy="284" rx="18" ry="28" fill="#fb7185" fill-opacity="0.2" stroke="#e11d48" stroke-width="0.9" stroke-dasharray="3 2"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lVein, x: 356, y: 182, side: 'left', color: '#2563eb' },
      { layer: lArt, x: 340, y: 262, side: 'left', color: '#dc2626' },
      { layer: lNail, x: 320, y: 292, side: 'left', color: '#e11d48' },
      { layer: lSkin, x: 428, y: 128, side: 'right', color: '#d97706' },
      { layer: lBone, x: 396, y: 158, side: 'right', color: '#78716c' },
      { layer: lNerve, x: 372, y: 340, side: 'right', color: '#d97706' },
    ],
    'PALMAR & DORSAL · HAND ANATOMY',
    [340, 390],
    [368, 92],
    opts
  );
}

// =====================================================================
// 4. BLOOD VESSEL (Artery / Vein / Valve / Red Blood Cells Cutaway)
// =====================================================================
function compileVascularSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lExt = matchLayer(L, /externa|outer|adventitia|connective/i, L.length - 1);
  const lMed = matchLayer(L, /media|muscle|elastic|smooth/i, 2);
  const lInt = matchLayer(L, /intima|endothel|inner|lining/i, 1);
  const lValve = matchLayer(L, /valve|cusp|flap|backflow/i, 3);
  const lRbc = matchLayer(L, /red\s*blood|rbc|erythrocyte|cell|plasma|flow|lumen/i, 0);

  const defs = `
    <linearGradient id="vs-outer" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#dbeafe"/><stop offset="50%" stop-color="#93c5fd"/><stop offset="100%" stop-color="#3b82f6"/>
    </linearGradient>
    <linearGradient id="vs-lumen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#991b1b"/><stop offset="50%" stop-color="#7f1d1d"/><stop offset="100%" stop-color="#450a0a"/>
    </linearGradient>
  `;

  const rbcs = [
    [252, 232, 16, 10],
    [306, 206, 15, 9],
    [358, 240, 17, 10],
    [426, 212, 15, 9],
    [478, 234, 16, 10],
    [516, 208, 14, 9],
  ]
    .map(
      ([x, y, rx, ry]) =>
        `<g><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#ef4444" stroke="#7f1d1d" stroke-width="1"/><ellipse cx="${x}" cy="${y}" rx="${(rx * 0.45).toFixed(1)}" ry="${(ry * 0.45).toFixed(1)}" fill="#b91c1c"/></g>`
    )
    .join('');

  const body = `
    <ellipse cx="380" cy="340" rx="160" ry="12" fill="#0f172a" opacity="0.1"/>
    <g id="${esc(lExt.id)}">
      <rect x="206" y="138" width="348" height="168" rx="22" fill="url(#vs-outer)" stroke="${INK}" stroke-width="1.45"/>
    </g>
    <g id="${esc(lMed.id)}">
      <rect x="206" y="156" width="348" height="132" fill="#fecdd3" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lInt.id)}">
      <rect x="206" y="176" width="348" height="92" fill="#fef08a" stroke="${INK}" stroke-width="1.1"/>
    </g>
    <g id="${esc(lRbc.id)}">
      <rect x="206" y="186" width="348" height="72" fill="url(#vs-lumen)"/>
      ${rbcs}
      <circle cx="330" cy="220" r="8" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>
      <path d="M 232,222 L 520,222" fill="none" stroke="#fca5a5" stroke-width="1.4" stroke-dasharray="6 6" opacity="0.6"/>
    </g>
    <g id="${esc(lValve.id)}">
      <path d="M 380,186 C 398,196 410,210 416,222 C 398,216 386,204 380,186 Z" fill="#dbeafe" stroke="${INK}" stroke-width="1.2"/>
      <path d="M 380,258 C 398,248 410,234 416,222 C 398,228 386,240 380,258 Z" fill="#dbeafe" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <!-- Front end cross-section ring -->
    <ellipse cx="206" cy="222" rx="22" ry="84" fill="#60a5fa" stroke="${INK}" stroke-width="1.4"/>
    <ellipse cx="206" cy="222" rx="16" ry="64" fill="#fecdd3" stroke="${INK}" stroke-width="1.1"/>
    <ellipse cx="206" cy="222" rx="10" ry="38" fill="#7f1d1d" stroke="${INK}" stroke-width="1"/>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lExt, x: 280, y: 146, side: 'left', color: '#2563eb' },
      { layer: lMed, x: 280, y: 166, side: 'left', color: '#f43f5e' },
      { layer: lInt, x: 280, y: 181, side: 'left', color: '#ca8a04' },
      { layer: lValve, x: 400, y: 204, side: 'right', color: '#3b82f6' },
      { layer: lRbc, x: 478, y: 234, side: 'right', color: '#dc2626' },
    ],
    'VESSEL CUTAWAY · VEIN & ARTERY',
    [224, 222],
    [536, 222],
    opts
  );
}

// =====================================================================
// 5. HUMAN LUNGS (Trachea, Bronchi, Lobes, Alveoli, Diaphragm)
// =====================================================================
function compileLungsSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lTrach = matchLayer(L, /trachea|windpipe|larynx|ring/i, L.length - 1);
  const lBronch = matchLayer(L, /bronch/i, 2);
  const lLobe = matchLayer(L, /lung|lobe|pleura|tissue/i, 1);
  const lAlv = matchLayer(L, /alveol|air\s*sac|capillar|gas/i, 3);
  const lDiap = matchLayer(L, /diaphragm|muscle/i, 0);

  const defs = `
    <linearGradient id="lg-lung" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fde2e4"/><stop offset="100%" stop-color="#e5989b"/>
    </linearGradient>
    <linearGradient id="lg-diap" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f87171"/><stop offset="100%" stop-color="#991b1b"/>
    </linearGradient>
  `;

  const rings = Array.from({ length: 8 })
    .map((_, i) => `<rect x="366" y="${90 + i * 11}" width="28" height="6" rx="3" fill="#e0f2fe" stroke="${INK}" stroke-width="0.9"/>`)
    .join('');

  const body = `
    <ellipse cx="380" cy="382" rx="124" ry="12" fill="#0f172a" opacity="0.08"/>
    <g id="${esc(lLobe.id)}">
      <path d="M 358,158 C 314,158 264,200 258,284 C 254,322 274,344 306,334 C 334,326 356,310 364,284 L 364,174 Z" fill="url(#lg-lung)" stroke="${INK}" stroke-width="1.45"/>
      <path d="M 402,158 C 446,158 496,200 502,284 C 506,322 486,344 454,334 C 426,326 404,310 396,284 L 396,174 Z" fill="url(#lg-lung)" stroke="${INK}" stroke-width="1.45"/>
      <path d="M 262,248 Q 312,240 362,256 M 498,256 Q 448,248 398,266" fill="none" stroke="#be6b74" stroke-width="1.1" opacity="0.65"/>
    </g>
    <g id="${esc(lTrach.id)}">
      <rect x="368" y="84" width="24" height="96" rx="4" fill="#bae6fd" stroke="${INK}" stroke-width="1.35"/>
      ${rings}
    </g>
    <g id="${esc(lBronch.id)}" fill="none" stroke="#7dd3fc" stroke-linecap="round">
      <path d="M 380,178 L 326,222 L 296,258 M 326,222 L 304,208 M 326,222 L 330,272 M 380,178 L 434,222 L 464,258 M 434,222 L 456,208 M 434,222 L 430,272" stroke="${INK}" stroke-width="8"/>
      <path d="M 380,178 L 326,222 L 296,258 M 326,222 L 304,208 M 326,222 L 330,272 M 380,178 L 434,222 L 464,258 M 434,222 L 456,208 M 434,222 L 430,272" stroke="#bae6fd" stroke-width="5"/>
    </g>
    <g id="${esc(lAlv.id)}">
      <circle cx="464" cy="264" r="9" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
      <circle cx="478" cy="272" r="9" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
      <circle cx="458" cy="282" r="9" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
      <circle cx="474" cy="288" r="8.5" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
      <circle cx="294" cy="266" r="8.5" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
      <circle cx="282" cy="280" r="8.5" fill="#fecdd3" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lDiap.id)}">
      <path d="M 254,352 C 314,312 446,312 506,352 L 500,368 C 446,334 314,334 260,368 Z" fill="url(#lg-diap)" stroke="${INK}" stroke-width="1.35"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lTrach, x: 368, y: 120, side: 'left', color: '#0284c7' },
      { layer: lLobe, x: 274, y: 222, side: 'left', color: '#e11d48' },
      { layer: lDiap, x: 296, y: 344, side: 'left', color: '#b91c1c' },
      { layer: lBronch, x: 432, y: 220, side: 'right', color: '#0ea5e9' },
      { layer: lAlv, x: 478, y: 278, side: 'right', color: '#f43f5e' },
    ],
    'ANTERIOR CUTAWAY · RESPIRATORY SYSTEM',
    [380, 92],
    [468, 276],
    opts
  );
}

// =====================================================================
// 6. HUMAN EYE (Sagittal Cross-Section)
// =====================================================================
function compileEyeSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lCornea = matchLayer(L, /cornea|anterior/i, L.length - 1);
  const lIris = matchLayer(L, /iris|pupil/i, 2);
  const lLens = matchLayer(L, /lens|ciliary/i, 3);
  const lRetina = matchLayer(L, /retina|fovea|macula|choroid/i, 1);
  const lOptic = matchLayer(L, /optic|nerve|blind/i, 0);
  const lSclera = matchLayer(L, /sclera|vitreous|humor|outer/i, Math.max(0, L.length - 2));

  const defs = `
    <radialGradient id="eye-vit" cx="45%" cy="45%" r="60%">
      <stop offset="0%" stop-color="#f0f9ff"/><stop offset="100%" stop-color="#bae6fd"/>
    </radialGradient>
  `;

  const body = `
    <g id="${esc(lSclera.id)}">
      <circle cx="386" cy="228" r="108" fill="#f8fafc" stroke="${INK}" stroke-width="1.6"/>
      <circle cx="386" cy="228" r="96" fill="url(#eye-vit)" stroke="#dc2626" stroke-width="2.2"/>
    </g>
    <g id="${esc(lRetina.id)}">
      <path d="M 332,148 A 92,92 0 1 1 332,308" fill="none" stroke="#f59e0b" stroke-width="5" stroke-linecap="round"/>
    </g>
    <g id="${esc(lOptic.id)}">
      <path d="M 480,210 L 538,202 L 542,246 L 480,248 Z" fill="#fde68a" stroke="${INK}" stroke-width="1.35"/>
      <path d="M 488,222 L 536,216 M 488,236 L 538,232" stroke="#b45309" stroke-width="1" stroke-dasharray="4 3"/>
    </g>
    <g id="${esc(lCornea.id)}">
      <path d="M 294,174 C 244,194 244,262 294,282 C 280,248 280,208 294,174 Z" fill="#e0f2fe" fill-opacity="0.82" stroke="${INK}" stroke-width="1.45"/>
    </g>
    <g id="${esc(lIris.id)}">
      <path d="M 298,176 L 310,180 L 310,208 L 296,208 Z" fill="#0284c7" stroke="${INK}" stroke-width="1.2"/>
      <path d="M 296,248 L 310,248 L 310,276 L 298,280 Z" fill="#0284c7" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lLens.id)}">
      <ellipse cx="326" cy="228" rx="14" ry="30" fill="#ffffff" fill-opacity="0.92" stroke="${INK}" stroke-width="1.35"/>
    </g>
    <path d="M 224,208 L 326,208 L 472,228 M 224,248 L 326,248 L 472,228" fill="none" stroke="#eab308" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.75"/>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lCornea, x: 262, y: 212, side: 'left', color: '#38bdf8' },
      { layer: lIris, x: 300, y: 192, side: 'left', color: '#0284c7' },
      { layer: lLens, x: 326, y: 248, side: 'left', color: '#64748b' },
      { layer: lSclera, x: 422, y: 130, side: 'right', color: '#475569' },
      { layer: lRetina, x: 458, y: 294, side: 'right', color: '#f59e0b' },
      { layer: lOptic, x: 526, y: 224, side: 'right', color: '#d97706' },
    ],
    'SAGITTAL SECTION · HUMAN EYE',
    [232, 228],
    [472, 228],
    opts
  );
}

// =====================================================================
// 7. HUMAN KIDNEY (Coronal Cutaway — cortex, medulla pyramids, pelvis, ureter)
// =====================================================================
function compileKidneySvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lCortex = matchLayer(L, /cortex|capsule|outer/i, L.length - 1);
  const lMedulla = matchLayer(L, /medulla|pyramid|nephron|papilla/i, 2);
  const lPelvis = matchLayer(L, /pelvis|calyx|calyces/i, 1);
  const lUreter = matchLayer(L, /ureter|tube|urine/i, 0);
  const lVess = matchLayer(L, /artery|vein|renal\s*blood|hilum/i, 3);

  const defs = `
    <linearGradient id="kd-out" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f87171"/><stop offset="100%" stop-color="#991b1b"/>
    </linearGradient>
    <linearGradient id="kd-pel" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fef3c7"/><stop offset="100%" stop-color="#fbbf24"/>
    </linearGradient>
  `;

  const body = `
    <ellipse cx="380" cy="390" rx="84" ry="10" fill="#0f172a" opacity="0.08"/>
    <g id="${esc(lVess.id)}">
      <path d="M 390,214 L 496,196 L 496,214 L 390,230 Z" fill="#e11d48" stroke="${INK}" stroke-width="1.2"/>
      <path d="M 390,236 L 496,232 L 496,250 L 390,252 Z" fill="#2563eb" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lCortex.id)}">
      <path d="M 412,188 C 426,120 374,80 318,96 C 246,118 228,228 258,312 C 282,374 358,382 404,334 C 424,312 426,272 402,258 C 384,244 384,218 412,188 Z" fill="url(#kd-out)" stroke="${INK}" stroke-width="1.5"/>
    </g>
    <g id="${esc(lMedulla.id)}">
      <path d="M 340,126 L 312,158 L 348,176 Z" fill="#7f1d1d" stroke="${INK}" stroke-width="1"/>
      <path d="M 284,182 L 268,224 L 318,218 Z" fill="#7f1d1d" stroke="${INK}" stroke-width="1"/>
      <path d="M 274,254 L 292,296 L 326,262 Z" fill="#7f1d1d" stroke="${INK}" stroke-width="1"/>
      <path d="M 316,320 L 356,338 L 352,292 Z" fill="#7f1d1d" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lPelvis.id)}">
      <path d="M 326,164 L 354,198 L 320,214 L 346,234 L 324,264 L 356,262 L 354,296 L 382,256 C 402,252 418,242 422,226 C 408,214 388,208 372,202 L 346,160 Z" fill="url(#kd-pel)" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lUreter.id)}">
      <path d="M 408,252 C 424,298 424,344 422,390 L 440,390 C 442,340 442,294 422,246 Z" fill="url(#kd-pel)" stroke="${INK}" stroke-width="1.25"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lCortex, x: 266, y: 152, side: 'left', color: '#dc2626' },
      { layer: lMedulla, x: 286, y: 214, side: 'left', color: '#7f1d1d' },
      { layer: lPelvis, x: 360, y: 244, side: 'right', color: '#d97706' },
      { layer: lVess, x: 478, y: 210, side: 'right', color: '#2563eb' },
      { layer: lUreter, x: 432, y: 344, side: 'right', color: '#f59e0b' },
    ],
    'CORONAL CUTAWAY · HUMAN KIDNEY',
    [490, 206],
    [432, 380],
    opts
  );
}

// =====================================================================
// 8. DIGESTIVE SYSTEM (Esophagus, Liver, Stomach, Pancreas, Intestines)
// =====================================================================
function compileDigestiveSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lEsoph = matchLayer(L, /esoph|throat|gullet/i, L.length - 1);
  const lLiver = matchLayer(L, /liver|gall/i, 2);
  const lStom = matchLayer(L, /stomach|gastric|rugae/i, 1);
  const lPanc = matchLayer(L, /pancreas|duoden/i, 3);
  const lSmall = matchLayer(L, /small\s*intestine|jejunum|ileum/i, 0);
  const lLarge = matchLayer(L, /large\s*intestine|colon|rectum/i, Math.max(0, L.length - 2));

  const defs = `
    <linearGradient id="dg-liv" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#c2410c"/><stop offset="100%" stop-color="#7c2d12"/>
    </linearGradient>
    <linearGradient id="dg-stm" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fda4af"/><stop offset="100%" stop-color="#e11d48"/>
    </linearGradient>
  `;

  const body = `
    <g id="${esc(lEsoph.id)}">
      <rect x="372" y="72" width="16" height="82" rx="6" fill="#fecdd3" stroke="${INK}" stroke-width="1.3"/>
    </g>
    <g id="${esc(lLiver.id)}">
      <path d="M 294,158 C 322,140 378,144 388,162 C 364,174 334,196 300,206 C 284,194 282,174 294,158 Z" fill="url(#dg-liv)" stroke="${INK}" stroke-width="1.35"/>
      <ellipse cx="336" cy="202" rx="10" ry="6" fill="#16a34a" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lStom.id)}">
      <path d="M 380,150 C 424,142 454,178 442,216 C 430,248 386,254 364,232 C 350,218 358,196 378,194 C 392,192 400,174 380,150 Z" fill="url(#dg-stm)" stroke="${INK}" stroke-width="1.35"/>
    </g>
    <g id="${esc(lPanc.id)}">
      <path d="M 358,244 C 388,236 426,238 446,246 C 446,258 408,266 358,258 Z" fill="#fde68a" stroke="${INK}" stroke-width="1.15"/>
    </g>
    <g id="${esc(lLarge.id)}">
      <path d="M 312,356 L 312,282 C 312,262 448,262 448,282 L 448,358 C 448,372 402,370 388,370 L 388,392" fill="none" stroke="${INK}" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 312,356 L 312,282 C 312,262 448,262 448,282 L 448,358 C 448,372 402,370 388,370 L 388,392" fill="none" stroke="#fdba74" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <g id="${esc(lSmall.id)}">
      <path d="M 338,292 C 362,284 402,286 422,296 C 422,310 342,306 340,320 C 340,334 420,330 420,342 C 420,352 356,352 342,344" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/>
      <path d="M 338,292 C 362,284 402,286 422,296 C 422,310 342,306 340,320 C 340,334 420,330 420,342 C 420,352 356,352 342,344" fill="none" stroke="#fda4af" stroke-width="12" stroke-linecap="round"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lEsoph, x: 372, y: 108, side: 'left', color: '#fb7185' },
      { layer: lLiver, x: 306, y: 174, side: 'left', color: '#c2410c' },
      { layer: lLarge, x: 308, y: 318, side: 'left', color: '#ea580c' },
      { layer: lStom, x: 432, y: 192, side: 'right', color: '#e11d48' },
      { layer: lPanc, x: 438, y: 248, side: 'right', color: '#d97706' },
      { layer: lSmall, x: 416, y: 320, side: 'right', color: '#f43f5e' },
    ],
    'ANTERIOR VIEW · DIGESTIVE TRACT',
    [380, 78],
    [388, 384],
    opts
  );
}

// =====================================================================
// 9. BONE & MUSCLE CUTAWAY (Long bone + marrow + compact + osteons)
// =====================================================================
function compileBoneSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lPeri = matchLayer(L, /periost|outer|membrane|cartilage/i, L.length - 1);
  const lComp = matchLayer(L, /compact|cortical|shaft|osteon/i, 2);
  const lSpon = matchLayer(L, /spongy|trabec|cancellous|epiphysis/i, 1);
  const lMar = matchLayer(L, /marrow|yellow|red|cavity|blood/i, 0);
  const lVess = matchLayer(L, /vessel|artery|nerve|haversian|canal/i, 3);

  const defs = `
    <linearGradient id="bn-ivory" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#fffdf8"/><stop offset="65%" stop-color="#f3ede0"/><stop offset="100%" stop-color="#d6cbb6"/>
    </linearGradient>
    <linearGradient id="bn-mar" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fde047"/><stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
  `;

  const body = `
    <ellipse cx="380" cy="394" rx="82" ry="10" fill="#0f172a" opacity="0.09"/>
    <g id="${esc(lPeri.id)}">
      <path d="M 332,124 C 314,98 338,76 364,88 C 378,76 410,74 422,94 C 446,102 440,136 414,148 L 414,344 C 436,358 432,390 404,386 C 388,396 362,392 348,382 C 324,382 318,354 344,340 L 344,148 C 330,142 326,134 332,124 Z" fill="url(#bn-ivory)" stroke="${INK}" stroke-width="1.45"/>
    </g>
    <g id="${esc(lSpon.id)}">
      <ellipse cx="378" cy="116" rx="40" ry="26" fill="#fecaca" stroke="#9f1239" stroke-width="1.1" stroke-dasharray="3 2"/>
      <ellipse cx="378" cy="364" rx="34" ry="20" fill="#fecaca" stroke="#9f1239" stroke-width="1" stroke-dasharray="3 2"/>
    </g>
    <g id="${esc(lComp.id)}">
      <rect x="350" y="156" width="58" height="176" rx="4" fill="#e7e0d2" stroke="${INK}" stroke-width="1.25"/>
    </g>
    <g id="${esc(lMar.id)}">
      <rect x="364" y="164" width="30" height="160" rx="8" fill="url(#bn-mar)" stroke="#b45309" stroke-width="1.1"/>
    </g>
    <g id="${esc(lVess.id)}">
      <path d="M 374,166 L 374,322" stroke="#dc2626" stroke-width="2" stroke-linecap="round"/>
      <path d="M 384,166 L 384,322" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lSpon, x: 346, y: 118, side: 'left', color: '#e11d48' },
      { layer: lComp, x: 352, y: 222, side: 'left', color: '#78716c' },
      { layer: lPeri, x: 422, y: 122, side: 'right', color: '#a8a29e' },
      { layer: lMar, x: 392, y: 242, side: 'right', color: '#d97706' },
      { layer: lVess, x: 384, y: 300, side: 'right', color: '#2563eb' },
    ],
    'LONGITUDINAL CUTAWAY · BONE',
    [378, 168],
    [378, 322],
    opts
  );
}

// =====================================================================
// 10. EUKARYOTIC CELL (Animal & Plant Cell Cutaway)
// =====================================================================
function compileCellSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const isPlant = /plant|chloroplast|vacuole|cell\s*wall/i.test(`${bp.title} ${bp.layers.map((l) => l.label).join(' ')}`);
  const lWall = matchLayer(L, /membrane|wall|outer|plasma/i, L.length - 1);
  const lNuc = matchLayer(L, /nucle/i, 1);
  const lMito = matchLayer(L, /mitochondri/i, 2);
  const lEr = matchLayer(L, /endoplasmic|\ber\b|ribosom/i, 3);
  const lGolgi = matchLayer(L, /golgi|vesicle|lysosom/i, 0);
  const lExtra = matchLayer(L, /chloroplast|vacuole|cytoplasm|cytosol/i, Math.max(0, L.length - 2));

  const defs = `
    <radialGradient id="cl-cyto" cx="45%" cy="40%" r="65%">
      <stop offset="0%" stop-color="${isPlant ? '#ecfccb' : '#f0f9ff'}"/>
      <stop offset="100%" stop-color="${isPlant ? '#bef264' : '#bae6fd'}"/>
    </radialGradient>
    <radialGradient id="cl-nuc" cx="40%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#ddd6fe"/><stop offset="100%" stop-color="#7c3aed"/>
    </radialGradient>
  `;

  const body = `
    <ellipse cx="380" cy="368" rx="146" ry="18" fill="#0f172a" opacity="0.09"/>
    <g id="${esc(lWall.id)}">
      ${
        isPlant
          ? `<rect x="244" y="106" width="272" height="236" rx="44" fill="#15803d" stroke="${INK}" stroke-width="1.5"/>
             <rect x="258" y="120" width="244" height="208" rx="34" fill="url(#cl-cyto)" stroke="#059669" stroke-width="1.5"/>`
          : `<ellipse cx="380" cy="226" rx="138" ry="118" fill="#38bdf8" stroke="${INK}" stroke-width="1.5"/>
             <ellipse cx="380" cy="226" rx="126" ry="106" fill="url(#cl-cyto)" stroke="#0284c7" stroke-width="1.2"/>`
      }
    </g>
    ${
      isPlant
        ? `<g id="${esc(lExtra.id)}">
             <ellipse cx="428" cy="244" rx="54" ry="42" fill="#dbeafe" stroke="#2563eb" stroke-width="1.2"/>
             <ellipse cx="310" cy="272" rx="22" ry="12" fill="#16a34a" stroke="${INK}" stroke-width="1.1"/>
             <ellipse cx="446" cy="166" rx="22" ry="12" fill="#16a34a" stroke="${INK}" stroke-width="1.1"/>
           </g>`
        : `<g id="${esc(lExtra.id)}">
             <circle cx="448" cy="264" r="14" fill="#fde68a" stroke="${INK}" stroke-width="1.1"/>
             <circle cx="312" cy="182" r="10" fill="#fde68a" stroke="${INK}" stroke-width="1"/>
           </g>`
    }
    <g id="${esc(lNuc.id)}">
      <circle cx="352" cy="212" r="44" fill="url(#cl-nuc)" stroke="${INK}" stroke-width="1.4"/>
      <circle cx="352" cy="212" r="16" fill="#4c1d95" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lEr.id)}" fill="none" stroke="#6366f1" stroke-width="4" stroke-linecap="round">
      <path d="M 300,226 C 288,200 308,166 340,158"/>
      <path d="M 288,236 C 276,204 298,154 342,146"/>
    </g>
    <g id="${esc(lMito.id)}">
      <ellipse cx="436" cy="196" rx="28" ry="14" fill="#fb923c" stroke="${INK}" stroke-width="1.2" transform="rotate(-18 436 196)"/>
      <path d="M 418,200 L 428,192 L 434,200 L 442,190 L 452,196" fill="none" stroke="#fff7ed" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="328" cy="292" rx="24" ry="12" fill="#fb923c" stroke="${INK}" stroke-width="1.15" transform="rotate(14 328 292)"/>
    </g>
    <g id="${esc(lGolgi.id)}" fill="none" stroke="#f59e0b" stroke-width="4.5" stroke-linecap="round">
      <path d="M 392,292 C 406,282 424,282 436,292"/>
      <path d="M 388,304 C 406,294 426,294 440,304"/>
      <path d="M 394,316 C 408,308 424,308 434,316"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    defs,
    [
      { layer: lWall, x: 262, y: 158, side: 'left', color: isPlant ? '#15803d' : '#0284c7' },
      { layer: lEr, x: 294, y: 204, side: 'left', color: '#6366f1' },
      { layer: lNuc, x: 334, y: 224, side: 'left', color: '#7c3aed' },
      { layer: lMito, x: 454, y: 192, side: 'right', color: '#ea580c' },
      { layer: lExtra, x: 460, y: 256, side: 'right', color: isPlant ? '#16a34a' : '#d97706' },
      { layer: lGolgi, x: 434, y: 304, side: 'right', color: '#f59e0b' },
    ],
    isPlant ? 'CUTAWAY · PLANT CELL' : 'CUTAWAY · ANIMAL CELL',
    [352, 212],
    [436, 196],
    opts
  );
}

// =====================================================================
// 11. DNA DOUBLE HELIX
// =====================================================================
function compileDnaSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lBack = matchLayer(L, /backbone|sugar|phosphate|strand/i, L.length - 1);
  const lAT = matchLayer(L, /adenine|thymine|a-t|base/i, 1);
  const lGC = matchLayer(L, /guanine|cytosine|g-c/i, 2);
  const lBond = matchLayer(L, /hydrogen|bond|rung/i, 0);
  const lGroove = matchLayer(L, /groove|major|minor|helix|turn/i, 3);

  const rungs: string[] = [];
  const s1Pts: string[] = [];
  const s2Pts: string[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const y = 84 + (i / n) * 290;
    const ang = (i / n) * Math.PI * 2.75;
    const dx = Math.sin(ang) * 78;
    const x1 = 380 + dx;
    const x2 = 380 - dx;
    s1Pts.push(`${x1.toFixed(1)},${y.toFixed(1)}`);
    s2Pts.push(`${x2.toFixed(1)},${y.toFixed(1)}`);
    if (i > 0 && i < n) {
      const mx = 380;
      const isAT = i % 2 === 0;
      rungs.push(
        `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${mx}" y2="${y.toFixed(1)}" stroke="${isAT ? '#e11d48' : '#0284c7'}" stroke-width="5.5" stroke-linecap="round"/>` +
        `<line x1="${mx}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${isAT ? '#f59e0b' : '#10b981'}" stroke-width="5.5" stroke-linecap="round"/>` +
        `<circle cx="${mx}" cy="${y.toFixed(1)}" r="2" fill="#ffffff"/>`
      );
    }
  }

  const body = `
    <g id="${esc(lBond.id)}">${rungs.join('')}</g>
    <g id="${esc(lAT.id)}"></g>
    <g id="${esc(lGC.id)}"></g>
    <g id="${esc(lGroove.id)}"></g>
    <g id="${esc(lBack.id)}" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="${s1Pts.join(' ')}" stroke="${INK}" stroke-width="11"/>
      <polyline points="${s1Pts.join(' ')}" stroke="#6366f1" stroke-width="7.5"/>
      <polyline points="${s2Pts.join(' ')}" stroke="${INK}" stroke-width="11"/>
      <polyline points="${s2Pts.join(' ')}" stroke="#94a3b8" stroke-width="7.5"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lBack, x: 306, y: 122, side: 'left', color: '#6366f1' },
      { layer: lAT, x: 338, y: 170, side: 'left', color: '#e11d48' },
      { layer: lGroove, x: 340, y: 298, side: 'left', color: '#64748b' },
      { layer: lGC, x: 422, y: 212, side: 'right', color: '#0284c7' },
      { layer: lBond, x: 380, y: 256, side: 'right', color: '#f59e0b' },
    ],
    'MOLECULAR · DNA DOUBLE HELIX',
    [380, 92],
    [380, 366],
    opts
  );
}

// =====================================================================
// 12. MULTIPOLAR NEURON & SYNAPSE
// =====================================================================
function compileNeuronSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lSoma = matchLayer(L, /soma|cell\s*body|nucle/i, L.length - 1);
  const lDend = matchLayer(L, /dendrit/i, 1);
  const lMyel = matchLayer(L, /myelin|schwann|sheath/i, 2);
  const lNode = matchLayer(L, /ranvier|node|axon/i, 0);
  const lTerm = matchLayer(L, /terminal|synap|bouton/i, 3);

  const body = `
    <g id="${esc(lDend.id)}" fill="none" stroke="${INK}" stroke-linecap="round">
      <path d="M 274,218 L 236,184 M 236,184 L 222,162 M 236,184 L 214,196 M 272,232 L 228,238 M 228,238 L 212,256 M 276,244 L 242,286 M 292,196 L 266,154" stroke-width="5.5"/>
      <path d="M 274,218 L 236,184 M 236,184 L 222,162 M 236,184 L 214,196 M 272,232 L 228,238 M 228,238 L 212,256 M 276,244 L 242,286 M 292,196 L 266,154" stroke="#f472b6" stroke-width="3"/>
    </g>
    <g id="${esc(lNode.id)}">
      <line x1="316" y1="228" x2="496" y2="228" stroke="${INK}" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="316" y1="228" x2="496" y2="228" stroke="#fde68a" stroke-width="3.5" stroke-linecap="round"/>
    </g>
    <g id="${esc(lMyel.id)}">
      <rect x="340" y="212" width="38" height="32" rx="12" fill="#e0f2fe" stroke="${INK}" stroke-width="1.3"/>
      <rect x="388" y="212" width="38" height="32" rx="12" fill="#e0f2fe" stroke="${INK}" stroke-width="1.3"/>
      <rect x="436" y="212" width="38" height="32" rx="12" fill="#e0f2fe" stroke="${INK}" stroke-width="1.3"/>
    </g>
    <g id="${esc(lSoma.id)}">
      <path d="M 268,214 C 270,186 306,182 322,208 C 334,226 322,252 296,256 C 272,258 264,238 268,214 Z" fill="#fbcfe8" stroke="${INK}" stroke-width="1.45"/>
      <circle cx="294" cy="224" r="14" fill="#9d174d" stroke="${INK}" stroke-width="1.15"/>
    </g>
    <g id="${esc(lTerm.id)}">
      <path d="M 494,228 L 522,196 M 494,228 L 530,228 M 494,228 L 522,262" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="526" cy="192" r="7" fill="#fbbf24" stroke="${INK}" stroke-width="1.15"/>
      <circle cx="534" cy="228" r="7" fill="#fbbf24" stroke="${INK}" stroke-width="1.15"/>
      <circle cx="526" cy="266" r="7" fill="#fbbf24" stroke="${INK}" stroke-width="1.15"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lDend, x: 236, y: 184, side: 'left', color: '#db2777' },
      { layer: lSoma, x: 292, y: 244, side: 'left', color: '#be185d' },
      { layer: lMyel, x: 408, y: 212, side: 'right', color: '#0284c7' },
      { layer: lNode, x: 431, y: 236, side: 'right', color: '#d97706' },
      { layer: lTerm, x: 528, y: 228, side: 'right', color: '#f59e0b' },
    ],
    'SCHEMATIC · NEURON & SYNAPSE',
    [296, 228],
    [524, 228],
    opts
  );
}

// =====================================================================
// 13. LEAF CROSS-SECTION (Photosynthesis)
// =====================================================================
function compileLeafSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lCut = matchLayer(L, /cuticle|waxy|upper/i, L.length - 1);
  const lPal = matchLayer(L, /palisade|chloroplast/i, 2);
  const lSpo = matchLayer(L, /spongy|mesophyll|air/i, 1);
  const lVasc = matchLayer(L, /xylem|phloem|vein|vascular|bundle/i, 3);
  const lStoma = matchLayer(L, /stom|guard|lower|epiderm/i, 0);

  const palisade = Array.from({ length: 10 })
    .map((_, i) => `<rect x="${228 + i * 30}" y="148" width="26" height="66" rx="8" fill="#4ade80" stroke="${INK}" stroke-width="1"/>`)
    .join('');

  const body = `
    <g id="${esc(lCut.id)}">
      <rect x="218" y="110" width="324" height="14" rx="4" fill="#fef08a" stroke="${INK}" stroke-width="1.2"/>
      <rect x="218" y="124" width="324" height="22" fill="#dcfce7" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lPal.id)}">
      <rect x="218" y="146" width="324" height="72" fill="#f0fdf4" stroke="${INK}" stroke-width="1"/>
      ${palisade}
    </g>
    <g id="${esc(lSpo.id)}">
      <rect x="218" y="218" width="324" height="82" fill="#ecfdf5" stroke="${INK}" stroke-width="1"/>
      <circle cx="252" cy="246" r="18" fill="#86efac" stroke="${INK}" stroke-width="1"/>
      <circle cx="298" cy="264" r="17" fill="#86efac" stroke="${INK}" stroke-width="1"/>
      <circle cx="458" cy="248" r="18" fill="#86efac" stroke="${INK}" stroke-width="1"/>
      <circle cx="506" cy="268" r="16" fill="#86efac" stroke="${INK}" stroke-width="1"/>
      <circle cx="348" cy="272" r="15" fill="#86efac" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lVasc.id)}">
      <circle cx="392" cy="246" r="32" fill="#fef3c7" stroke="${INK}" stroke-width="1.3"/>
      <circle cx="384" cy="236" r="8" fill="#38bdf8" stroke="${INK}" stroke-width="1"/>
      <circle cx="400" cy="236" r="8" fill="#38bdf8" stroke="${INK}" stroke-width="1"/>
      <circle cx="392" cy="256" r="10" fill="#fb923c" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lStoma.id)}">
      <rect x="218" y="300" width="132" height="22" fill="#dcfce7" stroke="${INK}" stroke-width="1.2"/>
      <rect x="404" y="300" width="138" height="22" fill="#dcfce7" stroke="${INK}" stroke-width="1.2"/>
      <ellipse cx="362" cy="312" rx="12" ry="8" fill="#16a34a" stroke="${INK}" stroke-width="1.1"/>
      <ellipse cx="392" cy="312" rx="12" ry="8" fill="#16a34a" stroke="${INK}" stroke-width="1.1"/>
      <path d="M 377,354 L 377,316" stroke="#0284c7" stroke-width="2" stroke-dasharray="3 3"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lCut, x: 244, y: 118, side: 'left', color: '#ca8a04' },
      { layer: lPal, x: 242, y: 182, side: 'left', color: '#16a34a' },
      { layer: lSpo, x: 252, y: 246, side: 'left', color: '#4ade80' },
      { layer: lVasc, x: 400, y: 246, side: 'right', color: '#0284c7' },
      { layer: lStoma, x: 392, y: 312, side: 'right', color: '#15803d' },
    ],
    'CROSS-SECTION · PLANT LEAF',
    [377, 350],
    [377, 160],
    opts
  );
}

// =====================================================================
// 14. ANIMAL ANATOMY (Fish, Bird, Insect, Mammal/Quadruped)
// =====================================================================
function compileFishSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lGill = matchLayer(L, /gill|opercul/i, 1);
  const lHeart = matchLayer(L, /heart|circul/i, 2);
  const lSwim = matchLayer(L, /swim|bladder|buoy/i, 3);
  const lSpine = matchLayer(L, /spine|vertebr|bone|brain/i, L.length - 1);
  const lGut = matchLayer(L, /stomach|intest|gut|digest|liver/i, 0);

  const body = `
    <g id="${esc(lSpine.id)}">
      <path d="M 218,228 C 266,144 418,136 488,214 L 542,168 L 528,228 L 542,288 L 488,242 C 418,320 266,312 218,228 Z" fill="#dbeafe" stroke="${INK}" stroke-width="1.5"/>
      <path d="M 278,200 L 494,228" stroke="#64748b" stroke-width="4" stroke-linecap="round"/>
      <circle cx="256" cy="212" r="9" fill="#18181b"/><circle cx="254" cy="209" r="3" fill="#ffffff"/>
    </g>
    <g id="${esc(lGill.id)}">
      <path d="M 294,196 C 280,222 280,248 298,266" fill="none" stroke="#e11d48" stroke-width="5" stroke-linecap="round"/>
      <path d="M 306,200 C 294,222 294,244 310,260" fill="none" stroke="#fb7185" stroke-width="3.5" stroke-linecap="round"/>
    </g>
    <g id="${esc(lHeart.id)}">
      <circle cx="322" cy="264" r="11" fill="#dc2626" stroke="${INK}" stroke-width="1.15"/>
    </g>
    <g id="${esc(lSwim.id)}">
      <ellipse cx="404" cy="210" rx="52" ry="18" fill="#fef3c7" stroke="${INK}" stroke-width="1.25"/>
    </g>
    <g id="${esc(lGut.id)}">
      <path d="M 340,256 C 362,286 426,282 446,258 C 430,246 368,244 340,256 Z" fill="#fdba74" stroke="${INK}" stroke-width="1.2"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lGill, x: 294, y: 224, side: 'left', color: '#e11d48' },
      { layer: lHeart, x: 322, y: 264, side: 'left', color: '#dc2626' },
      { layer: lSpine, x: 422, y: 174, side: 'right', color: '#475569' },
      { layer: lSwim, x: 432, y: 210, side: 'right', color: '#d97706' },
      { layer: lGut, x: 416, y: 274, side: 'right', color: '#ea580c' },
    ],
    'LATERAL CUTAWAY · FISH ANATOMY',
    [294, 224],
    [420, 210],
    opts
  );
}

function compileBirdSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lBrain = matchLayer(L, /brain|head|trachea|syrinx/i, L.length - 1);
  const lLung = matchLayer(L, /lung|air\s*sac|respir/i, 1);
  const lHeart = matchLayer(L, /heart|circul/i, 2);
  const lGut = matchLayer(L, /crop|gizzard|stomach|intest|digest/i, 0);
  const lBone = matchLayer(L, /wing|keel|bone|skeleton|sternum/i, 3);

  const body = `
    <g id="${esc(lBone.id)}">
      <path d="M 248,164 L 222,174 L 250,180 C 266,226 300,298 378,304 C 446,304 494,258 538,242 L 494,218 C 452,188 374,178 308,194 C 294,164 268,148 248,164 Z" fill="#e2e8f0" stroke="${INK}" stroke-width="1.5"/>
      <path d="M 332,202 C 378,162 438,142 486,154 C 454,194 408,216 356,222 Z" fill="#cbd5e1" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lBrain.id)}">
      <circle cx="272" cy="172" r="10" fill="#fbcfe8" stroke="${INK}" stroke-width="1"/>
      <path d="M 284,186 L 326,222" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
    </g>
    <g id="${esc(lLung.id)}">
      <ellipse cx="372" cy="218" rx="34" ry="15" fill="#fecdd3" stroke="${INK}" stroke-width="1.15"/>
      <ellipse cx="422" cy="236" rx="28" ry="14" fill="#e0f2fe" stroke="${INK}" stroke-width="1"/>
    </g>
    <g id="${esc(lHeart.id)}">
      <ellipse cx="348" cy="252" rx="16" ry="13" fill="#e11d48" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lGut.id)}">
      <ellipse cx="322" cy="232" rx="14" ry="10" fill="#fde68a" stroke="${INK}" stroke-width="1"/>
      <ellipse cx="394" cy="270" rx="22" ry="16" fill="#fb923c" stroke="${INK}" stroke-width="1.15"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lBrain, x: 272, y: 172, side: 'left', color: '#db2777' },
      { layer: lHeart, x: 348, y: 252, side: 'left', color: '#e11d48' },
      { layer: lBone, x: 432, y: 162, side: 'right', color: '#64748b' },
      { layer: lLung, x: 422, y: 236, side: 'right', color: '#0284c7' },
      { layer: lGut, x: 394, y: 272, side: 'right', color: '#ea580c' },
    ],
    'LATERAL CUTAWAY · BIRD ANATOMY',
    [284, 186],
    [422, 236],
    opts
  );
}

function compileInsectSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lHead = matchLayer(L, /head|eye|antenna|brain/i, L.length - 1);
  const lThorax = matchLayer(L, /thorax|wing|leg|muscle/i, 2);
  const lHeart = matchLayer(L, /heart|dorsal|vessel/i, 3);
  const lGut = matchLayer(L, /gut|stomach|digest|abdomen/i, 1);
  const lNerve = matchLayer(L, /nerve|gangli|spiracl|trachea/i, 0);

  const body = `
    <g id="${esc(lThorax.id)}">
      <!-- Wings & legs -->
      <ellipse cx="378" cy="148" rx="46" ry="18" fill="#e0f2fe" fill-opacity="0.72" stroke="${INK}" stroke-width="1.2" transform="rotate(-18 378 148)"/>
      <path d="M 326,258 L 300,322 M 356,262 L 350,334 M 384,258 L 408,326" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
      <ellipse cx="352" cy="222" rx="48" ry="38" fill="#fed7aa" stroke="${INK}" stroke-width="1.45"/>
    </g>
    <g id="${esc(lHead.id)}">
      <circle cx="282" cy="216" r="30" fill="#fde68a" stroke="${INK}" stroke-width="1.45"/>
      <ellipse cx="272" cy="208" rx="11" ry="14" fill="#18181b"/>
      <path d="M 268,188 L 236,144 M 278,186 L 258,136" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    </g>
    <g id="${esc(lGut.id)}">
      <ellipse cx="458" cy="228" rx="68" ry="40" fill="#fde047" stroke="${INK}" stroke-width="1.45"/>
      <path d="M 304,226 L 486,232" stroke="#ea580c" stroke-width="12" stroke-linecap="round"/>
    </g>
    <g id="${esc(lHeart.id)}">
      <path d="M 358,198 L 494,206" stroke="#dc2626" stroke-width="4" stroke-linecap="round" stroke-dasharray="10 4"/>
    </g>
    <g id="${esc(lNerve.id)}">
      <path d="M 294,242 L 492,254" stroke="#7c3aed" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="348" cy="245" r="4" fill="#7c3aed"/>
      <circle cx="408" cy="249" r="4" fill="#7c3aed"/>
      <circle cx="468" cy="252" r="4" fill="#7c3aed"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lHead, x: 266, y: 196, side: 'left', color: '#ca8a04' },
      { layer: lThorax, x: 342, y: 162, side: 'left', color: '#0284c7' },
      { layer: lHeart, x: 454, y: 204, side: 'right', color: '#dc2626' },
      { layer: lGut, x: 472, y: 232, side: 'right', color: '#ea580c' },
      { layer: lNerve, x: 468, y: 254, side: 'right', color: '#7c3aed' },
    ],
    'LATERAL CUTAWAY · INSECT ANATOMY',
    [304, 226],
    [486, 232],
    opts
  );
}

function compileMammalSvg(bp: IsometricBlueprint, opts?: { liveReadoutText?: string }): CompiledSvgResult {
  const L = bp.layers;
  const lBrain = matchLayer(L, /brain|skull|head|nerv/i, L.length - 1);
  const lSpine = matchLayer(L, /spine|rib|bone|skelet|muscle/i, 2);
  const lHeart = matchLayer(L, /heart|circul/i, 3);
  const lLung = matchLayer(L, /lung|respir/i, 1);
  const lGut = matchLayer(L, /stomach|liver|intest|digest|gut|kidney/i, 0);

  const body = `
    <ellipse cx="386" cy="368" rx="134" ry="11" fill="#0f172a" opacity="0.09"/>
    <g id="${esc(lSpine.id)}">
      <path d="M 244,194 C 248,162 288,154 304,174 L 468,184 C 508,188 518,224 504,264 L 494,358 L 474,358 L 472,278 L 328,274 L 314,358 L 294,358 L 290,236 L 250,224 C 240,216 240,206 244,194 Z" fill="#f1f5f9" stroke="${INK}" stroke-width="1.5"/>
      <path d="M 294,192 L 478,198" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <path d="M 332,196 L 332,248 M 348,196 L 348,250 M 364,196 L 364,250" stroke="#cbd5e1" stroke-width="3"/>
    </g>
    <g id="${esc(lBrain.id)}">
      <ellipse cx="272" cy="182" rx="18" ry="12" fill="#fbcfe8" stroke="${INK}" stroke-width="1.15"/>
    </g>
    <g id="${esc(lLung.id)}">
      <ellipse cx="366" cy="222" rx="34" ry="22" fill="#fecdd3" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lHeart.id)}">
      <circle cx="342" cy="242" r="14" fill="#e11d48" stroke="${INK}" stroke-width="1.2"/>
    </g>
    <g id="${esc(lGut.id)}">
      <ellipse cx="426" cy="238" rx="38" ry="24" fill="#fdba74" stroke="${INK}" stroke-width="1.2"/>
    </g>
  `;

  return finalizeBioSvg(
    bp,
    body,
    '',
    [
      { layer: lBrain, x: 272, y: 182, side: 'left', color: '#db2777' },
      { layer: lHeart, x: 342, y: 242, side: 'left', color: '#e11d48' },
      { layer: lSpine, x: 432, y: 192, side: 'right', color: '#64748b' },
      { layer: lLung, x: 382, y: 214, side: 'right', color: '#fb7185' },
      { layer: lGut, x: 446, y: 242, side: 'right', color: '#ea580c' },
    ],
    'LATERAL CUTAWAY · ANIMAL ANATOMY',
    [342, 242],
    [426, 238],
    opts
  );
}

// =====================================================================
// Main Bio Dispatcher
// =====================================================================
export function compileBioBlueprintToSvg(
  blueprint: IsometricBlueprint,
  options?: { explodedOverride?: boolean; liveReadoutText?: string }
): CompiledSvgResult {
  const subject = detectBioSubject(blueprint) || 'cell';
  switch (subject) {
    case 'brain': return compileBrainSvg(blueprint, options);
    case 'heart': return compileHeartSvg(blueprint, options);
    case 'hand': return compileHandSvg(blueprint, options);
    case 'vascular': return compileVascularSvg(blueprint, options);
    case 'lungs': return compileLungsSvg(blueprint, options);
    case 'eye': return compileEyeSvg(blueprint, options);
    case 'kidney': return compileKidneySvg(blueprint, options);
    case 'digestive': return compileDigestiveSvg(blueprint, options);
    case 'bone': return compileBoneSvg(blueprint, options);
    case 'cell': return compileCellSvg(blueprint, options);
    case 'dna': return compileDnaSvg(blueprint, options);
    case 'neuron': return compileNeuronSvg(blueprint, options);
    case 'leaf': return compileLeafSvg(blueprint, options);
    case 'fish': return compileFishSvg(blueprint, options);
    case 'bird': return compileBirdSvg(blueprint, options);
    case 'insect': return compileInsectSvg(blueprint, options);
    case 'mammal':
    default:
      return compileMammalSvg(blueprint, options);
  }
}
