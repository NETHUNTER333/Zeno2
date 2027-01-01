import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import {
  getMonidApiKey,
  getTregBaseUrl,
  getTregOrg,
  getTregToken,
  validateSafePublicUrl,
} from './config';
import { fetchMonidYouTubeTranscript } from './monidYouTubeTranscript';
import { runMonidFreeTool } from './monidFreeTools';

export type ExtractedSourceType =
  | 'github_repo'
  | 'github_file'
  | 'github_issue'
  | 'github_gist'
  | 'arxiv'
  | 'wikipedia'
  | 'hackernews'
  | 'youtube'
  | 'video'
  | 'social_x'
  | 'social_reddit'
  | 'social_bluesky'
  | 'social_post'
  | 'pdf'
  | 'json'
  | 'markdown'
  | 'article';

export interface ExtractedHeading {
  level: number;
  text: string;
  id: string;
}

export interface ExtractedLink {
  text: string;
  url: string;
}

export interface ExtractedMediaItem {
  type: 'photo' | 'video' | 'gif';
  url: string;
  thumbnailUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

export interface ExtractedPageStats {
  stars?: number;
  forks?: number;
  language?: string;
  license?: string;
  topics?: string[];
  defaultBranch?: string;
  fileTree?: string[];
  languages?: Array<{ name: string; bytes: number; percent: number }>;
  arxivId?: string;
  authors?: string[];
  categories?: string[];
  score?: number;
  commentsCount?: number;
  videoId?: string;
  videoUrl?: string;
  durationSec?: number;
  views?: number;
  likes?: number;
  reposts?: number;
  thumbnailUrl?: string;
  embedUrl?: string;
  subreddit?: string;
  handle?: string;
  authorAvatar?: string;
  verified?: boolean;
  mediaItems?: ExtractedMediaItem[];
  pages?: number;
}

export interface ExtractedUrlPayload {
  ok: boolean;
  url: string;
  canonicalUrl?: string;
  title?: string;
  description?: string;
  author?: string;
  siteName?: string;
  publishedTime?: string;
  faviconUrl?: string;
  sourceType: ExtractedSourceType;
  content: string;
  plainText?: string;
  rawHtml?: string;
  headings?: ExtractedHeading[];
  links?: ExtractedLink[];
  codeBlocksCount?: number;
  wordCount?: number;
  readingTimeMin?: number;
  stats?: ExtractedPageStats;
  provider:
    | 'direct_http'
    | 'github_api'
    | 'arxiv_api'
    | 'wikipedia_rest'
    | 'hackernews_api'
    | 'monid'
    | 'youtube_transcript'
    | 'fxtwitter_api'
    | 'reddit_json'
    | 'bsky_api'
    | 'oembed_api'
    | 'pdfjs'
    | 'europepmc_api'
    | 'treg_extract';
  status?: number;
  error?: string;
}

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const GITHUB_HEADERS: Record<string, string> = {
  'User-Agent': 'Kinich-Reader/2.0',
  Accept: 'application/vnd.github.v3+json',
};

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 30;
const MAX_HTML_BYTES = 5 * 1024 * 1024;

const EXT_TO_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  py: 'python',
  rs: 'rust',
  go: 'go',
  cpp: 'cpp',
  cc: 'cpp',
  c: 'c',
  h: 'c',
  hpp: 'cpp',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  rb: 'ruby',
  php: 'php',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  yaml: 'yaml',
  json: 'json',
  toml: 'toml',
  sql: 'sql',
  css: 'css',
  scss: 'scss',
  html: 'html',
  xml: 'xml',
  md: 'markdown',
  mdx: 'markdown',
  r: 'r',
  lua: 'lua',
  cs: 'csharp',
  dart: 'dart',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
};

function slugifyHeading(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_~[\]()#]/g, '')
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 64) || 'section'
  );
}

export function extractMarkdownOutline(markdown: string): {
  headings: ExtractedHeading[];
  codeBlocksCount: number;
  wordCount: number;
  readingTimeMin: number;
} {
  const headings: ExtractedHeading[] = [];
  const seenIds = new Map<string, number>();
  let inFence = false;
  let codeBlocksCount = 0;

  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      if (!inFence) codeBlocksCount += 1;
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = trimmed.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (match) {
      const level = match[1].length;
      const cleanText = match[2]
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[`*_]/g, '')
        .trim();
      if (cleanText) {
        const baseId = slugifyHeading(cleanText);
        const count = seenIds.get(baseId) || 0;
        seenIds.set(baseId, count + 1);
        const id = count === 0 ? baseId : `${baseId}-${count}`;
        headings.push({ level, text: cleanText, id });
      }
    }
  }

  const words = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>\-|[\]()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const wordCount = words.length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 220));

  return { headings: headings.slice(0, 80), codeBlocksCount, wordCount, readingTimeMin };
}

function stripMarkdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[\w-]*\n?/, '').replace(/\n?```$/, '')
    )
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeHtmlEntities(str: string): string {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDurationClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function parseIso8601DurationSeconds(raw: string | number | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== 'string') return undefined;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim());
  const match = raw.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/i);
  if (!match) return undefined;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const total = Math.round(h * 3600 + m * 60 + s);
  return total > 0 ? total : undefined;
}

function createTurndownService(baseUrl: string): TurndownService {
  const td = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
    linkStyle: 'inlined',
  });

  td.remove(['script', 'style', 'noscript', 'template', 'svg' as any, 'canvas', 'iframe', 'button']);

  td.addRule('gfmTable', {
    filter: 'table',
    replacement: (_content, node) => {
      const el = node as HTMLTableElement;
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          (cell.textContent || '')
            .replace(/\s+/g, ' ')
            .replace(/\|/g, '\\|')
            .trim()
        )
      );
      const colCount = Math.max(...matrix.map((r) => r.length), 0);
      if (colCount === 0) return '';
      const normalized = matrix.map((r) => {
        const padded = [...r];
        while (padded.length < colCount) padded.push('');
        return padded;
      });
      const header = `| ${normalized[0].join(' | ')} |`;
      const divider = `| ${normalized[0].map(() => '---').join(' | ')} |`;
      const body = normalized
        .slice(1)
        .map((r) => `| ${r.join(' | ')} |`)
        .join('\n');
      return `\n\n${header}\n${divider}${body ? `\n${body}` : ''}\n\n`;
    },
  });

  td.addRule('fencedCodeWithLang', {
    filter: (node) => {
      return (
        node.nodeName === 'PRE' &&
        Boolean(node.textContent && node.textContent.trim().length > 0)
      );
    },
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      const codeEl = el.querySelector('code') || el;
      const cls = `${el.className || ''} ${codeEl.className || ''} ${
        el.parentElement?.className || ''
      }`;
      const langMatch =
        cls.match(/(?:language-|lang-|highlight-source-)([a-z0-9_+-]+)/i) ||
        cls.match(/\b(python|typescript|javascript|rust|bash|shell|json|yaml|sql|cpp|go|java|html|css)\b/i);
      const lang = langMatch ? langMatch[1].toLowerCase() : '';
      const rawText = (codeEl.textContent || el.textContent || '').replace(/\n+$/, '');
      if (!rawText.trim()) return '';
      return `\n\n\`\`\`${lang}\n${rawText}\n\`\`\`\n\n`;
    },
  });

  td.addRule('cleanLinks', {
    filter: 'a',
    replacement: (content, node) => {
      const el = node as HTMLAnchorElement;
      const rawHref = el.getAttribute('href') || '';
      const text = content.replace(/\s+/g, ' ').trim();
      if (!text) return '';
      if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) {
        return text;
      }
      try {
        const resolved = new URL(rawHref, baseUrl).toString();
        return `[${text}](${resolved})`;
      } catch {
        return text;
      }
    },
  });

  td.addRule('cleanImages', {
    filter: 'img',
    replacement: (_content, node) => {
      const el = node as HTMLImageElement;
      const srcRaw =
        el.getAttribute('src') ||
        el.getAttribute('data-src') ||
        el.getAttribute('data-original') ||
        '';
      if (!srcRaw || srcRaw.startsWith('data:image/svg') || srcRaw.includes('1x1')) {
        return '';
      }
      try {
        const resolved = new URL(srcRaw, baseUrl).toString();
        const alt = (el.getAttribute('alt') || '').replace(/[\r\n]+/g, ' ').trim();
        return `\n\n![${alt}](${resolved})\n\n`;
      } catch {
        return '';
      }
    },
  });

  return td;
}

function cleanPostMarkdown(md: string): string {
  return md
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s*\[\s*\]\([^)]+\)\s*$/gm, '')
    .trim();
}

function extractTopLinks(
  doc: Document | null,
  markdown: string,
  baseUrl: string
): ExtractedLink[] {
  const seen = new Set<string>();
  const links: ExtractedLink[] = [];

  const mdLinkRegex = /\[([^\]]{2,100})\]\((https?:\/\/[^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRegex.exec(markdown)) !== null && links.length < 40) {
    const text = m[1].replace(/\s+/g, ' ').trim();
    const url = m[2].trim();
    if (!seen.has(url) && !/^https?:\/\/[^/]*#/.test(url)) {
      seen.add(url);
      links.push({ text, url });
    }
  }

  if (links.length < 15 && doc) {
    const anchors = Array.from(doc.querySelectorAll('a[href]'));
    for (const a of anchors) {
      if (links.length >= 40) break;
      const href = a.getAttribute('href') || '';
      const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (!href || href.startsWith('#') || /^javascript:/i.test(href) || text.length < 2) {
        continue;
      }
      try {
        const resolved = new URL(href, baseUrl).toString();
        if (!seen.has(resolved)) {
          seen.add(resolved);
          links.push({ text: text.slice(0, 100), url: resolved });
        }
      } catch {}
    }
  }

  return links;
}

interface RichDocumentMetadata {
  title: string;
  description: string;
  author: string;
  publishedTime: string;
  siteName: string;
  canonicalUrl: string;
  faviconUrl: string;
  ogType: string;
  ogImage: string;
  ogVideo: string;
  jsonLdBody: string;
  jsonLdVideo: {
    name?: string;
    description?: string;
    durationSec?: number;
    embedUrl?: string;
    contentUrl?: string;
    thumbnailUrl?: string;
    transcript?: string;
    uploadDate?: string;
  } | null;
}

