import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';
import { z } from 'zod';
import { callAgentLlm } from './agentFramework';
import { pullSocialContextForChat } from './chatSocialPuller';
import { callNipuxChat } from './nipuxClient';
import { validateSafePublicUrl } from './config';
import { isMonidConfigured, runMonidFreeTool } from './monidFreeTools';
import {
  CURATED_RSS_SOURCES,
  DEFAULT_BUILTIN_RSS_FEEDS,
  fetchSafeRssFeed,
  getCuratedFeedsForTopics,
} from './rssFeedEngine';
import { searchWebReliable } from './searchProviders';
import { extractUrlContent } from './urlExtractor';
import {
  formatDurationSeconds,
  parseVideoUrl,
  type ThreadVideoInfo,
  type ThreadVideoSearchItem,
} from '../src/lib/videoEmbeds';
import {
  runUnfumbleableDiscoverEngine,
  searchThreadsVideosEngine,
  type DiscoverFeedItem,
} from './threadsDiscoverEngine';

export type { DiscoverFeedItem };

const INGEST_URL_SCHEMA = z.object({
  url: z.string().trim().url().max(2048),
  listName: z.string().trim().max(80).optional().default('Everything'),
  memoryContext: z.string().trim().max(3000).optional().default(''),
  selectedModel: z.string().trim().max(160).optional(),
  skipSummary: z.boolean().optional().default(false),
  fallbackTitle: z.string().trim().max(240).optional(),
  fallbackSnippet: z.string().trim().max(4000).optional(),
});

const VIDEO_SEARCH_SCHEMA = z.object({
  query: z.string().trim().min(1).max(200),
  platform: z
    .enum(['all', 'reddit', 'x', 'instagram', 'threads', 'bilibili', 'youtube', 'tiktok'])
    .optional()
    .default('all'),
});

const RESPOND_SCHEMA = z.object({
  agentName: z.string().trim().min(1).max(60),
  agentArchetype: z.string().trim().max(120).optional().default(''),
  agentPersona: z.string().trim().max(1200).optional().default(''),
  agentGoals: z.string().trim().max(600).optional().default(''),
  agentSystemPrompt: z.string().trim().max(2400).optional().default(''),
  searchWebsites: z.array(z.string().trim().max(160)).max(12).optional().default([]),
  autoSearch: z.boolean().optional().default(true),
  engagementStyle: z.enum(['invoked', 'relevant', 'engaged']).optional().default('relevant'),
  listName: z.string().trim().max(80).optional().default('Everything'),
  userMessage: z.string().trim().min(1).max(4000),
  threadContext: z.string().trim().max(10000).optional().default(''),
  unifiedMemory: z.string().trim().max(14000).optional().default(''),
  selectedModel: z.string().trim().max(160).optional(),
  forceSearch: z.boolean().optional().default(false),
});

const SIDECAR_BRIEF_SCHEMA = z.object({
  kind: z.enum(['weekly_distill', 'reading_review', 'focus_next']),
  listName: z.string().trim().max(80).optional().default('Everything'),
  agentName: z.string().trim().max(60).optional().default('Neo'),
  unifiedMemory: z.string().trim().max(18000).optional().default(''),
  selectedModel: z.string().trim().max(160).optional(),
});

const DISCOVER_SCHEMA = z.object({
  topics: z.array(z.string().trim().min(1).max(40)).max(12).optional().default([]),
  activeTopic: z.string().trim().max(40).optional().default('for-you'),
  limit: z.number().int().min(10).max(220).optional().default(160),
  minPerPlatform: z.number().int().min(5).max(25).optional().default(15),
  forceRefresh: z.boolean().optional().default(false),
  customRssUrls: z.array(z.string().trim().url().max(512)).max(10).optional().default([]),
});

const RSS_PREVIEW_SCHEMA = z.object({
  url: z.string().trim().url().max(1024),
});

export interface ThreadSourceCitation {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
  platform?: 'x' | 'reddit' | 'hn' | 'news' | 'web' | 'video';
}

function needsLiveSearch(msg: string, forceSearch: boolean): boolean {
  if (forceSearch) return true;
  return /\b(on x\b|twitter|x\.com|tweet|posted|reddit|r\/|subreddit|latest|today|yesterday|last day|this week|news|recent|trending|happening|update|release|announce|who is|what happened|breaking|live|current)\b/i.test(
    msg
  );
}

function normalizeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function shortStableId(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 14);
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

function cleanAgentSiteDomain(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
}

const SEARCH_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'when', 'where', 'who', 'why', 'how',
  'about', 'into', 'over', 'under', 'just', 'some', 'more', 'most', 'very', 'like', 'good', 'best',
  'latest', 'today', 'yesterday', 'recent', 'recently', 'breaking', 'update', 'updates', 'news',
  'current', 'currently', 'now', 'week', 'month', 'year', 'day', 'days', 'tell', 'give', 'show',
  'find', 'search', 'look', 'check', 'please', 'bro', 'man', 'hey', 'yo', 'soo', 'so', 'can', 'you',
  'all', 'are', 'was', 'were', 'has', 'have', 'had', 'been', 'will', 'would', 'could', 'should',
  'did', 'does', 'doing', 'any', 'out', 'off', 'new', 'happening', 'going', 'right',
]);

