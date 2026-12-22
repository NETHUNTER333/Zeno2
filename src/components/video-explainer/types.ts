export type ExplainerStyle =
  | 'cel-story'
  | 'map-collage'
  | 'stickman'
  | 'motion'
  | 'illustrated'
  | '3d';

export type ExplainerVisualType =
  | 'kinetic-title'
  | 'bar-chart'
  | 'flow-route'
  | 'metric-grid'
  | 'quote-clipping'
  | 'device-card'
  | '3d-orbit'
  | 'map-hook'
  | 'map-arc'
  | 'map-causes'
  | 'map-event'
  | 'map-reaction'
  | 'map-consequences'
  | 'map-payoff'
  | 'cel-shot'
  | 'stickman-scene';

export type CelCameraMove =
  | 'crash-zoom'
  | 'slow-push-in'
  | 'static'
  | 'quick-pan'
  | 'slow-pull-back';

export type CelSceneMotif =
  | 'wave-brace'
  | 'tank-wide'
  | 'paint-leak'
  | 'rivet-groan'
  | 'tank-burst'
  | 'firehouse-tracks'
  | 'rescuers-lantern'
  | 'suit-blame'
  | 'courtroom-gavel'
  | 'golden-street';

export interface CelShotMeta {
  shotNumber: number;
  timeRange: string;
  cameraMove: CelCameraMove;
  actionPrompt: string;
  onScreenYear?: string;
  motif?: CelSceneMotif;
  pauseBeforeBeat?: boolean;
}

export interface ExplainerProductionPackage {
  titles: string[];
  styleLockPrompt: string;
  shotPrefixPrompt: string;
  cutReasons: string;
  voiceSpec: string;
  musicSpec: string;
  captionSpec: string;
  ffmpegBuildPrompt: string;
}

export type MapCollagePropType =
  | 'king-smug'
  | 'king-sad'
  | 'crown'
  | 'money-bag'
  | 'flag'
  | 'clock'
  | 'coin'
  | 'gold-pan'
  | 'derrick'
  | 'quill'
  | 'document'
  | 'ship'
  | 'fortress'
  | 'train';

export interface MapWaypoint {
  name: string;
  lon: number;
  lat: number;
  year?: string;
  tag?: string;
  prop?: MapCollagePropType;
  isConsequenceX?: boolean;
}

export interface MapStoryMeta {
  figLabel: string;
  regionName: string;
  periodLabel?: string;
  cameraLon: number;
  cameraLat: number;
  cameraZoom: number;
  ransomHeadline?: string;
  markerNote?: string;
  highlightWord?: string;
  distanceTag?: string;
  waypoints?: MapWaypoint[];
}

export interface ExplainerBarItem {
  label: string;
  value: number;
  displayValue: string;
}

export interface ExplainerFlowStep {
  label: string;
  detail: string;
}

export interface ExplainerMetricItem {
  value: string;
  label: string;
}

export interface ExplainerQuoteItem {
  text: string;
  author: string;
  publication: string;
}

export interface ExplainerScene {
  id: string;
  kicker: string;
  title: string;
  subtitle?: string;
  durationSec: number;
  narration: string;
  visualType: ExplainerVisualType;
  accentColor: string;
  sourceAttribution?: string;
  bars?: ExplainerBarItem[];
  steps?: ExplainerFlowStep[];
  metrics?: ExplainerMetricItem[];
  quote?: ExplainerQuoteItem;
  deviceLines?: string[];
  mapMeta?: MapStoryMeta;
  celMeta?: CelShotMeta;
  generatedImageUrl?: string;
}

export interface ExplainerSource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
}

export interface ExplainerProject {
  id: string;
  title: string;
  topic: string;
  style: ExplainerStyle;
  summary: string;
  musicMood: 'ambient' | 'upbeat' | 'editorial' | 'cinematic';
  scenes: ExplainerScene[];
  sources: ExplainerSource[];
  productionPackage?: ExplainerProductionPackage;
  createdAt: number;
}

export interface ReviewComment {
  id: string;
  sceneId: string;
  sceneTitle: string;
  timeSec: number;
  xPct: number;
  yPct: number;
  text: string;
  resolved?: boolean;
  createdAt: number;
}