function extractDocumentMetadata(doc: Document, finalUrl: string): RichDocumentMetadata {
  const getMeta = (selectors: string[]): string => {
    for (const sel of selectors) {
      const val = doc.querySelector(sel)?.getAttribute('content')?.trim();
      if (val) return val;
    }
    return '';
  };

  let jsonLdTitle = '';
  let jsonLdAuthor = '';
  let jsonLdDate = '';
  let jsonLdDesc = '';
  let jsonLdBody = '';
  let jsonLdVideo: RichDocumentMetadata['jsonLdVideo'] = null;

  const inspectLdNode = (item: any) => {
    if (!item || typeof item !== 'object') return;
    if (Array.isArray(item['@graph'])) {
      for (const g of item['@graph']) inspectLdNode(g);
    }
    const rawType = Array.isArray(item['@type'])
      ? item['@type'].join(',').toLowerCase()
      : String(item['@type'] || '').toLowerCase();

    if (!jsonLdTitle && typeof item.headline === 'string') jsonLdTitle = item.headline;
    if (!jsonLdTitle && typeof item.name === 'string') jsonLdTitle = item.name;
    if (!jsonLdDesc && typeof item.description === 'string') jsonLdDesc = item.description;
    if (!jsonLdDate && typeof item.datePublished === 'string') jsonLdDate = item.datePublished;
    if (!jsonLdDate && typeof item.uploadDate === 'string') jsonLdDate = item.uploadDate;
    if (!jsonLdBody && typeof item.articleBody === 'string') jsonLdBody = item.articleBody;
    if (!jsonLdBody && typeof item.text === 'string' && item.text.length > 40) jsonLdBody = item.text;

    if (!jsonLdAuthor && item.author) {
      if (typeof item.author === 'string') jsonLdAuthor = item.author;
      else if (Array.isArray(item.author) && item.author[0]?.name) {
        jsonLdAuthor = String(item.author[0].name);
      } else if (item.author.name) {
        jsonLdAuthor = String(item.author.name);
      }
    }

    if (rawType.includes('video') || item.embedUrl || item.contentUrl || item.transcript) {
      const thumb =
        typeof item.thumbnailUrl === 'string'
          ? item.thumbnailUrl
          : Array.isArray(item.thumbnailUrl)
          ? String(item.thumbnailUrl[0] || '')
          : '';
      jsonLdVideo = {
        name: typeof item.name === 'string' ? item.name : undefined,
        description: typeof item.description === 'string' ? item.description : undefined,
        durationSec: parseIso8601DurationSeconds(item.duration),
        embedUrl: typeof item.embedUrl === 'string' ? item.embedUrl : undefined,
        contentUrl: typeof item.contentUrl === 'string' ? item.contentUrl : undefined,
        thumbnailUrl: thumb || undefined,
        transcript: typeof item.transcript === 'string' ? item.transcript : undefined,
        uploadDate: typeof item.uploadDate === 'string' ? item.uploadDate : undefined,
      };
    }
  };

  try {
    const ldScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
    for (const s of ldScripts) {
      const raw = s.textContent?.trim();
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        inspectLdNode(item);
      }
    }
  } catch {}

  const title =
    getMeta(['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
    jsonLdTitle ||
    doc.title?.trim() ||
    new URL(finalUrl).hostname;

  const description =
    getMeta([
      'meta[property="og:description"]',
      'meta[name="description"]',
      'meta[name="twitter:description"]',
    ]) || jsonLdDesc;

  const author =
    getMeta(['meta[name="author"]', 'meta[property="article:author"]']) || jsonLdAuthor;

  const publishedTime =
    getMeta([
      'meta[property="article:published_time"]',
      'meta[name="date"]',
      'meta[name="citation_publication_date"]',
    ]) || jsonLdDate;

  const siteName =
    getMeta(['meta[property="og:site_name"]']) ||
    new URL(finalUrl).hostname.replace(/^www\./, '');

  const ogType = getMeta(['meta[property="og:type"]']);
  const ogImage = getMeta([
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
  ]);
  const ogVideo = getMeta([
    'meta[property="og:video:secure_url"]',
    'meta[property="og:video:url"]',
    'meta[property="og:video"]',
    'meta[name="twitter:player"]',
  ]);

  const canonicalRaw = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  let canonicalUrl = finalUrl;
  if (canonicalRaw) {
    try {
      canonicalUrl = new URL(canonicalRaw, finalUrl).toString();
    } catch {}
  }

  let faviconUrl = '';
  try {
    const iconHref =
      doc.querySelector('link[rel="icon"], link[rel="shortcut icon"]')?.getAttribute('href') ||
      '/favicon.ico';
    faviconUrl = new URL(iconHref, finalUrl).toString();
  } catch {}

  return {
    title,
    description,
    author,
    publishedTime,
    siteName,
    canonicalUrl,
    faviconUrl,
    ogType,
    ogImage,
    ogVideo,
    jsonLdBody,
    jsonLdVideo,
  };
}

function pruneBoilerplateDom(root: Document | Element) {
  const noiseSelectors = [
    'script',
    'style',
    'template',
    'iframe',
    'nav',
    'footer',
    'aside',
    '[role="navigation"]',
    '[role="banner"]',
    '[role="contentinfo"]',
    '[aria-hidden="true"]',
    '.cookie-banner',
    '.consent-banner',
    '#cookie-banner',
    '.mw-editsection',
    '.navbox',
    '.vertical-navbox',
    '.sistersitebox',
    '.metadata.ambox',
    '.noprint',
    '.advertisement',
    '.social-share',
    '.share-buttons',
  ];

  for (const sel of noiseSelectors) {
    try {
      root.querySelectorAll(sel).forEach((el) => el.remove());
    } catch {}
  }

  try {
    root.querySelectorAll('img').forEach((img) => {
      if (!img.getAttribute('src')) {
        const lazy =
          img.getAttribute('data-src') ||
          img.getAttribute('data-original') ||
          img.getAttribute('data-lazy-src');
        if (lazy) img.setAttribute('src', lazy);
      }
    });
  } catch {}
}

/**
 * Safely extracts readable prose from hydration JSON (`__NEXT_DATA__`) when SPAs render empty DOM.
 */
function extractHydrationFallbackText(doc: Document): string {
  try {
    const nextScript = doc.querySelector('script#__NEXT_DATA__');
    if (nextScript?.textContent) {
      const parsed = JSON.parse(nextScript.textContent);
      const strings: string[] = [];
      const seen = new Set<string>();
      const walk = (node: unknown, depth: number) => {
        if (depth > 8 || strings.length > 40) return;
        if (typeof node === 'string') {
          const clean = node.replace(/\s+/g, ' ').trim();
          if (
            clean.length >= 45 &&
            clean.length <= 2400 &&
            !/^https?:\/\/|^[a-z0-9_-]{24,}$/i.test(clean) &&
            clean.includes(' ') &&
            !seen.has(clean)
          ) {
            seen.add(clean);
            strings.push(clean);
          }
          return;
        }
        if (Array.isArray(node)) {
          for (const v of node.slice(0, 30)) walk(v, depth + 1);
          return;
        }
        if (node && typeof node === 'object') {
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (/token|cookie|nonce|secret|hash|css|style|script/i.test(k)) continue;
            walk(v, depth + 1);
          }
        }
      };
      walk(parsed?.props?.pageProps ?? parsed, 0);
      if (strings.length > 0) {
        return strings.join('\n\n');
      }
    }
  } catch {}

  try {
    const noscripts = Array.from(doc.querySelectorAll('noscript'))
      .map((n) => (n.textContent || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((t) => t.length > 60 && !/enable javascript|turn on javascript/i.test(t));
    if (noscripts.length > 0) {
      return noscripts.join('\n\n');
    }
  } catch {}

  return '';
}

async function readResponseBytesCapped(
  resp: Response,
  maxBytes: number
): Promise<Uint8Array> {
  const cl = Number(resp.headers.get('content-length') || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new Error(`Response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
  }
  if (!resp.body) {
    const ab = await resp.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(`Response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
    }
    return new Uint8Array(ab);
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

// ============================================================================
// 1. YOUTUBE VIDEO + TRANSCRIPT + CHAPTERS EXTRACTOR
// ============================================================================

function parseYouTubeIdSafe(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.|music\.)/, '');
  if (host === 'youtu.be') {
    const id = url.pathname.replace(/^\/+/, '').split('/')[0];
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
  }
  return null;
}

function parseTimedCaptionsXmlOrJson(raw: string): Array<{ start_s: number; text: string }> {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    try {
      const json: any = JSON.parse(trimmed);
      const events = Array.isArray(json?.events) ? json.events : [];
      const out: Array<{ start_s: number; text: string }> = [];
      for (const ev of events) {
        const segs = Array.isArray(ev?.segs) ? ev.segs : [];
        const text = segs.map((s: any) => s?.utf8 || '').join('').replace(/\s+/g, ' ').trim();
        if (text) {
          out.push({
            start_s: Math.max(0, Number(ev.tStartMs || 0) / 1000),
            text: decodeHtmlEntities(text),
          });
        }
      }
      if (out.length > 0) return out;
    } catch {}
  }

  const out: Array<{ start_s: number; text: string }> = [];
  const regex = /<text\b[^>]*start=["']([\d.]+)["'][^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    const start_s = Math.max(0, Number(match[1] || 0));
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '));
    if (text) out.push({ start_s, text });
  }
  if (out.length > 0) return out;

  const pRegex = /<p\b[^>]*t=["'](\d+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  while ((match = pRegex.exec(trimmed)) !== null) {
    const start_s = Math.max(0, Number(match[1] || 0) / 1000);
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '));
    if (text) out.push({ start_s, text });
  }
  return out;
}

function groupTranscriptParagraphs(
  segments: Array<{ start_s: number; text: string }>
): string {
  if (segments.length === 0) return '';
  const paragraphs: string[] = [];
  let bucketStart = segments[0].start_s;
  let bucketText: string[] = [];

  for (const seg of segments) {
    const clean = seg.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (bucketText.length > 0 && (seg.start_s - bucketStart >= 30 || bucketText.join(' ').length > 360)) {
      paragraphs.push(`**[${formatDurationClock(bucketStart)}]** ${bucketText.join(' ')}`);
      bucketStart = seg.start_s;
      bucketText = [clean];
    } else {
      bucketText.push(clean);
    }
  }
  if (bucketText.length > 0) {
    paragraphs.push(`**[${formatDurationClock(bucketStart)}]** ${bucketText.join(' ')}`);
  }
  return paragraphs.join('\n\n');
}

async function withTimeoutFallback<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T
): Promise<T> {
  if (timeoutMs <= 0) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isGenericYouTubeTitle(raw: string): boolean {
  const clean = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  return (
    !clean ||
    clean === 'youtube' ||
    clean === '- youtube' ||
    clean === 'sign in to youtube' ||
    clean === 'before you continue to youtube'
  );
}

async function extractYouTubeUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const videoId = parseYouTubeIdSafe(parsedUrl);
  if (!videoId) return null;

  const deadline = Date.now() + Math.max(4000, timeoutMs);
  const remainingMs = () => Math.max(0, deadline - Date.now());
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const embedUrl = `https://www.youtube.com/embed/${videoId}`;
  const thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const monidBudgetMs = Math.min(7000, Math.max(2500, timeoutMs - 2000));

  const [oembedRes, watchRes, monidRes] = await Promise.allSettled([
    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(Math.min(3500, remainingMs())),
    }),
    fetch(canonicalUrl, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(Math.min(4000, remainingMs())),
    }),
    getMonidApiKey()
      ? fetchMonidYouTubeTranscript(videoId, 'en', {
          timeoutMs: monidBudgetMs,
          pollIntervalMs: 700,
          maxPollAttempts: 6,
        })
      : Promise.resolve(null),
  ]);

  let title = '';
  let author = '';
  let description = '';
  let durationSec: number | undefined;
  let views: number | undefined;
  let watchTracks: any[] = [];
  let publishedTime = '';
  let usedMonid = false;
  let monidReason = '';

  if (oembedRes.status === 'fulfilled' && oembedRes.value.ok) {
    try {
      const oData: any = await oembedRes.value.json();
      if (typeof oData?.title === 'string' && !isGenericYouTubeTitle(oData.title)) {
        title = oData.title.trim();
      }
      if (typeof oData?.author_name === 'string' && oData.author_name.trim()) {
        author = oData.author_name.trim();
      }
    } catch {}
  }

  if (watchRes.status === 'fulfilled' && watchRes.value.ok) {
    try {
      const html = await watchRes.value.text();
      const playerMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:var|const|let|<\/script>)/);
      if (playerMatch?.[1]) {
        const pr: any = JSON.parse(playerMatch[1]);
        const vd = pr?.videoDetails;
        if (vd) {
          if (!title && typeof vd.title === 'string' && !isGenericYouTubeTitle(vd.title)) {
            title = vd.title.trim();
          }
          if (!author && typeof vd.author === 'string') author = vd.author.trim();
          if (typeof vd.shortDescription === 'string') description = vd.shortDescription.trim();
          if (vd.lengthSeconds) durationSec = Number(vd.lengthSeconds) || undefined;
          if (vd.viewCount) views = Number(vd.viewCount) || undefined;
        }
        const pub = pr?.microformat?.playerMicroformatRenderer?.publishDate;
        if (typeof pub === 'string') publishedTime = pub;
        const tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(tracks)) watchTracks = tracks;
      }
      if (!title) {
        const m = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
        if (m?.[1]) {
          const ogTitle = decodeHtmlEntities(m[1]);
          if (!isGenericYouTubeTitle(ogTitle)) title = ogTitle;
        }
      }
      if (!description) {
        const m = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i);
        if (m?.[1]) {
          const ogDesc = decodeHtmlEntities(m[1]);
          if (!/enjoy the videos and music you love/i.test(ogDesc)) description = ogDesc;
        }
      }
    } catch {}
  }

  let segments: Array<{ start_s: number; text: string }> = [];
  let captionLang = '';

  if (monidRes.status === 'fulfilled' && monidRes.value) {
    if (monidRes.value.ok) {
      usedMonid = true;
      segments = monidRes.value.segments.map((s) => ({ start_s: s.start_s, text: s.text }));
      if (!title && monidRes.value.title && !isGenericYouTubeTitle(monidRes.value.title)) {
        title = monidRes.value.title;
      }
      if (!author && monidRes.value.author) author = monidRes.value.author;
      if (!durationSec && monidRes.value.durationSec) durationSec = monidRes.value.durationSec;
      captionLang = monidRes.value.captionLanguage || '';
    } else {
      monidReason = monidRes.value.reason;
    }
  }

  // Secondary metadata fallback if youtube.com/oembed and watch page both lacked a real title
  if (!title && remainingMs() >= 1000) {
    try {
      const noEmbedRes = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(canonicalUrl)}`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(Math.min(2000, remainingMs())),
        }
      );
      if (noEmbedRes.ok) {
        const nData: any = await noEmbedRes.json();
        if (typeof nData?.title === 'string' && !isGenericYouTubeTitle(nData.title)) {
          title = nData.title.trim();
        }
        if (!author && typeof nData?.author_name === 'string' && nData.author_name.trim()) {
          author = nData.author_name.trim();
        }
      }
    } catch {}
  }

  // Fallback 2: youtube-transcript-plus (strictly bounded)
  if (segments.length === 0 && remainingMs() >= 800) {
    try {
      const ytpMod: any = await import('youtube-transcript-plus');
      const fetchFn =
        ytpMod.fetchTranscript ||
        ytpMod.YoutubeTranscript?.fetchTranscript ||
        ytpMod.default?.fetchTranscript;
      if (typeof fetchFn === 'function') {
        const rawSegs = await withTimeoutFallback(
          Promise.resolve().then(() => fetchFn(videoId, { lang: 'en' })),
          Math.min(2200, remainingMs()),
          null as any
        );
        if (Array.isArray(rawSegs) && rawSegs.length > 0) {
          segments = rawSegs
            .map((s: any) => {
              const rawStart = Number(s.offset ?? s.start ?? 0);
              const start_s = rawStart > 36000 ? rawStart / 1000 : rawStart;
              return { start_s: Math.max(0, start_s), text: decodeHtmlEntities(s.text || '') };
            })
            .filter((s: any) => Boolean(s.text));
        }
      }
    } catch {}
  }

  // Fallback 3: youtube-transcript (preserve `this` binding and strictly bound)
  if (segments.length === 0 && remainingMs() >= 800) {
    try {
      const ytMod: any = await import('youtube-transcript');
      const ytClass = ytMod.YoutubeTranscript || ytMod.default?.YoutubeTranscript;
      const callYt =
        ytClass && typeof ytClass.fetchTranscript === 'function'
          ? () => ytClass.fetchTranscript(videoId, { lang: 'en' })
          : typeof ytMod.fetchTranscript === 'function'
          ? () => ytMod.fetchTranscript(videoId, { lang: 'en' })
          : null;
      if (callYt) {
        const rawSegs = await withTimeoutFallback(
          Promise.resolve().then(callYt),
          Math.min(2000, remainingMs()),
          null as any
        );
        if (Array.isArray(rawSegs) && rawSegs.length > 0) {
          segments = rawSegs
            .map((s: any) => {
              const rawStart = Number(s.offset ?? s.start ?? 0);
              const start_s = rawStart > 36000 ? rawStart / 1000 : rawStart;
              return { start_s: Math.max(0, start_s), text: decodeHtmlEntities(s.text || '') };
            })
            .filter((s: any) => Boolean(s.text));
        }
      }
    } catch {}
  }

  // Fallback 4: Watch-page caption tracks or Innertube ANDROID player (strictly bounded)
  if (segments.length === 0 && remainingMs() >= 800) {
    try {
      if (watchTracks.length === 0) {
        const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'com.google.android.youtube/19.09.37 (Linux; U; Android 14) gzip',
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'ANDROID',
                clientVersion: '19.09.37',
                androidSdkVersion: 34,
                hl: 'en',
                gl: 'US',
              },
            },
            videoId,
          }),
          signal: AbortSignal.timeout(Math.min(2200, remainingMs())),
        });
        if (playerRes.ok) {
          const pData: any = await playerRes.json();
          const vd = pData?.videoDetails;
          if (vd) {
            if (!title && typeof vd.title === 'string' && !isGenericYouTubeTitle(vd.title)) {
              title = vd.title;
            }
            if (!author && typeof vd.author === 'string') author = vd.author;
            if (!description && typeof vd.shortDescription === 'string') description = vd.shortDescription;
            if (!durationSec && vd.lengthSeconds) durationSec = Number(vd.lengthSeconds) || undefined;
            if (!views && vd.viewCount) views = Number(vd.viewCount) || undefined;
          }
          const tracks = pData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
          if (Array.isArray(tracks)) watchTracks = tracks;
        }
      }

      if (watchTracks.length > 0 && remainingMs() >= 500) {
        const chosen =
          watchTracks.find((t: any) => /^en/i.test(String(t?.languageCode || ''))) || watchTracks[0];
        if (chosen?.baseUrl) {
          captionLang = String(chosen.languageCode || '');
          const trackRes = await fetch(`${chosen.baseUrl}&fmt=json3`, {
            signal: AbortSignal.timeout(Math.min(2200, remainingMs())),
          });
          if (trackRes.ok) {
            segments = parseTimedCaptionsXmlOrJson(await trackRes.text());
          }
        }
      }
    } catch {}
  }

  // Always return a structured YouTube payload for any valid 11-char videoId
  // so extractUrlContent never falls back to scraping generic YouTube HTML boilerplate.
  const finalTitle = title || `YouTube Video (${videoId})`;
  const metaParts: string[] = [];
  if (author) metaParts.push(`**Channel**: ${author}`);
  if (durationSec) metaParts.push(`**Duration**: ${formatDurationClock(durationSec)}`);
  if (views) metaParts.push(`**Views**: ${views.toLocaleString()}`);
  if (captionLang) metaParts.push(`**Captions**: ${captionLang}`);

  let md = `# ${finalTitle}\n\n`;
  if (metaParts.length > 0) md += `${metaParts.join(' · ')}\n\n`;
  md += `[![Watch on YouTube](${thumbnailUrl})](${canonicalUrl})\n\n`;

  if (description) {
    md += `## Description\n\n${description.slice(0, 6000)}\n\n`;
  }

  if (segments.length > 0) {
    md += `## Transcript\n\n${groupTranscriptParagraphs(segments)}`;
  } else if (monidReason === 'timeout') {
    md += `## Video Notes\n\nThe video is ready to play above. No spoken captions finished loading in time (music and captionless videos often have no transcript).`;
  } else {
    md += `## Video Notes\n\nThe video is ready to play above. No spoken captions are available for this video.`;
  }

  md = md.slice(0, 75_000);
  const outline = extractMarkdownOutline(md);

  return {
    ok: true,
    url: parsedUrl.href,
    canonicalUrl,
    title: finalTitle,
    description: description.slice(0, 320),
    author,
    siteName: 'YouTube',
    publishedTime,
    sourceType: 'youtube',
    content: md,
    plainText: stripMarkdownToPlainText(md),
    ...outline,
    links: [
      { text: 'Watch on YouTube', url: canonicalUrl },
      { text: 'Video Thumbnail', url: thumbnailUrl },
    ],
    stats: {
      videoId,
      durationSec,
      views,
      thumbnailUrl,
      embedUrl,
    },
    provider: usedMonid ? 'monid' : segments.length > 0 ? 'youtube_transcript' : 'oembed_api',
    status: 200,
  };
}