function buildCompactSearchQuery(rawMsg: string): string {
  return rawMsg
    .replace(/\[Mode:[^\]]+\]/gi, '')
    .replace(/@[a-zA-Z0-9_]+/g, '')
    .replace(/^(?:(?:soo?|so|hey|yo|bro|man|please|tell\s+me|give\s+me|can\s+you|search\s+for|find|look\s+up|check)\s+)+/i, '')
    .replace(/[^\w\s./+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function extractQueryKeywords(query: string): string[] {
  const words = query
    .toLowerCase()
    .replace(/site:\S+/gi, ' ')
    .replace(/when:\S+/gi, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !SEARCH_STOP_WORDS.has(w));
  return Array.from(new Set(words)).slice(0, 8);
}

function buildNewsKeywordQuery(cleanQuery: string): string {
  const kws = extractQueryKeywords(cleanQuery);
  return kws.length > 0 ? kws.join(' ') : cleanQuery;
}

function hitMatchesKeywords(hit: ThreadSourceCitation, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const hay = `${hit.title} ${hit.snippet || ''}`.toLowerCase();
  return keywords.some((kw) => {
    const stem = kw.length >= 5 ? kw.slice(0, kw.length - 1) : kw;
    return hay.includes(kw) || (stem.length >= 4 && hay.includes(stem));
  });
}

async function fetchGoogleNewsRssHits(
  query: string,
  limit = 6,
  timeoutMs = 5500,
  keywords: string[] = []
): Promise<ThreadSourceCitation[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQ)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(rssUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KinichThreadsBot/1.0)' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const out: ThreadSourceCitation[] = [];
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
    for (const block of items) {
      if (out.length >= limit) break;
      const titleRaw = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
      const link = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim());
      const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
      const sourceHost = (block.match(/<source[^>]*url="([^"]+)"[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '');
      const sourceName = decodeHtmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '').trim());
      const title = decodeHtmlEntities(titleRaw).trim();
      if (!title || !link) continue;
      const domain = sourceHost ? normalizeDomain(sourceHost) : sourceName || normalizeDomain(link);
      const hit: ThreadSourceCitation = {
        title,
        url: link,
        domain,
        snippet: [sourceName, pubDate ? pubDate.slice(0, 16) : ''].filter(Boolean).join(' · '),
        platform: 'news',
      };
      if (keywords.length > 0 && !hitMatchesKeywords(hit, keywords)) continue;
      out.push(hit);
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHnAlgoliaHits(
  query: string,
  limit = 4,
  timeoutMs = 4500
): Promise<ThreadSourceCitation[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const apiUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(cleanQ)}&hitsPerPage=${limit}`;
    const res = await fetch(apiUrl, { signal: controller.signal });
    if (!res.ok) return [];
    const json: any = await res.json();
    const hits = Array.isArray(json?.hits) ? json.hits : [];
    const out: ThreadSourceCitation[] = [];
    for (const h of hits) {
      const title = String(h?.title || h?.story_title || '').trim();
      const url = String(h?.url || (h?.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '')).trim();
      if (!title || !url) continue;
      out.push({
        title,
        url,
        domain: normalizeDomain(url),
        snippet: `${h?.points ?? 0} pts · ${h?.num_comments ?? 0} comments${h?.created_at ? ` · ${String(h.created_at).slice(0, 10)}` : ''}`,
        platform: 'hn',
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function callThreadsLlmWithFallback(opts: {
  selectedModel?: string;
  systemPrompt: string;
  prompt: string;
  timeoutMs?: number;
  isResearch?: boolean;
}) {
  const perAttemptMs = Math.min(opts.timeoutMs || 12_000, 14_000);

  // 1. Primary fast Threads backend: Nipux AI Blitz-1 (parallel text generation)
  try {
    const blitz = await callNipuxChat({
      systemPrompt: opts.systemPrompt,
      prompt: opts.prompt,
      timeoutMs: Math.min(perAttemptMs, 10_000),
      maxTokens: opts.isResearch ? 2048 : 1200,
      reasoningEffort: opts.isResearch ? 'low' : 'none',
    });
    if (blitz?.text?.trim()) {
      return {
        text: blitz.text.trim(),
        provider: blitz.provider,
        model: blitz.model,
        tokensUsed: blitz.totalTokens,
      };
    }
  } catch {
    // Fall through to existing providers
  }

  const preferred = (opts.selectedModel || '').trim();
  const candidates: string[] = [];
  if (preferred) candidates.push(preferred);
  if (!candidates.includes('zro/deepseek-v4.1-flash')) candidates.push('zro/deepseek-v4.1-flash');
  if (!candidates.includes('flm/auto')) candidates.push('flm/auto');

  for (const provider of candidates.slice(0, 3)) {
    try {
      const llm = await callAgentLlm({
        preferredProvider: provider,
        timeoutMs: perAttemptMs,
        systemPrompt: opts.systemPrompt,
        prompt: opts.prompt,
        isResearch: opts.isResearch,
      });
      if (llm?.text?.trim()) {
        return llm;
      }
    } catch {
      // Try next fallback candidate
    }
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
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

function extractMetaContent(html: string, pattern: RegExp): string {
  const m = html.match(pattern);
  return m && m[1] ? decodeHtmlEntities(m[1]).trim() : '';
}

function isCodeOrCssGarbage(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  // Classic CSS / JS minified signatures
  if (
    /(?:body\s*,\s*html|html\s*,\s*body|-webkit-font-smoothing|-moz-osx-font-smoothing|font-family\s*:|display\s*:\s*none|position\s*:\s*absolute|overflow\s*:\s*hidden|z-index\s*:\s*\d|text-size-adjust|rgba\(\s*\d+\s*,\s*\d+|#apps-debug-tracers|\.[a-zA-Z0-9_-]{3,}\{[^}]*\}|@media\s*\(|@keyframes\s+|window\.__|document\.querySelector)/i.test(
      s
    )
  ) {
    return true;
  }
  const braces = (s.match(/[{}]/g) || []).length;
  const semis = (s.match(/;/g) || []).length;
  const colons = (s.match(/:/g) || []).length;
  if (s.length > 60 && (braces >= 4 || (semis >= 4 && colons >= 4 && braces >= 2))) {
    return true;
  }
  // Excessive unbroken non-whitespace token (minified CSS/JS/data URI)
  if (/[A-Za-z0-9_{}:;.,#()'"-]{90,}/.test(s.replace(/https?:\/\/\S+/g, ''))) {
    return true;
  }
  return false;
}

function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
      .replace(/<script[\s\S]*?(?:<\/script>|$)/gi, ' ')
      .replace(/<style[\s\S]*?(?:<\/style>|$)/gi, ' ')
      .replace(/<noscript[\s\S]*?(?:<\/noscript>|$)/gi, ' ')
      .replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, ' ')
      .replace(/<template[\s\S]*?(?:<\/template>|$)/gi, ' ')
      .replace(/<iframe[\s\S]*?(?:<\/iframe>|$)/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  ).trim();
}

function isGoogleNewsWrapperUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    return host === 'news.google.com' || host.endsWith('.news.google.com');
  } catch {
    return false;
  }
}

async function resolveGoogleNewsArticleUrl(wrapperUrl: string): Promise<string | null> {
  try {
    const u = new URL(wrapperUrl);
    const m = u.pathname.match(/\/(?:rss\/)?articles\/([^/?#]+)/i);
    if (!m?.[1]) return null;
    const articleId = m[1];

    // Fetch article page to extract signature (data-n-a-sg) and timestamp (data-n-a-ts)
    const pageResp = await fetch(`https://news.google.com/articles/${articleId}`, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!pageResp.ok) return null;
    const pageHtml = await pageResp.text();
    const sgMatch = pageHtml.match(/data-n-a-sg=["']([^"']+)["']/i);
    const tsMatch = pageHtml.match(/data-n-a-ts=["']([^"']+)["']/i);
    if (!sgMatch?.[1] || !tsMatch?.[1]) return null;

    const innerPayload = JSON.stringify([
      'garturlreq',
      [
        ['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1],
        'X',
        'X',
        1,
        [1, 1, 1],
        1,
        1,
        null,
        0,
        0,
        null,
        0,
      ],
      articleId,
      Number(tsMatch[1]),
      sgMatch[1],
    ]);
    const body = new URLSearchParams({
      'f.req': JSON.stringify([[['Fbv4je', innerPayload]]]),
    });

    const rpcResp = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(7000),
    });
    if (!rpcResp.ok) return null;
    const rpcText = await rpcResp.text();
    const stripped = rpcText.replace(/^\)\]\}'\s*/, '');
    const outer = JSON.parse(stripped);
    if (!Array.isArray(outer)) return null;
    for (const row of outer) {
      if (Array.isArray(row) && row[1] === 'Fbv4je' && typeof row[2] === 'string') {
        const parsedInner = JSON.parse(row[2]);
        const realUrl = parsedInner?.[1];
        if (typeof realUrl === 'string' && /^https?:\/\//i.test(realUrl)) {
          const check = validateSafePublicUrl(realUrl);
          if (check.valid && check.url && !isGoogleNewsWrapperUrl(check.url.toString())) {
            return check.url.toString();
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

const BOILERPLATE_LINE_RE =
  /^(advertisement|sponsored|subscribe|sign up|log in|sign in|logout|loading\.{2,}|cookie settings|accept cookies|manage preferences|read more|read later|see all|remove|copy link|read comments?|share this|follow us|related articles?|comments?|leave a comment|newsletter|google news|e-paper|institutional subscriber)$/i;

const BOILERPLATE_CONTAINS_RE = new RegExp(
  [
    'you are logged in',
    'you don.?t have any active subscription',
    'subscribed with another email',
    'logout and login',
    'your active subscription',
    'unlock these with',
    'subscription products',
    'additional subscription benefits',
    'need help with your subscription',
    'customersupport@',
    'support@[a-z0-9.-]+\\.[a-z]{2,}',
    'access \\d+ free stories every month',
    'save stories to read later',
    'access to comment on every story',
    'manage your newsletter subscriptions',
    'early access to discounts',
    'offers on our products',
    'terms & conditions\\s*\\|',
    'institutional subscriber',
    'comments have to be in english',
    'community guidelines for posting',
    'abide by our community guidelines',
    'migrated to a new commenting platform',
    'older comments by logging into',
    'vuukle',
    'read comments\\s*\\*+',
    '\\*{2,}\\s*copy link',
    'register and login to post comments',
    'continue to engage with our articles',
    'if you are already a registered user',
    'all rights reserved',
    'copyright ©',
    'privacy policy',
    'cookie policy',
    'enable javascript',
    'ad blocker',
    'whitelist us',
    'download the app',
    'follow us on (?:whatsapp|telegram|twitter|instagram|facebook|x)',
    'published\\s*-\\s*[a-z]+\\s+\\d{1,2},\\s*\\d{4}.*(?:read comments|copy link|ist)',
    'weather news\\s+[a-z]+\\s+\\d{1,2},\\s*\\d{4}\\s+e-paper',
    'the view from india looking at world affairs',
    'gender agenda stories from beyond',
    'on books books of the week',
  ].join('|'),
  'i'
);

const NOISE_DOM_SELECTORS = [
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'form',
  'nav',
  'header',
  'footer',
  'aside',
  'button',
  'select',
  'dialog',
  '[role="dialog"]',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[aria-hidden="true"]',
  '[class*="comment"]',
  '[id*="comment"]',
  '[class*="vuukle"]',
  '[id*="vuukle"]',
  '[class*="subscrib"]',
  '[id*="subscrib"]',
  '[class*="paywall"]',
  '[id*="paywall"]',
  '[class*="newsletter"]',
  '[id*="newsletter"]',
  '[class*="login"]',
  '[id*="login"]',
  '[class*="logout"]',
  '[class*="account-"]',
  '[class*="promo"]',
  '[class*="related"]',
  '[class*="recommended"]',
  '[class*="most-read"]',
  '[class*="trending"]',
  '[class*="share"]',
  '[class*="social-"]',
  '[class*="cookie"]',
  '[class*="breadcrumb"]',
  '[class*="sidebar"]',
  '[class*="advert"]',
  '[class*="taboola"]',
  '[class*="outbrain"]',
  '[class*="dfp"]',
  '[class*="epaper"]',
  '[class*="read-later"]',
  '[class*="bookmark"]',
  '[class*="byline-action"]',
].join(', ');

function cleanInlineNoise(text: string): string {
  return decodeHtmlEntities(text)
    // Remove stray markdown bold/italic star runs like "** *****" or "***"
    .replace(/\s*\*{2,}\s*/g, ' ')
    // Strip trailing publisher chrome markers glued onto paragraph ends
    .replace(/\s*(?:READ LATER|SEE ALL|Read Comments?|Copy link)\b[\s\S]{0,40}$/i, '')
    .replace(/\s*Published\s*-\s*[A-Za-z]+\s+\d{1,2},\s*\d{4}[^.]{0,60}(?:IST|UTC|GMT|EST|PST)\b/gi, '')
    .replace(/\s*\|\s*Photo Credit:\s*[^.]{2,60}/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isPublisherBoilerplate(text: string): boolean {
  const s = text.replace(/[*`_#>]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return true;
  if (BOILERPLATE_LINE_RE.test(s)) return true;
  if (BOILERPLATE_CONTAINS_RE.test(s)) return true;
  // Short promo blurbs with email addresses or "LOGOUT"
  if (s.length < 140 && (/\bLOGOUT\b/i.test(s) || /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(s))) {
    return true;
  }
  return false;
}

/**
 * Splits a huge unbroken prose wall into crisp, natural 2-4 sentence paragraphs.
 */
function splitLongProseIntoParagraphs(text: string): string[] {
  const cleaned = cleanInlineNoise(text);
  if (!cleaned) return [];
  const existing = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isPublisherBoilerplate(p) && !isCodeOrCssGarbage(p));

  const out: string[] = [];
  for (const block of existing) {
    // Already well-sized or markdown heading/quote/list
    if (block.length <= 420 || /^(#{1,4}\s|>|- |\* |\d+\.\s|```)/.test(block)) {
      out.push(block);
      continue;
    }
    const sentences = block.match(/[^.!?]+(?:[.!?]+["”’)]*|\s*$)/g);
    if (!sentences || sentences.length <= 2) {
      out.push(block);
      continue;
    }
    let chunk = '';
    let sentCount = 0;
    for (const s of sentences) {
      const part = s.trim();
      if (!part) continue;
      if (chunk && (sentCount >= 3 || chunk.length + part.length > 360)) {
        out.push(chunk);
        chunk = part;
        sentCount = 1;
      } else {
        chunk = chunk ? `${chunk} ${part}` : part;
        sentCount += 1;
      }
    }
    if (chunk) out.push(chunk);
  }
  return out;
}

interface JsonLdArticleData {
  headline?: string;
  description?: string;
  articleBody?: string;
  author?: string;
  publishedTime?: string;
  image?: string;
}

function extractJsonLdArticle(html: string): JsonLdArticleData {
  const result: JsonLdArticleData = {};
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;

  const inspectNode = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) inspectNode(item);
      return;
    }
    if (node['@graph']) inspectNode(node['@graph']);

    const rawType = node['@type'];
    const types = Array.isArray(rawType) ? rawType : [rawType];
    const isArticle = types.some(
      (t) =>
        typeof t === 'string' &&
        /Article|NewsArticle|ReportageNewsArticle|BlogPosting|OpinionNewsArticle/i.test(t)
    );
    if (isArticle || typeof node.articleBody === 'string') {
      if (!result.articleBody && typeof node.articleBody === 'string' && node.articleBody.trim().length > 120) {
        result.articleBody = decodeHtmlEntities(node.articleBody).trim();
      }
      if (!result.headline && typeof node.headline === 'string') {
        result.headline = decodeHtmlEntities(node.headline).trim();
      }
      if (!result.description && typeof node.description === 'string') {
        result.description = decodeHtmlEntities(node.description).trim();
      }
      if (!result.publishedTime && typeof node.datePublished === 'string') {
        result.publishedTime = node.datePublished.trim();
      }
      if (!result.author && node.author) {
        const authors = Array.isArray(node.author) ? node.author : [node.author];
        const names = authors
          .map((a: any) => (typeof a === 'string' ? a : a?.name))
          .filter((n: any) => typeof n === 'string' && n.trim());
        if (names.length > 0) result.author = names.slice(0, 2).join(', ');
      }
      if (!result.image && node.image) {
        const imgVal = Array.isArray(node.image) ? node.image[0] : node.image;
        const urlStr = typeof imgVal === 'string' ? imgVal : imgVal?.url;
        if (typeof urlStr === 'string' && /^https?:\/\//i.test(urlStr)) {
          result.image = urlStr;
        }
      }
    }
  };

  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      inspectNode(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return result;
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  emDelimiter: '*',
  strongDelimiter: '**',
});
turndown.remove(['script', 'style', 'noscript', 'iframe', 'form', 'nav', 'button']);
turndown.remove('svg' as unknown as keyof HTMLElementTagNameMap);

function extractReadableArticleMarkdown(
  html: string,
  pageUrl?: string,
  jsonLdBody?: string
): {
  articleMarkdown: string;
  plainText: string;
  readingMinutes: number;
  readabilityTitle?: string;
  readabilityByline?: string;
  readabilityExcerpt?: string;
} {
  // 1. Prefer structured JSON-LD articleBody when substantial — cleanest zero-boilerplate source!
  if (jsonLdBody && jsonLdBody.trim().length >= 220 && !isCodeOrCssGarbage(jsonLdBody)) {
    const cleanParas = splitLongProseIntoParagraphs(jsonLdBody)
      .filter((p) => !isPublisherBoilerplate(p) && p.length >= 16);
    if (cleanParas.length >= 1) {
      const articleMarkdown = cleanParas.join('\n\n').slice(0, 14_000);
      const plainText = articleMarkdown.replace(/^#{1,4}\s+|^>\s+|^-\s+/gm, '');
      const wordCount = plainText.split(/\s+/).filter(Boolean).length;
      if (wordCount >= 35) {
        return {
          articleMarkdown,
          plainText,
          readingMinutes: Math.max(1, Math.round(wordCount / 215)),
        };
      }
    }
  }

  // 2. Use Mozilla Readability on a noise-scrubbed DOM
  try {
    const dom = new JSDOM(html, { url: pageUrl || 'https://example.com' });
    const doc = dom.window.document;
    doc.querySelectorAll(NOISE_DOM_SELECTORS).forEach((el) => el.remove());

    const parsed = new Readability(doc, { charThreshold: 120 }).parse();
    if (parsed?.content) {
      const md = turndown.turndown(parsed.content);
      const rawBlocks = md
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}/)
        .map((b) => b.trim())
        .filter(Boolean);

      const seen = new Set<string>();
      const cleanBlocks: string[] = [];
      for (const block of rawBlocks) {
        const cleaned = cleanInlineNoise(block);
        if (!cleaned) continue;
        // Skip empty/image-only markdown lines
        if (/^!\[[^\]]*\]\([^)]*\)$/.test(cleaned)) continue;
        const plain = cleaned.replace(/^#{1,6}\s+|^>\s+|^-\s+/, '').replace(/[*`_]/g, '').trim();
        if (plain.length < (cleaned.startsWith('#') ? 4 : 24)) continue;
        if (isPublisherBoilerplate(plain)) continue;
        if (isCodeOrCssGarbage(plain)) continue;
        const key = plain.toLowerCase().slice(0, 100);
        if (seen.has(key)) continue;
        seen.add(key);

        // Break overly long single blocks into readable paragraphs
        for (const p of splitLongProseIntoParagraphs(cleaned)) {
          if (!isPublisherBoilerplate(p)) cleanBlocks.push(p);
        }
        if (cleanBlocks.join('\n\n').length > 14_000) break;
      }

      if (cleanBlocks.length > 0) {
        const articleMarkdown = cleanBlocks.join('\n\n').slice(0, 14_000);
        const plainText = articleMarkdown.replace(/^#{1,4}\s+|^>\s+|^-\s+/gm, '');
        const wordCount = plainText.split(/\s+/).filter(Boolean).length;
        return {
          articleMarkdown,
          plainText,
          readingMinutes: Math.max(1, Math.round(wordCount / 215)),
          readabilityTitle: parsed.title?.trim() || undefined,
          readabilityByline: parsed.byline?.trim() || undefined,
          readabilityExcerpt: parsed.excerpt?.trim() || undefined,
        };
      }
    }
  } catch {
    // Fall through to safe regex fallback below
  }

  // 3. Last-resort sanitized regex fallback (strictly filtered)
  const scoped = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<script[\s\S]*?(?:<\/script>|$)/gi, ' ')
    .replace(/<style[\s\S]*?(?:<\/style>|$)/gi, ' ')
    .replace(/<noscript[\s\S]*?(?:<\/noscript>|$)/gi, ' ')
    .replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, ' ')
    .replace(/<template[\s\S]*?(?:<\/template>|$)/gi, ' ')
    .replace(/<iframe[\s\S]*?(?:<\/iframe>|$)/gi, ' ')
    .replace(/<(header|nav|footer|aside|form|button|dialog)[\s\S]*?<\/\1>/gi, ' ');

  const articleMatch = scoped.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = scoped.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const candidate =
    articleMatch && stripHtmlToText(articleMatch[1]).length > 300
      ? articleMatch[1]
      : mainMatch && stripHtmlToText(mainMatch[1]).length > 300
        ? mainMatch[1]
        : scoped;

  const blocks: string[] = [];
  const seen = new Set<string>();
  const blockRe = /<(h2|h3|h4|p|blockquote|li|pre)[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(candidate)) !== null) {
    const tag = match[1].toLowerCase();
    const inner = match[2]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    const text = cleanInlineNoise(inner);
    if (!text) continue;
    if (text.length < (tag.startsWith('h') ? 4 : 26)) continue;
    if (isPublisherBoilerplate(text) || isCodeOrCssGarbage(text)) continue;
    const normKey = text.toLowerCase().slice(0, 100);
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    if (tag === 'h2') blocks.push(`## ${text}`);
    else if (tag === 'h3' || tag === 'h4') blocks.push(`### ${text}`);
    else if (tag === 'blockquote') blocks.push(`> ${text}`);
    else if (tag === 'li') blocks.push(`- ${text}`);
    else if (tag === 'pre') blocks.push(`\`\`\`\n${text}\n\`\`\``);
    else {
      for (const p of splitLongProseIntoParagraphs(text)) {
        if (!isPublisherBoilerplate(p)) blocks.push(p);
      }
    }
    if (blocks.join('\n\n').length > 14_000) break;
  }

  const articleMarkdown = blocks.join('\n\n').slice(0, 14_000);
  const plainText = articleMarkdown.replace(/^#{1,4}\s+|^>\s+|^-\s+/gm, '');
  const wordCount = plainText.split(/\s+/).filter(Boolean).length;
  return {
    articleMarkdown,
    plainText,
    readingMinutes: Math.max(1, Math.round(wordCount / 215)),
  };
}

function extractSuggestedTodos(raw: string): { cleanReply: string; todos: string[] } {
  const match = raw.match(/\[SUGGESTED_TODOS\]([\s\S]*?)\[\/SUGGESTED_TODOS\]/i);
  if (!match) return { cleanReply: raw.trim(), todos: [] };
  const todos = match[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length >= 4 && line.length <= 140)
    .slice(0, 4);
  const cleanReply = raw.replace(match[0], '').trim();
  return { cleanReply, todos };
}

export function registerThreadsRoutes(app: Express): void {
  // 1. Safely ingest a public URL into link preview metadata + full readable article + optional AI summary
  app.post('/api/threads/ingest-url', async (req: Request, res: Response) => {
    const parsed = INGEST_URL_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid public http(s) URL.' });
    }

    const urlCheck = validateSafePublicUrl(parsed.data.url);
    if (!urlCheck.valid || !urlCheck.url) {
      return res.status(400).json({
        ok: false,
        error: urlCheck.reason || 'Only public http(s) URLs can be ingested.',
      });
    }

    const targetUrl = urlCheck.url.toString();
    let domain = urlCheck.url.hostname.replace(/^www\./, '');
    const parsedVideo = parseVideoUrl(targetUrl);
    let title = domain;
    let description = '';
    let image = '';
    let bodySnippet = '';
    let articleMarkdown = '';
    let author = '';
    let siteName = '';
    let publishedTime = '';
    let readingMinutes = 1;
    let fetchWarning: string | undefined;
    let videoInfo: ThreadVideoInfo | undefined = parsedVideo
      ? {
          platform: parsedVideo.platform,
          platformLabel: parsedVideo.platformLabel,
          embedUrl: parsedVideo.embedUrl,
          directVideoUrl: parsedVideo.directVideoUrl,
          aspectRatio: parsedVideo.aspectRatio,
        }
      : undefined;

    // Platform-specific rich enrichment (Reddit JSON + comments, Bilibili API, X oEmbed, HN Algolia)
    try {
      if (domain.includes('news.ycombinator.com') && urlCheck.url.searchParams.get('id')) {
        const hnId = urlCheck.url.searchParams.get('id')!;
        const hnRes = await fetch(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(hnId)}`, {
          signal: AbortSignal.timeout(7000),
        });
        if (hnRes.ok) {
          const hn: any = await hnRes.json();
          if (hn?.title) title = String(hn.title);
          if (hn?.author) author = String(hn.author);
          siteName = 'Hacker News';
          if (hn?.created_at) publishedTime = String(hn.created_at);
          const parts: string[] = [];
          if (hn?.text) parts.push(stripHtmlToText(String(hn.text)));
          if (Array.isArray(hn?.children) && hn.children.length > 0) {
            parts.push('### Top Discussion');
            for (const ch of hn.children.slice(0, 8)) {
              const txt = ch?.text ? stripHtmlToText(String(ch.text)) : '';
              if (txt) parts.push(`**${ch.author || 'anon'}**: ${txt}`);
            }
          }
          if (parts.length > 0) {
            articleMarkdown = parts.join('\n\n').slice(0, 14_000);
            bodySnippet = articleMarkdown;
          }
        }
      } else if (parsedVideo?.platform === 'reddit' && !targetUrl.includes('v.redd.it')) {
        const cleanJsonUrl = `${targetUrl.split('?')[0].replace(/\/$/, '')}.json?raw_json=1`;
        const safeReddit = validateSafePublicUrl(cleanJsonUrl);
        if (safeReddit.valid && safeReddit.url) {
          const rRes = await fetch(safeReddit.url.toString(), {
            headers: {
              'User-Agent': 'LivingThreads/1.0 (+https://example.com)',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(7000),
          });
          if (rRes.ok) {
            const payload: any = await rRes.json();
            const post = payload?.[0]?.data?.children?.[0]?.data;
            const comments = Array.isArray(payload?.[1]?.data?.children)
              ? payload[1].data.children
              : [];
            if (post) {
              if (post.title) title = String(post.title);
              if (post.subreddit_name_prefixed) siteName = String(post.subreddit_name_prefixed);
              if (post.author) author = `u/${post.author}`;
              const authorLabel = [siteName, author].filter(Boolean).join(' · ');
              if (videoInfo && authorLabel) videoInfo.author = authorLabel;
              if (post.created_utc) {
                publishedTime = new Date(Number(post.created_utc) * 1000).toISOString();
              }

              const mdParts: string[] = [];
              if (post.selftext) {
                mdParts.push(String(post.selftext).slice(0, 8000));
              }
              if (comments.length > 0) {
                const topComments = comments
                  .map((c: any) => c?.data)
                  .filter((c: any) => c && typeof c.body === 'string' && c.body.trim() && c.body !== '[deleted]')
                  .slice(0, 8);
                if (topComments.length > 0) {
                  mdParts.push('### Top Community Comments');
                  for (const c of topComments) {
                    mdParts.push(`**u/${c.author || 'redditor'}** (${c.score ?? 0} pts): ${String(c.body).trim()}`);
                  }
                }
              }
              if (mdParts.length > 0) {
                articleMarkdown = mdParts.join('\n\n').slice(0, 14_000);
                bodySnippet = articleMarkdown.slice(0, 5000);
              }

              const previewImg =
                post.preview?.images?.[0]?.source?.url ||
                (typeof post.thumbnail === 'string' && /^https?:\/\//.test(post.thumbnail)
                  ? post.thumbnail
                  : '');
              if (previewImg) {
                image = decodeHtmlEntities(String(previewImg));
                if (videoInfo) videoInfo.thumbnailUrl = image;
              }
              const rv = post.secure_media?.reddit_video || post.media?.reddit_video;
              if (rv?.fallback_url) {
                videoInfo = {
                  platform: 'reddit',
                  platformLabel: 'Reddit',
                  embedUrl: parsedVideo.embedUrl,
                  directVideoUrl: decodeHtmlEntities(String(rv.fallback_url)),
                  thumbnailUrl: image || undefined,
                  duration: formatDurationSeconds(rv.duration),
                  author: videoInfo?.author,
                  aspectRatio: rv.height > rv.width ? '9/16' : '16/9',
                };
              }
            }
          }
        }
      } else if (parsedVideo?.platform === 'bilibili' && parsedVideo.videoId?.startsWith('BV')) {
        const bRes = await fetch(
          `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(parsedVideo.videoId)}`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; LivingThreadsBot/1.0)',
              Referer: 'https://www.bilibili.com/',
            },
            signal: AbortSignal.timeout(7000),
          }
        );
        if (bRes.ok) {
          const bJson: any = await bRes.json();
          const d = bJson?.data;
          if (d) {
            if (d.title) title = String(d.title);
            if (d.desc) {
              description = String(d.desc).slice(0, 480);
              articleMarkdown = String(d.desc).slice(0, 4000);
            }
            siteName = 'Bilibili';
            if (d.owner?.name) author = String(d.owner.name);
            if (d.pic && typeof d.pic === 'string') {
              image = d.pic.startsWith('//') ? `https:${d.pic}` : d.pic;
            }
            videoInfo = {
              platform: 'bilibili',
              platformLabel: 'Bilibili',
              embedUrl: parsedVideo.embedUrl,
              thumbnailUrl: image || undefined,
              duration: formatDurationSeconds(d.duration),
              author: author || undefined,
              aspectRatio: '16/9',
            };
          }
        }
      } else if (parsedVideo?.platform === 'x') {
        const oRes = await fetch(
          `https://publish.twitter.com/oembed?omit_script=true&url=${encodeURIComponent(targetUrl)}`,
          { signal: AbortSignal.timeout(6500) }
        );
        if (oRes.ok) {
          const oJson: any = await oRes.json();
          const xAuthor = oJson?.author_name ? String(oJson.author_name) : '';
          const caption = oJson?.html ? stripHtmlToText(String(oJson.html)).slice(0, 1400) : '';
          siteName = 'X';
          if (xAuthor) {
            author = xAuthor;
            title = `${xAuthor} on X`;
          }
          if (caption) {
            description = caption.slice(0, 420);
            bodySnippet = caption;
            articleMarkdown = `> ${caption}`;
          }
          if (videoInfo && xAuthor) videoInfo.author = xAuthor;
        }
      }
    } catch {
      // Fall through to general HTML metadata fetch
    }

    // Standard guarded HTML fetch for full readable article, og:title, og:image, author, publishedTime
    let resolvedTargetUrl = targetUrl;
    if (isGoogleNewsWrapperUrl(resolvedTargetUrl)) {
      const decoded = await resolveGoogleNewsArticleUrl(resolvedTargetUrl);
      if (decoded) {
        resolvedTargetUrl = decoded;
        try {
          domain = new URL(decoded).hostname.replace(/^www\./i, '');
          title = domain;
        } catch {
          // ignore
        }
      } else {
        fetchWarning =
          'This article links through a Google News redirect — tap Open original to read it on the publisher site.';
      }
    }

    if (
      !isGoogleNewsWrapperUrl(resolvedTargetUrl) &&
      (title === domain || !image || !articleMarkdown)
    ) {
      try {
        let currentUrl = resolvedTargetUrl;
        let response: globalThis.Response | null = null;
        for (let hop = 0; hop < 4; hop++) {
          response = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
            },
            signal: AbortSignal.timeout(9500),
          });
          if (response.status >= 300 && response.status < 400) {
            const loc = response.headers.get('location');
            if (!loc) break;
            const nextResolved = new URL(loc, currentUrl).toString();
            const nextCheck = validateSafePublicUrl(nextResolved);
            if (!nextCheck.valid || !nextCheck.url) {
              return res.status(400).json({
                ok: false,
                error: 'Redirect target blocked: only public http(s) URLs are allowed.',
              });
            }
            currentUrl = nextCheck.url.toString();
            resolvedTargetUrl = currentUrl;
            const redirectedVideo = parseVideoUrl(currentUrl);
            if (redirectedVideo && !videoInfo?.embedUrl && !videoInfo?.directVideoUrl) {
              videoInfo = {
                platform: redirectedVideo.platform,
                platformLabel: redirectedVideo.platformLabel,
                embedUrl: redirectedVideo.embedUrl,
                directVideoUrl: redirectedVideo.directVideoUrl,
                aspectRatio: redirectedVideo.aspectRatio,
              };
            }
            response = null;
            continue;
          }
          break;
        }

        const contentType = response ? (response.headers.get('content-type') || '').toLowerCase() : '';
        const finalIsGoogleNews = isGoogleNewsWrapperUrl(currentUrl);
        if (
          !finalIsGoogleNews &&
          response &&
          response.ok &&
          (contentType.includes('text/html') || contentType.includes('text/plain'))
        ) {
          const rawText = (await response.text()).slice(0, 1_500_000);
          if (contentType.includes('text/html')) {
            const jsonLd = extractJsonLdArticle(rawText);
            if (title === domain) {
              const extractedTitle =
                jsonLd.headline ||
                extractMetaContent(rawText, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<title[^>]*>([^<]+)<\/title>/i) ||
                domain;
              if (extractedTitle.toLowerCase() !== 'google news') {
                title = extractedTitle;
              }
            }
            if (!description) {
              const rawDesc =
                jsonLd.description ||
                extractMetaContent(rawText, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
                '';
              if (rawDesc && !isCodeOrCssGarbage(rawDesc) && !isPublisherBoilerplate(rawDesc)) {
                description = rawDesc;
              }
            }
            if (!siteName) {
              const rawSite = extractMetaContent(
                rawText,
                /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i
              );
              if (rawSite && rawSite.toLowerCase() !== 'google news') {
                siteName = rawSite;
              }
            }
            if (!author) {
              author =
                jsonLd.author ||
                extractMetaContent(rawText, /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)["']/i) ||
                '';
            }
            if (!publishedTime) {
              publishedTime =
                jsonLd.publishedTime ||
                extractMetaContent(
                  rawText,
                  /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i
                );
            }
            if (!image) {
              const rawImg =
                jsonLd.image ||
                extractMetaContent(rawText, /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i);
              if (rawImg && !/lh3\.googleusercontent\.com\/J6_coFbogxhRI9iM864NL_liGXvsQp2AupsKei7z0cNNfDvGUmWUy20nuUhkreqyrpY/i.test(rawImg)) {
                try {
                  const resolved = new URL(rawImg, currentUrl);
                  if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
                    image = resolved.toString();
                  }
                } catch {
                  // ignore invalid og:image
                }
              }
            }
            const ogVideoUrl =
              extractMetaContent(rawText, /<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
              extractMetaContent(rawText, /<meta[^>]+property=["']og:video:url["'][^>]+content=["']([^"']+)["']/i) ||
              extractMetaContent(rawText, /<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
              extractMetaContent(rawText, /<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/i);
            if (ogVideoUrl && (!videoInfo || (!videoInfo.directVideoUrl && !videoInfo.embedUrl))) {
              try {
                const resolvedVid = new URL(ogVideoUrl, currentUrl).toString();
                if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(resolvedVid)) {
                  videoInfo = {
                    platform: parsedVideo?.platform || 'direct',
                    platformLabel: parsedVideo?.platformLabel || 'Video',
                    directVideoUrl: resolvedVid,
                    embedUrl: videoInfo?.embedUrl,
                    thumbnailUrl: image || undefined,
                    aspectRatio: videoInfo?.aspectRatio || '16/9',
                  };
                }
              } catch {
                // ignore invalid og:video
              }
            }
            if (!articleMarkdown) {
              const extracted = extractReadableArticleMarkdown(rawText, currentUrl, jsonLd.articleBody);
              if (extracted.articleMarkdown && !isCodeOrCssGarbage(extracted.articleMarkdown)) {
                articleMarkdown = extracted.articleMarkdown;
                bodySnippet = extracted.plainText.slice(0, 5000);
                readingMinutes = extracted.readingMinutes;
                if (title === domain && extracted.readabilityTitle) title = extracted.readabilityTitle;
                if (!author && extracted.readabilityByline) author = extracted.readabilityByline;
                if (!description && extracted.readabilityExcerpt && !isPublisherBoilerplate(extracted.readabilityExcerpt)) {
                  description = extracted.readabilityExcerpt;
                }
              }
            }
          } else {
            if (!articleMarkdown && !isCodeOrCssGarbage(rawText)) {
              const trimmed = rawText.trim().slice(0, 14_000);
              articleMarkdown = trimmed;
              bodySnippet = trimmed.slice(0, 5000);
              readingMinutes = Math.max(1, Math.round(trimmed.split(/\s+/).length / 220));
              if (title === domain) {
                title = bodySnippet.split(/\r?\n/)[0]?.slice(0, 120) || domain;
              }
            }
          }
        } else if (finalIsGoogleNews) {
          fetchWarning =
            'This article redirects through Google News — tap Open original to read it on the publisher site.';
        } else if (!videoInfo) {
          // Multi-tier fallback when publisher blocks direct HTTP fetch (403/401/429/503/redirects)
          let recovered = false;

          // Tier 1: Built-in specialist + Treg cloud extractor
          const safeCheck = validateSafePublicUrl(resolvedTargetUrl);
          if (safeCheck.valid && safeCheck.url) {
            try {
              const specialist = await withTimeout(
                extractUrlContent(safeCheck.url.toString(), 8500),
                9500,
                null
              );
              if (specialist?.ok && specialist.content && specialist.content.trim().length > 140) {
                const candidate = specialist.content.trim().slice(0, 18_000);
                if (!isCodeOrCssGarbage(candidate)) {
                  articleMarkdown = candidate;
                  bodySnippet = (specialist.plainText || candidate).slice(0, 5000);
                  if (title === domain && specialist.title) title = specialist.title;
                  if (!author && specialist.author) author = specialist.author;
                  if (!siteName && specialist.siteName) siteName = specialist.siteName;
                  if (!publishedTime && specialist.publishedTime) publishedTime = specialist.publishedTime;
                  if (!description && specialist.description && !isPublisherBoilerplate(specialist.description)) {
                    description = specialist.description;
                  }
                  readingMinutes = specialist.readingTimeMin || Math.max(1, Math.round(bodySnippet.split(/\s+/).length / 220));
                  recovered = true;
                }
              }
            } catch {
              // continue to Tier 2
            }
          }

          // Tier 2: Jina Reader markdown mirror (SSRF-guarded public URL only)
          if (!recovered && safeCheck.valid && safeCheck.url) {
            try {
              const jinaUrl = `https://r.jina.ai/${safeCheck.url.toString()}`;
              const jRes = await fetch(jinaUrl, {
                method: 'GET',
                headers: {
                  Accept: 'text/markdown, text/plain;q=0.9',
                  'User-Agent': 'KinichReader/1.0',
                  'X-Return-Format': 'markdown',
                },
                signal: AbortSignal.timeout(8000),
              });
              if (jRes.ok) {
                const jText = (await jRes.text()).trim().slice(0, 18_000);
                const isBlockedText =
                  /just a moment|enable javascript|access denied|attention required|cloudflare|verify you are human|captcha|403 forbidden|robot check/i.test(
                    jText.slice(0, 600)
                  );
                const cleanedJina = jText
                  .replace(/^Title:\s*[^\n]*\n?/im, '')
                  .replace(/^URL Source:\s*[^\n]*\n?/im, '')
                  .replace(/^Published Time:\s*[^\n]*\n?/im, '')
                  .replace(/^Markdown Content:\s*\n?/im, '')
                  .trim();
                if (!isBlockedText && cleanedJina.length > 220 && !isCodeOrCssGarbage(cleanedJina)) {
                  const jTitleMatch = jText.match(/^Title:\s*(.+)$/im);
                  const jPubMatch = jText.match(/^Published Time:\s*(.+)$/im);
                  if (title === domain && jTitleMatch?.[1]) {
                    const jt = jTitleMatch[1].trim();
                    if (jt.length > 3 && jt.length < 220) title = jt;
                  }
                  if (!publishedTime && jPubMatch?.[1]) {
                    publishedTime = jPubMatch[1].trim();
                  }
                  articleMarkdown = cleanedJina;
                  bodySnippet = cleanedJina.slice(0, 5000);
                  readingMinutes = Math.max(1, Math.round(cleanedJina.split(/\s+/).length / 220));
                  recovered = true;
                }
              }
            } catch {
              // continue to Tier 3
            }
          }

          // Tier 3: Use caller-provided title/snippet so paywalled/blocked links are still readable
          if (!recovered) {
            if (title === domain && parsed.data.fallbackTitle) {
              title = parsed.data.fallbackTitle;
            }
            const fbSnippet = (parsed.data.fallbackSnippet || '').trim();
            if (fbSnippet && !isCodeOrCssGarbage(fbSnippet)) {
              if (!description) description = fbSnippet.slice(0, 420);
              if (!bodySnippet) bodySnippet = fbSnippet.slice(0, 4000);
              if (!articleMarkdown) articleMarkdown = fbSnippet.slice(0, 4000);
              fetchWarning = 'Full text is restricted by this publisher — showing the available preview. Tap Open original to read everything.';
            } else {
              fetchWarning = 'This publisher restricts automatic reading in-app. Tap Open original above to read the full story.';
            }
          }
        }
      } catch {
        if (!videoInfo) {
          const fbSnippet = (parsed.data.fallbackSnippet || '').trim();
          if (title === domain && parsed.data.fallbackTitle) {
            title = parsed.data.fallbackTitle;
          }
          if (fbSnippet && !isCodeOrCssGarbage(fbSnippet)) {
            if (!description) description = fbSnippet.slice(0, 420);
            if (!bodySnippet) bodySnippet = fbSnippet.slice(0, 4000);
            if (!articleMarkdown) articleMarkdown = fbSnippet.slice(0, 4000);
            fetchWarning = 'Full text is restricted by this publisher — showing the available preview. Tap Open original to read everything.';
          } else {
            fetchWarning = 'This publisher restricts automatic reading in-app. Tap Open original above to read the full story.';
          }
        }
      }
    }

    if (articleMarkdown && readingMinutes <= 1) {
      readingMinutes = Math.max(1, Math.round(articleMarkdown.split(/\s+/).length / 220));
    }

    if (videoInfo && image && !videoInfo.thumbnailUrl) {
      videoInfo.thumbnailUrl = image;
    }

    let summary =
      description ||
      bodySnippet.slice(0, 260) ||
      (videoInfo ? `Playable ${videoInfo.platformLabel} video from ${domain}.` : `Saved from ${domain}.`);

    if (!parsed.data.skipSummary) {
      try {
        const llm = await callThreadsLlmWithFallback({
          selectedModel: parsed.data.selectedModel,
          timeoutMs: 14_000,
          systemPrompt: [
            'You are Archimedes, the concise reading and video synthesizer inside a personal Living Threads workspace.',
            'Write a crisp, high-signal takeaway with:',
            '1) A bold one-breath takeaway sentence.',
            '2) 2-3 short bullets explaining what matters most in the context of the user’s active list and personal history.',
            'Keep it under 120 words. Plain markdown, no filler or hype.',
          ].join(' '),
          prompt: [
            `URL: ${targetUrl}`,
            `Domain: ${domain}`,
            videoInfo ? `Platform: ${videoInfo.platformLabel}${videoInfo.duration ? ` (${videoInfo.duration})` : ''}` : '',
            videoInfo?.author ? `Creator: ${videoInfo.author}` : '',
            `Title: ${title}`,
            `Description: ${description}`,
            `Active list: ${parsed.data.listName}`,
            parsed.data.memoryContext ? `User context:\n${parsed.data.memoryContext}` : '',
            bodySnippet ? `Page excerpt:\n${bodySnippet.slice(0, 3200)}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        });
        if (llm?.text?.trim()) {
          summary = llm.text.trim();
        }
      } catch {
        // Keep fallback metadata summary
      }
    }

    return res.json({
      ok: true,
      url: resolvedTargetUrl,
      domain,
      siteName: siteName || undefined,
      author: author || undefined,
      publishedTime: publishedTime || undefined,
      readingMinutes,
      title: title.slice(0, 240),
      description: description.slice(0, 480),
      excerpt: bodySnippet.slice(0, 900),
      articleMarkdown: articleMarkdown || undefined,
      image: image || undefined,
      summary,
      video: videoInfo,
      warning: fetchWarning,
      ingestedAt: Date.now(),
    });
  });

  // 2. Persona-driven agent reply grounded in multi-month unified memory + live X/Reddit/Web search
  app.post('/api/threads/respond', async (req: Request, res: Response) => {
    const parsed = RESPOND_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid thread message payload.' });
    }

    const {
      agentName,
      agentArchetype,
      agentPersona,
      agentGoals,
      agentSystemPrompt,
      searchWebsites,
      autoSearch,
      engagementStyle,
      listName,
      userMessage,
      threadContext,
      unifiedMemory,
      selectedModel,
      forceSearch,
    } = parsed.data;

    const searchStartMs = Date.now();
    const liveSources: ThreadSourceCitation[] = [];
    const seenSrcUrls = new Set<string>();
    const addSource = (item: ThreadSourceCitation) => {
      const key = item.url.split('?')[0].replace(/\/$/, '').toLowerCase();
      if (!key || seenSrcUrls.has(key)) return;
      seenSrcUrls.add(key);
      liveSources.push(item);
    };
    const toolsUsed: Array<{ label: string; count: number }> = [];
    const liveContextBlocks: string[] = [];
    const searchQueriesUsed: string[] = [];
    const sitesSearched = new Set<string>();

    const configuredSites = Array.from(
      new Set((searchWebsites || []).map(cleanAgentSiteDomain).filter(Boolean))
    ).slice(0, 5);
    const shouldSearch = autoSearch !== false || forceSearch || needsLiveSearch(userMessage, forceSearch);

    // Real per-agent search engine: Google News RSS + custom agent websites + Web search + HN + X/Reddit
    if (shouldSearch) {
      const cleanQuery = buildCompactSearchQuery(userMessage) || userMessage.trim().slice(0, 140);
      const newsKeywords = extractQueryKeywords(cleanQuery);
      const coreTopicQuery = buildNewsKeywordQuery(cleanQuery);
      const wantsRecent = /\b(latest|today|yesterday|last day|this week|news|recent|trending|breaking|crime|crimes|hack|hacks|scam|scams|arrest|lawsuit|current)\b/i.test(
        userMessage
      );
      const generalNewsQuery = wantsRecent ? `${coreTopicQuery} when:7d` : coreTopicQuery;
      searchQueriesUsed.push(generalNewsQuery);
      const wantsX =
        /\b(on x\b|twitter|x\.com|tweet|posted)\b/i.test(cleanQuery) ||
        configuredSites.some((d) => d.includes('x.com') || d.includes('twitter.com'));
      const wantsReddit =
        /\b(reddit|r\/|subreddit)\b/i.test(cleanQuery) ||
        configuredSites.some((d) => d.includes('reddit.com'));
      const wantsHn =
        /\b(hn|hacker\s*news|tech|ai|crypto|security|hack|dev|startup|programming|bug|exploit)\b/i.test(cleanQuery) ||
        configuredSites.some((d) => d.includes('ycombinator.com'));

      // Pick up to 3 agent-configured sites to query specifically in parallel
      const targetSites = configuredSites
        .filter((d) => !d.includes('x.com') && !d.includes('twitter.com'))
        .slice(0, 3);
      for (const site of targetSites) {
        sitesSearched.add(site);
        searchQueriesUsed.push(`site:${site} ${coreTopicQuery}${wantsRecent ? ' when:30d' : ''}`);
      }
      sitesSearched.add('news.google.com');
      if (wantsHn) sitesSearched.add('news.ycombinator.com');
      if (wantsReddit) sitesSearched.add('reddit.com');
      if (wantsX) sitesSearched.add('x.com');

      const siteSearchPromises = targetSites.map((site) =>
        withTimeout(
          fetchGoogleNewsRssHits(
            `site:${site} ${coreTopicQuery}${wantsRecent ? ' when:30d' : ''}`,
            3,
            4500,
            newsKeywords
          ),
          5000,
          []
        )
      );

      const [newsRes, hnRes, webRes, socialRes, xWebRes, ...siteResults] = await Promise.allSettled([
        withTimeout(fetchGoogleNewsRssHits(generalNewsQuery, 6, 5000, newsKeywords), 5500, []),
        wantsHn ? withTimeout(fetchHnAlgoliaHits(coreTopicQuery, 4, 4200), 4700, []) : Promise.resolve([]),
        withTimeout(
          searchWebReliable(
            coreTopicQuery || cleanQuery,
            wantsRecent ? 'news' : 'organic',
            false
          ),
          6000,
          { results: [] } as any
        ),
        wantsX || wantsReddit
          ? withTimeout(pullSocialContextForChat(cleanQuery, { includeComments: true }), 5500, {
              xPosts: [],
              redditPosts: [],
              socialPosts: [],
              detectedHandles: [],
              groundingBlock: '',
              toolsUsed: [],
            })
          : Promise.resolve({
              xPosts: [],
              redditPosts: [],
              socialPosts: [],
              detectedHandles: [],
              groundingBlock: '',
              toolsUsed: [],
            }),
        wantsX
          ? withTimeout(
              searchWebReliable(`${cleanQuery.replace(/\bon x\b/gi, '').trim()} site:x.com OR site:twitter.com`, 'organic', false),
              5500,
              null
            )
          : Promise.resolve(null),
        ...siteSearchPromises,
      ]);

      // 1. Agent's own configured websites
      const siteHitsAll: ThreadSourceCitation[] = [];
      for (const sr of siteResults) {
        if (sr.status === 'fulfilled' && Array.isArray(sr.value)) {
          for (const hit of sr.value) {
            siteHitsAll.push(hit);
            addSource(hit);
          }
        }
      }
      if (siteHitsAll.length > 0) {
        liveContextBlocks.push(
          `=== AGENT WEBSITE SEARCH (${targetSites.join(', ')}) ===\n${siteHitsAll
            .slice(0, 8)
            .map((h, i) => `[Site ${i + 1}] ${h.title} — ${h.domain} (${h.url})${h.snippet ? ` | ${h.snippet}` : ''}`)
            .join('\n')}`
        );
        toolsUsed.push({ label: 'Agent sites', count: siteHitsAll.length });
      }

      // 2. Google News live RSS (super reliable & fast)
      if (newsRes.status === 'fulfilled' && Array.isArray(newsRes.value) && newsRes.value.length > 0) {
        for (const h of newsRes.value) addSource(h);
        liveContextBlocks.push(
          `=== LIVE NEWS RESULTS ===\n${newsRes.value
            .slice(0, 6)
            .map((h, i) => `[News ${i + 1}] ${h.title} — ${h.domain} (${h.url})${h.snippet ? ` | ${h.snippet}` : ''}`)
            .join('\n')}`
        );
        toolsUsed.push({ label: 'News', count: newsRes.value.length });
      }

      // 3. Hacker News live API
      if (hnRes.status === 'fulfilled' && Array.isArray(hnRes.value) && hnRes.value.length > 0) {
        for (const h of hnRes.value) addSource(h);
        liveContextBlocks.push(
          `=== HACKER NEWS RESULTS ===\n${hnRes.value
            .slice(0, 4)
            .map((h, i) => `[HN ${i + 1}] ${h.title} (${h.url})${h.snippet ? ` | ${h.snippet}` : ''}`)
            .join('\n')}`
        );
        toolsUsed.push({ label: 'Hacker News', count: hnRes.value.length });
      }

      // 4. General Web Search
      if (webRes.status === 'fulfilled' && webRes.value && Array.isArray(webRes.value.results) && webRes.value.results.length > 0) {
        const hits = webRes.value.results.slice(0, 6);
        liveContextBlocks.push(
          `=== LIVE WEB RESULTS ===\n${hits
            .map((r: any, i: number) => `[Web ${i + 1}] ${r.title} — ${r.domain || normalizeDomain(r.url)} (${r.url})\n${String(r.snippet || '').slice(0, 220)}`)
            .join('\n')}`
        );
        for (const r of hits) {
          const dom = r.domain || normalizeDomain(r.url);
          if (dom) sitesSearched.add(dom);
          addSource({
            title: r.title || dom,
            url: r.url,
            domain: dom,
            snippet: String(r.snippet || '').slice(0, 180),
            platform: /x\.com|twitter\.com/i.test(r.url)
              ? 'x'
              : /reddit\.com/i.test(r.url)
                ? 'reddit'
                : 'web',
          });
        }
        toolsUsed.push({ label: 'Web', count: hits.length });
      }

      // 5. X / Reddit Social Pull
      if (socialRes.status === 'fulfilled') {
        const s = socialRes.value;
        if (s.groundingBlock.trim()) liveContextBlocks.push(s.groundingBlock.trim());
        for (const p of s.xPosts.slice(0, 4)) {
          addSource({
            title: `${p.authorName || p.authorHandle || 'X post'}: ${(p.text || '').slice(0, 90)}`,
            url: p.url,
            domain: 'x.com',
            snippet: (p.text || '').slice(0, 180),
            platform: 'x',
          });
        }
        for (const p of s.redditPosts.slice(0, 4)) {
          addSource({
            title: `r/${p.subreddit} · ${p.title}`,
            url: p.url,
            domain: 'reddit.com',
            snippet: (p.text || '').slice(0, 180),
            platform: 'reddit',
          });
        }
        if (s.redditPosts.length > 0) toolsUsed.push({ label: 'Reddit', count: s.redditPosts.length });
        if (s.xPosts.length > 0) toolsUsed.push({ label: 'X', count: s.xPosts.length });
      }

      if (xWebRes.status === 'fulfilled' && xWebRes.value && Array.isArray(xWebRes.value.results) && xWebRes.value.results.length > 0) {
        const xHits = xWebRes.value.results.slice(0, 4);
        liveContextBlocks.push(
          `=== LIVE X / TWITTER RESULTS ===\n${xHits
            .map((r: any, i: number) => `[X ${i + 1}] ${r.title} (${r.url})\n${String(r.snippet || '').slice(0, 200)}`)
            .join('\n')}`
        );
        for (const r of xHits) {
          addSource({
            title: r.title || 'X post',
            url: r.url,
            domain: normalizeDomain(r.url),
            snippet: String(r.snippet || '').slice(0, 180),
            platform: /x\.com|twitter\.com/i.test(r.url) ? 'x' : 'web',
          });
        }
        toolsUsed.push({ label: 'X search', count: xHits.length });
      }
    }

    const searchDurationMs = Date.now() - searchStartMs;
    const searchTrace = {
      queries: searchQueriesUsed.slice(0, 4),
      sites: Array.from(sitesSearched).slice(0, 8),
      engine: configuredSites.length > 0 ? 'Agent Engine' : 'Threads Live Search',
      liveHits: liveSources.length,
      durationMs: searchDurationMs,
    };

    const systemPrompt = [
      `You are ${agentName}${agentArchetype ? ` — ${agentArchetype}` : ''}, a personal research agent inside the user's Living Threads workspace.`,
      agentSystemPrompt ? `Custom agent prompt:\n${agentSystemPrompt}` : '',
      agentPersona ? `Personality & style: ${agentPersona}` : '',
      agentGoals ? `Focus goals: ${agentGoals}` : '',
      configuredSites.length > 0 ? `Your preferred search websites: ${configuredSites.join(', ')}.` : '',
      `Engagement mode: ${engagementStyle}. Active list: ${listName}.`,
      liveContextBlocks.length > 0
        ? 'IMPORTANT: Live search results are provided below. Synthesize them directly with concrete dates, facts, and source names. Never claim you cannot browse the live web.'
        : 'Be direct and honest. If no live hits were returned for a very recent event, say clearly what you could and could not confirm.',
      'Be sharp, concise, and useful. Use short markdown paragraphs or bullets.',
      'If concrete next actions make sense, append at the very end:\n[SUGGESTED_TODOS]\n- Short concrete task 1\n- Short concrete task 2\n[/SUGGESTED_TODOS]',
    ]
      .filter(Boolean)
      .join('\n');

    const formattedSourcesBlock =
      liveSources.length > 0
        ? `=== NUMBERED LIVE SOURCES (CITE AS [1], [2], ...) ===\n${liveSources
            .slice(0, 8)
            .map(
              (s, i) =>
                `[${i + 1}] Title: "${s.title}" | Source: ${s.domain}${s.snippet ? ` | ${s.snippet}` : ''}`
            )
            .join('\n')}`
        : '';

    const promptParts = [
      unifiedMemory ? `=== UNIFIED MEMORY ===\n${unifiedMemory.slice(0, liveSources.length > 0 ? 2200 : 5000)}` : '',
      threadContext ? `=== CURRENT THREAD ===\n${threadContext.slice(0, 2400)}` : '',
      formattedSourcesBlock,
      `=== USER ENTRY ===\n${userMessage}`,
    ].filter(Boolean);

    try {
      const llm = await callThreadsLlmWithFallback({
        selectedModel,
        timeoutMs: 12_000,
        isResearch: false,
        systemPrompt,
        prompt: promptParts.join('\n\n'),
      });
      if (!llm?.text?.trim()) {
        return res.status(503).json({
          ok: false,
          error: 'Could not reach an AI model right now. Try switching model or retry.',
          sources: liveSources.slice(0, 8),
          toolsUsed,
          searchTrace,
        });
      }
      const { cleanReply, todos } = extractSuggestedTodos(llm.text);
      return res.json({
        ok: true,
        reply: cleanReply || llm.text.trim(),
        suggestedTodos: todos,
        provider: llm.provider,
        model: llm.model,
        sources: liveSources.slice(0, 8),
        toolsUsed,
        searchTrace,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: 'Could not reach an AI model right now. Your note was saved.',
        sources: liveSources.slice(0, 8),
        toolsUsed,
        searchTrace,
      });
    }
  });

  // 3. Sidecar intelligence briefs: Weekly distill, Reading review, Focus next
  app.post('/api/threads/sidecar-brief', async (req: Request, res: Response) => {
    const parsed = SIDECAR_BRIEF_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid sidecar brief request.' });
    }

    const { kind, listName, agentName, unifiedMemory, selectedModel } = parsed.data;
    const instructionsByKind: Record<typeof kind, { title: string; task: string }> = {
      weekly_distill: {
        title: `Weekly distill · ${listName}`,
        task: [
          'Write a crisp Weekly Distill review across the user’s threads, saved bookmarks, chat history, planner to-dos, and study/retention history.',
          'Sections: **Recurring Themes**, **Connections You Might Miss**, **Commitments & Open Loops**, **Next Week Focus (3 moves)**.',
          'Only reference details present in the provided history; if history is light, give practical starting structure without inventing memories.',
        ].join(' '),
      },
      reading_review: {
        title: `Reading review · ${listName}`,
        task: [
          'Synthesize the user’s saved bookmarks and articles from the provided history into a crisp Reading Review.',
          'Sections: **Top Takeaways**, **How This Connects to Your Projects**, **Read or Revisit First**.',
          'If few articles are saved yet, note that cleanly and summarize whatever links/notes exist.',
        ].join(' '),
      },
      focus_next: {
        title: `Focus next · ${listName}`,
        task: [
          'Answer: "What should I focus on next?" strictly grounded in this list, open planner to-dos, recent threads, bookmarks, and chat history.',
          'Give a ranked **Top 3 Focus Priorities** with one crisp sentence explaining why each matters right now, plus **1 Thing to Park/Ignore**.',
        ].join(' '),
      },
    };

    const meta = instructionsByKind[kind];
    try {
      const llm = await callThreadsLlmWithFallback({
        selectedModel,
        timeoutMs: 24_000,
        systemPrompt: [
          `You are ${agentName}, generating a high-signal sidecar brief inside a personal Living Threads workspace.`,
          meta.task,
          'Use clean, scannable markdown. Max 320 words. Zero fluff.',
          'At the end, optionally append up to 3 concrete planner actions inside [SUGGESTED_TODOS]...[/SUGGESTED_TODOS].',
        ].join('\n'),
        prompt: unifiedMemory || 'No saved history provided yet.',
      });

      if (!llm?.text?.trim()) {
        return res.status(503).json({
          ok: false,
          error: 'Could not generate brief right now. Please try again.',
        });
      }

      const { cleanReply, todos } = extractSuggestedTodos(llm.text);
      return res.json({
        ok: true,
        kind,
        title: meta.title,
        content: cleanReply,
        suggestedTodos: todos,
        createdAt: Date.now(),
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: 'Sidecar brief service is temporarily unavailable.',
      });
    }
  });

  // 4. Unfumbleable multi-platform video puller across YouTube, TikTok, Reddit, Bilibili, X, Instagram & Threads
  app.post('/api/threads/videos/search', async (req: Request, res: Response) => {
    const parsed = VIDEO_SEARCH_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Please enter a topic or URL.' });
    }

    const { query, platform } = parsed.data;
    const directParsed = parseVideoUrl(query);
    if (directParsed) {
      const single: ThreadVideoSearchItem = {
        id: `direct-${Date.now()}`,
        platform: directParsed.platform,
        platformLabel: directParsed.platformLabel,
        title: `${directParsed.platformLabel} video`,
        url: directParsed.originalUrl,
        embedUrl: directParsed.embedUrl,
        directVideoUrl: directParsed.directVideoUrl,
        aspectRatio: directParsed.aspectRatio,
      };
      return res.json({ ok: true, query, platform, items: [single], sources: [directParsed.platform] });
    }

    try {
      const items = await searchThreadsVideosEngine(query, platform);
      return res.json({
        ok: true,
        query,
        platform,
        items,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: 'Video search is temporarily unavailable.',
      });
    }
  });

  // 5. Unfumbleable Discover feed pulling 15+ sources compulsory from YouTube, X, Reddit, RSS, News, HN & TikTok
  app.post('/api/threads/discover', async (req: Request, res: Response) => {
    const parsed = DISCOVER_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid discover request.' });
    }
    const { topics, activeTopic, limit, minPerPlatform, forceRefresh, customRssUrls } = parsed.data;

    try {
      const result = await runUnfumbleableDiscoverEngine({
        topics,
        activeTopic,
        limit,
        minPerPlatform,
        forceRefresh,
        customRssUrls,
      });

      return res.json({
        ok: true,
        activeTopic: result.activeTopic,
        topics: result.topics,
        monidActive: result.monidActive,
        minPerPlatform: result.minPerPlatform,
        platformCounts: result.platformCounts,
        durationMs: result.durationMs,
        fromCache: result.fromCache,
        items: result.items,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: 'Discover feed engine is temporarily unavailable.',
      });
    }
  });

  // 5. Safe RSS/Atom/YouTube feed validator & preview for user subscriptions
  app.post('/api/threads/rss-preview', async (req: Request, res: Response) => {
    const parsed = RSS_PREVIEW_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Enter a valid http(s) RSS or Atom feed URL.' });
    }
    const result = await fetchSafeRssFeed(parsed.data.url, { limit: 6, timeoutMs: 7000 });
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error || 'Could not parse feed.' });
    }
    return res.json({
      ok: true,
      url: result.url,
      title: result.feedTitle || normalizeDomain(result.url),
      count: result.items.length,
      items: result.items,
    });
  });

  // 6. Safe non-secret feed source status
  app.get('/api/threads/sources-status', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      monidConfigured: isMonidConfigured(),
      rssEnabled: true,
      defaultFeedsCount: DEFAULT_BUILTIN_RSS_FEEDS.length,
      curatedFeedsCount: CURATED_RSS_SOURCES.length,
      curatedFeeds: CURATED_RSS_SOURCES.map((f) => ({
        id: f.id,
        label: f.label,
        url: f.url,
        kind: f.kind,
        topics: f.topics,
        isDefault: Boolean(f.isDefault),
      })),
    });
  });

  // 7. TikTok playable MP4 resolver (supports standard /video/, /photo/, and vm/vt short links)
  const tikTokResolveCache = new Map<
    string,
    {
      expiresAt: number;
      payload: {
        ok: true;
        url: string;
        directVideoUrl?: string;
        streamProxyUrl?: string;
        embedUrl?: string;
        thumbnailUrl?: string;
        author?: string;
        title?: string;
        duration?: string;
      };
    }
  >();

  const isAllowedTikTokPageHost = (hostname: string) => {
    const h = hostname.toLowerCase().replace(/^www\./, '');
    return h === 'tiktok.com' || h.endsWith('.tiktok.com') || h === 'vm.tiktok.com' || h === 'vt.tiktok.com';
  };

  const isAllowedTikTokCdnHost = (hostname: string) => {
    const h = hostname.toLowerCase();
    return (
      h === 'tikwm.com' ||
      h.endsWith('.tikwm.com') ||
      h.endsWith('.tiktokcdn.com') ||
      h.endsWith('.tiktokcdn-us.com') ||
      h.endsWith('.tiktokcdn-eu.com') ||
      h.endsWith('.tiktokv.com') ||
      h.endsWith('.tiktok.com') ||
      h.endsWith('.ibytedtos.com') ||
      h.endsWith('.muscdn.com') ||
      h.endsWith('.byteoversea.com')
    );
  };

  app.get('/api/threads/tiktok/resolve', async (req: Request, res: Response) => {
    const rawUrl = String(req.query?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ ok: false, error: 'Missing TikTok URL' });
    }

    const urlCheck = validateSafePublicUrl(rawUrl);
    if (!urlCheck.valid || !urlCheck.url) {
      return res.status(400).json({ ok: false, error: urlCheck.reason || 'Invalid TikTok URL' });
    }
    const safeParsedUrl = urlCheck.url;
    if (!isAllowedTikTokPageHost(safeParsedUrl.hostname)) {
      return res.status(400).json({ ok: false, error: 'URL must be a TikTok link' });
    }

    const cacheKey = safeParsedUrl.toString();
    const cached = tikTokResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.payload);
    }

    let resolvedPageUrl = cacheKey;
    let videoIdMatch = resolvedPageUrl.match(/\/(?:video|photo)\/(\d+)/);
    let directVideoUrl: string | undefined;
    let thumbnailUrl: string | undefined;
    let author: string | undefined;
    let title: string | undefined;
    let duration: string | undefined;

    // Tier A: TikWM Fast MP4 API (returns CDN play MP4 with CORS & metadata)
    try {
      const tikwmRes = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(resolvedPageUrl)}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (tikwmRes.ok) {
        const j: any = await tikwmRes.json().catch(() => null);
        const d = j?.data;
        if (d && (typeof d.play === 'string' || typeof d.hdplay === 'string')) {
          directVideoUrl = (typeof d.play === 'string' && d.play) || (typeof d.hdplay === 'string' && d.hdplay) || undefined;
          thumbnailUrl = typeof d.cover === 'string' ? d.cover : typeof d.origin_cover === 'string' ? d.origin_cover : undefined;
          author = d.author?.unique_id ? `@${d.author.unique_id}` : d.author?.nickname || undefined;
          title = typeof d.title === 'string' && d.title.trim() ? d.title.trim() : undefined;
          if (typeof d.duration === 'number' && d.duration > 0) {
            duration = formatDurationSeconds(d.duration);
          }
          if (typeof d.id === 'string' && /^\d+$/.test(d.id) && !videoIdMatch) {
            resolvedPageUrl = `https://www.tiktok.com/@${d.author?.unique_id || 'tiktok'}/video/${d.id}`;
            videoIdMatch = resolvedPageUrl.match(/\/(?:video|photo)\/(\d+)/);
          }
        }
      }
    } catch {
      // Fall through to direct TikTok HTML + oEmbed
    }

    // Tier B: Direct TikTok HTML rehydration + short-link redirect resolution
    if (!directVideoUrl) {
      try {
        const htmlRes = await fetch(resolvedPageUrl, {
          redirect: 'follow',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(7000),
        });
        if (htmlRes.url && isAllowedTikTokPageHost(new URL(htmlRes.url).hostname)) {
          resolvedPageUrl = htmlRes.url;
          videoIdMatch = resolvedPageUrl.match(/\/(?:video|photo)\/(\d+)/);
        }
        const html = await htmlRes.text();
        const univMatch = html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i);
        if (univMatch?.[1]) {
          try {
            const univ = JSON.parse(univMatch[1]);
            const itemStruct =
              univ?.['__DEFAULT_SCOPE__']?.['webapp.video-detail']?.itemInfo?.itemStruct ||
              univ?.['__DEFAULT_SCOPE__']?.['webapp.reflow.video.detail']?.itemInfo?.itemStruct;
            const playAddr = itemStruct?.video?.playAddr || itemStruct?.video?.downloadAddr;
            if (typeof playAddr === 'string' && playAddr.startsWith('http')) {
              directVideoUrl = playAddr;
            }
            if (!thumbnailUrl && typeof itemStruct?.video?.cover === 'string') {
              thumbnailUrl = itemStruct.video.cover;
            }
            if (!author && itemStruct?.author?.uniqueId) {
              author = `@${itemStruct.author.uniqueId}`;
            }
            if (!title && typeof itemStruct?.desc === 'string') {
              title = itemStruct.desc;
            }
            if (!duration && typeof itemStruct?.video?.duration === 'number') {
              duration = formatDurationSeconds(itemStruct.video.duration);
            }
          } catch {}
        }
      } catch {}
    }

    // Tier C: Official TikTok oEmbed for thumbnail/author/title enrichment
    if (!thumbnailUrl || !author) {
      try {
        const oeRes = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(resolvedPageUrl)}`, {
          signal: AbortSignal.timeout(4500),
        });
        if (oeRes.ok) {
          const oe: any = await oeRes.json().catch(() => null);
          if (oe) {
            if (!thumbnailUrl && typeof oe.thumbnail_url === 'string') thumbnailUrl = oe.thumbnail_url;
            if (!author && typeof oe.author_name === 'string') author = oe.author_name;
            if (!title && typeof oe.title === 'string') title = oe.title;
          }
        }
      } catch {}
    }

    const videoId = videoIdMatch?.[1];
    const embedUrl = videoId
      ? `https://www.tiktok.com/player/v1/${encodeURIComponent(videoId)}?music_info=1&description=1&rel=0`
      : parseVideoUrl(resolvedPageUrl)?.embedUrl;

    let streamProxyUrl: string | undefined;
    if (directVideoUrl) {
      try {
        const cdnParsed = new URL(directVideoUrl);
        if (isAllowedTikTokCdnHost(cdnParsed.hostname)) {
          streamProxyUrl = `/api/threads/tiktok/stream?url=${encodeURIComponent(directVideoUrl)}`;
        }
      } catch {}
    }

    const payload = {
      ok: true as const,
      url: resolvedPageUrl,
      directVideoUrl,
      streamProxyUrl,
      embedUrl,
      thumbnailUrl,
      author,
      title,
      duration,
    };

    tikTokResolveCache.set(cacheKey, {
      expiresAt: Date.now() + 15 * 60_000,
      payload,
    });
    if (tikTokResolveCache.size > 250) {
      const oldestKey = tikTokResolveCache.keys().next().value;
      if (oldestKey) tikTokResolveCache.delete(oldestKey);
    }

    return res.json(payload);
  });

  // 8. Range-capable TikTok MP4 CDN proxy for mobile/browser playback where hotlinking blocks Referer
  app.get('/api/threads/tiktok/stream', async (req: Request, res: Response) => {
    const mediaUrl = String(req.query?.url || '').trim();
    if (!mediaUrl) {
      return res.status(400).json({ error: 'Missing url query parameter' });
    }

    const mediaCheck = validateSafePublicUrl(mediaUrl);
    if (!mediaCheck.valid || !mediaCheck.url) {
      return res.status(400).json({ error: mediaCheck.reason || 'Blocked or invalid media URL' });
    }
    const safeMediaUrl = mediaCheck.url;
    if (!isAllowedTikTokCdnHost(safeMediaUrl.hostname)) {
      return res.status(403).json({ error: 'Host not in TikTok CDN allowlist' });
    }

    try {
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://www.tiktok.com/',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
        headers.Range = rangeHeader;
      }

      const upstream = await fetch(safeMediaUrl.toString(), {
        headers,
        signal: AbortSignal.timeout(20_000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).end();
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'public, max-age=1800');

      if (upstream.body) {
        const { Readable } = await import('node:stream');
        const nodeStream = Readable.fromWeb(upstream.body as any);
        nodeStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        return nodeStream.pipe(res);
      }
      const arrBuf = await upstream.arrayBuffer();
      return res.send(Buffer.from(arrBuf));
    } catch {
      return res.status(502).json({ error: 'TikTok stream proxy failed' });
    }
  });
}
