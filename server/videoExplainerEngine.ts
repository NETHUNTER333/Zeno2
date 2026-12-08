// ============================================================================
// VIDEO EXPLAINER PRODUCTION ENGINE (Multi-Act Planning, Map Story Collage & Calibration)
// ============================================================================

export type ExplainerStyleOption =
  | 'cel-story'
  | 'map-collage'
  | 'stickman'
  | 'motion'
  | 'illustrated'
  | '3d';

export interface ExplainerWebSource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
}

export interface ExplainerActPlan {
  actNumber: number;
  totalActs: number;
  focus: string;
  sceneCount: number;
  startIndex: number;
  actDurationSec: number;
}

export const SYSTEM_EXPLAINER_DIRECTOR_PROMPT =
  'You are an expert educational documentary director, 2D cel-animation short-film director, cartographic storyteller, and subject-matter professor. Teach the FULL subject thoroughly with concrete domain terminology, real numbers, dates, places, mechanisms, and vivid physical details — NEVER write shallow high-level summaries or generic filler. Return ONLY strict valid JSON with no markdown fences, no commentary, and no prose outside the JSON object.';

export function extractExplainerPayloadFromRawText(rawText: string): {
  title?: string;
  summary?: string;
  musicMood?: string;
  scenes: any[];
} {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/\s*```/g, '')
    .trim();

  try {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      const parsed = JSON.parse(cleaned.slice(startObj, endObj + 1));
      if (parsed && Array.isArray(parsed.scenes)) {
        return {
          title: parsed.title,
          summary: parsed.summary,
          musicMood: parsed.musicMood,
          scenes: parsed.scenes,
        };
      }
    }
  } catch {}

  try {
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      const arr = JSON.parse(cleaned.slice(startArr, endArr + 1));
      if (Array.isArray(arr)) {
        return { scenes: arr };
      }
    }
  } catch {}

  const titleMatch = cleaned.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const summaryMatch = cleaned.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const moodMatch = cleaned.match(/"musicMood"\s*:\s*"(ambient|upbeat|editorial|cinematic)"/i);
  const scenesKeyIdx = cleaned.search(/"scenes"\s*:\s*\[/);
  const scanStart = scenesKeyIdx >= 0 ? cleaned.indexOf('[', scenesKeyIdx) + 1 : 0;

  const salvaged: any[] = [];
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;

  for (let i = scanStart; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
      if (depth === 0 && objStart >= 0) {
        const candidate = cleaned.slice(objStart, i + 1);
        objStart = -1;
        try {
          const parsedObj = JSON.parse(candidate);
          if (parsedObj && typeof parsedObj === 'object' && (parsedObj.title || parsedObj.narration)) {
            salvaged.push(parsedObj);
          }
        } catch {}
      }
    }
  }

  return {
    title: titleMatch?.[1]?.replace(/\\"/g, '"'),
    summary: summaryMatch?.[1]?.replace(/\\"/g, '"'),
    musicMood: moodMatch?.[1]?.toLowerCase(),
    scenes: salvaged,
  };
}

export function buildExplainerActPlans(targetDurationSec: number): {
  totalScenesTarget: number;
  avgSceneSec: number;
  acts: ExplainerActPlan[];
} {
  const safeDuration = Math.min(600, Math.max(30, Math.round(Number(targetDurationSec) || 60)));
  const totalScenesTarget = Math.max(
    6,
    Math.min(
      34,
      Math.round(
        safeDuration /
          (safeDuration >= 480 ? 17.5 : safeDuration >= 300 ? 16 : safeDuration >= 180 ? 15 : 9.5)
      )
    )
  );
  const avgSceneSec = Math.max(9, Math.min(20, Math.round(safeDuration / totalScenesTarget)));

  const actThemesByCount: Record<number, string[]> = {
    1: [
      'Complete Map Story / Study Arc: HOOK (featured region & year) -> PULL OUT (wide distance arc) -> CAUSES (arrows, dated tags & props) -> THE EVENT (city zoom & big true number in ransom letters) -> THE REACTION (clippings & marker note) -> CONSEQUENCES (ink X marks & place-year tags) -> PAYOFF',
    ],
    2: [
      'Act 1 (Hook, Geography/Foundations & Causes): Engaging Opening Hook on the home region, Wide Pull-Out with distance arc, Historical/Scientific Roots, and Primary Causes',
      'Act 2 (The Pivotal Event, Reaction, Consequences & Payoff): Zoom into the key location/mechanism with the big true number, Contemporary Reaction/Clippings, Map Consequences (X marks & dated milestones), and Final Payoff',
    ],
    3: [
      'Act 1 (Hook, Territory & Origins): Opening Hook, Wide Pull-Out across the map/system, Period Borders & Context, and Foundational Drivers',
      'Act 2 (Causes, The Decisive Event & Turning Points): Step-by-Step Route/Mechanism Arrows, City/Core Zoom for the Pivotal Event, Big True Numbers, and Immediate Reaction',
      'Act 3 (Ripple Effects, Consequences & Final Payoff): Secondary Movements across the map, Consequence X Marks with Place-Year tags, Long-Term Impact, and Payoff Synthesis',
    ],
    4: [
      'Act 1 (Opening Hook & Geographic/Structural Stage): Hook, Featured Region Sweep, Wide Pull-Out Distance Arc, and Core Foundations',
      'Act 2 (Preceding Causes & Converging Routes): Pressures, Trade/Supply Lines, Dated Arrows, and Strategic Bottlenecks',
      'Act 3 (The Pivotal Event & Contemporary Reaction): Close-Up City/Core Event, Big True Number Reveal, Primary Clippings, and Turning Points',
      'Act 4 (Consequences, Resource/System Discoveries & Payoff): Dated Consequence X Marks, Long-Term Quantitative Yield, and Final Payoff',
    ],
    5: [
      'Act 1 (Opening Hook & Complete Foundations): Captivating Opening on the Featured Region, Wide Geodesic Pull-Out, Period Names & Borders, and Core Overview',
      'Act 2 (Origins, Pressures & Early Routes): Detailed Breakdown of Every Major Cause, Supply/Mechanism Lines, and Dated Waypoints',
      'Act 3 (The Decisive Event & Negotiations/Mechanics): Close-Up Zoom on the Pivotal Location, Step-by-Step Action, and the Big True Number Reveal',
      'Act 4 (Immediate Reaction, Clippings & Transfers): Public/Scientific Reaction, Newspaper Clippings, Marker Notes, and Transfer Milestones',
      'Act 5 (Consequences, X-Mark Discoveries & Final Payoff): Long-Term Ripple Effects, Dated Consequence X Marks across the map, Quantitative Payoff, and Full Synthesis',
    ],
  };

  const actCount =
    safeDuration <= 90
      ? 1
      : safeDuration <= 210
      ? 2
      : safeDuration <= 360
      ? 3
      : safeDuration <= 510
      ? 4
      : 5;
  const actThemes = actThemesByCount[actCount] || actThemesByCount[3];
  const acts: ExplainerActPlan[] = [];
  let assignedScenes = 0;
  for (let a = 0; a < actCount; a++) {
    const remainingActs = actCount - a;
    const remainingScenes = totalScenesTarget - assignedScenes;
    const count = Math.max(5, Math.round(remainingScenes / remainingActs));
    const actDurationSec = Math.round((count / totalScenesTarget) * safeDuration);
    acts.push({
      actNumber: a + 1,
      totalActs: actCount,
      focus: actThemes[a] || `Act ${a + 1} deep dive`,
      sceneCount: count,
      startIndex: assignedScenes + 1,
      actDurationSec,
    });
    assignedScenes += count;
  }

  return { totalScenesTarget, avgSceneSec, acts };
}

export function buildExplainerActPrompt(
  act: ExplainerActPlan,
  effectiveTopic: string,
  style: ExplainerStyleOption,
  targetDurationSec: number,
  avgSceneSec: number,
  groundingBlock: string
): string {
  const wordsMin = Math.max(24, Math.round(avgSceneSec * 2.1));
  const wordsMax = Math.max(44, Math.round(avgSceneSec * 2.8));
  const minutesLabel = Math.round((targetDurationSec / 60) * 10) / 10;

  if (style === 'cel-story') {
    const celShotCount = targetDurationSec <= 50 ? 10 : act.sceneCount;
    const celShotSec = Math.max(4, Math.round(act.actDurationSec / celShotCount));
    return [
      `Direct Act ${act.actNumber} of ${act.totalActs} for a 2D Cel-Animated Story Short (${targetDurationSec}s total) with hand-drawn bold black ink outlines, crosshatch shading, flat painted background with warm dusty palette (peach, ochre, burnt orange), and burned-in #FFD60A pop-in captions.`,
      `SUBJECT: ${effectiveTopic}`,
      groundingBlock ? `\n${groundingBlock}\n` : '',
      `2D CEL-ANIMATED STORY SHORT SKILL RULES:`,
      `- Generate ${celShotCount} crisp, present-tense storyteller shots (~${celShotSec}s each, ~10-14 words per shot line, ~2.5 words/s).`,
      `- Hard cuts on every sentence, with "crash-zoom" on shots 1 and 5 as the two tension spikes. Put the key historical year in celMeta.onScreenYear on shot 3.`,
      `- Every shot has visualType: "cel-shot", accentColor: "#FFD60A", and celMeta with shotNumber, timeRange (e.g. "0-4s"), cameraMove ("crash-zoom" | "slow-push-in" | "static" | "quick-pan" | "slow-pull-back"), actionPrompt (detailed visual description of the 2D cel frame), and motif ("wave-street" | "riveted-tank" | "paint-leak" | "groaning-rivets" | "tank-burst" | "firehouse-tracks" | "rescuers-lanterns" | "blaming-suit" | "packed-courtroom" | "golden-aftermath").`,
      `Return ONLY valid JSON:`,
      `{`,
      act.actNumber === 1
        ? `  "title": "Punchy story title with strange physical detail",\n  "summary": "1 sentence overview of the 2D cel-animated story short",\n  "musicMood": "cinematic",`
        : `  "act": ${act.actNumber},`,
      `  "scenes": [`,
      `    {`,
      `      "id": "scene-${act.startIndex}",`,
      `      "kicker": "SHOT 01 · 0-4s · CRASH-ZOOM",`,
      `      "title": "Punchy Shot Headline",`,
      `      "subtitle": "Camera move + visual action note",`,
      `      "durationSec": ${celShotSec},`,
      `      "narration": "Present-tense storyteller line (~10-14 words) with vivid physical detail.",`,
      `      "visualType": "cel-shot",`,
      `      "accentColor": "#FFD60A",`,
      `      "celMeta": {`,
      `        "shotNumber": ${act.startIndex},`,
      `        "timeRange": "0-4s",`,
      `        "cameraMove": "crash-zoom",`,
      `        "actionPrompt": "Hand-drawn 2D cel shot with bold ink outlines, crosshatch shading, warm peach and burnt orange palette.",`,
      `        "motif": "wave-street"`,
      `      }`,
      `    }`,
      `  ]`,
      `}`,
    ].join('\n');
  }

  if (style === 'map-collage') {
    return [
      `Direct Act ${act.actNumber} of ${act.totalActs} for a FULL ${minutesLabel}-minute (${targetDurationSec}s total) "Map Story Collage" video drawn on ONE engraved paper map (#EFEBE3 board, #1D1C20 ink, #F1EDE4 beige sheets, #EDBD2E accent yellow).`,
      `SUBJECT: ${effectiveTopic}`,
      `THIS ACT'S STORY ARC: ${act.focus}`,
      groundingBlock ? `\n${groundingBlock}\n` : '',
      `MAP STORY COLLAGE SKILL RULES:`,
      `- The whole video lives on ONE engraved paper map with a flying keyframed camera (lon, lat, zoom from 0.28 wide to 1.35 city zoom).`,
      `- Follow the Map Story Collage beat progression across scenes using visualType from: "map-hook", "map-arc", "map-causes", "map-event", "map-reaction", "map-consequences", "map-payoff".`,
      `- Every beat has a top-left title sheet with a FIG number (e.g. "FIG. 01", "FIG. 02"), a period region name in spaced capitals (e.g. "RUSSIAN AMERICA", "SUEZ ISTHMUS"), a short markerNote for wit/context, and a ransomHeadline (real year, distance, or big true number like "1867", "6,800 MI", "$7.2M · 2¢/ACRE").`,
      `- Provide 2 to 3 real geographic waypoints per scene with accurate longitude (-180 to 180), latitude (-65 to 75), a short year/tag, and a collage prop from: "king-smug", "king-sad", "crown", "money-bag", "flag", "clock", "coin", "gold-pan", "derrick", "quill", "document", "ship", "fortress", "train".`,
      `- One crisp, factual spoken narration per beat (${wordsMin}-${wordsMax} words) with real dates, places, and numbers. No AI clichés ("not X but Y").`,
      `- Generate EXACTLY ${act.sceneCount} distinct beats (numbered Scene ${act.startIndex} to Scene ${act.startIndex + act.sceneCount - 1}) totaling ~${act.actDurationSec} seconds.`,
      `Return ONLY valid JSON:`,
      `{`,
      act.actNumber === 1
        ? `  "title": "Compelling title that hides the ending",\n  "summary": "1 sentence overview of the map story",\n  "musicMood": "editorial",`
        : `  "act": ${act.actNumber},`,
      `  "scenes": [`,
      `    {`,
      `      "id": "scene-${act.startIndex}",`,
      `      "kicker": "FIG. ${String(act.startIndex).padStart(2, '0')} · HOOK",`,
      `      "title": "Specific period place or beat headline",`,
      `      "subtitle": "Concrete historical or geographic insight",`,
      `      "durationSec": ${avgSceneSec},`,
      `      "narration": "Factual spoken narration (${wordsMin}-${wordsMax} words) with real dates, places, and numbers.",`,
      `      "visualType": "${act.actNumber === 1 ? 'map-hook' : 'map-causes'}",`,
      `      "accentColor": "#EDBD2E",`,
      `      "sourceAttribution": "Primary Source / Archive",`,
      `      "mapMeta": {`,
      `        "figLabel": "FIG. ${String(act.startIndex).padStart(2, '0')}",`,
      `        "regionName": "HISTORICAL REGION NAME",`,
      `        "periodLabel": "YEAR / ERA",`,
      `        "cameraLon": -135.3,`,
      `        "cameraLat": 57.05,`,
      `        "cameraZoom": 0.75,`,
      `        "ransomHeadline": "1867 · $7.2M",`,
      `        "markerNote": "Handwritten marker aside",`,
      `        "distanceTag": "6,800 MILES",`,
      `        "waypoints": [`,
      `          { "name": "PLACE NAME", "lon": -135.3, "lat": 57.05, "year": "1867", "tag": "$7.2M", "prop": "money-bag", "isConsequenceX": false }`,
      `        ]`,
      `      }`,
      `    }`,
      `  ]`,
      `}`,
    ].join('\n');
  }

  return [
    `Direct Act ${act.actNumber} of ${act.totalActs} for a FULL ${minutesLabel}-minute (${targetDurationSec}s total) comprehensive "${style}" educational study video.`,
    `SUBJECT: ${effectiveTopic}`,
    `THIS ACT'S CURRICULUM SCOPE: ${act.focus}`,
    groundingBlock ? `\n${groundingBlock}\n` : '',
    `STRICT PRODUCTION REQUIREMENTS:`,
    `- Do NOT produce a brief summary! Teach real, substantive, domain-accurate details, named structures/concepts, mechanisms, numbers, and concrete examples specifically about "${effectiveTopic}".`,
    `- Generate EXACTLY ${act.sceneCount} distinct, non-repetitive chapters (numbered Scene ${act.startIndex} to Scene ${act.startIndex + act.sceneCount - 1}) totaling ~${act.actDurationSec} seconds.`,
    `- Each scene's durationSec MUST be between ${Math.max(10, avgSceneSec - 2)} and ${Math.min(24, avgSceneSec + 4)} seconds.`,
    `- Write rich, natural spoken teacher narration (${wordsMin}-${wordsMax} words per scene) that genuinely takes ~${avgSceneSec} seconds to speak aloud.`,
    `- Alternate visualType across scenes using ONLY: "kinetic-title", "bar-chart", "flow-route", "metric-grid", "quote-clipping", "device-card", "3d-orbit".${act.actNumber === 1 ? ' Scene 1 MUST be "kinetic-title".' : ' Do NOT use "kinetic-title" in later acts—use rich visual diagrams, charts, metrics, checklists, quotes, and 3D orbits.'}`,
    `- Populate domain-specific structured visual data matching each scene's visualType (bars for bar-chart, steps for flow-route, metrics for metric-grid, quote for quote-clipping, deviceLines for device-card).`,
    `Return ONLY valid JSON:`,
    `{`,
    act.actNumber === 1
      ? `  "title": "Compelling full-lesson title",\n  "summary": "1 sentence overview of the full ${minutesLabel}-minute lesson",\n  "musicMood": "editorial",`
      : `  "act": ${act.actNumber},`,
    `  "scenes": [`,
    `    {`,
    `      "id": "scene-${act.startIndex}",`,
    `      "kicker": "${String(act.startIndex).padStart(2, '0')} · Chapter Label",`,
    `      "title": "Specific subject headline (max 8 words)",`,
    `      "subtitle": "Concise supporting insight",`,
    `      "durationSec": ${avgSceneSec},`,
    `      "narration": "Substantive spoken narration (${wordsMin}-${wordsMax} words) teaching concrete facts and mechanisms.",`,
    `      "visualType": "${act.actNumber === 1 ? 'kinetic-title' : 'flow-route'}",`,
    `      "accentColor": "#38bdf8",`,
    `      "sourceAttribution": "domain.com",`,
    `      "bars": [{ "label": "Specific Metric", "value": 82, "displayValue": "82%" }],`,
    `      "steps": [{ "label": "Stage", "detail": "Concrete mechanism detail" }],`,
    `      "metrics": [{ "value": "1.2M", "label": "Concrete domain fact" }],`,
    `      "quote": { "text": "Grounded subject insight", "author": "Authority", "publication": "Source" },`,
    `      "deviceLines": ["Key Point 1", "Key Point 2", "Key Point 3"]`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n');
}