// ============================================================================
// 2. VIDEO PLATFORM OEMBED EXTRACTOR (Vimeo, Rumble, TikTok, Dailymotion, Loom)
// ============================================================================

async function extractVideoPlatformUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  let oembedEndpoint = '';
  let siteLabel = '';

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    oembedEndpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(parsedUrl.href)}`;
    siteLabel = 'Vimeo';
  } else if (host === 'rumble.com') {
    oembedEndpoint = `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(parsedUrl.href)}`;
    siteLabel = 'Rumble';
  } else if (host.endsWith('tiktok.com')) {
    oembedEndpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsedUrl.href)}`;
    siteLabel = 'TikTok';
  } else if (host === 'dailymotion.com' || host === 'dai.ly') {
    oembedEndpoint = `https://www.dailymotion.com/services/oembed?url=${encodeURIComponent(parsedUrl.href)}`;
    siteLabel = 'Dailymotion';
  } else if (host === 'loom.com') {
    oembedEndpoint = `https://www.loom.com/v1/oembed?url=${encodeURIComponent(parsedUrl.href)}`;
    siteLabel = 'Loom';
  }

  if (!oembedEndpoint) return null;

  // For TikTok, also try Monid video + transcript if configured
  let monidTranscriptText = '';
  let monidVideoMeta: any = null;
  if (siteLabel === 'TikTok' && getMonidApiKey()) {
    const [vRes, tRes] = await Promise.allSettled([
      runMonidFreeTool('tiktok_video', { url: parsedUrl.href }, { timeoutMs: Math.min(8000, timeoutMs) }),
      runMonidFreeTool('tiktok_transcript', { url: parsedUrl.href }, { timeoutMs: Math.min(8000, timeoutMs) }),
    ]);
    if (vRes.status === 'fulfilled' && vRes.value.ok && vRes.value.data) {
      monidVideoMeta = vRes.value.data;
    }
    if (tRes.status === 'fulfilled' && tRes.value.ok && tRes.value.data) {
      const td: any = tRes.value.data;
      monidTranscriptText = String(td?.transcript || td?.text || td?.fullText || '').trim();
    }
  }

  try {
    const oRes = await fetch(oembedEndpoint, {
      headers: { Accept: 'application/json', 'User-Agent': DEFAULT_BROWSER_UA },
      signal: AbortSignal.timeout(Math.min(6000, timeoutMs)),
    });
    if (!oRes.ok && !monidVideoMeta && !monidTranscriptText) return null;

    const data: any = oRes.ok ? await oRes.json().catch(() => null) : null;
    const title = String(
      data?.title || monidVideoMeta?.title || monidVideoMeta?.desc || `${siteLabel} Video`
    ).trim();
    const author = String(
      data?.author_name ||
        monidVideoMeta?.author?.nickname ||
        monidVideoMeta?.authorMeta?.nickName ||
        ''
    ).trim();
    const description = String(
      data?.description || monidVideoMeta?.desc || monidVideoMeta?.text || ''
    ).trim();
    const durationSec = parseIso8601DurationSeconds(
      data?.duration ?? monidVideoMeta?.duration ?? monidVideoMeta?.videoMeta?.duration
    );
    const thumbnailUrl =
      (typeof data?.thumbnail_url === 'string' && data.thumbnail_url) ||
      (typeof monidVideoMeta?.cover === 'string' && monidVideoMeta.cover) ||
      '';
    const iframeSrc = typeof data?.html === 'string'
      ? data.html.match(/src=["']([^"']+)["']/i)?.[1]
      : undefined;
    const embedUrl =
      iframeSrc && validateSafePublicUrl(iframeSrc).valid ? iframeSrc : undefined;

    if (!data && !monidVideoMeta && !monidTranscriptText) return null;

    let md = `# ${title}\n\n`;
    const metaParts: string[] = [`**Platform**: ${siteLabel}`];
    if (author) metaParts.push(`**Creator**: ${author}`);
    if (durationSec) metaParts.push(`**Duration**: ${formatDurationClock(durationSec)}`);
    md += `${metaParts.join(' · ')}\n\n`;
    if (thumbnailUrl) md += `[![${title}](${thumbnailUrl})](${parsedUrl.href})\n\n`;
    if (description) md += `## Description\n\n${description}\n\n`;
    if (monidTranscriptText) md += `## Transcript\n\n${monidTranscriptText}\n\n`;
    if (data?.author_url) md += `**Creator Profile**: [${data.author_url}](${data.author_url})\n`;

    md = md.slice(0, 65_000);
    const outline = extractMarkdownOutline(md);

    const monidDirectVideoRaw = String(
      monidVideoMeta?.video?.playAddr ||
        monidVideoMeta?.videoUrl ||
        monidVideoMeta?.play ||
        ''
    ).trim();
    const videoUrl =
      monidDirectVideoRaw && validateSafePublicUrl(monidDirectVideoRaw).valid
        ? monidDirectVideoRaw
        : undefined;

    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: parsedUrl.href,
      title,
      description: description.slice(0, 320),
      author,
      siteName: siteLabel,
      sourceType: 'video',
      content: md,
      plainText: stripMarkdownToPlainText(md),
      ...outline,
      links: [
        { text: `Open on ${siteLabel}`, url: parsedUrl.href },
        ...(data?.author_url ? [{ text: author || siteLabel, url: String(data.author_url) }] : []),
      ],
      stats: {
        durationSec,
        thumbnailUrl: thumbnailUrl || undefined,
        videoUrl,
        embedUrl,
      },
      provider: 'oembed_api',
      status: 200,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 3. X / TWITTER POST & THREAD EXTRACTOR
// ============================================================================

async function extractXPostUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const host = parsedUrl.hostname.toLowerCase().replace(/^(www|mobile)\./, '');
  if (!['x.com', 'twitter.com', 'fxtwitter.com', 'vxtwitter.com'].includes(host)) {
    return null;
  }

  const match = parsedUrl.pathname.match(/^\/([a-zA-Z0-9_]{1,30})\/status\/(\d{5,25})/);
  if (!match) return null;

  const [, handle, id] = match;

  try {
    const fxRes = await fetch(
      `https://api.fxtwitter.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(id)}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'Kinich-Reader/2.0' },
        signal: AbortSignal.timeout(Math.min(7500, timeoutMs)),
      }
    );

    if (fxRes.ok) {
      const payload: any = await fxRes.json().catch(() => null);
      const t = payload?.tweet;
      if (t && typeof t === 'object') {
        const authorHandle = String(t.author?.screen_name || handle).replace(/^@+/, '');
        const rawAuthorName = String(t.author?.name || '')
          .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
          .trim();
        const hasReadableChars = /[A-Za-z0-9\p{L}\p{N}]/u.test(rawAuthorName);
        const authorName = hasReadableChars ? rawAuthorName : authorHandle;
        const text = String(t.text || '').trim();
        const articleTitle = typeof t.article?.title === 'string' ? t.article.title.trim() : '';
        const articleBody =
          typeof t.article?.preview_text === 'string'
            ? t.article.preview_text.trim()
            : typeof t.article?.content === 'string'
            ? t.article.content.trim()
            : '';

        const title =
          articleTitle ||
          (authorName.toLowerCase() === authorHandle.toLowerCase()
            ? `@${authorHandle} on X`
            : `${authorName} (@${authorHandle}) on X`);
        const links: ExtractedLink[] = [];
        let md = `# ${title}\n\n`;
        md += `**Author**: ${authorName} ([@${authorHandle}](https://x.com/${authorHandle}))`;
        if (t.created_at) md += ` · **Posted**: ${String(t.created_at)}`;
        md += `\n\n`;

        const metricBits: string[] = [];
        if (typeof t.likes === 'number') metricBits.push(`**Likes**: ${t.likes.toLocaleString()}`);
        if (typeof t.retweets === 'number') metricBits.push(`**Reposts**: ${t.retweets.toLocaleString()}`);
        if (typeof t.replies === 'number') metricBits.push(`**Replies**: ${t.replies.toLocaleString()}`);
        if (typeof t.views === 'number') metricBits.push(`**Views**: ${t.views.toLocaleString()}`);
        if (metricBits.length > 0) md += `${metricBits.join(' · ')}\n\n`;

        md += `---\n\n`;
        if (text) md += `${text}\n\n`;
        if (articleBody && articleBody !== text) {
          md += `## Long-form Article\n\n${articleBody}\n\n`;
        }

        const mediaItems: ExtractedMediaItem[] = [];
        const photos = Array.isArray(t.media?.photos) ? t.media.photos : [];
        for (const p of photos) {
          if (p?.url && validateSafePublicUrl(p.url).valid) {
            const alt = String(p.altText || 'Post image').replace(/[\r\n]+/g, ' ');
            md += `![${alt}](${p.url})\n\n`;
            links.push({ text: alt, url: p.url });
            mediaItems.push({
              type: 'photo',
              url: p.url,
              thumbnailUrl: p.url,
              width: typeof p.width === 'number' ? p.width : undefined,
              height: typeof p.height === 'number' ? p.height : undefined,
            });
          }
        }

        const videos = Array.isArray(t.media?.videos) ? t.media.videos : [];
        let primaryVideoUrl: string | undefined;
        let primaryVideoThumb: string | undefined;
        let primaryVideoDuration: number | undefined;
        for (const v of videos) {
          let chosenUrl: string | undefined;
          if (Array.isArray(v?.variants) && v.variants.length > 0) {
            const mp4Variants = v.variants
              .filter(
                (vr: any) =>
                  typeof vr?.url === 'string' &&
                  validateSafePublicUrl(vr.url).valid &&
                  (String(vr.content_type || vr.type || '').toLowerCase().includes('mp4') ||
                    /\.mp4(\?|$)/i.test(vr.url))
              )
              .sort((a: any, b: any) => (Number(b?.bitrate) || 0) - (Number(a?.bitrate) || 0));
            if (mp4Variants[0]?.url) chosenUrl = mp4Variants[0].url;
          }
          if (!chosenUrl && v?.url && validateSafePublicUrl(v.url).valid) {
            chosenUrl = v.url;
          }
          if (chosenUrl) {
            const thumb =
              v.thumbnail_url && validateSafePublicUrl(v.thumbnail_url).valid
                ? v.thumbnail_url
                : undefined;
            const dur =
              typeof v.duration === 'number' && Number.isFinite(v.duration)
                ? Math.round(v.duration)
                : undefined;
            if (!primaryVideoUrl) {
              primaryVideoUrl = chosenUrl;
              primaryVideoThumb = thumb;
              primaryVideoDuration = dur;
            }
            mediaItems.push({
              type: v.type === 'gif' ? 'gif' : 'video',
              url: chosenUrl,
              thumbnailUrl: thumb,
              durationSec: dur,
              width: typeof v.width === 'number' ? v.width : undefined,
              height: typeof v.height === 'number' ? v.height : undefined,
            });
            md += `**Attached Video**: [Watch Media Stream](${chosenUrl})\n\n`;
            links.push({ text: 'Attached Video', url: chosenUrl });
          }
        }

        if (t.quote && typeof t.quote === 'object') {
          const qAuthor = t.quote.author?.screen_name || 'user';
          const qText = String(t.quote.text || '').trim();
          if (qText) {
            md += `> **Quoted @${qAuthor}**: ${qText}\n\n`;
          }
        }

        md = md.slice(0, 65_000);
        const outline = extractMarkdownOutline(md);

        const authorAvatar =
          t.author?.avatar_url && validateSafePublicUrl(t.author.avatar_url).valid
            ? t.author.avatar_url
            : undefined;
        const verified = Boolean(t.author?.verification?.verified || t.author?.verified);

        return {
          ok: true,
          url: parsedUrl.href,
          canonicalUrl: t.url || `https://x.com/${authorHandle}/status/${id}`,
          title,
          description: text.slice(0, 300),
          author: `${authorName} (@${authorHandle})`,
          siteName: 'X',
          publishedTime: t.created_at ? String(t.created_at) : undefined,
          sourceType: 'social_x',
          content: md,
          plainText: stripMarkdownToPlainText(md),
          ...outline,
          links,
          stats: {
            handle: authorHandle,
            authorAvatar,
            verified,
            videoUrl: primaryVideoUrl,
            thumbnailUrl: primaryVideoThumb || mediaItems[0]?.thumbnailUrl,
            durationSec: primaryVideoDuration,
            mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
            likes: typeof t.likes === 'number' ? t.likes : undefined,
            reposts: typeof t.retweets === 'number' ? t.retweets : undefined,
            commentsCount: typeof t.replies === 'number' ? t.replies : undefined,
            views: typeof t.views === 'number' ? t.views : undefined,
          },
          provider: 'fxtwitter_api',
          status: 200,
        };
      }
    }
  } catch {}

  // Fallback to official Twitter publish oEmbed API
  try {
    const oRes = await fetch(
      `https://publish.twitter.com/oembed?url=${encodeURIComponent(parsedUrl.href)}`,
      { signal: AbortSignal.timeout(Math.min(5000, timeoutMs)) }
    );
    if (oRes.ok) {
      const oData: any = await oRes.json();
      const rawHtml = String(oData?.html || '');
      if (rawHtml) {
        const dom = new JSDOM(rawHtml);
        const cleanText = (dom.window.document.body.textContent || '').replace(/\s+/g, ' ').trim();
        const author = String(oData?.author_name || `@${handle}`);
        const md = `# ${author} on X\n\n${cleanText}\n\n[View Post on X](${parsedUrl.href})`;
        const outline = extractMarkdownOutline(md);
        return {
          ok: true,
          url: parsedUrl.href,
          canonicalUrl: oData?.url || parsedUrl.href,
          title: `${author} on X`,
          author,
          siteName: 'X',
          sourceType: 'social_x',
          content: md,
          plainText: cleanText,
          ...outline,
          links: [{ text: 'View Post on X', url: oData?.url || parsedUrl.href }],
          stats: { handle },
          provider: 'oembed_api',
          status: 200,
        };
      }
    }
  } catch {}

  return null;
}

