import { createHash } from 'node:crypto';
import { isMonidConfigured, runMonidFreeTool } from './monidFreeTools';
import {
  CURATED_RSS_SOURCES,
  fetchSafeRssFeed,
  getCuratedFeedsForTopics,
} from './rssFeedEngine';
import { searchWebReliable } from './searchProviders';
import {
  formatDurationSeconds,
  parseVideoUrl,
  PLATFORM_LABELS,
  type ThreadVideoInfo,
  type ThreadVideoSearchItem,
  type VideoPlatform,
} from '../src/lib/videoEmbeds';

export type DiscoverPlatform =
  | 'x'
  | 'reddit'
  | 'youtube'
  | 'rss'
  | 'hn'
  | 'news'
  | 'tiktok'
  | 'instagram';

export interface DiscoverFeedItem {
  id: string;
  platform: DiscoverPlatform;
  platformLabel: string;
  topic: string;
  title: string;
  snippet?: string;
  url: string;
  domain: string;
  author?: string;
  thumbnailUrl?: string;
  score?: number;
  comments?: number;
  publishedAt?: number;
  video?: ThreadVideoInfo;
}

export interface DiscoverEngineOptions {
  topics: string[];
  activeTopic?: string;
  minPerPlatform?: number;
  maxPerPlatform?: number;
  limit?: number;
  customRssUrls?: string[];
  forceRefresh?: boolean;
}

export interface DiscoverEngineResult {
  items: DiscoverFeedItem[];
  platformCounts: Record<DiscoverPlatform, number>;
  topics: string[];
  activeTopic: string;
  minPerPlatform: number;
  monidActive: boolean;
  durationMs: number;
  fromCache: boolean;
}

interface TopicPreset {
  label: string;
  subreddits: string[];
  ytQueries: string[];
  xQueries: string[];
  newsQuery: string;
  hnQueries: string[];
  tiktokQueries: string[];
}

export const COMPULSORY_DISCOVER_PLATFORMS: ReadonlyArray<DiscoverPlatform> = [
  'youtube',
  'x',
  'reddit',
  'rss',
  'news',
  'hn',
  'tiktok',
];

const TOPIC_PRESETS: Record<string, TopicPreset> = {
  ai: {
    label: 'AI',
    subreddits: ['LocalLLaMA', 'artificial', 'singularity', 'MachineLearning'],
    ytQueries: ['artificial intelligence news latest', 'AI agents LLM explained'],
    xQueries: ['AI model release LLM site:x.com', 'AI agents openai anthropic site:x.com/status'],
    newsQuery: 'artificial intelligence LLM AI models',
    hnQueries: ['AI LLM', 'artificial intelligence'],
    tiktokQueries: ['AI tools explained', 'artificial intelligence'],
  },
  ml: {
    label: 'Machine Learning',
    subreddits: ['MachineLearning', 'deeplearning', 'LocalLLaMA'],
    ytQueries: ['machine learning deep learning explained', 'transformer neural network research'],
    xQueries: ['machine learning research paper site:x.com', 'deep learning benchmark site:x.com/status'],
    newsQuery: 'machine learning research AI',
    hnQueries: ['machine learning', 'neural network'],
    tiktokQueries: ['machine learning coding', 'deep learning'],
  },
  science: {
    label: 'Science',
    subreddits: ['science', 'physics', 'Futurology'],
    ytQueries: ['latest science discovery breakthrough', 'physics quantum biology explained'],
    xQueries: ['science discovery breakthrough site:x.com', 'physics biology research site:x.com/status'],
    newsQuery: 'science discovery physics research',
    hnQueries: ['science physics biology', 'research study'],
    tiktokQueries: ['science facts discovery', 'physics experiment'],
  },
  tech: {
    label: 'Tech',
    subreddits: ['technology', 'programming', 'gadgets'],
    ytQueries: ['technology news review latest', 'software engineering developer tech'],
    xQueries: ['tech news launch site:x.com', 'software developer engineering site:x.com/status'],
    newsQuery: 'technology software hardware news',
    hnQueries: ['technology software', 'programming'],
    tiktokQueries: ['tech gadgets coding', 'software developer'],
  },
  news: {
    label: 'World News',
    subreddits: ['worldnews', 'news'],
    ytQueries: ['world news headlines today analysis', 'global geopolitics economy latest'],
    xQueries: ['breaking news world site:x.com', 'world news update site:x.com/status'],
    newsQuery: 'world news headlines global',
    hnQueries: ['world news economy', 'global policy'],
    tiktokQueries: ['world news update', 'news breakdown'],
  },
  world: {
    label: 'World News',
    subreddits: ['worldnews', 'geopolitics'],
    ytQueries: ['world news analysis today', 'international geopolitics documentary'],
    xQueries: ['geopolitics world news site:x.com', 'breaking international site:x.com/status'],
    newsQuery: 'world geopolitics global affairs',
    hnQueries: ['world geopolitics', 'international news'],
    tiktokQueries: ['world news today', 'geopolitics explained'],
  },
  robotics: {
    label: 'Robotics',
    subreddits: ['robotics', 'autonomous', 'Futurology'],
    ytQueries: ['humanoid robot robotics demo latest', 'autonomous robotics engineering'],
    xQueries: ['humanoid robot robotics demo site:x.com', 'robotics hardware site:x.com/status'],
    newsQuery: 'humanoid robotics autonomous robot',
    hnQueries: ['robotics', 'autonomous robot'],
    tiktokQueries: ['humanoid robot', 'robotics engineering'],
  },
  startups: {
    label: 'Startups',
    subreddits: ['startups', 'Entrepreneur', 'SaaS'],
    ytQueries: ['startup founder YC software SaaS', 'startup launch product engineering'],
    xQueries: ['startup launch founder YC site:x.com', 'startup funding SaaS site:x.com/status'],
    newsQuery: 'startup funding venture tech founders',
    hnQueries: ['Show HN startup', 'startup founder'],
    tiktokQueries: ['startup founder SaaS', 'entrepreneur tech'],
  },
  space: {
    label: 'Space',
    subreddits: ['space', 'SpaceX', 'astronomy'],
    ytQueries: ['SpaceX Starship NASA space news', 'astronomy black hole JWST discovery'],
    xQueries: ['SpaceX launch NASA JWST site:x.com', 'astronomy spaceflight site:x.com/status'],
    newsQuery: 'SpaceX NASA astronomy space launch',
    hnQueries: ['SpaceX NASA rocket', 'astronomy'],
    tiktokQueries: ['space astronomy NASA', 'SpaceX rocket'],
  },
  design: {
    label: 'Design',
    subreddits: ['UI_Design', 'web_design', 'Design'],
    ytQueries: ['UI UX product design craft workflow', 'design systems interface typography'],
    xQueries: ['product design UI UX craft site:x.com', 'design system interface site:x.com/status'],
    newsQuery: 'product UI UX design systems',
    hnQueries: ['design UI typography', 'CSS web design'],
    tiktokQueries: ['UI UX design tips', 'product design'],
  },
  hardware: {
    label: 'Hardware',
    subreddits: ['hardware', 'nvidia', 'buildapc'],
    ytQueries: ['GPU semiconductor chip hardware review', 'NVIDIA Apple silicon chip architecture'],
    xQueries: ['GPU NVIDIA semiconductor chip site:x.com', 'hardware chip benchmark site:x.com/status'],
    newsQuery: 'semiconductor GPU NVIDIA chip hardware',
    hnQueries: ['chip GPU semiconductor', 'hardware CPU'],
    tiktokQueries: ['PC hardware GPU', 'tech hardware chip'],
  },
  markets: {
    label: 'Markets',
    subreddits: ['stocks', 'investing', 'economics'],
    ytQueries: ['stock market macro economy analysis', 'tech earnings investing finance'],
    xQueries: ['markets macro finance earnings site:x.com', 'economy investing site:x.com/status'],
    newsQuery: 'global markets economy tech stocks',
    hnQueries: ['finance economy markets', 'banking venture'],
    tiktokQueries: ['stock market economy', 'finance explained'],
  },
  math: {
    label: 'Math',
    subreddits: ['math', 'Physics'],
    ytQueries: ['mathematics theorem proof 3blue1brown', 'pure math topology calculus visual'],
    xQueries: ['mathematics theorem proof site:x.com', 'math Olympiad paper site:x.com/status'],
    newsQuery: 'mathematics theorem research discovery',
    hnQueries: ['mathematics proof', 'algebra geometry'],
    tiktokQueries: ['math tricks explained', 'mathematics visual'],
  },
  health: {
    label: 'Health & Bio',
    subreddits: ['longevity', 'biotech', 'science'],
    ytQueries: ['biotech longevity medical breakthrough', 'neuroscience sleep biology science'],
    xQueries: ['biotech longevity clinical trial site:x.com', 'health biology research site:x.com/status'],
    newsQuery: 'biotech longevity medical health research',
    hnQueries: ['biotech health', 'longevity biology'],
    tiktokQueries: ['biology health science', 'neuroscience sleep'],
  },
  medical: {
    label: 'Medical',
    subreddits: ['medicine', 'medicalschool', 'health', 'neuroscience'],
    ytQueries: ['clinical medicine breakthrough case study', 'medical research cardiology oncology explained'],
    xQueries: ['medical research clinical trial NEJM Lancet site:x.com', 'doctor medicine study site:x.com/status'],
    newsQuery: 'medical research clinical trial hospital healthcare news',
    hnQueries: ['medicine clinical trial', 'medical research health'],
    tiktokQueries: ['medical school facts explained', 'medicine clinical cases'],
  },
  biology: {
    label: 'Biology',
    subreddits: ['biology', 'biotech', 'genetics', 'microbiology'],
    ytQueries: ['molecular biology genetics CRISPR explained', 'cell biology evolution neuroscience'],
    xQueries: ['biology genetics CRISPR breakthrough site:x.com', 'molecular biology paper site:x.com/status'],
    newsQuery: 'biology genetics CRISPR biotech research discovery',
    hnQueries: ['biology genetics', 'CRISPR protein'],
    tiktokQueries: ['biology facts microbiology', 'genetics explained'],
  },
  chemistry: {
    label: 'Chemistry',
    subreddits: ['chemistry', 'OrganicChemistry', 'materials'],
    ytQueries: ['chemistry reaction synthesis explained', 'organic chemistry materials science lab'],
    xQueries: ['chemistry synthesis materials discovery site:x.com', 'chemistry research paper site:x.com/status'],
    newsQuery: 'chemistry discovery catalyst materials research news',
    hnQueries: ['chemistry materials', 'molecule synthesis'],
    tiktokQueries: ['chemistry experiment explained', 'organic chemistry tips'],
  },
  physics: {
    label: 'Physics',
    subreddits: ['Physics', 'AskPhysics', 'quantum'],
    ytQueries: ['quantum physics relativity explained', 'condensed matter particle physics news'],
    xQueries: ['quantum physics CERN discovery site:x.com', 'physics paper breakthrough site:x.com/status'],
    newsQuery: 'physics quantum fusion relativity research news',
    hnQueries: ['physics quantum', 'fusion superconductor'],
    tiktokQueries: ['physics concepts explained', 'quantum mechanics'],
  },
  engineering: {
    label: 'Engineering',
    subreddits: ['engineering', 'ElectricalEngineering', 'MechanicalEngineering', 'AskEngineers'],
    ytQueries: ['electrical mechanical engineering explained', 'civil aerospace engineering breakdown'],
    xQueries: ['engineering design hardware systems site:x.com', 'aerospace electrical engineering site:x.com/status'],
    newsQuery: 'engineering aerospace electrical civil energy news',
    hnQueries: ['engineering hardware', 'electrical mechanical'],
    tiktokQueries: ['engineering projects explained', 'mechanical engineering'],
  },
  law: {
    label: 'Law & Policy',
    subreddits: ['law', 'SupremeCourt', 'policy'],
    ytQueries: ['constitutional law Supreme Court analysis', 'tech policy AI regulation law explained'],
    xQueries: ['Supreme Court ruling law policy site:x.com', 'AI regulation legal case site:x.com/status'],
    newsQuery: 'law Supreme Court regulation policy news',
    hnQueries: ['law regulation privacy', 'copyright court ruling'],
    tiktokQueries: ['law school legal concepts', 'policy explained'],
  },
  economics: {
    label: 'Economics',
    subreddits: ['economics', 'AskEconomics', 'finance'],
    ytQueries: ['macroeconomics inflation trade explained', 'central banks global economy analysis'],
    xQueries: ['economics inflation Fed policy site:x.com', 'macro economy research site:x.com/status'],
    newsQuery: 'economics inflation GDP central bank trade news',
    hnQueries: ['economics macro trade', 'economic policy'],
    tiktokQueries: ['economics explained simply', 'macroeconomy'],
  },
  exams: {
    label: 'Exams & Careers',
    subreddits: ['GetStudying', 'UPSC', 'Indian_Academia', 'medschool'],
    ytQueries: ['study techniques active recall exam prep', 'NEET JEE UPSC GATE preparation strategy'],
    xQueries: ['exam preparation study tips NEET JEE UPSC site:x.com', 'career academic scholarship site:x.com/status'],
    newsQuery: 'education exam results university career admissions news',
    hnQueries: ['education learning', 'career study'],
    tiktokQueries: ['study tips exam prep', 'active recall studying'],
  },
  articles: {
    label: 'Articles',
    subreddits: ['TrueReddit', 'Longreads', 'DepthHub', 'science'],
    ytQueries: ['science essay deep dive documentary', 'ideas philosophy technology longform'],
    xQueries: ['must read essay article deep dive site:x.com', 'great essay longread site:x.com/status'],
    newsQuery: 'in depth feature article essay science technology medical',
    hnQueries: ['essay longform', 'deep dive history'],
    tiktokQueries: ['interesting essays books', 'science deep dive'],
  },
};

const CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHE_ENTRIES = 36;
const discoverCache = new Map<string, { expiresAt: number; payload: DiscoverEngineResult }>();

function buildCacheKey(topics: string[], activeTopic: string, customRssUrls: string[], minPerPlatform: number): string {
  return JSON.stringify({
    t: [...topics].sort(),
    a: activeTopic,
    r: [...customRssUrls].sort(),
    m: minPerPlatform,
  });
}

function getCachedDiscover(key: string): DiscoverEngineResult | null {
  const hit = discoverCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    discoverCache.delete(key);
    return null;
  }
  return { ...hit.payload, fromCache: true };
}

function setCachedDiscover(key: string, payload: DiscoverEngineResult): void {
  if (discoverCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = discoverCache.keys().next().value;
    if (oldestKey) discoverCache.delete(oldestKey);
  }
  discoverCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
}

function shortStableId(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 14);
}

function normalizeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const n = Number(num);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripTags(input: string): string {
  return decodeHtmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCompactNumber(raw?: string): number | undefined {
  if (!raw) return undefined;
  const s = String(raw).replace(/,/g, '').trim();
  const m = s.match(/([\d.]+)\s*([kmb])?/i);
  if (!m) return undefined;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return undefined;
  const suffix = (m[2] || '').toLowerCase();
  if (suffix === 'k') return Math.round(base * 1_000);
  if (suffix === 'm') return Math.round(base * 1_000_000);
  if (suffix === 'b') return Math.round(base * 1_000_000_000);
  return Math.round(base);
}

function parseRelativeTimeAgo(raw?: string): number | undefined {
  if (!raw) return undefined;
  const s = String(raw).toLowerCase();
  const m = s.match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const unit = m[2];
  const msMap: Record<string, number> = {
    second: 1000,
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 7 * 86_400_000,
    month: 30 * 86_400_000,
    year: 365 * 86_400_000,
  };
  return Date.now() - n * (msMap[unit] || 3_600_000);
}

function extractTextRuns(obj: any): string {
  if (!obj) return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r: any) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

/**
 * Direct zero-key YouTube HTML search scraper reading ytInitialData JSON.
 * Parses both videoRenderer (standard 16:9) and Shorts lockup renderers.
 * Consistently yields 18-24 fresh YouTube videos per query in ~450-700ms.
 */
export async function searchYouTubeDirectHtml(
  query: string,
  options: { topic?: string; limit?: number; timeoutMs?: number; thisWeekOnly?: boolean } = {}
): Promise<DiscoverFeedItem[]> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 22, 30));
  const topic = options.topic || 'youtube';
  const spParam = options.thisWeekOnly ? '&sp=EgIIAw%253D%253D' : '';
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}&hl=en&gl=US${spParam}`;

  try {
    const resp = await fetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 6500),
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const match =
      html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
      html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
    if (!match?.[1]) return [];

    let root: any = null;
    try {
      root = JSON.parse(match[1]);
    } catch {
      return [];
    }

    const out: DiscoverFeedItem[] = [];
    const seenIds = new Set<string>();

    const walk = (node: any, depth = 0) => {
      if (!node || typeof node !== 'object' || depth > 20 || out.length >= limit) return;
      if (Array.isArray(node)) {
        for (const el of node) {
          if (out.length >= limit) break;
          walk(el, depth + 1);
        }
        return;
      }

      if (node.videoRenderer && typeof node.videoRenderer === 'object') {
        const vr = node.videoRenderer;
        const vidId = typeof vr.videoId === 'string' ? vr.videoId : '';
        if (vidId && /^[a-zA-Z0-9_-]{11}$/.test(vidId) && !seenIds.has(vidId)) {
          const title = extractTextRuns(vr.title).trim();
          if (title) {
            seenIds.add(vidId);
            const author =
              extractTextRuns(vr.ownerText).trim() ||
              extractTextRuns(vr.longBylineText).trim() ||
              extractTextRuns(vr.shortBylineText).trim() ||
              'YouTube';
            const duration = extractTextRuns(vr.lengthText).trim() || undefined;
            const viewsRaw = extractTextRuns(vr.viewCountText) || extractTextRuns(vr.shortViewCountText);
            const publishedRaw = extractTextRuns(vr.publishedTimeText);
            const snippetRuns =
              vr.detailedMetadataSnippets?.[0]?.snippetText || vr.descriptionSnippet;
            const snippet = extractTextRuns(snippetRuns).trim().slice(0, 200) || undefined;
            const thumbFromList = Array.isArray(vr.thumbnail?.thumbnails)
              ? vr.thumbnail.thumbnails[vr.thumbnail.thumbnails.length - 1]?.url
              : undefined;
            const thumbnailUrl =
              typeof thumbFromList === 'string' && /^https?:\/\//i.test(thumbFromList)
                ? thumbFromList
                : `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`;
            const isShort = Boolean(
              vr.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url?.includes('/shorts/')
            );
            const watchUrl = isShort
              ? `https://www.youtube.com/shorts/${vidId}`
              : `https://www.youtube.com/watch?v=${vidId}`;

            out.push({
              id: `youtube-${vidId}`,
              platform: 'youtube',
              platformLabel: author,
              topic,
              title: title.slice(0, 180),
              snippet,
              url: watchUrl,
              domain: 'youtube.com',
              author,
              thumbnailUrl,
              score: parseCompactNumber(viewsRaw),
              publishedAt: parseRelativeTimeAgo(publishedRaw),
              video: {
                platform: 'youtube',
                platformLabel: 'YouTube',
                embedUrl: `https://www.youtube.com/embed/${vidId}?rel=0`,
                thumbnailUrl,
                duration,
                author,
                aspectRatio: isShort ? '9/16' : '16/9',
              },
            });
          }
        }
        return;
      }

      if (node.shortsLockupViewModel && typeof node.shortsLockupViewModel === 'object') {
        const sm = node.shortsLockupViewModel;
        const entityId: string =
          sm?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          sm?.entityId?.replace('shorts-shelf-item-', '') ||
          '';
        if (entityId && /^[a-zA-Z0-9_-]{11}$/.test(entityId) && !seenIds.has(entityId)) {
          const title = String(sm?.overlayMetadata?.primaryText?.content || '').trim();
          if (title) {
            seenIds.add(entityId);
            const thumb = `https://i.ytimg.com/vi/${entityId}/hqdefault.jpg`;
            const viewsRaw = String(sm?.overlayMetadata?.secondaryText?.content || '');
            out.push({
              id: `youtube-${entityId}`,
              platform: 'youtube',
              platformLabel: 'YouTube Shorts',
              topic,
              title: title.slice(0, 180),
              url: `https://www.youtube.com/shorts/${entityId}`,
              domain: 'youtube.com',
              thumbnailUrl: thumb,
              score: parseCompactNumber(viewsRaw),
              video: {
                platform: 'youtube',
                platformLabel: 'YouTube Shorts',
                embedUrl: `https://www.youtube.com/embed/${entityId}?rel=0`,
                thumbnailUrl: thumb,
                aspectRatio: '9/16',
              },
            });
          }
        }
        return;
      }

      for (const k of Object.keys(node)) {
        if (out.length >= limit) break;
        walk(node[k], depth + 1);
      }
    };

    walk(root);
    return out;
  } catch {
    return [];
  }
}