const DEFAULT_CEL_CAMERA_MOVES: ReadonlyArray<
  'crash-zoom' | 'slow-push-in' | 'static' | 'quick-pan' | 'slow-pull-back'
> = [
  'crash-zoom',
  'slow-push-in',
  'static',
  'slow-push-in',
  'crash-zoom',
  'quick-pan',
  'slow-push-in',
  'static',
  'slow-push-in',
  'slow-pull-back',
];

const DEFAULT_CEL_MOTIFS: ReadonlyArray<
  | 'wave-street'
  | 'riveted-tank'
  | 'paint-leak'
  | 'groaning-rivets'
  | 'tank-burst'
  | 'firehouse-tracks'
  | 'rescuers-lanterns'
  | 'blaming-suit'
  | 'packed-courtroom'
  | 'golden-aftermath'
> = [
  'wave-street',
  'riveted-tank',
  'paint-leak',
  'groaning-rivets',
  'tank-burst',
  'firehouse-tracks',
  'rescuers-lanterns',
  'blaming-suit',
  'packed-courtroom',
  'golden-aftermath',
];

const DEFAULT_MAP_BEATS: ReadonlyArray<{
  beatLabel: string;
  visualType: string;
  lon: number;
  lat: number;
  zoom: number;
  propA: string;
  propB: string;
  isX?: boolean;
}> = [
  { beatLabel: 'HOOK', visualType: 'map-hook', lon: -95, lat: 48, zoom: 0.72, propA: 'flag', propB: 'fortress' },
  { beatLabel: 'PULL OUT', visualType: 'map-arc', lon: -20, lat: 42, zoom: 0.34, propA: 'ship', propB: 'clock' },
  { beatLabel: 'CAUSES', visualType: 'map-causes', lon: 18, lat: 46, zoom: 0.64, propA: 'king-smug', propB: 'crown' },
  { beatLabel: 'THE EVENT', visualType: 'map-event', lon: -74, lat: 40, zoom: 1.24, propA: 'quill', propB: 'money-bag' },
  { beatLabel: 'THE REACTION', visualType: 'map-reaction', lon: -3, lat: 51, zoom: 1.05, propA: 'document', propB: 'coin' },
  { beatLabel: 'CONSEQUENCES', visualType: 'map-consequences', lon: -115, lat: 54, zoom: 0.76, propA: 'gold-pan', propB: 'derrick', isX: true },
  { beatLabel: 'PAYOFF', visualType: 'map-payoff', lon: -45, lat: 45, zoom: 0.52, propA: 'money-bag', propB: 'king-sad' },
];

