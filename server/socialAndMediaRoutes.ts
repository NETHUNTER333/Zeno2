import { Router, type Request, type Response } from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { runMonidFreeTool, isMonidConfigured } from './monidFreeTools';

export interface NormalizedXPost {
  platform: 'x';
  id: string;
  url: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  verified?: boolean;
  text: string;
  createdAt?: string;
  likes?: number;
  reposts?: number;
  replies?: number;
  views?: number;
  bookmarks?: number;
  media: Array<{
    type: 'photo' | 'video' | 'gif';
    url: string;
    thumbnailUrl?: string;
    width?: number;
    height?: number;
    durationSec?: number;
  }>;
}

export interface NormalizedRedditPost {
  platform: 'reddit';
  id: string;
  url: string;
  subreddit: string;
  author: string;
  title: string;
  text: string;
  flair?: string;
  createdAt?: string;
  upvotes?: number;
  comments?: number;
  thumbnail?: string;
}

export interface NormalizedSocialPost {
  platform: 'youtube' | 'tiktok' | 'linkedin';
  id: string;
  url: string;
  authorName: string;
  authorHandle?: string;
  title: string;
  text: string;
  thumbnail?: string;
  durationSec?: number;
  views?: number;
  likes?: number;
  comments?: number;
  publishedAt?: string;
}

export type AnyNormalizedSocialPost = NormalizedXPost | NormalizedRedditPost | NormalizedSocialPost;

const MAX_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MB safety cap

function isPrivateOrLocalIp(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '0.0.0.0' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (ipType === 6) {
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
    if (h.startsWith('::ffff:')) {
      return isPrivateOrLocalIp(h.slice(7));
    }
  }
  return false;
}

export function validateSafePublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname || isPrivateOrLocalIp(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseXStatusUrl(rawUrl: string): { handle: string; id: string } | null {
  const u = validateSafePublicHttpUrl(rawUrl);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|mobile)\./, '');
  if (host !== 'x.com' && host !== 'twitter.com' && host !== 'fxtwitter.com' && host !== 'vxtwitter.com') {
    return null;
  }
  const match = u.pathname.match(/^\/([a-zA-Z0-9_]{1,30})\/status\/(\d{5,25})/);
  if (!match) return null;
  return { handle: match[1], id: match[2] };
}

export function parseRedditUrl(rawUrl: string): boolean {
  const u = validateSafePublicHttpUrl(rawUrl);
  if (!u) return false;
  const host = u.hostname.toLowerCase().replace(/^(www|old|new|m)\./, '');
  return host === 'reddit.com';
}

export function parseYouTubeId(rawUrl: string): string | null {
  const u = validateSafePublicHttpUrl(rawUrl);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.replace(/^\/+/, '').split('/')[0];
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
  }
  return null;
}

export function pickBestXVideoUrl(v: any): string | null {
  const candidates: Array<{ url: string; bitrate: number; isMp4: boolean }> = [];
  if (Array.isArray(v?.variants)) {
    for (const variant of v.variants) {
      const u = typeof variant?.url === 'string' ? variant.url : '';
      if (!u || !validateSafePublicHttpUrl(u)) continue;
      const ct = String(variant?.content_type || variant?.type || '').toLowerCase();
      const isMp4 = ct.includes('mp4') || /\.mp4(\?|$)/i.test(u);
      const isHls = ct.includes('mpegurl') || /\.m3u8(\?|$)/i.test(u);
      if (isHls) continue;
      const bitrate = typeof variant?.bitrate === 'number' ? variant.bitrate : 0;
      candidates.push({ url: u, bitrate, isMp4 });
    }
  }
  candidates.sort((a, b) => {
    if (a.isMp4 !== b.isMp4) return a.isMp4 ? -1 : 1;
    return b.bitrate - a.bitrate;
  });
  if (candidates.length > 0) return candidates[0].url;
  if (typeof v?.url === 'string' && validateSafePublicHttpUrl(v.url)) {
    return v.url;
  }
  return null;
}

