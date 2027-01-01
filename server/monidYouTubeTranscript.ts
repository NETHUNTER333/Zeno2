import { getMonidApiKey } from './config';

export interface NormalizedTranscriptSegment {
  start_s: number;
  duration_s: number;
  text: string;
}

export interface MonidTranscriptSuccess {
  ok: true;
  provider: 'monid';
  runId?: string;
  videoId: string;
  title?: string;
  author?: string;
  thumbnail: string;
  durationSec: number;
  captionLanguage?: string;
  wordCount: number;
  segmentCount: number;
  fullText: string;
  segments: NormalizedTranscriptSegment[];
}

export interface MonidTranscriptFailure {
  ok: false;
  provider: 'monid';
  reason: 'missing_key' | 'invalid_video_id' | 'http_error' | 'blocked' | 'failed' | 'timeout' | 'empty';
  statusCode?: number;
  runId?: string;
  message: string;
}

export type MonidTranscriptResult = MonidTranscriptSuccess | MonidTranscriptFailure;

export interface FetchMonidTranscriptOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_MONID_BASE_URL = 'https://api.monid.ai';
const DEFAULT_PROVIDER = 'sft';
const DEFAULT_ENDPOINT = '/free/youtube/transcript';

function toSeconds(value: unknown, assumeMs = false): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return assumeMs ? num / 1000 : num;
}

function normalizeMonidSegment(raw: any, index: number, prevEnd: number): NormalizedTranscriptSegment | null {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text ?? raw.content ?? raw.line ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const hasOffsetMs = raw.offset !== undefined && raw.start === undefined && raw.start_s === undefined;
  const rawStart =
    raw.start_s ?? raw.start ?? raw.startTime ?? raw.start_time ?? raw.offset ?? raw.timestamp ?? prevEnd;
  const rawDur =
    raw.duration_s ?? raw.duration ?? raw.dur ?? raw.durationSec ?? raw.duration_sec ?? 4;

  // Detect millisecond timestamps when offset/start is large relative to small videos or explicit offset field
  const startIsMs =
    hasOffsetMs ||
    raw.offsetMs !== undefined ||
    raw.startMs !== undefined ||
    (typeof raw.start === 'number' && raw.start > 100000);
  const durIsMs = hasOffsetMs || raw.durationMs !== undefined || (typeof raw.duration === 'number' && raw.duration > 10000);

  const start_s = Math.max(0, Number(toSeconds(raw.startMs ?? raw.offsetMs ?? rawStart, startIsMs).toFixed(3)));
  const duration_s = Math.max(0.5, Number(toSeconds(raw.durationMs ?? rawDur, durIsMs).toFixed(3)));

  if (!Number.isFinite(start_s) || index < 0) return null;
  return { start_s, duration_s, text };
}

function buildSegmentsFromFullText(fullText: string): NormalizedTranscriptSegment[] {
  const clean = fullText.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && (current + ' ' + sentence).length > 180) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  let cursor = 0;
  return chunks.map((text) => {
    const words = text.split(/\s+/).filter(Boolean).length;
    const duration_s = Math.max(2, Number((words / 2.6).toFixed(2)));
    const seg: NormalizedTranscriptSegment = {
      start_s: Number(cursor.toFixed(2)),
      duration_s,
      text,
    };
    cursor += duration_s;
    return seg;
  });
}

function unwrapMonidPayload(raw: any): any {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.output && typeof raw.output === 'object') return raw.output;
  if (raw.result && typeof raw.result === 'object') return raw.result;
  if (raw.data && typeof raw.data === 'object') return raw.data;
  return raw;
}

function extractSegmentsFromPayload(payload: any): {
  segments: NormalizedTranscriptSegment[];
  fullText: string;
} {
  if (!payload || typeof payload !== 'object') {
    return { segments: [], fullText: '' };
  }

  const rawList = Array.isArray(payload.segments)
    ? payload.segments
    : Array.isArray(payload.transcript)
    ? payload.transcript
    : Array.isArray(payload.captions)
    ? payload.captions
    : Array.isArray(payload.items)
    ? payload.items
    : [];

  let prevEnd = 0;
  const segments: NormalizedTranscriptSegment[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const seg = normalizeMonidSegment(rawList[i], i, prevEnd);
    if (seg) {
      segments.push(seg);
      prevEnd = seg.start_s + seg.duration_s;
    }
  }

  const rawFullText = String(
    payload.fullText ??
      payload.full_text ??
      (typeof payload.transcript === 'string' && payload.transcript.trim() ? payload.transcript : undefined) ??
      payload.text ??
      ''
  ).trim();

  if (segments.length === 0 && rawFullText) {
    return {
      segments: buildSegmentsFromFullText(rawFullText),
      fullText: rawFullText,
    };
  }

  const fullText = rawFullText || segments.map((s) => s.text).join(' ');
  return { segments, fullText };
}

