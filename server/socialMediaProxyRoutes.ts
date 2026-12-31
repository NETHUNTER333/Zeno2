import type express from 'express';
import { Readable } from 'stream';

export interface SocialMediaProxyRoutesDeps {
  fetchRealXPostCommentsViaTreg: (tweetId: string, maxReplies?: number) => Promise<any[]>;
  fetchRealXPostByStatusId: (handle: string, tweetId: string) => Promise<any | null>;
  fetchRealXHandlePostsViaTreg: (handle: string, maxPosts?: number) => Promise<{ posts: any[]; profile: any | null }>;
  isAdultUrlOrDomain: (url: string) => boolean;
  isAdultQueryOrText: (text: string) => boolean;
  resolveVideoFromWebpage: (url: string, timeoutMs?: number) => Promise<{ videoUrl: string; embedUrl: string }>;
  callTregEndpoint: (endpointId: string, payload: any, method?: string) => Promise<any>;
  validateSafePublicUrl: (url: string) => { valid: boolean; reason?: string };
}

export function registerSocialMediaProxyRoutes(
  app: express.Express,
  deps: SocialMediaProxyRoutesDeps
): void {
  const {
    fetchRealXPostCommentsViaTreg,
    fetchRealXPostByStatusId,
    fetchRealXHandlePostsViaTreg,
    isAdultUrlOrDomain,
    isAdultQueryOrText,
    resolveVideoFromWebpage,
    callTregEndpoint,
    validateSafePublicUrl,
  } = deps;

  // On-demand endpoint to load real thread replies for any tweet ID
  app.get('/api/social/post-comments', async (req, res) => {
    try {
      const tweetId = String(req.query.tweetId || '').trim();
      if (!tweetId) {
        return res.status(400).json({ success: false, error: 'tweetId is required' });
      }
      const comments = await fetchRealXPostCommentsViaTreg(tweetId, 8);
      return res.json({ success: true, comments });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message, comments: [] });
    }
  });

  // On-demand endpoint to resolve real metrics & replies for an X post or profile URL in the citation popup
  app.get('/api/social/resolve', async (req, res) => {
    try {
      const url = String(req.query.url || '').trim();
      if (!url) {
        return res.status(400).json({ success: false, error: 'url is required' });
      }

      const statusMatch =
        url.match(/(?:x\.com|twitter\.com)\/([^/]+)\/status\/(\d+)/i) ||
        url.match(/(?:x\.com|twitter\.com)\/i\/web\/status\/(\d+)/i);

      if (statusMatch) {
        const handle = statusMatch[2] ? statusMatch[1] : 'i';
        const tweetId = statusMatch[2] || statusMatch[1];
        let [post, comments] = await Promise.all([
          fetchRealXPostByStatusId(handle, tweetId),
          fetchRealXPostCommentsViaTreg(tweetId, 4),
        ]);

        if (!post && handle && handle.toLowerCase() !== 'i') {
          const { posts } = await fetchRealXHandlePostsViaTreg(handle, 20);
          post = posts.find((p) => String(p.id) === String(tweetId)) || null;
        }

        if (post) {
          return res.json({
            success: true,
            socialMeta: {
              platform: 'x',
              postId: post.id,
              authorName: post.authorName,
              authorUsername: post.authorUsername,
              authorImage: post.authorImage,
              authorVerified: post.authorVerified,
              authorFollowers: post.authorFollowers,
              text: post.text,
              likeCount: post.likeCount,
              retweetCount: post.retweetCount,
              replyCount: post.replyCount,
              viewCount: post.viewCount,
              bookmarkCount: post.bookmarkCount,
              quoteCount: post.quoteCount,
              createdUtc: post.createdUtc,
              media: post.media,
              thread: comments.length > 0 ? comments : post.thread,
            },
          });
        }
        return res.json({ success: false });
      }

      const profileMatch = url.match(/(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]{1,30})(?:\/|$|\?)/i);
      if (profileMatch && !['i', 'home', 'explore', 'search', 'hashtag', 'intent', 'share', 'status'].includes(profileMatch[1].toLowerCase())) {
        const handle = profileMatch[1];
        const { posts, profile } = await fetchRealXHandlePostsViaTreg(handle, 2);
        const topPost = posts[0];
        if (topPost || profile) {
          return res.json({
            success: true,
            socialMeta: {
              platform: 'x',
              postId: topPost?.id,
              authorName: topPost?.authorName || profile?.name || handle,
              authorUsername: topPost?.authorUsername || profile?.username || handle,
              authorImage: topPost?.authorImage || profile?.avatarUrl,
              authorVerified: Boolean(topPost?.authorVerified ?? profile?.verified),
              authorFollowers: topPost?.authorFollowers ?? profile?.followers,
              text: topPost?.text || profile?.description || '',
              likeCount: topPost?.likeCount,
              retweetCount: topPost?.retweetCount,
              replyCount: topPost?.replyCount,
              viewCount: topPost?.viewCount,
              bookmarkCount: topPost?.bookmarkCount,
              createdUtc: topPost?.createdUtc,
              media: topPost?.media,
              thread: topPost?.thread,
            },
          });
        }
      }

      return res.json({ success: false });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Resolve playable video stream and embed URL on-demand for any internet video link
  app.get('/api/media/resolve-video', async (req, res) => {
    try {
      const url = (req.query.url as string) || '';
      const title = (req.query.title as string) || '';
      if (!url && !title) {
        return res.status(400).json({ error: 'url or title is required' });
      }
      if (isAdultUrlOrDomain(url) || isAdultQueryOrText(title) || isAdultQueryOrText(url)) {
        return res.status(403).json({
          success: false,
          error: 'Adult and NSFW video sources are blocked per Acceptable Use Policy',
          blocked: true,
        });
      }

      let { videoUrl, embedUrl } = await resolveVideoFromWebpage(url, 4000);

      if (!videoUrl && title) {
        try {
          const vData = await callTregEndpoint('serper.google.serp.videos', { q: title });
          const vList = vData?.output?.videos || vData?.videos || [];
          const matchWithStream = vList.find((v: any) => v.videoUrl);
          if (matchWithStream?.videoUrl) {
            videoUrl = matchWithStream.videoUrl;
          }
        } catch {}
      }

      const proxyStreamUrl = videoUrl
        ? `/api/media/stream?url=${encodeURIComponent(videoUrl)}`
        : '';
      const proxyEmbedUrl = url
        ? `/api/media/embed-proxy?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`
        : '';

      return res.json({
        success: true,
        videoUrl,
        embedUrl: embedUrl || proxyEmbedUrl,
        proxyStreamUrl,
        proxyEmbedUrl,
      });
    } catch (err: any) {
      return res.json({
        success: false,
        error: err.message,
        videoUrl: '',
        embedUrl: '',
      });
    }
  });

  // Proxy video/audio/image stream with Range & smart Referer headers
  app.get('/api/media/stream', async (req, res) => {
    try {
      const rawTarget = String(req.query.url || '').trim();
      if (!rawTarget) {
        return res.status(400).send('Missing url');
      }
      if (isAdultUrlOrDomain(rawTarget) || isAdultQueryOrText(rawTarget)) {
        return res.status(403).send('Stream blocked: adult media prohibited');
      }
      const initialCheck = validateSafePublicUrl(rawTarget);
      if (!initialCheck.valid) {
        return res.status(400).send(initialCheck.reason || 'Invalid or disallowed stream URL');
      }

      const pickReferer = (u: URL): string => {
        const h = u.hostname.toLowerCase();
        if (h.includes('twimg.com') || h.includes('x.com') || h.includes('twitter.com')) {
          return 'https://x.com/';
        }
        if (h.includes('redd.it') || h.includes('reddit.com')) {
          return 'https://www.reddit.com/';
        }
        if (h.includes('tiktok')) {
          return 'https://www.tiktok.com/';
        }
        return `${u.origin}/`;
      };

      let currentUrl = new URL(rawTarget);
      let upstream: globalThis.Response | null = null;

      for (let hop = 0; hop <= 5; hop++) {
        const reqHeaders: Record<string, string> = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: '*/*',
          Referer: pickReferer(currentUrl),
        };
        if (req.headers.range) {
          reqHeaders['Range'] = String(req.headers.range);
        }

        const candidate = await fetch(currentUrl.toString(), {
          headers: reqHeaders,
          redirect: 'manual',
          signal: AbortSignal.timeout(25_000),
        });

        if (candidate.status >= 300 && candidate.status < 400) {
          const location = candidate.headers.get('location');
          if (!location || hop === 5) {
            return res.status(502).send('Too many redirects');
          }
          const resolvedNext = new URL(location, currentUrl).toString();
          if (!validateSafePublicUrl(resolvedNext).valid || isAdultUrlOrDomain(resolvedNext)) {
            return res.status(403).send('Redirect target blocked');
          }
          currentUrl = new URL(resolvedNext);
          continue;
        }

        upstream = candidate;
        break;
      }

      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        return res.status(upstream?.status || 502).send('Stream unavailable');
      }

      const upstreamCt = (upstream.headers.get('content-type') || '').toLowerCase();
      if (upstreamCt.includes('text/html') || upstreamCt.includes('application/xhtml')) {
        return res.status(415).send('URL did not return a playable media stream');
      }

      res.status(upstream.status);
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      const forwardHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
      for (const h of forwardHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!res.getHeader('content-type') || upstreamCt.includes('octet-stream')) {
        if (/\.webm(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'video/webm');
        else if (/\.mp3(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'audio/mpeg');
        else if (/\.m4a(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'audio/mp4');
        else if (/\.wav(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'audio/wav');
        else if (/\.png(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'image/png');
        else if (/\.jpe?g(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'image/jpeg');
        else if (/\.webp(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'image/webp');
        else if (/\.gif(\?|$)/i.test(currentUrl.pathname)) res.setHeader('content-type', 'image/gif');
        else res.setHeader('content-type', 'video/mp4');
      }
      if (!res.getHeader('accept-ranges')) {
        res.setHeader('accept-ranges', 'bytes');
      }

      if (!upstream.body) {
        return res.end();
      }

      const nodeStream = Readable.fromWeb(upstream.body as any);
      req.on('close', () => {
        try {
          nodeStream.destroy();
        } catch {}
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        return res.status(500).send('Stream proxy error');
      }
      res.end();
    }
  });

  // Universal Embed Proxy: turns any video webpage into an embeddable player without X-Frame-Options blocks
  app.get('/api/media/embed-proxy', async (req, res) => {
    try {
      const targetUrl = (req.query.url as string) || '';
      const title = (req.query.title as string) || 'Video';
      if (!targetUrl) {
        return res.status(400).send('Missing url');
      }
      if (isAdultUrlOrDomain(targetUrl) || isAdultQueryOrText(targetUrl) || isAdultQueryOrText(title)) {
        return res.status(403).send('Embed blocked: adult media prohibited');
      }
      if (!validateSafePublicUrl(targetUrl).valid) {
        return res.status(400).send('Invalid or disallowed embed URL');
      }

      const { videoUrl, embedUrl } = await resolveVideoFromWebpage(targetUrl, 3500);

      if (videoUrl) {
        const proxied = `/api/media/stream?url=${encodeURIComponent(videoUrl)}`;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    video { width: 100%; height: 100%; object-fit: contain; background: #000; }
  </style>
</head>
<body>
  <video src="${videoUrl}" controls autoplay playsinline onerror="if(this.src!=='${proxied}')this.src='${proxied}'"></video>
</body>
</html>`);
      }

      if (embedUrl && !embedUrl.startsWith('/api/media/embed-proxy')) {
        return res.redirect(embedUrl);
      }

      const pageRes = await fetch(targetUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      if (pageRes.ok) {
        let html = await pageRes.text();
        const baseOrigin = new URL(targetUrl).origin + '/';
        html = html.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '');
        html = html.replace(/<meta[^>]+http-equiv=["']X-Frame-Options["'][^>]*>/gi, '');
        if (/<head[^>]*>/i.test(html)) {
          html = html.replace(/<head[^>]*>/i, (m) => `${m}<base href="${baseOrigin}" />`);
        } else {
          html = `<head><base href="${baseOrigin}" /></head>` + html;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(html);
      }

      res.status(404).send(`Unable to embed ${title}`);
    } catch {
      res.status(500).send('Embed proxy error');
    }
  });

  // Direct Media Download Proxy for Fetched Images & Videos
  app.get('/api/media/download', async (req, res) => {
    try {
      const rawTargetUrl = (req.query.url as string) || '';
      const fallbackUrl = (req.query.fallback as string) || '';
      const title = (req.query.title as string) || 'media';
      if (
        isAdultUrlOrDomain(rawTargetUrl) ||
        isAdultUrlOrDomain(fallbackUrl) ||
        isAdultQueryOrText(rawTargetUrl) ||
        isAdultQueryOrText(title)
      ) {
        return res.status(403).send('Download blocked: adult media prohibited');
      }
      const mediaType = ((req.query.type as string) || 'image') === 'video' ? 'video' : 'image';

      const safeName =
        title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || (mediaType === 'video' ? 'video' : 'image');

      const fetchVerifiedBinary = async (
        u: string,
        expectedType: 'video' | 'image'
      ): Promise<{ buffer: Buffer; contentType: string } | null> => {
        if (!u || !u.startsWith('http') || !validateSafePublicUrl(u).valid) return null;
        try {
          let referer = '';
          try {
            referer = new URL(u).origin + '/';
          } catch {}
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const resp = await fetch(u, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                Accept: expectedType === 'video' ? 'video/mp4,video/*;q=0.9,*/*;q=0.5' : 'image/*,*/*;q=0.8',
                ...(referer ? { Referer: referer } : {}),
              },
              signal: controller.signal,
            });
            if (!resp.ok) return null;

            const contentType = (resp.headers.get('content-type') || '').toLowerCase();
            if (
              contentType.includes('text/html') ||
              contentType.includes('application/xhtml') ||
              contentType.includes('application/json') ||
              contentType.includes('text/plain')
            ) {
              return null;
            }
            if (expectedType === 'video' && contentType.startsWith('image/')) {
              return null;
            }

            const arrayBuf = await resp.arrayBuffer();
            const buffer = Buffer.from(arrayBuf);
            if (buffer.length < 512) return null;

            const headText = buffer.subarray(0, 256).toString('utf8').trim().toLowerCase();
            if (
              headText.startsWith('<!doctype') ||
              headText.startsWith('<html') ||
              headText.startsWith('<head') ||
              headText.startsWith('<body') ||
              headText.startsWith('<script') ||
              headText.startsWith('<meta') ||
              headText.startsWith('<?xml') ||
              headText.startsWith('{"error"')
            ) {
              return null;
            }

            if (expectedType === 'video') {
              const isMp4Box = buffer.subarray(4, 8).toString('ascii') === 'ftyp';
              const isWebm =
                buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
              const isOgg = buffer.subarray(0, 4).toString('ascii') === 'OggS';
              const hasVideoMime = contentType.includes('video/');
              if (!isMp4Box && !isWebm && !isOgg && !hasVideoMime) {
                return null;
              }
            }

            return { buffer, contentType };
          } finally {
            clearTimeout(timer);
          }
        } catch {
          return null;
        }
      };

      let result: { buffer: Buffer; contentType: string } | null = null;

      if (mediaType === 'video') {
        const isDirectVideoUrl =
          /\.(mp4|webm|mov)(\?.*)?$/i.test(rawTargetUrl) ||
          rawTargetUrl.includes('encrypted-vtbn') ||
          rawTargetUrl.includes('googlevideo.com') ||
          rawTargetUrl.includes('v.redd.it');

        if (isDirectVideoUrl) {
          result = await fetchVerifiedBinary(rawTargetUrl, 'video');
        }

        if (!result && /tiktok\.com\//i.test(rawTargetUrl)) {
          try {
            const tikTreg = await callTregEndpoint('anyapi.tiktok.video_download', { url: rawTargetUrl });
            const tikMp4 =
              tikTreg?.output?.video_url ||
              tikTreg?.output?.nwm_video_url ||
              tikTreg?.video_url ||
              '';
            if (tikMp4) {
              result = await fetchVerifiedBinary(tikMp4, 'video');
            }
          } catch {}
        }

        if (!result && rawTargetUrl) {
          const resolved = await resolveVideoFromWebpage(rawTargetUrl, 3800);
          if (resolved.videoUrl) {
            result = await fetchVerifiedBinary(resolved.videoUrl, 'video');
          }
        }

        if (!result) {
          const simplifiedQuery = title
            .replace(/[^\w\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 2)
            .slice(0, 5)
            .join(' ');
          const searchQueries = Array.from(
            new Set([title.trim(), simplifiedQuery.trim(), 'science space video'].filter(Boolean))
          );

          for (const q of searchQueries) {
            if (result) break;
            try {
              const vData = await callTregEndpoint('serper.google.serp.videos', { q });
              const vList: any[] = vData?.output?.videos || vData?.videos || [];
              const sortedCandidates = [
                ...vList.filter((v) => v.videoUrl && rawTargetUrl && v.link === rawTargetUrl),
                ...vList.filter((v) => v.videoUrl && (!rawTargetUrl || v.link !== rawTargetUrl)),
              ];
              for (const cand of sortedCandidates.slice(0, 4)) {
                result = await fetchVerifiedBinary(cand.videoUrl, 'video');
                if (result) break;
              }
            } catch {}
          }
        }
      } else {
        result = await fetchVerifiedBinary(rawTargetUrl, 'image');
        if (!result && fallbackUrl) {
          result = await fetchVerifiedBinary(fallbackUrl, 'image');
        }
      }

      if (!result) {
        return res.status(404).json({ error: 'Direct media file unavailable' });
      }

      let ext = mediaType === 'video' ? 'mp4' : 'jpg';
      if (mediaType === 'video') {
        ext = result.contentType.includes('webm') ? 'webm' : 'mp4';
      } else if (result.contentType.includes('png')) {
        ext = 'png';
      } else if (result.contentType.includes('webp')) {
        ext = 'webp';
      } else if (result.contentType.includes('gif')) {
        ext = 'gif';
      }

      const finalMime =
        mediaType === 'video'
          ? ext === 'webm'
            ? 'video/webm'
            : 'video/mp4'
          : result.contentType || 'image/jpeg';

      res.setHeader('Content-Type', finalMime);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${ext}"`);
      res.setHeader('Content-Length', result.buffer.length.toString());
      res.setHeader('Cache-Control', 'no-store');
      return res.send(result.buffer);
    } catch (err: any) {
      console.error('Media download proxy error:', err.message);
      return res.status(500).json({ error: 'Failed to download media' });
    }
  });
}
