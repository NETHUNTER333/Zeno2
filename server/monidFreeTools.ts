import { getMonidApiKey, getMonidBaseUrl as getConfigMonidBaseUrl } from './config';

export type MonidToolCategory = 'youtube' | 'reddit' | 'tiktok' | 'linkedin';

export interface MonidToolInputField {
  key: string;
  label: string;
  type: 'text' | 'url' | 'number' | 'select';
  required: boolean;
  placeholder: string;
  defaultValue?: string | number;
  options?: Array<{ label: string; value: string }>;
}

export interface MonidFreeToolDefinition {
  id: string;
  name: string;
  category: MonidToolCategory;
  provider: 'sft';
  endpoint: string;
  costLabel: '$0.00';
  description: string;
  defaultEnabled: boolean;
  fields: MonidToolInputField[];
}

export interface MonidRunResult {
  ok: boolean;
  toolId?: string;
  provider: 'sft';
  endpoint: string;
  runId?: string;
  statusCode: number;
  durationMs: number;
  data?: unknown;
  reason?: 'missing_key' | 'not_allowlisted' | 'invalid_input' | 'blocked' | 'failed' | 'timeout' | 'http_error';
  error?: string;
}

const DEFAULT_MONID_BASE_URL = 'https://api.monid.ai';

/**
 * Complete catalog of Monid AI free ($0.00/call) SFT social & people data endpoints.
 * All calls go through POST https://api.monid.ai/v1/run with provider: 'sft'.
 */
