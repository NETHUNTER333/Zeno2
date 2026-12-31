import {
  normalizeFxTwitterPayload,
  normalizeRedditListing,
  parseRedditUrl,
  parseXStatusUrl,
  parseYouTubeId,
  validateSafePublicHttpUrl,
  type NormalizedRedditPost,
  type NormalizedSocialPost,
  type NormalizedXPost,
} from './socialAndMediaRoutes';
import { isMonidConfigured, runMonidFreeTool } from './monidFreeTools';

export interface RedditCommentItem {
  author: string;
  text: string;
  upvotes?: number;
}

export interface ChatRedditPost extends NormalizedRedditPost {
  topComments?: RedditCommentItem[];
}

export interface ChatSocialPullResult {
  xPosts: NormalizedXPost[];
  redditPosts: ChatRedditPost[];
  socialPosts: NormalizedSocialPost[];
  detectedHandles: string[];
  groundingBlock: string;
  toolsUsed: Array<{
    tool: string;
    query?: string;
    url?: string;
    durationMs: number;
    resultsCount: number;
    endpoint: string;
  }>;
}

const KNOWN_BRAND_HANDLES: Array<[RegExp, string]> = [
  [/\bopen\s?ai\b/i, 'OpenAI'],
  [/\bsam\s+altman\b/i, 'sama'],
  [/\banthropic\b/i, 'AnthropicAI'],
  [/\bgoogle\s+deepmind\b|\bdeepmind\b/i, 'GoogleDeepMind'],
  [/\bgoogle\b/i, 'Google'],
  [/\bx\.?ai\b|\bgrok\b/i, 'xai'],
  [/\belon\s+musk\b/i, 'elonmusk'],
  [/\bnvidia\b/i, 'nvidia'],
  [/\bmeta\s+ai\b|\bmeta\b/i, 'Meta'],
  [/\bmicrosoft\b/i, 'Microsoft'],
  [/\bapple\b/i, 'Apple'],
  [/\bvercel\b/i, 'vercel'],
  [/\bhugging\s?face\b/i, 'huggingface'],
  [/\bdeepseek\b/i, 'deepseek_ai'],
  [/\bperplexity\b/i, 'perplexity_ai'],
  [/\bcursor\b/i, 'cursor_ai'],
];

export function detectBrandXHandle(text: string): string | null {
  const explicit = text.match(/(?:^|\s)@([a-zA-Z0-9_]{2,20})\b/);
  if (explicit) return explicit[1];
  for (const [pattern, handle] of KNOWN_BRAND_HANDLES) {
    if (pattern.test(text)) return handle;
  }
  return null;
}

export function detectChatSocialIntent(query: string): {
  urls: string[];
  wantsX: boolean;
  wantsReddit: boolean;
  wantsTikTok: boolean;
  wantsYouTube: boolean;
  wantsLinkedIn: boolean;
  wantsComments: boolean;
  subreddit: string | null;
  brandHandle: string | null;
} {
  const q = String(query || '').trim();
  const urls = Array.from(
    new Set((q.match(/https?:\/\/[^\s<>)\]]+/gi) || []).map((u) => u.replace(/[.,;:!?)]+$/, '')))
  );
  const subredditMatch = q.match(/\br\/([a-zA-Z0-9_]{2,24})\b/i);
  const hasPostWord = /\b(posts?|tweets?|threads?|updates?|latest|announcements?|saying|talking\s+about|pull|fetch|show\s+me)\b/i.test(q);
  const wantsComments = /\b(comments?|replies|reactions?|discussion|what\s+people\s+say)\b/i.test(q);
  const wantsReddit =
    Boolean(subredditMatch) ||
    urls.some((u) => parseRedditUrl(u)) ||
    /\b(reddit|subreddit|upvote|redditor)\b/i.test(q);
  const wantsTikTok =
    urls.some((u) => /tiktok\.com/i.test(u)) ||
    /\b(tiktok|tik\s?tok)\b/i.test(q);
  const wantsYouTube =
    urls.some((u) => Boolean(parseYouTubeId(u))) ||
    /\b(youtube|youtu\.be|\byt\b|yt\s+video|yt\s+comments?)\b/i.test(q);
  const wantsLinkedIn =
    urls.some((u) => /linkedin\.com/i.test(u)) ||
    /\blinkedin\b/i.test(q);
  const brandHandle = hasPostWord || /\b(twitter|x\.com|tweet|x\s+post)\b/i.test(q) ? detectBrandXHandle(q) : null;
  const wantsX =
    urls.some((u) => Boolean(parseXStatusUrl(u))) ||
    /\b(tweets?|twitter|x\.com|x\s+post|latest\s+post|latest\s+update)\b/i.test(q) ||
    Boolean(brandHandle && hasPostWord && !wantsReddit && !wantsTikTok && !wantsYouTube);

  return {
    urls,
    wantsX,
    wantsReddit,
    wantsTikTok,
    wantsYouTube,
    wantsLinkedIn,
    wantsComments,
    subreddit: subredditMatch ? subredditMatch[1] : null,
    brandHandle,
  };
}

