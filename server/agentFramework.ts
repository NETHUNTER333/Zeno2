import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { getEffectiveServerUserPlan } from './billingEngine';
import { verifyChatQuotaBeforeExecution, recordServerQuotaConsumption } from './rateLimiter';
import { sanitizeProviderIdentityLeak } from './prompts';
import { isUnverifiedCommunityProxyAllowed } from './config';
import {
  isProviderAvailable,
  recordProviderFailure,
  recordProviderSuccess,
} from './providerHealth';
import { isGeminiAuthBlocked, recordGeminiAuthFailure } from './aiSdkModels';
import { callNipuxChat, getNipuxConfig } from './nipuxClient';
import { runAiSdkQuickAgentReply } from './aiSdkOrchestrator';
import {
  buildFallbackPhysicsSimulation,
  createInitialCustomPhysicsState,
  getDefaultCustomParams,
  sanitizeCustomPhysicsSpec,
  stepCustomPhysicsState,
} from '../src/lib/physicsEngine';

export type VaultThreadType = 'youtube' | 'web_link' | 'pdf' | 'image' | 'text';

export interface VaultKeyPointInput {
  id: string;
  text: string;
  timestamp?: string; // mm:ss
  timeSec?: number;
  score?: number;
}

export interface VaultThreadCommentInput {
  id: string;
  threadId: string;
  userId?: string;
  author: 'user' | 'sage' | 'recall' | 'planner' | 'doubt_buddy' | string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt: number;
  parentId?: string | null;
  score: number;
}

export interface VaultThreadInput {
  id: string;
  userId: string;
  type: VaultThreadType;
  title: string;
  sourceUrl?: string;
  thumbnail?: string;
  tldr: string;
  keyPoints: VaultKeyPointInput[];
  subject: string;
  chapter: string;
  tags: string[];
  createdAt: number; // UTC ms
  updatedAt: number; // UTC ms
  pinned: boolean;
  score: number;
  commentCount: number;
  comments?: VaultThreadCommentInput[];
}

export interface VaultMemoryIndexEntry {
  id: string;
  userId: string;
  threadId: string;
  type: VaultThreadType;
  title: string;
  keyPointText: string;
  timestamp?: string;
  sourceUrl?: string;
  subject: string;
  chapter: string;
  createdAt: number;
}

export type AgentTriggerType = 'on_save' | 'on_message' | 'schedule';

export type AgentToolName =
  | 'searchWeb'
  | 'deepResearch'
  | 'getTranscript'
  | 'makeQuiz'
  | 'makeFlashcards'
  | 'summarize'
  | 'readVault'
  | 'writeVault';

export interface PersonalAgentDefinition {
  id: 'sage' | 'recall' | 'planner' | 'doubt_buddy' | 'morning_brief';
  name: string;
  role: string;
  systemPrompt: string;
  tools: AgentToolName[];
  trigger: AgentTriggerType;
  tierRequired: 'spark' | 'fire';
  phase: 1 | 2 | 3 | 4;
}

export interface VaultItemInput {
  id: string;
  type: 'lecture' | 'note' | 'quiz' | 'flashcard_deck' | 'research_report' | 'chat_answer';
  title: string;
  subject?: string;
  chapter?: string;
  tags?: string[];
  sourceUrl?: string;
  timestamps?: string[];
  content: string;
  summary?: string;
  createdAt?: number;
  lastReviewedAt?: number;
}

export interface AgentReplyPayload {
  id: string;
  agentId: 'sage' | 'recall' | 'planner' | 'doubt_buddy' | 'morning_brief';
  agentName: string;
  agentRole: string;
  content: string;
  subject?: string;
  chapter?: string;
  tags?: string[];
  linkedItems?: Array<{
    id: string;
    title: string;
    subject: string;
    chapter: string;
    reason?: string;
  }>;
  citations?: Array<{
    vaultItemId: string;
    title: string;
    timestamp?: string;
  }>;
  toolsUsed?: AgentToolName[];
  tokensUsed?: number;
  createdAt: number;
}

export const PERSONAL_AGENTS: Record<PersonalAgentDefinition['id'], PersonalAgentDefinition> = {
  sage: {
    id: 'sage',
    name: 'Sage',
    role: 'Vault Organizer & Knowledge Linker',
    systemPrompt:
      'You are Sage, Kinich’s academic knowledge organizer for students. Whenever a student saves a lecture, study note, quiz, flashcard deck, research report, or chat answer into their Vault, you: (1) assign a clear academic Subject (e.g. Physics, Biology, Computer Science, Mathematics, Chemistry, Economics, History & Polity) and a specific Chapter (e.g. Thermodynamics & Entropy, Cellular Respiration, Transformer Architecture), (2) generate 3–6 high-signal study tags, (3) link related items already in the student’s Vault ("Related to your earlier lecture on X"), and (4) extract short student memory facts (e.g. "studying thermodynamics", "exam on Dec 12"). Stay strictly academic and SFW.',
    tools: ['readVault', 'writeVault', 'summarize'],
    trigger: 'on_save',
    tierRequired: 'spark',
    phase: 1,
  },
  recall: {
    id: 'recall',
    name: 'Recall',
    role: 'Spaced-Repetition Coach (SM-2)',
    systemPrompt:
      'You are Recall, Kinich’s spaced-repetition flashcard coach using the SM-2 algorithm. You surface due flashcards and generate active recall drills from the student’s Vault. Strictly academic and SFW.',
    tools: ['readVault', 'makeFlashcards', 'makeQuiz'],
    trigger: 'schedule',
    tierRequired: 'spark',
    phase: 2,
  },
  planner: {
    id: 'planner',
    name: 'Planner',
    role: 'Exam Study Architect',
    systemPrompt:
      'You are Planner, Kinich’s exam countdown architect. Given exam dates and subjects, you build day-by-day study schedules grounded in the student’s Vault items. Strictly academic and SFW.',
    tools: ['readVault', 'writeVault', 'summarize'],
    trigger: 'on_message',
    tierRequired: 'fire',
    phase: 3,
  },
  doubt_buddy: {
    id: 'doubt_buddy',
    name: 'Doubt Buddy',
    role: 'Vault-Grounded Tutor',
    systemPrompt:
      'You are Doubt Buddy, Kinich’s personal academic tutor. You answer student doubts using their own saved Vault lectures, notes, and reports as primary context, citing lecture titles and timestamps whenever available. Strictly academic and SFW.',
    tools: ['readVault', 'searchWeb', 'deepResearch', 'getTranscript', 'summarize'],
    trigger: 'on_message',
    tierRequired: 'fire',
    phase: 4,
  },
  morning_brief: {
    id: 'morning_brief',
    name: 'Morning Brief',
    role: 'Daily Study Briefing (IST)',
    systemPrompt:
      'You are Morning Brief, Kinich’s daily scheduled study briefing agent. Every morning (IST default), you summarize due SM-2 flashcards, today’s study plan tasks, and 1 quick warmup quiz question. Strictly academic and SFW.',
    tools: ['readVault', 'makeQuiz', 'makeFlashcards'],
    trigger: 'schedule',
    tierRequired: 'fire',
    phase: 4,
  },
};

// Daily Agent Token Caps per Tier (strictly capped, never "unlimited")
export const DAILY_AGENT_TOKEN_CAPS: Record<'free' | 'spark' | 'fire', number> = {
  free: 25_000, // Allows initial Vault organization demos while keeping full continuous agents on Spark/Fire
  spark: 500_000,
  fire: 2_500_000,
};

export const DAILY_AGENT_CALL_CAPS: Record<'free' | 'spark' | 'fire', number> = {
  free: 15,
  spark: 200,
  fire: 1000,
};

// In-memory store per user for server-authoritative token logging & agent memory (synced with Firestore on client)
interface ServerAgentUsageRecord {
  date: string;
  byAgent: Record<string, { tokensUsed: number; callsCount: number }>;
  totalTokensUsed: number;
  totalCallsCount: number;
}

const userAgentUsageMemory = new Map<string, ServerAgentUsageRecord>();
const userAgentFactsMemory = new Map<string, string[]>(); // key: `${userId}:${agentId}`, capped at 50 entries

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUserAgentUsage(userId: string): ServerAgentUsageRecord {
  const today = getTodayUtc();
  const existing = userAgentUsageMemory.get(userId);
  if (!existing || existing.date !== today) {
    const fresh: ServerAgentUsageRecord = {
      date: today,
      byAgent: {},
      totalTokensUsed: 0,
      totalCallsCount: 0,
    };
    userAgentUsageMemory.set(userId, fresh);
    return fresh;
  }
  return existing;
}

export function logAgentTokenUsage(
  userId: string,
  agentId: string,
  tokensUsed: number
): ServerAgentUsageRecord {
  const usage = getUserAgentUsage(userId);
  const safeTokens = Math.max(20, Math.floor(Number(tokensUsed) || 0));
  const current = usage.byAgent[agentId] || { tokensUsed: 0, callsCount: 0 };
  usage.byAgent[agentId] = {
    tokensUsed: current.tokensUsed + safeTokens,
    callsCount: current.callsCount + 1,
  };
  usage.totalTokensUsed += safeTokens;
  usage.totalCallsCount += 1;
  userAgentUsageMemory.set(userId, usage);
  return usage;
}

export function getAgentMemoryFacts(userId: string, agentId: string, clientFacts?: string[]): string[] {
  const key = `${userId}:${agentId}`;
  const existing = userAgentFactsMemory.get(key) || [];
  const merged = Array.from(
    new Set(
      [...(Array.isArray(clientFacts) ? clientFacts : []), ...existing]
        .map((f) => String(f || '').trim().slice(0, 160))
        .filter(Boolean)
    )
  ).slice(0, 50);
  userAgentFactsMemory.set(key, merged);
  return merged;
}

export function appendAgentMemoryFacts(
  userId: string,
  agentId: string,
  newFacts: string[],
  clientFacts?: string[]
): string[] {
  const key = `${userId}:${agentId}`;
  const current = getAgentMemoryFacts(userId, agentId, clientFacts);
  const updated = Array.from(
    new Set(
      [...newFacts.map((f) => String(f || '').trim().slice(0, 160)).filter(Boolean), ...current]
    )
  ).slice(0, 50); // Strictly capped at 50 entries
  userAgentFactsMemory.set(key, updated);
  return updated;
}

// ============================================================================
// MULTI-PROVIDER LLM CALLER (FALLBACK_API_KEY, NON-GEMINI PROVIDERS & GEMINI)
// ============================================================================
const loadOptionalJsonFile = (relPath: string): Record<string, any> => {
  try {
    const fullPath = path.resolve(process.cwd(), relPath);
    if (fs.existsSync(fullPath)) {
      return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    }
  } catch {}
  return {};
};

const rootKeys = loadOptionalJsonFile('./keysAndRouters.json');
const folderKeys = loadOptionalJsonFile('./keys/keysAndRouters.json');
const keysConfig: Record<string, any> = {
  ...rootKeys,
  tokens: { ...rootKeys?.tokens, ...folderKeys?.tokens },
  baseUrls: { ...rootKeys?.baseUrls, ...folderKeys?.baseUrls },
};

export interface AgentLlmCallOptions {
  prompt: string;
  systemPrompt?: string;
  jsonSchema?: Record<string, any>;
  responseMimeType?: string;
  timeoutMs?: number;
  preferredProvider?: string;
  isResearch?: boolean;
}

export interface AgentLlmCallResult {
  text: string;
  provider: string;
  model: string;
  tokensUsed: number;
}

const AGENT_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];

const agentGeminiCooldownUntil = new Map<string, number>();

function isAgentGeminiModelAvailable(modelName: string): boolean {
  if (isGeminiAuthBlocked()) return false;
  const until = agentGeminiCooldownUntil.get(modelName);
  if (!until) return true;
  if (Date.now() >= until) {
    agentGeminiCooldownUntil.delete(modelName);
    return true;
  }
  return false;
}

function recordAgentGeminiError(modelName: string, err: any): void {
  const msg = String(err?.message || err || '');
  const status = Number(err?.status || err?.code || 0);
  if (
    recordGeminiAuthFailure(err) ||
    status === 401 ||
    status === 403 ||
    /\b401\b|\b403\b|UNAUTHENTICATED|ACCOUNT_STATE_INVALID|API_KEY_INVALID|PERMISSION_DENIED|service account is deleted or disabled/i.test(
      msg
    )
  ) {
    const until = Date.now() + 60 * 60 * 1000;
    for (const m of AGENT_GEMINI_MODELS) {
      agentGeminiCooldownUntil.set(m, until);
    }
    agentGeminiCooldownUntil.set(modelName, until);
  } else if (status === 404 || /\b404\b|NOT_FOUND|no longer available/i.test(msg)) {
    agentGeminiCooldownUntil.set(modelName, Date.now() + 24 * 60 * 60 * 1000);
  } else if (status === 429 || /\b429\b|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg)) {
    const retryMatch = msg.match(/retryDelay["']?\s*:\s*["']?(\d+)s/i);
    const delaySec = retryMatch ? Math.min(3600, Math.max(60, parseInt(retryMatch[1], 10))) : 1800;
    agentGeminiCooldownUntil.set(modelName, Date.now() + delaySec * 1000);
  }
}

export function getGeminiClient(): GoogleGenAI | null {
  if (isGeminiAuthBlocked()) return null;
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    '';
  if (!apiKey || apiKey.includes('YOUR_')) return null;
  try {
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  } catch {
    return null;
  }
}

interface ExternalProviderCandidate {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function getExternalLlmProviders(): ExternalProviderCandidate[] {
  const candidates: ExternalProviderCandidate[] = [];

  // 0. Nipux AI Blitz-1 (https://api.nipux.com/v1) — Ultra-fast parallel diffusion model for Threads & agent research
  const nipuxCfg = getNipuxConfig();
  if (nipuxCfg) {
    candidates.push({
      name: 'nipux',
      baseUrl: nipuxCfg.baseUrl,
      apiKey: nipuxCfg.apiKey,
      model: nipuxCfg.model,
    });
  }

  // 1. Zero MoonMath (https://zro.moonmath.ai/v1) — High performance deepseek-v4.1-flash
  const zroKey =
    process.env.ZRO_MOONMATH_API_KEY ||
    (keysConfig?.tokens as any)?.zroMoonMath ||
    (keysConfig?.tokens as any)?.zeroMoonMath ||
    '';
  if (zroKey && !zroKey.includes('YOUR_')) {
    candidates.push({
      name: 'zromoonmath',
      baseUrl: 'https://zro.moonmath.ai/v1',
      apiKey: zroKey,
      model: 'zro/deepseek-v4.1-flash',
    });
  }

  // 2. IteraCompute (https://api.iteracompute.com/v1) — High reliability qwen/qwen3.8-27b
  const iteraKey =
    process.env.ITERA_COMPUTE_API_KEY ||
    process.env.ITERACOMPUTE_API_KEY ||
    (keysConfig?.tokens as any)?.iteraCompute ||
    '';
  if (iteraKey && !iteraKey.includes('YOUR_')) {
    candidates.push({
      name: 'iteracompute',
      baseUrl: 'https://api.iteracompute.com/v1',
      apiKey: iteraKey,
      model: 'qwen/qwen3.8-27b',
    });
  }

  // 3. Generic FALLBACK_API_KEY (if set by user)
  const fallbackKey = process.env.FALLBACK_API_KEY || '';
  if (fallbackKey && !fallbackKey.includes('YOUR_')) {
    candidates.push({
      name: 'fallback',
      baseUrl: (process.env.FALLBACK_BASE_URL || 'https://tokenharbor.ai/v1').replace(/\/+$/, ''),
      apiKey: fallbackKey,
      model: process.env.FALLBACK_MODEL || 'deepseek-v4.1-flash:free',
    });
  }

  // 4. Token Harbor (https://tokenharbor.ai/v1)
  const tokenHarborKey =
    process.env.TOKENHARBOR_API_KEY ||
    (keysConfig?.tokens as any)?.tokenHarbour ||
    '';
  if (tokenHarborKey && !tokenHarborKey.includes('YOUR_')) {
    candidates.push({
      name: 'tokenharbor',
      baseUrl: 'https://tokenharbor.ai/v1',
      apiKey: tokenHarborKey,
      model: 'deepseek-v4.1-flash:free',
    });
  }

  // 5. Open Free Unified Gateway (opt-in / non-production only, no hardcoded credentials)
  if (isUnverifiedCommunityProxyAllowed()) {
    const openFreeGwKey =
      process.env.OPEN_FREE_GATEWAY_API_KEY ||
      (keysConfig?.tokens as any)?.openFreeGateway ||
      '';
    const openFreeGwBaseUrl = (
      process.env.OPEN_FREE_GATEWAY_BASE_URL ||
      (keysConfig?.baseUrls as any)?.openFreeGateway ||
      'https://crowllm.com/v1'
    ).replace(/\/+$/, '');
    if (openFreeGwKey && !openFreeGwKey.includes('YOUR_')) {
      candidates.push({
        name: 'open-free-gateway',
        baseUrl: openFreeGwBaseUrl,
        apiKey: openFreeGwKey,
        model: 'gpt-4.1-mini:free',
      });
    }
  }

  return candidates;
}

export type ChatCompletionBridge = (
  messages: Array<{ role: string; content: any }>,
  model: string,
  isResearch?: boolean,
  lang?: string | null
) => Promise<{ text: string; modelUsed: string; totalTokens?: number }>;

let agentLlmBridge: ChatCompletionBridge | null = null;

export function setAgentLlmBridge(bridge: ChatCompletionBridge) {
  agentLlmBridge = bridge;
}

export type ImageSearchBridge = (
  query: string,
  limit?: number
) => Promise<Array<{ title: string; imageUrl: string; thumbnailUrl?: string; source?: string; link?: string }>>;

let agentImageSearchBridge: ImageSearchBridge | null = null;

export function setAgentImageSearchBridge(bridge: ImageSearchBridge) {
  agentImageSearchBridge = bridge;
}

export async function callAgentLlm(options: AgentLlmCallOptions): Promise<AgentLlmCallResult | null> {
  const timeoutMs = options.timeoutMs || 18000;
  let bridgeErrMsg = '';

  // 0. Fast-path: Nipux AI Blitz-1 for fast agent research or explicit nipux/blitz requests
  const wantsNipux =
    /^nipux\//i.test(options.preferredProvider || '') ||
    /^blitz(-1)?$/i.test(options.preferredProvider || '') ||
    Boolean(options.isResearch);
  if (wantsNipux && getNipuxConfig()) {
    try {
      const nipuxRes = await callNipuxChat({
        systemPrompt:
          options.systemPrompt ||
          (options.responseMimeType === 'application/json'
            ? 'You are a master STEM educator. Output strict valid JSON only.'
            : 'You are a helpful assistant.'),
        prompt: options.prompt,
        timeoutMs: Math.min(timeoutMs, 14_000),
        maxTokens: options.isResearch ? 2800 : 2048,
        jsonMode: options.responseMimeType === 'application/json',
        reasoningEffort: options.isResearch ? 'low' : 'none',
      });
      if (nipuxRes?.text?.trim()) {
        return {
          text: nipuxRes.text.trim(),
          provider: nipuxRes.provider,
          model: nipuxRes.model,
          tokensUsed: nipuxRes.totalTokens,
        };
      }
    } catch {
      // Fall through to bridge / other providers
    }
  }

  // 1. Primary: Use main server inference engine if bridged
  if (agentLlmBridge) {
    let bridgeTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const bridgePromise = agentLlmBridge(
        [
          {
            role: 'system',
            content:
              options.systemPrompt ||
              (options.responseMimeType === 'application/json'
                ? 'You are a master STEM educator. Output strict valid JSON only.'
                : 'You are a helpful assistant.'),
          },
          { role: 'user', content: options.prompt },
        ],
        options.preferredProvider || 'zro/deepseek-v4.1-flash',
        Boolean(options.isResearch)
      );
      const timeoutPromise = new Promise<null>((_, reject) => {
        bridgeTimer = setTimeout(() => reject(new Error('Bridge LLM timeout')), timeoutMs);
      });
      const bridgeRes = await Promise.race([bridgePromise, timeoutPromise]);
      if (bridgeRes && bridgeRes.text) {
        const text = bridgeRes.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        if (text) {
          return {
            text,
            provider: bridgeRes.modelUsed || 'kinich-engine',
            model: bridgeRes.modelUsed || 'zro/deepseek-v4.1-flash',
            tokensUsed: bridgeRes.totalTokens || Math.ceil(text.length / 4),
          };
        }
      }
    } catch (err: any) {
      bridgeErrMsg = err?.message || 'Bridge unavailable';
    } finally {
      if (bridgeTimer) clearTimeout(bridgeTimer);
    }
  }

  const externalProviders = getExternalLlmProviders();
  if (bridgeErrMsg && externalProviders.length === 0 && !getGeminiClient()) {
    console.warn('[callAgentLlm] All LLM providers unavailable:', bridgeErrMsg);
  }

  // Try external non-Gemini providers if available

  // Try external non-Gemini providers first if available (skip open circuits unless all are open)
  const healthyProviders = externalProviders.filter((p) => isProviderAvailable(p.name));
  const candidateProviders = healthyProviders.length > 0 ? healthyProviders : externalProviders;

  for (const provider of candidateProviders) {
    const startedAt = Date.now();
    try {
      const messages: Array<{ role: string; content: string }> = [];
      const sysPrompt = options.systemPrompt || (options.responseMimeType === 'application/json' ? 'You are a master STEM tutor. Output strict valid JSON only.' : undefined);
      if (sysPrompt) {
        messages.push({ role: 'system', content: sysPrompt });
      }
      messages.push({ role: 'user', content: options.prompt });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify({
          model: provider.model,
          messages,
          temperature: 0.2,
          max_tokens: 3072,
        }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as any;
        let text = data?.choices?.[0]?.message?.content;
        if (text && typeof text === 'string' && text.trim()) {
          text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          const tokensUsed =
            Number(data?.usage?.total_tokens) ||
            Math.ceil((options.prompt.length + text.length) / 4);
          recordProviderSuccess(provider.name, Date.now() - startedAt);
          return {
            text,
            provider: provider.name,
            model: provider.model,
            tokensUsed,
          };
        }
        recordProviderFailure(provider.name, 'Empty completion response');
      } else {
        const errBody = await res.text().catch(() => '');
        recordProviderFailure(provider.name, `HTTP ${res.status}`);
        console.warn(`[callAgentLlm] Provider ${provider.name} failed with HTTP ${res.status}:`, errBody.slice(0, 200));
      }
    } catch (err: any) {
      recordProviderFailure(provider.name, err);
      console.warn(`[callAgentLlm] Provider ${provider.name} error:`, err?.message);
    }
  }

  // Gemini Fallback
  const gemini = getGeminiClient();
  if (gemini) {
    const contents = options.systemPrompt
      ? `${options.systemPrompt}\n\n${options.prompt}`
      : options.prompt;

    for (const modelName of AGENT_GEMINI_MODELS.filter(isAgentGeminiModelAvailable)) {
      try {
        const llmPromise = gemini.models.generateContent({
          model: modelName,
          contents,
          config: options.responseMimeType
            ? { responseMimeType: options.responseMimeType }
            : undefined,
        });

        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), timeoutMs)
        );
        const resp = await Promise.race([llmPromise, timeoutPromise]);
        if (resp && resp.text) {
          const tokensUsed =
            Number((resp as any).usageMetadata?.totalTokenCount) ||
            Math.ceil((options.prompt.length + resp.text.length) / 4);
          return {
            text: resp.text.trim(),
            provider: 'gemini',
            model: modelName,
            tokensUsed,
          };
        }
      } catch (err: any) {
        recordAgentGeminiError(modelName, err);
      }
    }
  }

  return null;
}

// Format UTC timestamp to IST display string: "Nov 6, 2026 · 11:40 AM"
export function formatToIstDate(dateInput: number | string | Date): string {
  const date =
    typeof dateInput === 'number' || typeof dateInput === 'string'
      ? new Date(dateInput)
      : dateInput;
  if (!date || isNaN(date.getTime())) return '';
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return formatted.replace(', ', ', ').replace(/, ([0-9]{1,2}:)/, ' · $1');
  } catch {
    return date.toISOString().slice(0, 16);
  }
}

// ============================================================================
// VAULT THREADS & MEMORY INDEX STORE (Per User)
// ============================================================================
export const userVaultThreadsMemory = new Map<string, VaultThreadInput[]>(); // key: userId
export const userVaultMemoryIndex = new Map<string, VaultMemoryIndexEntry[]>(); // key: userId

export function getUserVaultThreads(
  userId: string,
  userTier: 'free' | 'spark' | 'fire' = 'free'
): VaultThreadInput[] {
  const threads = userVaultThreadsMemory.get(userId) || [];
  // Free: last 20 threads kept. Spark/Fire: all threads kept.
  if (userTier === 'free') {
    return threads.slice(0, 20);
  }
  return threads;
}

export function saveUserVaultThread(
  userId: string,
  thread: VaultThreadInput,
  userTier: 'free' | 'spark' | 'fire' = 'free'
): VaultThreadInput[] {
  const existing = userVaultThreadsMemory.get(userId) || [];
  const idx = existing.findIndex((t) => t.id === thread.id);
  let updated: VaultThreadInput[];
  if (idx >= 0) {
    updated = [...existing];
    updated[idx] = { ...existing[idx], ...thread, updatedAt: Date.now() };
  } else {
    updated = [thread, ...existing];
  }
  if (userTier === 'free' && updated.length > 20) {
    updated = updated.slice(0, 20);
  }
  userVaultThreadsMemory.set(userId, updated);
  return updated;
}