export const DEFAULT_CEL_STYLE_LOCK_PROMPT =
  'Hand-drawn 2D cel animation still, cinematic film frame. Bold uneven black ink outlines, angular expressive character design, crosshatch ink shading on the face and clothes, flat painted background with soft gradient, warm dusty palette of peach, ochre and burnt orange, one strong warm light source, high contrast. Boston harbor docks, January 1919. Main character: a weathered dock worker in his 40s, flat cap, soot-smudged wool coat, a bright red neckerchief. Wide-eyed, frozen mid-step, staring up at something enormous. Medium close-up, 9:16. No text, no logos, no watermark.';

export const DEFAULT_CEL_SHOT_PREFIX_PROMPT =
  '2D cel-animated shot in the exact style of the reference image: bold ink outlines, crosshatch shading, flat painted background, same character design and palette. Limited animation: held pose with subtle movement. Cinematic framing. No on-screen text, no logos, no speech.';

export const DEFAULT_FFMPEG_BUILD_PROMPT = [
  'Use ffmpeg and Python to build a finished 9:16 short from this folder: clips/shot01.mp4 ... shot10.mp4, voice.mp3, music.mp3, script.txt (one line per shot).',
  '1. ffprobe every file and report durations first.',
  '2. Transcribe voice.mp3 with word-level timestamps (faster-whisper).',
  '3. Shot N plays while line N is spoken. Trim or slow clips (min 0.8x) to fit. Hard cuts only. Start on the first spoken word.',
  '4. Burn in .ass captions: 1-3 words at a time, bold rounded sans-serif, yellow #FFD60A with thick black stroke, centered at 70% of screen height, pop-in 100%->110%->100% in 0.1s.',
  '5. Voice at -14 LUFS, music 20 dB under and ducked while speaking, fade out last 1.5s.',
  '6. Export 1080x1920, 30fps, H.264 CRF 18, AAC 192k, final.mp4.',
  "7. QC: 1fps contact sheet, check captions are readable and don't cover faces, no black frames, no clip ends mid-word. Report fixes.",
].join('\n');

export const EXPLAINER_SAMPLE_TOPICS: ReadonlyArray<{
  label: string;
  badge: string;
  topic: string;
  style: ExplainerStyle;
  durationSec?: number;
}> = [
  {
    label: '1919 Boston Molasses Flood · 42s',
    badge: '2D Cel Story',
    topic:
      'The 1919 Boston Molasses Flood: how a hastily built, painted-brown 2-million-gallon tank burst at 35 mph through the North End and led to modern engineering sign-offs',
    style: 'cel-story',
    durationSec: 42,
  },
  {
    label: 'Alaska Purchase · 2¢ an Acre',
    badge: 'Map Story',
    topic:
      'How America bought Alaska from the Russian Empire in 1867 for $7.2 million — just 2 cents an acre before discovering billions in gold and oil',
    style: 'map-collage',
    durationSec: 60,
  },
  {
    label: 'Quantum Tunneling · Stickman',
    badge: 'Stickman',
    topic:
      'How quantum wavefunctions allow subatomic particles to tunnel through energy barriers in nuclear fusion and flash memory',
    style: 'stickman',
    durationSec: 60,
  },
  {
    label: 'Suez Canal · 7,000 km Shortcut',
    badge: 'Map Story',
    topic:
      'How cutting the 193-kilometer Suez Canal through Egypt redrew global shipping routes and saved 7,000 kilometers between Europe and Asia',
    style: 'map-collage',
    durationSec: 60,
  },
  {
    label: 'Transformer Self-Attention',
    badge: 'Motion',
    topic: 'How Transformer self-attention enables modern LLMs to reason across long context windows',
    style: 'motion',
    durationSec: 180,
  },
  {
    label: 'Why Deep Sleep Locks In Memory',
    badge: 'Illustrated',
    topic: 'How deep slow-wave sleep and REM cycles consolidate memories in the human brain',
    style: 'illustrated',
    durationSec: 180,
  },
  {
    label: 'Low-Earth Orbit Satellite Mesh',
    badge: '3D Family',
    topic: 'How low-Earth orbit satellite constellations route laser-linked internet across the globe',
    style: '3d',
    durationSec: 180,
  },
];