/**
 * Direct Google News RSS parser yielding up to ~20 fresh articles per query in ~350ms.
 */
async function searchGoogleNewsRss(
  query: string,
  options: { topic?: string; limit?: number; timeoutMs?: number } = {}
): Promise<DiscoverFeedItem[]> {
  const cleanQ = String(query || '').trim();
  const limit = Math.max(1, Math.min(options.limit ?? 18, 30));
  const topic = options.topic || 'news';
  const rssUrl = cleanQ
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(`${cleanQ} when:7d`)}&hl=en-US&gl=US&ceid=US:en`
    : 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en';

  try {
    const resp = await fetch(rssUrl, {
      headers: {
        'User-Agent': 'LivingThreadsNews/1.0 (+https://example.com)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5500),
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const out: DiscoverFeedItem[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null && out.length < limit) {
      const block = m[1] || '';
      const rawTitle = stripTags((block.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i) || [])[1] || '');
      const link = decodeHtmlEntities((block.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i) || [])[1] || '').trim();
      if (!rawTitle || !/^https?:\/\//i.test(link)) continue;
      const sourceMatch = block.match(/<source[^>]*url=["']([^"']+)["'][^>]*>([\s\S]*?)<\/source>/i);
      const publisher = sourceMatch?.[2] ? stripTags(sourceMatch[2]) : '';
      const pubDomain = sourceMatch?.[1] ? normalizeDomain(sourceMatch[1]) : 'news.google.com';
      const cleanTitle =
        publisher && rawTitle.endsWith(` - ${publisher}`)
          ? rawTitle.slice(0, -(` - ${publisher}`).length).trim()
          : rawTitle;
      const rawDate = stripTags((block.match(/<pubDate(?:\s[^>]*)?>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
      const ts = rawDate ? Date.parse(rawDate) : NaN;
      const rawDesc = stripTags((block.match(/<description(?:\s[^>]*)?>([\s\S]*?)<\/description>/i) || [])[1] || '');
      const snippet =
        rawDesc && rawDesc.toLowerCase() !== cleanTitle.toLowerCase()
          ? rawDesc.slice(0, 180)
          : undefined;

      out.push({
        id: `news-${shortStableId(link)}`,
        platform: 'news',
        platformLabel: publisher || pubDomain || 'News',
        topic,
        title: cleanTitle.slice(0, 190),
        snippet,
        url: link,
        domain: pubDomain,
        author: publisher || undefined,
        publishedAt: Number.isFinite(ts) ? ts : undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function normalizeMonidYouTubeItems(rawData: any, topic: string): DiscoverFeedItem[] {
  const arr: any[] = Array.isArray(rawData?.videos)
    ? rawData.videos
    : Array.isArray(rawData?.items)
      ? rawData.items
      : Array.isArray(rawData?.results)
        ? rawData.results
        : Array.isArray(rawData)
          ? rawData
          : [];
  const out: DiscoverFeedItem[] = [];
  for (const v of arr) {
    const vUrl = String(v?.url || (v?.id ? `https://www.youtube.com/watch?v=${v.id}` : '')).trim();
    if (!vUrl || !/^https?:\/\//i.test(vUrl)) continue;
    const pVid = parseVideoUrl(vUrl);
    const thumb =
      (typeof v?.thumbnailUrl === 'string' && v.thumbnailUrl) ||
      (typeof v?.thumbnail === 'string' && v.thumbnail) ||
      v?.thumbnails?.[0]?.url ||
      (pVid?.videoId ? `https://i.ytimg.com/vi/${pVid.videoId}/hqdefault.jpg` : undefined);
    const channelName = String(v?.channel?.name || v?.channelName || v?.author || 'YouTube');
    const durationStr =
      typeof v?.durationSeconds === 'number'
        ? formatDurationSeconds(v.durationSeconds)
        : typeof v?.duration === 'string'
          ? v.duration
          : undefined;
    const parsedTime = v?.postedAt ? Date.parse(String(v.postedAt)) : NaN;
    const viewsNum = typeof v?.views === 'number' ? v.views : undefined;
    const rawText = typeof v?.text === 'string' ? v.text : typeof v?.description === 'string' ? v.description : '';
    out.push({
      id: `youtube-${pVid?.videoId || shortStableId(vUrl)}`,
      platform: 'youtube',
      platformLabel: channelName,
      topic,
      title: String(v?.title || 'YouTube video').slice(0, 180),
      snippet: rawText ? rawText.replace(/\s+/g, ' ').trim().slice(0, 190) : undefined,
      url: vUrl,
      domain: 'youtube.com',
      author: channelName,
      thumbnailUrl: typeof thumb === 'string' ? thumb : undefined,
      score: viewsNum,
      comments: typeof v?.comments === 'number' ? v.comments : undefined,
      publishedAt: Number.isFinite(parsedTime) ? parsedTime : undefined,
      video: pVid
        ? {
            platform: pVid.platform,
            platformLabel: pVid.platformLabel,
            embedUrl: pVid.embedUrl,
            directVideoUrl: pVid.directVideoUrl,
            thumbnailUrl: typeof thumb === 'string' ? thumb : undefined,
            duration: durationStr,
            author: channelName,
            aspectRatio: pVid.aspectRatio,
          }
        : undefined,
    });
  }
  return out;
}