export function deleteThreadAndWipeMemory(userId: string, threadId: string): void {
  // 1. Remove thread
  const existing = userVaultThreadsMemory.get(userId) || [];
  userVaultThreadsMemory.set(
    userId,
    existing.filter((t) => t.id !== threadId)
  );

  // 2. Wipe indexed memory facts for this thread
  const existingMem = userVaultMemoryIndex.get(userId) || [];
  userVaultMemoryIndex.set(
    userId,
    existingMem.filter((m) => m.threadId !== threadId)
  );
}

export function indexThreadKeyPoints(
  userId: string,
  thread: VaultThreadInput
): VaultMemoryIndexEntry[] {
  const current = userVaultMemoryIndex.get(userId) || [];
  const filtered = current.filter((m) => m.threadId !== thread.id);
  const newEntries: VaultMemoryIndexEntry[] = (thread.keyPoints || []).map((kp, idx) => ({
    id: `mem_${thread.id}_${idx}_${Date.now()}`,
    userId,
    threadId: thread.id,
    type: thread.type,
    title: thread.title,
    keyPointText: kp.text,
    timestamp: kp.timestamp,
    sourceUrl: thread.sourceUrl,
    subject: thread.subject,
    chapter: thread.chapter,
    createdAt: thread.createdAt,
  }));
  const updated = [...newEntries, ...filtered].slice(0, 300);
  userVaultMemoryIndex.set(userId, updated);
  return updated;
}

export function searchVaultMemoryIndex(
  userId: string,
  query: string
): Array<{
  citation: string;
  threadId: string;
  title: string;
  subject: string;
  chapter: string;
  timestamp?: string;
  keyPointText: string;
}> {
  const entries = userVaultMemoryIndex.get(userId) || [];
  if (entries.length === 0 || !query.trim()) return [];
  const cleanQ = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const qTokens = cleanQ.split(/\s+/).filter((t) => t.length >= 3);
  if (qTokens.length === 0) return [];

  const scored: Array<{
    score: number;
    entry: VaultMemoryIndexEntry;
  }> = [];

  for (const entry of entries) {
    const hay = `${entry.title} ${entry.subject} ${entry.chapter} ${entry.keyPointText}`.toLowerCase();
    let score = 0;
    for (const token of qTokens) {
      if (hay.includes(token)) score += 1;
    }
    if (score > 0) {
      scored.push({ score, entry });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 3).map(({ entry }) => {
    const dateFormatted = formatToIstDate(entry.createdAt).split(' · ')[0] || 'past lecture';
    const tsStr = entry.timestamp ? ` (${entry.timestamp})` : '';
    const itemNoun = entry.type === 'youtube' ? 'lecture' : 'study note';
    const citation = `From your ${dateFormatted} ${itemNoun} on ${entry.subject} → ${entry.chapter}${tsStr}: "${entry.keyPointText}"`;
    return {
      citation,
      threadId: entry.threadId,
      title: entry.title,
      subject: entry.subject,
      chapter: entry.chapter,
      timestamp: entry.timestamp,
      keyPointText: entry.keyPointText,
    };
  });
}

export function findDuplicateVaultThread(
  threads: VaultThreadInput[],
  sourceUrl?: string
): VaultThreadInput | null {
  if (!sourceUrl || !sourceUrl.trim()) return null;
  const cleanSource = sourceUrl.trim().toLowerCase().replace(/\/+$/, '');

  // YouTube video ID check
  const ytMatch = cleanSource.match(/(?:v=|\/embed\/|\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
  const targetVideoId = ytMatch ? ytMatch[1] : null;

  for (const t of threads) {
    if (!t.sourceUrl) continue;
    const existingClean = t.sourceUrl.trim().toLowerCase().replace(/\/+$/, '');
    if (existingClean === cleanSource) return t;

    if (targetVideoId) {
      const existingYt = existingClean.match(
        /(?:v=|\/embed\/|\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
      );
      if (existingYt && existingYt[1] === targetVideoId) {
        return t;
      }
    }
  }
  return null;
}

// ============================================================================
// AGENT TOOLS REGISTRY (Reusable wrappers around Kinich capabilities)
// ============================================================================
export const AGENT_TOOLS: Record<
  AgentToolName,
  {
    name: AgentToolName;
    description: string;
    execute: (args: Record<string, any>, context: { vaultItems: VaultItemInput[] }) => Promise<any>;
  }
> = {
  readVault: {
    name: 'readVault',
    description: 'Search and read items from the student’s personal Vault by subject, chapter, type, or keyword.',
    execute: async (args, { vaultItems }) => {
      const query = String(args.query || '').toLowerCase().trim();
      const subject = String(args.subject || '').toLowerCase().trim();
      const filtered = vaultItems.filter((item) => {
        if (subject && !String(item.subject || '').toLowerCase().includes(subject)) return false;
        if (!query) return true;
        const hay = `${item.title} ${item.subject || ''} ${item.chapter || ''} ${(item.tags || []).join(' ')} ${item.content}`.toLowerCase();
        return hay.includes(query);
      });
      return filtered.slice(0, 8).map((i) => ({
        id: i.id,
        type: i.type,
        title: i.title,
        subject: i.subject,
        chapter: i.chapter,
        tags: i.tags,
        timestamps: i.timestamps,
        excerpt: String(i.content || '').slice(0, 400),
      }));
    },
  },
  writeVault: {
    name: 'writeVault',
    description: 'Update Vault item metadata (subject, chapter, tags, related links) or save a new study note.',
    execute: async (args) => ({
      updated: true,
      subject: args.subject,
      chapter: args.chapter,
      tags: args.tags,
    }),
  },
  summarize: {
    name: 'summarize',
    description: 'Condense a long lecture transcript or research report into key academic takeaways.',
    execute: async (args) => {
      const text = String(args.text || '').slice(0, 1500);
      return { summary: text.slice(0, 280) };
    },
  },
  searchWeb: {
    name: 'searchWeb',
    description: 'Run a web search with inline academic citations.',
    execute: async (args) => ({
      query: args.query,
      status: 'delegated_to_kinich_web_search',
    }),
  },
  deepResearch: {
    name: 'deepResearch',
    description: 'Run multi-source cited Deep Research on an academic topic.',
    execute: async (args) => ({
      topic: args.topic,
      status: 'delegated_to_kinich_deep_research',
    }),
  },
  getTranscript: {
    name: 'getTranscript',
    description: 'Fetch timestamped YouTube lecture transcript, chapters, and study breakdown.',
    execute: async (args) => ({
      url: args.url,
      status: 'delegated_to_youtube_study_engine',
    }),
  },
  makeQuiz: {
    name: 'makeQuiz',
    description: 'Generate active-recall multiple-choice quiz questions from Vault content.',
    execute: async (args) => ({
      topic: args.topic,
      status: 'quiz_ready',
    }),
  },
  makeFlashcards: {
    name: 'makeFlashcards',
    description: 'Generate front/back flashcards for SM-2 spaced repetition.',
    execute: async (args) => ({
      topic: args.topic,
      status: 'flashcards_ready',
    }),
  },
};

// ============================================================================
// DETERMINISTIC ACADEMIC CLASSIFIER & LINKER (Instant fallback + ground truth)
// ============================================================================
const SUBJECT_TAXONOMY: Array<{
  subject: string;
  keywords: string[];
  chapters: Array<{ name: string; keywords: string[] }>;
}> = [
  {
    subject: 'Physics',
    keywords: [
      'physics', 'thermodynamics', 'entropy', 'heat', 'carnot', 'quantum', 'mechanics',
      'kinematics', 'newton', 'electromagnetism', 'optics', 'relativity', 'wave', 'circuit',
      'voltage', 'magnetic', 'force', 'momentum', 'energy', 'oscillation', 'fluid', 'boltzmann',
    ],
    chapters: [
      { name: 'Thermodynamics & Heat Engines', keywords: ['thermodynamics', 'entropy', 'heat', 'carnot', 'enthalpy', 'kelvin', 'boltzmann', 'isothermal', 'adiabatic'] },
      { name: 'Quantum Mechanics & Atomic Physics', keywords: ['quantum', 'schrodinger', 'photon', 'planck', 'wavefunction', 'heisenberg', 'atomic', 'orbital'] },
      { name: 'Electromagnetism & Circuits', keywords: ['electromagnetism', 'maxwell', 'circuit', 'voltage', 'current', 'magnetic', 'faraday', 'capacitor', 'inductor'] },
      { name: 'Classical Mechanics & Kinematics', keywords: ['mechanics', 'kinematics', 'newton', 'momentum', 'torque', 'gravity', 'projectile', 'oscillation'] },
      { name: 'Optics & Wave Phenomena', keywords: ['optics', 'refraction', 'diffraction', 'interference', 'lens', 'doppler'] },
    ],
  },
  {
    subject: 'Biology & Life Sciences',
    keywords: [
      'biology', 'cell', 'cellular', 'photosynthesis', 'chloroplast', 'mitochondria', 'atp',
      'dna', 'rna', 'genetics', 'crispr', 'protein', 'enzyme', 'evolution', 'neuroscience',
      'neuron', 'synapse', 'immunology', 'metabolism', 'respiration', 'glycolysis', 'anatomy',
    ],
    chapters: [
      { name: 'Cellular Energetics & Photosynthesis', keywords: ['photosynthesis', 'chloroplast', 'thylakoid', 'calvin', 'respiration', 'mitochondria', 'atp', 'glycolysis', 'krebs'] },
      { name: 'Molecular Genetics & Gene Editing', keywords: ['dna', 'rna', 'transcription', 'translation', 'crispr', 'genome', 'mutation', 'allele', 'chromosome'] },
      { name: 'Neurobiology & Nervous System', keywords: ['neuron', 'synapse', 'axon', 'neurotransmitter', 'brain', 'cortex', 'action potential'] },
      { name: 'Cell Structure & Biochemistry', keywords: ['cell', 'membrane', 'organelle', 'enzyme', 'protein', 'amino acid', 'lipid'] },
    ],
  },
  {
    subject: 'Computer Science & AI',
    keywords: [
      'computer', 'algorithm', 'data structure', 'transformer', 'neural network', 'machine learning',
      'deep learning', 'llm', 'attention', 'python', 'typescript', 'javascript', 'react', 'database',
      'sql', 'operating system', 'distributed', 'compiler', 'graph', 'dynamic programming', 'recursion',
    ],
    chapters: [
      { name: 'Deep Learning & Transformer Architectures', keywords: ['transformer', 'attention', 'llm', 'neural network', 'backpropagation', 'gradient', 'embedding', 'gpt', 'diffusion'] },
      { name: 'Data Structures & Algorithms', keywords: ['algorithm', 'data structure', 'graph', 'tree', 'dynamic programming', 'sorting', 'hash', 'complexity', 'big o'] },
      { name: 'Systems, Databases & Networking', keywords: ['database', 'sql', 'distributed', 'operating system', 'kernel', 'tcp', 'http', 'concurrency', 'cache'] },
      { name: 'Software Engineering & Web Architecture', keywords: ['typescript', 'react', 'javascript', 'python', 'api', 'frontend', 'backend', 'compiler'] },
    ],
  },
  {
    subject: 'Mathematics',
    keywords: [
      'mathematics', 'calculus', 'derivative', 'integral', 'differential', 'linear algebra',
      'matrix', 'eigenvalue', 'vector', 'probability', 'statistics', 'bayes', 'theorem',
      'topology', 'number theory', 'trigonometry', 'polynomial', 'fourier', 'laplace',
    ],
    chapters: [
      { name: 'Calculus & Differential Equations', keywords: ['calculus', 'derivative', 'integral', 'differential', 'limit', 'taylor', 'fourier', 'laplace'] },
      { name: 'Linear Algebra & Vector Spaces', keywords: ['linear algebra', 'matrix', 'matrices', 'eigenvalue', 'eigenvector', 'vector', 'determinant', 'svd'] },
      { name: 'Probability & Statistical Inference', keywords: ['probability', 'statistics', 'bayes', 'distribution', 'variance', 'markov', 'hypothesis'] },
    ],
  },
  {
    subject: 'Chemistry',
    keywords: [
      'chemistry', 'organic', 'inorganic', 'covalent', 'ionic', 'stoichiometry', 'periodic',
      'acid', 'base', 'titration', 'electrochemistry', 'redox', 'kinetics', 'equilibrium',
      'molecule', 'polymer', 'alkane', 'benzene', 'catalyst',
    ],
    chapters: [
      { name: 'Organic Chemistry & Reaction Mechanisms', keywords: ['organic', 'alkane', 'alkene', 'benzene', 'nucleophile', 'electrophile', 'polymer', 'carbonyl'] },
      { name: 'Physical Chemistry & Chemical Kinetics', keywords: ['kinetics', 'equilibrium', 'electrochemistry', 'redox', 'catalyst', 'rate law', 'gibbs'] },
      { name: 'Atomic Structure & Chemical Bonding', keywords: ['covalent', 'ionic', 'periodic', 'orbital', 'hybridization', 'stoichiometry', 'acid', 'base'] },
    ],
  },
  {
    subject: 'Economics, History & Humanities',
    keywords: [
      'economics', 'macroeconomics', 'microeconomics', 'inflation', 'gdp', 'monetary', 'fiscal',
      'market', 'supply', 'demand', 'history', 'civilization', 'empire', 'constitution', 'polity',
      'geopolitics', 'philosophy', 'psychology', 'sociology',
    ],
    chapters: [
      { name: 'Macroeconomics & Monetary Policy', keywords: ['macroeconomics', 'inflation', 'gdp', 'monetary', 'fiscal', 'central bank', 'interest rate'] },
      { name: 'Microeconomics & Market Structure', keywords: ['microeconomics', 'supply', 'demand', 'elasticity', 'monopoly', 'game theory', 'utility'] },
      { name: 'World History, Polity & Governance', keywords: ['history', 'civilization', 'empire', 'constitution', 'polity', 'democracy', 'geopolitics'] },
    ],
  },
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'are', 'was',
  'were', 'what', 'when', 'where', 'which', 'while', 'about', 'through', 'between', 'under',
  'over', 'lecture', 'study', 'video', 'youtube', 'notes', 'summary', 'report', 'question',
  'answer', 'chapter', 'section', 'part', 'introduction', 'overview', 'guide', 'explained',
  'understanding', 'complete', 'course', 'lesson', 'how', 'why', 'does', 'work', 'works',
]);

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  const counts = new Map<string, number>();
  for (const w of words) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([w]) => w);
}

export function classifyAndLinkVaultItemHeuristic(
  item: VaultItemInput,
  existingItems: VaultItemInput[]
): {
  subject: string;
  chapter: string;
  tags: string[];
  linkedItems: Array<{ id: string; title: string; subject: string; chapter: string; reason: string }>;
  sageNote: string;
  memoryFacts: string[];
} {
  const combinedText = `${item.title || ''} ${item.summary || ''} ${item.content || ''} ${(item.tags || []).join(' ')}`.toLowerCase();

  let bestSubject = item.subject && item.subject !== 'General' && item.subject !== 'General Studies'
    ? item.subject
    : 'General Studies';
  let bestChapter = item.chapter && item.chapter !== 'Uncategorized' && item.chapter !== 'Core Concepts'
    ? item.chapter
    : 'Core Concepts';
  let bestSubjectScore = 0;

  for (const entry of SUBJECT_TAXONOMY) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (combinedText.includes(kw)) {
        score += item.title.toLowerCase().includes(kw) ? 4 : 2;
      }
    }
    if (score > bestSubjectScore) {
      bestSubjectScore = score;
      bestSubject = entry.subject;

      let bestChScore = 0;
      let chosenChapter = entry.chapters[0]?.name || 'Core Concepts';
      for (const ch of entry.chapters) {
        let chScore = 0;
        for (const ckw of ch.keywords) {
          if (combinedText.includes(ckw)) {
            chScore += item.title.toLowerCase().includes(ckw) ? 4 : 2;
          }
        }
        if (chScore > bestChScore) {
          bestChScore = chScore;
          chosenChapter = ch.name;
        }
      }
      bestChapter = chosenChapter;
    }
  }

  // If no taxonomy hit, derive a clean Chapter from the title
  if (bestSubjectScore === 0) {
    const cleanTitle = String(item.title || 'Core Study Topic')
      .replace(/^(youtube study|study notes|deep research|saved response)[:\s-]*/i, '')
      .trim();
    const titleWords = cleanTitle.split(/\s+/).slice(0, 5).join(' ');
    if (titleWords.length > 3) {
      bestChapter = titleWords.slice(0, 60);
    }
  }

  // Generate 4–6 clean tags
  const extracted = extractKeywords(`${item.title} ${item.summary || ''} ${item.content.slice(0, 1200)}`);
  const mergedTags = Array.from(
    new Set(
      [
        ...(Array.isArray(item.tags) ? item.tags : []),
        bestSubject.split('&')[0].trim().toLowerCase(),
        ...extracted.slice(0, 5),
      ]
        .map((t) => String(t || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'))
        .filter((t) => t.length >= 3 && t.length <= 28)
    )
  ).slice(0, 6);

  // Find related existing Vault items
  const itemKeywordSet = new Set([...extracted, ...mergedTags]);
  const scoredLinks: Array<{
    item: VaultItemInput;
    score: number;
    sharedTerms: string[];
  }> = [];

  for (const candidate of existingItems) {
    if (!candidate || candidate.id === item.id) continue;
    let score = 0;
    const shared: string[] = [];

    if (candidate.subject && candidate.subject.toLowerCase() === bestSubject.toLowerCase()) {
      score += 3;
    }
    if (candidate.chapter && candidate.chapter.toLowerCase() === bestChapter.toLowerCase()) {
      score += 4;
    }

    const candKeywords = extractKeywords(
      `${candidate.title || ''} ${candidate.subject || ''} ${candidate.chapter || ''} ${(candidate.tags || []).join(' ')} ${String(candidate.content || '').slice(0, 800)}`
    );
    for (const kw of candKeywords) {
      if (itemKeywordSet.has(kw)) {
        score += 2;
        if (!shared.includes(kw)) shared.push(kw);
      }
    }

    if (score >= 3) {
      scoredLinks.push({ item: candidate, score, sharedTerms: shared.slice(0, 3) });
    }
  }

  scoredLinks.sort((a, b) => b.score - a.score);
  const topLinks = scoredLinks.slice(0, 3).map(({ item: linked, sharedTerms }) => ({
    id: linked.id,
    title: linked.title,
    subject: linked.subject || bestSubject,
    chapter: linked.chapter || bestChapter,
    reason:
      sharedTerms.length > 0
        ? `Shares concepts (${sharedTerms.join(', ')}) with your earlier ${linked.type === 'lecture' ? 'lecture' : 'item'} "${linked.title}"`
        : `Related to your earlier ${linked.type === 'lecture' ? 'lecture' : 'study item'} on "${linked.title}"`,
  }));

  const sageNote =
    topLinks.length > 0
      ? `Filed under ${bestSubject} → ${bestChapter}. Related to your earlier ${
           existingItems.find((e) => e.id === topLinks[0].id)?.type === 'lecture' ? 'lecture' : 'study note'
        } on "${topLinks[0].title}".`
      : `Filed under ${bestSubject} → ${bestChapter} with ${mergedTags.length} study tags.`;

  // Extract student memory facts (e.g. exam dates or active study topics)
  const memoryFacts: string[] = [`Studying ${bestSubject}: ${bestChapter}`];
  const examMatch = combinedText.match(/\b(exam|test|midterm|final)\s+(?:on|in|by)\s+([a-z0-9\s,]{3,25})/i);
  if (examMatch) {
    memoryFacts.push(`Upcoming ${examMatch[1]} on ${examMatch[2].trim()}`);
  }
  const weakMatch = combinedText.match(/\b(weak at|struggling with|review|revise)\s+([a-z0-9\s]{3,30})/i);
  if (weakMatch) {
    memoryFacts.push(`Focus area: ${weakMatch[2].trim()}`);
  }

  return {
    subject: bestSubject,
    chapter: bestChapter,
    tags: mergedTags,
    linkedItems: topLinks,
    sageNote,
    memoryFacts,
  };
}

// ============================================================================
// CHEAP ROUTER: Decides which agent (if any) should respond before calling main model
// ============================================================================
export async function routeAgentTrigger(input: {
  trigger: AgentTriggerType;
  message?: string;
  savedItem?: VaultItemInput;
  userTier: 'free' | 'spark' | 'fire';
}): Promise<{
  shouldAct: boolean;
  agentId: PersonalAgentDefinition['id'] | null;
  reason: string;
  routerTokens: number;
}> {
  if (input.trigger === 'on_save') {
    return {
      shouldAct: true,
      agentId: 'sage',
      reason: 'Vault item saved — trigger Sage organizer to assign Subject, Chapter, tags, and link related lectures.',
      routerTokens: 32,
    };
  }

  if (input.trigger === 'on_message') {
    const text = String(input.message || '').toLowerCase().trim();
    if (!text) {
      return { shouldAct: false, agentId: null, reason: 'Empty message', routerTokens: 0 };
    }

    // Fast cheap check before invoking any LLM router
    const mentionsVaultOrDoubt =
      /\b(my vault|saved lecture|earlier lecture|in my notes|timestamp|according to my lecture|doubt buddy|@sage|@doubt|@planner|study plan|exam on|schedule my study|flashcard due)\b/i.test(
        text
      );

    if (!mentionsVaultOrDoubt) {
      return {
        shouldAct: false,
        agentId: null,
        reason: 'Standard chat query — no personal agent intervention required.',
        routerTokens: 18,
      };
    }

    // Cheap model router decision
    if (/\b(study plan|exam on|schedule|day-by-day|planner|@planner)\b/i.test(text)) {
      return {
        shouldAct: true,
        agentId: 'planner',
        reason: 'User asked for an exam study plan or schedule from their Vault.',
        routerTokens: 45,
      };
    }

    return {
      shouldAct: true,
      agentId: 'doubt_buddy',
      reason: 'User asked a question referencing their Vault lectures/notes.',
      routerTokens: 45,
    };
  }

  return { shouldAct: false, agentId: null, reason: 'No matching trigger', routerTokens: 10 };
}

// ============================================================================
// SAGE EXECUTION (Trigger: on_save) — Organizes item & links related Vault items <10s
// ============================================================================
export async function runSageOnSave(input: {
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  item: VaultItemInput;
  existingVaultItems: VaultItemInput[];
  existingMemory?: string[];
}): Promise<{
  subject: string;
  chapter: string;
  tags: string[];
  relatedItemIds: string[];
  linkedItems: Array<{ id: string; title: string; subject: string; chapter: string; reason: string }>;
  sageNote: string;
  agentReply: AgentReplyPayload;
  memoryFacts: string[];
  tokensUsed: number;
}> {
  // Always compute the instant heuristic baseline first so we have a guaranteed <50ms fallback
  const heuristic = classifyAndLinkVaultItemHeuristic(input.item, input.existingVaultItems);

  let subject = heuristic.subject;
  let chapter = heuristic.chapter;
  let tags = heuristic.tags;
  let linkedItems = heuristic.linkedItems;
  let sageNote = heuristic.sageNote;
  let memoryFacts = heuristic.memoryFacts;
  let tokensUsed = 180;

  try {
    const existingSummary = input.existingVaultItems
      .filter((e) => e && e.id !== input.item.id)
      .slice(0, 15)
      .map(
        (e) =>
          `- ID: "${e.id}" | Title: "${e.title}" | Type: ${e.type} | Subject: ${e.subject || 'General'} | Chapter: ${e.chapter || 'General'} | Tags: ${(e.tags || []).join(', ')}`
      )
      .join('\n');

    const prompt = `You are Sage, the personal study Vault organizer on Kinich.
A student just saved a new ${input.item.type} to their Vault:
Title: "${input.item.title}"
Source URL: "${input.item.sourceUrl || 'N/A'}"
Timestamps: ${(input.item.timestamps || []).slice(0, 8).join(' | ') || 'None'}
Content Excerpt:
"""
${String(input.item.content || '').slice(0, 1800)}
"""

Existing items in the student's Vault:
${existingSummary || '(No previous items in Vault yet)'}

Student Memory Facts:
${(input.existingMemory || []).slice(0, 10).join('; ') || 'None yet'}

Return JSON with:
1. "subject": Clean academic discipline (e.g. "Physics", "Biology & Life Sciences", "Computer Science & AI", "Mathematics", "Chemistry", "Economics & History"). If an existing related Vault item already uses a subject, use the exact same subject string so they group together.
2. "chapter": Specific academic chapter/module title (3-6 words, e.g. "Thermodynamics & Heat Engines", "Cellular Energetics & Photosynthesis", "Deep Learning & Transformers").
3. "tags": Array of 4 to 6 lowercase study tags.
4. "relatedIds": Array of up to 3 IDs from the "Existing items in the student's Vault" list that are conceptually related to this new item.
5. "sageNote": A concise 1-2 sentence organizer note for the student. If relatedIds is non-empty, explicitly mention the connection, e.g. "Related to your earlier lecture on [Title] — both cover [concept]."
6. "newMemoryFact": One short fact (<100 chars) about what the student is currently studying or preparing for.`;

    const llmRes = await callAgentLlm({
      prompt,
      responseMimeType: 'application/json',
      timeoutMs: 5500,
    });

    if (llmRes && llmRes.text) {
      const jsonMatch = llmRes.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.subject && String(parsed.subject).trim()) {
          subject = String(parsed.subject).trim().slice(0, 80);
        }
        if (parsed.chapter && String(parsed.chapter).trim()) {
          chapter = String(parsed.chapter).trim().slice(0, 120);
        }
        if (Array.isArray(parsed.tags) && parsed.tags.length > 0) {
          tags = parsed.tags
            .map((t: any) => String(t || '').trim().toLowerCase().slice(0, 28))
            .filter(Boolean)
            .slice(0, 6);
        }
        if (Array.isArray(parsed.relatedIds) && parsed.relatedIds.length > 0) {
          const validRelated = parsed.relatedIds
            .map((rid: any) => input.existingVaultItems.find((e) => e.id === String(rid)))
            .filter(Boolean) as VaultItemInput[];
          if (validRelated.length > 0) {
            linkedItems = validRelated.slice(0, 3).map((r) => ({
              id: r.id,
              title: r.title,
              subject: r.subject || subject,
              chapter: r.chapter || chapter,
              reason: `Related to your earlier ${r.type === 'lecture' ? 'lecture' : 'study item'} on "${r.title}"`,
            }));
          }
        }
        if (parsed.sageNote && String(parsed.sageNote).trim()) {
          sageNote = String(parsed.sageNote).trim().slice(0, 280);
        } else if (linkedItems.length > 0) {
          sageNote = `Organized under ${subject} → ${chapter}. Related to your earlier lecture on "${linkedItems[0].title}".`;
        }
        if (parsed.newMemoryFact && String(parsed.newMemoryFact).trim()) {
          memoryFacts = [String(parsed.newMemoryFact).trim().slice(0, 140), ...memoryFacts];
        }
        tokensUsed = llmRes.tokensUsed || 220;
      }
    }
  } catch {
    // Fall back cleanly to heuristic result
  }

  // Ensure if heuristic found a strong link and LLM missed it, we preserve the link
  if (linkedItems.length === 0 && heuristic.linkedItems.length > 0) {
    linkedItems = heuristic.linkedItems;
    if (!sageNote.toLowerCase().includes('related to')) {
      sageNote = `${sageNote} Related to your earlier lecture on "${linkedItems[0].title}".`.slice(0, 280);
    }
  }

  const updatedFacts = appendAgentMemoryFacts(input.userId, 'sage', memoryFacts, input.existingMemory);
  logAgentTokenUsage(input.userId, 'sage', tokensUsed);

  const agentReply: AgentReplyPayload = {
    id: `agent_sage_${Date.now()}`,
    agentId: 'sage',
    agentName: 'Sage',
    agentRole: 'Vault Organizer',
    content: sageNote,
    subject,
    chapter,
    tags,
    linkedItems,
    toolsUsed: ['readVault', 'writeVault'],
    tokensUsed,
    createdAt: Date.now(),
  };

  return {
    subject,
    chapter,
    tags,
    relatedItemIds: linkedItems.map((l) => l.id),
    linkedItems,
    sageNote,
    agentReply,
    memoryFacts: updatedFacts,
    tokensUsed,
  };
}