export const CEL_STORY_MOLASSES_PROJECT: ExplainerProject = {
  id: 'cel-story-boston-molasses-1919',
  title: 'The Day Syrup Killed 21 People',
  topic: 'The 1919 Boston Molasses Flood — a true story with a strange physical detail',
  style: 'cel-story',
  summary:
    '2D cel-animated 42-second documentary short (10 shots, 107 words): bold uneven black ink outlines, crosshatch shading, warm peach/ochre/burnt-orange palette, hard cuts, crash-zoom spikes on shots 1 & 5, and #FFD60A pop-in captions.',
  musicMood: 'cinematic',
  createdAt: Date.now(),
  productionPackage: {
    titles: [
      'The Day Syrup Killed 21 People 🌊',
      'They Painted the Leak Brown 🟤',
      'A Wave of Molasses Hit Boston 😨',
    ],
    styleLockPrompt: DEFAULT_CEL_STYLE_LOCK_PROMPT,
    shotPrefixPrompt: DEFAULT_CEL_SHOT_PREFIX_PROMPT,
    cutReasons:
      'Hard cuts on every sentence, with crash-zooms on shots 1 and 5 as the two spikes. The year (1919) goes on screen in shot 3.',
    voiceSpec:
      'Calm, slightly dramatic male storyteller, mid-pace (~2.5 words/s), present tense, with a one-beat pause before "Then it bursts."',
    musicSpec:
      'Tense cinematic underscore, low strings and soft percussion, no vocals, builds slightly toward the end, kept low (-20 dB under -14 LUFS voice).',
    captionSpec:
      'Yellow #FFD60A, bold rounded sans-serif, thick black stroke, 1–3 words at a time, centered at 70% of screen height, pop-in 100%->110%->100% in 0.1s.',
    ffmpegBuildPrompt: DEFAULT_FFMPEG_BUILD_PROMPT,
  },
  sources: [
    {
      title: 'Boston Public Library · Great Molasses Flood of January 15, 1919',
      url: 'https://www.bpl.org/',
      domain: 'bpl.org',
      snippet:
        'On January 15, 1919, a 50-foot Purity Distilling Company storage tank burst on Commercial Street in Boston’s North End, releasing 2.3 million gallons of molasses.',
    },
    {
      title: 'Massachusetts Historical Society · US Industrial Alcohol Trial Records',
      url: 'https://www.masshist.org/',
      domain: 'masshist.org',
      snippet:
        'Investigators heard over 3,000 witnesses and established that the tank steel was half the required thickness and had never been hydrostatically tested.',
    },
  ],
  scenes: [
    {
      id: 'scene-1',
      kicker: 'SHOT 01 · 0–4s · CRASH-ZOOM',
      title: 'A Wall of Syrup Twenty-Five Feet High',
      subtitle: 'Towering brown wave fills a narrow brick street as the red-neckerchief dock worker braces',
      durationSec: 4,
      narration: 'A wall of syrup, twenty-five feet high, roars down a Boston street.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Commercial Street, Boston · Jan 1919',
      celMeta: {
        shotNumber: 1,
        timeRange: '0-4s',
        cameraMove: 'crash-zoom',
        actionPrompt:
          'A towering brown wave of glossy molasses fills a narrow brick street, the red-neckerchief man in the foreground bracing, low sun rim light.',
        motif: 'wave-brace',
      },
    },
    {
      id: 'scene-2',
      kicker: 'SHOT 02 · 4–8s · SLOW PUSH-IN',
      title: 'The Giant Tank Over the North End',
      subtitle: 'Wide shot of the riveted steel tank beside brick tenements and harbor pier',
      durationSec: 4,
      narration: 'A giant tank of molasses looms over the North End.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Purity Distilling Tank · 529 Commercial St',
      celMeta: {
        shotNumber: 2,
        timeRange: '4-8s',
        cameraMove: 'slow-push-in',
        actionPrompt:
          'Wide shot, a huge riveted steel tank beside brick tenements and a pier, long shadows, painted sky gradient.',
        motif: 'tank-wide',
      },
    },
    {
      id: 'scene-3',
      kicker: 'SHOT 03 · 8–12s · STATIC · YEAR ON SCREEN',
      title: '1919: Painted Brown to Hide the Leaks',
      subtitle: "Close-up of a worker's hand brushing thick brown paint over a dark molasses streak",
      durationSec: 4,
      narration: "1919. It's built fast. Never properly tested. When it leaks, they just paint it brown.",
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Trial Testimony · Tank Maintenance Log',
      celMeta: {
        shotNumber: 3,
        timeRange: '8-12s',
        cameraMove: 'static',
        actionPrompt:
          "Close-up, a worker's hand brushes thick brown paint over a dark streak running down the tank's side.",
        onScreenYear: '1919',
        motif: 'paint-leak',
      },
    },
    {
      id: 'scene-4',
      kicker: 'SHOT 04 · 12–16s · SLOW PUSH-IN',
      title: 'January 15th: The Rivets Start to Groan',
      subtitle: 'Close-up of trembling steel rivets as warm air expands the fermenting syrup',
      durationSec: 4,
      narration: 'January 15th. The air turns warm. The rivets start to groan.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Boston Weather Bureau · 40°F Spike',
      celMeta: {
        shotNumber: 4,
        timeRange: '12-16s',
        cameraMove: 'slow-push-in',
        actionPrompt:
          "Close-up of the tank's rivets, one trembling and a thin line of syrup seeping out, warm light.",
        motif: 'rivet-groan',
      },
    },
    {
      id: 'scene-5',
      kicker: 'SHOT 05 · 16–20s · CRASH-ZOOM',
      title: 'Two Million Gallons at 35 Miles an Hour',
      subtitle: 'The steel wall splits open as rivets shear and a tidal wave erupts outward',
      durationSec: 4,
      narration: 'Then it bursts. Two million gallons. Thirty-five miles an hour.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Structural Failure Report · 12:40 PM',
      celMeta: {
        shotNumber: 5,
        timeRange: '16-20s',
        cameraMove: 'crash-zoom',
        actionPrompt:
          'The tank wall splits open, a brown wave erupts outward, rivets flying, debris hanging in the air.',
        motif: 'tank-burst',
        pauseBeforeBeat: true,
      },
    },
    {
      id: 'scene-6',
      kicker: 'SHOT 06 · 20–24s · QUICK PAN',
      title: 'Crushing Engine 31 & Bending Steel Tracks',
      subtitle: 'The wave slams the wooden firehouse sideways and buckles elevated girders',
      durationSec: 4,
      narration: 'It crushes a firehouse and bends steel train tracks.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Boston Elevated Railway & Engine 31',
      celMeta: {
        shotNumber: 6,
        timeRange: '20-24s',
        cameraMove: 'quick-pan',
        actionPrompt:
          'Wave slams a wooden firehouse sideways, elevated train tracks bending like wire.',
        motif: 'firehouse-tracks',
      },
    },
    {
      id: 'scene-7',
      kicker: 'SHOT 07 · 24–28s · SLOW PUSH-IN',
      title: 'Waist-Deep at Dusk: Twenty-One Lives Lost',
      subtitle: 'Rescuers in wool coats wade through thickening syrup by lantern light',
      durationSec: 4,
      narration: 'Rescuers wade in waist-deep. Twenty-one people never come out.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Boston Harbor Rescue Records',
      celMeta: {
        shotNumber: 7,
        timeRange: '24-28s',
        cameraMove: 'slow-push-in',
        actionPrompt:
          'Rescuers in coats wade waist-deep through thick brown syrup, lanterns lit, grey dusk.',
        motif: 'rescuers-lantern',
      },
    },
    {
      id: 'scene-8',
      kicker: 'SHOT 08 · 28–32s · STATIC',
      title: 'The Company Blames Anarchists',
      subtitle: 'A sweating executive in a suit points an accusing finger under harsh side light',
      durationSec: 4,
      narration: 'The company blames anarchists.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'US Industrial Alcohol Defense Claim',
      celMeta: {
        shotNumber: 8,
        timeRange: '28-32s',
        cameraMove: 'static',
        actionPrompt:
          'Close-up of a stern man in a suit pointing a finger, sweating, harsh side light.',
        motif: 'suit-blame',
      },
    },
    {
      id: 'scene-9',
      kicker: 'SHOT 09 · 32–36s · SLOW PUSH-IN',
      title: 'Thousands of Witnesses & the Historic Verdict',
      subtitle: "Packed courtroom benches as Auditor Hugh Ogden's gavel comes down",
      durationSec: 4,
      narration: 'Thousands of witnesses say otherwise. The company pays.',
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Massachusetts Superior Court · 1925 Verdict',
      celMeta: {
        shotNumber: 9,
        timeRange: '32-36s',
        cameraMove: 'slow-push-in',
        actionPrompt:
          "Packed courtroom, witnesses crowded on benches, a judge's gavel mid-air.",
        motif: 'courtroom-gavel',
      },
    },
    {
      id: 'scene-10',
      kicker: 'SHOT 10 · 36–42s · SLOW PULL-BACK',
      title: "The Engineer's Signature & Sweet Summer Air",
      subtitle: 'Golden-hour brick street in the North End as faint amber haze drifts over the cobblestones',
      durationSec: 6,
      narration:
        "Now, no building goes up without an engineer's signature. Locals say the North End still smells sweet on hot days.",
      visualType: 'cel-shot',
      accentColor: '#FFD60A',
      sourceAttribution: 'Modern Building Code & North End Folklore',
      celMeta: {
        shotNumber: 10,
        timeRange: '36-42s',
        cameraMove: 'slow-pull-back',
        actionPrompt:
          'Present-day-feeling street at golden hour, a child licks a lollipop, faint amber haze drifts over the brick street.',
        motif: 'golden-street',
      },
    },
  ],
};

