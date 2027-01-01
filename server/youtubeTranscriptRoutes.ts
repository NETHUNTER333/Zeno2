import { Router, type Request, type Response } from 'express';
import {
  fetchMonidYouTubeTranscript,
  type FetchMonidTranscriptOptions,
  type NormalizedTranscriptSegment,
} from './monidYouTubeTranscript';

export interface FallbackTranscriptResult {
  title?: string;
  author?: string;
  thumbnail?: string;
  durationSec?: number;
  provider: string;
  captionLanguage?: string;
  segments: NormalizedTranscriptSegment[];
}

export interface YouTubeTranscriptRouterDeps {
  extractYouTubeId: (input: string) => string | null | undefined;
  fetchOptions?: FetchMonidTranscriptOptions;
  fallbackTranscriptExtractor?: (
    videoId: string,
    preferredLang: string
  ) => Promise<FallbackTranscriptResult | null>;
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
  // with optional server-provided multi-tier fallback when Monid is unset or returns no captions.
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
        fetchMonidYouTubeTranscript(videoId, preferredLang, {
          timeoutMs: 8500,
          pollIntervalMs: 700,
          maxPollAttempts: 6,
          ...deps.fetchOptions,
        }),
        fetchYouTubeOEmbedMetadata(videoId),
      ]);

      if (monidResult.ok) {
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
      }

      // If a fallback extractor is provided, try real caption / ASR fallbacks before failing
      if (deps.fallbackTranscriptExtractor) {
        try {
          const fallback = await deps.fallbackTranscriptExtractor(videoId, preferredLang);
          if (fallback && Array.isArray(fallback.segments) && fallback.segments.length > 0) {
            const fullText = fallback.segments
              .map((s) => String(s.text || '').trim())
              .filter(Boolean)
              .join(' ');
            const wordCount = fullText ? fullText.split(/\s+/).length : 0;
            const lastSeg = fallback.segments[fallback.segments.length - 1];
            const computedDuration = Math.ceil(
              (lastSeg?.start_s || 0) + (lastSeg?.duration_s || 5)
            );
            return res.status(200).json({
              success: true,
              provider: fallback.provider || 'fallback',
              videoId,
              title: fallback.title || oembedMeta.title || `YouTube Video (${videoId})`,
              author: fallback.author || oembedMeta.author || 'YouTube Creator',
              thumbnail:
                fallback.thumbnail ||
                oembedMeta.thumbnail ||
                `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
              durationSec: fallback.durationSec || computedDuration,
              captionLanguage: fallback.captionLanguage || preferredLang,
              wordCount,
              segmentCount: fallback.segments.length,
              fullText,
              transcript: fullText,
              segments: fallback.segments,
            });
          }
        } catch (fallbackErr: any) {
          console.warn(
            `[API /api/youtube/transcript] Fallback extractor failed for ${videoId}:`,
            fallbackErr?.message || fallbackErr
          );
        }
      }

      const status = monidResult.reason === 'missing_key' ? 503 : monidResult.statusCode || 502;
      const errorMessage = deps.fallbackTranscriptExtractor
        ? monidResult.reason === 'missing_key'
          ? 'Could not fetch captions automatically because YouTube blocked direct server access and MONID_API_KEY is not set as a server environment variable. Set MONID_API_KEY on your deployment host, or paste the transcript below.'
          : monidResult.message
        : monidResult.message;

      console.warn(
        `[API /api/youtube/transcript] ${status} Monid (${monidResult.reason}) for videoId:`,
        videoId,
        monidResult.message
      );
      return res.status(status).json({
        success: false,
        provider: 'monid',
        reason: monidResult.reason,
        fallbackAttempted: Boolean(deps.fallbackTranscriptExtractor),
        error: errorMessage,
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