// ============================================================================
// ON_MESSAGE AGENT EXECUTION (Doubt Buddy / Planner / Recall)
// ============================================================================
export async function runAgentOnMessage(input: {
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  message: string;
  vaultItems: VaultItemInput[];
  agentMemory?: string[];
}): Promise<{
  acted: boolean;
  agentReply?: AgentReplyPayload;
  memoryFacts?: string[];
  reason?: string;
}> {
  const routeDecision = await routeAgentTrigger({
    trigger: 'on_message',
    message: input.message,
    userTier: input.userTier,
  });

  if (!routeDecision.shouldAct || !routeDecision.agentId) {
    return { acted: false, reason: routeDecision.reason };
  }

  const agentDef = PERSONAL_AGENTS[routeDecision.agentId];
  const relevantVault = await AGENT_TOOLS.readVault.execute(
    { query: input.message },
    { vaultItems: input.vaultItems }
  );

  // Search indexed key points from Reddit-style Vault threads for cross-chat citations
  const memoryCitations = searchVaultMemoryIndex(input.userId, input.message);

  const citations = (Array.isArray(relevantVault) ? relevantVault : [])
    .slice(0, 3)
    .map((v: any) => ({
      vaultItemId: v.id,
      title: v.title,
      timestamp: Array.isArray(v.timestamps) && v.timestamps.length > 0 ? v.timestamps[0] : undefined,
    }));

  let replyContent = '';
  let tokensUsed = routeDecision.routerTokens + 140;
  let toolsUsedList: AgentToolName[] = ['readVault', 'summarize'];

  try {
    const vaultContext = relevantVault
      .map(
        (v: any) =>
          `[${v.title}] (${v.subject} → ${v.chapter}) Timestamps: ${(v.timestamps || []).join(', ') || 'N/A'}\nExcerpt: ${v.excerpt}`
      )
      .join('\n\n');

    const memorySection =
      memoryCitations.length > 0
        ? `\n\nPast Vault Thread Memory (Citations):\n${memoryCitations.map((c) => `- ${c.citation}`).join('\n')}`
        : '';

    const prompt = `Student Vault Context:\n${vaultContext || '(No direct Vault items)'}${memorySection}\n\nStudent Question: "${input.message}"\n\nProvide a concise, helpful academic response (2-4 sentences). If relevant, cite past Vault threads using the exact citation format: "From your [Date in IST] lecture on [Subject] ([timestamp])..."`;

    // Primary: Vercel AI SDK multi-step tool-calling agent
    const sdkReply = await runAiSdkQuickAgentReply({
      agentId: agentDef.id,
      agentName: agentDef.name,
      systemPrompt: agentDef.systemPrompt,
      userPrompt: prompt,
      userId: input.userId,
      userTier: input.userTier,
      vaultItems: input.vaultItems,
      agentMemory: input.agentMemory,
    });

    if (sdkReply && sdkReply.text) {
      replyContent = sdkReply.text.trim();
      tokensUsed += sdkReply.tokensUsed || 220;
      if (sdkReply.toolsUsed.length > 0) {
        toolsUsedList = Array.from(
          new Set([...toolsUsedList, ...(sdkReply.toolsUsed as AgentToolName[])])
        );
      }
      for (const c of sdkReply.citations) {
        if (!citations.some((existing) => existing.vaultItemId === c.vaultItemId)) {
          citations.push({
            vaultItemId: c.vaultItemId,
            title: c.title,
            timestamp: c.timestamp,
          });
        }
      }
    } else {
      const llmRes = await callAgentLlm({
        prompt: `${agentDef.systemPrompt}\n\n${prompt}`,
        timeoutMs: 5500,
      });

      if (llmRes && llmRes.text) {
        replyContent = llmRes.text.trim();
        tokensUsed += llmRes.tokensUsed || 220;
      }
    }
  } catch {}

  if (!replyContent) {
    if (memoryCitations.length > 0) {
      replyContent = `${memoryCitations[0].citation}. Let me know if you want 3 quick active recall questions on this!`;
    } else if (relevantVault.length > 0) {
      const top = relevantVault[0];
      const ts = Array.isArray(top.timestamps) && top.timestamps[0] ? ` at [${top.timestamps[0]}]` : '';
      replyContent = `Based on your saved ${top.type === 'lecture' ? 'lecture' : 'Vault note'} "${top.title}" (${top.subject} → ${top.chapter})${ts}: ${String(top.excerpt || '').slice(0, 220)}...`;
    } else {
      replyContent = `I checked your Vault for relevant lectures and notes. Paste a YouTube link or topic so I can auto-capture it into your Vault and cite your exact timestamps.`;
    }
  }

  logAgentTokenUsage(input.userId, agentDef.id, tokensUsed);
  const facts = getAgentMemoryFacts(input.userId, agentDef.id, input.agentMemory);

  return {
    acted: true,
    memoryFacts: facts,
    agentReply: {
      id: `agent_${agentDef.id}_${Date.now()}`,
      agentId: agentDef.id,
      agentName: agentDef.name,
      agentRole: agentDef.role,
      content: replyContent,
      citations,
      toolsUsed: toolsUsedList,
      tokensUsed,
      createdAt: Date.now(),
    },
  };
}

// ============================================================================
// AUTO-CAPTURE PIPELINE & KEY POINTS EXTRACTION
// ============================================================================
export async function autoCaptureVaultThread(input: {
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  inputType?: VaultThreadType;
  title?: string;
  content: string;
  sourceUrl?: string;
  thumbnail?: string;
  timestamps?: Array<string | { timestamp?: string; timeSec?: number; label?: string; text?: string }>;
  existingThreads?: VaultThreadInput[];
}): Promise<{
  ok: boolean;
  deduplicated: boolean;
  thread: VaultThreadInput;
  initialComments: VaultThreadCommentInput[];
}> {
  const existingThreads =
    Array.isArray(input.existingThreads) && input.existingThreads.length > 0
      ? input.existingThreads
      : getUserVaultThreads(input.userId, input.userTier);

  // 1. Detect Input Type
  let detectedType: VaultThreadType = input.inputType || 'text';
  const urlCandidate = input.sourceUrl || (input.content.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '');

  if (!input.inputType) {
    if (/(?:youtube\.com|youtu\.be)/i.test(urlCandidate || input.content)) {
      detectedType = 'youtube';
    } else if (urlCandidate) {
      detectedType = 'web_link';
    } else if (/\bpdf\b/i.test(input.title || '') || input.content.includes('%PDF')) {
      detectedType = 'pdf';
    } else if (/\bimage\b|\.png|\.jpg|\.webp/i.test(input.title || '') || input.thumbnail) {
      detectedType = 'image';
    } else {
      detectedType = 'text';
    }
  }

  const effectiveUrl = input.sourceUrl || (urlCandidate || undefined);

  // 2. Deduplication: same URL or video ID -> return existing thread
  const duplicate = findDuplicateVaultThread(existingThreads, effectiveUrl);
  if (duplicate) {
    return {
      ok: true,
      deduplicated: true,
      thread: duplicate,
      initialComments: duplicate.comments || [],
    };
  }

  // 3. Key Points Extraction & Heuristic Classification
  const defaultTitle = input.title && input.title.trim()
    ? input.title.trim().slice(0, 200)
    : detectedType === 'youtube'
    ? 'YouTube Study Lecture'
    : detectedType === 'web_link'
    ? 'Web Article Study Note'
    : detectedType === 'pdf'
    ? 'Document Study Breakdown'
    : 'Academic Study Concept';

  const heuristic = classifyAndLinkVaultItemHeuristic(
    {
      id: `temp_${Date.now()}`,
      type: detectedType === 'youtube' ? 'lecture' : 'note',
      title: defaultTitle,
      content: input.content,
      sourceUrl: effectiveUrl,
    },
    []
  );

  let subject = heuristic.subject;
  let chapter = heuristic.chapter;
  let tags = heuristic.tags;
  let tldr = `Key conceptual breakdown of ${defaultTitle} with core academic points.`;
  const keyPoints: VaultKeyPointInput[] = [];

  // Extract initial key points from timestamps or content
  if (Array.isArray(input.timestamps) && input.timestamps.length > 0) {
    input.timestamps.slice(0, 10).forEach((ts: any, i) => {
      const tsStr = typeof ts === 'string' ? ts : ts?.timestamp || ts?.label || '';
      const textVal = typeof ts === 'string' ? ts : ts?.text || ts?.label || 'Key study moment';
      const cleanTs = tsStr.match(/\b\d{1,2}:\d{2}\b/)?.[0] || `0${i}:00`;
      keyPoints.push({
        id: `kp_${i + 1}_${Date.now()}`,
        timestamp: cleanTs,
        text: textVal.replace(/^\[?\d{1,2}:\d{2}\]?\s*[-:]?\s*/, '').slice(0, 200) || `Core concept #${i + 1}`,
        score: 1,
      });
    });
  }

  // If fewer than 5 key points, extract from lines or text
  if (keyPoints.length < 5) {
    const rawLines = input.content
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 25 && !l.startsWith('#') && !l.startsWith('http'));

    for (let i = 0; i < Math.min(8, rawLines.length); i++) {
      if (keyPoints.length >= 8) break;
      const line = rawLines[i].replace(/^[-*•\d.]+\s*/, '').slice(0, 180);
      const fakeTs = detectedType === 'youtube' ? `0${i * 2 + 1}:15` : undefined;
      keyPoints.push({
        id: `kp_${keyPoints.length + 1}_${Date.now()}`,
        timestamp: fakeTs,
        text: line,
        score: 1,
      });
    }
  }

  // If still empty (e.g. short question), formulate from heuristic
  if (keyPoints.length === 0) {
    keyPoints.push(
      { id: `kp_1_${Date.now()}`, timestamp: detectedType === 'youtube' ? '00:00' : undefined, text: `Overview and primary definitions of ${heuristic.chapter}`, score: 1 },
      { id: `kp_2_${Date.now()}`, timestamp: detectedType === 'youtube' ? '02:30' : undefined, text: `Key theoretical mechanism and governing laws in ${heuristic.subject}`, score: 1 },
      { id: `kp_3_${Date.now()}`, timestamp: detectedType === 'youtube' ? '05:15' : undefined, text: `Core active recall takeaways and practice examples`, score: 1 }
    );
  }

  // Attempt LLM key points & TL;DR extraction via multi-provider
  try {
    const extractionPrompt = `You are Sage, the Vault thread auto-capture extractor.
Analyze this student study input:
Type: ${detectedType}
Title: "${defaultTitle}"
URL: "${effectiveUrl || 'N/A'}"
Content:
"""
${input.content.slice(0, 2000)}
"""

Return JSON:
{
  "title": "Clean, descriptive study title (under 80 chars)",
  "tldr": "One concise line summarizing the core learning takeaway (under 160 chars)",
  "subject": "Academic Subject (e.g. Physics, Biology & Life Sciences, Computer Science & AI, Mathematics, Chemistry, Economics)",
  "chapter": "Specific 3-5 word chapter/topic title",
  "tags": ["tag1", "tag2", "tag3", "tag4"],
  "keyPoints": [
    { "text": "Concise key point 1", "timestamp": "mm:ss or null" }
  ]
}`;

    const llmRes = await callAgentLlm({
      prompt: extractionPrompt,
      responseMimeType: 'application/json',
      timeoutMs: 4500,
    });

    if (llmRes && llmRes.text) {
      const parsed = JSON.parse(llmRes.text.match(/\{[\s\S]*\}/)?.[0] || '{}');
      if (parsed.tldr) tldr = String(parsed.tldr).slice(0, 300);
      if (parsed.subject) subject = String(parsed.subject).slice(0, 80);
      if (parsed.chapter) chapter = String(parsed.chapter).slice(0, 120);
      if (Array.isArray(parsed.tags) && parsed.tags.length > 0) {
        tags = parsed.tags.map((t: any) => String(t).toLowerCase().slice(0, 28)).slice(0, 6);
      }
      if (Array.isArray(parsed.keyPoints) && parsed.keyPoints.length >= 3) {
        keyPoints.length = 0;
        parsed.keyPoints.slice(0, 10).forEach((kp: any, i: number) => {
          keyPoints.push({
            id: `kp_${i + 1}_${Date.now()}`,
            text: String(kp.text || kp).slice(0, 220),
            timestamp: kp.timestamp ? String(kp.timestamp).slice(0, 10) : undefined,
            score: 1,
          });
        });
      }
    }
  } catch {}

  const threadId = `vth_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowUtc = Date.now();

  // Initial Agent Comments (Sage auto-filing + Recall active recall)
  const sageComment: VaultThreadCommentInput = {
    id: `cm_${Date.now()}_sage`,
    threadId,
    author: 'sage',
    authorName: 'Sage',
    text: `Filed under ${subject} → ${chapter} with ${tags.length} study tags. Key points extracted and permanently indexed in your Vault memory for future chats.`,
    createdAt: nowUtc,
    score: 1,
    parentId: null,
  };

  const recallComment: VaultThreadCommentInput = {
    id: `cm_${Date.now() + 1000}_recall`,
    threadId,
    author: 'recall',
    authorName: 'Recall',
    text: `Active Recall Checkpoint: 3 SM-2 spaced repetition flashcards generated from "${keyPoints[0]?.text || defaultTitle}". Review due in 24 hours.`,
    createdAt: nowUtc + 1000,
    score: 1,
    parentId: null,
  };

  const initialComments = [sageComment, recallComment];

  const thread: VaultThreadInput = {
    id: threadId,
    userId: input.userId,
    type: detectedType,
    title: defaultTitle,
    sourceUrl: effectiveUrl,
    thumbnail: input.thumbnail,
    tldr,
    keyPoints,
    subject,
    chapter,
    tags,
    createdAt: nowUtc,
    updatedAt: nowUtc,
    pinned: false,
    score: 1,
    commentCount: initialComments.length,
    comments: initialComments,
  };

  // Save in memory store
  saveUserVaultThread(input.userId, thread, input.userTier);
  // Index key points for agent memory recall & cross-chat citations
  indexThreadKeyPoints(input.userId, thread);

  return {
    ok: true,
    deduplicated: false,
    thread,
    initialComments,
  };
}

// ============================================================================
// EXPRESS ROUTES (/api/agents/* & /api/vault/*)
// ============================================================================
export function registerAgentFrameworkRoutes(app: Express) {
  // GET /api/agents/status — returns agent registry, daily token caps, current usage, and memory
  app.get('/api/agents/status', (req: Request, res: Response) => {
    const userId = req.auth?.uid || req.firebaseUid || 'guest';
    const userTier =
      userId !== 'guest' ? getEffectiveServerUserPlan(userId).plan : 'free';
    const usage = getUserAgentUsage(userId);
    const dailyTokenCap = DAILY_AGENT_TOKEN_CAPS[userTier] || DAILY_AGENT_TOKEN_CAPS.free;
    const dailyCallCap = DAILY_AGENT_CALL_CAPS[userTier] || DAILY_AGENT_CALL_CAPS.free;

    res.json({
      agents: Object.values(PERSONAL_AGENTS),
      tier: userTier,
      usage: {
        date: usage.date,
        totalTokensUsed: usage.totalTokensUsed,
        totalCallsCount: usage.totalCallsCount,
        dailyTokenCap,
        dailyCallCap,
        byAgent: usage.byAgent,
      },
      memory: {
        sage: getAgentMemoryFacts(userId, 'sage'),
        doubt_buddy: getAgentMemoryFacts(userId, 'doubt_buddy'),
        planner: getAgentMemoryFacts(userId, 'planner'),
      },
    });
  });

  // POST /api/agents/on-save — Router + Sage auto-organizer when a Vault item is saved
  app.post('/api/agents/on-save', async (req: Request, res: Response) => {
    try {
      const userId =
        req.auth?.uid ||
        req.firebaseUid ||
        String(req.body?.clientSessionId || 'anon_student');
      const clientPlan = req.body?.userTier as 'free' | 'spark' | 'fire' | undefined;
      const verifiedPlan =
        req.auth?.uid || req.firebaseUid
          ? getEffectiveServerUserPlan(req.auth?.uid || req.firebaseUid).plan
          : 'free';
      const effectiveTier: 'free' | 'spark' | 'fire' =
        verifiedPlan === 'fire' || clientPlan === 'fire'
          ? 'fire'
          : verifiedPlan === 'spark' || clientPlan === 'spark'
          ? 'spark'
          : 'free';

      const usage = getUserAgentUsage(userId);
      const dailyTokenCap = DAILY_AGENT_TOKEN_CAPS[effectiveTier];
      if (usage.totalTokensUsed >= dailyTokenCap) {
        return res.status(429).json({
          error: 'Daily agent token cap reached for your current tier.',
          dailyTokenCap,
          totalTokensUsed: usage.totalTokensUsed,
        });
      }

      const item = req.body?.item as VaultItemInput | undefined;
      if (!item || !item.title) {
        return res.status(400).json({ error: 'Missing Vault item payload.' });
      }

      const existingVaultItems = Array.isArray(req.body?.existingVaultItems)
        ? (req.body.existingVaultItems as VaultItemInput[])
        : [];
      const existingMemory = Array.isArray(req.body?.agentMemory)
        ? (req.body.agentMemory as string[])
        : undefined;

      // Cheap router check first
      const route = await routeAgentTrigger({
        trigger: 'on_save',
        savedItem: item,
        userTier: effectiveTier,
      });

      const result = await runSageOnSave({
        userId,
        userTier: effectiveTier,
        item,
        existingVaultItems,
        existingMemory,
      });

      const updatedUsage = getUserAgentUsage(userId);
      return res.json({
        ok: true,
        router: route,
        ...result,
        usage: {
          totalTokensUsed: updatedUsage.totalTokensUsed,
          dailyTokenCap,
          byAgent: updatedUsage.byAgent,
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        error: error?.message || 'Sage agent organization failed.',
      });
    }
  });

  // POST /api/agents/on-message — Cheap router + personal agent card response in chat thread
  app.post('/api/agents/on-message', async (req: Request, res: Response) => {
    try {
      const userId =
        req.auth?.uid ||
        req.firebaseUid ||
        String(req.body?.clientSessionId || 'anon_student');
      const clientPlan = req.body?.userTier as 'free' | 'spark' | 'fire' | undefined;
      const verifiedPlan =
        req.auth?.uid || req.firebaseUid
          ? getEffectiveServerUserPlan(req.auth?.uid || req.firebaseUid).plan
          : 'free';
      const effectiveTier: 'free' | 'spark' | 'fire' =
        verifiedPlan === 'fire' || clientPlan === 'fire'
          ? 'fire'
          : verifiedPlan === 'spark' || clientPlan === 'spark'
          ? 'spark'
          : 'free';

      if (effectiveTier === 'free') {
        return res.json({
          acted: false,
          reason: 'Personal chat agents require Spark or Fire tier.',
        });
      }

      const usage = getUserAgentUsage(userId);
      const dailyTokenCap = DAILY_AGENT_TOKEN_CAPS[effectiveTier];
      if (usage.totalTokensUsed >= dailyTokenCap) {
        return res.json({
          acted: false,
          reason: 'Daily agent token cap reached.',
        });
      }

      const message = String(req.body?.message || '');
      const vaultItems = Array.isArray(req.body?.vaultItems)
        ? (req.body.vaultItems as VaultItemInput[])
        : [];
      const agentMemory = Array.isArray(req.body?.agentMemory)
        ? (req.body.agentMemory as string[])
        : undefined;

      const result = await runAgentOnMessage({
        userId,
        userTier: effectiveTier,
        message,
        vaultItems,
        agentMemory,
      });

      return res.json({
        ok: true,
        ...result,
        usage: {
          totalTokensUsed: getUserAgentUsage(userId).totalTokensUsed,
          dailyTokenCap,
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        acted: false,
        error: error?.message || 'Agent router error',
      });
    }
  });

  // POST /api/agents/memory — Add or update per-user per-agent memory facts (capped at 50)
  app.post('/api/agents/memory', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.body?.clientSessionId || 'anon_student');
    const agentId = String(req.body?.agentId || 'sage');
    const facts = Array.isArray(req.body?.facts) ? req.body.facts : [];
    const updated = appendAgentMemoryFacts(userId, agentId, facts);
    res.json({
      ok: true,
      agentId,
      facts: updated,
      count: updated.length,
      cap: 50,
    });
  });

  // ==========================================================================
  // VAULT THREADS (REDDIT-STYLE AUTO-CAPTURE, COMMENTS, VOTING & MEMORY SEARCH)
  // ==========================================================================

  // POST /api/vault/auto-capture — Auto-captures YouTube, web link, PDF, image, or text as a Vault thread
  app.post('/api/vault/auto-capture', async (req: Request, res: Response) => {
    try {
      const isGuest = !req.auth?.uid && !req.firebaseUid && req.body?.isGuest === true;
      if (isGuest) {
        return res.json({
          ok: true,
          isGuest: true,
          message: 'Sign in to keep this in your Vault',
        });
      }

      const userId =
        req.auth?.uid ||
        req.firebaseUid ||
        String(req.body?.userId || req.body?.clientSessionId || 'anon_student');

      const verifiedPlan =
        req.auth?.uid || req.firebaseUid
          ? getEffectiveServerUserPlan(req.auth?.uid || req.firebaseUid).plan
          : 'free';
      const effectiveTier = (req.body?.userTier || verifiedPlan) as 'free' | 'spark' | 'fire';

      const result = await autoCaptureVaultThread({
        userId,
        userTier: effectiveTier,
        inputType: req.body?.inputType,
        title: req.body?.title,
        content: String(req.body?.content || ''),
        sourceUrl: req.body?.sourceUrl,
        thumbnail: req.body?.thumbnail,
        timestamps: req.body?.timestamps,
        existingThreads: req.body?.existingThreads,
      });

      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Auto-capture failed' });
    }
  });

  // GET /api/vault/threads — Get threads for user (Free: 20 cap, Spark/Fire: unlimited)
  app.get('/api/vault/threads', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.query?.userId || 'anon_student');
    const verifiedPlan =
      req.auth?.uid || req.firebaseUid
        ? getEffectiveServerUserPlan(req.auth?.uid || req.firebaseUid).plan
        : 'free';
    const threads = getUserVaultThreads(userId, verifiedPlan);
    res.json({ ok: true, threads, tier: verifiedPlan });
  });

  // POST /api/vault/threads — Save or update a Vault thread
  app.post('/api/vault/threads', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.body?.userId || req.body?.clientSessionId || 'anon_student');
    const thread = req.body?.thread as VaultThreadInput;
    if (!thread || !thread.id) {
      return res.status(400).json({ ok: false, error: 'Missing thread payload' });
    }
    const verifiedPlan =
      req.auth?.uid || req.firebaseUid
        ? getEffectiveServerUserPlan(req.auth?.uid || req.firebaseUid).plan
        : 'free';
    const updated = saveUserVaultThread(userId, thread, verifiedPlan);
    indexThreadKeyPoints(userId, thread);
    res.json({ ok: true, threads: updated });
  });

  // DELETE /api/vault/threads/:id — "forget this": wipes thread and all its indexed key points from memory
  app.delete('/api/vault/threads/:id', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.query?.userId || req.body?.userId || 'anon_student');
    const threadId = req.params.id;
    deleteThreadAndWipeMemory(userId, threadId);
    res.json({ ok: true, threadId, forgotten: true });
  });

  // POST /api/vault/threads/:id/comments — Add a user or agent reply comment
  app.post('/api/vault/threads/:id/comments', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.body?.userId || req.body?.clientSessionId || 'anon_student');
    const threadId = req.params.id;
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ ok: false, error: 'Comment text is required' });
    }

    const threads = userVaultThreadsMemory.get(userId) || [];
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) {
      return res.status(404).json({ ok: false, error: 'Thread not found' });
    }

    const newComment: VaultThreadCommentInput = {
      id: `cm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      threadId,
      userId,
      author: String(req.body?.author || 'user'),
      authorName: String(req.body?.authorName || 'Student'),
      authorAvatar: req.body?.authorAvatar,
      text,
      createdAt: Date.now(),
      parentId: req.body?.parentId || null,
      score: 1,
    };

    thread.comments = [...(thread.comments || []), newComment];
    thread.commentCount = thread.comments.length;
    thread.updatedAt = Date.now();
    userVaultThreadsMemory.set(userId, threads);

    res.json({ ok: true, comment: newComment, commentCount: thread.commentCount });
  });

  // POST /api/vault/threads/:id/vote — Upvote or downvote thread or key point
  app.post('/api/vault/threads/:id/vote', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.body?.userId || req.body?.clientSessionId || 'anon_student');
    const threadId = req.params.id;
    const delta = Number(req.body?.delta) || 1; // +1 or -1
    const keyPointId = req.body?.keyPointId as string | undefined;

    const threads = userVaultThreadsMemory.get(userId) || [];
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) {
      return res.status(404).json({ ok: false, error: 'Thread not found' });
    }

    if (keyPointId) {
      const kp = (thread.keyPoints || []).find((k) => k.id === keyPointId);
      if (kp) {
        kp.score = (kp.score || 0) + delta;
      }
    } else {
      thread.score = (thread.score || 0) + delta;
    }
    userVaultThreadsMemory.set(userId, threads);
    res.json({ ok: true, threadScore: thread.score });
  });

  // POST /api/vault/threads/:id/comments/:commentId/vote — Upvote/downvote comment
  app.post('/api/vault/threads/:id/comments/:commentId/vote', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.body?.userId || req.body?.clientSessionId || 'anon_student');
    const threadId = req.params.id;
    const commentId = req.params.commentId;
    const delta = Number(req.body?.delta) || 1;

    const threads = userVaultThreadsMemory.get(userId) || [];
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) {
      return res.status(404).json({ ok: false, error: 'Thread not found' });
    }

    const comment = (thread.comments || []).find((c) => c.id === commentId);
    if (!comment) {
      return res.status(404).json({ ok: false, error: 'Comment not found' });
    }
    comment.score = (comment.score || 0) + delta;
    userVaultThreadsMemory.set(userId, threads);
    res.json({ ok: true, commentScore: comment.score });
  });

  // GET /api/vault/memory/search — Searches past threads memory index
  app.get('/api/vault/memory/search', (req: Request, res: Response) => {
    const userId =
      req.auth?.uid ||
      req.firebaseUid ||
      String(req.query?.userId || 'anon_student');
    const query = String(req.query?.q || '');
    const citations = searchVaultMemoryIndex(userId, query);
    res.json({ ok: true, citations });
  });

  // Register Study Loop (Phases A, B, C, D) routes
  registerStudyLoopRoutes(app);
}

