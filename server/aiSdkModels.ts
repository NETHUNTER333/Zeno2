import fs from 'fs';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { isTestRuntime, isUnverifiedCommunityProxyAllowed } from './config';
import { getNipuxConfig } from './nipuxClient';

interface KeysAndRoutersConfig {
  tokens?: Record<string, string>;
}

let cachedKeysConfig: KeysAndRoutersConfig | null = null;

function getKeysAndRoutersTokens(): Record<string, string> {
  if (cachedKeysConfig?.tokens) return cachedKeysConfig.tokens;
  const merged: Record<string, string> = {};
  for (const configPath of ['./allapikeys.json', './keysAndRouters.json', './keys/keysAndRouters.json']) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        if (parsed?.tokens && typeof parsed.tokens === 'object') {
          Object.assign(merged, parsed.tokens);
        }
      }
    } catch {
      // ignore optional file read failure
    }
  }
  cachedKeysConfig = { tokens: merged };
  return merged;
}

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

function resolveRouterToken(envValue: string | undefined, ...tokenKeys: string[]): string {
  const fromEnv = cleanEnvKey(envValue);
  if (fromEnv) return fromEnv;
  if (isTestRuntime()) return '';
  const tokens = getKeysAndRoutersTokens();
  for (const tk of tokenKeys) {
    const candidate = cleanEnvKey(tokens[tk]);
    if (candidate) return candidate;
  }
  return '';
}

/**
 * Maps a model ID from the user's default model selector (GrokModelPicker)
 * to a real Vercel AI SDK LanguageModel candidate when its provider is configured.
 */
