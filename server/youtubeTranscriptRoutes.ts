import { Router, type Request, type Response } from 'express';
import {
  fetchMonidYouTubeTranscript,
  type FetchMonidTranscriptOptions,
} from './monidYouTubeTranscript';

export interface YouTubeTranscriptRouterDeps {
  extractYouTubeId: (input: string) => string | null | undefined;
  fetchOptions?: FetchMonidTranscriptOptions;
}

async function fetchYouTubeOEmbedMetadata(
  videoId: string
): Promise<{ title?: string; author?: string; thumbnail?: string }> {
  try {
    const oRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`
      )}&format=json`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!oRes.ok) return {};
    const oData: any = await oRes.json();
    return {
      title: typeof oData?.title === 'string' && oData.title.trim() ? oData.title.trim() : undefined,
      author:
        typeof oData?.author_name === 'string' && oData.author_name.trim()
          ? oData.author_name.trim()
          : undefined,
      thumbnail:
        typeof oData?.thumbnail_url === 'string' && oData.thumbnail_url.trim()
          ? oData.thumbnail_url.trim()
          : undefined,
    };
  } catch {
    return {};
  }
}

export function createYouTubeTranscriptRouter(deps: YouTubeTranscriptRouterDeps): Router {
  const router = Router();

  // POST /api/youtube/transcript — Monid API is the real default primary transcript provider
  router.post('/api/youtube/transcript', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const rawVideoId = String(req.body?.videoId || '').trim();
      const preferredLang = String(req.body?.lang || 'en').trim() || 'en';

      const videoId =
        deps.extractYouTubeId(rawVideoId) ||
        deps.extractYouTubeId(rawUrl) ||
        (/^[a-zA-Z0-9_-]{11}$/.test(rawVideoId) ? rawVideoId : '') ||
        (/^[a-zA-Z0-9_-]{11}$/.test(rawUrl) ? rawUrl : '');

      if (!videoId) {
        const errResponse = {
          success: false,
          error: 'Invalid YouTube URL or video ID. Please check the URL and try again.',
        };
        console.warn(
          '[API /api/youtube/transcript] 422 Invalid YouTube URL/ID:',
          JSON.stringify(errResponse)
        );
        return res.status(422).json(errResponse);
      }

      const [monidResult, oembedMeta] = await Promise.all([
        fetchMonidYouTubeTranscript(videoId, preferredLang, deps.fetchOptions),
        fetchYouTubeOEmbedMetadata(videoId),
      ]);

      if (!monidResult.ok) {
        const status = monidResult.reason === 'missing_key' ? 503 : monidResult.statusCode || 502;
        console.warn(
          `[API /api/youtube/transcript] ${status} Monid (${monidResult.reason}) for videoId:`,
          videoId,
          monidResult.message
        );
        return res.status(status).json({
          success: false,
          provider: 'monid',
          reason: monidResult.reason,
          error: monidResult.message,
        });
      }

      return res.status(200).json({
        success: true,
        provider: 'monid',
        runId: monidResult.runId,
        videoId: monidResult.videoId,
        title: monidResult.title || oembedMeta.title || `YouTube Video (${videoId})`,
        author: monidResult.author || oembedMeta.author || 'YouTube Creator',
        thumbnail:
          monidResult.thumbnail ||
          oembedMeta.thumbnail ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        durationSec: monidResult.durationSec,
        captionLanguage: monidResult.captionLanguage || preferredLang,
        wordCount: monidResult.wordCount,
        segmentCount: monidResult.segmentCount,
        fullText: monidResult.fullText,
        transcript: monidResult.fullText,
        segments: monidResult.segments,
      });
    } catch (err: any) {
      console.error('[API /api/youtube/transcript] Error:', err);
      return res.status(502).json({
        success: false,
        provider: 'monid',
        error: err?.message || 'Failed to extract YouTube transcript via Monid API.',
      });
    }
  });

  return router;
}