function buildSuccessResult(
  videoId: string,
  payload: any,
  runId?: string
): MonidTranscriptSuccess | null {
  const { segments, fullText } = extractSegmentsFromPayload(payload);
  if (segments.length === 0) return null;

  const lastSeg = segments[segments.length - 1];
  const computedDuration = Math.ceil(lastSeg.start_s + (lastSeg.duration_s || 4));
  const durationSec = Number(payload?.durationSec ?? payload?.duration_sec ?? payload?.duration ?? 0) || computedDuration;
  const wordCount =
    Number(payload?.wordCount ?? payload?.word_count ?? 0) ||
    fullText.split(/\s+/).filter(Boolean).length;
  const segmentCount = Number(payload?.segmentCount ?? payload?.segment_count ?? 0) || segments.length;

  return {
    ok: true,
    provider: 'monid',
    runId,
    videoId: String(payload?.videoId ?? payload?.video_id ?? videoId),
    title: typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : undefined,
    author:
      typeof (payload?.author ?? payload?.channel ?? payload?.channelName) === 'string' &&
      String(payload?.author ?? payload?.channel ?? payload?.channelName).trim()
        ? String(payload?.author ?? payload?.channel ?? payload?.channelName).trim()
        : undefined,
    thumbnail:
      typeof payload?.thumbnail === 'string' && payload.thumbnail.trim()
        ? payload.thumbnail.trim()
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSec,
    captionLanguage:
      typeof (payload?.captionLanguage ?? payload?.caption_language ?? payload?.language ?? payload?.lang) === 'string'
        ? String(payload?.captionLanguage ?? payload?.caption_language ?? payload?.language ?? payload?.lang)
        : undefined,
    wordCount,
    segmentCount,
    fullText,
    segments,
  };
}

function isPendingStatus(status: string): boolean {
  const s = status.toUpperCase();
  return s === 'RUNNING' || s === 'PENDING' || s === 'QUEUED' || s === 'PROCESSING' || s === 'IN_PROGRESS';
}

export function isMonidTranscriptConfigured(): boolean {
  return Boolean(getMonidApiKey());
}

/**
 * Fetches YouTube video transcripts directly from the Monid API platform
 * (`POST https://api.monid.ai/v1/run` with `provider: 'sft'` and `endpoint: '/free/youtube/transcript'`).
 * Supports both synchronous (200) responses and asynchronous (202) run polling (`GET /v1/runs/{runId}`).
 */