export function resolveSelectedModelCandidate(
  requestedModelId?: string,
  tier: AiSdkModelTier = 'balanced'
): AiSdkModelCandidate | null {
  const raw = (requestedModelId || '').trim();
  if (!raw) return null;

  const allowCommunityProxies = isUnverifiedCommunityProxyAllowed();

  // 1. Direct or prefixed Gemini / Kinich Vision model
  if (raw === 'kinich-vision' || /^gemini-/i.test(raw) || /^google:/i.test(raw)) {
    const geminiKey = getConfiguredGeminiApiKey();
    if (geminiKey && !isGeminiAuthBlocked()) {
      const cleanId = raw.replace(/^google:/i, '');
      const activeGeminiId =
        raw === 'kinich-vision'
          ? 'gemini-helium'
          : /flash-lite/i.test(cleanId) && !/gemini-4/i.test(cleanId)
          ? 'gemini-3.5-flash-lite'
          : /gemini-4/i.test(cleanId)
          ? 'gemini-4-hydrogen'
          : 'gemini-helium';
      const google = createGoogleGenerativeAI({
        apiKey: geminiKey,
        headers: { 'User-Agent': 'aistudio-build' },
      });
      return {
        id: `selected:google:${activeGeminiId}`,
        providerName: 'google',
        modelId: activeGeminiId,
        tier,
        isGemini: true,
        model: google(activeGeminiId),
      };
    }
  }

  // 1b. Direct Nipux AI Blitz-1 parallel text generation model
  if (/^nipux\//i.test(raw) || /^blitz(-1)?$/i.test(raw)) {
    const nipuxCfg = getNipuxConfig();
    if (nipuxCfg) {
      const modelId = raw.replace(/^nipux\//i, '').trim() || nipuxCfg.model;
      const nipux = createOpenAICompatible({
        name: 'nipux',
        baseURL: nipuxCfg.baseUrl,
        apiKey: nipuxCfg.apiKey,
      });
      return {
        id: `selected:nipux:${modelId}`,
        providerName: 'nipux',
        modelId,
        tier,
        isGemini: false,
        model: nipux.chatModel(modelId),
      };
    }
  }

  // 2. Prefix-routed community/gateway models from GrokModelPicker (zro/, itera/, thk/, intern/, radox/, larp/, flm/, ar/, fgw/)
  if (raw.startsWith('zro/') && allowCommunityProxies) {
    const zroKey = resolveRouterToken(
      process.env.ZRO_MOONMATH_API_KEY,
      'zroMoonMath',
      'zeroMoonMath',
      'moonMath'
    );
    if (zroKey) {
      const zro = createOpenAICompatible({
        name: 'zromoonmath',
        baseURL: 'https://zro.moonmath.ai/v1',
        apiKey: zroKey,
      });
      return {
        id: `selected:zromoonmath:${raw}`,
        providerName: 'zromoonmath',
        modelId: raw,
        tier,
        isGemini: false,
        model: zro.chatModel(raw),
      };
    }
  }

  if (raw.startsWith('itera/') && allowCommunityProxies) {
    const iteraKey = resolveRouterToken(
      process.env.ITERA_COMPUTE_API_KEY || process.env.ITERACOMPUTE_API_KEY,
      'iteraCompute'
    );
    if (iteraKey) {
      const actualModel = raw.slice('itera/'.length);
      const itera = createOpenAICompatible({
        name: 'iteracompute',
        baseURL: 'https://api.iteracompute.com/v1',
        apiKey: iteraKey,
      });
      return {
        id: `selected:iteracompute:${actualModel}`,
        providerName: 'iteracompute',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: itera.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('thk/') && allowCommunityProxies) {
    const thkKey = resolveRouterToken(process.env.TOKENHARBOR_API_KEY, 'tokenHarbour');
    if (thkKey) {
      const actualModel = raw.slice('thk/'.length);
      const thk = createOpenAICompatible({
        name: 'tokenharbor',
        baseURL: 'https://tokenharbor.ai/v1',
        apiKey: thkKey,
      });
      return {
        id: `selected:tokenharbor:${actualModel}`,
        providerName: 'tokenharbor',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: thk.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('intern/') && allowCommunityProxies) {
    const internKey = resolveRouterToken(process.env.INTERN_AI_API_KEY, 'internAi');
    if (internKey) {
      const actualModel = raw.slice('intern/'.length);
      const intern = createOpenAICompatible({
        name: 'internai',
        baseURL: 'https://discovery-api.intern-ai.org.cn/v1',
        apiKey: internKey,
      });
      return {
        id: `selected:internai:${actualModel}`,
        providerName: 'internai',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: intern.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('radox/') && allowCommunityProxies) {
    const radoxKey = resolveRouterToken(process.env.RADOX_AI_API_KEY, 'radoxAi');
    if (radoxKey) {
      const actualModel = raw.slice('radox/'.length);
      const radox = createOpenAICompatible({
        name: 'radoxai',
        baseURL: 'https://radoxai.com/v1',
        apiKey: radoxKey,
      });
      return {
        id: `selected:radoxai:${actualModel}`,
        providerName: 'radoxai',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: radox.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('larp/') && allowCommunityProxies) {
    const larpKey = resolveRouterToken(process.env.LARPROUTER_API_KEY, 'larpRouter');
    if (larpKey) {
      const actualModel = raw.slice('larp/'.length);
      const larp = createOpenAICompatible({
        name: 'larprouter',
        baseURL: 'https://larprouter.com/v1',
        apiKey: larpKey,
      });
      return {
        id: `selected:larprouter:${actualModel}`,
        providerName: 'larprouter',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: larp.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('ar/') && allowCommunityProxies) {
    const arKey = resolveRouterToken(process.env.ANYROUTER_API_KEY, 'anyRouter');
    if (arKey) {
      const actualModel = raw.slice('ar/'.length);
      const ar = createOpenAICompatible({
        name: 'anyrouter',
        baseURL: 'https://anyrouter.dev/v1',
        apiKey: arKey,
      });
      return {
        id: `selected:anyrouter:${actualModel}`,
        providerName: 'anyrouter',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: ar.chatModel(actualModel),
      };
    }
  }

  if (raw.startsWith('fgw/') && allowCommunityProxies) {
    const fgwKey = resolveRouterToken(process.env.OPEN_FREE_GATEWAY_API_KEY, 'openFreeGateway');
    const fgwBase =
      cleanEnvKey(process.env.OPEN_FREE_GATEWAY_BASE_URL) ||
      (fgwKey ? 'https://crowllm.com/v1' : '');
    if (fgwBase) {
      const actualModel = raw.slice('fgw/'.length);
      const fgw = createOpenAICompatible({
        name: 'openfreegateway',
        baseURL: fgwBase.replace(/\/+$/, ''),
        apiKey: fgwKey || 'fgw-public',
      });
      return {
        id: `selected:openfreegateway:${actualModel}`,
        providerName: 'openfreegateway',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: fgw.chatModel(actualModel),
      };
    }
  }

  // Note: flm/ and public zero-config proxies are handled via the Model Selector Bridge
  // (`callAgentLlm` in server.ts) after backend tools execute, avoiding multi-step tool-schema hangs.

  // 3. OpenRouter / OpenAI / Groq / DeepSeek / xAI explicit selection
  if (raw.startsWith('openai/') || raw.startsWith('gpt-')) {
    const openaiKey = cleanEnvKey(process.env.OPENAI_API_KEY);
    if (openaiKey) {
      const actualModel = raw.replace(/^openai\//, '');
      const openai = createOpenAI({ apiKey: openaiKey });
      return {
        id: `selected:openai:${actualModel}`,
        providerName: 'openai',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: openai(actualModel),
      };
    }
  }

  if (raw.startsWith('groq/') || /llama-3/i.test(raw)) {
    const groqKey = cleanEnvKey(process.env.GROQ_API_KEY);
    if (groqKey) {
      const actualModel = raw.replace(/^groq\//, '');
      const groq = createOpenAICompatible({
        name: 'groq',
        baseURL: 'https://api.groq.com/openai/v1',
        apiKey: groqKey,
      });
      return {
        id: `selected:groq:${actualModel}`,
        providerName: 'groq',
        modelId: actualModel,
        tier,
        isGemini: false,
        model: groq.chatModel(actualModel),
      };
    }
  }

  if (raw.includes('/') && cleanEnvKey(process.env.OPENROUTER_API_KEY)) {
    const openRouterKey = cleanEnvKey(process.env.OPENROUTER_API_KEY);
    const cleanModel = raw.replace(/^(zro|itera|thk|intern|radox|larp|flm|ar|fgw)\//, '');
    const openrouter = createOpenAICompatible({
      name: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: openRouterKey,
      headers: {
        'HTTP-Referer': process.env.APP_URL || 'https://kinich.ai',
        'X-Title': 'Kinich AI Agents',
      },
    });
    return {
      id: `selected:openrouter:${cleanModel}`,
      providerName: 'openrouter',
      modelId: cleanModel,
      tier,
      isGemini: false,
      model: openrouter.chatModel(cleanModel),
    };
  }

  return null;
}

/**
 * Resolves an ordered fallback chain of real Vercel AI SDK LanguageModel instances.
 * Honors the user's selected model from the default model selector first,
 * followed by the shared Gemini auth circuit breaker and production proxy gating.
 */
export function resolveAiSdkModelCandidates(
  tier: AiSdkModelTier = 'balanced',
  requestedModelId?: string
): AiSdkModelCandidate[] {
  const candidates: AiSdkModelCandidate[] = [];
  const allowCommunityProxies = isUnverifiedCommunityProxyAllowed();

  // 0. User's explicitly selected model from the default model selector (GrokModelPicker)
  const selectedCandidate = resolveSelectedModelCandidate(requestedModelId, tier);
  if (selectedCandidate) {
    candidates.push(selectedCandidate);
  }

  // 0b. Nipux AI Blitz-1 — ultra-fast parallel text model prioritized for fast agent research
  const nipuxCfg = getNipuxConfig();
  if (nipuxCfg && tier === 'fast' && !candidates.some((c) => c.providerName === 'nipux')) {
    const nipux = createOpenAICompatible({
      name: 'nipux',
      baseURL: nipuxCfg.baseUrl,
      apiKey: nipuxCfg.apiKey,
    });
    candidates.push({
      id: `nipux:${nipuxCfg.model}`,
      providerName: 'nipux',
      modelId: nipuxCfg.model,
      tier,
      isGemini: false,
      model: nipux.chatModel(nipuxCfg.model),
    });
  }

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
        ? ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
        : tier === 'reasoning'
        ? ['gemini-4-hydrogen', 'gemini-helium', 'gemini-3.5-flash-lite']
        : ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

    for (const modelId of preferredModels) {
      if (candidates.some((c) => c.providerName === 'google' && c.modelId === modelId)) {
        continue;
      }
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

  // 2b. Nipux AI Blitz-1 fallback for balanced / reasoning tiers
  if (nipuxCfg && !candidates.some((c) => c.providerName === 'nipux')) {
    const nipux = createOpenAICompatible({
      name: 'nipux',
      baseURL: nipuxCfg.baseUrl,
      apiKey: nipuxCfg.apiKey,
    });
    candidates.push({
      id: `nipux:${nipuxCfg.model}`,
      providerName: 'nipux',
      modelId: nipuxCfg.model,
      tier,
      isGemini: false,
      model: nipux.chatModel(nipuxCfg.model),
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

  // 4. Community & model-selector OpenAI-compatible gateways (connected to keysAndRouters & env)
  if (allowCommunityProxies) {
    const zroKey = resolveRouterToken(
      process.env.ZRO_MOONMATH_API_KEY,
      'zroMoonMath',
      'zeroMoonMath'
    );
    if (zroKey && !candidates.some((c) => c.providerName === 'zromoonmath')) {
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

    const iteraKey = resolveRouterToken(
      process.env.ITERA_COMPUTE_API_KEY || process.env.ITERACOMPUTE_API_KEY,
      'iteraCompute'
    );
    if (iteraKey && !candidates.some((c) => c.providerName === 'iteracompute')) {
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

    const thkKey = resolveRouterToken(process.env.TOKENHARBOR_API_KEY, 'tokenHarbour');
    if (thkKey && !candidates.some((c) => c.providerName === 'tokenharbor')) {
      const thk = createOpenAICompatible({
        name: 'tokenharbor',
        baseURL: 'https://tokenharbor.ai/v1',
        apiKey: thkKey,
      });
      candidates.push({
        id: 'tokenharbor:deepseek-v3.2',
        providerName: 'tokenharbor',
        modelId: 'deepseek-v3.2',
        tier,
        isGemini: false,
        model: thk.chatModel('deepseek-v3.2'),
      });
    }

    const internKey = resolveRouterToken(process.env.INTERN_AI_API_KEY, 'internAi');
    if (internKey && !candidates.some((c) => c.providerName === 'internai')) {
      const intern = createOpenAICompatible({
        name: 'internai',
        baseURL: 'https://discovery-api.intern-ai.org.cn/v1',
        apiKey: internKey,
      });
      candidates.push({
        id: 'internai:intern-s1-pro',
        providerName: 'internai',
        modelId: 'intern-s1-pro',
        tier,
        isGemini: false,
        model: intern.chatModel('intern-s1-pro'),
      });
    }

    const radoxKey = resolveRouterToken(process.env.RADOX_AI_API_KEY, 'radoxAi');
    if (radoxKey && !candidates.some((c) => c.providerName === 'radoxai')) {
      const radox = createOpenAICompatible({
        name: 'radoxai',
        baseURL: 'https://radoxai.com/v1',
        apiKey: radoxKey,
      });
      candidates.push({
        id: 'radoxai:gpt-5.4-nano',
        providerName: 'radoxai',
        modelId: 'gpt-5.4-nano',
        tier,
        isGemini: false,
        model: radox.chatModel('gpt-5.4-nano'),
      });
    }

    const larpKey = resolveRouterToken(process.env.LARPROUTER_API_KEY, 'larpRouter');
    if (larpKey && !candidates.some((c) => c.providerName === 'larprouter')) {
      const larp = createOpenAICompatible({
        name: 'larprouter',
        baseURL: 'https://larprouter.com/v1',
        apiKey: larpKey,
      });
      candidates.push({
        id: 'larprouter:gpt-5.3-codex',
        providerName: 'larprouter',
        modelId: 'gpt-5.3-codex',
        tier,
        isGemini: false,
        model: larp.chatModel('gpt-5.3-codex'),
      });
    }

    const arKey = resolveRouterToken(process.env.ANYROUTER_API_KEY, 'anyRouter');
    if (arKey && !candidates.some((c) => c.providerName === 'anyrouter')) {
      const ar = createOpenAICompatible({
        name: 'anyrouter',
        baseURL: 'https://anyrouter.dev/v1',
        apiKey: arKey,
      });
      candidates.push({
        id: 'anyrouter:claude-opus-4-6',
        providerName: 'anyrouter',
        modelId: 'claude-opus-4-6',
        tier,
        isGemini: false,
        model: ar.chatModel('claude-opus-4-6'),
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
    ready: candidates.length > 0 || !isTestRuntime(),
    geminiAuth: getGeminiAuthStatus(),
    providers: Array.from(
      new Set([
        ...candidates.map((c) => c.providerName),
        ...(!isTestRuntime() ? ['model-selector-bridge'] : []),
      ])
    ),
    models: candidates.map((c) => ({
      id: c.id,
      provider: c.providerName,
      modelId: c.modelId,
    })),
  };
}