export const MONID_FREE_TOOLS: ReadonlyArray<MonidFreeToolDefinition> = [
  // YouTube (6)
  {
    id: 'youtube_transcript',
    name: 'YouTube Transcript',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/transcript',
    costLabel: '$0.00',
    description: 'Timed captions and full transcript text for any YouTube video.',
    defaultEnabled: true,
    fields: [
      { key: 'video', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.youtube.com/watch?v=aircAruvnKk' },
    ],
  },
  {
    id: 'youtube_search',
    name: 'YouTube Search',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/search',
    costLabel: '$0.00',
    description: 'Search YouTube videos by keyword with views, length, and URLs.',
    defaultEnabled: true,
    fields: [
      { key: 'query', label: 'Query', type: 'text', required: true, placeholder: 'neural networks explained' },
      { key: 'limit', label: 'Results', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'youtube_video',
    name: 'YouTube Video Details',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/video',
    costLabel: '$0.00',
    description: 'Metadata, views, likes, duration, description, and chapters.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.youtube.com/watch?v=aircAruvnKk' },
    ],
  },
  {
    id: 'youtube_comments',
    name: 'YouTube Comments',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/comments',
    costLabel: '$0.00',
    description: 'Top discussion threads and replies from a YouTube video.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.youtube.com/watch?v=aircAruvnKk' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '20', defaultValue: 20 },
    ],
  },
  {
    id: 'youtube_channel',
    name: 'YouTube Channel Profile',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/channel',
    costLabel: '$0.00',
    description: 'Channel bio, subscriber count, total videos, and verification.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Channel URL', type: 'url', required: true, placeholder: 'https://www.youtube.com/@3blue1brown' },
    ],
  },
  {
    id: 'youtube_channel_videos',
    name: 'YouTube Channel Videos',
    category: 'youtube',
    provider: 'sft',
    endpoint: '/free/youtube/channel-videos',
    costLabel: '$0.00',
    description: 'Latest uploads list for a channel sorted newest first.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Channel URL', type: 'url', required: true, placeholder: 'https://www.youtube.com/@3blue1brown' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },

  // Reddit (5)
  {
    id: 'reddit_search',
    name: 'Reddit Search',
    category: 'reddit',
    provider: 'sft',
    endpoint: '/free/reddit/search',
    costLabel: '$0.00',
    description: 'Search public Reddit posts by keyword across subreddits.',
    defaultEnabled: true,
    fields: [
      { key: 'query', label: 'Query', type: 'text', required: true, placeholder: 'local llm benchmarks' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'reddit_subreddit_posts',
    name: 'Subreddit Posts',
    category: 'reddit',
    provider: 'sft',
    endpoint: '/free/reddit/subreddit-posts',
    costLabel: '$0.00',
    description: 'Fetch top, hot, or new posts from any public subreddit.',
    defaultEnabled: true,
    fields: [
      { key: 'subreddit', label: 'Subreddit', type: 'text', required: true, placeholder: 'MachineLearning' },
      {
        key: 'sort',
        label: 'Sort',
        type: 'select',
        required: false,
        placeholder: 'hot',
        defaultValue: 'hot',
        options: [
          { label: 'Hot', value: 'hot' },
          { label: 'Top', value: 'top' },
          { label: 'New', value: 'new' },
        ],
      },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'reddit_post',
    name: 'Reddit Post',
    category: 'reddit',
    provider: 'sft',
    endpoint: '/free/reddit/post',
    costLabel: '$0.00',
    description: 'Read a single Reddit post with body, score, and metadata.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Post URL', type: 'url', required: true, placeholder: 'https://www.reddit.com/r/MachineLearning/...' },
    ],
  },
  {
    id: 'reddit_comments',
    name: 'Reddit Comments',
    category: 'reddit',
    provider: 'sft',
    endpoint: '/free/reddit/comments',
    costLabel: '$0.00',
    description: 'Retrieve comment trees and replies for a Reddit thread.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Post URL', type: 'url', required: true, placeholder: 'https://www.reddit.com/r/MachineLearning/...' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '20', defaultValue: 20 },
    ],
  },
  {
    id: 'reddit_user',
    name: 'Reddit User Profile',
    category: 'reddit',
    provider: 'sft',
    endpoint: '/free/reddit/user',
    costLabel: '$0.00',
    description: 'Look up karma, account age, and profile summary for a user.',
    defaultEnabled: false,
    fields: [
      { key: 'username', label: 'Username', type: 'text', required: true, placeholder: 'spez' },
    ],
  },

  // TikTok (6)
  {
    id: 'tiktok_search',
    name: 'TikTok Search',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/search',
    costLabel: '$0.00',
    description: 'Search public TikTok videos by keyword with play counts.',
    defaultEnabled: true,
    fields: [
      { key: 'query', label: 'Query', type: 'text', required: true, placeholder: 'physics demo' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'tiktok_profile',
    name: 'TikTok Profile',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/profile',
    costLabel: '$0.00',
    description: 'Profile bio, follower counts, and verification status.',
    defaultEnabled: false,
    fields: [
      { key: 'username', label: 'Username', type: 'text', required: true, placeholder: 'nasa' },
    ],
  },
  {
    id: 'tiktok_videos',
    name: 'TikTok User Videos',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/videos',
    costLabel: '$0.00',
    description: 'Recent public videos uploaded by a TikTok account.',
    defaultEnabled: false,
    fields: [
      { key: 'username', label: 'Username', type: 'text', required: true, placeholder: 'nasa' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'tiktok_video',
    name: 'TikTok Video Details',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/video',
    costLabel: '$0.00',
    description: 'Metrics, caption, music, and metadata for one video URL.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.tiktok.com/@user/video/...' },
    ],
  },
  {
    id: 'tiktok_comments',
    name: 'TikTok Comments',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/comments',
    costLabel: '$0.00',
    description: 'Fetch top comments and likes for a TikTok video.',
    defaultEnabled: false,
    fields: [
      { key: 'url', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.tiktok.com/@user/video/...' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '20', defaultValue: 20 },
    ],
  },
  {
    id: 'tiktok_transcript',
    name: 'TikTok Transcript',
    category: 'tiktok',
    provider: 'sft',
    endpoint: '/free/tiktok/transcript',
    costLabel: '$0.00',
    description: 'Extract spoken audio transcript text from a TikTok video.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Video URL', type: 'url', required: true, placeholder: 'https://www.tiktok.com/@user/video/...' },
    ],
  },

  // LinkedIn (2)
  {
    id: 'linkedin_search',
    name: 'LinkedIn People Search',
    category: 'linkedin',
    provider: 'sft',
    endpoint: '/free/linkedin/search',
    costLabel: '$0.00',
    description: 'Find public profiles by role, company, location, or keyword.',
    defaultEnabled: true,
    fields: [
      { key: 'query', label: 'Query', type: 'text', required: true, placeholder: 'staff frontend engineer San Francisco' },
      { key: 'limit', label: 'Limit', type: 'number', required: false, placeholder: '10', defaultValue: 10 },
    ],
  },
  {
    id: 'linkedin_enrich',
    name: 'LinkedIn Profile Enrich',
    category: 'linkedin',
    provider: 'sft',
    endpoint: '/free/linkedin/enrich',
    costLabel: '$0.00',
    description: 'Read structured experience and education from a profile URL.',
    defaultEnabled: true,
    fields: [
      { key: 'url', label: 'Profile URL', type: 'url', required: true, placeholder: 'https://www.linkedin.com/in/username/' },
    ],
  },
];