// ============================================================================
// 4. REDDIT THREAD & SUBREDDIT EXTRACTOR
// ============================================================================

async function extractRedditUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const host = parsedUrl.hostname.toLowerCase().replace(/^(www|old|new|m)\./, '');
  if (host !== 'reddit.com' && host !== 'redd.it') return null;

  let resolvedUrl = parsedUrl;
  // Resolve shortlinks (`redd.it` or `/r/sub/s/...`) safely
  if (host === 'redd.it' || /\/s\/[a-z0-9]+/i.test(parsedUrl.pathname)) {
    try {
      const headRes = await fetch(parsedUrl.href, {
        headers: { 'User-Agent': DEFAULT_BROWSER_UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(Math.min(5000, timeoutMs)),
      });
      if (headRes.url) {
        const safe = validateSafePublicUrl(headRes.url);
        if (!safe.valid || !safe.url) return null;
        resolvedUrl = safe.url;
      }
    } catch {}
  }

  const cleanPath = resolvedUrl.pathname.replace(/\/+$/, '') || '/';
  const jsonTargets = [
    `https://www.reddit.com${cleanPath}.json?limit=15&raw_json=1`,
    `https://old.reddit.com${cleanPath}.json?limit=15&raw_json=1`,
  ];

  for (const endpoint of jsonTargets) {
    try {
      const rRes = await fetch(endpoint, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'KinichResearchApp/2.0 (by /u/kinich_reader)',
        },
        signal: AbortSignal.timeout(Math.min(7500, timeoutMs)),
      });
      if (!rRes.ok) continue;

      const json: any = await rRes.json().catch(() => null);
      if (!json) continue;

      // Single Post Thread: Array `[postListing, commentsListing]`
      if (Array.isArray(json) && json[0]?.data?.children?.[0]?.data) {
        const post = json[0].data.children[0].data;
        const commentsListing = json[1]?.data?.children || [];
        const subreddit = String(post.subreddit || 'reddit');
        const title = String(post.title || 'Reddit Discussion');
        const author = String(post.author || 'deleted');
        const selftext = String(post.selftext || '').trim();
        const linkedUrl =
          typeof post.url === 'string' && !post.is_self && validateSafePublicUrl(post.url).valid
            ? post.url
            : '';

        let md = `# ${title}\n\n`;
        md += `**r/${subreddit}** · **Posted by** u/${author} · **Score**: ${Number(
          post.score ?? post.ups ?? 0
        ).toLocaleString()} · **Comments**: ${Number(post.num_comments ?? 0).toLocaleString()}\n\n`;
        if (post.link_flair_text) md += `**Flair**: ${post.link_flair_text}\n\n`;
        if (linkedUrl) md += `**Linked Source**: [${linkedUrl}](${linkedUrl})\n\n`;
        if (selftext) md += `---\n\n${selftext}\n\n`;

        const commentLines: string[] = [];
        const collectComments = (children: any[], depth = 0) => {
          if (!Array.isArray(children) || depth > 2 || commentLines.length >= 20) return;
          for (const ch of children) {
            if (commentLines.length >= 20) break;
            if (ch?.kind !== 't1' || !ch.data?.body) continue;
            const cBody = String(ch.data.body).trim();
            if (!cBody || cBody === '[deleted]' || cBody === '[removed]') continue;
            const prefix = depth === 0 ? '### ' : '#### ↳ ';
            const scoreStr =
              typeof ch.data.ups === 'number' ? ` (${ch.data.ups} pts)` : '';
            commentLines.push(
              `${prefix}u/${ch.data.author || 'redditor'}${scoreStr}\n\n${cBody}\n`
            );
            if (ch.data.replies?.data?.children) {
              collectComments(ch.data.replies.data.children, depth + 1);
            }
          }
        };
        collectComments(commentsListing, 0);

        if (commentLines.length > 0) {
          md += `## Top Comments\n\n${commentLines.join('\n')}`;
        }

        md = md.slice(0, 65_000);
        const outline = extractMarkdownOutline(md);

        const redditVideoUrlRaw = String(
          post.secure_media?.reddit_video?.fallback_url ||
            post.media?.reddit_video?.fallback_url ||
            post.preview?.reddit_video_preview?.fallback_url ||
            ''
        ).trim();
        const redditVideoUrl =
          redditVideoUrlRaw && validateSafePublicUrl(redditVideoUrlRaw).valid
            ? redditVideoUrlRaw
            : undefined;
        const redditDuration =
          typeof post.secure_media?.reddit_video?.duration === 'number'
            ? post.secure_media.reddit_video.duration
            : undefined;
        const redditThumb =
          typeof post.thumbnail === 'string' && validateSafePublicUrl(post.thumbnail).valid
            ? post.thumbnail
            : undefined;

        return {
          ok: true,
          url: parsedUrl.href,
          canonicalUrl: `https://www.reddit.com${post.permalink || cleanPath}`,
          title,
          description: selftext.slice(0, 300) || `r/${subreddit} post by u/${author}`,
          author: `u/${author}`,
          siteName: `r/${subreddit}`,
          publishedTime:
            typeof post.created_utc === 'number'
              ? new Date(post.created_utc * 1000).toISOString()
              : undefined,
          sourceType: 'social_reddit',
          content: md,
          plainText: stripMarkdownToPlainText(md),
          ...outline,
          links: linkedUrl ? [{ text: linkedUrl, url: linkedUrl }] : [],
          stats: {
            subreddit,
            videoUrl: redditVideoUrl,
            thumbnailUrl: redditThumb,
            durationSec: redditDuration,
            mediaItems: redditVideoUrl
              ? [{ type: 'video', url: redditVideoUrl, thumbnailUrl: redditThumb, durationSec: redditDuration }]
              : undefined,
            score: typeof post.score === 'number' ? post.score : post.ups,
            commentsCount: typeof post.num_comments === 'number' ? post.num_comments : undefined,
          },
          provider: 'reddit_json',
          status: 200,
        };
      }

      // Subreddit Feed Listing (`reddit.com/r/MachineLearning`)
      const listingChildren = json?.data?.children;
      if (Array.isArray(listingChildren) && listingChildren.length > 0) {
        const subMatch = cleanPath.match(/\/r\/([^/]+)/i);
        const subreddit = subMatch ? subMatch[1] : 'reddit';
        let md = `# r/${subreddit}\n\n`;
        const links: ExtractedLink[] = [];

        for (const child of listingChildren.slice(0, 15)) {
          const d = child?.data;
          if (!d?.title) continue;
          const postUrl = d.permalink
            ? `https://www.reddit.com${d.permalink}`
            : d.url || parsedUrl.href;
          md += `## [${d.title}](${postUrl})\n\n`;
          md += `u/${d.author || 'user'} · ${Number(d.ups ?? 0).toLocaleString()} upvotes · ${Number(
            d.num_comments ?? 0
          ).toLocaleString()} comments\n\n`;
          if (d.selftext) {
            md += `${String(d.selftext).slice(0, 420).trim()}\n\n`;
          } else if (d.url && d.url !== postUrl) {
            md += `Link: [${d.url}](${d.url})\n\n`;
          }
          links.push({ text: String(d.title).slice(0, 100), url: postUrl });
        }

        md = md.slice(0, 65_000);
        const outline = extractMarkdownOutline(md);

        return {
          ok: true,
          url: parsedUrl.href,
          canonicalUrl: resolvedUrl.href,
          title: `r/${subreddit} — Top Posts`,
          siteName: 'Reddit',
          sourceType: 'social_reddit',
          content: md,
          plainText: stripMarkdownToPlainText(md),
          ...outline,
          links,
          stats: { subreddit },
          provider: 'reddit_json',
          status: 200,
        };
      }
    } catch {}
  }

  return null;
}

// ============================================================================
// 5. BLUESKY & MASTODON EXTRACTORS
// ============================================================================

