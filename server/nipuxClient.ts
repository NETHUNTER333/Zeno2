import {
  isProviderAvailable,
  recordProviderFailure,
  recordProviderSuccess,
} from './providerHealth';

export interface NipuxConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export type NipuxReasoningEffort = 'none' | 'low' | 'high' | 'xhigh';

export interface NipuxChatOptions {
  systemPrompt?: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  reasoningEffort?: NipuxReasoningEffort;
}

export interface NipuxChatResult {
  text: string;
  model: string;
  provider: 'nipux';
  totalTokens: number;
  durationMs: number;
}

const DEFAULT_NIPUX_BASE_URL = 'https://api.nipux.com/v1';
const DEFAULT_NIPUX_MODEL = 'blitz-1';
const PROVIDER_KEY = 'nipux';

function normalizeBaseUrl(raw?: string): string {
  const candidate = (raw || '').trim() || DEFAULT_NIPUX_BASE_URL;
  try {
    const parsed = new URL(candidate);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
      return DEFAULT_NIPUX_BASE_URL;
    }
    return candidate.replace(/\/+$/, '');
  } catch {
    return DEFAULT_NIPUX_BASE_URL;
  }
}

export function getNipuxConfig(): NipuxConfig | null {
  const apiKey = (process.env.NIPUX_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('YOUR_')) return null;
  const baseUrl = normalizeBaseUrl(process.env.NIPUX_BASE_URL);
  const model = (process.env.NIPUX_MODEL || '').trim() || DEFAULT_NIPUX_MODEL;
  return { baseUrl, model, apiKey };
}

export function isNipuxConfigured(): boolean {
  return getNipuxConfig() !== null;
}

export function stripModelThoughts(text: string): string {
  return (text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function parseLooseJson<T = unknown>(raw: string): T {
  const cleaned = stripModelThoughts(raw)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Invalid JSON returned by Nipux Blitz');
  }
}

/**
 * Calls Nipux AI's parallel diffusion model (blitz-1) via its OpenAI-compatible
 * /chat/completions endpoint. Reads NIPUX_API_KEY strictly from process.env.
 */
export async function callNipuxChat(opts: NipuxChatOptions): Promise<NipuxChatResult | null> {
  const cfg = getNipuxConfig();
  if (!cfg) return null;
  if (!isProviderAvailable(PROVIDER_KEY)) return null;

  const model = (opts.model || cfg.model).replace(/^nipux\//i, '').trim() || DEFAULT_NIPUX_MODEL;
  const timeoutMs = Math.max(2000, Math.min(opts.timeoutMs ?? 12_000, 30_000));
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];

  if (opts.systemPrompt?.trim()) {
    messages.push({ role: 'system', content: opts.systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: opts.prompt });

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.25,
    max_tokens: opts.maxTokens ?? 1600,
    reasoning_effort: opts.reasoningEffort ?? 'none',
  };

  if (opts.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      recordProviderFailure(PROVIDER_KEY, `HTTP ${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: { total_tokens?: number };
      model?: string;
    };

    const rawText = data?.choices?.[0]?.message?.content;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      recordProviderFailure(PROVIDER_KEY, 'Empty completion response');
      return null;
    }

    const text = stripModelThoughts(rawText);
    if (!text) {
      recordProviderFailure(PROVIDER_KEY, 'Blank completion after stripping thoughts');
      return null;
    }

    const durationMs = Date.now() - startedAt;
    recordProviderSuccess(PROVIDER_KEY, durationMs);
    return {
      text,
      model: data?.model || model,
      provider: 'nipux',
      totalTokens:
        Number(data?.usage?.total_tokens) ||
        Math.ceil((opts.prompt.length + text.length) / 4),
      durationMs,
    };
  } catch (err) {
    recordProviderFailure(PROVIDER_KEY, err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function callNipuxJson<T = Record<string, unknown>>(
  opts: Omit<NipuxChatOptions, 'jsonMode'>
): Promise<T | null> {
  const sysParts = [
    opts.systemPrompt?.trim() || '',
    'Return strict valid JSON only. Do not wrap in markdown code fences.',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await callNipuxChat({
    ...opts,
    systemPrompt: sysParts,
    jsonMode: true,
  });
  if (!res?.text) return null;
  try {
    return parseLooseJson<T>(res.text);
  } catch {
    return null;
  }
}
