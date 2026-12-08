export type ExplainerStyle = 'map-collage' | 'motion' | 'illustrated' | '3d';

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
  | 'map-payoff';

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

export const EXPLAINER_SAMPLE_TOPICS: ReadonlyArray<{
  label: string;
  badge: string;
  topic: string;
  style: ExplainerStyle;
}> = [
  {
    label: 'Alaska Purchase · 2¢ an Acre',
    badge: 'Map Story',
    topic: 'How America bought Alaska from the Russian Empire in 1867 for $7.2 million — just 2 cents an acre before discovering billions in gold and oil',
    style: 'map-collage',
  },
  {
    label: 'Suez Canal · 7,000 km Shortcut',
    badge: 'Map Story',
    topic: 'How cutting the 193-kilometer Suez Canal through Egypt redrew global shipping routes and saved 7,000 kilometers between Europe and Asia',
    style: 'map-collage',
  },
  {
    label: 'Silk Road & Spice Routes',
    badge: 'Map Story',
    topic: 'How the 6,400-kilometer Silk Road connected Chang’an, Samarkand, and Constantinople and reshaped world trade',
    style: 'map-collage',
  },
  {
    label: 'Transformer Self-Attention',
    badge: 'Motion',
    topic: 'How Transformer self-attention enables modern LLMs to reason across long context windows',
    style: 'motion',
  },
  {
    label: 'Why Deep Sleep Locks In Memory',
    badge: 'Illustrated',
    topic: 'How deep slow-wave sleep and REM cycles consolidate memories in the human brain',
    style: 'illustrated',
  },
  {
    label: 'Low-Earth Orbit Satellite Mesh',
    badge: '3D Stage',
    topic: 'How low-Earth orbit satellite constellations route laser-linked internet across the globe',
    style: '3d',
  },
];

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

export const STARTER_EXPLAINER_PROJECT: ExplainerProject = MAP_STORY_ALASKA_PROJECT;