export function normalizeFxTwitterPayload(payload: any, fallbackUrl: string): NormalizedXPost | null {
  const t = payload?.tweet;
  if (!t || typeof t !== 'object') return null;
  const media: NormalizedXPost['media'] = [];
  const rawPhotos = Array.isArray(t.media?.photos) ? t.media.photos : [];
  for (const p of rawPhotos) {
    if (p?.url && validateSafePublicHttpUrl(p.url)) {
      media.push({
        type: 'photo',
        url: p.url,
        thumbnailUrl: p.url,
        width: typeof p.width === 'number' ? p.width : undefined,
        height: typeof p.height === 'number' ? p.height : undefined,
      });
    }
  }
  const rawVideos = Array.isArray(t.media?.videos) ? t.media.videos : [];
  for (const v of rawVideos) {
    const bestVideoUrl = pickBestXVideoUrl(v);
    if (bestVideoUrl) {
      media.push({
        type: v.type === 'gif' ? 'gif' : 'video',
        url: bestVideoUrl,
        thumbnailUrl: v.thumbnail_url && validateSafePublicHttpUrl(v.thumbnail_url) ? v.thumbnail_url : undefined,
        width: typeof v.width === 'number' ? v.width : undefined,
        height: typeof v.height === 'number' ? v.height : undefined,
        durationSec: typeof v.duration === 'number' ? Math.round(v.duration) : undefined,
      });
    }
  }
  return {
    platform: 'x',
    id: String(t.id || ''),
    url: t.url && validateSafePublicHttpUrl(t.url) ? t.url : fallbackUrl,
    authorName: String(t.author?.name || t.author?.screen_name || 'Unknown'),
    authorHandle: String(t.author?.screen_name || 'unknown'),
    authorAvatar: t.author?.avatar_url && validateSafePublicHttpUrl(t.author.avatar_url) ? t.author.avatar_url : undefined,
    verified: Boolean(t.author?.verification?.verified || t.author?.verified),
    text: String(t.text || ''),
    createdAt: t.created_at ? String(t.created_at) : undefined,
    likes: typeof t.likes === 'number' ? t.likes : undefined,
    reposts: typeof t.retweets === 'number' ? t.retweets : undefined,
    replies: typeof t.replies === 'number' ? t.replies : undefined,
    views: typeof t.views === 'number' ? t.views : undefined,
    bookmarks: typeof t.bookmarks === 'number' ? t.bookmarks : undefined,
    media,
  };
}

export function normalizeRedditListing(json: any, limit = 8): NormalizedRedditPost[] {
  const listings = Array.isArray(json) ? json[0] : json;
  const children = listings?.data?.children;
  if (!Array.isArray(children)) return [];
  const posts: NormalizedRedditPost[] = [];
  for (const child of children.slice(0, limit)) {
    const d = child?.data;
    if (!d || typeof d !== 'object') continue;
    const permalink =
      typeof d.permalink === 'string' && d.permalink.startsWith('/') && !d.permalink.startsWith('//')
        ? `https://www.reddit.com${d.permalink}`
        : '';
    const thumb =
      typeof d.thumbnail === 'string' && d.thumbnail.startsWith('https://') && validateSafePublicHttpUrl(d.thumbnail)
        ? d.thumbnail
        : undefined;
    posts.push({
      platform: 'reddit',
      id: String(d.id || ''),
      url: permalink || (d.url && validateSafePublicHttpUrl(d.url) ? d.url : 'https://www.reddit.com'),
      subreddit: String(d.subreddit || 'reddit'),
      author: String(d.author || 'deleted'),
      title: String(d.title || 'Untitled post'),
      text: String(d.selftext || '').slice(0, 600),
      flair: d.link_flair_text ? String(d.link_flair_text).slice(0, 48) : undefined,
      createdAt: typeof d.created_utc === 'number' ? new Date(d.created_utc * 1000).toISOString() : undefined,
      upvotes: typeof d.ups === 'number' ? d.ups : undefined,
      comments: typeof d.num_comments === 'number' ? d.num_comments : undefined,
      thumbnail: thumb,
    });
  }
  return posts;
}

function isDirectMediaPath(pathname: string): { isDirect: boolean; ext: 'mp4' | 'mp3' | 'webm' | 'm4a' | 'wav' | null } {
  const m = pathname.toLowerCase().match(/\.(mp4|mp3|webm|m4a|wav)$/);
  if (!m) return { isDirect: false, ext: null };
  return { isDirect: true, ext: m[1] as 'mp4' | 'mp3' | 'webm' | 'm4a' | 'wav' };
}