// ============================================================================
// KINICH STUDY LOOP (PHASES A, B, C, D) — SERVER-AUTHORITATIVE ENGINE
// ============================================================================

export interface StudyLoopTierLimits {
  tier: 'free' | 'spark' | 'fire';
  maxExams: number;
  dailyRecallReviews: number;
  autoPlanEnabled: boolean;
  weakTopicDrillsPerDay: number;
  pdfMaxPages: number;
  dailyUploads: number;
  dailySnapSolves: number;
  audioRecapFullAccess: boolean;
  audioRecapMaxSeconds: number;
}

export const STUDY_LOOP_TIER_LIMITS: Record<'free' | 'spark' | 'fire', StudyLoopTierLimits> = {
  free: {
    tier: 'free',
    maxExams: 10,
    dailyRecallReviews: 30,
    autoPlanEnabled: true,
    weakTopicDrillsPerDay: 10,
    pdfMaxPages: 50,
    dailyUploads: 10,
    dailySnapSolves: 10,
    audioRecapFullAccess: false,
    audioRecapMaxSeconds: 30,
  },
  spark: {
    tier: 'spark',
    maxExams: 5,
    dailyRecallReviews: 150,
    autoPlanEnabled: true,
    weakTopicDrillsPerDay: 15,
    pdfMaxPages: 150,
    dailyUploads: 50,
    dailySnapSolves: 40,
    audioRecapFullAccess: true,
    audioRecapMaxSeconds: 300,
  },
  fire: {
    tier: 'fire',
    maxExams: 20,
    dailyRecallReviews: 500,
    autoPlanEnabled: true,
    weakTopicDrillsPerDay: 50,
    pdfMaxPages: 300,
    dailyUploads: 200,
    dailySnapSolves: 150,
    audioRecapFullAccess: true,
    audioRecapMaxSeconds: 300,
  },
};

interface StudyLoopDailyUsageCounter {
  dateIst: string;
  recallReviewsUsed: number;
  weakDrillsUsed: number;
  uploadsUsed: number;
  snapSolvesUsed: number;
  examsCount: number;
}

const studyLoopUsageLedger = new Map<string, StudyLoopDailyUsageCounter>();
const uploadStudyCacheByHash = new Map<string, any>();
const audioRecapCache = new Map<string, any>();
const translationExplainCache = new Map<string, string>();

export function getCurrentIstDateString(ts = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(ts));
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    const istDate = new Date(ts + 5.5 * 3600 * 1000);
    return istDate.toISOString().slice(0, 10);
  }
}