function cleanSocialSearchTopic(query: string): string {
  return String(query || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(pull|fetch|show\s+me|get\s+me|find|give\s+me|latest|newest|top|recent|posts?|tweets?|threads?|comments?|on|from|about|reddit|twitter|x\.com|tiktok|tik\s?tok|youtube|yt|linkedin|the|please|broo?|bro)\b/gi, ' ')
    .replace(/\br\/[a-zA-Z0-9_]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function extractRedditComments(json: any, maxComments = 5): RedditCommentItem[] {
  if (!Array.isArray(json) || json.length < 2) return [];
  const children = json[1]?.data?.children;
  if (!Array.isArray(children)) return [];
  const out: RedditCommentItem[] = [];
  for (const child of children) {
    const d = child?.data;
    if (!d || child.kind !== 't1' || !d.body) continue;
    const text = String(d.body).replace(/\s+/g, ' ').trim().slice(0, 320);
    if (!text || text === '[deleted]' || text === '[removed]') continue;
    out.push({
      author: String(d.author || 'redditor'),
      text,
      upvotes: typeof d.ups === 'number' ? d.ups : undefined,
    });
    if (out.length >= maxComments) break;
  }
  return out;
}

function normalizeMonidTikTokItem(item: any, fallbackUrl?: string): NormalizedSocialPost | null {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.id || item.aweme_id || item.video_id || Date.now());
  const url = String(item.url || item.webVideoUrl || item.share_url || fallbackUrl || '');
  if (!url || !validateSafePublicHttpUrl(url)) return null;
  return {
    platform: 'tiktok',
    id,
    url,
    authorName: String(item.author?.nickname || item.authorMeta?.nickName || item.author?.name || item.author_name || 'TikTok Creator'),
    authorHandle: String(item.author?.unique_id || item.authorMeta?.name || item.author_handle || '').replace(/^@/, '') || undefined,
    title: String(item.title || item.desc || item.text || 'TikTok Post').slice(0, 140),
    text: String(item.desc || item.text || item.caption || '').slice(0, 380),
    thumbnail: typeof item.cover === 'string' && validateSafePublicHttpUrl(item.cover)
      ? item.cover
      : typeof item.videoMeta?.coverUrl === 'string' && validateSafePublicHttpUrl(item.videoMeta.coverUrl)
      ? item.videoMeta.coverUrl
      : undefined,
    views: Number(item.play_count ?? item.playCount ?? item.stats?.playCount ?? 0) || undefined,
    likes: Number(item.digg_count ?? item.diggCount ?? item.stats?.diggCount ?? 0) || undefined,
    comments: Number(item.comment_count ?? item.commentCount ?? item.stats?.commentCount ?? 0) || undefined,
  };
}

export async function pullSocialContextForChat(
  userQuery: string,
  options: { fetchImpl?: typeof fetch; includeComments?: boolean } = {}
): Promise<ChatSocialPullResult> {
  const fetchImpl = options.fetchImpl || fetch;
  const intent = detectChatSocialIntent(userQuery);
  const result: ChatSocialPullResult = {
    xPosts: [],
    redditPosts: [],
    socialPosts: [],
    detectedHandles: intent.brandHandle ? [intent.brandHandle] : [],
    groundingBlock: '',
    toolsUsed: [],
  };

  if (!intent.wantsX && !intent.wantsReddit && !intent.wantsTikTok && !intent.wantsYouTube && !intent.wantsLinkedIn) {
    return result;
  }

  const tasks: Promise<void>[] = [];
  const topic = cleanSocialSearchTopic(userQuery) || userQuery.slice(0, 80);

  // 1. Direct X post URLs
  for (const rawUrl of intent.urls) {
    const xParsed = parseXStatusUrl(rawUrl);
    if (xParsed) {
      tasks.push(
        (async () => {
          const started = Date.now();
          try {
            const resp = await fetchImpl(
              `https://api.fxtwitter.com/${encodeURIComponent(xParsed.handle)}/status/${encodeURIComponent(xParsed.id)}`,
              { headers: { Accept: 'application/json', 'User-Agent': 'Kinich/1.0' }, signal: AbortSignal.timeout(7000) }
            );
            if (!resp.ok) return;
            const json = await resp.json().catch(() => null);
            const post = normalizeFxTwitterPayload(json, rawUrl);
            if (post && !result.xPosts.some((p) => p.id === post.id)) {
              result.xPosts.push(post);
              result.toolsUsed.push({
                tool: 'social.x.post',
                url: rawUrl,
                durationMs: Date.now() - started,
                resultsCount: 1,
                endpoint: 'https://api.fxtwitter.com',
              });
            }
          } catch {}
        })()
      );
    }

    // 2. Direct Reddit URL (post + top comments)
    if (parseRedditUrl(rawUrl)) {
      tasks.push(
        (async () => {
          const started = Date.now();
          const u = validateSafePublicHttpUrl(rawUrl);
          if (!u) return;
          try {
            const resp = await fetchImpl(
              `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?limit=6`,
              { headers: { Accept: 'application/json', 'User-Agent': 'KinichResearchApp/1.0' }, signal: AbortSignal.timeout(8000) }
            );
            if (!resp.ok) return;
            const json = await resp.json().catch(() => null);
            const posts = normalizeRedditListing(json, 4);
            const comments = extractRedditComments(json, 5);
            if (posts.length > 0) {
              const enriched: ChatRedditPost[] = posts.map((p, i) => ({
                ...p,
                ...(i === 0 && comments.length > 0 ? { topComments: comments } : {}),
              }));
              result.redditPosts.push(...enriched);
              result.toolsUsed.push({
                tool: 'social.reddit.thread',
                url: rawUrl,
                durationMs: Date.now() - started,
                resultsCount: enriched.length,
                endpoint: 'https://www.reddit.com',
              });
            }
          } catch {}
        })()
      );
    }

    // 3. Direct YouTube URL metadata via oEmbed
    const ytId = parseYouTubeId(rawUrl);
    if (ytId) {
      tasks.push(
        (async () => {
          const started = Date.now();
          try {
            const canonical = `https://www.youtube.com/watch?v=${ytId}`;
            const resp = await fetchImpl(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (!resp.ok) return;
            const meta: any = await resp.json().catch(() => ({}));
            result.socialPosts.push({
              platform: 'youtube',
              id: ytId,
              url: canonical,
              authorName: String(meta?.author_name || 'YouTube Creator'),
              title: String(meta?.title || 'YouTube Video'),
              text: String(meta?.author_url || ''),
              thumbnail: meta?.thumbnail_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            });
            result.toolsUsed.push({
              tool: 'social.youtube.oembed',
              url: canonical,
              durationMs: Date.now() - started,
              resultsCount: 1,
              endpoint: 'https://www.youtube.com/oembed',
            });
          } catch {}
        })()
      );
    }

    // 4. Direct TikTok / LinkedIn URL via Monid
    const safeUrl = validateSafePublicHttpUrl(rawUrl);
    if (safeUrl && isMonidConfigured()) {
      const host = safeUrl.hostname.toLowerCase();
      if (host.includes('tiktok.com')) {
        tasks.push(
          (async () => {
            const started = Date.now();
            try {
              const m = await runMonidFreeTool('tiktok_video', { url: safeUrl.toString() });
              const norm = m.ok ? normalizeMonidTikTokItem(m.data, safeUrl.toString()) : null;
              if (norm) {
                result.socialPosts.push(norm);
                result.toolsUsed.push({
                  tool: 'social.tiktok.video',
                  url: safeUrl.toString(),
                  durationMs: Date.now() - started,
                  resultsCount: 1,
                  endpoint: 'monid/tiktok_video',
                });
              }
            } catch {}
          })()
        );
      } else if (host.includes('linkedin.com')) {
        tasks.push(
          (async () => {
            const started = Date.now();
            try {
              const m = await runMonidFreeTool('linkedin_enrich', { url: safeUrl.toString() });
              if (m.ok && m.data && typeof m.data === 'object') {
                const d: any = m.data;
                result.socialPosts.push({
                  platform: 'linkedin',
                  id: String(d.id || safeUrl.pathname),
                  url: safeUrl.toString(),
                  authorName: String(d.name || d.full_name || 'LinkedIn'),
                  title: String(d.headline || d.title || 'LinkedIn Post').slice(0, 140),
                  text: String(d.summary || d.about || d.description || '').slice(0, 380),
                  thumbnail: typeof d.avatar === 'string' && validateSafePublicHttpUrl(d.avatar) ? d.avatar : undefined,
                });
                result.toolsUsed.push({
                  tool: 'social.linkedin.enrich',
                  url: safeUrl.toString(),
                  durationMs: Date.now() - started,
                  resultsCount: 1,
                  endpoint: 'monid/linkedin_enrich',
                });
              }
            } catch {}
          })()
        );
      }
    }
  }

  // 5. Reddit natural-language search or subreddit feed — Monid (freeapi.so / sft) primary, direct JSON fallback
  if (intent.wantsReddit && !intent.urls.some((u) => parseRedditUrl(u))) {
    tasks.push(
      (async () => {
        const started = Date.now();
        if (isMonidConfigured()) {
          try {
            const toolId = intent.subreddit ? 'reddit_subreddit_posts' : 'reddit_search';
            const input = intent.subreddit
              ? { subreddit: intent.subreddit, sort: 'hot', limit: 5 }
              : { query: topic, limit: 5 };
            const m = await runMonidFreeTool(toolId, input, {
              timeoutMs: 9000,
              maxPollAttempts: 5,
              pollIntervalMs: 750,
            });
            const payload: any = m.data;
            const arr = Array.isArray(payload?.posts)
              ? payload.posts
              : Array.isArray(payload?.data)
              ? payload.data
              : Array.isArray(payload)
              ? payload
              : [];
            for (const p of arr.slice(0, 5)) {
              const pUrl = String(p?.url || p?.permalink || '');
              if (!pUrl) continue;
              const fullUrl = pUrl.startsWith('/') ? `https://www.reddit.com${pUrl}` : pUrl;
              if (!validateSafePublicHttpUrl(fullUrl)) continue;
              result.redditPosts.push({
                platform: 'reddit',
                id: String(p.id || fullUrl),
                url: fullUrl,
                subreddit: String(p.subreddit || intent.subreddit || 'reddit'),
                author: String(p.author || 'redditor'),
                title: String(p.title || 'Reddit post'),
                text: String(p.selftext || p.text || '').slice(0, 400),
                upvotes: Number(p.ups ?? p.score ?? 0) || undefined,
                comments: Number(p.num_comments ?? p.comments ?? 0) || undefined,
              });
            }
            if (result.redditPosts.length > 0) {
              result.toolsUsed.push({
                tool: `social.reddit.${intent.subreddit ? 'subreddit' : 'search'}`,
                query: intent.subreddit ? `r/${intent.subreddit}` : topic,
                durationMs: Date.now() - started,
                resultsCount: result.redditPosts.length,
                endpoint: `monid/${toolId}`,
              });
              return;
            }
          } catch {}
        }

        const url = intent.subreddit
          ? `https://www.reddit.com/r/${encodeURIComponent(intent.subreddit)}/hot.json?limit=5`
          : `https://www.reddit.com/search.json?q=${encodeURIComponent(topic)}&sort=relevance&t=month&limit=5`;
        try {
          const resp = await fetchImpl(url, {
            headers: { Accept: 'application/json', 'User-Agent': 'KinichResearchApp/1.0' },
            signal: AbortSignal.timeout(8000),
          });
          if (resp.ok) {
            const json = await resp.json().catch(() => null);
            const posts: ChatRedditPost[] = normalizeRedditListing(json, 5);
            if (posts.length > 0) {
              if ((intent.wantsComments || options.includeComments) && posts[0]?.url?.includes('reddit.com/r/')) {
                try {
                  const u = new URL(posts[0].url);
                  const cResp = await fetchImpl(
                    `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?limit=5`,
                    { headers: { Accept: 'application/json', 'User-Agent': 'KinichResearchApp/1.0' }, signal: AbortSignal.timeout(6000) }
                  );
                  if (cResp.ok) {
                    const cJson = await cResp.json().catch(() => null);
                    const comments = extractRedditComments(cJson, 4);
                    if (comments.length > 0) posts[0].topComments = comments;
                  }
                } catch {}
              }
              result.redditPosts.push(...posts);
              result.toolsUsed.push({
                tool: 'social.reddit.search',
                query: intent.subreddit ? `r/${intent.subreddit}` : topic,
                durationMs: Date.now() - started,
                resultsCount: posts.length,
                endpoint: 'https://www.reddit.com',
              });
            }
          }
        } catch {}
      })()
    );
  }

  // 6. TikTok natural-language search via Monid when configured
  if (intent.wantsTikTok && !result.socialPosts.some((s) => s.platform === 'tiktok') && isMonidConfigured()) {
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const m = await runMonidFreeTool('tiktok_search', { query: topic, limit: 4 });
          const payload: any = m.data;
          const rawList = Array.isArray(payload?.videos)
            ? payload.videos
            : Array.isArray(payload?.items)
            ? payload.items
            : Array.isArray(payload)
            ? payload
            : [];
          const normalized = rawList
            .slice(0, 4)
            .map((item: any) => normalizeMonidTikTokItem(item))
            .filter((x: NormalizedSocialPost | null): x is NormalizedSocialPost => Boolean(x));
          if (normalized.length > 0) {
            result.socialPosts.push(...normalized);
            result.toolsUsed.push({
              tool: 'social.tiktok.search',
              query: topic,
              durationMs: Date.now() - started,
              resultsCount: normalized.length,
              endpoint: 'monid/tiktok_search',
            });
          }
        } catch {}
      })()
    );
  }

  await Promise.allSettled(tasks);

  // Build concise grounding context block
  const blocks: string[] = [];
  if (result.redditPosts.length > 0) {
    const lines = result.redditPosts.slice(0, 5).map((p, idx) => {
      const commentTxt =
        p.topComments && p.topComments.length > 0
          ? `\n  Top comments: ${p.topComments.map((c) => `u/${c.author}: "${c.text.slice(0, 140)}"`).join(' | ')}`
          : '';
      return `[Reddit ${idx + 1}] r/${p.subreddit} · "${p.title}" by u/${p.author} (${p.upvotes ?? 0} upvotes, ${p.comments ?? 0} comments) — ${p.url}${p.text ? `\n  ${p.text.slice(0, 240)}` : ''}${commentTxt}`;
    });
    blocks.push(`[FETCHED LIVE REDDIT POSTS & COMMENTS (rendered in interactive cards below)]:\n${lines.join('\n')}`);
  }
  if (result.socialPosts.length > 0) {
    const lines = result.socialPosts.slice(0, 5).map(
      (p, idx) =>
        `[${p.platform.toUpperCase()} ${idx + 1}] ${p.title} by ${p.authorName}${p.authorHandle ? ` (@${p.authorHandle})` : ''} — ${p.url}${p.text ? ` | ${p.text.slice(0, 180)}` : ''}`
    );
    blocks.push(`[FETCHED LIVE SOCIAL POSTS (YouTube / TikTok / LinkedIn — rendered in cards below)]:\n${lines.join('\n')}`);
  }
  if (blocks.length > 0) {
    result.groundingBlock = `\n\n${blocks.join('\n\n')}`;
  }

  return result;
}