export async function fetchMonidYouTubeTranscript(
  videoId: string,
  preferredLang = 'en',
  options: FetchMonidTranscriptOptions = {}
): Promise<MonidTranscriptResult> {
  const cleanVideoId = String(videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(cleanVideoId)) {
    return {
      ok: false,
      provider: 'monid',
      reason: 'invalid_video_id',
      statusCode: 422,
      message: 'Invalid 11-character YouTube video ID.',
    };
  }

  const apiKey = (options.apiKey ?? getMonidApiKey()).trim();
  if (!apiKey) {
    return {
      ok: false,
      provider: 'monid',
      reason: 'missing_key',
      statusCode: 503,
      message: 'MONID_API_KEY is not configured on the server. Set it as a server environment variable on your deployment host to enable Monid YouTube transcripts.',
    };
  }

  const baseUrl = (options.baseUrl ?? process.env.MONID_API_BASE_URL ?? DEFAULT_MONID_BASE_URL).replace(/\/$/, '');
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 20000);
  const pollIntervalMs = Math.max(50, options.pollIntervalMs ?? 1200);
  const maxPollAttempts = Math.max(1, options.maxPollAttempts ?? 15);
  const fetchFn = options.fetchImpl ?? fetch;
  const deadline = Date.now() + timeoutMs;

  const getRemainingMs = () => deadline - Date.now();
  const youtubeUrl = `https://www.youtube.com/watch?v=${cleanVideoId}`;

  try {
    const startRes = await fetchFn(`${baseUrl}/v1/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        provider: DEFAULT_PROVIDER,
        endpoint: DEFAULT_ENDPOINT,
        input: {
          video: youtubeUrl,
        },
      }),
      signal: AbortSignal.timeout(Math.max(500, getRemainingMs())),
    });

    if (!startRes.ok) {
      const errText = await startRes.text().catch(() => '');
      return {
        ok: false,
        provider: 'monid',
        reason: 'http_error',
        statusCode: startRes.status,
        message: `Monid API returned HTTP ${startRes.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
      };
    }

    const startData: any = await startRes.json().catch(() => null);
    if (!startData || typeof startData !== 'object') {
      return {
        ok: false,
        provider: 'monid',
        reason: 'empty',
        statusCode: 502,
        message: 'Monid API returned an empty or non-JSON response.',
      };
    }

    const runId = String(startData.runId ?? startData.run_id ?? startData.id ?? '').trim() || undefined;
    const status = String(startData.status ?? '').toUpperCase();

    if (status === 'BLOCKED') {
      return {
        ok: false,
        provider: 'monid',
        reason: 'blocked',
        statusCode: 502,
        runId,
        message: String(startData.error ?? startData.message ?? 'Monid request was blocked by upstream policy.'),
      };
    }
    if (status === 'FAILED' || status === 'ERROR' || status === 'CANCELLED') {
      return {
        ok: false,
        provider: 'monid',
        reason: 'failed',
        statusCode: 502,
        runId,
        message: String(startData.error ?? startData.message ?? 'Monid transcript run failed.'),
      };
    }

    // Fast path: synchronous 200 response or already completed run payload
    const immediatePayload = unwrapMonidPayload(startData);
    const immediateResult = buildSuccessResult(cleanVideoId, immediatePayload, runId);
    if (immediateResult) {
      return immediateResult;
    }

    // Async path: 202 Accepted or pending run status — poll GET /v1/runs/{runId}
    if (runId && (startRes.status === 202 || isPendingStatus(status))) {
      for (let attempt = 0; attempt < maxPollAttempts; attempt++) {
        const sleepBudget = getRemainingMs();
        if (sleepBudget <= 150) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, sleepBudget - 100)));

        const pollBudget = getRemainingMs();
        if (pollBudget <= 200) {
          break;
        }

        const pollRes = await fetchFn(`${baseUrl}/v1/runs/${encodeURIComponent(runId)}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(Math.min(pollBudget, 5000)),
        });

        if (!pollRes.ok) {
          if (pollRes.status >= 400 && pollRes.status < 500 && pollRes.status !== 429) {
            const pollErr = await pollRes.text().catch(() => '');
            return {
              ok: false,
              provider: 'monid',
              reason: 'http_error',
              statusCode: pollRes.status,
              runId,
              message: `Monid poll returned HTTP ${pollRes.status}${pollErr ? `: ${pollErr.slice(0, 160)}` : ''}`,
            };
          }
          continue;
        }

        const pollData: any = await pollRes.json().catch(() => null);
        const pollStatus = String(pollData?.status ?? '').toUpperCase();

        if (pollStatus === 'BLOCKED') {
          return {
            ok: false,
            provider: 'monid',
            reason: 'blocked',
            statusCode: 502,
            runId,
            message: String(pollData?.error ?? pollData?.message ?? 'Monid transcript run was blocked.'),
          };
        }
        if (pollStatus === 'FAILED' || pollStatus === 'ERROR' || pollStatus === 'CANCELLED') {
          return {
            ok: false,
            provider: 'monid',
            reason: 'failed',
            statusCode: 502,
            runId,
            message: String(pollData?.error ?? pollData?.message ?? 'Monid transcript run failed.'),
          };
        }

        if (pollStatus === 'COMPLETED' || pollStatus === 'SUCCEEDED' || pollStatus === 'DONE' || !isPendingStatus(pollStatus)) {
          const pollPayload = unwrapMonidPayload(pollData);
          const success = buildSuccessResult(cleanVideoId, pollPayload, runId);
          if (success) return success;
          return {
            ok: false,
            provider: 'monid',
            reason: 'empty',
            statusCode: 502,
            runId,
            message: 'Monid transcript run completed with no transcript segments.',
          };
        }
      }

      return {
        ok: false,
        provider: 'monid',
        reason: 'timeout',
        statusCode: 504,
        runId,
        message: 'Monid transcript run timed out while polling.',
      };
    }

    return {
      ok: false,
      provider: 'monid',
      reason: 'empty',
      statusCode: 502,
      runId,
      message: 'Monid API returned no transcript segments for this video.',
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || err?.name === 'TimeoutError';
    return {
      ok: false,
      provider: 'monid',
      reason: isAbort ? 'timeout' : 'http_error',
      statusCode: isAbort ? 504 : 502,
      message: err?.message || 'Failed to reach Monid YouTube transcript API.',
    };
  }
}