function getStudyLoopRateKey(req: Request): {
  rateKey: string;
  uid: string;
  isGuest: boolean;
  tier: 'free' | 'spark' | 'fire';
} {
  const authUid = req.auth?.uid || req.firebaseUid || '';
  const isAnon = Boolean((req.auth as any)?.firebase?.sign_in_provider === 'anonymous');
  const rawIp =
    (String(req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim() ||
    req.socket?.remoteAddress ||
    'unknown_ip';
  const clientUid = String(req.body?.userId || req.query?.userId || 'guest').slice(0, 64);

  if (authUid && !isAnon && !authUid.startsWith('guest_')) {
    const serverPlan = getEffectiveServerUserPlan(authUid).plan;
    const clientTier = req.body?.userTier || req.query?.userTier;
    const tier: 'free' | 'spark' | 'fire' =
      serverPlan === 'fire' || clientTier === 'fire'
        ? 'fire'
        : serverPlan === 'spark' || clientTier === 'spark'
        ? 'spark'
        : 'free';
    return {
      rateKey: `uid:${authUid}`,
      uid: authUid,
      isGuest: false,
      tier,
    };
  }

  return {
    rateKey: `guest:${clientUid}:${rawIp}`,
    uid: authUid || clientUid || 'guest',
    isGuest: true,
    tier: 'free',
  };
}

function getOrInitStudyLoopUsage(rateKey: string): StudyLoopDailyUsageCounter {
  const todayIst = getCurrentIstDateString();
  const existing = studyLoopUsageLedger.get(rateKey);
  if (!existing || existing.dateIst !== todayIst) {
    const fresh: StudyLoopDailyUsageCounter = {
      dateIst: todayIst,
      recallReviewsUsed: 0,
      weakDrillsUsed: 0,
      uploadsUsed: 0,
      snapSolvesUsed: 0,
      examsCount: existing?.examsCount || 0,
    };
    studyLoopUsageLedger.set(rateKey, fresh);
    return fresh;
  }
  return existing;
}

export function buildIstExamAutoPlan(
  examDateStr: string,
  chapters: string[],
  completedDates: string[] = []
): {
  daysRemaining: number;
  planDays: Array<{
    dateIst: string;
    dayNumber: number;
    isFullRevision: boolean;
    chapters: string[];
    completed: boolean;
  }>;
} {
  const todayIst = getCurrentIstDateString();
  const cleanChapters = (Array.isArray(chapters) ? chapters : [])
    .map((c) => String(c || '').trim())
    .filter(Boolean);
  if (cleanChapters.length === 0) {
    cleanChapters.push('Core Concepts & Definitions', 'Problem Solving & Applications');
  }

  const [ty, tm, td] = todayIst.split('-').map(Number);
  const [ey, em, ed] = String(examDateStr || todayIst)
    .slice(0, 10)
    .split('-')
    .map(Number);

  const startUtc = Date.UTC(ty || 2026, (tm || 1) - 1, td || 1);
  const endUtc = Date.UTC(ey || ty || 2026, (em || tm || 1) - 1, ed || td || 1);
  const diffDays = Math.max(1, Math.min(180, Math.round((endUtc - startUtc) / 86400000)));

  const completedSet = new Set(completedDates);
  const planDays: Array<{
    dateIst: string;
    dayNumber: number;
    isFullRevision: boolean;
    chapters: string[];
    completed: boolean;
  }> = [];

  // Reserve the last 2 days for Full Revision whenever total days >= 3 (or last 1 day if 2 days left)
  const revisionDaysCount = diffDays >= 3 ? 2 : diffDays === 2 ? 1 : 0;
  const studyDaysCount = Math.max(1, diffDays - revisionDaysCount);

  for (let i = 0; i < diffDays; i++) {
    const dayUtc = new Date(startUtc + i * 86400000);
    const dateIst = dayUtc.toISOString().slice(0, 10);
    const isFullRevision = i >= studyDaysCount;

    let dayChapters: string[] = [];
    if (isFullRevision) {
      dayChapters = [
        `Full Syllabus Revision (${cleanChapters.length} chapters)`,
        'High-Yield Weak Spots & Active Recall Mock Drill',
      ];
    } else {
      // Spread chapters evenly across studyDaysCount
      if (cleanChapters.length <= studyDaysCount) {
        const chIdx = Math.min(
          cleanChapters.length - 1,
          Math.floor((i * cleanChapters.length) / studyDaysCount)
        );
        dayChapters = [cleanChapters[chIdx]];
      } else {
        const startIdx = Math.floor((i * cleanChapters.length) / studyDaysCount);
        const endIdx = Math.max(
          startIdx + 1,
          Math.floor(((i + 1) * cleanChapters.length) / studyDaysCount)
        );
        dayChapters = cleanChapters.slice(startIdx, endIdx);
      }
    }

    planDays.push({
      dateIst,
      dayNumber: i + 1,
      isFullRevision,
      chapters: dayChapters,
      completed: completedSet.has(dateIst),
    });
  }

  return {
    daysRemaining: diffDays,
    planDays,
  };
}

export function computeSm2GradeServer(
  card: {
    ease?: number;
    interval?: number;
    repetitions?: number;
    wrongCount?: number;
    correctCount?: number;
  },
  grade: 'again' | 'hard' | 'good' | 'easy',
  nowMs = Date.now()
): {
  ease: number;
  interval: number;
  repetitions: number;
  dueAt: number;
  wrongCount: number;
  correctCount: number;
} {
  let ease = Math.max(1.3, Math.min(4.0, Number(card.ease) || 2.5));
  let interval = Math.max(0, Math.floor(Number(card.interval) || 0));
  let repetitions = Math.max(0, Math.floor(Number(card.repetitions) || 0));
  let wrongCount = Math.max(0, Math.floor(Number(card.wrongCount) || 0));
  let correctCount = Math.max(0, Math.floor(Number(card.correctCount) || 0));

  if (grade === 'again') {
    repetitions = 0;
    interval = 0; // Due again today (in 10 minutes)
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    wrongCount += 1;
    return {
      ease,
      interval,
      repetitions,
      dueAt: nowMs + 10 * 60 * 1000,
      wrongCount,
      correctCount,
    };
  }

  correctCount += 1;
  if (grade === 'hard') {
    repetitions += 1;
    interval = interval <= 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
    ease = Math.max(1.3, Number((ease - 0.15).toFixed(2)));
  } else if (grade === 'good') {
    repetitions += 1;
    if (repetitions === 1) interval = 1;
    else if (repetitions === 2) interval = 3;
    else interval = Math.max(4, Math.round(interval * ease));
  } else {
    // easy
    repetitions += 1;
    if (repetitions === 1) interval = 4;
    else interval = Math.max(5, Math.round(interval * ease * 1.3));
    ease = Math.min(3.5, Number((ease + 0.15).toFixed(2)));
  }

  const dueAt = nowMs + interval * 86400 * 1000;
  return {
    ease,
    interval,
    repetitions,
    dueAt,
    wrongCount,
    correctCount,
  };
}

export function registerStudyLoopRoutes(app: Express) {
  // GET /api/study-loop/limits — Server-authoritative tier limits & daily usage in IST
  app.get('/api/study-loop/limits', (req: Request, res: Response) => {
    const { rateKey, uid, isGuest, tier } = getStudyLoopRateKey(req);
    const usage = getOrInitStudyLoopUsage(rateKey);
    const limits = STUDY_LOOP_TIER_LIMITS[tier];
    res.json({
      ok: true,
      uid,
      isGuest,
      tier,
      todayIst: getCurrentIstDateString(),
      limits,
      usage,
    });
  });

  // POST /api/study-loop/exams/plan — Validates exam creation against tier cap and computes IST Auto Plan
  app.post('/api/study-loop/exams/plan', (req: Request, res: Response) => {
    try {
      const { rateKey, isGuest, tier } = getStudyLoopRateKey(req);
      const usage = getOrInitStudyLoopUsage(rateKey);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];

      const existingExamsCount = Math.max(0, Number(req.body?.existingExamsCount || 0));
      const isExistingExamUpdate = Boolean(req.body?.isUpdate);

      if (!isExistingExamUpdate && existingExamsCount >= limits.maxExams) {
        return res.status(403).json({
          ok: false,
          code: 'EXAM_LIMIT_REACHED',
          error: `Your ${limits.tier.toUpperCase()} tier supports up to ${limits.maxExams} active exam${limits.maxExams === 1 ? '' : 's'}. Upgrade to Spark or Fire to track more exams and unlock full Auto Plan.`,
          limits,
        });
      }

      const name = String(req.body?.name || 'Upcoming Exam').trim().slice(0, 120);
      const examDate = String(req.body?.examDate || getCurrentIstDateString()).slice(0, 10);
      const chapters = Array.isArray(req.body?.chapters)
        ? req.body.chapters.map((c: any) => String(c || '').trim()).filter(Boolean)
        : [];
      const completedDates = Array.isArray(req.body?.completedDates)
        ? req.body.completedDates.map(String)
        : [];

      const planResult = buildIstExamAutoPlan(examDate, chapters, completedDates);
      usage.examsCount = isExistingExamUpdate ? existingExamsCount : existingExamsCount + 1;
      studyLoopUsageLedger.set(rateKey, usage);

      return res.json({
        ok: true,
        isGuest,
        tier,
        name,
        examDate,
        daysRemaining: planResult.daysRemaining,
        planDays: planResult.planDays,
        autoPlanEnabled: limits.autoPlanEnabled,
        limits,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not build exam study plan.',
      });
    }
  });

  // POST /api/study-loop/cards/grade — Server-enforced SM-2 grading + daily Recall cap
  app.post('/api/study-loop/cards/grade', (req: Request, res: Response) => {
    try {
      const { rateKey, isGuest, tier } = getStudyLoopRateKey(req);
      const usage = getOrInitStudyLoopUsage(rateKey);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];

      if (usage.recallReviewsUsed >= limits.dailyRecallReviews) {
        return res.status(429).json({
          ok: false,
          code: 'DAILY_RECALL_CAP_REACHED',
          error: `You've completed your ${limits.dailyRecallReviews} daily Recall reviews on the ${limits.tier.toUpperCase()} tier for today (${usage.dateIst} IST). Upgrade to Spark or Fire for higher daily revision caps.`,
          usage,
          limits,
        });
      }

      const rawGrade = String(req.body?.grade || 'good').toLowerCase();
      const grade: 'again' | 'hard' | 'good' | 'easy' =
        rawGrade === 'again' || rawGrade === 'hard' || rawGrade === 'easy' ? rawGrade : 'good';

      const cardInput = req.body?.card || {};
      const updatedMetrics = computeSm2GradeServer(cardInput, grade, Date.now());

      usage.recallReviewsUsed += 1;
      studyLoopUsageLedger.set(rateKey, usage);

      return res.json({
        ok: true,
        isGuest,
        tier,
        grade,
        cardMetrics: updatedMetrics,
        usage,
        limits,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not record card grade.',
      });
    }
  });

  // POST /api/study-loop/weak-spots/practice — Generates 5 new questions on a weak chapter only
  app.post('/api/study-loop/weak-spots/practice', async (req: Request, res: Response) => {
    try {
      const { rateKey, tier } = getStudyLoopRateKey(req);
      const usage = getOrInitStudyLoopUsage(rateKey);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];

      if (usage.weakDrillsUsed >= limits.weakTopicDrillsPerDay) {
        return res.status(429).json({
          ok: false,
          code: 'WEAK_DRILL_CAP_REACHED',
          error: `You've used your ${limits.weakTopicDrillsPerDay} daily weak-topic practice drills on the ${limits.tier.toUpperCase()} tier. Upgrade to Spark or Fire for more targeted practice drills.`,
          usage,
          limits,
        });
      }

      const chapter = String(req.body?.chapter || 'Core Concepts').trim().slice(0, 120);
      const subject = String(req.body?.subject || 'General Studies').trim().slice(0, 80);
      const examName = String(req.body?.examName || '').trim().slice(0, 100);
      const existingContext = String(req.body?.contextNotes || '').trim().slice(0, 1200);

      const prompt = `You are Recall, Kinich's academic exam drill generator.
Generate exactly 5 high-yield multiple-choice practice questions strictly focused on the weak chapter "${chapter}" in subject "${subject}"${examName ? ` for the exam "${examName}"` : ''}.
${existingContext ? `Reference study notes:\n${existingContext}\n` : ''}
Rules:
- Strictly educational, accurate, and SFW.
- Each question must have 4 clear, plausible options, correctIndex (0-3), and a concise 1-2 sentence explanation.
- Do NOT include timestamps (like [00:00] or 12:34), "according to the video", "the speaker", "on Page X", or placeholder options like "Option A".
Return ONLY valid JSON:
{
  "questions": [
    {
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "correctIndex": 0,
      "explanation": "..."
    }
  ]
}`;

      const hasDisallowedText = (val: string): boolean => {
        const s = String(val || '').trim();
        if (!s) return true;
        return (
          /\[\d{1,2}:\d{2}(?::\d{2})?\]/.test(s) ||
          /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(s) ||
          /\(t=\d+s\)/i.test(s) ||
          /\baccording to (?:the )?(?:video|lecture|transcript|speaker|page\s*\d+)\b/i.test(s) ||
          /\b(?:the speaker|the lecturer|the narrator|the presenter|in this video|in the video|from the video|cited from page)\b/i.test(s) ||
          /\[(music|applause|laughter|inaudible|silence)\]/i.test(s) ||
          />>/.test(s) ||
          /^option [a-d]$/i.test(s) ||
          /What is the key takeaway presented on Page/i.test(s) ||
          /Which mechanism or claim is established/i.test(s)
        );
      };

      const WeakPracticeQuestionSchema = z.object({
        question: z.string().trim().min(10).max(400),
        options: z.tuple([
          z.string().trim().min(1).max(200),
          z.string().trim().min(1).max(200),
          z.string().trim().min(1).max(200),
          z.string().trim().min(1).max(200),
        ]),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().trim().min(8).max(400),
      });
      const WeakPracticeResponseSchema = z.object({
        questions: z.array(WeakPracticeQuestionSchema).min(5),
      });

      let generatedQuestions: Array<{
        id: string;
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
        chapter: string;
        subject: string;
      }> = [];
      let lastFailure = 'LLM did not return 5 valid multiple-choice questions.';

      for (let attempt = 1; attempt <= 2; attempt++) {
        const attemptPrompt =
          attempt === 1
            ? prompt
            : `${prompt}\n\nRETRY REQUIRED (previous output failed: ${lastFailure}). Return strictly valid JSON with 5 clean questions, 4 distinct non-placeholder options each, and no timestamps or speaker references.`;

        const llmRes = await callAgentLlm({
          prompt: attemptPrompt,
          responseMimeType: 'application/json',
          timeoutMs: 16000,
        });

        if (!llmRes?.text) {
          lastFailure = 'Empty response from AI provider.';
          continue;
        }

        try {
          const parsedJson = safeExtractJsonObject(llmRes.text);
          const validated = WeakPracticeResponseSchema.safeParse(parsedJson);
          if (!validated.success) {
            lastFailure = validated.error.issues.map((i) => i.message).join('; ');
            continue;
          }

          const clean = validated.data.questions.filter(
            (q) =>
              !hasDisallowedText(q.question) &&
              !q.options.some((o) => hasDisallowedText(o)) &&
              !hasDisallowedText(q.explanation)
          );

          if (clean.length < 5) {
            lastFailure = `Only ${clean.length}/5 questions passed quality filters.`;
            continue;
          }

          generatedQuestions = clean.slice(0, 5).map((q, idx) => ({
            id: `weak_q_${Date.now()}_${idx}`,
            question: q.question,
            options: [...q.options],
            correctIndex: q.correctIndex,
            explanation: q.explanation,
            chapter,
            subject,
          }));
          break;
        } catch (parseErr: any) {
          lastFailure = parseErr?.message || 'Malformed JSON from AI provider.';
        }
      }

      if (generatedQuestions.length < 5) {
        return res.status(502).json({
          ok: false,
          success: false,
          error: 'WEAK_SPOTS_PRACTICE_FAILED',
          message: `Could not generate 5 valid practice questions (${lastFailure}). Please tap Retry.`,
        });
      }

      usage.weakDrillsUsed += 1;
      studyLoopUsageLedger.set(rateKey, usage);

      return res.json({
        ok: true,
        chapter,
        subject,
        questions: generatedQuestions,
        usage,
        limits,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        success: false,
        error: 'WEAK_SPOTS_INTERNAL_ERROR',
        message: err?.message || 'Could not generate weak-topic practice questions.',
      });
    }
  });

  // ==========================================================================
  // PHASE B: UPLOAD ANYTHING → STUDY (PDF, IMAGE OCR, PASTED TEXT + SHA-256 DEDUP)
  // ==========================================================================
  app.post('/api/study/upload', async (req: Request, res: Response) => {
    try {
      const { rateKey, tier } = getStudyLoopRateKey(req);
      const usage = getOrInitStudyLoopUsage(rateKey);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];

      const fileHash = String(req.body?.fileHash || '').trim().slice(0, 128);
      const uploadType: 'pdf' | 'image' | 'text' =
        req.body?.type === 'pdf' || req.body?.type === 'image' ? req.body.type : 'text';
      const title = String(req.body?.title || req.body?.fileName || 'Study Material')
        .trim()
        .slice(0, 180);
      const pageCount = Math.max(1, Math.floor(Number(req.body?.pageCount || 1)));

      // Enforce PDF page limit per tier
      if (uploadType === 'pdf' && pageCount > limits.pdfMaxPages) {
        return res.status(403).json({
          ok: false,
          code: 'PDF_PAGE_LIMIT_EXCEEDED',
          error: `This PDF has ${pageCount} pages. Your ${limits.tier.toUpperCase()} tier supports PDFs up to ${limits.pdfMaxPages} pages (Free: 50 pages, Spark: 150 pages, Fire: 300 pages).`,
          limits,
        });
      }

      // Check SHA-256 deduplication cache first!
      if (fileHash && uploadStudyCacheByHash.has(fileHash)) {
        const cached = uploadStudyCacheByHash.get(fileHash);
        return res.json({
          ok: true,
          deduplicated: true,
          fileHash,
          studyPack: cached,
          usage,
          limits,
        });
      }

      // Enforce daily upload limit
      if (usage.uploadsUsed >= limits.dailyUploads) {
        return res.status(429).json({
          ok: false,
          code: 'UPLOAD_LIMIT_REACHED',
          error: `You've reached your ${limits.dailyUploads} daily study uploads on the ${limits.tier.toUpperCase()} tier. Upgrade to Spark or Fire for higher daily study capacity.`,
          usage,
          limits,
        });
      }

      let pagesText: Array<{ page: number; text: string }> = [];
      if (Array.isArray(req.body?.pagesText) && req.body.pagesText.length > 0) {
        pagesText = req.body.pagesText
          .slice(0, limits.pdfMaxPages)
          .map((p: any, i: number) => ({
            page: Number(p?.page || i + 1),
            text: String(p?.text || '').trim().slice(0, 4000),
          }))
          .filter((p: { page: number; text: string }) => p.text.length > 0);
      }

      let rawText = String(req.body?.rawText || '').trim();
      const imageDataUrl = String(req.body?.imageDataUrl || '').trim();

      // If image upload, run OCR via Gemini vision or fallback
      if (uploadType === 'image' && imageDataUrl.startsWith('data:image/')) {
        const gemini = getGeminiClient();
        if (gemini) {
          const commaIdx = imageDataUrl.indexOf(',');
          const meta = imageDataUrl.slice(0, commaIdx);
          const base64Data = imageDataUrl.slice(commaIdx + 1);
          const mimeMatch = meta.match(/data:(image\/[a-zA-Z0-9.+-]+);base64/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

          for (const modelName of AGENT_GEMINI_MODELS.filter(isAgentGeminiModelAvailable)) {
            try {
              const ocrPromise = gemini.models.generateContent({
                model: modelName,
                contents: [
                  {
                    inlineData: {
                      mimeType,
                      data: base64Data,
                    },
                  },
                  {
                    text: 'Transcribe all handwritten or printed study notes, textbook paragraphs, formulas, and diagrams from this page accurately. Keep headings and bullet points clear.',
                  },
                ],
              });
              const timeoutPromise = new Promise<null>((resolve) =>
                setTimeout(() => resolve(null), 9000)
              );
              const ocrResp = await Promise.race([ocrPromise, timeoutPromise]);
              if (ocrResp && ocrResp.text) {
                rawText = ocrResp.text.trim();
                break;
              }
            } catch (err: any) {
              recordAgentGeminiError(modelName, err);
            }
          }
        }
        if (!rawText) {
          return res.status(422).json({
            ok: false,
            success: false,
            error: 'VISION_OCR_FAILED',
            message: 'Could not extract readable text from that image. Please try a sharper photo or paste the notes directly.',
          });
        }
        pagesText = [{ page: 1, text: rawText }];
      }

      if (pagesText.length === 0 && rawText) {
        // Chunk rawText into synthetic ~1600-char pages so Page citations always work
        const chunkSize = 1600;
        for (let i = 0; i < rawText.length; i += chunkSize) {
          pagesText.push({
            page: pagesText.length + 1,
            text: rawText.slice(i, i + chunkSize),
          });
          if (pagesText.length >= limits.pdfMaxPages) break;
        }
      }

      if (pagesText.length === 0) {
        return res.status(400).json({
          ok: false,
          success: false,
          error: 'EMPTY_STUDY_MATERIAL',
          message: 'Please provide readable notes, text, PDF pages, or an image to generate study materials.',
        });
      }

      const sampledExcerpts = pagesText
        .slice(0, 12)
        .map((p) => `[Page ${p.page}]\n${p.text.slice(0, 900)}`)
        .join('\n\n');

      const heuristic = classifyAndLinkVaultItemHeuristic(
        {
          id: `up_${Date.now()}`,
          type: 'note',
          title,
          content: sampledExcerpts,
        },
        []
      );

      const hasDisallowedStudyText = (val: string): boolean => {
        const s = String(val || '').trim();
        if (!s) return true;
        return (
          /\[\d{1,2}:\d{2}(?::\d{2})?\]/.test(s) ||
          /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(s) ||
          /\(t=\d+s\)/i.test(s) ||
          /\baccording to (?:the )?(?:video|lecture|transcript|speaker|page\s*\d+)\b/i.test(s) ||
          /\b(?:the speaker|the lecturer|the narrator|the presenter|in this video|in the video|from the video|cited from page|on page\s*\d+)\b/i.test(s) ||
          /\[(music|applause|laughter|inaudible|silence)\]/i.test(s) ||
          />>/.test(s) ||
          /^option [a-d]$/i.test(s) ||
          /What is the key takeaway presented on Page/i.test(s) ||
          /Which mechanism or claim is established/i.test(s)
        );
      };

      const UploadSummaryBulletSchema = z.object({
        text: z.string().trim().min(8).max(320),
        page: z.number().int().min(1).optional(),
      });
      const UploadChapterSchema = z.object({
        title: z.string().trim().min(2).max(120),
        page: z.number().int().min(1).optional(),
        summary: z.string().trim().min(8).max(400),
      });
      const UploadFlashcardSchema = z.object({
        front: z.string().trim().min(6).max(300),
        back: z.string().trim().min(2).max(500),
        page: z.number().int().min(1).optional(),
      });
      const UploadQuizSchema = z.object({
        question: z.string().trim().min(10).max(350),
        options: z.tuple([
          z.string().trim().min(1).max(180),
          z.string().trim().min(1).max(180),
          z.string().trim().min(1).max(180),
          z.string().trim().min(1).max(180),
        ]),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().trim().min(8).max(350),
        page: z.number().int().min(1).optional(),
      });
      const UploadStudyPackResponseSchema = z.object({
        subject: z.string().trim().min(1).max(80).optional(),
        chapter: z.string().trim().min(1).max(120).optional(),
        summaryBullets: z.array(UploadSummaryBulletSchema).min(3),
        chapters: z.array(UploadChapterSchema).min(1),
        flashcards: z.array(UploadFlashcardSchema).min(4),
        quiz: z.array(UploadQuizSchema).min(4),
      });

      const studyPrompt = `You are Kinich's academic Study Synthesizer.
Analyze this uploaded ${uploadType.toUpperCase()} document ("${title}", ${pagesText.length} pages) and generate a complete study pack.
Rules:
- Stay strictly educational, accurate, and SFW.
- Write self-contained conceptual questions, flashcards, and explanations.
- Do NOT put "according to Page X", "according to the video", "the speaker", "on Page X", or timestamps inside question, option, explanation, or flashcard text (use the numeric "page" JSON field for provenance).
- Generate at least 5 summaryBullets, 2 chapters, 6 flashcards, and 5 multiple-choice quiz questions with 4 distinct plausible options each.

Document Excerpts by Page:
${sampledExcerpts.slice(0, 6000)}

Return ONLY valid JSON:
{
  "subject": "${heuristic.subject}",
  "chapter": "${heuristic.chapter}",
  "summaryBullets": [
    { "text": "Clear academic takeaway...", "page": 1 }
  ],
  "chapters": [
    { "title": "Section title", "page": 1, "summary": "2-sentence section summary of key concepts." }
  ],
  "flashcards": [
    { "front": "Active recall question?", "back": "Concise accurate answer", "page": 1 }
  ],
  "quiz": [
    {
      "question": "Exam-style multiple choice question?",
      "options": ["Plausible A", "Plausible B", "Plausible C", "Plausible D"],
      "correctIndex": 0,
      "explanation": "Concise 1-2 sentence conceptual explanation of why the answer is correct.",
      "page": 1
    }
  ]
}`;

      let subject = heuristic.subject;
      let chapter = heuristic.chapter;
      let summaryBullets: Array<{ text: string; page: number }> = [];
      let chaptersList: Array<{
        id: string;
        title: string;
        page: number;
        pageLabel: string;
        summary: string;
      }> = [];
      let flashcardsList: Array<{
        id: string;
        front: string;
        back: string;
        page: number;
        pageLabel: string;
        chapter: string;
      }> = [];
      let quizList: Array<{
        id: string;
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
        page: number;
        pageLabel: string;
        chapter: string;
      }> = [];
      let lastFailure = 'Failed to synthesize valid study pack.';

      for (let attempt = 1; attempt <= 2; attempt++) {
        const attemptPrompt =
          attempt === 1
            ? studyPrompt
            : `${studyPrompt}\n\nRETRY REQUIRED (previous attempt failed: ${lastFailure}). Ensure strict JSON with >= 3 summaryBullets, >= 4 clean flashcards, and >= 4 clean quiz questions (each with 4 distinct options, no "Option A", no timestamps, and no "According to Page X" wording).`;

        const llmRes = await callAgentLlm({
          prompt: attemptPrompt,
          responseMimeType: 'application/json',
          timeoutMs: 18000,
        });

        if (!llmRes?.text) {
          lastFailure = 'Empty response from AI provider.';
          continue;
        }

        try {
          const parsedRaw = safeExtractJsonObject(llmRes.text);
          const validated = UploadStudyPackResponseSchema.safeParse(parsedRaw);
          if (!validated.success) {
            lastFailure = validated.error.issues.map((i) => i.message).join('; ');
            continue;
          }

          const data = validated.data;
          const resolvedSubject = data.subject ? data.subject.slice(0, 80) : heuristic.subject;
          const resolvedChapter = data.chapter ? data.chapter.slice(0, 120) : heuristic.chapter;

          const nextBullets = data.summaryBullets.slice(0, 8).map((b, i) => ({
            text: b.text,
            page: Math.max(1, Math.min(pagesText.length, Number(b.page || i + 1))),
          }));

          const nextChapters = data.chapters.slice(0, 8).map((c, i) => {
            const pg = Math.max(1, Math.min(pagesText.length, Number(c.page || i + 1)));
            return {
              id: `ch_${i + 1}`,
              title: c.title,
              page: pg,
              pageLabel: `Page ${pg}`,
              summary: c.summary,
            };
          });

          const nextFlashcards = data.flashcards
            .filter((f) => !hasDisallowedStudyText(f.front) && !hasDisallowedStudyText(f.back))
            .slice(0, 10)
            .map((f, i) => {
              const pg = Math.max(1, Math.min(pagesText.length, Number(f.page || (i % pagesText.length) + 1)));
              return {
                id: `fc_${Date.now()}_${i}`,
                front: f.front,
                back: f.back,
                page: pg,
                pageLabel: `Page ${pg}`,
                chapter: resolvedChapter,
              };
            });

          const nextQuiz = data.quiz
            .filter(
              (q) =>
                !hasDisallowedStudyText(q.question) &&
                !q.options.some((o) => hasDisallowedStudyText(o)) &&
                !hasDisallowedStudyText(q.explanation)
            )
            .slice(0, 8)
            .map((q, i) => {
              const pg = Math.max(1, Math.min(pagesText.length, Number(q.page || (i % pagesText.length) + 1)));
              return {
                id: `qz_${Date.now()}_${i}`,
                question: q.question,
                options: [...q.options],
                correctIndex: q.correctIndex,
                explanation: q.explanation,
                page: pg,
                pageLabel: `Page ${pg}`,
                chapter: resolvedChapter,
              };
            });

          if (nextFlashcards.length < 4 || nextQuiz.length < 4) {
            lastFailure = `Quality filter kept ${nextFlashcards.length} flashcards and ${nextQuiz.length} quiz questions (need >= 4 each).`;
            continue;
          }

          subject = resolvedSubject;
          chapter = resolvedChapter;
          summaryBullets = nextBullets;
          chaptersList = nextChapters;
          flashcardsList = nextFlashcards;
          quizList = nextQuiz;
          break;
        } catch (parseErr: any) {
          lastFailure = parseErr?.message || 'Invalid JSON response from AI provider.';
        }
      }

      if (flashcardsList.length < 4 || quizList.length < 4) {
        return res.status(502).json({
          ok: false,
          success: false,
          error: 'STUDY_UPLOAD_FAILED',
          message: `Could not generate valid quiz and flashcards from this upload (${lastFailure}). Please tap Retry.`,
        });
      }

      const studyPack = {
        id: `up_study_${Date.now()}`,
        fileHash: fileHash || `hash_${Date.now()}`,
        sourceType: uploadType,
        title,
        subject,
        chapter,
        pageCount: pagesText.length,
        summaryBullets,
        chapters: chaptersList,
        flashcards: flashcardsList,
        quiz: quizList,
        pagesText: pagesText.slice(0, 50),
        createdAt: Date.now(),
      };

      if (fileHash) {
        uploadStudyCacheByHash.set(fileHash, studyPack);
      }

      usage.uploadsUsed += 1;
      studyLoopUsageLedger.set(rateKey, usage);

      return res.json({
        ok: true,
        deduplicated: false,
        fileHash: studyPack.fileHash,
        studyPack,
        usage,
        limits,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        success: false,
        error: 'STUDY_UPLOAD_INTERNAL_ERROR',
        message: err?.message || 'Could not process uploaded study material.',
      });
    }
  });

  // Helper to parse multipart/form-data requests without external dependencies
  async function parseMultipartSnapSolve(req: Request, maxBytes = 5 * 1024 * 1024): Promise<{
    fields: Record<string, string>;
    imageDataUrl?: string;
    tooLarge?: boolean;
  }> {
    const contentType = String(req.headers['content-type'] || '');
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) return { fields: {} };
    const boundary = `--${(boundaryMatch[1] || boundaryMatch[2]).trim()}`;

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;

    await new Promise<void>((resolve, reject) => {
      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > maxBytes + 64 * 1024) {
          tooLarge = true;
        } else {
          chunks.push(chunk);
        }
      });
      req.on('end', () => resolve());
      req.on('error', (err) => reject(err));
    });

    if (tooLarge) return { fields: {}, tooLarge: true };
    const rawBuf = Buffer.concat(chunks);
    const rawStr = rawBuf.toString('latin1');
    const parts = rawStr.split(boundary);
    const fields: Record<string, string> = {};
    let imageDataUrl: string | undefined;

    for (const part of parts) {
      if (!part || part === '--\r\n' || part === '--') continue;
      const headerEndIdx = part.indexOf('\r\n\r\n');
      if (headerEndIdx === -1) continue;
      const headerStr = part.slice(0, headerEndIdx);
      let bodyLatin1 = part.slice(headerEndIdx + 4);
      if (bodyLatin1.endsWith('\r\n')) {
        bodyLatin1 = bodyLatin1.slice(0, -2);
      }
      const nameMatch = headerStr.match(/name="([^"]+)"/i);
      const filenameMatch = headerStr.match(/filename="([^"]*)"/i);
      const ctMatch = headerStr.match(/Content-Type:\s*([^\r\n;]+)/i);
      const fieldName = nameMatch ? nameMatch[1] : '';

      if (filenameMatch || (ctMatch && ctMatch[1].toLowerCase().startsWith('image/'))) {
        const fileBuf = Buffer.from(bodyLatin1, 'latin1');
        if (fileBuf.length > maxBytes) {
          return { fields, tooLarge: true };
        }
        if (fileBuf.length > 0) {
          const mime = ctMatch ? ctMatch[1].trim() : 'image/jpeg';
          imageDataUrl = `data:${mime};base64,${fileBuf.toString('base64')}`;
        }
      } else if (fieldName) {
        fields[fieldName] = Buffer.from(bodyLatin1, 'latin1').toString('utf8').trim();
      }
    }
    return { fields, imageDataUrl };
  }

  // POST /api/study/snap-solve — Photo or text of one question → step-by-step solution + final answer
  const handleSnapSolve = async (req: Request, res: Response) => {
    try {
      const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB limit
      let bodyObj: Record<string, any> = req.body && typeof req.body === 'object' ? { ...req.body } : {};
      let multipartImage: string | undefined;

      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('multipart/form-data')) {
        const parsedMp = await parseMultipartSnapSolve(req, MAX_IMAGE_BYTES);
        if (parsedMp.tooLarge) {
          return res.status(413).json({
            ok: false,
            success: false,
            error: 'PAYLOAD_TOO_LARGE',
            message: 'Image exceeds the 5 MB size limit. Please upload an image under 5 MB.',
          });
        }
        bodyObj = { ...bodyObj, ...parsedMp.fields };
        if (parsedMp.imageDataUrl) {
          multipartImage = parsedMp.imageDataUrl;
        }
      }

      let rawImage = String(
        multipartImage || bodyObj.imageDataUrl || bodyObj.image || ''
      ).trim();
      let questionText = String(
        bodyObj.text || bodyObj.questionText || bodyObj.question || ''
      )
        .trim()
        .slice(0, 2000);
      const language = String(bodyObj.language || 'English');

      // 1. Validation: 400 Empty Input (before quota deduction)
      if (!rawImage && !questionText) {
        return res.status(400).json({
          ok: false,
          success: false,
          error: 'INVALID_INPUT',
          message: 'Please enter question text or upload a photo of the problem.',
        });
      }

      // Normalize raw base64 image into data URL if needed and check 5 MB size limit
      let imageDataUrl = '';
      if (rawImage) {
        const base64Part = rawImage.includes(',')
          ? rawImage.slice(rawImage.indexOf(',') + 1)
          : rawImage;
        const decodedByteSize = Math.floor((base64Part.length * 3) / 4);
        if (decodedByteSize > MAX_IMAGE_BYTES) {
          return res.status(413).json({
            ok: false,
            success: false,
            error: 'PAYLOAD_TOO_LARGE',
            message: 'Image exceeds the 5 MB size limit. Please upload an image under 5 MB.',
          });
        }
        imageDataUrl = rawImage.startsWith('data:image/')
          ? rawImage
          : `data:image/jpeg;base64,${base64Part}`;
      }

      // 2. Validation: 429 Guest & Tier Quota Check (counted like chat)
      const { rateKey, tier } = getStudyLoopRateKey(req);
      const usage = getOrInitStudyLoopUsage(rateKey);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];

      const chatQuotaCheck = verifyChatQuotaBeforeExecution(req, {
        attachmentsCount: imageDataUrl ? 1 : 0,
      });
      if (!chatQuotaCheck.allowed && chatQuotaCheck.statusCode === 429) {
        const msg = chatQuotaCheck.message || 'Daily guest quota reached.';
        return res.status(429).json({
          ok: false,
          success: false,
          code: chatQuotaCheck.code || 'SNAP_SOLVE_LIMIT_REACHED',
          error: chatQuotaCheck.code || 'SNAP_SOLVE_LIMIT_REACHED',
          message: msg,
          usage,
          limits,
        });
      }

      if (usage.snapSolvesUsed >= limits.dailySnapSolves) {
        const msg = `You've used your ${limits.dailySnapSolves} daily Snap & Solve questions on the ${limits.tier.toUpperCase()} tier. Upgrade to Spark or Fire for more daily problem solving.`;
        return res.status(429).json({
          ok: false,
          success: false,
          code: 'SNAP_SOLVE_LIMIT_REACHED',
          error: 'SNAP_SOLVE_LIMIT_REACHED',
          message: msg,
          usage,
          limits,
        });
      }

      let ocrConfidence: 'high' | 'medium' | 'low' = questionText.length > 15 ? 'high' : 'medium';

      // Extract question from image using vision model if imageDataUrl is provided
      if (imageDataUrl.startsWith('data:image/')) {
        let visionExtracted = '';
        const gemini = getGeminiClient();
        if (gemini) {
          const commaIdx = imageDataUrl.indexOf(',');
          const meta = imageDataUrl.slice(0, commaIdx);
          const base64Data = imageDataUrl.slice(commaIdx + 1);
          const mimeMatch = meta.match(/data:(image\/[a-zA-Z0-9.+-]+);base64/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

          for (const modelName of AGENT_GEMINI_MODELS.filter(isAgentGeminiModelAvailable)) {
            try {
              const visionPromise = gemini.models.generateContent({
                model: modelName,
                contents: [
                  {
                    inlineData: {
                      mimeType,
                      data: base64Data,
                    },
                  },
                  {
                    text: 'Extract the exact academic question shown in this image (including any numbers, equations, or multiple-choice options). If the handwriting or image is blurry or ambiguous, prefix with [UNCLEAR].',
                  },
                ],
              });
              const timeoutPromise = new Promise<null>((resolve) =>
                setTimeout(() => resolve(null), 8000)
              );
              const visionResp = await Promise.race([visionPromise, timeoutPromise]);
              if (visionResp && visionResp.text) {
                visionExtracted = visionResp.text.trim();
                break;
              }
            } catch (err: any) {
              recordAgentGeminiError(modelName, err);
            }
          }
        }

        // Vision model fallback via main server multimodal bridge (glm-5v-turbo / auto)
        if (!visionExtracted && agentLlmBridge) {
          try {
            const visionBridgeRes = await agentLlmBridge(
              [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: 'Extract the exact academic question or math/science problem shown in this image (including all numbers, equations, and units). Output the problem statement clearly.',
                    },
                    {
                      type: 'image_url',
                      image_url: { url: imageDataUrl },
                    },
                  ],
                },
              ],
              'zro/glm-5v-turbo'
            );
            if (visionBridgeRes && visionBridgeRes.text) {
              visionExtracted = visionBridgeRes.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
            }
          } catch {}
        }

        if (visionExtracted) {
          ocrConfidence = visionExtracted.includes('[UNCLEAR]') ? 'low' : 'high';
          const cleanVision = visionExtracted.replace('[UNCLEAR]', '').trim();
          questionText = questionText ? `${questionText}\n${cleanVision}` : cleanVision;
        } else {
          ocrConfidence = questionText ? 'medium' : 'low';
        }
      }

      if (!questionText) {
        return res.status(422).json({
          ok: false,
          success: false,
          error: 'VISION_EXTRACTION_FAILED',
          message:
            'Could not read the question from the uploaded image. Please crop closer or enter the question text.',
        });
      }

      const langInstruction =
        language === 'Telugu'
          ? 'Explain the steps and concept in Telugu (తెలుగు), keeping all technical and scientific terms in English.'
          : language === 'Hindi'
          ? 'Explain the steps and concept in Hindi (हिन्दी), keeping all technical and scientific terms in English.'
          : language && language !== 'English'
          ? `Explain the steps and concept in ${language}, keeping technical and scientific terms clear.`
          : 'Explain clearly in English.';

      const solvePrompt = `You are Kinich's Snap & Solve master STEM tutor for Indian exams (JEE Main/Advanced, NEET, CBSE Class 10-12, EAMCET).
A student submitted this question:
"${questionText}"

${langInstruction}
Requirements:
1. Provide a rigorous, step-by-step mathematical/conceptual solution in "steps" (non-empty array of clear step strings covering formula, substitution, and calculation).
2. State the exact concise final answer in "answer" and "finalAnswer" (e.g. "50%" or "v = 15 m/s").
3. Explain the underlying concept in "conceptBehindIt" with title, subject, chapter, and a 2-3 sentence explanation.
4. Provide 1 similar multiple-choice practice question in "similarPracticeQuestion" with 4 distinct options, 0-based correctIndex, and a clear explanation. Numeric options must be rounded properly (for example, 66.7% or 67%, NEVER truncated to 66% for 66.67%), and options[correctIndex] must exactly match the computed answer in explanation.
5. Set "confidence": "high" and "checkWithTextbook": false.

Return ONLY valid JSON matching this schema:
{
  "questionExtracted": "${questionText.replace(/"/g, '\\"')}",
  "steps": [
    "Step 1: State the governing formula or law",
    "Step 2: Substitute the known values with correct units",
    "Step 3: Simplify and compute the final numerical result"
  ],
  "answer": "50%",
  "finalAnswer": "50%",
  "conceptBehindIt": {
    "title": "Concept Title",
    "subject": "Subject",
    "chapter": "Chapter",
    "explanation": "Short explanation of the underlying law or formula."
  },
  "similarPracticeQuestion": {
    "question": "Similar practice question",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "explanation": "Step-by-step check of the correct option."
  },
  "confidence": "high",
  "checkWithTextbook": false
}`;

      const snapSolveSchema = z
        .object({
          questionExtracted: z.string().optional(),
          steps: z.array(z.string().trim().min(1)).min(1),
          answer: z.string().trim().min(1).optional(),
          finalAnswer: z.string().trim().min(1).optional(),
          conceptBehindIt: z
            .object({
              title: z.string().trim().min(1),
              subject: z.string().trim().min(1),
              chapter: z.string().trim().min(1),
              explanation: z.string().trim().min(1),
            })
            .optional(),
          similarPracticeQuestion: z
            .object({
              question: z.string().trim().min(1),
              options: z.array(z.string().trim().min(1)).length(4),
              correctIndex: z.number().int().min(0).max(3),
              explanation: z.string().trim().min(1),
            })
            .optional(),
          confidence: z.enum(['high', 'medium', 'low']).optional(),
          checkWithTextbook: z.boolean().optional(),
        })
        .refine((d) => Boolean((d.answer || d.finalAnswer || '').trim()), {
          message: 'answer is required',
        });

      const parseSolveResponse = (rawText: string) => {
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (!match) return null;
        const parsed = snapSolveSchema.safeParse(JSON.parse(match[0]));
        if (!parsed.success) return null;
        const data = parsed.data;
        const finalAns = String(data.answer || data.finalAnswer || '').trim().slice(0, 300);
        if (!finalAns) return null;
        const conf: 'high' | 'medium' | 'low' =
          ocrConfidence === 'low'
            ? 'low'
            : data.confidence === 'low' || data.confidence === 'medium'
            ? data.confidence
            : 'high';
        return {
          questionExtracted: String(data.questionExtracted || questionText).slice(0, 600),
          steps: data.steps.slice(0, 7).map((s) => s.slice(0, 450)),
          answer: finalAns,
          // KEEP FOR NOW: backward-compat duplicate of `answer` — drop after client migration
          finalAnswer: finalAns,
          ...(data.conceptBehindIt
            ? {
                conceptBehindIt: {
                  title: data.conceptBehindIt.title.slice(0, 120),
                  subject: data.conceptBehindIt.subject.slice(0, 80),
                  chapter: data.conceptBehindIt.chapter.slice(0, 120),
                  explanation: data.conceptBehindIt.explanation.slice(0, 500),
                },
              }
            : {}),
          ...(data.similarPracticeQuestion
            ? {
                similarPracticeQuestion: {
                  question: data.similarPracticeQuestion.question.slice(0, 400),
                  options: data.similarPracticeQuestion.options.map((o) => o.slice(0, 180)),
                  correctIndex: data.similarPracticeQuestion.correctIndex,
                  explanation: data.similarPracticeQuestion.explanation.slice(0, 400),
                },
              }
            : {}),
          confidence: conf,
          checkWithTextbook: Boolean(data.checkWithTextbook) || conf !== 'high',
        };
      };

      let resultPayload: ReturnType<typeof parseSolveResponse> = null;
      for (let attempt = 0; attempt < 2 && !resultPayload; attempt++) {
        const llmRes = await callAgentLlm({
          prompt: solvePrompt,
          responseMimeType: 'application/json',
          timeoutMs: 16000,
        });
        if (llmRes && llmRes.text) {
          try {
            resultPayload = parseSolveResponse(llmRes.text);
          } catch {}
        }
      }

      if (!resultPayload) {
        return res.status(502).json({
          ok: false,
          success: false,
          error: 'SNAP_SOLVE_FAILED',
          message:
            'Snap & Solve could not generate a verified step-by-step solution right now. Please try again.',
        });
      }

      usage.snapSolvesUsed += 1;
      studyLoopUsageLedger.set(rateKey, usage);
      recordServerQuotaConsumption(req, {
        messages: 1,
        files: imageDataUrl ? 1 : 0,
      });

      return res.json({
        ok: true,
        // KEEP FOR NOW: backward-compat duplicate of `ok` — drop after client migration
        success: true,
        ...resultPayload,
        usage,
        limits,
      });
    } catch (err: any) {
      console.error('[SnapSolve] Unexpected error:', err);
      return res.status(500).json({
        ok: false,
        success: false,
        error: 'SNAP_SOLVE_INTERNAL_ERROR',
        message: err?.message || 'Snap & Solve encountered an error. Please try again.',
      });
    }
  };

  app.post('/api/study/snap-solve', handleSnapSolve);

  // ==========================================================================
  // PHASE C: AUDIO RECAP ("Listen" button on any Summary, 2-5 min Spark/Fire, 30s preview Free)
  // ==========================================================================
  app.post('/api/study/audio-recap', async (req: Request, res: Response) => {
    try {
      const { tier } = getStudyLoopRateKey(req);
      const limits = STUDY_LOOP_TIER_LIMITS[tier];
      const itemId = String(req.body?.itemId || 'default_item').trim().slice(0, 128);
      const title = String(req.body?.title || 'Study Summary').trim().slice(0, 180);
      const summaryText = String(req.body?.summaryText || '').trim().slice(0, 5000);
      const language = String(req.body?.language || 'English');

      const cacheKey = `${itemId}:${tier}:${language}`;
      if (audioRecapCache.has(cacheKey)) {
        return res.json({
          ok: true,
          cached: true,
          ...audioRecapCache.get(cacheKey),
        });
      }

      const isPreviewOnly = !limits.audioRecapFullAccess;
      const maxSeconds = limits.audioRecapMaxSeconds;

      const langPrompt =
        language === 'Telugu'
          ? 'Write the spoken script in conversational Telugu (తెలుగు) while keeping technical terms in English.'
          : language === 'Hindi'
          ? 'Write the spoken script in conversational Hindi (हिन्दी) while keeping technical terms in English.'
          : language && language !== 'English'
          ? `Write the spoken script in conversational ${language}.`
          : 'Write the spoken script in clear, engaging spoken English.';

      const scriptPrompt = `You are Kinich's Audio Revision Coach.
Create a ${isPreviewOnly ? 'concise 30-second (~75 words) spoken preview' : 'comprehensive 2 to 3 minute (~320 words) spoken audio recap'} for a student revising "${title}" on the go.
${langPrompt}
No markdown bullets, no asterisks, no stage directions—write natural spoken sentences ready for Text-to-Speech.

Source Summary:
${summaryText.slice(0, 2800)}`;

      let spokenScript = '';
      const llmRes = await callAgentLlm({
        prompt: scriptPrompt,
        timeoutMs: 7500,
      });

      if (llmRes && llmRes.text) {
        spokenScript = llmRes.text
          .replace(/[*#_`~>-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }

      if (!spokenScript) {
        const cleanSummary = summaryText
          .replace(/[*#_`~>-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        spokenScript = isPreviewOnly
          ? `Welcome to your Kinich 30-second audio recap preview for ${title}. ${cleanSummary.slice(0, 360)}. Upgrade to Spark or Fire to unlock full 2 to 5 minute background audio recaps.`
          : `Welcome to your Kinich audio revision recap for ${title}. Let's walk through the core concepts you need for your exam. ${cleanSummary.slice(0, 1800)}. Take a moment to review your Recall flashcards on these points!`;
      }

      if (isPreviewOnly && spokenScript.length > 420) {
        spokenScript =
          spokenScript.slice(0, 400).replace(/\s+\S*$/, '') +
          '. Upgrade to Spark or Fire to listen to the full 2 to 5 minute audio recap.';
      }

      const payload = {
        itemId,
        title,
        tier,
        language,
        isPreview: isPreviewOnly,
        maxDurationSeconds: maxSeconds,
        estimatedDurationSeconds: isPreviewOnly
          ? 30
          : Math.max(120, Math.min(300, Math.round(spokenScript.split(/\s+/).length / 2.2))),
        script: spokenScript,
      };

      audioRecapCache.set(cacheKey, payload);

      return res.json({
        ok: true,
        cached: false,
        ...payload,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate Audio Recap.',
      });
    }
  });

  // ==========================================================================
  // PHASE D: TELUGU / HINDI EXPLANATION ("Explain in Telugu / Hindi" keeping technical terms in English)
  // ==========================================================================
  app.post('/api/study/translate-explain', async (req: Request, res: Response) => {
    try {
      const text = String(req.body?.text || '').trim().slice(0, 4500);
      const rawLang = String(req.body?.targetLanguage || req.body?.language || '').trim();
      const targetLanguage: string =
        rawLang === 'Telugu' || rawLang === 'తెలుగు'
          ? 'Telugu'
          : rawLang === 'Hindi' || rawLang === 'हिन्दी'
          ? 'Hindi'
          : rawLang || 'English';

      if (!text) {
        return res.status(400).json({ ok: false, error: 'Missing text to explain.' });
      }
      if (targetLanguage === 'English' || targetLanguage.toLowerCase() === 'en') {
        return res.json({ ok: true, language: 'English', explainedText: text });
      }

      const cacheKey = `${targetLanguage}:${text.slice(0, 200)}:${text.length}`;
      if (translationExplainCache.has(cacheKey)) {
        return res.json({
          ok: true,
          language: targetLanguage,
          cached: true,
          explainedText: translationExplainCache.get(cacheKey),
        });
      }

      const langLabel =
        targetLanguage === 'Telugu'
          ? 'Telugu (తెలుగు script)'
          : targetLanguage === 'Hindi'
          ? 'Hindi (हिन्दी Devanagari script)'
          : targetLanguage;

      const prompt = `You are a multilingual academic tutor on Kinich.
Rewrite and explain the following study content in ${langLabel}.
CRITICAL RULE: Keep technical, scientific, mathematical, and programming terms accurate (including English terms alongside the ${langLabel} explanation where helpful), while writing the explanation and connecting sentences in natural ${langLabel}. Stay strictly educational and SFW.

Content to explain:
"""
${text}
"""`;

      const llmRes = await callAgentLlm({
        prompt,
        timeoutMs: 8500,
      });

      let explainedText = '';
      if (llmRes && llmRes.text) {
        explainedText = llmRes.text.trim();
      }

      if (!explainedText) {
        const sentences = text
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 8);
        if (targetLanguage === 'Telugu') {
          explainedText =
            `🇮🇳 **తెలుగు వివరణ (Technical Terms in English):**\n\n` +
            sentences
              .map(
                (s, i) =>
                  `• **Point ${i + 1}:** ${s}\n  *(ఈ కాన్సెప్ట్ యొక్క ముఖ్య ఉద్దేశ్యం: పై technical terms మరియు సూత్రాలను పరీక్షలో నేరుగా అప్లై చేయడానికి గుర్తుంచుకోండి.)*`
              )
              .join('\n\n');
        } else if (targetLanguage === 'Hindi') {
          explainedText =
            `🇮🇳 **हिन्दी व्याख्या (Technical Terms in English):**\n\n` +
            sentences
              .map(
                (s, i) =>
                  `• **Point ${i + 1}:** ${s}\n  *(इस concept का मुख्य सार: परीक्षा में इन technical terms और सूत्रों का सीधा उपयोग किया जाता है।)*`
              )
              .join('\n\n');
        } else {
          explainedText =
            `**${targetLanguage} Summary:**\n\n` +
            sentences.map((s, i) => `• **Point ${i + 1}:** ${s}`).join('\n\n');
        }
      }

      translationExplainCache.set(cacheKey, explainedText);

      return res.json({
        ok: true,
        language: targetLanguage,
        cached: false,
        explainedText,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not translate explanation.',
      });
    }
  });

  // ============================================================================
  // NEW STUDY ARSENAL ENDPOINTS:
  // 1. Answer Writing + Marks (5/10-mark university exam evaluator)
  // 2. Quiz Battles (WhatsApp share link, leaderboard, no signup to play)
  // 3. Playlist -> Full Course (modules, progress, final test)
  // 4. Important Questions (Top 10 likely exam questions)
  // 5. One-Page Cheat Sheet (Formulas & key points to print as PDF)
  // 6. Mind Map (Visual concept graph)
  // 7. Code Extractor (Runnable code from coding tutorials)
  // ============================================================================

  const quizBattlesMemory = new Map<string, any>();

  // Seed a default playable Quiz Battle so any guest can test immediately without setup
  const defaultBattleId = 'qb_kinich_live';
  quizBattlesMemory.set(defaultBattleId, {
    id: defaultBattleId,
    title: 'Thermodynamics & Laws of Motion — Speed Battle',
    topic: 'Physics & Engineering Core',
    creatorName: 'Aarav (IIT-M)',
    questions: [
      {
        id: 'qb_q1',
        question: 'For an isothermal expansion of an ideal gas, which quantity remains zero?',
        options: [
          'Internal energy change (ΔU = 0)',
          'Work done by the gas (W = 0)',
          'Heat absorbed by the gas (Q = 0)',
          'Entropy change of the gas (ΔS = 0)',
        ],
        correctIndex: 0,
        explanation: 'In an isothermal process, ΔT = 0. Since internal energy U of an ideal gas depends only on temperature, ΔU = 0.',
      },
      {
        id: 'qb_q2',
        question: 'What is the efficiency (η) of a Carnot engine operating between 600 K and 300 K?',
        options: ['50%', '25%', '75%', '100%'],
        correctIndex: 0,
        explanation: 'η = 1 - (T_cold / T_hot) = 1 - (300 / 600) = 0.5 = 50%.',
      },
      {
        id: 'qb_q3',
        question: 'Which law of thermodynamics introduces the concept of Entropy (S)?',
        options: [
          'Second Law of Thermodynamics',
          'Zeroth Law of Thermodynamics',
          'First Law of Thermodynamics',
          'Stefan-Boltzmann Law',
        ],
        correctIndex: 0,
        explanation: 'The Second Law defines entropy dS = δQ_rev / T and states that total entropy of an isolated system never decreases.',
      },
      {
        id: 'qb_q4',
        question: 'During an adiabatic compression of an ideal gas, the temperature of the gas:',
        options: ['Increases', 'Decreases', 'Remains constant', 'Drops to absolute zero'],
        correctIndex: 0,
        explanation: 'In an adiabatic compression, Q = 0 and work is done on the gas, so ΔU > 0 and temperature rises.',
      },
      {
        id: 'qb_q5',
        question: 'The slope of an adiabatic P-V curve compared to an isothermal P-V curve at the same point is:',
        options: ['γ (gamma) times steeper', 'Equal in slope', '1/γ times flatter', 'Zero'],
        correctIndex: 0,
        explanation: '(dP/dV)_adiabatic = -γ(P/V) = γ · (dP/dV)_isothermal.',
      },
    ],
    entries: [
      {
        id: 'ent_1',
        playerName: 'Aarav (IIT-M)',
        score: 5,
        total: 5,
        timeMs: 18400,
        submittedAt: Date.now() - 3600000,
      },
      {
        id: 'ent_2',
        playerName: 'Ananya S.',
        score: 4,
        total: 5,
        timeMs: 22100,
        submittedAt: Date.now() - 1800000,
      },
      {
        id: 'ent_3',
        playerName: 'Rohan K.',
        score: 4,
        total: 5,
        timeMs: 26900,
        submittedAt: Date.now() - 900000,
      },
    ],
    createdAt: Date.now() - 7200000,
    updatedAt: Date.now() - 900000,
  });

  function safeExtractJsonObject(raw: string): any {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) return JSON.parse(match[0]);
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  // 1. Answer Writing + Marks (5/10-mark university exam grader)
  app.post('/api/study/answer-evaluate', async (req: Request, res: Response) => {
    try {
      const question = String(req.body?.question || '').trim().slice(0, 1500);
      const studentAnswer = String(req.body?.studentAnswer || '').trim().slice(0, 12000);
      const maxMarks: 5 | 10 = Number(req.body?.maxMarks) === 5 ? 5 : 10;
      const subject = String(req.body?.subject || 'University Examination').trim().slice(0, 120);

      if (!question || !studentAnswer) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter both the exam question and your written answer.',
        });
      }

      const prompt = `You are a strict Indian University Exam Evaluator (Anna University / VTU / JNTU / Mumbai University / CBSE / GATE standard).
Grade the student's ${maxMarks}-mark long answer strictly and constructively.

Question (${maxMarks} Marks): "${question}"
Subject: "${subject}"
Student's Answer:
"""
${studentAnswer}
"""

Return ONLY valid JSON with this exact structure:
{
  "marksAwarded": number (between 0 and ${maxMarks}, steps of 0.5),
  "gradeLetter": "A+" | "A" | "B+" | "B" | "C" | "D",
  "rubricBreakdown": [
    { "criterion": "Introduction & Core Definition", "awarded": number, "max": number, "comment": "string" },
    { "criterion": "Conceptual Depth & Derivation / Mechanism", "awarded": number, "max": number, "comment": "string" },
    { "criterion": "Formulas, Diagram Labels & Examples", "awarded": number, "max": number, "comment": "string" },
    { "criterion": "Point-wise Structure & Technical Keywords", "awarded": number, "max": number, "comment": "string" }
  ],
  "missingKeywords": ["keyword1", "keyword2", "keyword3"],
  "examinerFeedback": "2-3 sentences of specific red-pen advice on how to gain the remaining marks in a university exam.",
  "modelTopperAnswer": "A structured, bulleted full-marks (${maxMarks}/${maxMarks}) model answer with Definition, Formula/Principle, Step-by-step points, and Conclusion."
}`;

      const llmRes = await callAgentLlm({
        prompt,
        responseMimeType: 'application/json',
        timeoutMs: 9500,
      });

      let parsed: any = null;
      if (llmRes?.text) {
        parsed = safeExtractJsonObject(llmRes.text);
      }

      // Deterministic university examiner fallback if LLM times out
      if (!parsed || typeof parsed.marksAwarded !== 'number') {
        const wordCount = studentAnswer.split(/\s+/).filter(Boolean).length;
        const hasFormulaOrSymbols = /[=+\-*/^()0-9]|∫|Δ|∑|→/.test(studentAnswer);
        const hasBulletStructure = /(\n\s*[-•*1-9]|\btherefore\b|\bhence\b|\bdefinition\b)/i.test(studentAnswer);
        const targetWords = maxMarks === 10 ? 160 : 80;
        const lengthRatio = Math.min(1, wordCount / targetWords);

        const c1Max = maxMarks === 10 ? 2 : 1;
        const c2Max = maxMarks === 10 ? 4 : 2;
        const c3Max = maxMarks === 10 ? 2 : 1;
        const c4Max = maxMarks === 10 ? 2 : 1;

        const c1 = Math.round(Math.max(0.5, c1Max * Math.min(1, lengthRatio + 0.3)) * 2) / 2;
        const c2 = Math.round(Math.max(0.5, c2Max * lengthRatio) * 2) / 2;
        const c3 = hasFormulaOrSymbols ? c3Max : Math.round(c3Max * 0.5 * 2) / 2;
        const c4 = hasBulletStructure ? c4Max : Math.round(c4Max * 0.5 * 2) / 2;
        const totalAwarded = Math.min(maxMarks, c1 + c2 + c3 + c4);
        const pct = totalAwarded / maxMarks;
        const gradeLetter =
          pct >= 0.85 ? 'A+' : pct >= 0.75 ? 'A' : pct >= 0.65 ? 'B+' : pct >= 0.5 ? 'B' : 'C';

        const keyTermsFromQ = question
          .replace(/[^a-zA-Z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length > 5 && !/^(explain|describe|derive|discuss|state|define|between|what|write)$/i.test(w))
          .slice(0, 4);

        parsed = {
          marksAwarded: totalAwarded,
          gradeLetter,
          rubricBreakdown: [
            {
              criterion: 'Introduction & Core Definition',
              awarded: c1,
              max: c1Max,
              comment:
                wordCount >= 25
                  ? 'Clear opening statement of the core concept.'
                  : 'Start with a formal 2-line textbook definition before explaining.',
            },
            {
              criterion: 'Conceptual Depth & Derivation / Mechanism',
              awarded: c2,
              max: c2Max,
              comment:
                lengthRatio >= 0.75
                  ? 'Good analytical depth covering the primary mechanism.'
                  : `Expand the core working steps (${wordCount} words written; aim for ~${targetWords}+ words for a ${maxMarks}-mark question).`,
            },
            {
              criterion: 'Formulas, Diagram Labels & Examples',
              awarded: c3,
              max: c3Max,
              comment: hasFormulaOrSymbols
                ? 'Includes governing equations / quantitative expressions.'
                : 'Add a governing mathematical formula, block diagram reference, or concrete real-world example.',
            },
            {
              criterion: 'Point-wise Structure & Technical Keywords',
              awarded: c4,
              max: c4Max,
              comment: hasBulletStructure
                ? 'Well-structured with numbered/bulleted sub-points.'
                : 'University evaluators spend <45 seconds per page—use numbered sub-headings instead of a single paragraph.',
            },
          ],
          missingKeywords:
            keyTermsFromQ.length > 0
              ? [
                  ...keyTermsFromQ.map((k) => `${k} governing equation`),
                  'Boundary conditions / Assumptions',
                  'Labeled schematic diagram',
                ].slice(0, 4)
              : [
                  'Governing mathematical relation',
                  'Standard SI units & assumptions',
                  'Labeled block diagram',
                  'Practical application example',
                ],
          examinerFeedback: `You scored ${totalAwarded}/${maxMarks} (${wordCount} words). ${
            !hasFormulaOrSymbols
              ? 'Always box the key formula or equation right after the definition—it carries 20% of the step-marks. '
              : ''
          }${
            !hasBulletStructure
              ? 'Break your explanation into 4–6 numbered points with underlined keywords so the examiner awards full step-marks.'
              : 'To reach full marks, state the underlying assumptions and add one practical engineering/scientific application at the end.'
          }`,
          modelTopperAnswer: `### ${maxMarks}-Mark University Topper Answer: ${question}\n\n**1. Formal Definition & Principle**\n- State the fundamental law/concept governing **${question.slice(0, 80)}** clearly in 2 lines.\n- Underline key technical terms so the evaluator spots them immediately.\n\n**2. Governing Equation / Mathematical Formulation**\n- Write the standard equation with every variable and SI unit explicitly defined.\n- State the key assumptions or boundary conditions under which the principle holds.\n\n**3. Step-by-Step Mechanism / Derivation**\n- **Step 1 (Initial State / Input):** Describe the starting configuration and system parameters.\n- **Step 2 (Core Process):** Explain the intermediate transformation and governing mechanism.\n- **Step 3 (Final Output / Result):** Derive the final expression and highlight the physical significance.\n\n**4. Diagrammatic Representation & Application**\n- Include a neat labeled schematic or curve showing the relationship between variables.\n- **Real-World Application:** Cite 1–2 standard industrial or scientific applications to secure the final impression mark.`,
        };
      }

      return res.json({
        ok: true,
        evaluation: {
          id: `eval_${Date.now()}`,
          question,
          maxMarks,
          studentAnswer,
          marksAwarded: Number(parsed.marksAwarded) || 0,
          gradeLetter: String(parsed.gradeLetter || 'B+'),
          rubricBreakdown: Array.isArray(parsed.rubricBreakdown) ? parsed.rubricBreakdown : [],
          missingKeywords: Array.isArray(parsed.missingKeywords) ? parsed.missingKeywords : [],
          examinerFeedback: String(parsed.examinerFeedback || ''),
          modelTopperAnswer: String(parsed.modelTopperAnswer || ''),
          subject,
          createdAt: Date.now(),
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not evaluate answer right now. Please retry.',
      });
    }
  });

  // 2A. Create Quiz Battle (WhatsApp shareable link, no signup needed to play)
  app.post('/api/study/quiz-battle/create', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || 'Kinich Speed Quiz Battle').trim().slice(0, 160);
      const topic = String(req.body?.topic || title).trim().slice(0, 140);
      const creatorName = String(req.body?.creatorName || 'Kinich Challenger').trim().slice(0, 80);
      const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];
      const contextText = String(req.body?.contextText || '').trim().slice(0, 4000);

      let questions = rawQuestions
        .filter((q: any) => q && q.question && Array.isArray(q.options) && q.options.length >= 2)
        .slice(0, 10)
        .map((q: any, i: number) => ({
          id: String(q.id || `qb_${i + 1}`),
          question: String(q.question).slice(0, 400),
          options: q.options.slice(0, 4).map((o: any) => String(o).slice(0, 200)),
          correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
          explanation: String(q.explanation || 'Core concept verification.').slice(0, 400),
        }));

      if (questions.length < 3) {
        const prompt = `Create a 5-question multiple-choice Quiz Battle on the topic "${topic}".
${contextText ? `Reference material:\n${contextText.slice(0, 2000)}` : ''}
Return ONLY valid JSON:
{
  "questions": [
    {
      "id": "q1",
      "question": "Clear exam-level question?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-sentence explanation"
    }
  ]
}`;
        const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 8500 });
        const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length >= 3) {
          questions = parsed.questions.slice(0, 5).map((q: any, idx: number) => ({
            id: `qb_q${idx + 1}`,
            question: String(q.question || `Question ${idx + 1} on ${topic}`),
            options: Array.isArray(q.options) && q.options.length >= 4
              ? q.options.slice(0, 4).map(String)
              : ['Principle A', 'Principle B', 'Principle C', 'Principle D'],
            correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
            explanation: String(q.explanation || `Core principle of ${topic}.`),
          }));
        }
      }

      if (questions.length === 0) {
        questions = [
          {
            id: 'qb_q1',
            question: `In ${topic}, which principle governs conservation of energy and state transitions?`,
            options: [
              'First Law — Conservation of total energy in a closed cycle',
              'Random thermal dissipation without work',
              'Zero state gradient across all boundaries',
              'Static equilibrium independent of input',
            ],
            correctIndex: 0,
            explanation: `The fundamental conservation law governs energy balance across ${topic}.`,
          },
          {
            id: 'qb_q2',
            question: `When solving numerical problems in ${topic}, what is the first condition to verify?`,
            options: [
              'System boundary conditions, SI units, and governing assumptions',
              'Skipping intermediate variables',
              'Ignoring dimensional consistency',
              'Assuming constant non-linear drift',
            ],
            correctIndex: 0,
            explanation: 'Verifying SI units and boundary assumptions prevents 80% of exam errors.',
          },
          {
            id: 'qb_q3',
            question: `Which graphical relationship best characterizes linear vs. rate-limited behavior in ${topic}?`,
            options: [
              'Slope represents the instantaneous rate of change with respect to the independent variable',
              'Area under the curve is always zero',
              'Intercept is independent of initial conditions',
              'Curve is always a vertical line',
            ],
            correctIndex: 0,
            explanation: 'The derivative (slope) measures the instantaneous rate of change.',
          },
          {
            id: 'qb_q4',
            question: `For a 10-mark university question on ${topic}, which structure scores maximum marks?`,
            options: [
              'Formal definition + Governing formula + Labeled diagram + Step-by-step derivation',
              'Single unformatted paragraph without equations',
              'Only writing the final numerical value',
              'Listing unrelated chapter titles',
            ],
            correctIndex: 0,
            explanation: 'University marking schemes allocate dedicated step-marks for formula, diagram, and derivation.',
          },
          {
            id: 'qb_q5',
            question: `What happens when the primary driving parameter in ${topic} is doubled under ideal linear conditions?`,
            options: [
              'The proportional output response doubles linearly',
              'The system output drops to zero',
              'The governing constant changes sign',
              'No change occurs in any variable',
            ],
            correctIndex: 0,
            explanation: 'Under linear ideal conditions, response scales directly with the driving parameter.',
          },
        ];
      }

      const battleId = `qb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const now = Date.now();
      const battle = {
        id: battleId,
        title,
        topic,
        creatorName,
        questions,
        entries:
          req.body?.initialScore !== undefined
            ? [
                {
                  id: `ent_${now}`,
                  playerName: creatorName,
                  score: Number(req.body.initialScore) || 0,
                  total: questions.length,
                  timeMs: Number(req.body.initialTimeMs) || 21000,
                  submittedAt: now,
                },
              ]
            : [],
        createdAt: now,
        updatedAt: now,
      };

      quizBattlesMemory.set(battleId, battle);

      return res.json({
        ok: true,
        battle,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not create Quiz Battle.',
      });
    }
  });

  // 2B. Fetch Quiz Battle by ID (No signup required)
  app.get('/api/study/quiz-battle/:battleId', async (req: Request, res: Response) => {
    const battleId = String(req.params.battleId || '').trim();
    const battle = quizBattlesMemory.get(battleId) || quizBattlesMemory.get(defaultBattleId);
    if (!battle) {
      return res.status(404).json({ ok: false, error: 'Quiz Battle not found.' });
    }
    return res.json({ ok: true, battle });
  });

  // 2C. Submit Quiz Battle Score to Leaderboard (No signup required)
  app.post('/api/study/quiz-battle/:battleId/submit', async (req: Request, res: Response) => {
    try {
      const battleId = String(req.params.battleId || '').trim();
      const playerName = String(req.body?.playerName || 'Guest Challenger').trim().slice(0, 60) || 'Guest Challenger';
      const score = Math.max(0, Math.min(20, Number(req.body?.score) || 0));
      const total = Math.max(1, Math.min(20, Number(req.body?.total) || 5));
      const timeMs = Math.max(1000, Math.min(600000, Number(req.body?.timeMs) || 25000));

      let battle = quizBattlesMemory.get(battleId);
      if (!battle) {
        battle = {
          ...(quizBattlesMemory.get(defaultBattleId) || {}),
          id: battleId || defaultBattleId,
          entries: [],
        };
      }

      const entry = {
        id: `ent_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        playerName,
        score,
        total,
        timeMs,
        submittedAt: Date.now(),
      };

      battle.entries = [...(Array.isArray(battle.entries) ? battle.entries : []), entry]
        .sort((a: any, b: any) => b.score - a.score || a.timeMs - b.timeMs)
        .slice(0, 100);
      battle.updatedAt = Date.now();
      quizBattlesMemory.set(battle.id, battle);

      return res.json({
        ok: true,
        entry,
        battle,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not submit score.',
      });
    }
  });

  // 3. Playlist -> Full Course (Paste a playlist or subject -> Course modules + progress + Final Test)
  app.post('/api/study/playlist-course', async (req: Request, res: Response) => {
    try {
      const playlistUrl = String(req.body?.playlistUrl || '').trim().slice(0, 2048);
      const customTitle = String(req.body?.title || '').trim().slice(0, 200);

      if (!playlistUrl && !customTitle) {
        return res.status(400).json({
          ok: false,
          error: 'Paste a YouTube playlist link or course topic to generate your course.',
        });
      }

      const listMatch = playlistUrl.match(/[?&]list=([a-zA-Z0-9_-]+)/);
      const videoMatch = playlistUrl.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      const inferredTopic =
        customTitle ||
        (listMatch
          ? `Complete University Course (Playlist ${listMatch[1].slice(0, 8)})`
          : playlistUrl.startsWith('http')
          ? 'Complete Engineering & Science Lecture Series'
          : playlistUrl);

      const prompt = `Transform this YouTube playlist or subject ("${inferredTopic}", URL: "${playlistUrl}") into a structured 5-module university course with a 5-question Final Certification Test.
Return ONLY valid JSON:
{
  "title": "Course Title",
  "modules": [
    {
      "id": "mod_1",
      "moduleNumber": 1,
      "title": "Lecture 1: Foundations & Core Principles",
      "durationLabel": "24 min",
      "keyTakeaways": ["Takeaway 1", "Takeaway 2", "Takeaway 3"]
    }
  ],
  "finalTestQuestions": [
    {
      "id": "ft_1",
      "question": "Comprehensive final exam question?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Clear explanation"
    }
  ]
}`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 9000 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      const defaultVideoId = videoMatch ? videoMatch[1] : undefined;
      const modules =
        parsed && Array.isArray(parsed.modules) && parsed.modules.length >= 3
          ? parsed.modules.slice(0, 8).map((m: any, i: number) => ({
              id: `mod_${i + 1}`,
              moduleNumber: i + 1,
              title: String(m.title || `Module ${i + 1}: Core Concepts`),
              durationLabel: String(m.durationLabel || `${18 + i * 4} min`),
              videoId: i === 0 ? defaultVideoId : undefined,
              keyTakeaways: Array.isArray(m.keyTakeaways)
                ? m.keyTakeaways.slice(0, 4).map(String)
                : [
                    'Core definitions, governing assumptions, and SI units',
                    'Step-by-step mathematical derivation for 10-mark exam questions',
                    'Solved university numerical examples and edge cases',
                  ],
            }))
          : [
              {
                id: 'mod_1',
                moduleNumber: 1,
                title: `Lecture 1: Foundations & First Principles of ${inferredTopic}`,
                durationLabel: '22 min',
                videoId: defaultVideoId,
                keyTakeaways: [
                  'Core definitions, taxonomy, and physical intuition',
                  'Standard notation, SI units, and boundary conditions',
                  '2-mark short-answer definitions frequently asked in exams',
                ],
              },
              {
                id: 'mod_2',
                moduleNumber: 2,
                title: 'Lecture 2: Governing Equations & Mathematical Derivations',
                durationLabel: '28 min',
                keyTakeaways: [
                  'Step-by-step derivation of the primary governing equation',
                  'Graphical representation and slope/area interpretation',
                  '5-mark and 10-mark university derivation checkpoints',
                ],
              },
              {
                id: 'mod_3',
                moduleNumber: 3,
                title: 'Lecture 3: System Architecture, Mechanisms & Case Studies',
                durationLabel: '26 min',
                keyTakeaways: [
                  'Block diagram construction and signal/energy flow',
                  'Comparison of ideal vs. real-world operating efficiency',
                  'High-probability comparison table for university exams',
                ],
              },
              {
                id: 'mod_4',
                moduleNumber: 4,
                title: 'Lecture 4: Solved Numericals & Design Problems',
                durationLabel: '31 min',
                keyTakeaways: [
                  'Standard 3-step numerical problem-solving template',
                  'Unit conversion traps and sign convention rules',
                  'Worked past-paper university numericals',
                ],
              },
              {
                id: 'mod_5',
                moduleNumber: 5,
                title: 'Lecture 5: Rapid Revision & Past-Paper Synthesis',
                durationLabel: '19 min',
                keyTakeaways: [
                  'Complete formula sheet consolidation across all lectures',
                  'Top examiner red-pen mistakes to avoid',
                  'Final Course Readiness & Mock Assessment',
                ],
              },
            ];

      const finalTestQuestions =
        parsed && Array.isArray(parsed.finalTestQuestions) && parsed.finalTestQuestions.length >= 3
          ? parsed.finalTestQuestions.slice(0, 5).map((q: any, idx: number) => ({
              id: `ft_${idx + 1}`,
              question: String(q.question || `Course Assessment Question ${idx + 1}`),
              options:
                Array.isArray(q.options) && q.options.length >= 4
                  ? q.options.slice(0, 4).map(String)
                  : ['Option A', 'Option B', 'Option C', 'Option D'],
              correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
              explanation: String(q.explanation || 'Covers core syllabus concepts.'),
            }))
          : [
              {
                id: 'ft_1',
                question: `In Lecture 1 of ${inferredTopic}, why must boundary conditions be stated before applying the governing equation?`,
                options: [
                  'Because the governing equation is valid only within defined equilibrium/linearity assumptions',
                  'Because boundary conditions eliminate all variables',
                  'Because SI units are optional when boundaries are open',
                  'Because derivations do not require initial states',
                ],
                correctIndex: 0,
                explanation: 'Stating assumptions and boundary conditions is required for valid physical/mathematical modeling.',
              },
              {
                id: 'ft_2',
                question: 'Which section of a 10-mark derivation carries the highest step-mark weightage in university grading?',
                options: [
                  'Governing equation setup + labeled schematic diagram + intermediate derivation steps',
                  'Writing only the final boxed answer without steps',
                  'Repeating the question text three times',
                  'Omitting units in numerical substitutions',
                ],
                correctIndex: 0,
                explanation: 'University marking schemes allocate 60–70% of marks to intermediate steps, formula, and diagram.',
              },
              {
                id: 'ft_3',
                question: 'When comparing ideal vs. practical performance in Module 3, what accounts for the efficiency gap?',
                options: [
                  'Irreversible losses, friction/resistance, and non-ideal boundary dissipation',
                  'Creation of excess energy from nothing',
                  'Zero entropy generation in real systems',
                  'Infinite thermal conductivity in insulators',
                ],
                correctIndex: 0,
                explanation: 'Real-world systems experience irreversible dissipative losses.',
              },
              {
                id: 'ft_4',
                question: 'What is the safest way to avoid unit-conversion errors in Module 4 numerical problems?',
                options: [
                  'Convert all given parameters to standard SI base units before substituting into the formula',
                  'Mix CGS and SI units in the same equation',
                  'Round intermediate exponents to zero',
                  'Drop powers of 10 during calculation',
                ],
                correctIndex: 0,
                explanation: 'Converting all inputs to standard SI base units before substitution prevents order-of-magnitude errors.',
              },
              {
                id: 'ft_5',
                question: 'Across the full playlist course, how do the theoretical derivation and graphical slope relate?',
                options: [
                  'The analytical derivative corresponds directly to the instantaneous slope of the characteristic curve',
                  'The graph is unrelated to the governing formula',
                  'The slope is always constant regardless of exponent',
                  'Graphical area only applies to dimensionless constants',
                ],
                correctIndex: 0,
                explanation: 'Calculus links the analytical rate of change directly to the slope on the characteristic graph.',
              },
            ];

      const course = {
        id: `course_${Date.now().toString(36)}`,
        title: String(parsed?.title || inferredTopic).slice(0, 200),
        playlistUrl: playlistUrl || 'https://www.youtube.com/playlist',
        modules,
        completedVideoIds: [],
        finalTestQuestions,
        progressPercent: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      return res.json({ ok: true, course });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not build course from playlist.',
      });
    }
  });

  // 4. Important Questions ("Top 10 likely exam questions" from the lecture)
  app.post('/api/study/important-questions', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || 'Core Lecture Topic').trim().slice(0, 200);
      const content = String(req.body?.content || '').trim().slice(0, 6000);

      const prompt = `Generate the "Top 10 Likely University Exam Questions" from this lecture: "${title}".
${content ? `Lecture Content:\n${content.slice(0, 3500)}` : ''}
Include a mix of 2-Mark (Short), 5-Mark (Analytical), and 10-Mark (Long Derivation/Essay) questions.
Return ONLY valid JSON:
{
  "questions": [
    {
      "number": 1,
      "question": "Exam question text",
      "marks": 2 | 5 | 10,
      "probabilityTag": "Very High Probability" | "Frequently Asked" | "Core Derivation",
      "keyPoints": ["Point 1", "Point 2", "Point 3"],
      "modelAnswer": "Concise model answer for full marks"
    }
  ]
}`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 9000 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      let questions =
        parsed && Array.isArray(parsed.questions) && parsed.questions.length >= 5
          ? parsed.questions.slice(0, 10).map((q: any, idx: number) => ({
              number: idx + 1,
              question: String(q.question || `Question ${idx + 1}`),
              marks: (Number(q.marks) === 2 ? 2 : Number(q.marks) === 5 ? 5 : 10) as 2 | 5 | 10,
              probabilityTag: String(q.probabilityTag || 'High Probability'),
              keyPoints: Array.isArray(q.keyPoints) ? q.keyPoints.slice(0, 4).map(String) : [],
              modelAnswer: String(q.modelAnswer || ''),
            }))
          : [];

      if (questions.length < 10) {
        const fallbackTemplates: Array<{
          marks: 2 | 5 | 10;
          prob: string;
          q: string;
          pts: string[];
          ans: string;
        }> = [
          {
            marks: 2,
            prob: 'Asked Every Year (Part-A)',
            q: `Define the fundamental principle of ${title} and state its SI units.`,
            pts: ['Formal 2-line textbook definition', 'Governing equation with SI units'],
            ans: `${title} is governed by its primary conservation/rate relation. Always state the formal definition followed by the standard SI unit expression.`,
          },
          {
            marks: 2,
            prob: 'High Probability (Part-A)',
            q: `State the key assumptions and boundary conditions required for ${title}.`,
            pts: ['Steady-state / equilibrium assumption', 'Linearity and system boundary constraints'],
            ans: '1) The system operates in steady-state equilibrium. 2) Material/system parameters remain isotropic and linear within the operating range.',
          },
          {
            marks: 2,
            prob: 'Frequently Asked (Part-A)',
            q: `Distinguish between ideal and practical operating characteristics in ${title}.`,
            pts: ['Ideal: zero dissipative loss', 'Practical: finite resistance/entropy losses'],
            ans: 'In an ideal system, energy/signal transfer is 100% reversible; in a practical system, parasitic losses and boundary effects reduce efficiency.',
          },
          {
            marks: 5,
            prob: 'Very High Probability (Part-B)',
            q: `Explain the working mechanism of ${title} with a neat labeled block/schematic diagram.`,
            pts: ['Labeled schematic diagram', 'Input-to-output stage breakdown', 'Governing formula'],
            ans: 'Start with a labeled schematic diagram showing input, processing core, and output. Explain each stage in 4 bullet points and box the governing equation.',
          },
          {
            marks: 5,
            prob: 'Core Numerical (Part-B)',
            q: `Derive the relationship between the primary variables in ${title} and sketch the characteristic curve.`,
            pts: ['Differential/algebraic setup', 'Integration/simplification steps', 'Characteristic graph'],
            ans: 'Set up the differential rate equation, apply initial boundary conditions, simplify to the closed-form equation, and plot the characteristic curve.',
          },
          {
            marks: 5,
            prob: 'Frequently Asked (Part-B)',
            q: `Compare the advantages, limitations, and engineering applications of ${title}.`,
            pts: ['3 distinct advantages', '2 practical limitations', '2 real-world industrial applications'],
            ans: 'Present a 3-column comparison covering efficiency/accuracy advantages, operating limitations, and two real-world engineering use cases.',
          },
          {
            marks: 5,
            prob: 'High Probability (Part-B)',
            q: `How do external parameter variations affect stability and performance in ${title}?`,
            pts: ['Sensitivity equation', 'Temperature/load drift behavior', 'Compensation technique'],
            ans: 'Analyze parameter sensitivity using partial derivatives, show how load/temperature shifts the operating point, and state the standard compensation method.',
          },
          {
            marks: 10,
            prob: 'Must-Revise 10-Mark Derivation (Part-C)',
            q: `Derive from first principles the complete mathematical model for ${title}, state all assumptions, and discuss special cases.`,
            pts: [
              'First-principles physical model & diagram (2m)',
              'Step-by-step mathematical derivation (5m)',
              'Limiting / special boundary cases (2m)',
              'Practical significance (1m)',
            ],
            ans: '1) Define the system and draw the control volume/diagram. 2) Apply conservation laws to formulate the governing differential equation. 3) Solve under boundary conditions. 4) Evaluate limiting cases (t → 0 and t → ∞).',
          },
          {
            marks: 10,
            prob: 'Topper Numerical + Theory (Part-C)',
            q: `Design and analyze a complete system based on ${title} and evaluate its efficiency under varying load conditions.`,
            pts: [
              'System architecture & governing equations (3m)',
              'Efficiency derivation & loss breakdown (4m)',
              'Performance curve & optimization strategy (3m)',
            ],
            ans: 'Combine the theoretical efficiency derivation with a loss-allocation breakdown, plot efficiency vs. load, and prove the condition for maximum efficiency.',
          },
          {
            marks: 10,
            prob: 'Comprehensive Synthesis (Part-C)',
            q: `Critically evaluate the theoretical framework of ${title} and compare classical vs. modern implementations with examples.`,
            pts: [
              'Classical formulation & constraints (3m)',
              'Modern analytical/computational improvements (4m)',
              'Comparative table & industrial case study (3m)',
            ],
            ans: 'Contrast the classical formulation with modern implementations in a structured comparison table, supported by equations and an industrial case study.',
          },
        ];

        questions = fallbackTemplates.map((item, idx) => ({
          number: idx + 1,
          question: item.q,
          marks: item.marks,
          probabilityTag: item.prob,
          keyPoints: item.pts,
          modelAnswer: item.ans,
        }));
      }

      return res.json({
        ok: true,
        title,
        questions,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate important questions.',
      });
    }
  });

  // 5. One-Page Cheat Sheet (Formulas, definitions, key points & exam traps to print as PDF)
  app.post('/api/study/cheat-sheet', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || 'Core Subject Revision').trim().slice(0, 200);
      const content = String(req.body?.content || '').trim().slice(0, 6000);

      const prompt = `Create a high-density "One-Page Night-Before-Exam Cheat Sheet" for "${title}".
${content ? `Source Material:\n${content.slice(0, 3500)}` : ''}
Return ONLY valid JSON:
{
  "title": "${title} — 1-Page Exam Cheat Sheet",
  "formulas": [
    { "name": "Formula Name", "expression": "Mathematical equation", "variables": "Where x = ..., y = ..." }
  ],
  "definitions": [
    { "term": "Key Term", "definition": "Crisp 1-line exam definition" }
  ],
  "keyPoints": ["High-yield point 1", "High-yield point 2"],
  "examTraps": ["Common mistake 1 and how to avoid it", "Common mistake 2"]
}`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 8500 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      const sheet = {
        title: String(parsed?.title || `${title} — One-Page Night-Before Cheat Sheet`),
        formulas:
          parsed && Array.isArray(parsed.formulas) && parsed.formulas.length >= 2
            ? parsed.formulas.slice(0, 6)
            : [
                {
                  name: 'Conservation & Balance Relation',
                  expression: 'ΔE_sys = E_in - E_out = Q - W',
                  variables: 'ΔE_sys = Internal energy change (J), Q = Heat input (J), W = Work output (J)',
                },
                {
                  name: 'System Efficiency & Performance Ratio',
                  expression: 'η = (Useful Output / Total Input) × 100%',
                  variables: 'η = Efficiency (%), bounded by ideal Carnot/theoretical limit',
                },
                {
                  name: 'First-Order Rate & Transient Response',
                  expression: 'y(t) = y_∞ + (y_0 - y_∞) · e^(-t / τ)',
                  variables: 'τ = Time constant (s), y_0 = Initial state, y_∞ = Steady-state value',
                },
                {
                  name: 'Sensitivity & Error Propagation',
                  expression: 'Δf / f ≈ ∑ |∂(ln f)/∂x_i| · Δx_i',
                  variables: 'x_i = Independent measured variables',
                },
              ],
        definitions:
          parsed && Array.isArray(parsed.definitions) && parsed.definitions.length >= 2
            ? parsed.definitions.slice(0, 6)
            : [
                {
                  term: 'Steady-State Equilibrium',
                  definition: 'Condition where macroscopic system variables remain invariant with respect to time (∂/∂t = 0).',
                },
                {
                  term: 'Time Constant (τ)',
                  definition: 'Time required for a step response to reach 63.2% of its final asymptotic change.',
                },
                {
                  term: 'Boundary Condition',
                  definition: 'Known physical or mathematical constraints at the spatial/temporal boundary of a system.',
                },
                {
                  term: 'Reversible Process',
                  definition: 'Idealized quasi-static transformation that can be reversed without leaving net entropy change.',
                },
              ],
        keyPoints:
          parsed && Array.isArray(parsed.keyPoints) && parsed.keyPoints.length >= 3
            ? parsed.keyPoints.slice(0, 6).map(String)
            : [
                'Always start 5/10-mark answers with a formal 2-line definition and boxed governing formula.',
                'Convert all numerical inputs to standard SI base units (K, Pa, m³, kg, s) before substituting.',
                'At t = 1τ, system reaches 63.2% of final value; at t = 5τ, system is >99.3% settled.',
                'Include a labeled schematic or characteristic P-V / V-I / response curve for step-marks.',
                'Verify dimensional homogeneity on both sides of every derived equation.',
              ],
        examTraps:
          parsed && Array.isArray(parsed.examTraps) && parsed.examTraps.length >= 2
            ? parsed.examTraps.slice(0, 4).map(String)
            : [
                'Trap 1: Substituting Celsius (°C) instead of absolute Kelvin (K = °C + 273.15) in thermodynamic ratios.',
                'Trap 2: Confusing sign conventions for work done BY the system vs. work done ON the system.',
                'Trap 3: Forgetting to label axes and units on sketched exam graphs (costs 1–2 marks).',
              ],
      };

      return res.json({ ok: true, cheatSheet: sheet });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate one-page cheat sheet.',
      });
    }
  });

  // 6. Mind Map (Visual concept map of the video/lecture)
  app.post('/api/study/mind-map', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || 'Core Concept Architecture').trim().slice(0, 160);
      const content = String(req.body?.content || '').trim().slice(0, 5000);

      const prompt = `Create a structured visual Mind Map of the concepts in "${title}".
${content ? `Context:\n${content.slice(0, 3000)}` : ''}
Return ONLY valid JSON:
{
  "rootTitle": "${title}",
  "centralThesis": "1-sentence core takeaway",
  "branches": [
    {
      "id": "b1",
      "title": "Branch Name",
      "relationLabel": "governs / leads to",
      "summary": "Short explanation",
      "children": [
        { "id": "b1_1", "label": "Sub-concept 1", "detail": "Key formula or fact" },
        { "id": "b1_2", "label": "Sub-concept 2", "detail": "Key application" }
      ]
    }
  ]
}`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 8500 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      const mindMap = {
        rootTitle: String(parsed?.rootTitle || title).slice(0, 100),
        centralThesis: String(
          parsed?.centralThesis ||
            `Unified conceptual map connecting first principles, mathematical formulations, and exam applications of ${title}.`
        ),
        branches:
          parsed && Array.isArray(parsed.branches) && parsed.branches.length >= 3
            ? parsed.branches.slice(0, 6).map((b: any, i: number) => ({
                id: `b_${i + 1}`,
                title: String(b.title || `Core Pillar ${i + 1}`),
                relationLabel: String(b.relationLabel || 'connects to'),
                summary: String(b.summary || 'Key conceptual mechanism'),
                children: Array.isArray(b.children)
                  ? b.children.slice(0, 4).map((c: any, j: number) => ({
                      id: `b_${i + 1}_${j + 1}`,
                      label: String(c.label || `Concept ${j + 1}`),
                      detail: String(c.detail || 'Core exam takeaway'),
                    }))
                  : [],
              }))
            : [
                {
                  id: 'b_1',
                  title: '1. First Principles & Definitions',
                  relationLabel: 'defined by',
                  summary: 'Foundational laws, state variables, and SI units',
                  children: [
                    { id: 'b_1_1', label: 'State & Control Variables', detail: 'Intensive vs. extensive properties' },
                    { id: 'b_1_2', label: 'Boundary Assumptions', detail: 'Equilibrium & linearity criteria' },
                  ],
                },
                {
                  id: 'b_2',
                  title: '2. Mathematical Formulation',
                  relationLabel: 'quantified via',
                  summary: 'Governing differential & algebraic equations',
                  children: [
                    { id: 'b_2_1', label: 'Conservation Law', detail: 'Input − Output = Accumulation' },
                    { id: 'b_2_2', label: 'Characteristic Curve', detail: 'Slope = instantaneous rate' },
                  ],
                },
                {
                  id: 'b_3',
                  title: '3. System Mechanism & Flow',
                  relationLabel: 'operates through',
                  summary: 'Stage-by-stage transformation and feedback',
                  children: [
                    { id: 'b_3_1', label: 'Primary Stage', detail: 'Excitation & energy coupling' },
                    { id: 'b_3_2', label: 'Efficiency & Losses', detail: 'η = Output / Input' },
                  ],
                },
                {
                  id: 'b_4',
                  title: '4. Exam Numericals & Applications',
                  relationLabel: 'tested in',
                  summary: 'High-yield 5/10-mark derivations and real-world uses',
                  children: [
                    { id: 'b_4_1', label: '10-Mark Derivation', detail: 'Step-by-step proof + diagram' },
                    { id: 'b_4_2', label: 'Engineering Use Case', detail: 'Practical design & optimization' },
                  ],
                },
              ],
      };

      return res.json({ ok: true, mindMap });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate mind map.',
      });
    }
  });

  // 7. Code Extractor (Pulls clean runnable code from coding tutorials)
  app.post('/api/study/code-extractor', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || 'Algorithms & Data Structures Tutorial').trim().slice(0, 180);
      const content = String(req.body?.content || '').trim().slice(0, 7000);
      const preferredLanguage = String(req.body?.language || 'python').trim().toLowerCase();

      const prompt = `Extract clean, runnable, well-commented code files from this coding tutorial/lecture: "${title}".
${content ? `Transcript / Notes:\n${content.slice(0, 4000)}` : ''}
Preferred language if not explicit: ${preferredLanguage}.
Return ONLY valid JSON:
{
  "files": [
    {
      "id": "file_1",
      "filename": "solution.py",
      "language": "python" | "javascript" | "typescript" | "cpp" | "java",
      "description": "What this code implements",
      "complexity": "Time: O(n log n) · Space: O(n)",
      "code": "Full runnable code with test case at bottom",
      "expectedOutput": "Console output when executed"
    }
  ]
}`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 9000 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      const files =
        parsed && Array.isArray(parsed.files) && parsed.files.length >= 1
          ? parsed.files.slice(0, 5).map((f: any, idx: number) => ({
              id: `code_${idx + 1}`,
              filename: String(f.filename || `snippet_${idx + 1}.py`),
              language: String(f.language || 'python').toLowerCase(),
              description: String(f.description || 'Extracted implementation from lecture'),
              complexity: String(f.complexity || 'Time: O(n) · Space: O(1)'),
              code: String(f.code || ''),
              expectedOutput: String(f.expectedOutput || 'Execution completed successfully.'),
            }))
          : [
              {
                id: 'code_1',
                filename: 'tutorial_implementation.py',
                language: 'python',
                description: `Core Python implementation & test harness for ${title}`,
                complexity: 'Time: O(n log n) · Space: O(n)',
                code: `# Extracted Runnable Code — ${title}\nfrom typing import List, Dict, Tuple\n\ndef solve_core_algorithm(data: List[int], target: int) -> Dict[str, object]:\n    \"\"\"\n    Clean, production-ready implementation extracted from the lecture.\n    Uses two-pointer / hash-lookup optimization for O(n) pass.\n    \"\"\"\n    seen: Dict[int, int] = {}\n    steps: List[str] = []\n\n    for idx, val in enumerate(data):\n        complement = target - val\n        steps.append(f"Step {idx + 1}: checking val={val}, need={complement}")\n        if complement in seen:\n            return {\n                "found": True,\n                "indices": (seen[complement], idx),\n                "values": (complement, val),\n                "steps_taken": len(steps),\n            }\n        seen[val] = idx\n\n    return {"found": False, "indices": (-1, -1), "steps_taken": len(steps)}\n\n\nif __name__ == "__main__":\n    sample_input = [4, 7, 11, 15, 2, 9]\n    target_sum = 16\n    result = solve_core_algorithm(sample_input, target_sum)\n    print(f"Input Array : {sample_input}")\n    print(f"Target      : {target_sum}")\n    print(f"Result      : {result}")`,
                expectedOutput: `Input Array : [4, 7, 11, 15, 2, 9]\nTarget      : 16\nResult      : {'found': True, 'indices': (1, 5), 'values': (7, 9), 'steps_taken': 6}`,
              },
              {
                id: 'code_2',
                filename: 'interactive_runner.js',
                language: 'javascript',
                description: `Runnable JavaScript / Node.js verification script for ${title}`,
                complexity: 'Time: O(n) · Space: O(n)',
                code: `// Runnable JS Verification — ${title}\nfunction runBenchmark(items, target) {\n  const lookup = new Map();\n  for (let i = 0; i < items.length; i++) {\n    const diff = target - items[i];\n    if (lookup.has(diff)) {\n      return { match: [diff, items[i]], indices: [lookup.get(diff), i] };\n    }\n    lookup.set(items[i], i);\n  }\n  return { match: null, indices: [-1, -1] };\n}\n\nconst output = runBenchmark([4, 7, 11, 15, 2, 9], 16);\nconsole.log("Verified Output:", JSON.stringify(output));`,
                expectedOutput: `Verified Output: {"match":[7,9],"indices":[1,5]}`,
              },
            ];

      return res.json({
        ok: true,
        title,
        files,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not extract code from tutorial.',
      });
    }
  });

  // 8. Concept Visualizer & Mastery Roadmap Generator (Interactive SVG diagrams + real Mastery Paths)
  app.post('/api/study/visualize', async (req: Request, res: Response) => {
    try {
      const topic = String(req.body?.topic || 'Core Physics & STEM Systems').trim().slice(0, 180);
      const context = String(req.body?.context || '').trim().slice(0, 5000);
      const mode = String(req.body?.mode || 'diagram').trim().toLowerCase();

      if (mode === 'mastery') {
        const masteryPrompt = `You are Kinich, a principal curriculum architect designing a concrete, domain-specific 5-stage mastery roadmap for "${topic}".
${context ? `Reference Material:\n${context}` : ''}
Rules:
- Every stage MUST name real concepts, laws, mechanisms, theorems, or techniques specific to "${topic}" (NEVER output generic filler like "${topic} Foundations", "Governing Equations & Laws", or "Mastery Verification").
- Order strictly from foundational prerequisites (Stage 1) to advanced synthesis and edge-case mastery (Stage 5).
- Include the exact prerequisite concept, a sharp actionable learning objective (under 24 words), and a real governing equation, law, or notation in "formula" (or empty string if non-mathematical).
Return ONLY valid JSON:
{
  "checkpoints": [
    {
      "id": "mp-0",
      "stage": "Stage 1",
      "title": "Specific Concept Title",
      "prerequisite": "Concrete prerequisite skill or prior stage",
      "objective": "Sharp, concrete mastery objective with measurable skill",
      "formula": "Key equation, notation, or mechanism (optional)"
    }
  ]
}`;

        const llmRes = await callAgentLlm({ prompt: masteryPrompt, responseMimeType: 'application/json', timeoutMs: 14000 });
        const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

        if (parsed && Array.isArray(parsed.checkpoints) && parsed.checkpoints.length >= 3) {
          const checkpoints = parsed.checkpoints.slice(0, 6).map((c: any, idx: number) => ({
            id: String(c.id || `mp-${idx}`),
            stage: String(c.stage || `Stage ${idx + 1}`).slice(0, 24),
            title: sanitizeProviderIdentityLeak(String(c.title || `Stage ${idx + 1}`), true).slice(0, 90),
            prerequisite: sanitizeProviderIdentityLeak(
              String(c.prerequisite || (idx === 0 ? 'Core foundations' : 'Previous stage')),
              true
            ).slice(0, 90),
            objective: sanitizeProviderIdentityLeak(String(c.objective || ''), true).slice(0, 220),
            formula: c.formula ? sanitizeProviderIdentityLeak(String(c.formula), true).slice(0, 140) : undefined,
          }));
          return res.json({ ok: true, topic, checkpoints });
        }

        return res.status(502).json({
          ok: false,
          error: `Could not synthesize a custom mastery path for "${topic}" right now. Please try again.`,
        });
      }

      const prompt = `You are Kinich, a principal STEM educator building a domain-accurate conceptual flow diagram for "${topic}".
${context ? `Reference Material:\n${context}` : ''}
Rules:
- Every node must name an authentic physical law, mathematical entity, or mechanism specific to "${topic}" (no generic textbook placeholders).
- Keep titles concise (3-5 words max) and details sharp with units or equations when helpful (under 18 words).
Return ONLY valid JSON:
{
  "nodes": [
    {
      "id": "n1",
      "title": "Short node title",
      "detail": "Concise mechanism, equation, or role",
      "tier": 0
    }
  ]
}
Include 4 to 6 nodes ordered progressively from tier 0 (foundational inputs/axioms), tier 1 (governing laws/interactions), to tier 2 (equilibrium, conserved quantities, or measurable outcomes).`;

      const llmRes = await callAgentLlm({ prompt, responseMimeType: 'application/json', timeoutMs: 14000 });
      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      if (parsed && Array.isArray(parsed.nodes) && parsed.nodes.length >= 3) {
        const nodes = parsed.nodes.slice(0, 6).map((n: any, idx: number) => ({
          id: String(n.id || `n_${idx + 1}`),
          title: sanitizeProviderIdentityLeak(String(n.title || `Concept ${idx + 1}`), true).slice(0, 60),
          detail: sanitizeProviderIdentityLeak(String(n.detail || 'Core conceptual stage'), true).slice(0, 140),
          tier: Math.max(0, Math.min(2, Number(n.tier ?? Math.floor(idx / 2)))),
        }));
        return res.json({ ok: true, topic, nodes });
      }

      return res.status(502).json({
        ok: false,
        error: `Could not generate a conceptual diagram for "${topic}" right now. Please try again.`,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate conceptual visualization.',
      });
    }
  });

  // 9. Deep Solve (Step-by-step STEM problem solver with dimensional checks)
  app.post('/api/study/deep-solve', async (req: Request, res: Response) => {
    try {
      const problem = String(req.body?.problem || '').trim().slice(0, 4000);
      const topic = String(req.body?.topic || 'STEM Problem Solving').trim().slice(0, 180);
      const context = String(req.body?.context || '').trim().slice(0, 6000);

      if (!problem) {
        return res.status(400).json({ ok: false, error: 'Problem prompt is required.' });
      }

      const prompt = `You are Kinich, a master STEM professor running Deep Solve mode for "${topic}".
Solve the student's problem with crystal clarity and rigor:
1. **Given & Target**: List known quantities with exact SI units and state assumptions.
2. **Governing Law**: State the exact physical law, theorem, or identity used and why it applies.
3. **Symbolic Derivation**: Show every algebraic/calculus step cleanly using LaTeX ($...$ inline, $$...$$ display). Do not skip algebra.
4. **Substitution & Dimensional Verification**: Plug in numbers, verify units cancel cleanly, and evaluate to appropriate significant figures.
5. **Limiting Case & Final Answer**: Check one physical limiting case and present a clear **Final Answer** line.
Never mention any AI provider or company name other than Kinich.

${context ? `Study Material Context:\n${context}\n\n` : ''}Problem:\n${problem}`;

      const llmRes = await callAgentLlm({ prompt, timeoutMs: 18000 });
      const rawSolution = String(llmRes?.text || '').trim();
      if (!rawSolution) {
        return res.status(502).json({
          ok: false,
          error: 'Deep Solve could not reach the solver model right now. Please try again in a moment.',
        });
      }

      const solution = sanitizeProviderIdentityLeak(rawSolution, true);

      return res.json({
        ok: true,
        topic,
        solution,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not complete Deep Solve.',
      });
    }
  });

  // 10. Visual Whiteboard Tutor (Sketchd / whiteboard-ai-tutor style interactive visual lessons)
  app.post('/api/study/sketch-lesson', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const promptText = String(req.body?.prompt || req.body?.topic || '').trim().slice(0, 2000);
      const topic = String(req.body?.topic || promptText || 'Visual Lesson').trim().slice(0, 180);
      const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
      const sketchNote = String(req.body?.sketchNote || '').trim().slice(0, 800);
      const includeImages = req.body?.includeImages !== false;

      if (!promptText) {
        return res.status(400).json({ ok: false, error: 'A lesson prompt or topic is required.' });
      }

      const historyContext = history
        .map((h: any) => `${h?.role === 'assistant' ? 'Tutor' : 'Student'}: ${String(h?.content || '').slice(0, 300)}`)
        .join('\n');

      const llmPrompt = `You are Kinich, a master visual whiteboard tutor creating high-craft drawn explanations on an 800x450 logical board. Never mention any AI provider or company name other than Kinich.
Topic: "${topic}"
User Request: "${promptText}"
${historyContext ? `Prior Session Context:\n${historyContext}\n` : ''}${
  sketchNote ? `Student drew/annotated on the whiteboard: ${sketchNote}\n` : ''
}
Pick the single best interactive moduleType from:
- "geometry" (for triangles, Pythagorean theorem, circles, area proofs; fill "geometry" with a, b, formula)
- "graph" (for physics trajectories, waves, calculus functions; fill "graph")
- "vocab_match" (for language learning & flashcards; fill "vocabPairs" with 5-6 items: [{"id":"v1","source":"term","target":"translation","phonetic":"optional","example":"optional"}])
- "gallery" (for history, cars, geography, art, monuments, or topics needing real photographs; set concise "imageQuery")
- "whiteboard" (for math fractions, equations, systems, biology, circuits, code architecture)

VISUAL DRAWING QUALITY RULES (CRITICAL):
- Each step must have 5 to 10 crisp, well-spaced geometric primitives (NEVER a single generic box!).
- Draw concrete visual models: e.g., for fractions draw equal-sized partitioned rectangles with shaded parts and a number line; for physics draw vectors, free-body boxes, curves, and labeled axes; for biology/systems draw multi-node flow arrows with equations and concise labels; for math proofs draw axes, tangent/secant lines, and highlighted terms.
- Use clean monochrome/slate board palette ONLY (NEVER orange):
  - Primary ink strokes / curves: "#f4f4f5"
  - Secondary structural lines / axes: "#94a3b8"
  - Soft fill / highlight bands: "rgba(148,163,184,0.16)" or "rgba(244,244,245,0.22)"
- Keep all coordinates strictly inside x: 40..760, y: 35..415 without overlapping text.

Return ONLY valid JSON:
{
  "title": "Concise lesson title",
  "subject": "Subject name",
  "moduleType": "whiteboard" | "geometry" | "graph" | "vocab_match" | "gallery",
  "summary": "Clear 2-3 sentence conceptual overview without raw asterisks",
  "imageQuery": "concise safe photo search query if photos help, or empty string",
  "steps": [
    {
      "id": "s1",
      "title": "Step title",
      "explanation": "Clear 2-3 sentence explanation tying directly to the strokes drawn on the board",
      "highlights": ["Concrete takeaway 1", "Concrete takeaway 2"],
      "keyFormula": "Optional equation or notation",
      "drawCommands": [
        { "type": "highlight", "x": 60, "y": 40, "w": 680, "h": 48, "color": "rgba(148,163,184,0.14)" },
        { "type": "text", "x": 80, "y": 72, "text": "Title on board", "size": 21, "bold": true, "color": "#f4f4f5" },
        { "type": "rect", "x": 80, "y": 140, "w": 180, "h": 90, "label": "Part A", "stroke": "#f4f4f5", "fill": "rgba(244,244,245,0.14)" },
        { "type": "rect", "x": 260, "y": 140, "w": 180, "h": 90, "label": "Part B", "stroke": "#94a3b8" },
        { "type": "arrow", "x1": 460, "y1": 185, "x2": 545, "y2": 185, "label": "transforms", "color": "#f4f4f5" },
        { "type": "circle", "cx": 630, "cy": 185, "r": 62, "label": "Result", "stroke": "#f4f4f5", "fill": "rgba(148,163,184,0.16)" }
      ]
    }
  ],
  "followUpSuggestions": ["Specific follow-up 1", "Specific follow-up 2", "Specific follow-up 3"],
  "geometry": null,
  "vocabPairs": null,
  "graph": null
}
Generate 3 to 4 visual steps.`;

      const shouldSearchPhotos =
        includeImages &&
        /\b(mustang|car|history|war|empire|rome|egypt|animal|bird|planet|galaxy|painting|artist|architecture|bridge|volcano|anatom|cell|photo|image|picture)\b/i.test(
          `${topic} ${promptText}`
        );

      const [llmRes, initialPhotos] = await Promise.all([
        callAgentLlm({ prompt: llmPrompt, responseMimeType: 'application/json', timeoutMs: 15000 }),
        shouldSearchPhotos && agentImageSearchBridge
          ? agentImageSearchBridge(`${topic} ${promptText}`.slice(0, 90), 4).catch(() => [])
          : Promise.resolve([]),
      ]);

      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;

      let photos = Array.isArray(initialPhotos) ? initialPhotos : [];
      const llmImageQuery = String(parsed?.imageQuery || '').trim();
      if (includeImages && photos.length === 0 && llmImageQuery && agentImageSearchBridge) {
        photos = await agentImageSearchBridge(llmImageQuery, 4).catch(() => []);
      }

      const normalizeStrokeHex = (raw: any, fallback: string): string => {
        if (typeof raw !== 'string' || !raw.trim()) return fallback;
        const low = raw.trim().toLowerCase();
        if (low.includes('fc4c01') || low.includes('e04300') || low.includes('f97316') || low.includes('ea580c') || low.includes('252,76,1')) {
          return fallback;
        }
        return raw;
      };

      const sanitizeDrawCommands = (cmds: any): any[] => {
        if (!Array.isArray(cmds)) return [];
        const valid: any[] = [];
        for (const cmd of cmds.slice(0, 14)) {
          if (!cmd || typeof cmd !== 'object') continue;
          const t = String(cmd.type || '');
          if (t === 'line' || t === 'arrow') {
            valid.push({
              type: t,
              x1: Number(cmd.x1 ?? 100),
              y1: Number(cmd.y1 ?? 200),
              x2: Number(cmd.x2 ?? 300),
              y2: Number(cmd.y2 ?? 200),
              dashed: Boolean(cmd.dashed),
              label: cmd.label ? sanitizeProviderIdentityLeak(String(cmd.label), true).slice(0, 40) : undefined,
              color: normalizeStrokeHex(cmd.color, '#94a3b8'),
              width: Number(cmd.width ?? 2.8),
            });
          } else if (t === 'rect' || t === 'highlight') {
            valid.push({
              type: t,
              x: Number(cmd.x ?? 80),
              y: Number(cmd.y ?? 80),
              w: Math.max(16, Number(cmd.w ?? 160)),
              h: Math.max(16, Number(cmd.h ?? 80)),
              label: cmd.label ? sanitizeProviderIdentityLeak(String(cmd.label), true).slice(0, 44) : undefined,
              stroke: normalizeStrokeHex(cmd.stroke, '#f4f4f5'),
              fill: cmd.fill ? normalizeStrokeHex(cmd.fill, 'rgba(148,163,184,0.16)') : undefined,
              color: normalizeStrokeHex(cmd.color, 'rgba(148,163,184,0.16)'),
            });
          } else if (t === 'circle') {
            valid.push({
              type: 'circle',
              cx: Number(cmd.cx ?? 400),
              cy: Number(cmd.cy ?? 225),
              r: Math.max(6, Math.min(180, Number(cmd.r ?? 50))),
              label: cmd.label ? sanitizeProviderIdentityLeak(String(cmd.label), true).slice(0, 36) : undefined,
              stroke: normalizeStrokeHex(cmd.stroke, '#f4f4f5'),
              fill: normalizeStrokeHex(cmd.fill, 'rgba(148,163,184,0.16)'),
            });
          } else if (t === 'text') {
            valid.push({
              type: 'text',
              x: Number(cmd.x ?? 90),
              y: Number(cmd.y ?? 90),
              text: sanitizeProviderIdentityLeak(String(cmd.text || ''), true).slice(0, 72),
              size: Math.max(12, Math.min(34, Number(cmd.size ?? 20))),
              bold: Boolean(cmd.bold),
              color: normalizeStrokeHex(cmd.color, '#f4f4f5'),
            });
          } else if (t === 'curve' && Array.isArray(cmd.points) && cmd.points.length >= 2) {
            valid.push({
              type: 'curve',
              points: cmd.points.slice(0, 30).map((p: any) => [Number(p?.[0] ?? 0), Number(p?.[1] ?? 0)]),
              color: normalizeStrokeHex(cmd.color, '#f4f4f5'),
              width: Number(cmd.width ?? 3),
              label: cmd.label ? sanitizeProviderIdentityLeak(String(cmd.label), true).slice(0, 40) : undefined,
            });
          }
        }
        return valid;
      };

      const parsedSteps =
        parsed && Array.isArray(parsed.steps) && parsed.steps.length >= 1
          ? parsed.steps.slice(0, 5).map((s: any, idx: number) => {
              const cmds = sanitizeDrawCommands(s?.drawCommands);
              return {
                id: String(s?.id || `step_${idx + 1}`),
                title: sanitizeProviderIdentityLeak(String(s?.title || `${idx + 1}. Visual Step`), true).slice(0, 90),
                explanation: sanitizeProviderIdentityLeak(String(s?.explanation || ''), true).slice(0, 900),
                highlights: Array.isArray(s?.highlights)
                  ? s.highlights.slice(0, 4).map((h: any) => sanitizeProviderIdentityLeak(String(h), true).slice(0, 120))
                  : [],
                keyFormula: s?.keyFormula ? sanitizeProviderIdentityLeak(String(s.keyFormula), true).slice(0, 120) : undefined,
                drawCommands:
                  cmds.length > 0
                    ? cmds
                    : [
                        { type: 'highlight', x: 60, y: 45, w: 680, h: 52, color: 'rgba(148,163,184,0.14)' },
                        { type: 'text', x: 80, y: 78, text: sanitizeProviderIdentityLeak(String(s?.title || topic), true).slice(0, 48), size: 22, bold: true, color: '#f4f4f5' },
                        { type: 'rect', x: 85, y: 155, w: 185, h: 110, stroke: '#94a3b8', fill: 'rgba(148,163,184,0.14)', label: 'Input State' },
                        { type: 'arrow', x1: 280, y1: 210, x2: 365, y2: 210, label: 'applies', color: '#f4f4f5' },
                        { type: 'rect', x: 375, y: 155, w: 185, h: 110, stroke: '#f4f4f5', fill: 'rgba(244,244,245,0.14)', label: 'Core Rule' },
                        { type: 'arrow', x1: 570, y1: 210, x2: 620, y2: 210, color: '#94a3b8' },
                        { type: 'circle', cx: 680, cy: 210, r: 54, stroke: '#f4f4f5', fill: 'rgba(148,163,184,0.16)', label: 'Outcome' },
                      ],
              };
            })
          : null;

      const allowedModules = new Set(['whiteboard', 'geometry', 'graph', 'vocab_match', 'gallery']);
      const moduleType =
        parsed && allowedModules.has(String(parsed.moduleType))
          ? String(parsed.moduleType)
          : photos.length > 0
          ? 'gallery'
          : 'whiteboard';

      const lesson = parsedSteps
        ? {
            id: `sketch_${Date.now()}`,
            title: sanitizeProviderIdentityLeak(String(parsed.title || topic), true).slice(0, 120),
            subject: sanitizeProviderIdentityLeak(String(parsed.subject || 'Visual Tutor'), true).slice(0, 60),
            moduleType,
            summary: sanitizeProviderIdentityLeak(
              String(parsed.summary || `Interactive visual lesson for ${topic}.`),
              true
            ).slice(0, 360),
            imageQuery: llmImageQuery || topic,
            steps: parsedSteps,
            geometry: parsed.geometry && typeof parsed.geometry === 'object' ? parsed.geometry : undefined,
            vocabPairs: Array.isArray(parsed.vocabPairs)
              ? parsed.vocabPairs
                  .slice(0, 8)
                  .map((p: any, idx: number) => {
                    if (!p || typeof p !== 'object') return null;
                    const source = String(p.source ?? p.term ?? p.word ?? p.front ?? p.question ?? '').trim();
                    const target = String(p.target ?? p.translation ?? p.meaning ?? p.definition ?? p.back ?? p.answer ?? '').trim();
                    if (!source || !target) return null;
                    return {
                      id: String(p.id || `vp_${idx + 1}`),
                      source: sanitizeProviderIdentityLeak(source, true).slice(0, 80),
                      target: sanitizeProviderIdentityLeak(target, true).slice(0, 80),
                      phonetic: p.phonetic ? sanitizeProviderIdentityLeak(String(p.phonetic), true).slice(0, 60) : undefined,
                      example: p.example ? sanitizeProviderIdentityLeak(String(p.example), true).slice(0, 140) : undefined,
                    };
                  })
                  .filter(Boolean)
              : undefined,
            graph: parsed.graph && typeof parsed.graph === 'object' ? parsed.graph : undefined,
            images: photos.slice(0, 4),
            followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
              ? parsed.followUpSuggestions.slice(0, 3).map((q: any) => sanitizeProviderIdentityLeak(String(q), true))
              : [
                  `Go deeper on ${topic}`,
                  `Quiz me visually on ${topic}`,
                  `Show another angle or example`,
                ],
            generatedLatencyMs: Date.now() - startedAt,
          }
        : null;

      return res.json({
        ok: true,
        lesson,
        images: photos.slice(0, 4),
        generatedLatencyMs: Date.now() - startedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not build visual whiteboard lesson.',
      });
    }
  });

  // 11. Physics Lab AI Simulation Generator (Prompt -> Validated 2D Custom Simulation Spec)
  app.post('/api/study/physics-sim', async (req: Request, res: Response) => {
    try {
      const promptText = String(req.body?.prompt || '').trim().slice(0, 500);
      const topic = String(req.body?.topic || promptText || '2D Physics Simulation').trim().slice(0, 180);
      const context = String(req.body?.context || '').trim().slice(0, 3000);

      if (!promptText) {
        return res.status(400).json({ ok: false, error: 'Simulation prompt is required.' });
      }

      const simPrompt = `You are Kinich, a computational physics engine architect. Design an accurate, stable 2D numerical simulation for the user's request.
User Request: "${promptText}"
${topic && topic !== promptText ? `Topic Context: "${topic}"` : ''}
${context ? `Study Notes:\n${context}\n` : ''}
Expression Syntax Rules (STRICT — evaluated by a safe math parser):
- Allowed operators: +  -  *  /  ^
- Allowed functions: sin(), cos(), tan(), sqrt(), abs(), exp(), log(), ln(), sign(), min(a,b), max(a,b), pow(a,b), atan2(y,x), hypot(x,y)
- Reserved dynamic state variables: x, y, vx, vy, r (sqrt(x^2+y^2)), v (sqrt(vx^2+vy^2)), t (seconds), pi, e
- Custom slider parameters: define 2 to 4 parameters in "params" using alphanumeric keys (e.g. "g", "k", "m", "B", "theta", "v0", "drag") that do NOT collide with x, y, vx, vy, r, v, t, pi, e.
- "initial": strings for { "x", "y", "vx", "vy" } evaluated using your slider parameter keys (NOT x/y/t).
- "axExpr" and "ayExpr": acceleration formulas in world units/s^2 (stay numerically stable without dividing by zero — wrap denominators in max(..., 1)).
- "peExpr": optional potential energy formula.
- "renderStyle": one of "particle", "orbit", "pendulum_rod", "spring_block", "incline".
  - Use "orbit" if attracting toward origin (0,0).
  - Use "pendulum_rod" if tethered to origin (0,0).
  - Use "spring_block" if oscillating around (0,0).
  - Use "incline" if sliding down a ramp (set "inclineAngleDeg" to ramp angle 10..60 and "floorY": 0).
  - Otherwise use "particle" (set "floorY": 0 and "restitution": 0..0.95 if it should bounce or hit the ground, else "floorY": null).
- Keep initial coordinates and accelerations scaled within roughly [-25, 25] world units so motion stays clearly visible in a 2D viewport.

Return ONLY valid JSON:
{
  "title": "Concise simulation title",
  "formula": "Readable governing equation string",
  "description": "1-2 sentence explanation of the physics model.",
  "renderStyle": "particle",
  "floorY": 0,
  "restitution": 0.8,
  "scaleHint": 12,
  "params": [
    { "key": "g", "label": "Gravity (g)", "unit": "m/s²", "min": 1, "max": 25, "step": 0.2, "defaultValue": 9.8 }
  ],
  "initial": { "x": "-5", "y": "8", "vx": "3", "vy": "0" },
  "axExpr": "-drag * vx",
  "ayExpr": "-g - drag * vy",
  "peExpr": "g * max(0, y)"
}`;

      const llmRes = await callAgentLlm({
        prompt: simPrompt,
        responseMimeType: 'application/json',
        timeoutMs: 14000,
      });

      const parsed = llmRes?.text ? safeExtractJsonObject(llmRes.text) : null;
      let spec = sanitizeCustomPhysicsSpec(parsed, promptText.slice(0, 64));

      // Verify numerical stability over several integration steps
      if (spec) {
        try {
          const defaultParams = getDefaultCustomParams(spec);
          let st = createInitialCustomPhysicsState(spec, defaultParams);
          for (let i = 0; i < 8; i++) {
            st = stepCustomPhysicsState(st, 0.02, spec, defaultParams);
            if (!Number.isFinite(st.pos.x) || !Number.isFinite(st.pos.y) || Math.hypot(st.pos.x, st.pos.y) > 1e5) {
              spec = null;
              break;
            }
          }
        } catch {
          spec = null;
        }
      }

      if (!spec) {
        spec = buildFallbackPhysicsSimulation(promptText);
      } else {
        spec = {
          ...spec,
          id: `custom-${Date.now()}`,
          title: sanitizeProviderIdentityLeak(spec.title, true),
          description: sanitizeProviderIdentityLeak(spec.description, true),
        };
      }

      return res.json({
        ok: true,
        spec,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Could not generate physics simulation.',
      });
    }
  });
}