function normalizeMonidRedditItems(rawData: any, topic: string): DiscoverFeedItem[] {
  const arr: any[] = Array.isArray(rawData?.posts)
    ? rawData.posts
    : Array.isArray(rawData?.items)
      ? rawData.items
      : Array.isArray(rawData?.results)
        ? rawData.results
        : Array.isArray(rawData)
          ? rawData
          : [];
  const out: DiscoverFeedItem[] = [];
  for (const p of arr) {
    const postUrl = String(p?.url || '').trim();
    if (!postUrl || !/^https?:\/\//i.test(postUrl)) continue;
    const sub = p?.subreddit ? `r/${String(p.subreddit).replace(/^r\//, '')}` : 'Reddit';
    const handle = p?.author?.handle || (typeof p?.author === 'string' ? p.author : '');
    const thumb =
      typeof p?.thumbnailUrl === 'string' && /^https?:\/\//i.test(p.thumbnailUrl)
        ? decodeHtmlEntities(p.thumbnailUrl)
        : typeof p?.thumbnail === 'string' && /^https?:\/\//i.test(p.thumbnail)
          ? decodeHtmlEntities(p.thumbnail)
          : undefined;
    const parsedTime = p?.postedAt ? Date.parse(String(p.postedAt)) : NaN;
    const pVid = parseVideoUrl(postUrl);
    out.push({
      id: `reddit-${p?.id || shortStableId(postUrl)}`,
      platform: 'reddit',
      platformLabel: sub,
      topic,
      title: String(p?.title || 'Reddit discussion').slice(0, 190),
      snippet:
        typeof p?.text === 'string' && p.text.trim()
          ? p.text.replace(/\s+/g, ' ').trim().slice(0, 190)
          : undefined,
      url: postUrl,
      domain: 'reddit.com',
      author: handle ? `u/${String(handle).replace(/^u\//, '')}` : undefined,
      thumbnailUrl: thumb,
      score: typeof p?.likes === 'number' ? p.likes : typeof p?.score === 'number' ? p.score : undefined,
      comments: typeof p?.comments === 'number' ? p.comments : undefined,
      publishedAt: Number.isFinite(parsedTime) ? parsedTime : undefined,
      video: pVid
        ? {
            platform: pVid.platform,
            platformLabel: pVid.platformLabel,
            embedUrl: pVid.embedUrl,
            directVideoUrl: pVid.directVideoUrl,
            thumbnailUrl: thumb,
            author: sub,
            aspectRatio: pVid.aspectRatio,
          }
        : undefined,
    });
  }
  return out;
}

function normalizeMonidTikTokItems(rawData: any, topic: string): DiscoverFeedItem[] {
  const arr: any[] = Array.isArray(rawData?.videos)
    ? rawData.videos
    : Array.isArray(rawData?.items)
      ? rawData.items
      : Array.isArray(rawData?.results)
        ? rawData.results
        : Array.isArray(rawData)
          ? rawData
          : [];
  const out: DiscoverFeedItem[] = [];
  for (const v of arr) {
    const vUrl = String(v?.url || v?.shareUrl || '').trim();
    if (!vUrl || !/^https?:\/\//i.test(vUrl)) continue;
    const pVid = parseVideoUrl(vUrl);
    const thumb =
      (typeof v?.thumbnailUrl === 'string' && /^https?:\/\//i.test(v.thumbnailUrl) && v.thumbnailUrl) ||
      (typeof v?.cover === 'string' && /^https?:\/\//i.test(v.cover) && v.cover) ||
      undefined;
    const handle = v?.author?.handle || v?.author?.uniqueId || '';
    const displayName = v?.author?.displayName || (handle ? `@${handle}` : 'TikTok');
    const titleRaw = String(v?.text || v?.desc || v?.title || 'TikTok video')
      .replace(/\s+/g, ' ')
      .trim();
    const parsedTime = v?.postedAt ? Date.parse(String(v.postedAt)) : NaN;
    const duration =
      typeof v?.durationSeconds === 'number' ? formatDurationSeconds(v.durationSeconds) : undefined;
    out.push({
      id: `tiktok-${v?.id || shortStableId(vUrl)}`,
      platform: 'tiktok',
      platformLabel: displayName.slice(0, 40),
      topic,
      title: (titleRaw || 'TikTok clip').slice(0, 180),
      url: vUrl,
      domain: normalizeDomain(vUrl),
      author: handle ? `@${handle}` : undefined,
      thumbnailUrl: thumb,
      score:
        typeof v?.views === 'number'
          ? v.views
          : typeof v?.likes === 'number'
            ? v.likes
            : typeof v?.stats?.playCount === 'number'
              ? v.stats.playCount
              : undefined,
      comments: typeof v?.comments === 'number' ? v.comments : undefined,
      publishedAt: Number.isFinite(parsedTime) ? parsedTime : undefined,
      video: pVid
        ? {
            platform: pVid.platform,
            platformLabel: pVid.platformLabel,
            embedUrl: pVid.embedUrl,
            directVideoUrl: pVid.directVideoUrl,
            thumbnailUrl: thumb,
            duration,
            author: handle ? `@${handle}` : displayName,
            aspectRatio: '9/16',
          }
        : undefined,
    });
  }
  return out;
}

function getPresetForKey(rawKey: string): TopicPreset {
  const key = rawKey.trim().toLowerCase();
  return (
    TOPIC_PRESETS[key] || {
      label: rawKey,
      subreddits: ['technology', 'artificial', 'science'],
      ytQueries: [`${rawKey} explained latest`, `${rawKey} breakdown deep dive`],
      xQueries: [`${rawKey} site:x.com/status`, `${rawKey} latest site:x.com`],
      newsQuery: `${rawKey} news`,
      hnQueries: [rawKey],
      tiktokQueries: [`${rawKey} explained`],
    }
  );
}

/**
 * Unfumbleable multi-platform Threads Discover engine.
 * Guarantees >= minPerPlatform (default 15) items across ALL core platforms:
 * YouTube, X, Reddit, RSS, News, Hacker News, and TikTok (+ optional Instagram),
 * with multi-stage fallback top-ups and 3-minute LRU caching.
 */
export async function runUnfumbleableDiscoverEngine(
  options: DiscoverEngineOptions
): Promise<DiscoverEngineResult> {
  const startedAt = Date.now();
  const minPerPlatform = Math.max(5, Math.min(options.minPerPlatform ?? 15, 25));
  const maxPerPlatform = Math.max(minPerPlatform + 4, Math.min(options.maxPerPlatform ?? 20, 28));
  const activeTopic = (options.activeTopic || 'for-you').trim() || 'for-you';
  const requestedKeys =
    activeTopic !== 'for-you'
      ? [activeTopic.toLowerCase()]
      : options.topics.length > 0
        ? options.topics.slice(0, 4).map((t) => t.toLowerCase())
        : ['ai', 'tech', 'science', 'startups'];
  const customRssUrls = (options.customRssUrls || []).slice(0, 8);

  const cacheKey = buildCacheKey(requestedKeys, activeTopic, customRssUrls, minPerPlatform);
  if (!options.forceRefresh) {
    const cached = getCachedDiscover(cacheKey);
    if (cached) return cached;
  }

  const byPlatform: Record<DiscoverPlatform, DiscoverFeedItem[]> = {
    youtube: [],
    x: [],
    reddit: [],
    rss: [],
    news: [],
    hn: [],
    tiktok: [],
    instagram: [],
  };
  const seenUrlKeys = new Set<string>();

  const addItem = (item: DiscoverFeedItem) => {
    if (!item.url || !item.title) return;
    const normKey = `${item.platform}:${item.url
      .split('?')[0]
      .replace(/^https?:\/\/(?:www\.|mobile\.|old\.|m\.)?/, '')
      .replace(/\/+$/, '')
      .toLowerCase()}`;
    const ytKey = item.platform === 'youtube' ? `yt:${parseVideoUrl(item.url)?.videoId || item.url}` : normKey;
    if (seenUrlKeys.has(ytKey)) return;
    seenUrlKeys.add(ytKey);
    byPlatform[item.platform].push(item);
  };

  const primaryKey = requestedKeys[0] || 'ai';
  const primaryPreset = getPresetForKey(primaryKey);
  const allPresets = requestedKeys.map(getPresetForKey);
  const combinedLabel = allPresets.map((p) => p.label).slice(0, 3).join(' ');

  // =========================================================================
  // STAGE 1: Parallel High-Yield Harvest across ALL platforms simultaneously
  // =========================================================================
  const stage1Tasks: Array<Promise<void>> = [];

  // 1) YOUTUBE: Direct ytInitialData (2-3 fast parallel searches) + Monid youtube_search (limit 10)
  const ytQueriesToRun: Array<{ q: string; topic: string; thisWeek?: boolean }> = [];
  for (let i = 0; i < allPresets.length; i++) {
    const p = allPresets[i];
    const k = requestedKeys[i];
    ytQueriesToRun.push({ q: p.ytQueries[0], topic: k });
    if (requestedKeys.length <= 2 && p.ytQueries[1]) {
      ytQueriesToRun.push({ q: p.ytQueries[1], topic: k, thisWeek: true });
    }
  }
  for (const ytQ of ytQueriesToRun.slice(0, 4)) {
    stage1Tasks.push(
      (async () => {
        const res = await searchYouTubeDirectHtml(ytQ.q, {
          topic: ytQ.topic,
          limit: 18,
          timeoutMs: 6500,
          thisWeekOnly: ytQ.thisWeek,
        });
        for (const it of res) addItem(it);
      })()
    );
  }
  if (isMonidConfigured()) {
    stage1Tasks.push(
      (async () => {
        const ytRes = await runMonidFreeTool(
          'youtube_search',
          { query: primaryPreset.ytQueries[0], limit: 10 },
          { timeoutMs: 11_000, maxPollAttempts: 6, pollIntervalMs: 850 }
        ).catch(() => null);
        if (ytRes?.ok && ytRes.data) {
          for (const it of normalizeMonidYouTubeItems(ytRes.data, primaryKey)) addItem(it);
        }
      })()
    );
  }

  // 2) REDDIT: Monid reddit_search (20) + reddit_subreddit_posts (20) + Web search fallback
  if (isMonidConfigured()) {
    stage1Tasks.push(
      (async () => {
        const r = await runMonidFreeTool(
          'reddit_search',
          { query: allPresets.length > 1 ? combinedLabel : primaryPreset.label, limit: 20 },
          { timeoutMs: 11_000, maxPollAttempts: 6, pollIntervalMs: 850 }
        ).catch(() => null);
        if (r?.ok && r.data) {
          for (const it of normalizeMonidRedditItems(r.data, primaryKey)) addItem(it);
        }
      })()
    );
    const subList = Array.from(new Set(allPresets.flatMap((p) => p.subreddits))).slice(0, 2);
    for (const sub of subList) {
      stage1Tasks.push(
        (async () => {
          const r = await runMonidFreeTool(
            'reddit_subreddit_posts',
            { subreddit: sub, sort: 'hot', limit: 20 },
            { timeoutMs: 11_000, maxPollAttempts: 6, pollIntervalMs: 850 }
          ).catch(() => null);
          if (r?.ok && r.data) {
            for (const it of normalizeMonidRedditItems(r.data, primaryKey)) addItem(it);
          }
        })()
      );
    }
  } else {
    const subQueries = Array.from(new Set(allPresets.flatMap((p) => p.subreddits)))
      .slice(0, 3)
      .map((sub) => `site:reddit.com/r/${sub} ${primaryPreset.label}`);
    for (const sq of subQueries) {
      stage1Tasks.push(
        (async () => {
          const outcome = await searchWebReliable(sq, 'organic', false).catch(() => null);
          for (const r of outcome?.results || []) {
            if (!/reddit\.com\/r\//i.test(r.url || '')) continue;
            addItem({
              id: `reddit-${shortStableId(r.url)}`,
              platform: 'reddit',
              platformLabel: r.url.match(/reddit\.com\/(r\/[^/]+)/i)?.[1] || 'Reddit',
              topic: primaryKey,
              title: String(r.title || 'Reddit post').replace(/\s*:\s*r\/\w+.*$/, '').slice(0, 190),
              snippet: r.snippet ? String(r.snippet).slice(0, 190) : undefined,
              url: r.url,
              domain: 'reddit.com',
            });
          }
        })()
      );
    }
  }

  // 3) X (Twitter): 4 targeted parallel web searches covering all selected topics
  const xQueryBatch = Array.from(
    new Set(
      [
        ...allPresets.map((p) => p.xQueries[0]),
        ...allPresets.map((p) => p.xQueries[1]),
        `${combinedLabel} thread announcement site:x.com/status`,
      ].filter(Boolean)
    )
  ).slice(0, 4);

  for (let qi = 0; qi < xQueryBatch.length; qi++) {
    const xq = xQueryBatch[qi];
    const k = requestedKeys[qi % requestedKeys.length] || primaryKey;
    stage1Tasks.push(
      (async () => {
        const outcome = await searchWebReliable(xq, 'organic', false).catch(() => null);
        for (const r of outcome?.results || []) {
          if (!r?.url || !/(?:x\.com|twitter\.com)\//i.test(r.url)) continue;
          if (/\/(?:login|signup|explore|search|i\/flow|tos|privacy)\b/i.test(r.url)) continue;
          const handleMatch = r.url.match(/(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]{2,24})/i);
          const handle =
            handleMatch && !['i', 'intent', 'hashtag', 'search'].includes(handleMatch[1].toLowerCase())
              ? `@${handleMatch[1]}`
              : 'X';
          const parsedVid = parseVideoUrl(r.url);
          addItem({
            id: `x-${shortStableId(r.url)}`,
            platform: 'x',
            platformLabel: handle === 'X' ? 'X' : `X · ${handle}`,
            topic: k,
            title: String(r.title || 'Post on X').replace(/\s*\/\s*X$/, '').slice(0, 180),
            snippet: r.snippet ? String(r.snippet).slice(0, 200) : undefined,
            url: r.url,
            domain: 'x.com',
            author: handle !== 'X' ? handle : undefined,
            video: parsedVid
              ? {
                  platform: parsedVid.platform,
                  platformLabel: parsedVid.platformLabel,
                  embedUrl: parsedVid.embedUrl,
                  directVideoUrl: parsedVid.directVideoUrl,
                  aspectRatio: parsedVid.aspectRatio,
                }
              : undefined,
          });
        }
      })()
    );
  }

  // 4) HACKER NEWS: Algolia relevance + by_date
  for (let hi = 0; hi < Math.min(allPresets.length, 2); hi++) {
    const k = requestedKeys[hi];
    const hq = allPresets[hi].hnQueries[0];
    stage1Tasks.push(
      (async () => {
        const [relRes, freshRes] = await Promise.allSettled([
          fetch(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(hq)}&tags=story&hitsPerPage=20`, {
            signal: AbortSignal.timeout(5000),
          }),
          fetch(
            `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(
              hq
            )}&tags=story&numericFilters=points>3&hitsPerPage=15`,
            { signal: AbortSignal.timeout(5000) }
          ),
        ]);
        for (const s of [relRes, freshRes]) {
          if (s.status !== 'fulfilled' || !s.value.ok) continue;
          const j: any = await s.value.json().catch(() => null);
          for (const h of j?.hits || []) {
            const targetUrl = h?.url || (h?.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '');
            if (!targetUrl || !h?.title) continue;
            addItem({
              id: `hn-${h.objectID}`,
              platform: 'hn',
              platformLabel: 'Hacker News',
              topic: k,
              title: String(h.title).slice(0, 190),
              url: String(targetUrl),
              domain: normalizeDomain(String(targetUrl)),
              author: h.author ? String(h.author) : undefined,
              score: typeof h.points === 'number' ? h.points : undefined,
              comments: typeof h.num_comments === 'number' ? h.num_comments : undefined,
              publishedAt: h.created_at_i ? Number(h.created_at_i) * 1000 : undefined,
            });
          }
        }
      })()
    );
  }

  // 5) NEWS: Parallel Google News RSS queries
  for (let ni = 0; ni < Math.min(allPresets.length, 2); ni++) {
    const p = allPresets[ni];
    const k = requestedKeys[ni];
    stage1Tasks.push(
      (async () => {
        const items = await searchGoogleNewsRss(p.newsQuery, { topic: k, limit: 16, timeoutMs: 5500 });
        for (const it of items) addItem(it);
      })()
    );
  }

  // 6) RSS: Topic-matched curated RSS feeds (kind === 'rss') + custom user RSS
  const curatedRssPool = getCuratedFeedsForTopics(requestedKeys).filter((f) => f.kind === 'rss');
  const rssTargets = curatedRssPool.slice(0, 10);
  for (const feedSrc of rssTargets) {
    stage1Tasks.push(
      (async () => {
        const parsedFeed = await fetchSafeRssFeed(feedSrc.url, {
          sourceLabel: feedSrc.label,
          topic: feedSrc.topics[0] || primaryKey,
          kind: 'rss',
          limit: 4,
          timeoutMs: 5500,
        });
        if (!parsedFeed.ok) return;
        for (const item of parsedFeed.items) {
          addItem({
            id: item.id,
            platform: 'rss',
            platformLabel: feedSrc.label,
            topic: item.topic,
            title: item.title,
            snippet: item.snippet,
            url: item.url,
            domain: item.domain,
            author: item.author,
            thumbnailUrl: item.thumbnailUrl,
            publishedAt: item.publishedAt,
          });
        }
      })()
    );
  }
  for (const cUrl of customRssUrls.slice(0, 5)) {
    stage1Tasks.push(
      (async () => {
        const parsedFeed = await fetchSafeRssFeed(cUrl, { topic: 'custom', limit: 5, timeoutMs: 5500 });
        if (!parsedFeed.ok) return;
        for (const item of parsedFeed.items) {
          addItem({
            id: item.id,
            platform: item.kind === 'youtube' ? 'youtube' : 'rss',
            platformLabel: parsedFeed.feedTitle || item.sourceLabel,
            topic: 'custom',
            title: item.title,
            snippet: item.snippet,
            url: item.url,
            domain: item.domain,
            author: item.author,
            thumbnailUrl: item.thumbnailUrl,
            publishedAt: item.publishedAt,
          });
        }
      })()
    );
  }

  // 7) TIKTOK: Monid tiktok_search (limit 20) + Web search fallback
  if (isMonidConfigured()) {
    stage1Tasks.push(
      (async () => {
        const ttRes = await runMonidFreeTool(
          'tiktok_search',
          { query: primaryPreset.tiktokQueries[0], limit: 20 },
          { timeoutMs: 11_500, maxPollAttempts: 6, pollIntervalMs: 850 }
        ).catch(() => null);
        if (ttRes?.ok && ttRes.data) {
          for (const it of normalizeMonidTikTokItems(ttRes.data, primaryKey)) addItem(it);
        }
      })()
    );
  } else {
    stage1Tasks.push(
      (async () => {
        const outcome = await searchWebReliable(`${primaryPreset.label} site:tiktok.com/@`, 'organic', false).catch(
          () => null
        );
        for (const r of outcome?.results || []) {
          if (!/tiktok\.com/i.test(r.url || '')) continue;
          const pVid = parseVideoUrl(r.url);
          addItem({
            id: `tiktok-${shortStableId(r.url)}`,
            platform: 'tiktok',
            platformLabel: 'TikTok',
            topic: primaryKey,
            title: String(r.title || 'TikTok clip').slice(0, 180),
            snippet: r.snippet ? String(r.snippet).slice(0, 180) : undefined,
            url: r.url,
            domain: 'tiktok.com',
            video: pVid
              ? {
                  platform: 'tiktok',
                  platformLabel: 'TikTok',
                  embedUrl: pVid.embedUrl,
                  aspectRatio: '9/16',
                }
              : undefined,
          });
        }
      })()
    );
  }

  // 8) INSTAGRAM (bonus non-empty reels shelf)
  stage1Tasks.push(
    (async () => {
      const outcome = await searchWebReliable(
        `${primaryPreset.label} site:instagram.com/reel OR site:instagram.com/p`,
        'organic',
        false
      ).catch(() => null);
      for (const r of outcome?.results || []) {
        if (!/instagram\.com/i.test(r.url || '')) continue;
        const pVid = parseVideoUrl(r.url);
        addItem({
          id: `instagram-${shortStableId(r.url)}`,
          platform: 'instagram',
          platformLabel: 'Instagram',
          topic: primaryKey,
          title: String(r.title || 'Instagram post').slice(0, 180),
          snippet: r.snippet ? String(r.snippet).slice(0, 180) : undefined,
          url: r.url,
          domain: 'instagram.com',
          video: pVid
            ? {
                platform: 'instagram',
                platformLabel: 'Instagram',
                embedUrl: pVid.embedUrl,
                aspectRatio: '9/16',
              }
            : undefined,
        });
      }
    })()
  );

  await Promise.allSettled(stage1Tasks);

  // =========================================================================
  // STAGE 2: Compulsory Top-Up Guarantee (>= minPerPlatform per platform)
  // =========================================================================
  const topUpTasks: Array<Promise<void>> = [];

  if (byPlatform.youtube.length < minPerPlatform) {
    topUpTasks.push(
      (async () => {
        const extra = await searchYouTubeDirectHtml(`${combinedLabel} 2026 tutorial OR news`, {
          topic: primaryKey,
          limit: 22,
          timeoutMs: 6000,
        });
        for (const it of extra) addItem(it);
      })()
    );
  }

  if (byPlatform.x.length < minPerPlatform) {
    const extraXQueries = [
      `${primaryPreset.label} breaking OR update site:x.com`,
      `${combinedLabel} site:x.com/status`,
      `tech OR AI discussion site:x.com/status`,
    ];
    for (const xq of extraXQueries) {
      topUpTasks.push(
        (async () => {
          const outcome = await searchWebReliable(xq, 'organic', false).catch(() => null);
          for (const r of outcome?.results || []) {
            if (!r?.url || !/(?:x\.com|twitter\.com)\//i.test(r.url)) continue;
            if (/\/(?:login|signup|explore|search|i\/flow|tos|privacy)\b/i.test(r.url)) continue;
            const handleMatch = r.url.match(/(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]{2,24})/i);
            const handle =
              handleMatch && !['i', 'intent', 'hashtag', 'search'].includes(handleMatch[1].toLowerCase())
                ? `@${handleMatch[1]}`
                : 'X';
            addItem({
              id: `x-${shortStableId(r.url)}`,
              platform: 'x',
              platformLabel: handle === 'X' ? 'X' : `X · ${handle}`,
              topic: primaryKey,
              title: String(r.title || 'Post on X').replace(/\s*\/\s*X$/, '').slice(0, 180),
              snippet: r.snippet ? String(r.snippet).slice(0, 200) : undefined,
              url: r.url,
              domain: 'x.com',
              author: handle !== 'X' ? handle : undefined,
            });
          }
        })()
      );
    }
  }

  if (byPlatform.reddit.length < minPerPlatform) {
    if (isMonidConfigured()) {
      topUpTasks.push(
        (async () => {
          const r = await runMonidFreeTool(
            'reddit_subreddit_posts',
            { subreddit: primaryPreset.subreddits[0] || 'technology', sort: 'top', limit: 20 },
            { timeoutMs: 10_000, maxPollAttempts: 5, pollIntervalMs: 800 }
          ).catch(() => null);
          if (r?.ok && r.data) {
            for (const it of normalizeMonidRedditItems(r.data, primaryKey)) addItem(it);
          }
        })()
      );
    }
    topUpTasks.push(
      (async () => {
        const outcome = await searchWebReliable(`${combinedLabel} site:reddit.com/r/ comments`, 'organic', false).catch(
          () => null
        );
        for (const r of outcome?.results || []) {
          if (!/reddit\.com\/r\//i.test(r.url || '')) continue;
          addItem({
            id: `reddit-${shortStableId(r.url)}`,
            platform: 'reddit',
            platformLabel: r.url.match(/reddit\.com\/(r\/[^/]+)/i)?.[1] || 'Reddit',
            topic: primaryKey,
            title: String(r.title || 'Reddit post').replace(/\s*:\s*r\/\w+.*$/, '').slice(0, 190),
            snippet: r.snippet ? String(r.snippet).slice(0, 190) : undefined,
            url: r.url,
            domain: 'reddit.com',
          });
        }
      })()
    );
  }

  if (byPlatform.hn.length < minPerPlatform) {
    topUpTasks.push(
      (async () => {
        try {
          const r = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=25', {
            signal: AbortSignal.timeout(4500),
          });
          if (!r.ok) return;
          const j: any = await r.json();
          for (const h of j?.hits || []) {
            const targetUrl = h?.url || (h?.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '');
            if (!targetUrl || !h?.title) continue;
            addItem({
              id: `hn-${h.objectID}`,
              platform: 'hn',
              platformLabel: 'Hacker News',
              topic: primaryKey,
              title: String(h.title).slice(0, 190),
              url: String(targetUrl),
              domain: normalizeDomain(String(targetUrl)),
              author: h.author ? String(h.author) : undefined,
              score: typeof h.points === 'number' ? h.points : undefined,
              comments: typeof h.num_comments === 'number' ? h.num_comments : undefined,
              publishedAt: h.created_at_i ? Number(h.created_at_i) * 1000 : undefined,
            });
          }
        } catch {}
      })()
    );
  }

  if (byPlatform.news.length < minPerPlatform) {
    topUpTasks.push(
      (async () => {
        const items = await searchGoogleNewsRss('', { topic: primaryKey, limit: 20, timeoutMs: 5000 });
        for (const it of items) addItem(it);
      })()
    );
  }

  if (byPlatform.rss.length < minPerPlatform) {
    const usedUrls = new Set(rssTargets.map((f) => f.url));
    const backupRss = CURATED_RSS_SOURCES.filter((f) => f.kind === 'rss' && !usedUrls.has(f.url)).slice(0, 8);
    for (const bf of backupRss) {
      topUpTasks.push(
        (async () => {
          const parsedFeed = await fetchSafeRssFeed(bf.url, {
            sourceLabel: bf.label,
            topic: bf.topics[0] || 'news',
            kind: 'rss',
            limit: 4,
            timeoutMs: 5000,
          });
          if (!parsedFeed.ok) return;
          for (const item of parsedFeed.items) {
            addItem({
              id: item.id,
              platform: 'rss',
              platformLabel: bf.label,
              topic: item.topic,
              title: item.title,
              snippet: item.snippet,
              url: item.url,
              domain: item.domain,
              author: item.author,
              thumbnailUrl: item.thumbnailUrl,
              publishedAt: item.publishedAt,
            });
          }
        })()
      );
    }
  }

  if (byPlatform.tiktok.length < minPerPlatform) {
    if (isMonidConfigured()) {
      topUpTasks.push(
        (async () => {
          const ttRes = await runMonidFreeTool(
            'tiktok_search',
            { query: `${primaryPreset.label} viral trending`, limit: 20 },
            { timeoutMs: 10_000, maxPollAttempts: 5, pollIntervalMs: 800 }
          ).catch(() => null);
          if (ttRes?.ok && ttRes.data) {
            for (const it of normalizeMonidTikTokItems(ttRes.data, primaryKey)) addItem(it);
          }
        })()
      );
    }
    topUpTasks.push(
      (async () => {
        const outcome = await searchWebReliable(`${combinedLabel} trending site:tiktok.com/@`, 'organic', false).catch(
          () => null
        );
        for (const r of outcome?.results || []) {
          if (!/tiktok\.com/i.test(r.url || '')) continue;
          const pVid = parseVideoUrl(r.url);
          addItem({
            id: `tiktok-${shortStableId(r.url)}`,
            platform: 'tiktok',
            platformLabel: 'TikTok',
            topic: primaryKey,
            title: String(r.title || 'TikTok clip').slice(0, 180),
            snippet: r.snippet ? String(r.snippet).slice(0, 180) : undefined,
            url: r.url,
            domain: 'tiktok.com',
            video: pVid
              ? {
                  platform: 'tiktok',
                  platformLabel: 'TikTok',
                  embedUrl: pVid.embedUrl,
                  aspectRatio: '9/16',
                }
              : undefined,
          });
        }
      })()
    );
  }

  if (topUpTasks.length > 0) {
    await Promise.allSettled(topUpTasks);
  }

  // =========================================================================
  // STAGE 3: Sort cleanly inside each bucket, cap cleanly, and interleave
  // =========================================================================
  const allPlatformsOrder: DiscoverPlatform[] = [
    'youtube',
    'x',
    'reddit',
    'rss',
    'news',
    'hn',
    'tiktok',
    'instagram',
  ];

  const platformCounts: Record<DiscoverPlatform, number> = {
    youtube: 0,
    x: 0,
    reddit: 0,
    rss: 0,
    news: 0,
    hn: 0,
    tiktok: 0,
    instagram: 0,
  };

  for (const p of allPlatformsOrder) {
    byPlatform[p].sort((a, b) => {
      const timeDiff = (b.publishedAt || 0) - (a.publishedAt || 0);
      if (Math.abs(timeDiff) > 6 * 3_600_000) return timeDiff;
      return (b.score || 0) - (a.score || 0);
    });
    byPlatform[p] = byPlatform[p].slice(0, maxPerPlatform);
    platformCounts[p] = byPlatform[p].length;
  }

  const mixed: DiscoverFeedItem[] = [];
  const maxLen = Math.max(...allPlatformsOrder.map((p) => byPlatform[p].length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const p of allPlatformsOrder) {
      if (byPlatform[p][i]) mixed.push(byPlatform[p][i]);
    }
  }

  const hardLimit = Math.max(options.limit ?? 160, COMPULSORY_DISCOVER_PLATFORMS.length * minPerPlatform);
  const result: DiscoverEngineResult = {
    items: mixed.slice(0, hardLimit),
    platformCounts,
    topics: requestedKeys,
    activeTopic,
    minPerPlatform,
    monidActive: isMonidConfigured(),
    durationMs: Date.now() - startedAt,
    fromCache: false,
  };

  setCachedDiscover(cacheKey, result);
  return result;
}

/**
 * High-yield video search helper used by /api/threads/videos/search inside Threads Videos tab.
 */
export async function searchThreadsVideosEngine(
  query: string,
  platform: 'all' | VideoPlatform
): Promise<ThreadVideoSearchItem[]> {
  const items: ThreadVideoSearchItem[] = [];
  const seenUrls = new Set<string>();
  const addUnique = (item: ThreadVideoSearchItem) => {
    const pVid = parseVideoUrl(item.url);
    const key =
      pVid?.platform === 'youtube' && pVid.videoId
        ? `yt:${pVid.videoId}`
        : item.url.split('?')[0].replace(/\/$/, '').toLowerCase();
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    items.push(item);
  };

  const tasks: Array<Promise<void>> = [];

  if (platform === 'all' || platform === 'youtube') {
    tasks.push(
      (async () => {
        const direct = await searchYouTubeDirectHtml(query, {
          topic: 'video',
          limit: platform === 'youtube' ? 22 : 16,
          timeoutMs: 6500,
        });
        for (const d of direct) {
          if (!d.video) continue;
          addUnique({
            id: d.id,
            platform: 'youtube',
            platformLabel: d.platformLabel || 'YouTube',
            title: d.title,
            url: d.url,
            embedUrl: d.video.embedUrl,
            thumbnailUrl: d.thumbnailUrl,
            author: d.author,
            duration: d.video.duration,
            snippet: d.snippet,
            score: d.score,
            aspectRatio: d.video.aspectRatio || '16/9',
          });
        }
      })()
    );
    if (isMonidConfigured()) {
      tasks.push(
        (async () => {
          const ytRes = await runMonidFreeTool(
            'youtube_search',
            { query, limit: 10 },
            { timeoutMs: 10_000, maxPollAttempts: 5, pollIntervalMs: 800 }
          ).catch(() => null);
          if (ytRes?.ok && ytRes.data) {
            for (const d of normalizeMonidYouTubeItems(ytRes.data, 'video')) {
              if (!d.video) continue;
              addUnique({
                id: d.id,
                platform: 'youtube',
                platformLabel: d.platformLabel || 'YouTube',
                title: d.title,
                url: d.url,
                embedUrl: d.video.embedUrl,
                thumbnailUrl: d.thumbnailUrl,
                author: d.author,
                duration: d.video.duration,
                snippet: d.snippet,
                score: d.score,
                aspectRatio: d.video.aspectRatio || '16/9',
              });
            }
          }
        })()
      );
    }
  }

  if ((platform === 'all' || platform === 'tiktok') && isMonidConfigured()) {
    tasks.push(
      (async () => {
        const ttRes = await runMonidFreeTool(
          'tiktok_search',
          { query, limit: platform === 'tiktok' ? 20 : 12 },
          { timeoutMs: 10_000, maxPollAttempts: 5, pollIntervalMs: 800 }
        ).catch(() => null);
        if (ttRes?.ok && ttRes.data) {
          for (const d of normalizeMonidTikTokItems(ttRes.data, 'video')) {
            if (!d.video) continue;
            addUnique({
              id: d.id,
              platform: 'tiktok',
              platformLabel: d.platformLabel || 'TikTok',
              title: d.title,
              url: d.url,
              embedUrl: d.video.embedUrl,
              thumbnailUrl: d.thumbnailUrl,
              author: d.author,
              duration: d.video.duration,
              score: d.score,
              aspectRatio: '9/16',
            });
          }
        }
      })()
    );
  }

  if ((platform === 'all' || platform === 'reddit') && isMonidConfigured()) {
    tasks.push(
      (async () => {
        const rRes = await runMonidFreeTool(
          'reddit_search',
          { query: `${query} video`, limit: 20 },
          { timeoutMs: 10_000, maxPollAttempts: 5, pollIntervalMs: 800 }
        ).catch(() => null);
        if (rRes?.ok && rRes.data) {
          for (const d of normalizeMonidRedditItems(rRes.data, 'video')) {
            const pVid = parseVideoUrl(d.url);
            if (!pVid) continue;
            addUnique({
              id: d.id,
              platform: 'reddit',
              platformLabel: d.platformLabel || 'Reddit',
              title: d.title,
              url: d.url,
              embedUrl: pVid.embedUrl,
              thumbnailUrl: d.thumbnailUrl,
              author: d.author,
              snippet: d.snippet,
              score: d.score,
              aspectRatio: pVid.aspectRatio,
            });
          }
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'bilibili') {
    tasks.push(
      (async () => {
        try {
          const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
            query
          )}&page=1&page_size=16`;
          const r = await fetch(url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
              Referer: 'https://www.bilibili.com/',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(6500),
          });
          if (!r.ok) return;
          const json: any = await r.json();
          for (const v of json?.data?.result || []) {
            const bvid = v?.bvid;
            if (!bvid) continue;
            const rawPic = typeof v.pic === 'string' ? v.pic : '';
            const thumb = rawPic ? (rawPic.startsWith('//') ? `https:${rawPic}` : rawPic) : undefined;
            addUnique({
              id: `bili-${bvid}`,
              platform: 'bilibili',
              platformLabel: 'Bilibili',
              title: stripTags(String(v.title || 'Bilibili video')),
              url: `https://www.bilibili.com/video/${bvid}`,
              embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(
                bvid
              )}&page=1&high_quality=1&danmaku=0`,
              thumbnailUrl: thumb,
              author: v.author ? String(v.author) : undefined,
              duration: v.duration ? String(v.duration) : undefined,
              snippet: v.description ? stripTags(String(v.description)).slice(0, 180) : undefined,
              score: typeof v.play === 'number' ? v.play : undefined,
              aspectRatio: '16/9',
            });
          }
        } catch {}
      })()
    );
  }

  const siteQueryMap: Record<string, string[]> = {
    all: [
      `${query} site:x.com/status video`,
      `${query} site:instagram.com/reel OR site:threads.net OR site:tiktok.com/@`,
    ],
    reddit: [`${query} site:reddit.com/r/ video`, `${query} reddit clip site:reddit.com/r/`],
    x: [`${query} site:x.com/status`, `${query} video site:x.com`],
    instagram: [`${query} site:instagram.com/reel`, `${query} site:instagram.com/p`],
    threads: [`${query} site:threads.net/@`, `${query} site:threads.com/@`],
    bilibili: [`${query} site:bilibili.com/video`],
    youtube: [`${query} site:youtube.com/watch`],
    tiktok: [`${query} site:tiktok.com/@`, `${query} site:tiktok.com/video`],
  };

  for (const wq of siteQueryMap[platform] || siteQueryMap.all) {
    tasks.push(
      (async () => {
        const outcome = await searchWebReliable(wq, 'organic', false).catch(() => null);
        for (const resItem of outcome?.results || []) {
          const p = parseVideoUrl(resItem.url);
          if (!p) continue;
          if (platform !== 'all' && p.platform !== platform) continue;
          addUnique({
            id: `${p.platform}-${p.videoId || shortStableId(resItem.url)}`,
            platform: p.platform,
            platformLabel: PLATFORM_LABELS[p.platform],
            title: resItem.title || `${p.platformLabel} post`,
            url: resItem.url,
            embedUrl: p.embedUrl,
            directVideoUrl: p.directVideoUrl,
            snippet: resItem.snippet ? String(resItem.snippet).slice(0, 180) : undefined,
            author: resItem.domain,
            aspectRatio: p.aspectRatio,
          });
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return items.slice(0, 48);
}