async function extractBlueskyUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'bsky.app') return null;

  const match = parsedUrl.pathname.match(/^\/profile\/([^/]+)\/post\/([a-z0-9]+)/i);
  if (!match) return null;

  const [, actor, rkey] = match;
  const atUri = `at://${actor}/app.bsky.feed.post/${rkey}`;

  try {
    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(
        atUri
      )}&depth=4`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.min(6500, timeoutMs)),
      }
    );
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const post = data?.thread?.post;
    if (!post?.record) return null;

    const authorName = String(post.author?.displayName || post.author?.handle || actor);
    const handle = String(post.author?.handle || actor);
    const text = String(post.record?.text || '').trim();
    const createdAt = post.record?.createdAt ? String(post.record.createdAt) : '';

    let md = `# ${authorName} (@${handle}) on Bluesky\n\n`;
    const metrics: string[] = [];
    if (typeof post.likeCount === 'number') metrics.push(`**Likes**: ${post.likeCount}`);
    if (typeof post.repostCount === 'number') metrics.push(`**Reposts**: ${post.repostCount}`);
    if (typeof post.replyCount === 'number') metrics.push(`**Replies**: ${post.replyCount}`);
    if (metrics.length > 0) md += `${metrics.join(' · ')}\n\n`;
    md += `---\n\n${text}\n\n`;

    const links: ExtractedLink[] = [];
    if (post.embed?.external?.uri) {
      md += `**Shared Link**: [${post.embed.external.title || post.embed.external.uri}](${
        post.embed.external.uri
      })\n\n`;
      links.push({
        text: post.embed.external.title || post.embed.external.uri,
        url: post.embed.external.uri,
      });
    }
    if (Array.isArray(post.embed?.images)) {
      for (const img of post.embed.images) {
        if (img?.fullsize) {
          md += `![${img.alt || 'Bluesky attachment'}](${img.fullsize})\n\n`;
        }
      }
    }

    const replies = Array.isArray(data?.thread?.replies) ? data.thread.replies : [];
    if (replies.length > 0) {
      md += `## Replies\n\n`;
      for (const r of replies.slice(0, 8)) {
        const rp = r?.post;
        if (!rp?.record?.text) continue;
        md += `### @${rp.author?.handle || 'user'}\n\n${String(rp.record.text).trim()}\n\n`;
      }
    }

    md = md.slice(0, 60_000);
    const outline = extractMarkdownOutline(md);

    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: parsedUrl.href,
      title: `${authorName} (@${handle}) on Bluesky`,
      description: text.slice(0, 280),
      author: `${authorName} (@${handle})`,
      siteName: 'Bluesky',
      publishedTime: createdAt,
      sourceType: 'social_bluesky',
      content: md,
      plainText: stripMarkdownToPlainText(md),
      ...outline,
      links,
      stats: {
        handle,
        likes: post.likeCount,
        reposts: post.repostCount,
        commentsCount: post.replyCount,
      },
      provider: 'bsky_api',
      status: 200,
    };
  } catch {
    return null;
  }
}

async function extractMastodonUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const m = parsedUrl.pathname.match(/^\/@[^/]+\/(\d{6,24})\/?$/) ||
            parsedUrl.pathname.match(/^\/users\/[^/]+\/statuses\/(\d{6,24})\/?$/);
  if (!m?.[1]) return null;

  const statusId = m[1];
  const apiUrl = `${parsedUrl.origin}/api/v1/statuses/${statusId}`;
  if (!validateSafePublicUrl(apiUrl).valid) return null;

  try {
    const res = await fetch(apiUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(Math.min(5000, timeoutMs)),
    });
    if (!res.ok) return null;
    const status: any = await res.json().catch(() => null);
    if (!status?.content) return null;

    const td = createTurndownService(parsedUrl.origin);
    const bodyMd = cleanPostMarkdown(td.turndown(String(status.content)));
    const authorName = String(status.account?.display_name || status.account?.acct || 'Mastodon User');
    const handle = String(status.account?.acct || '');
    const md = `# ${authorName} (@${handle})\n\n**Favourites**: ${Number(
      status.favourites_count ?? 0
    )} · **Boosts**: ${Number(status.reblogs_count ?? 0)} · **Replies**: ${Number(
      status.replies_count ?? 0
    )}\n\n---\n\n${bodyMd}`;

    const outline = extractMarkdownOutline(md);
    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: status.url || parsedUrl.href,
      title: `${authorName} on ${parsedUrl.hostname}`,
      author: authorName,
      siteName: parsedUrl.hostname,
      publishedTime: status.created_at || '',
      sourceType: 'social_post',
      content: md,
      plainText: stripMarkdownToPlainText(md),
      ...outline,
      links: [],
      stats: {
        handle,
        likes: status.favourites_count,
        reposts: status.reblogs_count,
        commentsCount: status.replies_count,
      },
      provider: 'direct_http',
      status: 200,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 6. PDF DOCUMENT EXTRACTOR (pdfjs-dist)
// ============================================================================

async function extractPdfBuffer(
  bytes: Uint8Array,
  parsedUrl: URL,
  finalUrl: string,
  status = 200
): Promise<ExtractedUrlPayload | null> {
  try {
    const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({
      data: bytes,
      useWorkerFetch: false,
      isEvalSupported: false,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = Number(pdfDoc.numPages || 0);
    if (totalPages === 0) return null;

    let pdfMetaTitle = '';
    let pdfMetaAuthor = '';
    try {
      const meta = await pdfDoc.getMetadata();
      const info = meta?.info as Record<string, any> | undefined;
      if (info?.Title && typeof info.Title === 'string') pdfMetaTitle = info.Title.trim();
      if (info?.Author && typeof info.Author === 'string') pdfMetaAuthor = info.Author.trim();
    } catch {}

    const pagesToRead = Math.min(totalPages, MAX_PDF_PAGES);
    const pageSections: string[] = [];
    let totalChars = 0;

    for (let p = 1; p <= pagesToRead; p++) {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      const pageText = (tc.items || [])
        .map((it: any) => (typeof it?.str === 'string' ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        pageSections.push(`## Page ${p}\n\n${pageText}`);
        totalChars += pageText.length;
        if (totalChars >= 62_000) break;
      }
    }

    if (pageSections.length === 0) {
      return null;
    }

    const fileName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'document.pdf');
    const title = pdfMetaTitle || fileName;
    let md = `# ${title}\n\n`;
    const metaParts: string[] = [`**Document**: PDF`, `**Pages**: ${totalPages}`];
    if (pdfMetaAuthor) metaParts.push(`**Author**: ${pdfMetaAuthor}`);
    if (totalPages > MAX_PDF_PAGES) metaParts.push(`**Extracted**: First ${MAX_PDF_PAGES} pages`);
    md += `${metaParts.join(' · ')}\n\n---\n\n${pageSections.join('\n\n')}`.slice(0, 70_000);

    const outline = extractMarkdownOutline(md);

    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: finalUrl,
      title,
      author: pdfMetaAuthor,
      siteName: new URL(finalUrl).hostname.replace(/^www\./, ''),
      sourceType: 'pdf',
      content: md,
      plainText: stripMarkdownToPlainText(md),
      ...outline,
      links: [{ text: 'Open Original PDF', url: finalUrl }],
      stats: { pages: totalPages },
      provider: 'pdfjs',
      status,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 7. EXISTING HARDCORE SPECIALISTS (GitHub, arXiv, Wikipedia, Hacker News)
// ============================================================================

async function extractGithubUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const host = parsedUrl.hostname.toLowerCase();

  if (host === 'gist.github.com') {
    const parts = parsedUrl.pathname.split('/').filter(Boolean);
    const gistId = parts[parts.length - 1];
    if (gistId && /^[a-f0-9]+$/i.test(gistId)) {
      const res = await fetch(`https://api.github.com/gists/${gistId}`, {
        headers: GITHUB_HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const gist: any = await res.json();
        const files = Object.values(gist.files || {}) as any[];
        const sections = files.map((f) => {
          const ext = String(f.filename || '').split('.').pop()?.toLowerCase() || '';
          const lang = EXT_TO_LANG[ext] || String(f.language || '').toLowerCase();
          if (ext === 'md' || ext === 'markdown') {
            return `## ${f.filename}\n\n${f.content || ''}`;
          }
          return `## ${f.filename}\n\n\`\`\`${lang}\n${f.content || ''}\n\`\`\``;
        });
        const md = `# ${gist.description || `Gist ${gistId}`}\n\n${sections.join('\n\n---\n\n')}`.slice(
          0,
          65_000
        );
        const outline = extractMarkdownOutline(md);
        return {
          ok: true,
          url: parsedUrl.href,
          canonicalUrl: parsedUrl.href,
          title: gist.description || `Gist ${gistId}`,
          author: gist.owner?.login || '',
          siteName: 'GitHub Gist',
          publishedTime: gist.updated_at || gist.created_at || '',
          sourceType: 'github_gist',
          content: md,
          plainText: stripMarkdownToPlainText(md),
          ...outline,
          links: [],
          provider: 'github_api',
          status: 200,
        };
      }
    }
    return null;
  }

  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  const parts = parsedUrl.pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  if (
    ['explore', 'topics', 'trending', 'settings', 'notifications', 'search', 'marketplace'].includes(
      owner.toLowerCase()
    )
  ) {
    return null;
  }

  if (parts[2] === 'blob' && parts.length >= 5) {
    const branch = parts[3];
    const filePath = parts.slice(4).join('/');
    const rawFileUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
    const rawRes = await fetch(rawFileUrl, {
      headers: { 'User-Agent': 'Kinich-Reader/2.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (rawRes.ok) {
      const rawCode = (await rawRes.text()).slice(0, 65_000);
      const fileName = parts[parts.length - 1];
      const ext = fileName.includes('.')
        ? fileName.split('.').pop()!.toLowerCase()
        : fileName.toLowerCase();
      const lang = EXT_TO_LANG[ext] || '';
      const lineCount = rawCode.split('\n').length;
      const md =
        ext === 'md' || ext === 'markdown' || ext === 'mdx'
          ? rawCode
          : `# ${owner}/${repo} — \`${filePath}\`\n\nBranch: \`${branch}\` · ${lineCount} lines\n\n\`\`\`${lang}\n${rawCode}\n\`\`\``;
      const outline = extractMarkdownOutline(md);
      return {
        ok: true,
        url: parsedUrl.href,
        canonicalUrl: rawFileUrl,
        title: `${fileName} · ${owner}/${repo}`,
        author: owner,
        siteName: 'GitHub',
        sourceType: 'github_file',
        content: md,
        plainText: stripMarkdownToPlainText(md),
        ...outline,
        links: [{ text: 'View Raw File', url: rawFileUrl }],
        stats: { defaultBranch: branch, language: lang || undefined },
        provider: 'github_api',
        status: 200,
      };
    }
  }

  if ((parts[2] === 'issues' || parts[2] === 'pull') && parts[3] && /^\d+$/.test(parts[3])) {
    const num = parts[3];
    const [issueRes, commentsRes] = await Promise.allSettled([
      fetch(`https://api.github.com/repos/${owner}/${repo}/issues/${num}`, {
        headers: GITHUB_HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
      }),
      fetch(`https://api.github.com/repos/${owner}/${repo}/issues/${num}/comments?per_page=15`, {
        headers: GITHUB_HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
      }),
    ]);

    if (issueRes.status === 'fulfilled' && issueRes.value.ok) {
      const issue: any = await issueRes.value.json();
      const comments: any[] =
        commentsRes.status === 'fulfilled' && commentsRes.value.ok
          ? await commentsRes.value.json()
          : [];
      const labels = Array.isArray(issue.labels)
        ? issue.labels.map((l: any) => l.name).filter(Boolean).join(', ')
        : '';

      let md = `# ${issue.title}\n\n`;
      md += `- **Repository**: [${owner}/${repo}](https://github.com/${owner}/${repo})\n`;
      md += `- **State**: ${issue.state || 'open'} · **Author**: @${issue.user?.login || 'unknown'}\n`;
      if (labels) md += `- **Labels**: ${labels}\n`;
      md += `\n---\n\n${issue.body || '*No description provided.*'}`;

      if (Array.isArray(comments) && comments.length > 0) {
        md += `\n\n## Discussion (${comments.length} comments)\n`;
        for (const c of comments.slice(0, 12)) {
          md += `\n### @${c.user?.login || 'user'}\n\n${c.body || ''}\n`;
        }
      }

      md = md.slice(0, 65_000);
      const outline = extractMarkdownOutline(md);
      return {
        ok: true,
        url: parsedUrl.href,
        canonicalUrl: issue.html_url || parsedUrl.href,
        title: `${issue.title} (#${num}) · ${owner}/${repo}`,
        author: issue.user?.login || owner,
        siteName: 'GitHub',
        publishedTime: issue.created_at || '',
        sourceType: 'github_issue',
        content: md,
        plainText: stripMarkdownToPlainText(md),
        ...outline,
        stats: { commentsCount: comments.length },
        provider: 'github_api',
        status: 200,
      };
    }
  }

  const treeBranch = parts[2] === 'tree' && parts[3] ? parts[3] : '';
  const treePath = parts[2] === 'tree' && parts.length > 4 ? parts.slice(4).join('/') : '';

  const [metaRes, readmeRes, treeRes, langsRes] = await Promise.allSettled([
    fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: GITHUB_HEADERS,
      signal: AbortSignal.timeout(Math.min(4500, timeoutMs)),
    }),
    fetch(
      treePath
        ? `https://api.github.com/repos/${owner}/${repo}/readme/${treePath}${treeBranch ? `?ref=${encodeURIComponent(treeBranch)}` : ''}`
        : `https://api.github.com/repos/${owner}/${repo}/readme`,
      {
        headers: { ...GITHUB_HEADERS, Accept: 'application/vnd.github.v3.raw' },
        signal: AbortSignal.timeout(Math.min(5000, timeoutMs)),
      }
    ),
    fetch(
      `https://api.github.com/repos/${owner}/${repo}/contents/${treePath}${treeBranch ? `?ref=${encodeURIComponent(treeBranch)}` : ''}`,
      {
        headers: GITHUB_HEADERS,
        signal: AbortSignal.timeout(Math.min(4500, timeoutMs)),
      }
    ),
    fetch(`https://api.github.com/repos/${owner}/${repo}/languages`, {
      headers: GITHUB_HEADERS,
      signal: AbortSignal.timeout(Math.min(4000, timeoutMs)),
    }),
  ]);

  const meta =
    metaRes.status === 'fulfilled' && metaRes.value.ok ? ((await metaRes.value.json()) as any) : null;
  const readmeText =
    readmeRes.status === 'fulfilled' && readmeRes.value.ok ? await readmeRes.value.text() : '';
  const contentsJson =
    treeRes.status === 'fulfilled' && treeRes.value.ok ? await treeRes.value.json() : null;
  const langsJson =
    langsRes.status === 'fulfilled' && langsRes.value.ok ? await langsRes.value.json() : null;

  if (!meta && !readmeText && !Array.isArray(contentsJson)) {
    return null;
  }

  let languages: Array<{ name: string; bytes: number; percent: number }> | undefined;
  if (langsJson && typeof langsJson === 'object' && !Array.isArray(langsJson)) {
    const entries = Object.entries(langsJson as Record<string, number>);
    const totalBytes = entries.reduce((sum, [, v]) => sum + Number(v || 0), 0);
    if (totalBytes > 0) {
      languages = entries
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 6)
        .map(([name, bytes]) => ({
          name,
          bytes: Number(bytes),
          percent: Math.round((Number(bytes) / totalBytes) * 1000) / 10,
        }));
    }
  }

  const fileTree: string[] = Array.isArray(contentsJson)
    ? contentsJson
        .slice(0, 45)
        .sort((a: any, b: any) =>
          a.type === b.type
            ? String(a.name).localeCompare(String(b.name))
            : a.type === 'dir'
            ? -1
            : 1
        )
        .map((entry: any) => `${entry.type === 'dir' ? '📁 ' : '📄 '}${entry.name}`)
    : [];

  const fileLinks: ExtractedLink[] = Array.isArray(contentsJson)
    ? contentsJson
        .slice(0, 30)
        .filter((e: any) => e.html_url && e.name)
        .map((e: any) => ({ text: e.name, url: e.html_url }))
    : [];

  let headerMd = `# ${owner}/${repo}${treePath ? `/${treePath}` : ''}\n\n`;
  if (meta?.description) {
    headerMd += `> ${meta.description}\n\n`;
  }
  const metaParts: string[] = [];
  if (meta) {
    metaParts.push(`**Stars**: ${(meta.stargazers_count ?? 0).toLocaleString()}`);
    metaParts.push(`**Forks**: ${(meta.forks_count ?? 0).toLocaleString()}`);
    if (meta.language) metaParts.push(`**Primary Language**: ${meta.language}`);
    if (meta.license?.spdx_id) metaParts.push(`**License**: ${meta.license.spdx_id}`);
    if (meta.default_branch) metaParts.push(`**Default Branch**: \`${meta.default_branch}\``);
  }
  if (metaParts.length > 0) {
    headerMd += `${metaParts.join(' · ')}\n`;
  }
  if (Array.isArray(meta?.topics) && meta.topics.length > 0) {
    headerMd += `\n**Topics**: ${meta.topics.join(', ')}\n`;
  }
  if (fileTree.length > 0) {
    headerMd += `\n## Repository Structure\n\n\`\`\`text\n${fileTree.join('\n')}\n\`\`\`\n`;
  }

  const fullMd = `${headerMd}${readmeText?.trim() ? `\n---\n\n${readmeText.trim()}` : ''}`.slice(
    0,
    65_000
  );
  const outline = extractMarkdownOutline(fullMd);

  return {
    ok: true,
    url: parsedUrl.href,
    canonicalUrl: meta?.html_url || parsedUrl.href,
    title: meta?.full_name || `${owner}/${repo}`,
    description: meta?.description || '',
    author: owner,
    siteName: 'GitHub',
    publishedTime: meta?.pushed_at || meta?.updated_at || '',
    sourceType: 'github_repo',
    content: fullMd,
    plainText: stripMarkdownToPlainText(fullMd),
    ...outline,
    links: fileLinks,
    stats: {
      stars: meta?.stargazers_count,
      forks: meta?.forks_count,
      language: meta?.language || undefined,
      license: meta?.license?.spdx_id || undefined,
      topics: Array.isArray(meta?.topics) ? meta.topics : undefined,
      defaultBranch: treeBranch || meta?.default_branch || 'main',
      fileTree,
      languages,
    },
    provider: 'github_api',
    status: 200,
  };
}

async function extractArxivUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const match = parsedUrl.href.match(
    /^https?:\/\/(?:export\.|ar5iv\.labs\.)?arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/\d{7})(?:\.pdf)?/i
  );
  if (!match?.[1]) return null;
  const arxivId = match[1];

  const [atomRes, htmlRes] = await Promise.allSettled([
    fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`, {
      headers: { 'User-Agent': 'Kinich-Reader/2.0' },
      signal: AbortSignal.timeout(timeoutMs),
    }),
    fetch(`https://arxiv.org/html/${encodeURIComponent(arxivId)}`, {
      headers: { 'User-Agent': DEFAULT_BROWSER_UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(Math.min(5500, timeoutMs)),
    }),
  ]);

  let title = `arXiv:${arxivId}`;
  let abstract = '';
  let authors: string[] = [];
  let publishedTime = '';
  let categories: string[] = [];

  if (atomRes.status === 'fulfilled' && atomRes.value.ok) {
    const xml = await atomRes.value.text();
    const dom = new JSDOM(xml, { contentType: 'text/xml' });
    const entry = dom.window.document.querySelector('entry');
    if (entry) {
      title = (entry.querySelector('title')?.textContent || title).replace(/\s+/g, ' ').trim();
      abstract = (entry.querySelector('summary')?.textContent || '').replace(/\s+/g, ' ').trim();
      publishedTime = (entry.querySelector('published')?.textContent || '').trim();
      authors = Array.from(entry.querySelectorAll('author > name') as NodeListOf<Element>)
        .map((n: Element) => (n.textContent || '').trim())
        .filter(Boolean);
      categories = Array.from(entry.querySelectorAll('category') as NodeListOf<Element>)
        .map((c: Element) => c.getAttribute('term') || '')
        .filter(Boolean);
    }
  }

  let bodyMd = '';
  if (htmlRes.status === 'fulfilled' && htmlRes.value.ok) {
    const html = await htmlRes.value.text();
    const dom = new JSDOM(html, { url: `https://arxiv.org/html/${arxivId}` });
    const doc = dom.window.document;
    pruneBoilerplateDom(doc);
    const articleRoot = doc.querySelector('article.ltx_document, main, article, body');
    if (articleRoot) {
      const td = createTurndownService(`https://arxiv.org/html/${arxivId}`);
      bodyMd = cleanPostMarkdown(td.turndown(articleRoot.innerHTML));
    }
  }

  if (!abstract && !bodyMd) return null;

  let md = `# ${title}\n\n`;
  if (authors.length > 0) md += `**Authors**: ${authors.join(', ')}\n\n`;
  if (categories.length > 0) md += `**Categories**: ${categories.join(' · ')} · **arXiv ID**: \`${arxivId}\`\n\n`;
  if (publishedTime) md += `**Published**: ${publishedTime.slice(0, 10)} · [PDF](https://arxiv.org/pdf/${arxivId}.pdf)\n\n`;
  md += `---\n\n`;
  if (abstract) md += `## Abstract\n\n${abstract}\n\n`;
  if (bodyMd && bodyMd.length > 350) {
    md += `## Full Paper Sections\n\n${bodyMd}`;
  }

  md = md.slice(0, 75_000);
  const outline = extractMarkdownOutline(md);

  return {
    ok: true,
    url: parsedUrl.href,
    canonicalUrl: `https://arxiv.org/abs/${arxivId}`,
    title,
    description: abstract.slice(0, 320),
    author: authors.slice(0, 4).join(', '),
    siteName: 'arXiv',
    publishedTime,
    sourceType: 'arxiv',
    content: md,
    plainText: stripMarkdownToPlainText(md),
    ...outline,
    links: [
      { text: 'arXiv Abstract', url: `https://arxiv.org/abs/${arxivId}` },
      { text: 'Download PDF', url: `https://arxiv.org/pdf/${arxivId}.pdf` },
    ],
    stats: { arxivId, authors, categories },
    provider: 'arxiv_api',
    status: 200,
  };
}