const TOOL_BY_ID = new Map<string, MonidFreeToolDefinition>(
  MONID_FREE_TOOLS.map((t) => [t.id, t])
);
const TOOL_BY_ENDPOINT = new Map<string, MonidFreeToolDefinition>(
  MONID_FREE_TOOLS.map((t) => [t.endpoint, t])
);

export function getMonidFreeTool(idOrEndpoint: string): MonidFreeToolDefinition | undefined {
  const key = String(idOrEndpoint || '').trim();
  return TOOL_BY_ID.get(key) || TOOL_BY_ENDPOINT.get(key);
}

export function getDefaultEnabledMonidToolIds(): string[] {
  return MONID_FREE_TOOLS.filter((t) => t.defaultEnabled).map((t) => t.id);
}

export function isMonidConfigured(): boolean {
  return Boolean(getMonidApiKey());
}

function getMonidBaseUrl(override?: string): string {
  const raw = (override ?? getConfigMonidBaseUrl() ?? DEFAULT_MONID_BASE_URL).replace(/\/+$/, '');
  if (/^https?:\/\/(?:www\.)?freeapi\.so$/i.test(raw)) {
    return DEFAULT_MONID_BASE_URL;
  }
  return raw;
}

function sanitizeInputPayload(
  tool: MonidFreeToolDefinition,
  rawInput: Record<string, unknown>
): { ok: true; input: Record<string, unknown> } | { ok: false; error: string } {
  const cleaned: Record<string, unknown> = {};
  for (const field of tool.fields) {
    const rawVal = rawInput[field.key];
    if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
      if (field.required) {
        return { ok: false, error: `Missing required field: ${field.label}` };
      }
      if (field.defaultValue !== undefined) {
        cleaned[field.key] = field.defaultValue;
      }
      continue;
    }
    if (field.type === 'number') {
      const n = Number(rawVal);
      if (!Number.isFinite(n) || n <= 0) {
        return { ok: false, error: `${field.label} must be a positive number` };
      }
      cleaned[field.key] = Math.min(100, Math.floor(n));
    } else if (field.type === 'url') {
      const s = String(rawVal).trim();
      try {
        const parsed = new URL(s);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return { ok: false, error: `${field.label} must start with http:// or https://` };
        }
        cleaned[field.key] = parsed.toString();
      } catch {
        return { ok: false, error: `${field.label} must be a valid URL` };
      }
    } else {
      cleaned[field.key] = String(rawVal).trim().slice(0, 500);
    }
  }
  return { ok: true, input: cleaned };
}

function isPendingStatus(status: string): boolean {
  const s = status.toUpperCase();
  return s === 'RUNNING' || s === 'PENDING' || s === 'QUEUED' || s === 'PROCESSING' || s === 'IN_PROGRESS';
}

export interface RunMonidOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Executes an allowlisted free Monid SFT tool (`provider: 'sft'`, `/free/*` endpoints only).
 * Supports both synchronous 200 and asynchronous 202 polling (`GET /v1/runs/{runId}`).
 */
