import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { isUnverifiedCommunityProxyAllowed } from './config';

// ============================================================================
// SHARED GEMINI AUTH CIRCUIT BREAKER & UPSTREAM ERROR NORMALIZER
// ============================================================================

let geminiAuthBlockedUntil = 0;
let geminiAuthLastReason = '';

export function isGeminiAuthError(err: unknown): boolean {
  const msg = String((err as any)?.message || (err as any)?.cause?.message || err || '');
  const status = Number(
    (err as any)?.status ||
      (err as any)?.statusCode ||
      (err as any)?.code ||
      (err as any)?.data?.error?.code ||
      0
  );
  return (
    status === 401 ||
    status === 403 ||
    /\b401\b|\b403\b|UNAUTHENTICATED|ACCOUNT_STATE_INVALID|API_KEY_INVALID|PERMISSION_DENIED|service account is deleted or disabled|invalid api key/i.test(
      msg
    )
  );
}

export function isGeminiAuthBlocked(): boolean {
  if (!geminiAuthBlockedUntil) return false;
  if (Date.now() >= geminiAuthBlockedUntil) {
    geminiAuthBlockedUntil = 0;
    geminiAuthLastReason = '';
    return false;
  }
  return true;
}

export function recordGeminiAuthFailure(err: unknown): boolean {
  if (!isGeminiAuthError(err)) return false;
  geminiAuthBlockedUntil = Date.now() + 30 * 60 * 1000;
  const raw = String((err as any)?.message || err || '');
  geminiAuthLastReason = /ACCOUNT_STATE_INVALID|service account is deleted or disabled/i.test(raw)
    ? 'Gemini API key service account is disabled or deleted'
    : 'Gemini API key authentication failed';
  return true;
}

export function resetGeminiAuthCircuitBreaker(): void {
  geminiAuthBlockedUntil = 0;
  geminiAuthLastReason = '';
}

export function getGeminiAuthStatus(): {
  configured: boolean;
  healthy: boolean;
  reason?: string;
} {
  const configured = Boolean(getConfiguredGeminiApiKey());
  const blocked = isGeminiAuthBlocked();
  return {
    configured,
    healthy: configured && !blocked,
    ...(blocked ? { reason: geminiAuthLastReason } : {}),
  };
}

export function formatCleanProviderError(err: unknown): string {
  const raw = String((err as any)?.message || err || 'AI request failed');
  if (
    /ACCOUNT_STATE_INVALID|service account is deleted or disabled/i.test(raw) ||
    /API_KEY_INVALID|UNAUTHENTICATED|PERMISSION_DENIED/i.test(raw)
  ) {
    return 'The configured Gemini API key is inactive or its bound service account is disabled. Please select or update an active API key in Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429|rate[- ]?limit|quota/i.test(raw)) {
    return 'The AI provider rate limit or quota was temporarily reached. Please retry in a moment or check your API key quota in Settings > Secrets.';
  }
  if (/NOT_FOUND|404/i.test(raw) && /model/i.test(raw)) {
    return 'The selected AI model is currently unavailable on this provider. Falling back to an active model is recommended.';
  }
  if (raw.trim().startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw);
      const innerMsg = parsed?.error?.message;
      if (typeof innerMsg === 'string' && innerMsg.trim()) {
        return innerMsg.trim().slice(0, 260);
      }
    } catch {
      // fall through
    }
  }
  return raw.slice(0, 280);
}

// ============================================================================
// VERCEL AI SDK MULTI-PROVIDER MODEL FACTORY
// ============================================================================

export type AiSdkModelTier = 'fast' | 'balanced' | 'reasoning';

export interface AiSdkModelCandidate {
  id: string;
  providerName: string;
  modelId: string;
  tier: AiSdkModelTier;
  isGemini: boolean;
  model: LanguageModel;
}

function getConfiguredGeminiApiKey(): string {
  const key = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ''
  ).trim();
  if (!key || key.includes('YOUR_')) return '';
  return key;
}

function cleanEnvKey(value: string | undefined): string {
  const k = (value || '').trim();
  if (!k || k.includes('YOUR_')) return '';
  return k;
}

/**
 * Resolves an ordered fallback chain of real Vercel AI SDK LanguageModel instances.
 * Honors the shared Gemini auth circuit breaker and production proxy gating.
 */