async function resolveXPost(handle: string, id: string, fallbackUrl: string, fetchImpl = fetch): Promise<NormalizedXPost | null> {
  const res = await fetchImpl(
    `https://api.fxtwitter.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(id)}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': 'Kinich/1.0' },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  return normalizeFxTwitterPayload(json, fallbackUrl);
}

function runFfmpegToMp3(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      ['-y', '-i', inputPath, '-vn', '-acodec', 'libmp3lame', '-b:a', '192k', outputPath],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      if (stderr.length < 2000) stderr += chunk.toString();
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr || `ffmpeg exited with code ${code}`));
    });
  });
}

function inferExtensionFromContentTypeOrUrl(contentType: string, parsedUrl: URL, fallback = 'bin'): string {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  const mimeMap: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-m4v': 'm4v',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/flac': 'flac',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/x-zip-compressed': 'zip',
    'application/gzip': 'gz',
    'application/json': 'json',
    'text/csv': 'csv',
    'text/plain': 'txt',
    'text/markdown': 'md',
    'text/html': 'html',
    'application/xml': 'xml',
    'text/xml': 'xml',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  };
  if (mimeMap[ct]) return mimeMap[ct];
  const extMatch = parsedUrl.pathname.match(/\.([a-z0-9]{2,8})$/i);
  if (extMatch) return extMatch[1].toLowerCase();
  return fallback;
}

function buildSafeDownloadFilename(requested: string | undefined, ext: string, fallback = 'kinich-file'): string {
  const cleanBase = String(requested || '')
    .replace(/\.[a-z0-9]{1,8}$/i, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
  const safeExt = String(ext || 'bin').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 8) || 'bin';
  return `${cleanBase || fallback}.${safeExt}`;
}

function getSmartReferer(targetUrl: URL): string {
  const h = targetUrl.hostname.toLowerCase();
  if (h.includes('twimg.com') || h.includes('x.com') || h.includes('twitter.com')) return 'https://x.com/';
  if (h.includes('redd.it') || h.includes('reddit.com')) return 'https://www.reddit.com/';
  if (h.includes('tiktok')) return 'https://www.tiktok.com/';
  return `${targetUrl.origin}/`;
}

async function fetchWithValidatedRedirects(
  initialUrl: URL,
  maxRedirects = 5,
  extraHeaders: Record<string, string> = {}
): Promise<{ res: globalThis.Response; finalUrl: URL }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: getSmartReferer(currentUrl),
        Accept: '*/*',
        ...extraHeaders,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(25_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === maxRedirects) {
        throw new Error('Too many redirects while fetching file.');
      }
      const nextUrl = validateSafePublicHttpUrl(new URL(location, currentUrl).toString());
      if (!nextUrl) throw new Error('Redirect target blocked.');
      currentUrl = nextUrl;
      continue;
    }
    return { res, finalUrl: currentUrl };
  }
  throw new Error('Too many redirects while fetching file.');
}

async function downloadToBufferCapped(
  url: URL,
  maxBytes = MAX_MEDIA_BYTES
): Promise<{ buffer: Buffer; contentType: string; finalUrl: URL }> {
  const { res, finalUrl } = await fetchWithValidatedRedirects(url);
  if (!res.ok) throw new Error(`Upstream returned HTTP ${res.status}`);
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > maxBytes) throw new Error('File exceeds 100 MB limit.');
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Empty stream.');
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('File exceeds 100 MB limit.');
    }
    chunks.push(value);
  }
  return {
    buffer: Buffer.concat(chunks, total),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    finalUrl,
  };
}

export function createSocialAndMediaRouter(fetchImpl: typeof fetch = fetch): Router {
  const router = Router();

  // POST /api/social/pull — Real structured pulls for X, Reddit, YouTube, TikTok, LinkedIn (no embeds)
  router.post('/api/social/pull', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const rawQuery = String(req.body?.query || '').trim();
      const platformHint = String(req.body?.platform || '').toLowerCase();

      // 1. X / Twitter post URL
      const xParsed = rawUrl ? parseXStatusUrl(rawUrl) : null;
      if (xParsed) {
        const post = await resolveXPost(xParsed.handle, xParsed.id, rawUrl, fetchImpl);
        if (!post) {
          return res.status(404).json({ ok: false, error: 'Could not load this X post. Check that it is public.' });
        }
        return res.json({ ok: true, platform: 'x', posts: [post] });
      }

      // 2. Reddit URL or Reddit search query
      if (rawUrl && parseRedditUrl(rawUrl)) {
        const u = validateSafePublicHttpUrl(rawUrl)!;
        const jsonUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?limit=8`;
        try {
          const rRes = await fetchImpl(jsonUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'KinichResearchApp/1.0 (https://github.com/kinich)',
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (rRes.ok) {
            const json = await rRes.json().catch(() => null);
            const posts = normalizeRedditListing(json, 8);
            if (posts.length > 0) return res.json({ ok: true, platform: 'reddit', posts });
          }
        } catch {}
        if (isMonidConfigured()) {
          const monidRes = await runMonidFreeTool('reddit_post', { url: rawUrl });
          if (monidRes.ok && monidRes.data) {
            return res.json({ ok: true, platform: 'reddit', raw: monidRes.data, posts: [] });
          }
        }
        return res.status(502).json({
          ok: false,
          error: 'Could not fetch this Reddit thread directly. Set MONID_API_KEY as a server environment variable on your deployment host for fallback access.',
        });
      }

      if (platformHint === 'reddit' && rawQuery) {
        const cleanQ = rawQuery.slice(0, 160);
        try {
          const rRes = await fetchImpl(
            `https://www.reddit.com/search.json?q=${encodeURIComponent(cleanQ)}&sort=relevance&limit=8`,
            {
              headers: {
                Accept: 'application/json',
                'User-Agent': 'KinichResearchApp/1.0',
              },
              signal: AbortSignal.timeout(10_000),
            }
          );
          if (rRes.ok) {
            const json = await rRes.json().catch(() => null);
            const posts = normalizeRedditListing(json, 8);
            if (posts.length > 0) return res.json({ ok: true, platform: 'reddit', posts });
          }
        } catch {}
        if (isMonidConfigured()) {
          const monidRes = await runMonidFreeTool('reddit_search', { query: cleanQ, limit: 8 });
          if (monidRes.ok) {
            return res.json({ ok: true, platform: 'reddit', raw: monidRes.data, posts: [] });
          }
        }
        return res.status(502).json({ ok: false, error: 'Reddit search returned no results right now.' });
      }

      // 3. YouTube URL via oEmbed
      const ytId = rawUrl ? parseYouTubeId(rawUrl) : null;
      if (ytId) {
        const canonical = `https://www.youtube.com/watch?v=${ytId}`;
        const oRes = await fetchImpl(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
          { signal: AbortSignal.timeout(8_000) }
        );
        if (!oRes.ok) {
          return res.status(404).json({ ok: false, error: 'Could not fetch YouTube video details.' });
        }
        const meta: any = await oRes.json().catch(() => ({}));
        const post: NormalizedSocialPost = {
          platform: 'youtube',
          id: ytId,
          url: canonical,
          authorName: String(meta?.author_name || 'YouTube Creator'),
          title: String(meta?.title || 'YouTube Video'),
          text: String(meta?.author_url || ''),
          thumbnail: meta?.thumbnail_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        };
        return res.json({ ok: true, platform: 'youtube', posts: [post] });
      }

      // 4. TikTok / LinkedIn URLs via Monid free tools
      const safeUrl = rawUrl ? validateSafePublicHttpUrl(rawUrl) : null;
      if (safeUrl) {
        const host = safeUrl.hostname.toLowerCase();
        if (host.includes('tiktok.com')) {
          if (!isMonidConfigured()) {
            return res.status(503).json({
              ok: false,
              error: 'TikTok pulling requires MONID_API_KEY set as a server environment variable on your deployment host.',
            });
          }
          const m = await runMonidFreeTool('tiktok_video', { url: safeUrl.toString() });
          if (!m.ok) return res.status(m.statusCode).json({ ok: false, error: m.error || 'TikTok pull failed.' });
          return res.json({ ok: true, platform: 'tiktok', raw: m.data, posts: [] });
        }
        if (host.includes('linkedin.com')) {
          if (!isMonidConfigured()) {
            return res.status(503).json({
              ok: false,
              error: 'LinkedIn pulling requires MONID_API_KEY set as a server environment variable on your deployment host.',
            });
          }
          const m = await runMonidFreeTool('linkedin_enrich', { url: safeUrl.toString() });
          if (!m.ok) return res.status(m.statusCode).json({ ok: false, error: m.error || 'LinkedIn pull failed.' });
          return res.json({ ok: true, platform: 'linkedin', raw: m.data, posts: [] });
        }
      }

      return res.status(400).json({
        ok: false,
        error: 'Paste a public X, Reddit, YouTube, TikTok, or LinkedIn URL (or search Reddit).',
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Social pull failed.',
      });
    }
  });

  // POST /api/media/inspect — Inspect X video, YouTube metadata, or direct MP4/MP3 URLs
  router.post('/api/media/inspect', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const safe = validateSafePublicHttpUrl(rawUrl);
      if (!safe) {
        return res.status(400).json({ ok: false, error: 'Enter a valid public https:// or http:// URL.' });
      }

      const xParsed = parseXStatusUrl(rawUrl);
      if (xParsed) {
        const post = await resolveXPost(xParsed.handle, xParsed.id, rawUrl, fetchImpl);
        const video = post?.media.find((m) => m.type === 'video' || m.type === 'gif');
        if (!post || !video) {
          return res.status(404).json({ ok: false, error: 'No downloadable video found on this X post.' });
        }
        return res.json({
          ok: true,
          source: 'x',
          title: `@${post.authorHandle}: ${post.text.slice(0, 72)}`,
          thumbnail: video.thumbnailUrl,
          durationSec: video.durationSec,
          directMediaUrl: video.url,
          availableFormats: ['mp4', 'mp3'],
          pullSupported: true,
        });
      }

      const ytId = parseYouTubeId(rawUrl);
      if (ytId) {
        const canonical = `https://www.youtube.com/watch?v=${ytId}`;
        const oRes = await fetchImpl(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
          { signal: AbortSignal.timeout(8_000) }
        );
        const meta: any = oRes.ok ? await oRes.json().catch(() => ({})) : {};
        return res.json({
          ok: true,
          source: 'youtube',
          title: String(meta?.title || 'YouTube Video'),
          author: String(meta?.author_name || 'YouTube'),
          thumbnail: meta?.thumbnail_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          availableFormats: [],
          pullSupported: false,
          note: 'Direct MP4/MP3 stream extraction for YouTube requires yt-dlp on the server. X video posts and direct MP4/MP3/WebM URLs pull directly.',
        });
      }

      const direct = isDirectMediaPath(safe.pathname);
      if (direct.isDirect) {
        let sizeBytes: number | undefined;
        let contentType = '';
        try {
          const head = await fetchImpl(safe.toString(), {
            method: 'HEAD',
            signal: AbortSignal.timeout(6_000),
          });
          if (head.ok) {
            const len = Number(head.headers.get('content-length') || 0);
            if (len > 0) sizeBytes = len;
            contentType = head.headers.get('content-type') || '';
          }
        } catch {}
        const filename = path.basename(safe.pathname) || `media.${direct.ext}`;
        return res.json({
          ok: true,
          source: 'direct',
          title: filename,
          contentType,
          sizeBytes,
          directMediaUrl: safe.toString(),
          availableFormats: direct.ext === 'mp3' ? ['mp3'] : ['mp4', 'mp3'],
          pullSupported: true,
        });
      }

      return res.status(400).json({
        ok: false,
        error: 'Supported URLs: X video posts or direct .mp4, .webm, .mp3, .m4a, .wav links.',
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not inspect media URL.',
      });
    }
  });

  // POST /api/media/pull — Universal downloader: MP4, ffmpeg MP3 extraction, Images, and any safe public file
  router.post('/api/media/pull', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url || '').trim();
    const rawMediaUrl = String(req.body?.mediaUrl || '').trim();
    const requestedName = typeof req.body?.filename === 'string' ? req.body.filename : undefined;
    const rawFormat = String(req.body?.format || 'mp4').toLowerCase();
    const format: 'mp4' | 'mp3' | 'image' | 'file' =
      rawFormat === 'mp3'
        ? 'mp3'
        : rawFormat === 'image'
        ? 'image'
        : rawFormat === 'file' || rawFormat === 'original'
        ? 'file'
        : 'mp4';

    const safe = validateSafePublicHttpUrl(rawMediaUrl || rawUrl);
    if (!safe) {
      return res.status(400).json({ ok: false, error: 'Enter a valid public https:// or http:// URL.' });
    }

    let resolvedMediaUrl: URL | null = null;
    const directMediaCandidate = rawMediaUrl ? validateSafePublicHttpUrl(rawMediaUrl) : null;

    if (format === 'image' || format === 'file') {
      resolvedMediaUrl = directMediaCandidate || validateSafePublicHttpUrl(rawUrl);
    } else {
      // Video / MP3 resolution: try explicit mediaUrl first, then X status resolution, then direct media path
      if (directMediaCandidate) {
        resolvedMediaUrl = directMediaCandidate;
      }
      if (!resolvedMediaUrl && rawUrl) {
        const xParsed = parseXStatusUrl(rawUrl);
        if (xParsed) {
          const post = await resolveXPost(xParsed.handle, xParsed.id, rawUrl, fetchImpl);
          const video = post?.media.find((m) => m.type === 'video' || m.type === 'gif');
          if (video) {
            resolvedMediaUrl = validateSafePublicHttpUrl(video.url);
          }
        }
      }
      if (!resolvedMediaUrl && rawUrl && parseYouTubeId(rawUrl)) {
        return res.status(422).json({
          ok: false,
          error:
            'Direct YouTube MP4/MP3 extraction is unavailable without yt-dlp. You can still download the thumbnail image, transcript, or page files.',
        });
      }
      if (!resolvedMediaUrl && isDirectMediaPath(safe.pathname).isDirect) {
        resolvedMediaUrl = safe;
      }
    }

    if (!resolvedMediaUrl) {
      return res.status(400).json({
        ok: false,
        error: 'Could not resolve a downloadable file from that URL.',
      });
    }

    let tmpDir: string | null = null;
    try {
      const { buffer, contentType, finalUrl } = await downloadToBufferCapped(resolvedMediaUrl);
      const inferredExt = inferExtensionFromContentTypeOrUrl(
        contentType,
        finalUrl,
        format === 'mp3' ? 'mp3' : format === 'image' ? 'jpg' : format === 'mp4' ? 'mp4' : 'bin'
      );

      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (format === 'mp3') {
        if (inferredExt === 'mp3' || contentType.toLowerCase().includes('audio/mpeg')) {
          const outName = buildSafeDownloadFilename(requestedName, 'mp3', 'kinich-audio');
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
          return res.send(buffer);
        }
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kinich-pull-'));
        const inPath = path.join(tmpDir, `input.${inferredExt || 'mp4'}`);
        const outPath = path.join(tmpDir, 'output.mp3');
        await fs.writeFile(inPath, buffer);
        await runFfmpegToMp3(inPath, outPath);
        const outBuf = await fs.readFile(outPath);
        const outName = buildSafeDownloadFilename(requestedName, 'mp3', 'kinich-audio');
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
        return res.send(outBuf);
      }

      if (format === 'mp4') {
        const outExt = ['mp4', 'webm', 'mov', 'm4v'].includes(inferredExt) ? inferredExt : 'mp4';
        const outName = buildSafeDownloadFilename(requestedName, outExt, 'kinich-video');
        res.setHeader('Content-Type', contentType.startsWith('video/') ? contentType : 'video/mp4');
        res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
        return res.send(buffer);
      }

      if (format === 'image') {
        const outExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'].includes(inferredExt)
          ? inferredExt
          : 'jpg';
        const outName = buildSafeDownloadFilename(requestedName, outExt, 'kinich-image');
        res.setHeader(
          'Content-Type',
          contentType.startsWith('image/') && !contentType.includes('svg')
            ? contentType
            : 'application/octet-stream'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
        return res.send(buffer);
      }

      // Generic file download (PDF, ZIP, DOCX, CSV, JSON, TXT, etc.)
      const urlBaseName = path.basename(finalUrl.pathname || '') || requestedName || 'download';
      const outName = buildSafeDownloadFilename(requestedName || urlBaseName, inferredExt, 'kinich-file');
      const safeContentType =
        contentType.toLowerCase().includes('text/html') || contentType.toLowerCase().includes('svg')
          ? 'application/octet-stream'
          : contentType || 'application/octet-stream';
      res.setHeader('Content-Type', safeContentType);
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      return res.send(buffer);
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Download failed.',
      });
    } finally {
      if (tmpDir) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });

  return router;
}