export function normalizeExplainerProject(
  rawInput:
    | string
    | { title?: string; summary?: string; musicMood?: string; scenes: any[] },
  fallbackTopic: string,
  style: ExplainerStyleOption,
  webSources: ExplainerWebSource[],
  targetDurationSec = 60,
  sourceText = ''
) {
  const safeTargetSec = Math.min(600, Math.max(30, Math.round(Number(targetDurationSec) || 60)));
  const isCelStory = style === 'cel-story';
  const isMapCollage = style === 'map-collage';
  const isStickman = style === 'stickman';
  const targetSceneCount =
    isCelStory && safeTargetSec <= 50
      ? 10
      : Math.max(
          isCelStory ? 10 : isMapCollage ? 7 : 5,
          Math.min(
            36,
            Math.round(
              safeTargetSec /
                (safeTargetSec >= 480 ? 17.5 : safeTargetSec >= 300 ? 16 : safeTargetSec >= 180 ? 15 : 9)
            )
          )
        );

  const validVisualTypes = new Set([
    'cel-shot',
    'stickman-scene',
    'kinetic-title',
    'bar-chart',
    'flow-route',
    'metric-grid',
    'quote-clipping',
    'device-card',
    '3d-orbit',
    'map-hook',
    'map-arc',
    'map-causes',
    'map-event',
    'map-reaction',
    'map-consequences',
    'map-payoff',
  ]);
  const mapVisualCycle = [
    'map-hook',
    'map-arc',
    'map-causes',
    'map-event',
    'map-reaction',
    'map-consequences',
    'map-payoff',
  ];
  const visualCycle = ['metric-grid', 'flow-route', 'bar-chart', 'device-card', 'quote-clipping', '3d-orbit'];
  const palette = isCelStory
    ? ['#FFD60A', '#FFD60A', '#FFD60A', '#FFD60A']
    : isMapCollage
    ? ['#EDBD2E', '#EDBD2E', '#EDBD2E', '#EDBD2E']
    : ['#38bdf8', '#a78bfa', '#34d399', '#f59e0b', '#f472b6', '#60a5fa'];

  const parsed =
    typeof rawInput === 'string'
      ? extractExplainerPayloadFromRawText(rawInput)
      : {
          title: rawInput?.title,
          summary: rawInput?.summary,
          musicMood: rawInput?.musicMood,
          scenes: Array.isArray(rawInput?.scenes) ? rawInput.scenes : [],
        };

  const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
  const defaultSceneSec = isCelStory
    ? Math.max(4, Math.min(12, Math.round(safeTargetSec / targetSceneCount)))
    : Math.max(8, Math.min(24, Math.round(safeTargetSec / targetSceneCount)));

  const scenes: any[] = rawScenes.slice(0, 42).map((s: any, idx: number) => {
    const mapBeat = DEFAULT_MAP_BEATS[idx % DEFAULT_MAP_BEATS.length];
    const visualType = isCelStory
      ? 'cel-shot'
      : isStickman
      ? 'stickman-scene'
      : isMapCollage
      ? validVisualTypes.has(s?.visualType) && String(s?.visualType).startsWith('map-')
        ? s.visualType
        : mapVisualCycle[idx % mapVisualCycle.length]
      : validVisualTypes.has(s?.visualType)
      ? s.visualType
      : idx === 0
      ? 'kinetic-title'
      : style === '3d' && idx === rawScenes.length - 1
      ? '3d-orbit'
      : visualCycle[idx % visualCycle.length];

    const narration = String(
      s?.narration ||
        `In this chapter on ${s?.title || fallbackTopic}, we trace the key geography, mechanisms, real figures, and lasting consequences.`
    )
      .trim()
      .slice(0, 1200);
    const wordCount = narration.split(/\s+/).filter(Boolean).length;
    const spokenEstimateSec = Math.round(wordCount / (isCelStory ? 2.5 : 2.25));
    const rawDur = Number(s?.durationSec);
    const minSceneDur = isCelStory ? 3 : 7;
    const durationSec = Math.min(
      34,
      Math.max(
        minSceneDur,
        Number.isFinite(rawDur) && rawDur >= (isCelStory ? 3 : 6)
          ? Math.round(Math.max(rawDur, spokenEstimateSec * 0.9))
          : Math.max(defaultSceneSec, spokenEstimateSec)
      )
    );
    const sourceMatch = webSources[idx % Math.max(1, webSources.length)];

    const figLabel = `FIG. ${String(idx + 1).padStart(2, '0')}`;
    const rawMap = s?.mapMeta && typeof s.mapMeta === 'object' ? s.mapMeta : null;
    const rawWaypoints = Array.isArray(rawMap?.waypoints) ? rawMap.waypoints : [];
    const normalizedWaypoints =
      rawWaypoints.length > 0
        ? rawWaypoints.slice(0, 4).map((wp: any, wi: number) => ({
            name: String(wp?.name || `WAYPOINT ${wi + 1}`).toUpperCase().slice(0, 28),
            lon: Math.max(-175, Math.min(175, Number(wp?.lon) || mapBeat.lon + wi * 24 - 12)),
            lat: Math.max(-60, Math.min(72, Number(wp?.lat) || mapBeat.lat + (wi % 2 === 0 ? 5 : -5))),
            year: wp?.year ? String(wp.year).slice(0, 16) : undefined,
            tag: wp?.tag ? String(wp.tag).slice(0, 22) : undefined,
            prop: String(wp?.prop || (wi === 0 ? mapBeat.propA : mapBeat.propB)),
            isConsequenceX: Boolean(wp?.isConsequenceX || visualType === 'map-consequences'),
          }))
        : [
            {
              name: String(s?.title || fallbackTopic).toUpperCase().slice(0, 22),
              lon: mapBeat.lon,
              lat: mapBeat.lat,
              year: `FIG. ${String(idx + 1).padStart(2, '0')}`,
              prop: mapBeat.propA,
              isConsequenceX: Boolean(mapBeat.isX),
            },
            {
              name: String(sourceMatch?.domain || 'ARCHIVE POINT').toUpperCase().slice(0, 22),
              lon: Math.max(-165, Math.min(165, mapBeat.lon + 28)),
              lat: Math.max(-50, Math.min(68, mapBeat.lat - 7)),
              tag: mapBeat.beatLabel,
              prop: mapBeat.propB,
              isConsequenceX: Boolean(mapBeat.isX),
            },
          ];

    const rawCel = s?.celMeta && typeof s.celMeta === 'object' ? s.celMeta : null;
    const defaultCameraMove = DEFAULT_CEL_CAMERA_MOVES[idx % DEFAULT_CEL_CAMERA_MOVES.length];
    const defaultMotif = DEFAULT_CEL_MOTIFS[idx % DEFAULT_CEL_MOTIFS.length];
    const yearMatch = narration.match(/\b(1[6-9]\d{2}|20\d{2})\b/);

    return {
      id: `scene-${idx + 1}`,
      title: String(s?.title || `${fallbackTopic} — ${isCelStory ? `Shot ${idx + 1}` : `Chapter ${idx + 1}`}`).slice(
        0,
        76
      ),
      kicker: isCelStory
        ? String(
            s?.kicker ||
              `SHOT ${String(idx + 1).padStart(2, '0')} · ${(rawCel?.cameraMove || defaultCameraMove).toUpperCase()}`
          ).slice(0, 38)
        : isMapCollage
        ? String(s?.kicker || `${figLabel} · ${mapBeat.beatLabel}`).slice(0, 38)
        : String(s?.kicker || `Chapter ${String(idx + 1).padStart(2, '0')}`).slice(0, 38),
      subtitle: String(s?.subtitle || '').slice(0, 128),
      durationSec,
      narration,
      visualType,
      accentColor: isCelStory
        ? '#FFD60A'
        : isMapCollage
        ? '#EDBD2E'
        : typeof s?.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.accentColor)
        ? s.accentColor
        : palette[idx % palette.length],
      sourceAttribution:
        typeof s?.sourceAttribution === 'string' && s.sourceAttribution.trim()
          ? s.sourceAttribution.trim().slice(0, 80)
          : sourceMatch?.domain || undefined,
      celMeta: isCelStory
        ? {
            shotNumber: idx + 1,
            timeRange: String(rawCel?.timeRange || `${idx * 4}-${(idx + 1) * 4}s`),
            cameraMove: DEFAULT_CEL_CAMERA_MOVES.includes(rawCel?.cameraMove)
              ? rawCel.cameraMove
              : defaultCameraMove,
            actionPrompt: String(
              rawCel?.actionPrompt ||
                `2D cel-animated shot: ${s?.title || fallbackTopic} — ${narration.slice(0, 140)}`
            ).slice(0, 260),
            onScreenYear:
              rawCel?.onScreenYear || (idx === 2 && yearMatch ? yearMatch[1] : undefined),
            motif: DEFAULT_CEL_MOTIFS.includes(rawCel?.motif) ? rawCel.motif : defaultMotif,
          }
        : undefined,
      mapMeta: isMapCollage
        ? {
            figLabel: String(rawMap?.figLabel || figLabel).slice(0, 14),
            regionName: String(rawMap?.regionName || s?.title || fallbackTopic)
              .toUpperCase()
              .slice(0, 32),
            periodLabel: String(rawMap?.periodLabel || mapBeat.beatLabel).toUpperCase().slice(0, 24),
            cameraLon: Math.max(-175, Math.min(175, Number(rawMap?.cameraLon) || normalizedWaypoints[0].lon)),
            cameraLat: Math.max(-60, Math.min(72, Number(rawMap?.cameraLat) || normalizedWaypoints[0].lat)),
            cameraZoom: Math.max(0.25, Math.min(1.45, Number(rawMap?.cameraZoom) || mapBeat.zoom)),
            ransomHeadline: String(
              rawMap?.ransomHeadline ||
                s?.metrics?.[0]?.value ||
                `${mapBeat.beatLabel} #${idx + 1}`
            )
              .toUpperCase()
              .slice(0, 22),
            markerNote: String(rawMap?.markerNote || s?.subtitle || 'Drawn on engraved paper map').slice(0, 44),
            distanceTag: rawMap?.distanceTag ? String(rawMap.distanceTag).slice(0, 28) : undefined,
            waypoints: normalizedWaypoints,
          }
        : undefined,
      bars: Array.isArray(s?.bars) && s.bars.length > 0
        ? s.bars.slice(0, 5).map((b: any, bi: number) => ({
            label: String(b?.label || `Factor ${bi + 1}`).slice(0, 26),
            value: Math.max(1, Math.min(100, Number(b?.value) || 42 + bi * 14)),
            displayValue: String(b?.displayValue || `${Math.round(Number(b?.value) || 50)}%`).slice(0, 16),
          }))
        : undefined,
      steps: Array.isArray(s?.steps) && s.steps.length > 0
        ? s.steps.slice(0, 5).map((st: any, si: number) => ({
            label: String(st?.label || st || `Step ${si + 1}`).slice(0, 30),
            detail: String(st?.detail || '').slice(0, 72),
          }))
        : undefined,
      metrics: Array.isArray(s?.metrics) && s.metrics.length > 0
        ? s.metrics.slice(0, 4).map((m: any, mi: number) => ({
            value: String(m?.value || `${(mi + 1) * 24}%`).slice(0, 16),
            label: String(m?.label || `Signal ${mi + 1}`).slice(0, 36),
          }))
        : undefined,
      quote:
        s?.quote && typeof s.quote === 'object' && String(s.quote.text || '').trim()
          ? {
              text: String(s.quote.text || '').slice(0, 190),
              author: String(s.quote.author || sourceMatch?.domain || 'Subject Reference').slice(0, 54),
              publication: String(s.quote.publication || sourceMatch?.title || 'Study Brief').slice(0, 54),
            }
          : undefined,
      deviceLines: Array.isArray(s?.deviceLines) && s.deviceLines.length > 0
        ? s.deviceLines.slice(0, 6).map((l: any) => String(l || '').slice(0, 60))
        : undefined,
    };
  });

  const minRequiredScenes = isCelStory
    ? targetSceneCount
    : Math.max(isMapCollage ? 7 : 5, Math.ceil(safeTargetSec / 22));
  if (scenes.length < minRequiredScenes) {
    const cleanTopic = fallbackTopic.slice(0, 62);
    const sourceSnippets = [
      ...webSources.map((w) => ({
        domain: w.domain,
        title: w.title,
        text: w.snippet,
      })),
      ...String(sourceText || '')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 24)
        .slice(0, 20)
        .map((text, i) => ({
          domain: 'Study Notes',
          title: `Key Point ${i + 1}`,
          text: text.slice(0, 240),
        })),
    ];

    const chapterBlueprints: Array<{
      kicker: string;
      title: string;
      subtitle: string;
      visualType: string;
      buildNarration: (t: string, snippet?: string) => string;
      buildData: (t: string, domain: string, snippet?: string, idx?: number) => Record<string, any>;
    }> = [
      {
        kicker: isMapCollage ? 'HOOK' : 'Overview',
        title: cleanTopic,
        subtitle: isMapCollage
          ? 'Featured territory paints yellow as the opening date lands in ransom letters'
          : `Complete ${Math.max(1, Math.round(safeTargetSec / 60))}-minute chaptered study lesson`,
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-hook' : 'kinetic-title',
        buildNarration: (t, sn) =>
          isCelStory
            ? `A massive force of ${t} roars down the street as the first warning signs appear.`
            : `Welcome to this complete, chapter-by-chapter breakdown of ${t}. ${sn ? sn.slice(0, 180) : `We trace the origins, key locations, turning points, quantitative facts, and lasting consequences step by step.`}`,
        buildData: () => ({}),
      },
      {
        kicker: isMapCollage ? 'PULL OUT' : 'Foundations',
        title: isMapCollage ? `Wide Geodesic View: ${cleanTopic.slice(0, 28)}` : `Core Concepts of ${cleanTopic.slice(0, 34)}`,
        subtitle: isMapCollage
          ? 'Pulling back across the engraved map with a great-circle distance arc'
          : 'Essential definitions, scope, and guiding principles',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-arc' : 'metric-grid',
        buildNarration: (t, sn) =>
          isCelStory
            ? `The towering structure of ${t} looms over the harbor, casting long shadows across the brick streets.`
            : `Pulling back across the full scale of ${t} reveals why distance, geography, and foundational structure shaped every decision that followed. ${sn ? sn.slice(0, 175) : `Anchoring these core coordinates makes the entire sequence clear.`}`,
        buildData: () => ({
          metrics: [
            { value: '01 Core', label: 'Primary definitions & roles' },
            { value: '02 Structure', label: 'How parts fit together' },
            { value: '03 Function', label: 'Observable real-world effect' },
          ],
        }),
      },
      {
        kicker: isMapCollage ? 'CAUSES' : 'Step-by-Step Process',
        title: `Driving Forces Behind ${cleanTopic.slice(0, 32)}`,
        subtitle: 'Sequential arrows, dated tags, and converging pressures',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-causes' : 'flow-route',
        buildNarration: (t, sn) =>
          isCelStory
            ? `Built fast and never properly tested. When ${t} leaks, they cover up the warning signs.`
            : `Now let's trace the converging forces that set ${t} in motion. ${sn ? sn.slice(0, 175) : `Each stage feeds directly into the next: initial pressures trigger the core movement, strategic constraints narrow the options, and the decisive moment arrives.`}`,
        buildData: () => ({
          steps: [
            { label: 'Initiation', detail: 'Starting signals & conditions' },
            { label: 'Core Mechanism', detail: 'Primary transformation stage' },
            { label: 'Regulation', detail: 'Balance & feedback control' },
            { label: 'Outcome', detail: 'Resulting state & impact' },
          ],
        }),
      },
      {
        kicker: isMapCollage ? 'THE EVENT' : 'Key Factors',
        title: `The Pivotal Turning Point in ${cleanTopic.slice(0, 26)}`,
        subtitle: 'Zooming into the decisive moment and the big true number',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-event' : 'bar-chart',
        buildNarration: (t, sn) =>
          isCelStory
            ? `Then it bursts. The pressure inside ${t} erupts outward in a sudden, unstoppable wave.`
            : `Zooming directly into the pivotal center of ${t}: here the key figures and mechanisms lock into place. ${sn ? sn.slice(0, 175) : `Comparing the primary numbers side by side shows why this turning point changed everything that came after.`}`,
        buildData: () => ({
          bars: [
            { label: 'Primary Driver', value: 92, displayValue: 'High' },
            { label: 'Feedback Control', value: 84, displayValue: 'Critical' },
            { label: 'External Factors', value: 74, displayValue: 'Moderate' },
            { label: 'Adaptation Rate', value: 80, displayValue: 'Dynamic' },
          ],
        }),
      },
      {
        kicker: isMapCollage ? 'THE REACTION' : 'Deep Reference',
        title: `Contemporary Clippings & Evidence on ${cleanTopic.slice(0, 22)}`,
        subtitle: 'Grounded primary sources and archival clippings',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-reaction' : 'quote-clipping',
        buildNarration: (t, sn) =>
          isCelStory
            ? `Thousands of witnesses testify in packed courtrooms, proving what really caused ${t}.`
            : `Looking directly at the contemporary record on ${t} shows how observers reacted in real time. ${sn ? sn.slice(0, 175) : `Primary clippings and archival evidence separate popular myths from what actually happened on the ground.`}`,
        buildData: (t, dom, sn) => ({
          quote: {
            text: sn
              ? sn.slice(0, 175)
              : `True mastery of ${t} comes from seeing how geography, timing, and tangible evidence reinforce one another.`,
            author: dom || 'Archival Source',
            publication: 'Primary Record',
          },
        }),
      },
      {
        kicker: isMapCollage ? 'CONSEQUENCES' : 'Structured Breakdown',
        title: `Consequences & Milestones of ${cleanTopic.slice(0, 26)}`,
        subtitle: 'Ink X marks and high-yield checkpoints across the map',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-consequences' : 'device-card',
        buildNarration: (t, sn) =>
          isCelStory
            ? `Rescuers wade through the aftermath of ${t} as the city reckons with the human cost.`
            : `Next come the ripple effects of ${t}, marked across each key site in chronological order. ${sn ? sn.slice(0, 170) : `Tracing these dated milestones in order helps you reconstruct the full chain of cause and effect from memory.`}`,
        buildData: (t) => ({
          deviceLines: [
            `Topic: ${t.slice(0, 44)}`,
            '1. Identify core locations & inputs clearly',
            '2. Trace the main route step by step',
            '3. Note turning points & exceptions',
            '4. Connect consequences to real-world data',
          ],
        }),
      },
      {
        kicker: isMapCollage ? 'PAYOFF' : 'Mastery Synthesis',
        title: `The Final Payoff: ${cleanTopic.slice(0, 36)}`,
        subtitle: 'Bringing every figure and chapter together into one unified picture',
        visualType: isCelStory ? 'cel-shot' : isStickman ? 'stickman-scene' : isMapCollage ? 'map-payoff' : 'metric-grid',
        buildNarration: (t) =>
          isCelStory
            ? `Now, new laws stand because of ${t}, leaving a lasting mark that locals still remember today.`
            : `To bring together everything we covered on ${t}: from the opening hook and wide distance arc to the decisive turning point and long-term consequences, every piece of the map locks into one unforgettable story.`,
        buildData: () => ({
          metrics: [
            { value: `${Math.max(1, Math.round(safeTargetSec / 60))} min`, label: 'Full lesson runtime' },
            { value: `${targetSceneCount} Chapters`, label: 'Complete story arc' },
            { value: '100%', label: 'Code-drawn HD canvas' },
          ],
        }),
      },
    ];

    const needed = Math.max(targetSceneCount, minRequiredScenes);
    while (scenes.length < needed) {
      const idx = scenes.length;
      const bp =
        idx === needed - 1
          ? chapterBlueprints[chapterBlueprints.length - 1]
          : chapterBlueprints[idx % (chapterBlueprints.length - 1)];
      const src = sourceSnippets[idx % Math.max(1, sourceSnippets.length)];
      const extraData = bp.buildData(cleanTopic, src?.domain || 'Study Reference', src?.text, idx);
      const mapBeat = DEFAULT_MAP_BEATS[idx % DEFAULT_MAP_BEATS.length];
      const figLabel = `FIG. ${String(idx + 1).padStart(2, '0')}`;
      const celCamMove = DEFAULT_CEL_CAMERA_MOVES[idx % DEFAULT_CEL_CAMERA_MOVES.length];
      const celMotif = DEFAULT_CEL_MOTIFS[idx % DEFAULT_CEL_MOTIFS.length];

      scenes.push({
        id: `scene-${idx + 1}`,
        title:
          idx >= chapterBlueprints.length
            ? `${bp.title} — Part ${Math.floor(idx / chapterBlueprints.length) + 1}`
            : bp.title,
        kicker: isCelStory
          ? `SHOT ${String(idx + 1).padStart(2, '0')} · ${celCamMove.toUpperCase()}`.slice(0, 38)
          : isMapCollage
          ? `${figLabel} · ${bp.kicker}`.slice(0, 38)
          : `${String(idx + 1).padStart(2, '0')} · ${bp.kicker}`.slice(0, 38),
        subtitle: bp.subtitle,
        durationSec: defaultSceneSec,
        narration: bp.buildNarration(cleanTopic, src?.text),
        visualType: bp.visualType,
        accentColor: isCelStory ? '#FFD60A' : isMapCollage ? '#EDBD2E' : palette[idx % palette.length],
        sourceAttribution: src?.domain || undefined,
        celMeta: isCelStory
          ? {
              shotNumber: idx + 1,
              timeRange: `${idx * 4}-${(idx + 1) * 4}s`,
              cameraMove: celCamMove,
              actionPrompt: `2D cel-animated shot (${celCamMove}): ${bp.title} — bold black ink outlines, crosshatch shading, warm peach and burnt orange palette.`,
              onScreenYear: idx === 2 ? '1919' : undefined,
              motif: celMotif,
            }
          : undefined,
        mapMeta: isMapCollage
          ? {
              figLabel,
              regionName: cleanTopic.toUpperCase().slice(0, 28),
              periodLabel: bp.kicker,
              cameraLon: mapBeat.lon,
              cameraLat: mapBeat.lat,
              cameraZoom: mapBeat.zoom,
              ransomHeadline: `${bp.kicker} · #${idx + 1}`,
              markerNote: bp.subtitle.slice(0, 42),
              distanceTag: mapBeat.beatLabel === 'PULL OUT' ? 'GREAT-CIRCLE ROUTE' : undefined,
              waypoints: [
                {
                  name: cleanTopic.toUpperCase().slice(0, 20),
                  lon: mapBeat.lon,
                  lat: mapBeat.lat,
                  year: figLabel,
                  prop: mapBeat.propA,
                  isConsequenceX: Boolean(mapBeat.isX),
                },
                {
                  name: (src?.domain || 'ARCHIVE').toUpperCase().slice(0, 20),
                  lon: Math.max(-165, Math.min(165, mapBeat.lon + 26)),
                  lat: Math.max(-50, Math.min(68, mapBeat.lat - 6)),
                  tag: bp.kicker,
                  prop: mapBeat.propB,
                  isConsequenceX: Boolean(mapBeat.isX),
                },
              ],
            }
          : undefined,
        ...extraData,
      });
    }
  }

  scenes.forEach((sc, i) => {
    sc.id = `scene-${i + 1}`;
  });

  const minCalibratedDur = isCelStory ? 3 : 6;
  const rawTotal = scenes.reduce((sum, sc) => sum + (Number(sc.durationSec) || defaultSceneSec), 0);
  if (rawTotal > 0 && Math.abs(rawTotal - safeTargetSec) > Math.max(isCelStory ? 1 : 5, safeTargetSec * 0.03)) {
    const scale = safeTargetSec / rawTotal;
    scenes.forEach((sc) => {
      sc.durationSec = Math.max(
        minCalibratedDur,
        Math.min(36, Math.round((Number(sc.durationSec) || defaultSceneSec) * scale))
      );
    });
    let diff = safeTargetSec - scenes.reduce((sum, sc) => sum + sc.durationSec, 0);
    let cursor = 0;
    let safety = 0;
    while (diff !== 0 && safety < 500) {
      const sc = scenes[cursor % scenes.length];
      if (diff > 0 && sc.durationSec < 36) {
        sc.durationSec += 1;
        diff -= 1;
      } else if (diff < 0 && sc.durationSec > minCalibratedDur) {
        sc.durationSec -= 1;
        diff += 1;
      }
      cursor++;
      safety++;
    }
  }

  if (isCelStory) {
    let runningSec = 0;
    scenes.forEach((sc, i) => {
      const nextSec = runningSec + sc.durationSec;
      if (sc.celMeta) {
        sc.celMeta.shotNumber = i + 1;
        sc.celMeta.timeRange = `${runningSec}-${nextSec}s`;
      }
      runningSec = nextSec;
    });
  }

  return {
    id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(parsed?.title || fallbackTopic).slice(0, 84),
    topic: fallbackTopic,
    style,
    summary: String(
      parsed?.summary ||
        (isCelStory
          ? `${safeTargetSec}s 10-shot 2D cel-animated story short on ${fallbackTopic}`
          : `${Math.max(1, Math.round(safeTargetSec / 60))}-minute full chaptered ${style} study video on ${fallbackTopic}`)
    ).slice(0, 220),
    musicMood: (['ambient', 'upbeat', 'editorial', 'cinematic'].includes(parsed?.musicMood || '')
      ? parsed.musicMood
      : isCelStory
      ? 'cinematic'
      : 'editorial') as 'ambient' | 'upbeat' | 'editorial' | 'cinematic',
    scenes,
    sources: webSources.slice(0, 6),
    productionPackage: isCelStory
      ? {
          titles: [
            `${String(parsed?.title || fallbackTopic).slice(0, 48)} 🌊`,
            `The True Story Behind ${fallbackTopic.slice(0, 32)} 🟤`,
            `What Really Happened in ${fallbackTopic.slice(0, 32)} 😨`,
          ],
          styleLockPrompt:
            'Hand-drawn 2D cel animation still, cinematic film frame. Bold uneven black ink outlines, angular expressive character design, crosshatch ink shading on the face and clothes, flat painted background with soft gradient, warm dusty palette of peach, ochre and burnt orange, one strong warm light source, high contrast. Medium close-up, 9:16. No text, no logos, no watermark.',
          shotPrefixPrompt:
            '2D cel-animated shot in the exact style of the reference image: bold ink outlines, crosshatch shading, flat painted background, same character design and palette. Limited animation: held pose with subtle movement. Cinematic framing. No on-screen text, no logos, no speech.',
          cutReasons:
            'Hard cuts on every sentence, with crash-zooms on shots 1 and 5 as the two spikes. The year goes on screen in shot 3.',
          voiceSpec:
            'Calm, slightly dramatic male storyteller, mid-pace (about 2.5 words/s), present tense, with a one-beat pause before the turning-point burst.',
          musicSpec:
            'Tense cinematic underscore, low strings and soft percussion, no vocals, builds slightly toward the end, kept low (-20 dB under voice).',
          captionSpec:
            'Yellow #FFD60A, bold rounded sans-serif, thick black stroke, 1-3 words at a time, centered at 70% of screen height, pop-in 100%->110%->100% in 0.1s, burned in.',
          ffmpegBuildPrompt:
            'Use ffmpeg and Python to build a finished 9:16 short from this folder: clips/shot01.mp4 ... shot10.mp4, voice.mp3, music.mp3, script.txt (one line per shot).\n1. ffprobe every file and report durations first.\n2. Transcribe voice.mp3 with word-level timestamps (faster-whisper).\n3. Shot N plays while line N is spoken. Trim or slow clips (min 0.8x) to fit. Hard cuts only. Start on the first spoken word.\n4. Burn in .ass captions: 1-3 words at a time, bold rounded sans-serif, yellow #FFD60A with thick black stroke, centered at 70% of screen height, pop-in 100%->110%->100% in 0.1s.\n5. Voice at -14 LUFS, music 20 dB under and ducked while speaking, fade out last 1.5s.\n6. Export 1080x1920, 30fps, H.264 CRF 18, AAC 192k, final.mp4.\n7. Extract 5 validation frames with ffmpeg and inspect them before finishing.',
        }
      : undefined,
    createdAt: Date.now(),
  };
}