export function resolveAiSdkModelCandidates(
  tier: AiSdkModelTier = 'balanced'
): AiSdkModelCandidate[] {
  const candidates: AiSdkModelCandidate[] = [];
  const allowCommunityProxies = isUnverifiedCommunityProxyAllowed();

  // 1. Primary Google Gemini via @ai-sdk/google (strictly active models only)
  const geminiKey = getConfiguredGeminiApiKey();
  if (geminiKey && !isGeminiAuthBlocked()) {
    const google = createGoogleGenerativeAI({
      apiKey: geminiKey,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    });
    const preferredModels =
      tier === 'fast'
        ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
        : tier === 'reasoning'
        ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
        : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

    for (const modelId of preferredModels) {
      candidates.push({
        id: `google:${modelId}`,
        providerName: 'google',
        modelId,
        tier,
        isGemini: true,
        model: google(modelId),
      });
    }
  }

  // 2. OpenAI via @ai-sdk/openai
  const openaiKey = cleanEnvKey(process.env.OPENAI_API_KEY);
  if (openaiKey) {
    const openai = createOpenAI({ apiKey: openaiKey });
    const modelId = tier === 'fast' ? 'gpt-4.1-mini' : 'gpt-4.1-mini';
    candidates.push({
      id: `openai:${modelId}`,
      providerName: 'openai',
      modelId,
      tier,
      isGemini: false,
      model: openai(modelId),
    });
  }

  // 3. Contracted OpenAI-compatible providers (Groq, OpenRouter, Cerebras, DeepSeek, Fireworks, NVIDIA, xAI)
  const groqKey = cleanEnvKey(process.env.GROQ_API_KEY);
  if (groqKey) {
    const groq = createOpenAICompatible({
      name: 'groq',
      baseURL: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
    });
    const modelId = tier === 'fast' ? 'llama-3.1-8b-instant' : 'llama-3.3-70b-versatile';
    candidates.push({
      id: `groq:${modelId}`,
      providerName: 'groq',
      modelId,
      tier,
      isGemini: false,
      model: groq.chatModel(modelId),
    });
  }

  const openRouterKey = cleanEnvKey(process.env.OPENROUTER_API_KEY);
  if (openRouterKey) {
    const openrouter = createOpenAICompatible({
      name: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: openRouterKey,
      headers: {
        'HTTP-Referer': process.env.APP_URL || 'https://kinich.ai',
        'X-Title': 'Kinich AI Agents',
      },
    });
    const modelId =
      process.env.OPENROUTER_AGENT_MODEL ||
      (tier === 'fast' ? 'openai/gpt-4o-mini' : 'openai/gpt-4.1-mini');
    candidates.push({
      id: `openrouter:${modelId}`,
      providerName: 'openrouter',
      modelId,
      tier,
      isGemini: false,
      model: openrouter.chatModel(modelId),
    });
  }

  const cerebrasKey = cleanEnvKey(process.env.CEREBRAS_API_KEY);
  if (cerebrasKey) {
    const cerebras = createOpenAICompatible({
      name: 'cerebras',
      baseURL: 'https://api.cerebras.ai/v1',
      apiKey: cerebrasKey,
    });
    const modelId = 'llama-3.3-70b';
    candidates.push({
      id: `cerebras:${modelId}`,
      providerName: 'cerebras',
      modelId,
      tier,
      isGemini: false,
      model: cerebras.chatModel(modelId),
    });
  }

  const deepseekKey = cleanEnvKey(process.env.DEEPSEEK_API_KEY);
  if (deepseekKey) {
    const deepseek = createOpenAICompatible({
      name: 'deepseek',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: deepseekKey,
    });
    const modelId = 'deepseek-chat';
    candidates.push({
      id: `deepseek:${modelId}`,
      providerName: 'deepseek',
      modelId,
      tier,
      isGemini: false,
      model: deepseek.chatModel(modelId),
    });
  }

  const xaiKey = cleanEnvKey(process.env.XAI_API_KEY);
  if (xaiKey) {
    const xai = createOpenAICompatible({
      name: 'xai',
      baseURL: 'https://api.x.ai/v1',
      apiKey: xaiKey,
    });
    const modelId = 'grok-3-mini';
    candidates.push({
      id: `xai:${modelId}`,
      providerName: 'xai',
      modelId,
      tier,
      isGemini: false,
      model: xai.chatModel(modelId),
    });
  }

  // 4. Optional community OpenAI-compatible gateways (dev or explicit opt-in only)
  if (allowCommunityProxies) {
    const zroKey = cleanEnvKey(process.env.ZRO_MOONMATH_API_KEY);
    if (zroKey) {
      const zro = createOpenAICompatible({
        name: 'zromoonmath',
        baseURL: 'https://zro.moonmath.ai/v1',
        apiKey: zroKey,
      });
      candidates.push({
        id: 'zromoonmath:zro/deepseek-v4.1-flash',
        providerName: 'zromoonmath',
        modelId: 'zro/deepseek-v4.1-flash',
        tier,
        isGemini: false,
        model: zro.chatModel('zro/deepseek-v4.1-flash'),
      });
    }

    const iteraKey = cleanEnvKey(
      process.env.ITERA_COMPUTE_API_KEY || process.env.ITERACOMPUTE_API_KEY
    );
    if (iteraKey) {
      const itera = createOpenAICompatible({
        name: 'iteracompute',
        baseURL: 'https://api.iteracompute.com/v1',
        apiKey: iteraKey,
      });
      candidates.push({
        id: 'iteracompute:qwen/qwen3.8-27b',
        providerName: 'iteracompute',
        modelId: 'qwen/qwen3.8-27b',
        tier,
        isGemini: false,
        model: itera.chatModel('qwen/qwen3.8-27b'),
      });
    }

    const fallbackKey = cleanEnvKey(process.env.FALLBACK_API_KEY);
    const fallbackBase = cleanEnvKey(process.env.FALLBACK_BASE_URL);
    if (fallbackKey && fallbackBase) {
      const custom = createOpenAICompatible({
        name: 'fallback-compatible',
        baseURL: fallbackBase.replace(/\/+$/, ''),
        apiKey: fallbackKey,
      });
      const modelId = process.env.FALLBACK_MODEL || 'deepseek-v4.1-flash:free';
      candidates.push({
        id: `fallback:${modelId}`,
        providerName: 'fallback',
        modelId,
        tier,
        isGemini: false,
        model: custom.chatModel(modelId),
      });
    }
  }

  return candidates;
}

export function getAiSdkProviderSummary() {
  const candidates = resolveAiSdkModelCandidates('balanced');
  return {
    sdk: 'vercel-ai-sdk-v7',
    ready: candidates.length > 0,
    geminiAuth: getGeminiAuthStatus(),
    providers: Array.from(new Set(candidates.map((c) => c.providerName))),
    models: candidates.map((c) => ({
      id: c.id,
      provider: c.providerName,
      modelId: c.modelId,
    })),
  };
}