export async function runMonidFreeTool(
  idOrEndpoint: string,
  rawInput: Record<string, unknown>,
  options: RunMonidOptions = {}
): Promise<MonidRunResult> {
  const startMs = Date.now();
  const tool = getMonidFreeTool(idOrEndpoint);
  if (!tool) {
    return {
      ok: false,
      provider: 'sft',
      endpoint: String(idOrEndpoint || ''),
      statusCode: 403,
      durationMs: Date.now() - startMs,
      reason: 'not_allowlisted',
      error: 'Only allowlisted Monid free (/free/*) tools can be executed via this endpoint.',
    };
  }

  const sanitized = sanitizeInputPayload(tool, rawInput || {});
  if (!sanitized.ok) {
    return {
      ok: false,
      toolId: tool.id,
      provider: 'sft',
      endpoint: tool.endpoint,
      statusCode: 400,
      durationMs: Date.now() - startMs,
      reason: 'invalid_input',
      error: sanitized.error,
    };
  }

  const apiKey = (options.apiKey ?? getMonidApiKey()).trim();
  if (!apiKey) {
    return {
      ok: false,
      toolId: tool.id,
      provider: 'sft',
      endpoint: tool.endpoint,
      statusCode: 503,
      durationMs: Date.now() - startMs,
      reason: 'missing_key',
      error: 'MONID_API_KEY is not configured on the server. Set it as a server environment variable on your deployment host to run live Monid tools.',
    };
  }

  const baseUrl = getMonidBaseUrl(options.baseUrl);
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 20_000);
  const pollIntervalMs = Math.max(50, options.pollIntervalMs ?? 1200);
  const maxPollAttempts = Math.max(1, options.maxPollAttempts ?? 12);
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const startRes = await fetchFn(`${baseUrl}/v1/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        provider: tool.provider,
        endpoint: tool.endpoint,
        input: sanitized.input,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!startRes.ok) {
      const errText = await startRes.text().catch(() => '');
      return {
        ok: false,
        toolId: tool.id,
        provider: 'sft',
        endpoint: tool.endpoint,
        statusCode: startRes.status,
        durationMs: Date.now() - startMs,
        reason: 'http_error',
        error: `Monid returned HTTP ${startRes.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
      };
    }

    const startData: any = await startRes.json().catch(() => null);
    const runId = String(startData?.runId ?? startData?.run_id ?? startData?.id ?? '').trim() || undefined;
    const status = String(startData?.status ?? '').toUpperCase();

    if (status === 'BLOCKED') {
      return {
        ok: false,
        toolId: tool.id,
        provider: 'sft',
        endpoint: tool.endpoint,
        runId,
        statusCode: 502,
        durationMs: Date.now() - startMs,
        reason: 'blocked',
        error: String(startData?.error ?? startData?.message ?? 'Monid blocked this request.'),
      };
    }
    if (status === 'FAILED' || status === 'ERROR' || status === 'CANCELLED') {
      return {
        ok: false,
        toolId: tool.id,
        provider: 'sft',
        endpoint: tool.endpoint,
        runId,
        statusCode: 502,
        durationMs: Date.now() - startMs,
        reason: 'failed',
        error: String(startData?.error ?? startData?.message ?? 'Monid tool run failed.'),
      };
    }

    if (runId && (startRes.status === 202 || isPendingStatus(status))) {
      for (let i = 0; i < maxPollAttempts; i++) {
        await new Promise((r) => setTimeout(r, pollIntervalMs));
        const pollRes = await fetchFn(`${baseUrl}/v1/runs/${encodeURIComponent(runId)}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(Math.min(timeoutMs, 10_000)),
        });
        if (!pollRes.ok) {
          if (pollRes.status >= 400 && pollRes.status < 500 && pollRes.status !== 429) {
            return {
              ok: false,
              toolId: tool.id,
              provider: 'sft',
              endpoint: tool.endpoint,
              runId,
              statusCode: pollRes.status,
              durationMs: Date.now() - startMs,
              reason: 'http_error',
              error: `Monid poll returned HTTP ${pollRes.status}`,
            };
          }
          continue;
        }
        const pollData: any = await pollRes.json().catch(() => null);
        const pollStatus = String(pollData?.status ?? '').toUpperCase();
        if (pollStatus === 'BLOCKED') {
          return {
            ok: false,
            toolId: tool.id,
            provider: 'sft',
            endpoint: tool.endpoint,
            runId,
            statusCode: 502,
            durationMs: Date.now() - startMs,
            reason: 'blocked',
            error: String(pollData?.error ?? pollData?.message ?? 'Monid blocked this request.'),
          };
        }
        if (pollStatus === 'FAILED' || pollStatus === 'ERROR' || pollStatus === 'CANCELLED') {
          return {
            ok: false,
            toolId: tool.id,
            provider: 'sft',
            endpoint: tool.endpoint,
            runId,
            statusCode: 502,
            durationMs: Date.now() - startMs,
            reason: 'failed',
            error: String(pollData?.error ?? pollData?.message ?? 'Monid tool run failed.'),
          };
        }
        if (!isPendingStatus(pollStatus)) {
          return {
            ok: true,
            toolId: tool.id,
            provider: 'sft',
            endpoint: tool.endpoint,
            runId,
            statusCode: 200,
            durationMs: Date.now() - startMs,
            data: pollData?.output ?? pollData?.result ?? pollData?.data ?? pollData,
          };
        }
      }
      return {
        ok: false,
        toolId: tool.id,
        provider: 'sft',
        endpoint: tool.endpoint,
        runId,
        statusCode: 504,
        durationMs: Date.now() - startMs,
        reason: 'timeout',
        error: 'Monid tool run timed out while polling.',
      };
    }

    return {
      ok: true,
      toolId: tool.id,
      provider: 'sft',
      endpoint: tool.endpoint,
      runId,
      statusCode: 200,
      durationMs: Date.now() - startMs,
      data: startData?.output ?? startData?.result ?? startData?.data ?? startData,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || err?.name === 'TimeoutError';
    return {
      ok: false,
      toolId: tool.id,
      provider: 'sft',
      endpoint: tool.endpoint,
      statusCode: isAbort ? 504 : 502,
      durationMs: Date.now() - startMs,
      reason: isAbort ? 'timeout' : 'http_error',
      error: err?.message || 'Failed to contact Monid API.',
    };
  }
}

export async function discoverMonidTools(
  query: string,
  options: RunMonidOptions = {}
): Promise<{ ok: boolean; statusCode: number; data?: unknown; error?: string }> {
  const cleanQuery = String(query || '').trim().slice(0, 240);
  if (!cleanQuery) return { ok: false, statusCode: 400, error: 'Query is required.' };
  const apiKey = (options.apiKey ?? getMonidApiKey()).trim();
  if (!apiKey) {
    return { ok: false, statusCode: 503, error: 'MONID_API_KEY is not configured.' };
  }
  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${getMonidBaseUrl(options.baseUrl)}/v1/discover`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: cleanQuery }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    });
    if (!res.ok) {
      return { ok: false, statusCode: res.status, error: `Monid discover returned HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, statusCode: 200, data };
  } catch (err: any) {
    return { ok: false, statusCode: 502, error: err?.message || 'Discover request failed.' };
  }
}

export async function inspectMonidTool(
  provider: string,
  endpoint: string,
  options: RunMonidOptions = {}
): Promise<{ ok: boolean; statusCode: number; data?: unknown; error?: string }> {
  const cleanProvider = String(provider || 'sft').trim().slice(0, 80);
  const cleanEndpoint = String(endpoint || '').trim().slice(0, 160);
  if (!cleanEndpoint) return { ok: false, statusCode: 400, error: 'Endpoint is required.' };
  const apiKey = (options.apiKey ?? getMonidApiKey()).trim();
  if (!apiKey) {
    return { ok: false, statusCode: 503, error: 'MONID_API_KEY is not configured.' };
  }
  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${getMonidBaseUrl(options.baseUrl)}/v1/inspect`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ provider: cleanProvider, endpoint: cleanEndpoint }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    });
    if (!res.ok) {
      return { ok: false, statusCode: res.status, error: `Monid inspect returned HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, statusCode: 200, data };
  } catch (err: any) {
    return { ok: false, statusCode: 502, error: err?.message || 'Inspect request failed.' };
  }
}