async function extractWikipediaUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const hostMatch = parsedUrl.hostname.match(/^([a-z]{2,3})\.wikipedia\.org$/i);
  const pathMatch = parsedUrl.pathname.match(/^\/wiki\/(.+)$/);
  if (!hostMatch || !pathMatch) return null;

  const lang = hostMatch[1].toLowerCase();
  const pageSlug = pathMatch[1];

  const [summaryRes, htmlRes] = await Promise.allSettled([
    fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${pageSlug}`, {
      headers: { 'User-Agent': 'Kinich-Reader/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    }),
    fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/html/${pageSlug}`, {
      headers: { 'User-Agent': 'Kinich-Reader/2.0', Accept: 'text/html' },
      signal: AbortSignal.timeout(timeoutMs),
    }),
  ]);

  const summary =
    summaryRes.status === 'fulfilled' && summaryRes.value.ok
      ? ((await summaryRes.value.json()) as any)
      : null;

  let htmlBody = '';
  if (htmlRes.status === 'fulfilled' && htmlRes.value.ok) {
    htmlBody = await htmlRes.value.text();
  }
  if (!htmlBody && !summary?.extract) return null;

  const title = summary?.title || decodeURIComponent(pageSlug).replace(/_/g, ' ');
  let md = `# ${title}\n\n`;
  if (summary?.description) {
    md += `> ${summary.description}\n\n`;
  }

  let links: ExtractedLink[] = [];
  if (htmlBody) {
    const dom = new JSDOM(htmlBody, { url: parsedUrl.href });
    const doc = dom.window.document;
    pruneBoilerplateDom(doc);
    doc
      .querySelectorAll('.mw-ref, sup.reference, .reflist, .refbegin, style, link, .shortdescription, .portalbox')
      .forEach((el: Element) => el.remove());

    const td = createTurndownService(parsedUrl.href);
    const converted = cleanPostMarkdown(td.turndown(doc.body.innerHTML));
    md += converted;
    links = extractTopLinks(doc, md, parsedUrl.href);
  } else if (summary?.extract) {
    md += summary.extract;
  }

  md = md.slice(0, 70_000);
  const outline = extractMarkdownOutline(md);
  return {
    ok: true,
    url: parsedUrl.href,
    canonicalUrl: summary?.content_urls?.desktop?.page || parsedUrl.href,
    title,
    description: summary?.description || summary?.extract?.slice(0, 280) || '',
    siteName: 'Wikipedia',
    publishedTime: summary?.timestamp || '',
    sourceType: 'wikipedia',
    content: md,
    plainText: stripMarkdownToPlainText(md),
    ...outline,
    links,
    provider: 'wikipedia_rest',
    status: 200,
  };
}

async function extractHackerNewsUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  if (parsedUrl.hostname !== 'news.ycombinator.com') return null;
  const itemId = parsedUrl.searchParams.get('id');
  if (!itemId || !/^\d+$/.test(itemId)) return null;

  const itemRes = await fetch(`https://hacker-news.firebaseio.com/v0/item/${itemId}.json`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!itemRes.ok) return null;
  const item: any = await itemRes.json();
  if (!item) return null;

  const kids = Array.isArray(item.kids) ? item.kids.slice(0, 10) : [];
  const childComments = await Promise.all(
    kids.map(async (kidId: number) => {
      try {
        const r = await fetch(`https://hacker-news.firebaseio.com/v0/item/${kidId}.json`, {
          signal: AbortSignal.timeout(2500),
        });
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    })
  );

  const td = createTurndownService(parsedUrl.href);
  let md = `# ${item.title || `Hacker News #${itemId}`}\n\n`;
  md += `**Author**: ${item.by || 'unknown'} · **Points**: ${item.score ?? 0} · **Comments**: ${item.descendants ?? 0}\n\n`;
  if (item.url) md += `**Linked Article**: [${item.url}](${item.url})\n\n`;
  if (item.text) md += `---\n\n${cleanPostMarkdown(td.turndown(item.text))}\n\n`;

  const validComments = childComments.filter((c) => c && c.text && !c.deleted);
  if (validComments.length > 0) {
    md += `## Top Comments\n\n`;
    for (const c of validComments) {
      md += `### @${c.by || 'anon'}\n\n${cleanPostMarkdown(td.turndown(c.text))}\n\n`;
    }
  }

  md = md.slice(0, 60_000);
  const outline = extractMarkdownOutline(md);
  return {
    ok: true,
    url: parsedUrl.href,
    canonicalUrl: parsedUrl.href,
    title: item.title || `HN #${itemId}`,
    author: item.by || '',
    siteName: 'Hacker News',
    sourceType: 'hackernews',
    content: md,
    plainText: stripMarkdownToPlainText(md),
    ...outline,
    links: item.url ? [{ text: item.title || item.url, url: item.url }] : [],
    stats: { score: item.score, commentsCount: item.descendants },
    provider: 'hackernews_api',
    status: 200,
  };
}

// ============================================================================
// 8. HEADLESS CLOUD FALLBACK (`treg.web.extract`)
// ============================================================================

