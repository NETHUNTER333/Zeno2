import { createHash } from 'node:crypto';
import { validateSafePublicUrl } from './config';

export interface CuratedRssSource {
  id: string;
  label: string;
  url: string;
  topics: string[];
  kind: 'rss' | 'youtube';
  isDefault?: boolean;
}

export interface ParsedFeedItem {
  id: string;
  sourceLabel: string;
  topic: string;
  kind: 'rss' | 'youtube';
  title: string;
  snippet?: string;
  url: string;
  domain: string;
  author?: string;
  thumbnailUrl?: string;
  publishedAt?: number;
  videoId?: string;
}

/**
 * Default built-in RSS/Atom feeds + curated open feeds inspired by plenaryapp/awesome-rss-feeds
 * and official YouTube Atom feeds. Zero API keys required.
 */
export const CURATED_RSS_SOURCES: ReadonlyArray<CuratedRssSource> = [
  // Default built-in news, tech, AI & science feeds (15)
  { id: 'the-hindu', label: 'The Hindu', url: 'https://www.thehindu.com/news/feeder/default.rss', topics: ['news', 'world', 'tech'], kind: 'rss', isDefault: true },
  { id: 'bbc-world', label: 'BBC News (World)', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', topics: ['news', 'world'], kind: 'rss', isDefault: true },
  { id: 'al-jazeera', label: 'Al Jazeera English', url: 'https://www.aljazeera.com/xml/rss/all.xml', topics: ['news', 'world'], kind: 'rss', isDefault: true },
  { id: 'nytimes', label: 'New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', topics: ['news', 'world', 'markets'], kind: 'rss', isDefault: true },
  { id: 'npr-news', label: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml', topics: ['news', 'world'], kind: 'rss', isDefault: true },
  { id: 'theverge', label: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', topics: ['tech', 'news', 'hardware', 'design'], kind: 'rss', isDefault: true },
  { id: 'ars', label: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', topics: ['tech', 'news', 'science', 'hardware'], kind: 'rss', isDefault: true },
  { id: 'wired', label: 'Wired', url: 'https://www.wired.com/feed/rss', topics: ['tech', 'news', 'ai', 'science'], kind: 'rss', isDefault: true },
  { id: 'openai-news', label: 'OpenAI News', url: 'https://openai.com/news/rss.xml', topics: ['ai', 'ml', 'tech'], kind: 'rss', isDefault: true },
  { id: 'hf-blog', label: 'Hugging Face Blog', url: 'https://huggingface.co/blog/feed.xml', topics: ['ai', 'ml'], kind: 'rss', isDefault: true },
  { id: 'marktechpost', label: 'MarkTechPost', url: 'https://www.marktechpost.com/feed/', topics: ['ai', 'ml', 'robotics'], kind: 'rss', isDefault: true },
  { id: 'arxiv-ai', label: 'arXiv cs.AI', url: 'https://rss.arxiv.org/rss/cs.AI', topics: ['ai', 'ml', 'science'], kind: 'rss', isDefault: true },
  { id: 'sciencedaily', label: 'ScienceDaily', url: 'https://www.sciencedaily.com/rss/all.xml', topics: ['science', 'health', 'space'], kind: 'rss', isDefault: true },
  { id: 'nature', label: 'Nature', url: 'https://www.nature.com/nature.rss', topics: ['science', 'health'], kind: 'rss', isDefault: true },
  { id: 'nasa', label: 'NASA Breaking News', url: 'https://www.nasa.gov/rss/dyn/breaking_news.rss', topics: ['space', 'science', 'news'], kind: 'rss', isDefault: true },
  // Medical & Clinical
  { id: 'medlineplus', label: 'MedlinePlus Health News', url: 'https://medlineplus.gov/feeds/news_en.xml', topics: ['medical', 'health', 'articles'], kind: 'rss', isDefault: true },
  { id: 'medicalnewstoday', label: 'Medical News Today', url: 'https://rss.medicalnewstoday.com/featurednews.xml', topics: ['medical', 'health', 'news'], kind: 'rss' },
  { id: 'who-news', label: 'WHO Global Health', url: 'https://www.who.int/rss-feeds/news-english.xml', topics: ['medical', 'health', 'world', 'news'], kind: 'rss' },
  { id: 'stat-news', label: 'STAT News', url: 'https://www.statnews.com/feed/', topics: ['medical', 'biology', 'health', 'articles'], kind: 'rss' },
  { id: 'bmj', label: 'The BMJ', url: 'https://www.bmj.com/rss/current.xml', topics: ['medical', 'articles'], kind: 'rss' },
  { id: 'sd-health', label: 'ScienceDaily Health & Medicine', url: 'https://www.sciencedaily.com/rss/health_medicine.xml', topics: ['medical', 'health', 'science'], kind: 'rss' },
  // Biology & Biotech
  { id: 'biorxiv', label: 'bioRxiv Preprints', url: 'https://connect.biorxiv.org/biorxiv_xml.php?subject=all', topics: ['biology', 'medical', 'science'], kind: 'rss' },
  { id: 'sd-biology', label: 'ScienceDaily Biology', url: 'https://www.sciencedaily.com/rss/plants_animals/biology.xml', topics: ['biology', 'science', 'articles'], kind: 'rss' },
  { id: 'nature-biotech', label: 'Nature Biotechnology', url: 'https://www.nature.com/nbt.rss', topics: ['biology', 'medical', 'science'], kind: 'rss' },
  // Chemistry
  { id: 'chemistryworld', label: 'Chemistry World', url: 'https://www.chemistryworld.com/rss', topics: ['chemistry', 'science', 'articles'], kind: 'rss' },
  { id: 'sd-chemistry', label: 'ScienceDaily Chemistry', url: 'https://www.sciencedaily.com/rss/matter_energy/chemistry.xml', topics: ['chemistry', 'science'], kind: 'rss' },
  // Physics
  { id: 'phys-physics', label: 'Phys.org Physics', url: 'https://phys.org/rss-feed/physics-news/', topics: ['physics', 'science', 'articles'], kind: 'rss' },
  { id: 'arxiv-physics', label: 'arXiv Physics', url: 'https://rss.arxiv.org/rss/physics.gen-ph', topics: ['physics', 'science'], kind: 'rss' },
  // Engineering & CS
  { id: 'ieee-spectrum', label: 'IEEE Spectrum', url: 'https://spectrum.ieee.org/feeds/feed.rss', topics: ['engineering', 'hardware', 'robotics', 'tech', 'articles'], kind: 'rss' },
  { id: 'engineering-com', label: 'Engineering.com', url: 'https://www.engineering.com/feed', topics: ['engineering', 'hardware', 'articles'], kind: 'rss' },
  { id: 'lobsters', label: 'Lobsters', url: 'https://lobste.rs/rss', topics: ['tech', 'engineering', 'articles'], kind: 'rss' },
  // Law & Policy
  { id: 'scotusblog', label: 'SCOTUSblog', url: 'https://www.scotusblog.com/feed/', topics: ['law', 'news', 'articles'], kind: 'rss' },
  { id: 'lawfare', label: 'Lawfare', url: 'https://www.lawfaremedia.org/feed', topics: ['law', 'world', 'articles'], kind: 'rss' },
  // Economics & Finance
  { id: 'npr-business', label: 'NPR Business & Economy', url: 'https://feeds.npr.org/1006/rss.xml', topics: ['economics', 'markets', 'news', 'articles'], kind: 'rss' },
  // Exams & Career
  { id: 'ie-education', label: 'Indian Express Education', url: 'https://indianexpress.com/section/education/feed/', topics: ['exams', 'news', 'articles'], kind: 'rss' },
  { id: 'hindu-education', label: 'The Hindu Education', url: 'https://www.thehindu.com/education/feeder/default.rss', topics: ['exams', 'news', 'articles'], kind: 'rss' },
  // Longform Articles
  { id: 'aeon', label: 'Aeon Essays', url: 'https://aeon.co/feed.rss', topics: ['articles', 'science', 'biology'], kind: 'rss' },
  { id: 'mit-tr', label: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/', topics: ['articles', 'ai', 'tech', 'medical', 'engineering'], kind: 'rss' },
  // Additional curated open feeds
  { id: 'arxiv-lg', label: 'arXiv cs.LG', url: 'https://rss.arxiv.org/rss/cs.LG', topics: ['ml', 'math'], kind: 'rss' },
  { id: 'phys-org', label: 'Phys.org', url: 'https://phys.org/rss-feed/', topics: ['science', 'space', 'hardware', 'physics'], kind: 'rss' },
  { id: 'quanta', label: 'Quanta Magazine', url: 'https://www.quantamagazine.org/feed/', topics: ['math', 'science', 'physics', 'articles'], kind: 'rss' },
  { id: 'techcrunch', label: 'TechCrunch', url: 'https://techcrunch.com/feed/', topics: ['tech', 'startups', 'ai'], kind: 'rss' },
  { id: 'hnrss', label: 'HN Frontpage RSS', url: 'https://hnrss.org/frontpage', topics: ['tech', 'startups', 'ai'], kind: 'rss' },
  { id: 'ieee-robotics', label: 'IEEE Spectrum Robotics', url: 'https://spectrum.ieee.org/feeds/topic/robotics.rss', topics: ['robotics', 'hardware', 'engineering'], kind: 'rss' },
  // YouTube official Atom feeds (open zero-key XML, playable embed!)
  { id: 'yt-2mp', label: 'Two Minute Papers', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCbfYPyITQ-7l4upoX8nvctg', topics: ['ai', 'ml', 'science'], kind: 'youtube' },
  { id: 'yt-3b1b', label: '3Blue1Brown', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCYO_jab_esuFRV4b17AJtAw', topics: ['math', 'ml', 'physics'], kind: 'youtube' },
  { id: 'yt-fireship', label: 'Fireship', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA', topics: ['tech', 'startups', 'engineering'], kind: 'youtube' },
  { id: 'yt-lex', label: 'Lex Fridman', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSHZKyawb77ixDdsGog4iWA', topics: ['ai', 'robotics', 'science'], kind: 'youtube' },
];

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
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
  return decodeXmlEntities(input)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(re);
  return m?.[1] ? decodeXmlEntities(m[1]).trim() : '';
}

function extractAttr(block: string, regex: RegExp): string {
  const m = block.match(regex);
  return m?.[1] ? decodeXmlEntities(m[1]).trim() : '';
}

function normalizeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function safeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function shortHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 14);
}

/**
 * Pure TypeScript parser for RSS 2.0 (<item>) and Atom 1.0 (<entry>) feeds, including YouTube Atom.
 */
export function parseRssOrAtomXml(
  xml: string,
  options: { sourceLabel: string; topic: string; kind?: 'rss' | 'youtube'; limit?: number }
): { feedTitle: string; items: ParsedFeedItem[] } {
  const limit = Math.max(1, Math.min(options.limit ?? 6, 25));
  const items: ParsedFeedItem[] = [];
  const rawFeedTitle = extractTag(xml.split(/<(?:item|entry)[\s>]/i)[0] || '', 'title');
  const feedTitle = stripTags(rawFeedTitle) || options.sourceLabel;

  const isAtom = /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1] || '';
    const title = stripTags(extractTag(block, 'title'));
    if (!title) continue;

    let rawLink = '';
    if (isAtom) {
      rawLink =
        extractAttr(block, /<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i) ||
        extractAttr(block, /<link[^>]+href=["']([^"']+)["']/i) ||
        extractTag(block, 'link');
    } else {
      rawLink = extractTag(block, 'link') || extractTag(block, 'guid');
    }

    const videoId = extractTag(block, 'yt:videoId') || undefined;
    if (!rawLink && videoId) {
      rawLink = `https://www.youtube.com/watch?v=${videoId}`;
    }

    const url = safeHttpUrl(rawLink);
    if (!url) continue;

    const rawSummary =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'media:description') ||
      extractTag(block, 'content:encoded') ||
      extractTag(block, 'content');
    const snippet = stripTags(rawSummary).slice(0, 220) || undefined;

    const author =
      stripTags(extractTag(block, 'dc:creator')) ||
      stripTags(extractTag(extractTag(block, 'author'), 'name')) ||
      stripTags(extractTag(block, 'author')) ||
      undefined;

    const rawThumb =
      extractAttr(block, /<media:thumbnail[^>]+url=["']([^"']+)["']/i) ||
      extractAttr(block, /<media:content[^>]+url=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i) ||
      extractAttr(block, /<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["']([^"']+)["']/i) ||
      (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
    const thumbnailUrl = rawThumb ? safeHttpUrl(rawThumb) || undefined : undefined;

    const rawDate =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'published') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'dc:date');
    const parsedTime = rawDate ? Date.parse(rawDate) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? parsedTime : undefined;

    const kind: 'rss' | 'youtube' =
      options.kind === 'youtube' || Boolean(videoId) || /youtube\.com\/watch/i.test(url)
        ? 'youtube'
        : 'rss';

    items.push({
      id: `${kind}-${shortHash(url)}`,
      sourceLabel: feedTitle || options.sourceLabel,
      topic: options.topic,
      kind,
      title: title.slice(0, 200),
      snippet,
      url,
      domain: normalizeDomain(url),
      author: author ? author.slice(0, 80) : undefined,
      thumbnailUrl,
      publishedAt,
      videoId,
    });
  }

  return { feedTitle, items };
}

/**
 * Safely fetch and parse any public RSS/Atom URL with SSRF protection and strict timeout.
 */
export async function fetchSafeRssFeed(
  rawUrl: string,
  options: { sourceLabel?: string; topic?: string; kind?: 'rss' | 'youtube'; limit?: number; timeoutMs?: number } = {}
): Promise<{ ok: boolean; feedTitle?: string; url: string; items: ParsedFeedItem[]; error?: string }> {
  const check = validateSafePublicUrl(rawUrl);
  if (!check.valid || !check.url) {
    return {
      ok: false,
      url: rawUrl,
      items: [],
      error: check.reason || 'Only public http(s) RSS URLs are allowed.',
    };
  }

  const safeUrl = check.url.toString();
  try {
    const res = await fetch(safeUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'LivingThreadsRSS/1.0 (+https://example.com)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
      signal: AbortSignal.timeout(Math.min(Math.max(options.timeoutMs ?? 6000, 1500), 10000)),
    });
    if (!res.ok) {
      return { ok: false, url: safeUrl, items: [], error: `Feed returned HTTP ${res.status}` };
    }
    const xml = await res.text();
    if (xml.length > 2_500_000) {
      return { ok: false, url: safeUrl, items: [], error: 'Feed document is too large.' };
    }
    if (!/<(?:rss|feed|rdf:RDF|item|entry)[\s>]/i.test(xml)) {
      return { ok: false, url: safeUrl, items: [], error: 'URL did not return valid RSS or Atom XML.' };
    }
    const parsed = parseRssOrAtomXml(xml, {
      sourceLabel: options.sourceLabel || normalizeDomain(safeUrl),
      topic: options.topic || 'rss',
      kind: options.kind,
      limit: options.limit ?? 5,
    });
    return { ok: true, feedTitle: parsed.feedTitle, url: safeUrl, items: parsed.items };
  } catch (err: any) {
    return { ok: false, url: safeUrl, items: [], error: err?.message || 'Failed to fetch RSS feed.' };
  }
}

export const DEFAULT_BUILTIN_RSS_FEEDS: ReadonlyArray<CuratedRssSource> = CURATED_RSS_SOURCES.filter(
  (src) => src.isDefault
);

export function getCuratedFeedsForTopics(topics: string[]): CuratedRssSource[] {
  const lower = new Set(topics.map((t) => t.trim().toLowerCase()));
  const matched = CURATED_RSS_SOURCES.filter((src) => src.topics.some((t) => lower.has(t)));
  const pool = matched.length > 0 ? matched : [...DEFAULT_BUILTIN_RSS_FEEDS];
  return [...pool].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
}
