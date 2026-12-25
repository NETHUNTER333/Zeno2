import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { callAgentLlm } from './agentFramework';
import { pullSocialContextForChat } from './chatSocialPuller';
import { validateSafePublicUrl } from './config';
import { isMonidConfigured, runMonidFreeTool } from './monidFreeTools';
import {
  CURATED_RSS_SOURCES,
  DEFAULT_BUILTIN_RSS_FEEDS,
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

const INGEST_URL_SCHEMA = z.object({
  url: z.string().trim().url().max(2048),
  listName: z.string().trim().max(80).optional().default('Everything'),
  memoryContext: z.string().trim().max(3000).optional().default(''),
  selectedModel: z.string().trim().max(160).optional(),
  skipSummary: z.boolean().optional().default(false),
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
  limit: z.number().int().min(4).max(40).optional().default(24),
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

export interface DiscoverFeedItem {
  id: string;
  platform: 'x' | 'reddit' | 'youtube' | 'rss' | 'hn' | 'news' | 'tiktok' | 'instagram';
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

const TOPIC_PRESET_MAP: Record<
  string,
  { label: string; subreddits: string[]; xQuery: string; webQuery: string; hnQuery: string }
> = {
  ai: {
    label: 'AI',
    subreddits: ['LocalLLaMA', 'artificial', 'singularity'],
    xQuery: 'AI release LLM model site:x.com/status OR site:x.com',
    webQuery: 'latest artificial intelligence model news',
    hnQuery: 'AI LLM',
  },
  ml: {
    label: 'Machine Learning',
    subreddits: ['MachineLearning', 'deeplearning'],
    xQuery: 'machine learning paper research site:x.com',
    webQuery: 'machine learning paper breakthrough latest',
    hnQuery: 'machine learning',
  },
  science: {
    label: 'Science',
    subreddits: ['science', 'physics', 'Futurology'],
    xQuery: 'science discovery research site:x.com',
    webQuery: 'latest science discovery research news',
    hnQuery: 'science physics biology',
  },
  tech: {
    label: 'Tech & News',
    subreddits: ['technology', 'programming'],
    xQuery: 'tech news launch site:x.com',
    webQuery: 'top technology news today',
    hnQuery: 'technology',
  },
  news: {
    label: 'World News',
    subreddits: ['worldnews', 'news'],
    xQuery: 'breaking world news site:x.com',
    webQuery: 'top world news headlines today',
    hnQuery: 'news world',
  },
  world: {
    label: 'World News',
    subreddits: ['worldnews', 'geopolitics'],
    xQuery: 'world news breaking site:x.com',
    webQuery: 'latest global news today',
    hnQuery: 'world news',
  },
  robotics: {
    label: 'Robotics',
    subreddits: ['robotics', 'autonomous'],
    xQuery: 'humanoid robotics demo site:x.com',
    webQuery: 'robotics news humanoid autonomous latest',
    hnQuery: 'robotics',
  },
  startups: {
    label: 'Startups',
    subreddits: ['startups', 'Entrepreneur', 'SaaS'],
    xQuery: 'startup launch funding founder site:x.com',
    webQuery: 'startup funding launch tech news',
    hnQuery: 'startup Show HN',
  },
  space: {
    label: 'Space',
    subreddits: ['space', 'SpaceX'],
    xQuery: 'SpaceX rocket launch NASA site:x.com',
    webQuery: 'space launch astronomy news latest',
    hnQuery: 'SpaceX NASA rocket',
  },
  design: {
    label: 'Design',
    subreddits: ['UI_Design', 'web_design'],
    xQuery: 'product design UI craft site:x.com',
    webQuery: 'product UI design systems inspiration latest',
    hnQuery: 'design UI',
  },
  hardware: {
    label: 'Hardware',
    subreddits: ['hardware', 'nvidia'],
    xQuery: 'GPU chip semiconductor hardware site:x.com',
    webQuery: 'semiconductor GPU hardware news latest',
    hnQuery: 'chip GPU hardware',
  },
  markets: {
    label: 'Markets',
    subreddits: ['stocks', 'investing'],
    xQuery: 'tech earnings markets AI stocks site:x.com',
    webQuery: 'tech market finance news today',
    hnQuery: 'finance economy markets',
  },
  math: {
    label: 'Math',
    subreddits: ['math', 'Physics'],
    xQuery: 'mathematics theorem proof site:x.com',
    webQuery: 'mathematics breakthrough research news',
    hnQuery: 'mathematics theorem',
  },
  health: {
    label: 'Health & Bio',
    subreddits: ['longevity', 'biotech'],
    xQuery: 'biotech longevity health science site:x.com',
    webQuery: 'biotech health research news latest',
    hnQuery: 'biotech health',
  },
};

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

async function callThreadsLlmWithFallback(opts: {
  selectedModel?: string;
  systemPrompt: string;
  prompt: string;
  timeoutMs?: number;
  isResearch?: boolean;
}) {
  const perAttemptMs = opts.timeoutMs || 18_000;
  const preferred = (opts.selectedModel || '').trim();
  const candidates: Array<string | undefined> = [];
  if (preferred) candidates.push(preferred);
  if (!candidates.includes('zro/deepseek-v4.1-flash')) candidates.push('zro/deepseek-v4.1-flash');
  if (!candidates.includes('flm/auto')) candidates.push('flm/auto');
  candidates.push(undefined);

  for (const provider of candidates) {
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

function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  ).trim();
}

const BOILERPLATE_LINE_RE =
  /^(advertisement|sponsored|subscribe|sign up|log in|sign in|cookie settings|accept cookies|manage preferences|read more|share this|follow us|related articles|comments|leave a comment|newsletter)$/i;

function extractReadableArticleMarkdown(html: string): {
  articleMarkdown: string;
  plainText: string;
  readingMinutes: number;
} {
  // Remove non-content regions first
  let scoped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<template[\s\S]*?<\/template>/gi, ' ')
    .replace(/<(nav|footer|aside|form)[\s\S]*?<\/\1>/gi, ' ');

  // Prefer <article> or <main> container when substantial
  const articleMatch = scoped.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = scoped.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const candidate =
    articleMatch && stripHtmlToText(articleMatch[1]).length > 350
      ? articleMatch[1]
      : mainMatch && stripHtmlToText(mainMatch[1]).length > 350
        ? mainMatch[1]
        : scoped;

  const blocks: string[] = [];
  const seen = new Set<string>();
  const blockRe = /<(h1|h2|h3|h4|p|blockquote|li|pre)[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(candidate)) !== null) {
    const tag = match[1].toLowerCase();
    const inner = match[2]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?strong[^>]*>/gi, '**')
      .replace(/<\/?b[^>]*>/gi, '**')
      .replace(/<\/?em[^>]*>/gi, '*')
      .replace(/<\/?i[^>]*>/gi, '*')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<[^>]+>/g, ' ');
    const text = decodeHtmlEntities(inner).replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();
    if (!text) continue;
    const plainCheck = text.replace(/[*`]/g, '').trim();
    if (plainCheck.length < (tag.startsWith('h') ? 4 : 22)) continue;
    if (BOILERPLATE_LINE_RE.test(plainCheck)) continue;
    const normKey = plainCheck.toLowerCase().slice(0, 120);
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    if (tag === 'h1' || tag === 'h2') blocks.push(`## ${plainCheck}`);
    else if (tag === 'h3' || tag === 'h4') blocks.push(`### ${plainCheck}`);
    else if (tag === 'blockquote') blocks.push(`> ${plainCheck}`);
    else if (tag === 'li') blocks.push(`- ${text}`);
    else if (tag === 'pre') blocks.push(`\`\`\`\n${plainCheck}\n\`\`\``);
    else blocks.push(text);

    if (blocks.join('\n\n').length > 14_000) break;
  }

  // Fallback paragraph split if semantic tags were sparse
  if (blocks.length < 2) {
    const fallbackText = stripHtmlToText(candidate);
    if (fallbackText.length > 60) {
      return {
        articleMarkdown: fallbackText.slice(0, 14_000),
        plainText: fallbackText.slice(0, 14_000),
        readingMinutes: Math.max(1, Math.round(fallbackText.split(/\s+/).length / 220)),
      };
    }
  }

  const articleMarkdown = blocks.join('\n\n').slice(0, 14_000);
  const plainText = articleMarkdown.replace(/^#{1,4}\s+|^>\s+|^-\s+/gm, '');
  const wordCount = plainText.split(/\s+/).filter(Boolean).length;
  return {
    articleMarkdown,
    plainText,
    readingMinutes: Math.max(1, Math.round(wordCount / 220)),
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
    const domain = urlCheck.url.hostname.replace(/^www\./, '');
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
    if (title === domain || !image || !articleMarkdown) {
      try {
        let currentUrl = targetUrl;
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
        if (response && response.ok && (contentType.includes('text/html') || contentType.includes('text/plain'))) {
          const rawText = (await response.text()).slice(0, 260_000);
          if (contentType.includes('text/html')) {
            if (title === domain) {
              title =
                extractMetaContent(rawText, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<title[^>]*>([^<]+)<\/title>/i) ||
                domain;
            }
            if (!description) {
              description =
                extractMetaContent(rawText, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
                '';
            }
            if (!siteName) {
              siteName = extractMetaContent(
                rawText,
                /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i
              );
            }
            if (!author) {
              author =
                extractMetaContent(rawText, /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)["']/i) ||
                '';
            }
            if (!publishedTime) {
              publishedTime = extractMetaContent(
                rawText,
                /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i
              );
            }
            if (!image) {
              const rawImg =
                extractMetaContent(rawText, /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i) ||
                extractMetaContent(rawText, /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i);
              if (rawImg) {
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
              const extracted = extractReadableArticleMarkdown(rawText);
              articleMarkdown = extracted.articleMarkdown;
              bodySnippet = extracted.plainText.slice(0, 5000);
              readingMinutes = extracted.readingMinutes;
            }
          } else {
            if (!articleMarkdown) {
              const trimmed = rawText.trim().slice(0, 14_000);
              articleMarkdown = trimmed;
              bodySnippet = trimmed.slice(0, 5000);
              readingMinutes = Math.max(1, Math.round(trimmed.split(/\s+/).length / 220));
              if (title === domain) {
                title = bodySnippet.split(/\r?\n/)[0]?.slice(0, 120) || domain;
              }
            }
          }
        } else if (!videoInfo) {
          fetchWarning = response
            ? `Publisher returned HTTP ${response.status} — showing available excerpt.`
            : 'Too many redirects — showing available excerpt.';
        }
      } catch {
        if (!videoInfo) {
          fetchWarning = 'Publisher blocked full page extraction — showing available summary.';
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
      url: targetUrl,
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
      engagementStyle,
      listName,
      userMessage,
      threadContext,
      unifiedMemory,
      selectedModel,
      forceSearch,
    } = parsed.data;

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

    // Run real-time social & web retrieval when the user asks about X, Reddit, news, or recent posts
    if (needsLiveSearch(userMessage, forceSearch)) {
      const cleanQuery = userMessage
        .replace(/\[Mode:[^\]]+\]/gi, '')
        .replace(/@[a-zA-Z0-9_]+/g, '')
        .trim();
      const wantsX = /\b(on x\b|twitter|x\.com|tweet|posted)\b/i.test(cleanQuery);

      const [socialRes, webRes, xWebRes] = await Promise.allSettled([
        pullSocialContextForChat(cleanQuery, { includeComments: true }),
        searchWebReliable(cleanQuery, /\b(today|yesterday|news|latest|breaking)\b/i.test(cleanQuery) ? 'news' : 'organic', false),
        wantsX
          ? searchWebReliable(`${cleanQuery.replace(/\bon x\b/gi, '').trim()} site:x.com OR site:twitter.com`, 'organic', false)
          : Promise.resolve(null),
      ]);

      if (socialRes.status === 'fulfilled') {
        const s = socialRes.value;
        if (s.groundingBlock.trim()) liveContextBlocks.push(s.groundingBlock.trim());
        for (const p of s.xPosts.slice(0, 4)) {
          addSource({
            title: `${p.authorName || p.authorHandle || 'X post'}: ${(p.text || '').slice(0, 90)}`,
            url: p.url,
            domain: 'x.com',
            snippet: (p.text || '').slice(0, 200),
            platform: 'x',
          });
        }
        for (const p of s.redditPosts.slice(0, 4)) {
          addSource({
            title: `r/${p.subreddit} · ${p.title}`,
            url: p.url,
            domain: 'reddit.com',
            snippet: (p.text || '').slice(0, 200),
            platform: 'reddit',
          });
        }
        for (const p of s.socialPosts.slice(0, 4)) {
          addSource({
            title: p.title,
            url: p.url,
            domain: normalizeDomain(p.url),
            snippet: (p.text || '').slice(0, 180),
            platform: 'video',
          });
        }
        if (s.redditPosts.length > 0) toolsUsed.push({ label: 'Reddit search', count: s.redditPosts.length });
        if (s.xPosts.length > 0) toolsUsed.push({ label: 'X posts', count: s.xPosts.length });
      }

      if (xWebRes.status === 'fulfilled' && xWebRes.value && Array.isArray(xWebRes.value.results) && xWebRes.value.results.length > 0) {
        const xHits = xWebRes.value.results.slice(0, 5);
        liveContextBlocks.push(
          `=== LIVE X / TWITTER WEB RESULTS ===\n${xHits
            .map((r: any, i: number) => `[X ${i + 1}] ${r.title} (${r.url})\n${String(r.snippet || '').slice(0, 240)}`)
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

      if (webRes.status === 'fulfilled' && webRes.value && Array.isArray(webRes.value.results) && webRes.value.results.length > 0) {
        const hits = webRes.value.results.slice(0, 6);
        liveContextBlocks.push(
          `=== LIVE WEB & NEWS RESULTS ===\n${hits
            .map((r: any, i: number) => `[Web ${i + 1}] ${r.title} — ${r.domain || normalizeDomain(r.url)} (${r.url})\n${String(r.snippet || '').slice(0, 240)}`)
            .join('\n')}`
        );
        for (const r of hits) {
          addSource({
            title: r.title || normalizeDomain(r.url),
            url: r.url,
            domain: r.domain || normalizeDomain(r.url),
            snippet: String(r.snippet || '').slice(0, 180),
            platform: /x\.com|twitter\.com/i.test(r.url)
              ? 'x'
              : /reddit\.com/i.test(r.url)
                ? 'reddit'
                : 'web',
          });
        }
        toolsUsed.push({ label: 'Web search', count: hits.length });
      }
    }

    const systemPrompt = [
      `You are ${agentName}${agentArchetype ? ` — ${agentArchetype}` : ''}, a personal thinking agent inside the user's Living Threads workspace.`,
      agentPersona ? `Personality & style: ${agentPersona}` : '',
      agentGoals ? `Focus goals: ${agentGoals}` : '',
      `Engagement mode: ${engagementStyle} (${
        engagementStyle === 'engaged'
          ? 'actively connect dots across months of notes, bookmarks, chats, and planner items'
          : engagementStyle === 'invoked'
            ? 'direct, crisp answer focused tightly on what the user just asked'
            : 'chime in with sharp relevant synthesis and patterns from user history'
      }).`,
      `Active list context: ${listName}.`,
      liveContextBlocks.length > 0
        ? 'Use the LIVE SEARCH RESULTS provided below to answer accurately with dates/handles/links when asked about recent posts, X, Reddit, or news. Be honest if a specific private or very recent X tweet cannot be verified.'
        : 'Ground your answer in the user’s actual history when relevant (past threads, saved bookmarks, chat history, planner to-dos, exam retention). Never invent fake memories or fake tweets.',
      'Be sharp, calm, concise, and useful. Use markdown sparingly (short paragraphs or bullets).',
      'If concrete next actions make sense, append at the very end:\n[SUGGESTED_TODOS]\n- Short concrete task 1\n- Short concrete task 2\n[/SUGGESTED_TODOS]',
    ]
      .filter(Boolean)
      .join('\n');

    const promptParts = [
      unifiedMemory ? `=== UNIFIED MEMORY (MONTHS OF HISTORY) ===\n${unifiedMemory}` : '',
      threadContext ? `=== CURRENT THREAD ===\n${threadContext}` : '',
      ...liveContextBlocks,
      `=== USER ENTRY ===\n${userMessage}`,
    ].filter(Boolean);

    try {
      const llm = await callThreadsLlmWithFallback({
        selectedModel,
        timeoutMs: 22_000,
        isResearch: liveContextBlocks.length > 0,
        systemPrompt,
        prompt: promptParts.join('\n\n'),
      });
      if (!llm?.text?.trim()) {
        return res.status(503).json({
          ok: false,
          error: 'Could not reach an AI model right now. Try switching model or resend in a moment.',
          sources: liveSources.slice(0, 8),
          toolsUsed,
        });
      }
      const { cleanReply, todos } = extractSuggestedTodos(llm.text);
      return res.json({
        ok: true,
        reply: cleanReply,
        suggestedTodos: todos,
        provider: llm.provider,
        model: llm.model,
        sources: liveSources.slice(0, 8),
        toolsUsed,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: 'Could not reach an AI model right now. Your note was saved.',
        sources: liveSources.slice(0, 8),
        toolsUsed,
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

  // 4. Real multi-platform video puller across Reddit, Bilibili, X, Instagram, Threads, YouTube & TikTok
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
      return res.json({ ok: true, items: [single], sources: [directParsed.platform] });
    }

    const items: ThreadVideoSearchItem[] = [];
    const seenUrls = new Set<string>();
    const addUnique = (item: ThreadVideoSearchItem) => {
      const key = item.url.split('?')[0].replace(/\/$/, '').toLowerCase();
      if (seenUrls.has(key)) return;
      seenUrls.add(key);
      items.push(item);
    };

    const tasks: Array<Promise<void>> = [];

    // Reddit public JSON video search
    if (platform === 'all' || platform === 'reddit') {
      tasks.push(
        (async () => {
          try {
            const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(
              query
            )}&type=link&sort=relevance&limit=14&raw_json=1`;
            const r = await fetch(url, {
              headers: {
                'User-Agent': 'LivingThreads/1.0 (+https://example.com)',
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(6500),
            });
            if (!r.ok) return;
            const json: any = await r.json();
            const children: any[] = json?.data?.children || [];
            for (const c of children) {
              const p = c?.data;
              if (!p || p.over_18) continue;
              const postUrl = `https://www.reddit.com${p.permalink || ''}`;
              const rv = p.secure_media?.reddit_video || p.media?.reddit_video;
              const extUrl = typeof p.url === 'string' ? p.url : '';
              const extParsed = extUrl ? parseVideoUrl(extUrl) : null;
              if (!p.is_video && !rv?.fallback_url && !extParsed) continue;
              const parsedPost = parseVideoUrl(postUrl);
              const thumbRaw =
                p.preview?.images?.[0]?.source?.url ||
                (typeof p.thumbnail === 'string' && /^https?:\/\//.test(p.thumbnail) ? p.thumbnail : '');
              const thumb = thumbRaw ? decodeHtmlEntities(String(thumbRaw)) : undefined;
              addUnique({
                id: `reddit-${p.id}`,
                platform: rv?.fallback_url || p.is_video ? 'reddit' : extParsed!.platform,
                platformLabel: rv?.fallback_url || p.is_video ? 'Reddit' : extParsed!.platformLabel,
                title: String(p.title || 'Reddit video'),
                url: postUrl,
                embedUrl: rv?.fallback_url ? parsedPost?.embedUrl : extParsed?.embedUrl || parsedPost?.embedUrl,
                directVideoUrl: rv?.fallback_url
                  ? decodeHtmlEntities(String(rv.fallback_url))
                  : extParsed?.directVideoUrl,
                thumbnailUrl: thumb,
                author: [p.subreddit_name_prefixed, p.author ? `u/${p.author}` : ''].filter(Boolean).join(' · '),
                duration: formatDurationSeconds(rv?.duration),
                snippet: typeof p.selftext === 'string' ? p.selftext.slice(0, 180) : undefined,
                score: typeof p.score === 'number' ? p.score : undefined,
                aspectRatio: rv?.height > rv?.width ? '9/16' : '16/9',
              });
            }
          } catch {
            // graceful skip
          }
        })()
      );
    }

    // Bilibili public search API
    if (platform === 'all' || platform === 'bilibili') {
      tasks.push(
        (async () => {
          try {
            const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
              query
            )}&page=1&page_size=8`;
            const r = await fetch(url, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
                Referer: 'https://www.bilibili.com/',
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(6500),
            });
            if (!r.ok) return;
            const json: any = await r.json();
            const list: any[] = json?.data?.result || [];
            for (const v of list) {
              const bvid = v?.bvid;
              if (!bvid) continue;
              const rawPic = typeof v.pic === 'string' ? v.pic : '';
              const thumb = rawPic ? (rawPic.startsWith('//') ? `https:${rawPic}` : rawPic) : undefined;
              const cleanTitle = stripHtmlToText(String(v.title || 'Bilibili video'));
              addUnique({
                id: `bili-${bvid}`,
                platform: 'bilibili',
                platformLabel: 'Bilibili',
                title: cleanTitle,
                url: `https://www.bilibili.com/video/${bvid}`,
                embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(
                  bvid
                )}&page=1&high_quality=1&danmaku=0`,
                thumbnailUrl: thumb,
                author: v.author ? String(v.author) : undefined,
                duration: v.duration ? String(v.duration) : undefined,
                snippet: v.description ? stripHtmlToText(String(v.description)).slice(0, 180) : undefined,
                score: typeof v.play === 'number' ? v.play : undefined,
                aspectRatio: '16/9',
              });
            }
          } catch {
            // graceful skip
          }
        })()
      );
    }

    // Targeted social/video discovery via searchWebReliable (X, Instagram, Threads, YouTube, TikTok, Bilibili, Reddit)
    const siteQueryMap: Record<string, string[]> = {
      all: [
        `${query} site:youtube.com OR site:bilibili.com`,
        `${query} site:x.com/status OR site:instagram.com/reel OR site:threads.net OR site:tiktok.com`,
      ],
      reddit: [`${query} site:reddit.com/r/ video`],
      x: [`${query} site:x.com video status`],
      instagram: [`${query} site:instagram.com/reel OR site:instagram.com/p`],
      threads: [`${query} site:threads.net/@ OR site:threads.com/@`],
      bilibili: [`${query} site:bilibili.com/video`],
      youtube: [`${query} site:youtube.com/watch OR site:youtube.com/shorts`],
      tiktok: [`${query} site:tiktok.com/@ video`],
    };

    const webQueries = siteQueryMap[platform] || siteQueryMap.all;
    for (const wq of webQueries) {
      tasks.push(
        (async () => {
          try {
            const outcome = await searchWebReliable(wq, 'organic', false);
            for (const resItem of outcome.results || []) {
              const p = parseVideoUrl(resItem.url);
              if (!p) continue;
              if (platform !== 'all' && p.platform !== (platform as VideoPlatform)) continue;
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
          } catch {
            // graceful skip
          }
        })()
      );
    }

    await Promise.allSettled(tasks);

    return res.json({
      ok: true,
      query,
      platform,
      items: items.slice(0, 28),
    });
  });

  // 5. Personalized Discover feed pulling latest real posts from Reddit, X, Hacker News & Web News
  app.post('/api/threads/discover', async (req: Request, res: Response) => {
    const parsed = DISCOVER_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid discover request.' });
    }
    const { topics, activeTopic, limit } = parsed.data;
    const requestedKeys =
      activeTopic && activeTopic !== 'for-you'
        ? [activeTopic]
        : topics.length > 0
          ? topics.slice(0, 4)
          : ['ai', 'science', 'tech', 'startups'];

    const items: DiscoverFeedItem[] = [];
    const seen = new Set<string>();
    const addItem = (item: DiscoverFeedItem) => {
      const k = item.url.split('?')[0].replace(/\/$/, '').toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      items.push(item);
    };

    const tasks: Array<Promise<void>> = [];

    for (const rawKey of requestedKeys) {
      const key = rawKey.toLowerCase();
      const preset = TOPIC_PRESET_MAP[key] || {
        label: rawKey,
        subreddits: [],
        xQuery: `${rawKey} site:x.com`,
        webQuery: `latest ${rawKey} news`,
        hnQuery: rawKey,
      };

      // A) Reddit hot posts for the topic
      const sub = preset.subreddits[0];
      tasks.push(
        (async () => {
          try {
            const url = sub
              ? `https://www.reddit.com/r/${encodeURIComponent(sub)}/hot.json?limit=6&raw_json=1`
              : `https://www.reddit.com/search.json?q=${encodeURIComponent(preset.label)}&sort=hot&t=week&limit=6&raw_json=1`;
            const r = await fetch(url, {
              headers: {
                'User-Agent': 'LivingThreads/1.0 (+https://example.com)',
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(6500),
            });
            if (!r.ok) return;
            const json: any = await r.json();
            const children: any[] = json?.data?.children || [];
            for (const c of children) {
              const p = c?.data;
              if (!p || p.over_18 || p.stickied) continue;
              const postUrl = `https://www.reddit.com${p.permalink || ''}`;
              const rv = p.secure_media?.reddit_video || p.media?.reddit_video;
              const thumbRaw =
                p.preview?.images?.[0]?.source?.url ||
                (typeof p.thumbnail === 'string' && /^https?:\/\//.test(p.thumbnail) ? p.thumbnail : '');
              const thumb = thumbRaw ? decodeHtmlEntities(String(thumbRaw)) : undefined;
              const extVid = typeof p.url === 'string' ? parseVideoUrl(p.url) : null;
              const parsedPost = parseVideoUrl(postUrl);
              const video: ThreadVideoInfo | undefined =
                rv?.fallback_url
                  ? {
                      platform: 'reddit',
                      platformLabel: 'Reddit',
                      embedUrl: parsedPost?.embedUrl,
                      directVideoUrl: decodeHtmlEntities(String(rv.fallback_url)),
                      thumbnailUrl: thumb,
                      duration: formatDurationSeconds(rv.duration),
                      author: p.subreddit_name_prefixed,
                      aspectRatio: rv.height > rv.width ? '9/16' : '16/9',
                    }
                  : extVid
                    ? {
                        platform: extVid.platform,
                        platformLabel: extVid.platformLabel,
                        embedUrl: extVid.embedUrl,
                        directVideoUrl: extVid.directVideoUrl,
                        thumbnailUrl: thumb,
                        aspectRatio: extVid.aspectRatio,
                      }
                    : undefined;
              addItem({
                id: `reddit-${p.id}`,
                platform: 'reddit',
                platformLabel: p.subreddit_name_prefixed || 'Reddit',
                topic: key,
                title: String(p.title || 'Reddit post'),
                snippet: typeof p.selftext === 'string' && p.selftext.trim()
                  ? p.selftext.trim().slice(0, 180)
                  : undefined,
                url: postUrl,
                domain: 'reddit.com',
                author: p.author ? `u/${p.author}` : undefined,
                thumbnailUrl: thumb,
                score: typeof p.score === 'number' ? p.score : undefined,
                comments: typeof p.num_comments === 'number' ? p.num_comments : undefined,
                publishedAt: typeof p.created_utc === 'number' ? p.created_utc * 1000 : undefined,
                video,
              });
            }
          } catch {
            // graceful skip
          }
        })()
      );

      // B) Hacker News Algolia live search
      tasks.push(
        (async () => {
          try {
            const hnUrl = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(
              preset.hnQuery
            )}&tags=story&numericFilters=points>25&hitsPerPage=5`;
            const r = await fetch(hnUrl, { signal: AbortSignal.timeout(5500) });
            if (!r.ok) return;
            const json: any = await r.json();
            for (const h of json?.hits || []) {
              const targetUrl = h?.url || `https://news.ycombinator.com/item?id=${h?.objectID}`;
              if (!targetUrl || !h?.title) continue;
              addItem({
                id: `hn-${h.objectID}`,
                platform: 'hn',
                platformLabel: 'Hacker News',
                topic: key,
                title: String(h.title),
                url: String(targetUrl),
                domain: normalizeDomain(String(targetUrl)),
                author: h.author ? String(h.author) : undefined,
                score: typeof h.points === 'number' ? h.points : undefined,
                comments: typeof h.num_comments === 'number' ? h.num_comments : undefined,
                publishedAt: h.created_at_i ? Number(h.created_at_i) * 1000 : undefined,
              });
            }
          } catch {
            // graceful skip
          }
        })()
      );

      // C) X posts via searchWebReliable
      tasks.push(
        (async () => {
          try {
            const outcome = await searchWebReliable(preset.xQuery, 'organic', false);
            for (const r of (outcome.results || []).slice(0, 4)) {
              const isX = /x\.com|twitter\.com/i.test(r.url || '');
              const parsedVid = r.url ? parseVideoUrl(r.url) : null;
              addItem({
                id: `x-${shortStableId(r.url || r.title)}`,
                platform: isX ? 'x' : 'news',
                platformLabel: isX ? 'X' : (r.domain || normalizeDomain(r.url)),
                topic: key,
                title: String(r.title || 'X post').slice(0, 180),
                snippet: r.snippet ? String(r.snippet).slice(0, 200) : undefined,
                url: r.url,
                domain: r.domain || normalizeDomain(r.url),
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
          } catch {
            // graceful skip
          }
        })()
      );

      // E) Open RSS / Atom & YouTube Atom feeds (default built-in 15 feeds prioritized)
      const curatedForTopic = getCuratedFeedsForTopics([key]);
      const rssSliceCount = requestedKeys.length === 1 ? 6 : 3;
      for (const feedSrc of curatedForTopic.slice(0, rssSliceCount)) {
        tasks.push(
          (async () => {
            const parsedFeed = await fetchSafeRssFeed(feedSrc.url, {
              sourceLabel: feedSrc.label,
              topic: key,
              kind: feedSrc.kind,
              limit: 3,
              timeoutMs: 5500,
            });
            if (!parsedFeed.ok) return;
            for (const item of parsedFeed.items) {
              const parsedVid = item.kind === 'youtube' ? parseVideoUrl(item.url) : null;
              addItem({
                id: item.id,
                platform: item.kind === 'youtube' ? 'youtube' : 'rss',
                platformLabel: feedSrc.label,
                topic: key,
                title: item.title,
                snippet: item.snippet,
                url: item.url,
                domain: item.domain,
                author: item.author,
                thumbnailUrl: item.thumbnailUrl,
                publishedAt: item.publishedAt,
                video: parsedVid
                  ? {
                      platform: parsedVid.platform,
                      platformLabel: parsedVid.platformLabel,
                      embedUrl: parsedVid.embedUrl,
                      directVideoUrl: parsedVid.directVideoUrl,
                      thumbnailUrl: item.thumbnailUrl,
                      author: item.author || feedSrc.label,
                      aspectRatio: parsedVid.aspectRatio,
                    }
                  : undefined,
              });
            }
          })()
        );
      }

      // F) Live Monid HQ social pull (YouTube search, Reddit, TikTok) when MONID_API_KEY is set on server
      if (isMonidConfigured() && (requestedKeys.length <= 2 || key === requestedKeys[0])) {
        tasks.push(
          (async () => {
            const ytRes = await runMonidFreeTool(
              'youtube_search',
              { query: `${preset.label} latest`, limit: 4 },
              { timeoutMs: 8500, maxPollAttempts: 5, pollIntervalMs: 800 }
            ).catch(() => null);
            const rawYt: any[] = ytRes?.ok
              ? Array.isArray((ytRes.data as any)?.items)
                ? (ytRes.data as any).items
                : Array.isArray((ytRes.data as any)?.videos)
                  ? (ytRes.data as any).videos
                  : Array.isArray((ytRes.data as any)?.results)
                    ? (ytRes.data as any).results
                    : Array.isArray(ytRes.data)
                      ? (ytRes.data as any[])
                      : []
              : [];
            for (const v of rawYt.slice(0, 4)) {
              const vUrl = String(v?.url || (v?.id ? `https://www.youtube.com/watch?v=${v.id}` : '')).trim();
              if (!vUrl || !/^https?:\/\//i.test(vUrl)) continue;
              const pVid = parseVideoUrl(vUrl);
              const thumb = v?.thumbnail || v?.thumbnails?.[0]?.url || (pVid?.videoId ? `https://i.ytimg.com/vi/${pVid.videoId}/hqdefault.jpg` : undefined);
              addItem({
                id: `youtube-${shortStableId(vUrl)}`,
                platform: 'youtube',
                platformLabel: String(v?.channel?.name || v?.channelName || v?.author || 'YouTube'),
                topic: key,
                title: String(v?.title || 'YouTube video').slice(0, 180),
                snippet: typeof v?.description === 'string' ? v.description.slice(0, 180) : undefined,
                url: vUrl,
                domain: 'youtube.com',
                author: v?.channel?.name || v?.author ? String(v?.channel?.name || v?.author) : undefined,
                thumbnailUrl: typeof thumb === 'string' ? thumb : undefined,
                score: typeof v?.views === 'number' ? v.views : undefined,
                video: pVid
                  ? {
                      platform: pVid.platform,
                      platformLabel: pVid.platformLabel,
                      embedUrl: pVid.embedUrl,
                      directVideoUrl: pVid.directVideoUrl,
                      thumbnailUrl: typeof thumb === 'string' ? thumb : undefined,
                      duration: typeof v?.duration === 'string' ? v.duration : undefined,
                      author: v?.channel?.name || v?.author ? String(v?.channel?.name || v?.author) : undefined,
                      aspectRatio: pVid.aspectRatio,
                    }
                  : undefined,
              });
            }
          })()
        );

        tasks.push(
          (async () => {
            const ttRes = await runMonidFreeTool(
              'tiktok_search',
              { query: preset.label, limit: 3 },
              { timeoutMs: 8500, maxPollAttempts: 5, pollIntervalMs: 800 }
            ).catch(() => null);
            const rawTt: any[] = ttRes?.ok
              ? Array.isArray((ttRes.data as any)?.items)
                ? (ttRes.data as any).items
                : Array.isArray((ttRes.data as any)?.videos)
                  ? (ttRes.data as any).videos
                  : Array.isArray((ttRes.data as any)?.results)
                    ? (ttRes.data as any).results
                    : Array.isArray(ttRes.data)
                      ? (ttRes.data as any[])
                      : []
              : [];
            for (const v of rawTt.slice(0, 3)) {
              const vUrl = String(v?.url || v?.shareUrl || '').trim();
              if (!vUrl || !/^https?:\/\//i.test(vUrl)) continue;
              const pVid = parseVideoUrl(vUrl);
              addItem({
                id: `tiktok-${shortStableId(vUrl)}`,
                platform: 'tiktok',
                platformLabel: v?.author?.uniqueId ? `@${v.author.uniqueId}` : 'TikTok',
                topic: key,
                title: String(v?.desc || v?.title || 'TikTok video').slice(0, 180),
                url: vUrl,
                domain: normalizeDomain(vUrl),
                thumbnailUrl: typeof v?.cover === 'string' ? v.cover : undefined,
                score: typeof v?.stats?.playCount === 'number' ? v.stats.playCount : undefined,
                video: pVid
                  ? {
                      platform: pVid.platform,
                      platformLabel: pVid.platformLabel,
                      embedUrl: pVid.embedUrl,
                      directVideoUrl: pVid.directVideoUrl,
                      thumbnailUrl: typeof v?.cover === 'string' ? v.cover : undefined,
                      aspectRatio: '9/16',
                    }
                  : undefined,
              });
            }
          })()
        );
      }
    }

    // G) User's custom subscribed RSS / Atom / YouTube / Subreddit feeds
    const customUrls = (parsed.data.customRssUrls || []).slice(0, 6);
    for (const cUrl of customUrls) {
      tasks.push(
        (async () => {
          const parsedFeed = await fetchSafeRssFeed(cUrl, {
            topic: 'custom',
            limit: 4,
            timeoutMs: 5500,
          });
          if (!parsedFeed.ok) return;
          for (const item of parsedFeed.items) {
            const parsedVid = item.kind === 'youtube' ? parseVideoUrl(item.url) : null;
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
              video: parsedVid
                ? {
                    platform: parsedVid.platform,
                    platformLabel: parsedVid.platformLabel,
                    embedUrl: parsedVid.embedUrl,
                    directVideoUrl: parsedVid.directVideoUrl,
                    thumbnailUrl: item.thumbnailUrl,
                    aspectRatio: parsedVid.aspectRatio,
                  }
                : undefined,
            });
          }
        })()
      );
    }

    // Ensure built-in world news RSS feeds (The Hindu, BBC, Al Jazeera, NYT, NPR) are always represented on For You
    if (!activeTopic || activeTopic === 'for-you') {
      const worldDefaults = DEFAULT_BUILTIN_RSS_FEEDS.filter((f) => f.topics.includes('world'));
      for (const wf of worldDefaults) {
        tasks.push(
          (async () => {
            const parsedFeed = await fetchSafeRssFeed(wf.url, {
              sourceLabel: wf.label,
              topic: 'news',
              kind: 'rss',
              limit: 2,
              timeoutMs: 5500,
            });
            if (!parsedFeed.ok) return;
            for (const item of parsedFeed.items) {
              addItem({
                id: item.id,
                platform: 'rss',
                platformLabel: wf.label,
                topic: 'news',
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

    await Promise.allSettled(tasks);

    // Interleave platforms so X, YouTube, Reddit, RSS, News, HN & TikTok mix naturally
    const order = ['x', 'youtube', 'reddit', 'rss', 'news', 'hn', 'tiktok', 'instagram'] as const;
    const byPlatform: Record<string, DiscoverFeedItem[]> = {};
    for (const p of order) {
      byPlatform[p] = items.filter((i) => i.platform === p);
    }
    const mixed: DiscoverFeedItem[] = [];
    const maxLen = Math.max(...order.map((p) => byPlatform[p].length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const p of order) {
        if (byPlatform[p][i]) mixed.push(byPlatform[p][i]);
      }
    }

    return res.json({
      ok: true,
      activeTopic,
      topics: requestedKeys,
      monidActive: isMonidConfigured(),
      items: mixed.slice(0, limit),
    });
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
}