async function tryTregExtractFallback(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const token = getTregToken();
  if (!token) return null;

  try {
    const res = await fetch(`${getTregBaseUrl()}/call/treg.web.extract`, {
      method: 'POST',
      headers: {
        'X-Treg-Token': token,
        'X-Treg-Org': getTregOrg(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: parsedUrl.href }),
      signal: AbortSignal.timeout(Math.min(9000, timeoutMs)),
    });
    if (!res.ok) return null;

    const json: any = await res.json().catch(() => null);
    const out = json?.output ?? json?.data ?? json;
    const rawText = String(
      out?.markdown || out?.content || out?.text || out?.article || ''
    ).trim();
    if (!rawText || rawText.length < 40) return null;

    const title = String(out?.title || parsedUrl.hostname).trim();
    const md = rawText.startsWith('# ') ? rawText : `# ${title}\n\n${rawText}`;
    const trimmed = md.slice(0, 70_000);
    const outline = extractMarkdownOutline(trimmed);

    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: typeof out?.url === 'string' ? out.url : parsedUrl.href,
      title,
      description: typeof out?.description === 'string' ? out.description : undefined,
      author: typeof out?.author === 'string' ? out.author : undefined,
      siteName: parsedUrl.hostname.replace(/^www\./, ''),
      sourceType: /instagram|threads\.net|facebook|linkedin|tiktok/i.test(parsedUrl.hostname)
        ? 'social_post'
        : 'article',
      content: trimmed,
      plainText: stripMarkdownToPlainText(trimmed),
      ...outline,
      links: extractTopLinks(null, trimmed, parsedUrl.href),
      provider: 'treg_extract',
      status: 200,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// REDIRECT WRAPPER UNWRAPPER & PUBMED / PMC SPECIALIST EXTRACTOR
// ============================================================================

export function unwrapRedirectWrapperUrl(parsedUrl: URL): URL {
  let current = parsedUrl;
  for (let hop = 0; hop < 3; hop++) {
    const host = current.hostname.toLowerCase().replace(/^www\./, '');
    const path = current.pathname.toLowerCase();
    let candidate = '';

    if (
      (host === 'google.com' || /^google\.[a-z.]{2,6}$/.test(host)) &&
      path === '/url'
    ) {
      candidate = current.searchParams.get('url') || current.searchParams.get('q') || '';
    } else if (host === 'duckduckgo.com' && path.startsWith('/l/')) {
      candidate = current.searchParams.get('uddg') || '';
    } else if (
      (host === 'l.facebook.com' || host === 'lm.facebook.com') &&
      path === '/l.php'
    ) {
      candidate = current.searchParams.get('u') || '';
    } else if (host === 'l.instagram.com') {
      candidate = current.searchParams.get('u') || '';
    } else if (host === 'linkedin.com' && path.startsWith('/redir/')) {
      candidate = current.searchParams.get('url') || '';
    } else if (host === 'out.reddit.com') {
      candidate = current.searchParams.get('url') || '';
    } else if (host === 'youtube.com' && path === '/redirect') {
      candidate = current.searchParams.get('q') || '';
    } else if (host.endsWith('.safelinks.protection.outlook.com')) {
      candidate = current.searchParams.get('url') || '';
    } else if (host === 'amp.google.com' && path.startsWith('/amp/s/')) {
      candidate = `https://${current.pathname.slice('/amp/s/'.length)}${current.search}`;
    }

    if (!candidate) break;
    let decoded = candidate.trim();
    if (!/^https?:\/\//i.test(decoded)) {
      try {
        decoded = decodeURIComponent(decoded);
      } catch {
        break;
      }
    }
    const safe = validateSafePublicUrl(decoded);
    if (!safe.valid || !safe.url || safe.url.href === current.href) break;
    current = safe.url;
  }
  return current;
}

export function extractClientSideRedirectUrl(rawHtml: string, baseUrl: string): URL | null {
  if (!rawHtml) return null;
  const snippet = rawHtml.slice(0, 12_000);

  // <meta http-equiv="refresh" content="0;url=https://..."> (attribute order independent)
  const metaMatches = snippet.match(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi) || [];
  for (const tag of metaMatches) {
    const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i);
    const urlMatch = contentMatch?.[1]?.match(/url\s*=\s*['"]?([^'";\s>]+)/i);
    if (urlMatch?.[1]) {
      try {
        const resolved = new URL(urlMatch[1].replace(/&amp;/g, '&'), baseUrl).href;
        const safe = validateSafePublicUrl(resolved);
        if (safe.valid && safe.url && safe.url.href !== baseUrl) return safe.url;
      } catch {}
    }
  }

  // Google redirect shim / simple JS redirects (var redirectUrl='...', location.replace('...'))
  const jsPatterns = [
    /var\s+redirectUrl\s*=\s*['"](https?:\/\/[^'"]+)['"]/i,
    /window\.location(?:\.replace|\.assign)?\s*\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i,
    /location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i,
  ];
  for (const pattern of jsPatterns) {
    const m = snippet.match(pattern);
    if (m?.[1]) {
      const cleaned = m[1].replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&').replace(/\\\//g, '/');
      const safe = validateSafePublicUrl(cleaned);
      if (safe.valid && safe.url && safe.url.href !== baseUrl) return safe.url;
    }
  }

  return null;
}

function cleanXmlText(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseEuropePmcFullTextXml(xml: string): string {
  try {
    const dom = new JSDOM(xml, { contentType: 'text/xml' });
    const body = dom.window.document.querySelector('body');
    if (!body) return '';
    const sections = Array.from(body.querySelectorAll(':scope > sec'));
    const parts: string[] = [];

    const renderSec = (sec: Element, depth: number) => {
      const titleEl = sec.querySelector(':scope > title');
      const heading = cleanXmlText(titleEl?.textContent || '');
      if (heading) {
        parts.push(`${'#'.repeat(Math.min(4, Math.max(2, depth)))} ${heading}`);
      }
      for (const child of Array.from(sec.children)) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'p') {
          const text = cleanXmlText(child.textContent || '');
          if (text) parts.push(text);
        } else if (tag === 'sec') {
          renderSec(child, depth + 1);
        } else if (tag === 'list') {
          const items = Array.from(child.querySelectorAll(':scope > list-item'))
            .map((li) => `- ${cleanXmlText(li.textContent || '')}`)
            .filter((s) => s.length > 2);
          if (items.length > 0) parts.push(items.join('\n'));
        }
      }
    };

    if (sections.length > 0) {
      for (const sec of sections) renderSec(sec, 2);
    } else {
      const paras = Array.from(body.querySelectorAll('p'))
        .map((p) => cleanXmlText(p.textContent || ''))
        .filter(Boolean);
      parts.push(...paras);
    }
    return parts.join('\n\n').slice(0, 60_000);
  } catch {
    return '';
  }
}

function formatEuropePmcAbstract(raw: string): string {
  if (!raw) return '';
  // Convert inline HTML headings/tags often returned in Europe PMC abstractText into clean Markdown
  const spaced = raw
    .replace(/<h([1-6])[^>]*>/gi, '\n\n### ')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<b>\s*([^<:]{2,48}):?\s*<\/b>/gi, '\n\n**$1:** ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return spaced;
}

async function extractPmcOrPubmedUrl(
  parsedUrl: URL,
  timeoutMs: number
): Promise<ExtractedUrlPayload | null> {
  const pmcMatch = parsedUrl.href.match(
    /^https?:\/\/(?:www\.)?(?:pmc\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pmc|europepmc\.org)\/articles?\/(?:PMC\/)?(PMC\d+)/i
  );
  const pubmedMatch = parsedUrl.href.match(
    /^https?:\/\/(?:www\.)?pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/?/i
  );

  const pmcid = pmcMatch?.[1]?.toUpperCase() || '';
  const pmid = pubmedMatch?.[1] || '';
  if (!pmcid && !pmid) return null;

  const query = pmcid ? `PMCID:${pmcid}` : `EXT_ID:${pmid} AND SRC:MED`;
  const searchUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core`;

  const [metaRes, xmlRes] = await Promise.allSettled([
    fetch(searchUrl, {
      headers: { 'User-Agent': 'Kinich-Reader/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    }),
    pmcid
      ? fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/${encodeURIComponent(pmcid)}/fullTextXML`, {
          headers: { 'User-Agent': 'Kinich-Reader/2.0', Accept: 'application/xml' },
          signal: AbortSignal.timeout(Math.min(7000, timeoutMs)),
        })
      : Promise.reject(new Error('no pmcid')),
  ]);

  let item: Record<string, any> | null = null;
  if (metaRes.status === 'fulfilled' && metaRes.value.ok) {
    const json = (await metaRes.value.json().catch(() => null)) as any;
    item = json?.resultList?.result?.[0] || null;
  }

  let fullTextMd = '';
  if (xmlRes.status === 'fulfilled' && xmlRes.value.ok) {
    const xml = await xmlRes.value.text();
    if (xml && xml.includes('<body')) {
      fullTextMd = parseEuropePmcFullTextXml(xml);
    }
  }

  if (!item && !fullTextMd) return null;

  const title = cleanXmlText(item?.title || pmcid || `PubMed ${pmid}`);
  const authors: string[] = Array.isArray(item?.authorList?.author)
    ? item.authorList.author
        .map((a: any) => cleanXmlText(a?.fullName || [a?.firstName, a?.lastName].filter(Boolean).join(' ')))
        .filter(Boolean)
    : item?.authorString
    ? [String(item.authorString)]
    : [];

  const journalTitle = cleanXmlText(
    item?.journalInfo?.journal?.title || item?.journalInfo?.journal?.medlineAbbreviation || ''
  );
  const pubDate = cleanXmlText(
    item?.firstPublicationDate || item?.journalInfo?.dateOfPublication || item?.pubYear || ''
  );
  const doi = cleanXmlText(item?.doi || '');
  const resolvedPmcid = cleanXmlText(item?.pmcid || pmcid);
  const resolvedPmid = cleanXmlText(item?.pmid || pmid);
  const abstractMd = formatEuropePmcAbstract(String(item?.abstractText || ''));

  const links: ExtractedLink[] = [];
  const rawFullTextUrls: any[] = Array.isArray(item?.fullTextUrlList?.fullTextUrl)
    ? item.fullTextUrlList.fullTextUrl
    : [];
  const seenLinkUrls = new Set<string>();
  for (const u of rawFullTextUrls) {
    const href = typeof u?.url === 'string' ? u.url.trim() : '';
    if (!href || seenLinkUrls.has(href) || !validateSafePublicUrl(href).valid) continue;
    seenLinkUrls.add(href);
    const label = [u.site, u.documentStyle?.toUpperCase(), u.availability].filter(Boolean).join(' · ');
    links.push({ text: label || href, url: href });
  }
  const pdfLink = rawFullTextUrls.find((u) => u?.documentStyle === 'pdf' && u?.url)?.url || '';

  let md = `# ${title}\n\n`;
  if (authors.length > 0) md += `**Authors**: ${authors.join(', ')}\n\n`;
  const metaParts: string[] = [];
  if (journalTitle) metaParts.push(`**Journal**: ${journalTitle}`);
  if (pubDate) metaParts.push(`**Published**: ${pubDate}`);
  if (resolvedPmcid) metaParts.push(`**PMCID**: \`${resolvedPmcid}\``);
  if (resolvedPmid) metaParts.push(`**PMID**: \`${resolvedPmid}\``);
  if (doi) metaParts.push(`**DOI**: [${doi}](https://doi.org/${encodeURIComponent(doi)})`);
  if (metaParts.length > 0) md += `${metaParts.join(' · ')}\n\n`;

  const actionLinks: string[] = [];
  if (pdfLink && validateSafePublicUrl(pdfLink).valid) actionLinks.push(`[Free PDF](${pdfLink})`);
  if (resolvedPmcid) actionLinks.push(`[Europe PMC](https://europepmc.org/article/PMC/${resolvedPmcid.replace(/^PMC/i, '')})`);
  if (doi) actionLinks.push(`[Publisher DOI](https://doi.org/${doi})`);
  if (actionLinks.length > 0) md += `${actionLinks.join(' · ')}\n\n`;
  md += `---\n\n`;

  if (abstractMd) {
    md += `## Abstract\n\n${abstractMd}\n\n`;
  }
  if (fullTextMd && fullTextMd.length > 200) {
    md += `## Full Article\n\n${fullTextMd}\n`;
  } else if (resolvedPmcid) {
    md += `> Note: The publisher restricts automated XML full-text download for this article. The complete metadata, structured abstract, and direct PDF/publisher links are shown above.\n`;
  }

  md = md.slice(0, 75_000);
  const outline = extractMarkdownOutline(md);
  const canonicalUrl = resolvedPmcid
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${resolvedPmcid}/`
    : `https://pubmed.ncbi.nlm.nih.gov/${resolvedPmid}/`;

  return {
    ok: true,
    url: canonicalUrl,
    canonicalUrl,
    title,
    description: abstractMd.replace(/\*\*/g, '').slice(0, 320),
    author: authors.slice(0, 5).join(', '),
    siteName: resolvedPmcid ? 'PubMed Central (via Europe PMC)' : 'PubMed (via Europe PMC)',
    publishedTime: pubDate,
    sourceType: 'article',
    content: md,
    plainText: stripMarkdownToPlainText(md),
    ...outline,
    links,
    stats: {
      authors,
      categories: journalTitle ? [journalTitle] : undefined,
    },
    provider: 'europepmc_api',
    status: 200,
  };
}

// ============================================================================
// MAIN UNIVERSAL EXTRACTOR ORCHESTRATOR
// ============================================================================

