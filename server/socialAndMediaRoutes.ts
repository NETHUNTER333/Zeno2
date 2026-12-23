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
    if (v?.url && validateSafePublicHttpUrl(v.url)) {
      media.push({
        type: v.type === 'gif' ? 'gif' : 'video',
        url: v.url,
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

async function downloadToBufferCapped(url: URL, maxBytes = MAX_MEDIA_BYTES): Promise<{ buffer: Buffer; contentType: string }> {
  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Kinich/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`Upstream returned HTTP ${res.status}`);
  const finalUrl = validateSafePublicHttpUrl(res.url || url.toString());
  if (!finalUrl) throw new Error('Redirect target blocked.');
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > maxBytes) throw new Error('Media file exceeds 100 MB limit.');
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Empty media stream.');
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Media file exceeds 100 MB limit.');
    }
    chunks.push(value);
  }
  return {
    buffer: Buffer.concat(chunks, total),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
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

  // POST /api/media/pull — Stream real MP4 or ffmpeg-transcoded MP3 from allowlisted/safe public media URLs
  router.post('/api/media/pull', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url || '').trim();
    const rawMediaUrl = String(req.body?.mediaUrl || '').trim();
    const format: 'mp4' | 'mp3' = String(req.body?.format || 'mp4').toLowerCase() === 'mp3' ? 'mp3' : 'mp4';

    const safe = validateSafePublicHttpUrl(rawUrl || rawMediaUrl);
    if (!safe) {
      return res.status(400).json({ ok: false, error: 'Enter a valid public https:// or http:// URL.' });
    }

    let resolvedMediaUrl: URL | null = null;
    const xParsed = rawUrl ? parseXStatusUrl(rawUrl) : null;
    if (xParsed) {
      const post = await resolveXPost(xParsed.handle, xParsed.id, rawUrl, fetchImpl);
      const video = post?.media.find((m) => m.type === 'video' || m.type === 'gif');
      if (video) {
        resolvedMediaUrl = validateSafePublicHttpUrl(video.url);
      }
    }

    if (!resolvedMediaUrl && rawMediaUrl) {
      const safeDirect = validateSafePublicHttpUrl(rawMediaUrl);
      if (
        safeDirect &&
        (/\.(mp4|webm|mov|m4v|mp3|m4a|wav)(\?|$)/i.test(safeDirect.pathname) ||
          /video\.twimg\.com|v\.redd\.it|pbs\.twimg\.com/i.test(safeDirect.hostname))
      ) {
        resolvedMediaUrl = safeDirect;
      }
    }

    if (!resolvedMediaUrl && parseYouTubeId(rawUrl)) {
      return res.status(422).json({
        ok: false,
        error: 'Direct YouTube MP4/MP3 extraction is unavailable without yt-dlp. Use an X video post URL or a direct .mp4/.mp3/.webm link.',
      });
    } else if (!resolvedMediaUrl && isDirectMediaPath(safe.pathname).isDirect) {
      resolvedMediaUrl = safe;
    }

    if (!resolvedMediaUrl) {
      return res.status(400).json({
        ok: false,
        error: 'Paste an X video post URL or a direct .mp4, .webm, .mp3, .m4a, or .wav URL.',
      });
    }

    let tmpDir: string | null = null;
    try {
      const { buffer, contentType } = await downloadToBufferCapped(resolvedMediaUrl);
      const extInfo = isDirectMediaPath(resolvedMediaUrl.pathname);

      if (format === 'mp4' && (extInfo.ext === 'mp4' || contentType.includes('mp4'))) {
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Disposition', 'attachment; filename="kinich-pull.mp4"');
        return res.send(buffer);
      }
      if (format === 'mp3' && (extInfo.ext === 'mp3' || contentType.includes('mpeg'))) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Disposition', 'attachment; filename="kinich-pull.mp3"');
        return res.send(buffer);
      }

      if (format === 'mp3') {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kinich-pull-'));
        const inPath = path.join(tmpDir, `input.${extInfo.ext || 'mp4'}`);
        const outPath = path.join(tmpDir, 'output.mp3');
        await fs.writeFile(inPath, buffer);
        await runFfmpegToMp3(inPath, outPath);
        const outBuf = await fs.readFile(outPath);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Disposition', 'attachment; filename="kinich-pull.mp3"');
        return res.send(outBuf);
      }

      res.setHeader('Content-Type', contentType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="kinich-pull.${extInfo.ext || 'mp4'}"`);
      return res.send(buffer);
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Media pull failed.',
      });
    } finally {
      if (tmpDir) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });

  return router;
}