export const MAP_STORY_ALASKA_PROJECT: ExplainerProject = {
  id: 'map-story-alaska-1867',
  title: 'The Two-Cent Continent: How America Bought Alaska',
  topic: 'How America bought Alaska from the Russian Empire in 1867 for $7.2 million (2 cents an acre)',
  style: 'map-collage',
  summary:
    'One engraved paper map, flying camera keyframes, halftone paper cut-outs, yellow region sweep, marker ink routes, and ransom-note numbers.',
  musicMood: 'editorial',
  createdAt: Date.now(),
  sources: [
    {
      title: 'Library of Congress · Treaty of Cession 1867',
      url: 'https://www.loc.gov/item/today-in-history/march-30/',
      domain: 'loc.gov',
      snippet: 'On March 30, 1867, the United States reached an agreement to purchase Alaska from Russia for $7.2 million.',
    },
    {
      title: 'Natural Earth Public Domain Cartography',
      url: 'https://www.naturalearthdata.com/',
      domain: 'naturalearthdata.com',
      snippet: 'Engraved period coastlines, 10-degree graticule, and historical boundary projections.',
    },
  ],
  scenes: [
    {
      id: 'scene-1',
      kicker: 'FIG. 01 · HOOK',
      title: 'Russian America, 1867',
      subtitle: 'Six hundred thousand square miles of frozen wilderness across the Bering Strait',
      durationSec: 8,
      narration:
        'In 1867, the Russian Empire owned six hundred thousand square miles of North America—and Tsar Alexander the Second was desperate to sell it.',
      visualType: 'map-hook',
      accentColor: '#EDBD2E',
      sourceAttribution: 'loc.gov · Treaty of Cession',
      mapMeta: {
        figLabel: 'FIG. 01',
        regionName: 'RUSSIAN AMERICA',
        periodLabel: 'MARCH 1867',
        cameraLon: -152,
        cameraLat: 62,
        cameraZoom: 0.72,
        ransomHeadline: '1867',
        markerNote: 'Too far to defend!',
        highlightWord: 'Russian Empire',
        waypoints: [
          { name: 'NEW ARCHANGEL (SITKA)', lon: -135.3, lat: 57.05, year: '1867', prop: 'fortress' },
          { name: 'YUKON BASIN', lon: -152.0, lat: 64.2, tag: '586,412 SQ MI', prop: 'flag' },
        ],
      },
    },
    {
      id: 'scene-2',
      kicker: 'FIG. 02 · PULL OUT',
      title: 'Seven Thousand Miles From St. Petersburg',
      subtitle: 'A supply line stretching halfway across the globe',
      durationSec: 9,
      narration:
        'Pull back across the map: from Saint Petersburg to Sitka is nearly seven thousand miles across Eurasia and the stormy North Pacific.',
      visualType: 'map-arc',
      accentColor: '#EDBD2E',
      sourceAttribution: 'Great-Circle Geodesic Archive',
      mapMeta: {
        figLabel: 'FIG. 02',
        regionName: 'EURASIA & NORTH PACIFIC',
        periodLabel: '1853–1867',
        cameraLon: -35,
        cameraLat: 56,
        cameraZoom: 0.34,
        ransomHeadline: '6,800 MI',
        markerNote: '9 months by sail & sled',
        distanceTag: '6,800 MILES · GREAT CIRCLE',
        waypoints: [
          { name: 'ST. PETERSBURG', lon: 30.3, lat: 59.9, year: 'CAPITAL', prop: 'king-smug' },
          { name: 'SITKA OUTPOST', lon: -135.3, lat: 57.05, year: 'COLONY', prop: 'ship' },
        ],
      },
    },
    {
      id: 'scene-3',
      kicker: 'FIG. 03 · CAUSES',
      title: 'Crimean Debt & British Royal Navy Threat',
      subtitle: 'Why the Tsar feared losing the territory for nothing',
      durationSec: 9,
      narration:
        'After the Crimean War drained Russia’s treasury, British warships patrolled just south in Victoria. If war broke out again, Britain could seize Alaska overnight.',
      visualType: 'map-causes',
      accentColor: '#EDBD2E',
      sourceAttribution: 'Imperial Treasury Records',
      mapMeta: {
        figLabel: 'FIG. 03',
        regionName: 'BRITISH NORTH AMERICA',
        periodLabel: '1856 DEBT CRISIS',
        cameraLon: -132,
        cameraLat: 53,
        cameraZoom: 0.66,
        ransomHeadline: 'DEBT',
        markerNote: 'Royal Navy right next door',
        waypoints: [
          { name: 'SEVASTOPOL', lon: 33.5, lat: 44.6, year: '1856 WAR', prop: 'clock' },
          { name: 'VICTORIA FLEET', lon: -123.3, lat: 48.4, year: 'ROYAL NAVY', prop: 'ship' },
          { name: 'SITKA', lon: -135.3, lat: 57.05, tag: 'UNDEFENDED', prop: 'crown' },
        ],
      },
    },
    {
      id: 'scene-4',
      kicker: 'FIG. 04 · THE EVENT',
      title: 'Four in the Morning in Washington, D.C.',
      subtitle: 'William Seward signs the treaty by candlelight',
      durationSec: 9,
      narration:
        'On March thirtieth, 1867, at four in the morning in Washington, Secretary of State William Seward signed the check: seven point two million dollars—just two cents an acre.',
      visualType: 'map-event',
      accentColor: '#EDBD2E',
      sourceAttribution: 'U.S. State Department Archives',
      mapMeta: {
        figLabel: 'FIG. 04',
        regionName: 'WASHINGTON, D.C.',
        periodLabel: 'MARCH 30, 1867 · 4:00 AM',
        cameraLon: -77.04,
        cameraLat: 38.9,
        cameraZoom: 1.28,
        ransomHeadline: '$7.2M · 2¢/ACRE',
        markerNote: 'Signed at 4:00 AM!',
        waypoints: [
          { name: 'WASHINGTON D.C.', lon: -77.04, lat: 38.9, year: '1867', prop: 'quill' },
          { name: 'TREASURY DRAFT', lon: -74.0, lat: 40.7, tag: '$7,200,000', prop: 'money-bag' },
        ],
      },
    },
    {
      id: 'scene-5',
      kicker: 'FIG. 05 · THE REACTION',
      title: '“Seward’s Folly” & “Walrussia”',
      subtitle: 'Newspapers mocked the purchase as a polar bear garden',
      durationSec: 8,
      narration:
        'Critics called it Seward’s Folly and a giant icebox. Wait until the transfer ceremony in Sitka, where the Russian flag literally snagged on the flagpole.',
      visualType: 'map-reaction',
      accentColor: '#EDBD2E',
      sourceAttribution: 'New York Tribune, 1867',
      quote: {
        text: 'A sucked orange and an icebox of polar bears—what use has the Republic for Walrussia?',
        author: 'New York Daily Tribune',
        publication: 'April 1867 Clipping',
      },
      mapMeta: {
        figLabel: 'FIG. 05',
        regionName: 'SITKA TRANSFER',
        periodLabel: 'OCTOBER 18, 1867',
        cameraLon: -135.34,
        cameraLat: 57.05,
        cameraZoom: 1.12,
        ransomHeadline: 'ICEBOX?',
        markerNote: '“Seward’s Polar Bear Garden”',
        waypoints: [
          { name: 'SITKA FLAGPOLE', lon: -135.34, lat: 57.05, year: 'OCT 1867', prop: 'document' },
        ],
      },
    },
    {
      id: 'scene-6',
      kicker: 'FIG. 06 · CONSEQUENCES',
      title: 'Klondike Gold, Nome Beaches & Prudhoe Bay Oil',
      subtitle: 'Ink X marks where fortunes erupted across the map',
      durationSec: 9,
      narration:
        'Then the ground opened up. Gold in Juneau in 1880, the Klondike and Nome rush in 1898, and Prudhoe Bay oil in 1968—each strike dwarfing the purchase price.',
      visualType: 'map-consequences',
      accentColor: '#EDBD2E',
      sourceAttribution: 'U.S. Geological Survey',
      mapMeta: {
        figLabel: 'FIG. 06',
        regionName: 'ALASKA GOLD & OIL BELT',
        periodLabel: '1880–1968',
        cameraLon: -151,
        cameraLat: 64.5,
        cameraZoom: 0.78,
        ransomHeadline: 'GOLD & OIL',
        markerNote: 'Every X paid back the treaty 100x',
        waypoints: [
          { name: 'JUNEAU', lon: -134.4, lat: 58.3, year: '1880 GOLD', prop: 'gold-pan', isConsequenceX: true },
          { name: 'NOME', lon: -165.4, lat: 64.5, year: '1898 RUSH', prop: 'coin', isConsequenceX: true },
          { name: 'PRUDHOE BAY', lon: -148.3, lat: 70.2, year: '1968 OIL', prop: 'derrick', isConsequenceX: true },
        ],
      },
    },
    {
      id: 'scene-7',
      kicker: 'FIG. 07 · PAYOFF',
      title: '100,000× Return on a Two-Cent Bet',
      subtitle: 'Hundreds of billions in resources from a bargain written before dawn',
      durationSec: 8,
      narration:
        'That seven-million-dollar icebox has yielded over seven hundred billion dollars in oil, gold, and timber—turning a two-cent gamble into history’s greatest map trade.',
      visualType: 'map-payoff',
      accentColor: '#EDBD2E',
      sourceAttribution: 'Alaska Resource Economic Review',
      mapMeta: {
        figLabel: 'FIG. 07',
        regionName: 'NORTH PACIFIC & ALASKA',
        periodLabel: 'THE PAYOFF',
        cameraLon: -145,
        cameraLat: 59,
        cameraZoom: 0.56,
        ransomHeadline: '$700+ BILLION',
        markerNote: '2¢ an acre -> 100,000x return',
        waypoints: [
          { name: 'ALASKA', lon: -152, lat: 64, tag: '$700B+ YIELD', prop: 'money-bag' },
          { name: 'ST. PETERSBURG', lon: 30.3, lat: 59.9, tag: 'SOLD FOR $7.2M', prop: 'king-sad' },
        ],
      },
    },
  ],
};

export const STARTER_EXPLAINER_PROJECT: ExplainerProject = CEL_STORY_MOLASSES_PROJECT;