export async function extractUrlContent(
  rawUrl: string,
  timeoutMs = 10_000,
  redirectDepth = 0
): Promise<ExtractedUrlPayload> {
  const check = validateSafePublicUrl(rawUrl);
  if (!check.valid || !check.url) {
    return {
      ok: false,
      url: rawUrl,
      sourceType: 'article',
      content: '',
      provider: 'direct_http',
      error: check.reason || 'Unsafe or invalid URL',
    };
  }

  const parsedUrl = unwrapRedirectWrapperUrl(check.url);

  try {
    // 1. Domain & platform specialists (YouTube, Videos, X, Reddit, Bluesky, Mastodon, GitHub, arXiv, PMC/PubMed, Wikipedia, HN)
    const specialistTryOrder = [
      () => extractYouTubeUrl(parsedUrl, timeoutMs),
      () => extractXPostUrl(parsedUrl, timeoutMs),
      () => extractRedditUrl(parsedUrl, timeoutMs),
      () => extractBlueskyUrl(parsedUrl, timeoutMs),
      () => extractVideoPlatformUrl(parsedUrl, timeoutMs),
      () => extractGithubUrl(parsedUrl, timeoutMs),
      () => extractArxivUrl(parsedUrl, timeoutMs),
      () => extractPmcOrPubmedUrl(parsedUrl, timeoutMs),
      () => extractWikipediaUrl(parsedUrl, timeoutMs),
      () => extractHackerNewsUrl(parsedUrl, timeoutMs),
      () => extractMastodonUrl(parsedUrl, timeoutMs),
    ];

    for (const runSpecialist of specialistTryOrder) {
      const specialistResult = await runSpecialist().catch(() => null);
      if (specialistResult) return specialistResult;
    }

    // 2. General-purpose HTTP fetch with SSRF validation on redirect target
    const resp = await fetch(parsedUrl.href, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf;q=0.9,text/markdown,text/plain;q=0.8,*/*;q=0.7',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.url && resp.url !== parsedUrl.href) {
      const redirectCheck = validateSafePublicUrl(resp.url);
      if (!redirectCheck.valid) {
        return {
          ok: false,
          url: parsedUrl.href,
          sourceType: 'article',
          content: '',
          provider: 'direct_http',
          error: redirectCheck.reason || 'Redirect target disallowed',
        };
      }
      // If a shortlink (bit.ly, t.co, youtu.be redirect) landed on a specialist domain (YouTube/X/Reddit/Bluesky), delegate now!
      if (redirectCheck.url) {
        const redirTarget = redirectCheck.url;
        const redirectedSpecialist =
          (await extractYouTubeUrl(redirTarget, timeoutMs).catch(() => null)) ||
          (await extractXPostUrl(redirTarget, timeoutMs).catch(() => null)) ||
          (await extractRedditUrl(redirTarget, timeoutMs).catch(() => null)) ||
          (await extractBlueskyUrl(redirTarget, timeoutMs).catch(() => null)) ||
          (await extractVideoPlatformUrl(redirTarget, timeoutMs).catch(() => null)) ||
          (await extractPmcOrPubmedUrl(redirTarget, timeoutMs).catch(() => null));
        if (redirectedSpecialist) return redirectedSpecialist;
      }
    }

    if (!resp.ok) {
      // Bot-protected or JS-walled page -> try Treg headless cloud extractor before failing
      const cloudFallback = await tryTregExtractFallback(parsedUrl, timeoutMs);
      if (cloudFallback) return cloudFallback;

      return {
        ok: false,
        url: parsedUrl.href,
        sourceType: 'article',
        content: '',
        provider: 'direct_http',
        status: resp.status,
        error: `Upstream returned HTTP ${resp.status}`,
      };
    }

    const finalUrl = resp.url || parsedUrl.href;
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();

    // 3. Direct PDF Document Extraction (via pdfjs-dist)
    if (
      contentType.includes('application/pdf') ||
      parsedUrl.pathname.toLowerCase().endsWith('.pdf')
    ) {
      const bytes = await readResponseBytesCapped(resp, MAX_PDF_BYTES);
      const pdfResult = await extractPdfBuffer(bytes, parsedUrl, finalUrl, resp.status);
      if (pdfResult) return pdfResult;
      return {
        ok: false,
        url: parsedUrl.href,
        sourceType: 'pdf',
        content: '',
        provider: 'pdfjs',
        status: resp.status,
        error: 'Could not extract readable text from this PDF document (it may be scanned images or encrypted).',
      };
    }

    // Read response text safely bounded
    const bytes = await readResponseBytesCapped(resp, MAX_HTML_BYTES);
    const rawBody = new TextDecoder('utf-8', { fatal: false }).decode(bytes);

    // 3b. Follow client-side meta-refresh or simple JS redirects (e.g. Google /url, t.co, interstitial pages)
    if (redirectDepth < 2 && contentType.includes('text/html') && rawBody.length < 40_000) {
      const clientRedirect = extractClientSideRedirectUrl(rawBody, finalUrl);
      if (clientRedirect) {
        return extractUrlContent(clientRedirect.href, timeoutMs, redirectDepth + 1);
      }
    }

    // 4. JSON payload
    if (contentType.includes('application/json') || parsedUrl.pathname.endsWith('.json')) {
      let pretty = rawBody;
      try {
        pretty = JSON.stringify(JSON.parse(rawBody), null, 2);
      } catch {}
      const md = `# JSON Document — ${new URL(finalUrl).hostname}\n\n\`\`\`json\n${pretty.slice(0, 60_000)}\n\`\`\``;
      const outline = extractMarkdownOutline(md);
      return {
        ok: true,
        url: parsedUrl.href,
        canonicalUrl: finalUrl,
        title: parsedUrl.pathname.split('/').pop() || new URL(finalUrl).hostname,
        siteName: new URL(finalUrl).hostname,
        sourceType: 'json',
        content: md,
        plainText: pretty.slice(0, 60_000),
        ...outline,
        links: [],
        provider: 'direct_http',
        status: resp.status,
      };
    }

    // 5. Plain Markdown or Plaintext files
    if (
      contentType.includes('text/markdown') ||
      contentType.includes('text/plain') ||
      /\.(?:md|markdown|txt)$/i.test(parsedUrl.pathname)
    ) {
      const md = rawBody.trim().slice(0, 65_000);
      const outline = extractMarkdownOutline(md);
      return {
        ok: true,
        url: parsedUrl.href,
        canonicalUrl: finalUrl,
        title:
          outline.headings[0]?.text ||
          parsedUrl.pathname.split('/').pop() ||
          new URL(finalUrl).hostname,
        siteName: new URL(finalUrl).hostname,
        sourceType: 'markdown',
        content: md,
        plainText: stripMarkdownToPlainText(md),
        ...outline,
        links: [],
        provider: 'direct_http',
        status: resp.status,
      };
    }

    // 6. Full @mozilla/readability + jsdom + Turndown + Hydration + Video/Social OG extraction
    const dom = new JSDOM(rawBody, { url: finalUrl });
    const doc = dom.window.document;
    const meta = extractDocumentMetadata(doc, finalUrl);

    const docForReadability = new JSDOM(rawBody, { url: finalUrl }).window.document;
    pruneBoilerplateDom(docForReadability);

    const reader = new Readability(docForReadability, { keepClasses: true });
    const article = reader.parse();

    const td = createTurndownService(meta.canonicalUrl || finalUrl);
    let bodyMarkdown = '';

    if (article?.content && (article.textContent?.trim().length || 0) >= 140) {
      bodyMarkdown = cleanPostMarkdown(td.turndown(article.content));
    } else {
      const rawDocCopy = new JSDOM(rawBody, { url: finalUrl }).window.document;
      pruneBoilerplateDom(rawDocCopy);
      const mainContainer =
        rawDocCopy.querySelector(
          'main, article, [role="main"], .markdown-body, .prose, #content'
        ) || rawDocCopy.body;
      bodyMarkdown = cleanPostMarkdown(td.turndown(mainContainer?.innerHTML || ''));
    }

    // If DOM extraction yielded very little (JS SPA, Instagram, Threads, etc.), inspect JSON-LD, hydration JSON, or Treg headless fallback
    if (bodyMarkdown.length < 150) {
      const hydrationText = extractHydrationFallbackText(doc);
      if (meta.jsonLdBody && meta.jsonLdBody.length > bodyMarkdown.length) {
        bodyMarkdown = meta.jsonLdBody.trim();
      } else if (hydrationText && hydrationText.length > bodyMarkdown.length) {
        bodyMarkdown = hydrationText;
      } else {
        const cloudFallback = await tryTregExtractFallback(parsedUrl, timeoutMs);
        if (cloudFallback && cloudFallback.content.length > bodyMarkdown.length + 80) {
          return cloudFallback;
        }
      }
    }

    const hasVideoMeta = Boolean(meta.jsonLdVideo || meta.ogVideo || /video/i.test(meta.ogType));
    const isSocialHost = /instagram\.com|threads\.net|facebook\.com|linkedin\.com|mastodon/i.test(
      new URL(finalUrl).hostname
    );

    const sourceType: ExtractedSourceType = hasVideoMeta
      ? 'video'
      : isSocialHost
      ? 'social_post'
      : 'article';

    const bestTitle = (
      meta.jsonLdVideo?.name ||
      article?.title ||
      meta.title ||
      new URL(finalUrl).hostname
    ).trim();
    const bestAuthor = (article?.byline || meta.author || '').trim();
    const bestDesc = (
      meta.jsonLdVideo?.description ||
      meta.description ||
      article?.excerpt ||
      ''
    ).trim();
    const bestSite = (article?.siteName || meta.siteName || new URL(finalUrl).hostname).trim();

    let finalMd = bodyMarkdown;

    if (hasVideoMeta) {
      const videoSections: string[] = [];
      if (meta.jsonLdVideo?.durationSec) {
        videoSections.push(`**Duration**: ${formatDurationClock(meta.jsonLdVideo.durationSec)}`);
      }
      if (meta.ogImage || meta.jsonLdVideo?.thumbnailUrl) {
        const thumb = meta.jsonLdVideo?.thumbnailUrl || meta.ogImage;
        videoSections.push(`![${bestTitle}](${thumb})`);
      }
      if (meta.ogVideo || meta.jsonLdVideo?.embedUrl || meta.jsonLdVideo?.contentUrl) {
        const vidStream =
          meta.jsonLdVideo?.contentUrl || meta.jsonLdVideo?.embedUrl || meta.ogVideo;
        videoSections.push(`**Video URL**: [${vidStream}](${vidStream})`);
      }
      if (meta.jsonLdVideo?.transcript) {
        videoSections.push(`## Transcript\n\n${meta.jsonLdVideo.transcript.trim()}`);
      }
      if (videoSections.length > 0) {
        finalMd = `${videoSections.join('\n\n')}${finalMd ? `\n\n${finalMd}` : ''}`;
      }
    }

    if (bestTitle && !finalMd.startsWith('# ')) {
      const leadQuote =
        bestDesc && bestDesc.length > 20 && !finalMd.includes(bestDesc.slice(0, 40))
          ? `> ${bestDesc}\n\n`
          : '';
      finalMd = `# ${bestTitle}\n\n${leadQuote}${finalMd}`;
    }

    if (!finalMd.trim()) {
      finalMd = `# ${bestTitle}\n\n${bestDesc || 'Page loaded cleanly with no additional body text.'}`;
    }

    finalMd = finalMd.slice(0, 70_000);
    const outline = extractMarkdownOutline(finalMd);
    const links = extractTopLinks(doc, finalMd, meta.canonicalUrl || finalUrl);

    const rawHtmlVideoTag =
      doc.querySelector('video[src]')?.getAttribute('src') ||
      doc.querySelector('video source[src]')?.getAttribute('src') ||
      '';
    let resolvedDirectVideoUrl: string | undefined;
    for (const candidate of [
      meta.jsonLdVideo?.contentUrl,
      rawHtmlVideoTag ? (() => { try { return new URL(rawHtmlVideoTag, finalUrl).toString(); } catch { return ''; } })() : '',
      meta.ogVideo,
    ]) {
      if (
        candidate &&
        validateSafePublicUrl(candidate).valid &&
        /\.(?:mp4|webm|mov|m4v)(?:\?|$)/i.test(candidate)
      ) {
        resolvedDirectVideoUrl = candidate;
        break;
      }
    }

    const embedCandidate = meta.jsonLdVideo?.embedUrl || (!resolvedDirectVideoUrl ? meta.ogVideo : '');

    return {
      ok: true,
      url: parsedUrl.href,
      canonicalUrl: meta.canonicalUrl || finalUrl,
      title: bestTitle,
      description: bestDesc,
      author: bestAuthor,
      siteName: bestSite,
      publishedTime: article?.publishedTime || meta.publishedTime || '',
      faviconUrl: meta.faviconUrl,
      sourceType: resolvedDirectVideoUrl ? 'video' : sourceType,
      content: finalMd,
      plainText: stripMarkdownToPlainText(finalMd),
      rawHtml: rawBody.slice(0, 45_000),
      ...outline,
      links,
      stats:
        hasVideoMeta || resolvedDirectVideoUrl
          ? {
              durationSec: meta.jsonLdVideo?.durationSec,
              thumbnailUrl: meta.jsonLdVideo?.thumbnailUrl || meta.ogImage || undefined,
              videoUrl: resolvedDirectVideoUrl,
              embedUrl:
                embedCandidate && validateSafePublicUrl(embedCandidate).valid
                  ? embedCandidate
                  : undefined,
            }
          : undefined,
      provider: 'direct_http',
      status: resp.status,
    };
  } catch (err: any) {
    // Final rescue attempt via Treg headless extraction when direct network call errors out
    const cloudFallback = await tryTregExtractFallback(parsedUrl, timeoutMs).catch(() => null);
    if (cloudFallback) return cloudFallback;

    return {
      ok: false,
      url: parsedUrl.href,
      sourceType: 'article',
      content: '',
      provider: 'direct_http',
      error: err?.message || 'Failed to fetch URL',
    };
  }
}
