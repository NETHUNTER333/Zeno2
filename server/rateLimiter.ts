import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import {
  getDataDir,
  getRedisUrl,
  isTestRuntime as configIsTestRuntime,
  resolveTrustedClientIp,
  sendNormalizedError,
} from './config';
import {
  canUseServerFirestore,
  getServerFirestoreAdapter,
  hashBucketKey,
  logFirestoreSyncWarning,
  SERVER_COLLECTIONS,
  type ServerFirestoreAdapter,
} from './firestorePersistence';

/**
 * DEPLOYMENT NOTE — Horizontally Scaled Rate Limiting & Quota Ledger:
 * - When `REDIS_URL` is configured, `RedisSlidingWindowStore` executes an atomic Lua sliding-window
 *   script across all instances.
 * - When `REDIS_URL` is absent and Firebase Firestore is available, `FirestoreSlidingWindowStore`
 *   provides transactional cross-instance sliding-window enforcement automatically.
 * - Single-instance / local dev uses `InMemorySlidingWindowStore` plus persistent disk ledger
 *   (`$DATA_DIR/zeno_quota_ledger.json`) and Firestore sync (`/users/{userId}/quotas/{YYYY-MM-DD}`).
 * - `FailSafeRateLimiter` guarantees that if the shared store becomes unavailable, requests NEVER fail open to
 *   unlimited access—they either fall back to a strict process-local emergency sliding window (`failMode: 'fallback'`)
 *   or reject with 503 (`failMode: 'closed'`).
 */

export type RateLimitTier =
  | 'ai_generation'
  | 'audio_generation'
  | 'search_and_extract'
  | 'general_api';

export interface TierPolicy {
  windowMs: number;
  unauthenticatedMax: number;
  authenticatedMax: number;
}

export const DEFAULT_TIER_POLICIES: Record<RateLimitTier, TierPolicy> = {
  ai_generation: {
    windowMs: 60_000,
    unauthenticatedMax: 12,
    authenticatedMax: 35,
  },
  audio_generation: {
    windowMs: 60_000,
    unauthenticatedMax: 10,
    authenticatedMax: 25,
  },
  search_and_extract: {
    windowMs: 60_000,
    unauthenticatedMax: 20,
    authenticatedMax: 50,
  },
  general_api: {
    windowMs: 60_000,
    unauthenticatedMax: 60,
    authenticatedMax: 140,
  },
};

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
  degraded?: boolean;
}

export interface RateLimitStore {
  incrementAndCheck(
    key: string,
    windowMs: number,
    maxRequests: number,
    nowMs?: number
  ): Promise<RateLimitCheckResult>;
  reset(key?: string): Promise<void>;
}

/**
 * True sliding-window timestamp log store with bounded memory + lazy token-bucket burst tracking.
 */
export class InMemorySlidingWindowStore implements RateLimitStore {
  private readonly windows = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(maxKeys = 5_000) {
    this.maxKeys = maxKeys;
  }

  async incrementAndCheck(
    key: string,
    windowMs: number,
    maxRequests: number,
    nowMs = Date.now()
  ): Promise<RateLimitCheckResult> {
    const windowStart = nowMs - windowMs;
    const existing = this.windows.get(key) || [];
    const activeTimestamps = existing.filter((ts) => ts > windowStart);

    if (activeTimestamps.length >= maxRequests) {
      this.windows.set(key, activeTimestamps);
      const oldestInWindow = activeTimestamps[0] || nowMs;
      const resetAtMs = oldestInWindow + windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));
      return {
        allowed: false,
        limit: maxRequests,
        remaining: 0,
        resetAtMs,
        retryAfterSec,
      };
    }

    activeTimestamps.push(nowMs);
    this.windows.set(key, activeTimestamps);

    if (this.windows.size > this.maxKeys) {
      this.evictStale(nowMs, windowMs);
    }

    const oldestInWindow = activeTimestamps[0] || nowMs;
    const resetAtMs = oldestInWindow + windowMs;

    return {
      allowed: true,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - activeTimestamps.length),
      resetAtMs,
      retryAfterSec: 0,
    };
  }

  async reset(key?: string): Promise<void> {
    if (key) {
      this.windows.delete(key);
    } else {
      this.windows.clear();
    }
  }

  private evictStale(nowMs: number, defaultWindowMs: number): void {
    const cutoff = nowMs - defaultWindowMs;
    for (const [k, timestamps] of this.windows.entries()) {
      const latest = timestamps[timestamps.length - 1] || 0;
      if (latest <= cutoff) {
        this.windows.delete(k);
      }
    }
  }
}

export function classifyRouteTier(routePath: string): RateLimitTier {
  if (
    routePath === '/chat' ||
    routePath === '/summarize' ||
    routePath === '/pdf/study' ||
    routePath === '/youtube/study' ||
    routePath.startsWith('/study/') ||
    routePath === '/hitaishi/companion' ||
    routePath.startsWith('/hitaishi/') ||
    routePath === '/agents/orchestrate' ||
    routePath === '/agents/orchestrate/approve' ||
    routePath === '/agents/on-message' ||
    routePath === '/agents/on-save'
  ) {
    return 'ai_generation';
  }
  if (routePath === '/tts' || routePath.startsWith('/smallest/')) {
    return 'audio_generation';
  }
  if (
    routePath === '/search' ||
    routePath === '/search/live' ||
    routePath === '/treg/search' ||
    routePath === '/treg/extract' ||
    routePath === '/treg/call' ||
    routePath === '/arxiv/search' ||
    routePath.startsWith('/agents/connectors/') ||
    routePath === '/agents/skills/install' ||
    routePath === '/agents/skills/toggle'
  ) {
    return 'search_and_extract';
  }
  return 'general_api';
}

/**
 * Atomic Redis Lua script for distributed sliding-window rate limiting across
 * multi-instance Cloud Run deployments.
 */
export const SLIDING_WINDOW_LUA_SCRIPT = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxRequests = tonumber(ARGV[3])
local member = ARGV[4]
local windowStart = nowMs - windowMs

redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)
local currentCount = redis.call('ZCARD', key)

if currentCount >= maxRequests then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestTs = nowMs
  if oldest and #oldest >= 2 then
    oldestTs = tonumber(oldest[2])
  end
  local resetAtMs = oldestTs + windowMs
  redis.call('PEXPIRE', key, windowMs)
  return { 0, 0, resetAtMs }
end

redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local oldestTs = nowMs
if oldest and #oldest >= 2 then
  oldestTs = tonumber(oldest[2])
end
local resetAtMs = oldestTs + windowMs
local remaining = math.max(0, maxRequests - (currentCount + 1))
return { 1, remaining, resetAtMs }
`;

export interface RedisEvalClient {
  eval(
    script: string,
    numKeys: number,
    ...args: (string | number)[]
  ): Promise<unknown>;
  del?(...keys: string[]): Promise<unknown>;
  quit?(): Promise<unknown>;
}

/**
 * Distributed Redis-backed sliding-window store using an atomic Lua script.
 * Safe for horizontally scaled multi-instance Cloud Run deployments.
 */
export class RedisSlidingWindowStore implements RateLimitStore {
  private readonly client: RedisEvalClient;
  private readonly keyPrefix: string;
  private seq = 0;

  constructor(client: RedisEvalClient, keyPrefix = 'zeno:rl:') {
    this.client = client;
    this.keyPrefix = keyPrefix;
  }

  async incrementAndCheck(
    key: string,
    windowMs: number,
    maxRequests: number,
    nowMs = Date.now()
  ): Promise<RateLimitCheckResult> {
    this.seq = (this.seq + 1) % 1_000_000_000;
    const member = `${nowMs}:${process.pid}:${this.seq}:${Math.random().toString(36).slice(2, 8)}`;
    const namespacedKey = `${this.keyPrefix}${key}`;

    const raw = await this.client.eval(
      SLIDING_WINDOW_LUA_SCRIPT,
      1,
      namespacedKey,
      nowMs,
      windowMs,
      maxRequests,
      member
    );

    if (!Array.isArray(raw) || raw.length < 3) {
      throw new Error('Malformed response from Redis sliding-window Lua script');
    }

    const allowed = Number(raw[0]) === 1;
    const remaining = Math.max(0, Number(raw[1]) || 0);
    const resetAtMs = Number(raw[2]) || nowMs + windowMs;
    const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

    return {
      allowed,
      limit: maxRequests,
      remaining,
      resetAtMs,
      retryAfterSec,
    };
  }

  async reset(key?: string): Promise<void> {
    if (key && typeof this.client.del === 'function') {
      await this.client.del(`${this.keyPrefix}${key}`);
    }
  }
}

/**
 * Creates a RedisSlidingWindowStore connected via ioredis using server-side REDIS_URL.
 */
export async function createRedisRateLimitStoreFromEnv(
  redisUrl = (process.env.REDIS_URL || '').trim()
): Promise<RedisSlidingWindowStore | null> {
  if (!redisUrl) return null;
  const { default: Redis } = await import('ioredis');
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2_500,
    commandTimeout: 1_500,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
  client.on('error', () => {
    // Handled per-command by FailSafeRateLimiter (never crashes process)
  });
  return new RedisSlidingWindowStore(client as unknown as RedisEvalClient);
}

/**
 * Distributed Firestore-backed sliding-window store using atomic Firestore transactions.
 * Used automatically when `REDIS_URL` is not configured on multi-instance Cloud Run / container hosts.
 */
export class FirestoreSlidingWindowStore implements RateLimitStore {
  private readonly adapterOverride?: ServerFirestoreAdapter;
  private readonly keyPrefix: string;

  constructor(adapterOverride?: ServerFirestoreAdapter, keyPrefix = 'zeno:rl:') {
    this.adapterOverride = adapterOverride;
    this.keyPrefix = keyPrefix;
  }

  private resolveAdapter(): ServerFirestoreAdapter {
    const adapter = this.adapterOverride || getServerFirestoreAdapter();
    if (!adapter) {
      throw new Error('Firestore adapter is not configured for distributed rate limiting');
    }
    return adapter;
  }

  async incrementAndCheck(
    key: string,
    windowMs: number,
    maxRequests: number,
    nowMs = Date.now()
  ): Promise<RateLimitCheckResult> {
    const adapter = this.resolveAdapter();
    const docId = hashBucketKey(`${this.keyPrefix}${key}`);
    const windowStart = nowMs - windowMs;

    return adapter.runTransaction(async (tx) => {
      const existing = await tx.get(SERVER_COLLECTIONS.RATE_LIMITS, docId);
      const rawTimestamps = Array.isArray(existing?.timestamps)
        ? (existing.timestamps as unknown[]).map(Number).filter((ts) => Number.isFinite(ts) && ts > windowStart)
        : [];
      rawTimestamps.sort((a, b) => a - b);

      if (rawTimestamps.length >= maxRequests) {
        tx.set(
          SERVER_COLLECTIONS.RATE_LIMITS,
          docId,
          {
            keyHash: docId,
            timestamps: rawTimestamps,
            updatedAt: nowMs,
            expiresAt: nowMs + windowMs,
          },
          false
        );
        const oldestInWindow = rawTimestamps[0] || nowMs;
        const resetAtMs = oldestInWindow + windowMs;
        const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));
        return {
          allowed: false,
          limit: maxRequests,
          remaining: 0,
          resetAtMs,
          retryAfterSec,
        };
      }

      rawTimestamps.push(nowMs);
      tx.set(
        SERVER_COLLECTIONS.RATE_LIMITS,
        docId,
        {
          keyHash: docId,
          timestamps: rawTimestamps,
          updatedAt: nowMs,
          expiresAt: nowMs + windowMs,
        },
        false
      );

      const oldestInWindow = rawTimestamps[0] || nowMs;
      const resetAtMs = oldestInWindow + windowMs;
      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - rawTimestamps.length),
        resetAtMs,
        retryAfterSec: 0,
      };
    });
  }

  async reset(key?: string): Promise<void> {
    if (!key) return;
    const adapter = this.adapterOverride || getServerFirestoreAdapter();
    if (!adapter) return;
    const docId = hashBucketKey(`${this.keyPrefix}${key}`);
    await adapter.setDoc(
      SERVER_COLLECTIONS.RATE_LIMITS,
      docId,
      { keyHash: docId, timestamps: [], updatedAt: Date.now(), expiresAt: Date.now() },
      false
    );
  }
}

export type RateLimitFailMode = 'fallback' | 'closed';

let primaryStore: RateLimitStore = new InMemorySlidingWindowStore();
const emergencyFallbackStore = new InMemorySlidingWindowStore();
let configuredFailMode: RateLimitFailMode =
  process.env.RATE_LIMIT_FAIL_MODE === 'closed' ? 'closed' : 'fallback';
let customTierPolicies: Record<RateLimitTier, TierPolicy> = { ...DEFAULT_TIER_POLICIES };

export async function initializeDistributedRateLimiter(): Promise<'redis' | 'firestore' | 'memory'> {
  const redisUrl = getRedisUrl();
  if (redisUrl) {
    try {
      const store = await createRedisRateLimitStoreFromEnv(redisUrl);
      if (store) {
        primaryStore = store;
        return 'redis';
      }
    } catch {
      // Fall through to Firestore or emergency in-memory store
    }
  }
  if (canUseServerFirestore()) {
    primaryStore = new FirestoreSlidingWindowStore();
    return 'firestore';
  }
  primaryStore = new InMemorySlidingWindowStore();
  return 'memory';
}

if (!configIsTestRuntime()) {
  if (getRedisUrl()) {
    createRedisRateLimitStoreFromEnv()
      .then((store) => {
        if (store) primaryStore = store;
      })
      .catch(() => {
        if (canUseServerFirestore()) {
          primaryStore = new FirestoreSlidingWindowStore();
        }
      });
  } else if (canUseServerFirestore()) {
    primaryStore = new FirestoreSlidingWindowStore();
  }
}

export function setPrimaryRateLimitStore(store: RateLimitStore): void {
  primaryStore = store;
}

export function getPrimaryRateLimitStore(): RateLimitStore {
  return primaryStore;
}

export function setRateLimitFailMode(mode: RateLimitFailMode): void {
  configuredFailMode = mode;
}

export function setRateLimitPolicies(overrides: Partial<Record<RateLimitTier, TierPolicy>>): void {
  customTierPolicies = {
    ...DEFAULT_TIER_POLICIES,
    ...overrides,
  };
}

export async function resetAllRateLimiters(): Promise<void> {
  try {
    await primaryStore.reset();
  } catch {}
  await emergencyFallbackStore.reset();
  resetServerQuotaLedgerForTests();
}

/**
 * Express middleware enforcing per-verified-UID (if authenticated) AND per-trusted-IP
 * sliding-window rate limits with safe failure handling on /api/chat, /api/tts, /api/search, and all /api/* routes.
 */
export async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const routePath = req.path || '/';
  const tier = classifyRouteTier(routePath);
  const policy = customTierPolicies[tier];

  const verifiedUid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = verifiedUid ? `uid:${verifiedUid}` : `ip:${clientIp}`;
  const bucketKey = `${principalKey}:${tier}`;
  const maxRequests = verifiedUid ? policy.authenticatedMax : policy.unauthenticatedMax;

  let result: RateLimitCheckResult;
  try {
    result = await primaryStore.incrementAndCheck(bucketKey, policy.windowMs, maxRequests);

    // Secondary per-IP abuse protection even when authenticated (prevents multi-UID rotation attacks from one IP)
    if (result.allowed && verifiedUid && clientIp && clientIp !== 'unknown') {
      const ipAbuseMax = Math.max(maxRequests * 3, policy.unauthenticatedMax * 4);
      const ipAbuseKey = `ip_abuse:${clientIp}:${tier}`;
      const ipCheck = await primaryStore.incrementAndCheck(ipAbuseKey, policy.windowMs, ipAbuseMax);
      if (!ipCheck.allowed) {
        result = ipCheck;
      }
    }
  } catch {
    // Fail safely: NEVER fall open to unlimited access if primary store fails
    if (configuredFailMode === 'closed') {
      return sendNormalizedError(
        res,
        503,
        'rate_limit/store_unavailable',
        'Rate limiting service is temporarily unavailable; failing closed for safety'
      );
    }
    const fallbackMax = Math.max(1, Math.floor(maxRequests * 0.5));
    const fallbackRes = await emergencyFallbackStore.incrementAndCheck(
      bucketKey,
      policy.windowMs,
      fallbackMax
    );
    result = { ...fallbackRes, degraded: true };
  }

  const windowSec = Math.max(1, Math.ceil(policy.windowMs / 1000));
  res.setHeader('X-RateLimit-Tier', tier);
  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAtMs / 1000)));
  res.setHeader('RateLimit-Policy', `${result.limit};w=${windowSec}`);
  if (result.degraded) {
    res.setHeader('X-RateLimit-Degraded', 'true');
  }

  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    return sendNormalizedError(
      res,
      429,
      'rate_limit/exceeded',
      'Rate limit exceeded. Please wait before sending more requests.',
      {
        tier,
        retryAfterSeconds: result.retryAfterSec,
      }
    );
  }

  return next();
}

/**
 * Attaches an AbortController that aborts when the client disconnects or cancels an in-flight request,
 * preventing orphaned upstream work and retry storms.
 */
export function attachRequestAbortController(req: Request, res: Response): AbortController {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  req.on('aborted', onClose);
  res.on('close', onClose);
  return controller;
}

// ============================================================================
// SERVER-SIDE DAILY QUOTA & MODEL TIER ENFORCEMENT ENGINE
// Prevents users from bypassing daily limits (3 uploads, 15 messages, Spark/Fire
// model locks) by clearing browser localStorage.
// ============================================================================

export type SubscriptionPlanTier = 'free' | 'spark' | 'fire';

export interface ServerPlanLimits {
  name: string;
  priceMonthly: number;
  fileUploadLimit: number;
  maxFilesPerMessage: number;
  messageLimit: number;
  searchLimit: number;
  deepResearchLimit: number;
  pdfStudyLimit: number;
  tokenLimit: number;
}

export const SERVER_PLAN_LIMITS: Record<SubscriptionPlanTier, ServerPlanLimits> = {
  free: {
    name: 'Free',
    priceMonthly: 0,
    fileUploadLimit: 10, // 10 daily free file uploads
    maxFilesPerMessage: 10,
    messageLimit: 10, // 10 daily free AI messages
    searchLimit: 10, // 10 daily free web searches
    deepResearchLimit: 10, // 10 daily free autonomous deep research runs
    pdfStudyLimit: 10, // 10 daily free study sessions
    tokenLimit: 250_000,
  },
  spark: {
    name: 'Spark',
    priceMonthly: 3,
    fileUploadLimit: 250, // 10x limit boost
    maxFilesPerMessage: 25,
    messageLimit: 1500, // 10x limit boost
    searchLimit: 750, // 10x limit boost
    deepResearchLimit: 100, // 10x limit boost
    pdfStudyLimit: 200, // 10x limit boost
    tokenLimit: 10_000_000, // 10x limit boost
  },
  fire: {
    name: 'Fire',
    priceMonthly: 9,
    fileUploadLimit: 999_999, // Unlimited daily file uploads
    maxFilesPerMessage: 50,
    messageLimit: 999_999, // Unlimited daily AI messages & Hitaishi turns
    searchLimit: 999_999, // Unlimited daily web searches
    deepResearchLimit: 999_999, // Unlimited daily autonomous deep research runs
    pdfStudyLimit: 999_999, // Unlimited daily study sessions
    tokenLimit: 999_999_999, // Unlimited daily tokens
  },
};

const TIER_RANK: Record<SubscriptionPlanTier, number> = {
  free: 0,
  spark: 1,
  fire: 2,
};

const SERVER_FREE_MODELS = new Set<string>([
  // Active unlimited Kinich defaults
  'kinich-omni',
  'kinich-swift',
  'kinich-vision',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  // Verified live $0.00 free models (provider-anonymous Kinich IDs + backend IDs)
  'kinich-vision-1m',
  'nvidia/nemotron-3.5-super-vl:free',
  'kinich-core-1m',
  'z-ai/glm-5.3:free',
  'kinich-reasoner-550b',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'kinich-intellect-1m',
  'prime-intellect/intellect-4:free',
  'kinich-lightning',
  'nvidia/nemotron-3.5-lightning:free',
  'kinich-omni-30b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'kinich-multimodal-31b',
  'google/gemma-4-31b-it:free',
  'kinich-compact-26b',
  'google/gemma-4-26b-a4b-it:free',
  'kinich-logic-11',
  'recursive/flint-v1.1:free',
  'kinich-toolcall',
  'scaledown/toolcall:free',
  'kinich-toolcall-fast',
  'scaledown/toolcall-fast:free',
  'kinich-edge',
  'liquid/lfm-3-1.7b:free',
  'kinich-auto-free',
  'openrouter/free',
  // Legacy saved-profile aliases
  'zro/deepseek-v4.1-flash',
  'zro-deepseek-v4.1-flash',
  'deepseek-v4.1-flash',
  'zro/glm-5.3-flash',
  'zro-glm-5.3-flash',
  'glm-5.3-flash',
  'fgw-qwen3-8-omni-flash-free',
  'fgw/qwen3-8-omni-flash:free',
  'qwen3-8-omni-flash:free',
  // Gateway free routes (Zero MoonMath, Token Harbor, InternAI)
  'zro/deepseek-v4-flash-0731',
  'zro-deepseek-v4-flash-0731',
  'zro/glm-5v-turbo',
  'zro-glm-5v-turbo',
  'thk/deepseek-v4.1-flash:free',
  'thk-deepseek-v4.1-flash-free',
  'thk/deepseek-v4-flash:free',
  'thk-deepseek-v4-flash-free',
  'intern/intern-s1-pro',
  'intern-s1-pro',
  'intern/intern-s2',
  'intern-s2',
  'intern/Sage-A1.5',
  'intern-sage-a1.5',
  'intern/Agents-A1',
  'intern-agents-a1',
  'intern/Atria-Dawn',
  'intern-atria-dawn',
  'intern/deepseek-v4-flash-0731',
  'intern-deepseek-v4-flash',
  'intern/deepseek-v4-flash-vision',
  'intern-deepseek-v4-flash-vision',
  'intern/deepseek-v4-pro-0813',
  'intern-deepseek-v4-pro',
  'intern/glm-5.3',
  'intern-glm-5.3',
  'intern/intern-decision-4b',
  'intern-decision-4b',
  'intern/kimi-k2.6',
  'intern-kimi-k2.6',
  'intern/minimax-m3',
  'intern-minimax-m3',
  'intern/qwen3.8-27b',
  'intern-qwen3.8-27b',
]);

// Models that are completely unlimited and outside all subscription plans (never gated or message-capped)
const SERVER_UNLIMITED_MODELS = new Set<string>([
  'kinich-omni',
  'kinich-swift',
  'kinich-vision',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'fgw-qwen3-8-omni-flash-free',
  'fgw/qwen3-8-omni-flash:free',
  'qwen3-8-omni-flash:free',
  'pollinations-fast',
  'pollinations/openai-fast',
  'flm-auto',
  'flm/auto',
  'zro-deepseek-v4.1-flash',
  'zro/deepseek-v4.1-flash',
  'zro-auto',
  'zro/auto',
  'zro-deepseek-v4-flash-0731',
  'zro/deepseek-v4-flash-0731',
  'thk-deepseek-v4.1-flash-free',
  'thk/deepseek-v4.1-flash:free',
  'thk-mimo-v2.6-flash-free',
  'thk/mimo-v2.6-flash:free',
  'thk-mimo-v2.5-free',
  'thk/mimo-v2.5:free',
  'thk-deepseek-v4-flash-free',
  'thk/deepseek-v4-flash:free',
  'beat-glm-5.3-flash-free',
  'glm-5.3-flash-free',
  'beat-deepseek-v4.1-flash-free',
  'deepseek-v4.1-flash-free',
  'beat-hy4-flash-free',
  'hy4-flash-free',
  'beat-gemini-3.8-flash-free',
  'gemini-3.8-flash-free',
  'beat-qwen3.8-max',
  'qwen3.8-max',
  'beat-kimi-k3.1-pro',
  'kimi-k3.1-pro',
  'fgw-nemotron-3.5-super-vl-free',
  'fgw/nemotron-3.5-super-vl:free',
  'nemotron-3.5-super-vl:free',
  'fgw-glm-4.6v-flash-free',
  'fgw/glm-4.6v-flash:free',
  'glm-4.6v-flash:free',
  'intern-deepseek-v4-flash-vision',
  'intern/deepseek-v4-flash-vision',
  'deepseek-v4-flash-vision',
  'itera-qwen3.8-27b',
  'itera/qwen/qwen3.8-27b',
  'qwen/qwen3.8-27b',
]);

export function isServerUnlimitedModel(rawModel: string | undefined): boolean {
  const model = String(rawModel || '').trim().toLowerCase();
  if (!model) return false;
  return SERVER_UNLIMITED_MODELS.has(model);
}

const SERVER_FIRE_MODELS = new Set<string>([
  'thk-gpt-6.1-sol-fast',
  'thk/gpt-6.1-sol-fast',
  'thk-gpt-6-astra-fast',
  'thk/gpt-6-astra-fast',
  'thk-claude-opus-5.5',
  'thk/claude-opus-5.5',
  'thk-grok-4.7',
  'thk/grok-4.7',
  'thk-gemini-4-argon',
  'thk/gemini-4-argon',
  'larp-gpt-6',
  'larp/gpt-6',
  'radox-claude-opus-5.5',
  'radox/claude-opus-5.5',
  'radox-claude-fable-5.1',
  'radox/claude-fable-5.1',
  'radox-gpt-5.6-sol',
  'radox/gpt-5.6-sol',
  'radox-gpt-5.6-terra',
  'radox/gpt-5.6-terra',
  'radox-deepseek-v4-pro-max',
  'radox/deepseek-v4-pro-max',
  'radox-gemini-3.1-pro',
  'radox/gemini-3.1-pro',
  'radox-qwen3.8-max',
  'radox/qwen3.8-max',
  'radox-seed-2.1-pro',
  'radox/seed-2.1-pro',
  'itera-claude-opus-5.5',
  'itera/anthropic/claude-opus-5-5',
  'itera-claude-fable-5.1',
  'itera/anthropic/claude-fable-5-1',
  'itera-gpt-6.1-sol',
  'itera/openai/gpt-6.1-sol',
  'itera-gpt-6-astra',
  'itera/openai/gpt-6-astra',
  'itera-gpt-6-luna',
  'itera/openai/gpt-6-luna',
  'itera-gemini-4-argon',
  'itera/gemini/gemini-4-argon',
  'itera-qwen3.8-2.4t',
  'itera/qwen/qwen3.8-2.4t-a95b',
  'itera-minimax-m3',
  'itera/minimax/minimax-m3',
  'itera-glm-5.3',
  'itera/z-ai/glm-5.3',
  'ar-anyrouter-latest',
  'ar/anyrouter/latest',
  'ar-nemotron-3.5-super-vl-120b',
  'ar/nvidia/nemotron-3.5-super-vl-120b-a12b',
  'ar-nemotron-3-ultra-550b',
  'ar/nvidia/nemotron-3-ultra-550b-a55b',
  'ar-poolside-laguna-s-2.1',
  'ar/poolside/laguna-s-2.1',
  'ar-reflection-beam-1.0',
  'ar/reflection/beam-1.0',
  'ar-pareto-code-router',
  'ar/openrouter/pareto-code',
  'fgw-deepseek-v4-flash-0731-thinking-free',
  'fgw/deepseek-v4-flash-0731-thinking:free',
  'fgw-gemini-3.1-pro-free',
  'fgw/gemini-3.1-pro:free',
  'fgw-gemini-3-pro-free',
  'fgw/gemini-3-pro:free',
  'fgw-gemini-2.5-pro-free',
  'fgw/gemini-2.5-pro:free',
  'fgw-grok-4.7-free',
  'fgw/grok-4.7:free',
  'fgw-gpt-5.6-sol-free',
  'fgw/gpt-5.6-sol:free',
  'fgw-o3-free',
  'fgw/o3:free',
  'fgw-gpt-4o-free',
  'fgw/gpt-4o:free',
  'fgw-qwen-3.8-max-free',
  'fgw/qwen-3.8-max:free',
  'fgw-qwen-3.5-397b-a17b-free',
  'fgw/qwen-3.5-397b-a17b:free',
  'fgw-caw-glm-5.3-flash-thinking-free',
  'fgw/caw/glm-5.3-flash-thinking:free',
  'fgw-nvidia-mistral-large-4-1t-free',
  'fgw/nvidia/mistral-large-4-1t-a52b:free',
  'fgw-nemotron-3-ultra-550b-free',
  'fgw/nemotron-3-ultra-550b-a55b:free',
  'fgw-nvidia-nemotron-3-ultra-550b-free',
  'fgw/nvidia/nemotron-3-ultra-550b-a55b:free',
  'fgw-nemotron-3.5-super-vl-free',
  'fgw/nemotron-3.5-super-vl:free',
  'fgw-nvidia-nemotron-3.5-super-vl-120b-free',
  'fgw/nvidia/nemotron-3.5-super-vl-120b-a12b:free',
  'fgw-laguna-s-2.1-free',
  'fgw/laguna-s-2.1:free',
  'fgw-k2-horizon-375b-free',
  'fgw/k2-horizon-375b-a23b:free',
  'fgw-hy4-free',
  'fgw/hy4:free',
  'fgw-pixtral-large-2-vision',
  'radox-gpt-6-omni-vision',
  'itera-gemini-4-ultra-vision',
]);

export function classifyServerModelTier(rawModel: string | undefined): SubscriptionPlanTier {
  const model = String(rawModel || '').trim();
  if (SERVER_FIRE_MODELS.has(model)) {
    return 'fire';
  }
  if (SERVER_FREE_MODELS.has(model)) {
    return 'free';
  }
  return 'spark';
}

export function canPlanUseModelTier(
  userPlan: SubscriptionPlanTier,
  requiredTier: SubscriptionPlanTier
): boolean {
  return TIER_RANK[userPlan] >= TIER_RANK[requiredTier];
}

export interface ServerDailyQuotaRecord {
  quotaDate: string; // YYYY-MM-DD (UTC)
  principalKey: string;
  uid: string | null;
  plan: SubscriptionPlanTier;
  billingCycle: 'monthly' | 'yearly';
  messagesUsed: number;
  filesUploaded: number;
  searchesUsed: number;
  deepResearchUsed: number;
  pdfStudyUsed: number;
  tokensUsed: number;
  updatedAt: number;
  windowStartAt?: number;
}

export interface ServerDailyQuotaSnapshot extends ServerDailyQuotaRecord {
  limits: ServerPlanLimits;
  resetAtIso: string;
  authoritativePlan?: boolean;
  billingStatus?: string;
}

const FREE_QUOTA_WINDOW_MS = 5 * 60 * 60 * 1000; // 5 hours rolling reset for free models

function getQuotaLedgerFilePath(): string {
  if ((process.env.DATA_DIR || process.env.KINICH_DATA_DIR || '').trim()) {
    return path.join(getDataDir(), 'zeno_quota_ledger.json');
  }
  const legacyInsta = path.resolve(process.cwd(), '.insta', 'zeno_quota_ledger.json');
  if (fs.existsSync(legacyInsta)) {
    return legacyInsta;
  }
  return path.join(getDataDir(), 'zeno_quota_ledger.json');
}

const quotaRecordsByPrincipal = new Map<string, ServerDailyQuotaRecord>();
const planByPrincipal = new Map<string, { plan: SubscriptionPlanTier; billingCycle: 'monthly' | 'yearly' }>();

function isTestRuntime(): boolean {
  return configIsTestRuntime();
}

export function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

function loadQuotaLedgerFromDisk(): void {
  if (isTestRuntime()) return;
  try {
    const ledgerFile = getQuotaLedgerFilePath();
    if (!fs.existsSync(ledgerFile)) return;
    const raw = fs.readFileSync(ledgerFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (parsed.records && typeof parsed.records === 'object') {
        for (const [k, v] of Object.entries(parsed.records)) {
          if (v && typeof v === 'object') {
            quotaRecordsByPrincipal.set(k, v as ServerDailyQuotaRecord);
          }
        }
      }
      if (parsed.plans && typeof parsed.plans === 'object') {
        for (const [k, v] of Object.entries(parsed.plans)) {
          if (v && typeof v === 'object') {
            planByPrincipal.set(k, v as { plan: SubscriptionPlanTier; billingCycle: 'monthly' | 'yearly' });
          }
        }
      }
    }
  } catch {
    // Ignore corrupted ledger file
  }
}

function persistQuotaLedgerToDisk(): void {
  if (isTestRuntime()) return;
  try {
    const ledgerFile = getQuotaLedgerFilePath();
    const dir = path.dirname(ledgerFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const today = getUtcDateKey();
    const recordsObj: Record<string, ServerDailyQuotaRecord> = {};
    for (const [k, rec] of quotaRecordsByPrincipal.entries()) {
      if (rec.quotaDate === today) {
        recordsObj[k] = rec;
      }
    }
    const plansObj: Record<string, { plan: SubscriptionPlanTier; billingCycle: 'monthly' | 'yearly' }> = {};
    for (const [k, p] of planByPrincipal.entries()) {
      plansObj[k] = p;
    }
    fs.writeFileSync(
      ledgerFile,
      JSON.stringify({ updatedAt: Date.now(), records: recordsObj, plans: plansObj }, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal in read-only environments
  }
}

async function syncQuotaRecordToFirestore(rec: ServerDailyQuotaRecord): Promise<void> {
  if (!rec.uid) return;
  const adapter = getServerFirestoreAdapter();
  if (!adapter) return;
  try {
    await adapter.setDoc(
      `users/${rec.uid}/quotas`,
      rec.quotaDate,
      {
        quotaDate: rec.quotaDate,
        userId: rec.uid,
        plan: rec.plan,
        billingCycle: rec.billingCycle,
        messagesUsed: rec.messagesUsed,
        filesUploaded: rec.filesUploaded,
        searchesUsed: rec.searchesUsed,
        deepResearchUsed: rec.deepResearchUsed,
        pdfStudyUsed: rec.pdfStudyUsed,
        tokensUsed: rec.tokensUsed,
        updatedAt: rec.updatedAt,
        ...(typeof rec.windowStartAt === 'number' ? { windowStartAt: rec.windowStartAt } : {}),
      },
      true
    );
  } catch (err) {
    logFirestoreSyncWarning('quotaWrite', err);
  }
}

export async function hydrateServerQuotaFromFirestore(req: Request): Promise<void> {
  const uid = req.auth?.uid || null;
  if (!uid) return;
  const adapter = getServerFirestoreAdapter();
  if (!adapter) return;

  const today = getUtcDateKey();
  const principalKey = `uid:${uid}`;
  try {
    const remote = await adapter.getDoc(`users/${uid}/quotas`, today);
    if (!remote) return;

    const existing = quotaRecordsByPrincipal.get(principalKey);
    const remotePlan = normalizePlanTier(remote.plan);
    const remoteCycle = remote.billingCycle === 'yearly' ? 'yearly' : 'monthly';
    const remoteWindowStart =
      typeof remote.windowStartAt === 'number' && Number.isFinite(remote.windowStartAt)
        ? remote.windowStartAt
        : undefined;
    const isRemoteFreeExpired =
      remotePlan === 'free' &&
      typeof remoteWindowStart === 'number' &&
      Date.now() - remoteWindowStart >= FREE_QUOTA_WINDOW_MS;

    if (isRemoteFreeExpired) return;

    const merged: ServerDailyQuotaRecord = {
      quotaDate: today,
      principalKey,
      uid,
      plan: existing?.plan || remotePlan,
      billingCycle: existing?.billingCycle || remoteCycle,
      messagesUsed: Math.max(existing?.quotaDate === today ? existing.messagesUsed : 0, Number(remote.messagesUsed) || 0),
      filesUploaded: Math.max(existing?.quotaDate === today ? existing.filesUploaded : 0, Number(remote.filesUploaded) || 0),
      searchesUsed: Math.max(existing?.quotaDate === today ? existing.searchesUsed : 0, Number(remote.searchesUsed) || 0),
      deepResearchUsed: Math.max(
        existing?.quotaDate === today ? existing.deepResearchUsed : 0,
        Number(remote.deepResearchUsed) || 0
      ),
      pdfStudyUsed: Math.max(existing?.quotaDate === today ? existing.pdfStudyUsed : 0, Number(remote.pdfStudyUsed) || 0),
      tokensUsed: Math.max(existing?.quotaDate === today ? existing.tokensUsed : 0, Number(remote.tokensUsed) || 0),
      updatedAt: Math.max(existing?.updatedAt || 0, Number(remote.updatedAt) || Date.now()),
      windowStartAt: existing?.windowStartAt || remoteWindowStart || Date.now(),
    };

    quotaRecordsByPrincipal.set(principalKey, merged);
    if (!planByPrincipal.has(principalKey)) {
      planByPrincipal.set(principalKey, { plan: remotePlan, billingCycle: remoteCycle });
    }
  } catch (err) {
    logFirestoreSyncWarning('quotaHydrate', err);
  }
}

loadQuotaLedgerFromDisk();

export function resetServerQuotaLedgerForTests(): void {
  quotaRecordsByPrincipal.clear();
  planByPrincipal.clear();
}

export function normalizePlanTier(raw: unknown): SubscriptionPlanTier {
  if (raw === 'fire' || raw === 'team') return 'fire';
  if (raw === 'spark' || raw === 'pro') return 'spark';
  return 'free';
}

export type BillingEntitlementResolver = (uid: string) => {
  plan: SubscriptionPlanTier;
  interval: 'monthly' | 'yearly';
  status: string;
  hasBillingRecord: boolean;
};

let billingEntitlementResolver: BillingEntitlementResolver | null = null;

export function registerBillingEntitlementResolver(resolver: BillingEntitlementResolver): void {
  billingEntitlementResolver = resolver;
}

function getOrInitDailyQuotaRecord(req: Request): ServerDailyQuotaRecord {
  const uid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = uid ? `uid:${uid}` : `ip:${clientIp}`;
  const today = getUtcDateKey();
  const nowMs = Date.now();

  let savedPlan = planByPrincipal.get(principalKey) || {
    plan: 'free' as SubscriptionPlanTier,
    billingCycle: 'monthly' as const,
  };

  if (uid && billingEntitlementResolver) {
    try {
      const billingEff = billingEntitlementResolver(uid);
      if (billingEff.hasBillingRecord && billingEff.status !== 'none') {
        savedPlan = {
          plan: billingEff.plan,
          billingCycle: billingEff.interval,
        };
        planByPrincipal.set(principalKey, savedPlan);
      }
    } catch {}
  }

  let record = quotaRecordsByPrincipal.get(principalKey);
  const isFree5hExpired =
    record &&
    savedPlan.plan === 'free' &&
    typeof record.windowStartAt === 'number' &&
    nowMs - record.windowStartAt >= FREE_QUOTA_WINDOW_MS;

  if (!record || record.quotaDate !== today || isFree5hExpired) {
    record = {
      quotaDate: today,
      principalKey,
      uid,
      plan: savedPlan.plan,
      billingCycle: savedPlan.billingCycle,
      messagesUsed: 0,
      filesUploaded: 0,
      searchesUsed: 0,
      deepResearchUsed: 0,
      pdfStudyUsed: 0,
      tokensUsed: 0,
      updatedAt: nowMs,
      windowStartAt: nowMs,
    };
  } else {
    record.plan = savedPlan.plan;
    record.billingCycle = savedPlan.billingCycle;
    if (!record.windowStartAt) {
      record.windowStartAt = nowMs;
    }
  }

  // If authenticated user also had anonymous usage from the same IP today, merge via Math.max
  // so signing in or clearing localStorage cannot reset prior usage from the same session
  if (uid && clientIp && clientIp !== 'unknown') {
    const ipRecord = quotaRecordsByPrincipal.get(`ip:${clientIp}`);
    const ipExpired =
      ipRecord &&
      savedPlan.plan === 'free' &&
      typeof ipRecord.windowStartAt === 'number' &&
      nowMs - ipRecord.windowStartAt >= FREE_QUOTA_WINDOW_MS;
    if (ipRecord && ipRecord.quotaDate === today && !ipExpired) {
      record.messagesUsed = Math.max(record.messagesUsed, ipRecord.messagesUsed);
      record.filesUploaded = Math.max(record.filesUploaded, ipRecord.filesUploaded);
      record.searchesUsed = Math.max(record.searchesUsed, ipRecord.searchesUsed);
      record.deepResearchUsed = Math.max(record.deepResearchUsed, ipRecord.deepResearchUsed);
      record.pdfStudyUsed = Math.max(record.pdfStudyUsed, ipRecord.pdfStudyUsed);
      record.tokensUsed = Math.max(record.tokensUsed, ipRecord.tokensUsed);
    }
  }

  quotaRecordsByPrincipal.set(principalKey, record);
  return record;
}

export function getServerQuotaSnapshot(req: Request): ServerDailyQuotaSnapshot {
  const rec = getOrInitDailyQuotaRecord(req);
  const limits = SERVER_PLAN_LIMITS[rec.plan];
  const uid = req.auth?.uid || null;
  let authoritativePlan = false;
  let billingStatus = 'none';
  if (uid && billingEntitlementResolver) {
    try {
      const billingEff = billingEntitlementResolver(uid);
      if (billingEff.hasBillingRecord && billingEff.status !== 'none') {
        authoritativePlan = true;
        billingStatus = billingEff.status;
      }
    } catch {}
  }
  const resetAtIso =
    rec.plan === 'free'
      ? new Date((rec.windowStartAt || Date.now()) + FREE_QUOTA_WINDOW_MS).toISOString()
      : getNextUtcMidnightIso();
  return {
    ...rec,
    limits,
    resetAtIso,
    authoritativePlan,
    billingStatus,
  };
}

/**
 * Monotonically merges client/Firestore quota state with the server's authoritative daily ledger.
 * Uses Math.max(server, incoming) so clearing browser storage can NEVER lower usage counters.
 */
export function syncServerQuotaFromClient(
  req: Request,
  payload: {
    plan?: unknown;
    billingCycle?: unknown;
    messagesUsed?: unknown;
    filesUploaded?: unknown;
    searchesUsed?: unknown;
    deepResearchUsed?: unknown;
    pdfStudyUsed?: unknown;
    tokensUsed?: unknown;
  }
): ServerDailyQuotaSnapshot {
  const rec = getOrInitDailyQuotaRecord(req);
  const uid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = uid ? `uid:${uid}` : `ip:${clientIp}`;

  // Never trust client-supplied plan tiers — plan is strictly derived from verified server
  // billing/Firestore entitlements (defaults to 'free'). Usage counters still merge monotonically.

  const safeNonNegInt = (val: unknown, cap = 100_000_000): number => {
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.min(cap, Math.floor(num));
  };

  rec.messagesUsed = Math.max(rec.messagesUsed, safeNonNegInt(payload.messagesUsed, 100_000));
  rec.filesUploaded = Math.max(rec.filesUploaded, safeNonNegInt(payload.filesUploaded, 100_000));
  rec.searchesUsed = Math.max(rec.searchesUsed, safeNonNegInt(payload.searchesUsed, 100_000));
  rec.deepResearchUsed = Math.max(rec.deepResearchUsed, safeNonNegInt(payload.deepResearchUsed, 100_000));
  rec.pdfStudyUsed = Math.max(rec.pdfStudyUsed, safeNonNegInt(payload.pdfStudyUsed, 100_000));
  rec.tokensUsed = Math.max(rec.tokensUsed, safeNonNegInt(payload.tokensUsed, 500_000_000));
  rec.updatedAt = Date.now();

  quotaRecordsByPrincipal.set(principalKey, rec);
  persistQuotaLedgerToDisk();
  void syncQuotaRecordToFirestore(rec);

  return getServerQuotaSnapshot(req);
}

/**
 * Updates the user's active subscription plan on the server (free | spark | fire)
 * without resetting any daily usage counters.
 */
export function upgradeServerSubscriptionPlan(
  req: Request,
  targetPlanRaw: unknown,
  billingCycleRaw?: unknown
): ServerDailyQuotaSnapshot {
  const rec = getOrInitDailyQuotaRecord(req);
  const uid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = uid ? `uid:${uid}` : `ip:${clientIp}`;

  const targetPlan = normalizePlanTier(targetPlanRaw);
  const billingCycle = billingCycleRaw === 'yearly' ? 'yearly' : 'monthly';

  rec.plan = targetPlan;
  rec.billingCycle = billingCycle;
  rec.updatedAt = Date.now();

  planByPrincipal.set(principalKey, { plan: targetPlan, billingCycle });
  quotaRecordsByPrincipal.set(principalKey, rec);
  persistQuotaLedgerToDisk();
  void syncQuotaRecordToFirestore(rec);

  return getServerQuotaSnapshot(req);
}

export interface QuotaVerificationResult {
  allowed: boolean;
  statusCode: number;
  code?: string;
  message?: string;
  requiredTier?: SubscriptionPlanTier;
  snapshot: ServerDailyQuotaSnapshot;
}

/**
 * Enforces server-side model tier locks, daily message limits, and daily file upload limits
 * before `/api/chat` executes upstream LLM inference.
 *Note: In automated test environments (`NODE_ENV === 'test'`), only explicit quota test headers
 * (`X-Zeno-Enforce-Quota: true`) or standard authenticated UID limits are enforced so existing
 * rate-limit burst tests (which send 35+ messages in a single test) continue to test rateLimiter cleanly.
 */
export function verifyChatQuotaBeforeExecution(
  req: Request,
  options: {
    model?: string;
    attachmentsCount?: number;
    isResearchMode?: boolean;
  }
): QuotaVerificationResult {
  // Sync any client-reported usage state first (monotonic max-merge so clearing localStorage never helps)
  if (req.body?.clientUsage && typeof req.body.clientUsage === 'object') {
    syncServerQuotaFromClient(req, req.body.clientUsage);
  }
  // Never trust req.body.subscriptionPlan — plan tier comes exclusively from verified server entitlements.
  const snapshot = getServerQuotaSnapshot(req);
  const { limits, plan } = snapshot;
  const enforceInTest = req.headers['x-zeno-enforce-quota'] === 'true';

  const unlimitedModel = isServerUnlimitedModel(options.model);

  // 1. Model Tier Enforcement (Spark $3 / Fire $9 lock) — bypassed for unlimited open models
  if (!unlimitedModel) {
    const requiredModelTier = classifyServerModelTier(options.model);
    if (!canPlanUseModelTier(plan, requiredModelTier)) {
      const tierLabel = requiredModelTier === 'fire' ? 'Fire ($9/mo Unlimited)' : 'Spark ($3/mo)';
      return {
        allowed: false,
        statusCode: 403,
        code: 'quota/model_tier_locked',
        requiredTier: requiredModelTier,
        message: `Requested model "${options.model}" requires the ${tierLabel} plan. Your active plan is ${limits.name}.`,
        snapshot,
      };
    }
  }

  // Skip daily counter caps in unit tests unless explicitly testing quota enforcement
  if (isTestRuntime() && !enforceInTest) {
    return { allowed: true, statusCode: 200, snapshot };
  }

  // 2. Daily Prompt / Message Quota Enforcement — bypassed for unlimited open models
  if (!unlimitedModel && snapshot.messagesUsed >= limits.messageLimit) {
    const upgradeTarget: SubscriptionPlanTier = plan === 'spark' ? 'fire' : 'spark';
    return {
      allowed: false,
      statusCode: 429,
      code: 'quota/messages_exceeded',
      requiredTier: upgradeTarget,
      message: `Daily message limit reached (${snapshot.messagesUsed}/${limits.messageLimit} prompts used on ${limits.name}). Upgrade to Fire ($9/mo) for Unlimited messages.`,
      snapshot,
    };
  }

  // 3. Daily File Upload Quota Enforcement (250 on Spark, Unlimited on Fire)
  const attachmentsCount = Math.max(0, Number(options.attachmentsCount) || 0);
  if (attachmentsCount > 0) {
    if (attachmentsCount > limits.maxFilesPerMessage) {
      const upgradeTarget: SubscriptionPlanTier = plan === 'spark' ? 'fire' : 'spark';
      return {
        allowed: false,
        statusCode: 429,
        code: 'quota/uploads_exceeded',
        requiredTier: upgradeTarget,
        message: `Your ${limits.name} plan allows up to ${limits.maxFilesPerMessage} files per message. Upgrade to Fire ($9/mo) for up to 50 files/message (Unlimited/day).`,
        snapshot,
      };
    }
    if (snapshot.filesUploaded + attachmentsCount > limits.fileUploadLimit) {
      const upgradeTarget: SubscriptionPlanTier = plan === 'spark' ? 'fire' : 'spark';
      return {
        allowed: false,
        statusCode: 429,
        code: 'quota/uploads_exceeded',
        requiredTier: upgradeTarget,
        message: `Daily file upload limit reached (${snapshot.filesUploaded}/${limits.fileUploadLimit} files used on ${limits.name}). Upgrade to Fire ($9/mo) for Unlimited uploads.`,
        snapshot,
      };
    }
  }

  // 4. Deep Research Quota Enforcement (100 on Spark, Unlimited on Fire)
  if (options.isResearchMode && snapshot.deepResearchUsed >= limits.deepResearchLimit) {
    const upgradeTarget: SubscriptionPlanTier = plan === 'spark' ? 'fire' : 'spark';
    return {
      allowed: false,
      statusCode: 429,
      code: 'quota/deep_research_exceeded',
      requiredTier: upgradeTarget,
      message: `Daily Deep Research limit reached (${snapshot.deepResearchUsed}/${limits.deepResearchLimit} runs used on ${limits.name}). Upgrade to Fire ($9/mo) for Unlimited autonomous research runs.`,
      snapshot,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    snapshot,
  };
}

/**
 * Atomically records completed chat/search/upload/study consumption in the server-side ledger.
 */
export function recordServerQuotaConsumption(
  req: Request,
  delta: {
    messages?: number;
    files?: number;
    searches?: number;
    deepResearch?: number;
    pdfStudy?: number;
    tokens?: number;
  }
): ServerDailyQuotaSnapshot {
  const rec = getOrInitDailyQuotaRecord(req);
  const uid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = uid ? `uid:${uid}` : `ip:${clientIp}`;

  rec.messagesUsed += Math.max(0, Number(delta.messages) || 0);
  rec.filesUploaded += Math.max(0, Number(delta.files) || 0);
  rec.searchesUsed += Math.max(0, Number(delta.searches) || 0);
  rec.deepResearchUsed += Math.max(0, Number(delta.deepResearch) || 0);
  rec.pdfStudyUsed += Math.max(0, Number(delta.pdfStudy) || 0);
  rec.tokensUsed += Math.max(0, Number(delta.tokens) || 0);
  rec.updatedAt = Date.now();

  quotaRecordsByPrincipal.set(principalKey, rec);
  // Mirror to IP record so signing out or clearing localStorage on the same IP preserves the floor
  if (uid && clientIp && clientIp !== 'unknown') {
    const ipRec = quotaRecordsByPrincipal.get(`ip:${clientIp}`);
    if (!ipRec || ipRec.quotaDate !== rec.quotaDate) {
      quotaRecordsByPrincipal.set(`ip:${clientIp}`, {
        ...rec,
        principalKey: `ip:${clientIp}`,
        uid: null,
      });
    } else {
      ipRec.messagesUsed = Math.max(ipRec.messagesUsed, rec.messagesUsed);
      ipRec.filesUploaded = Math.max(ipRec.filesUploaded, rec.filesUploaded);
      ipRec.searchesUsed = Math.max(ipRec.searchesUsed, rec.searchesUsed);
      ipRec.deepResearchUsed = Math.max(ipRec.deepResearchUsed, rec.deepResearchUsed);
      ipRec.pdfStudyUsed = Math.max(ipRec.pdfStudyUsed, rec.pdfStudyUsed);
      ipRec.tokensUsed = Math.max(ipRec.tokensUsed, rec.tokensUsed);
      ipRec.updatedAt = Date.now();
    }
  }

  persistQuotaLedgerToDisk();
  void syncQuotaRecordToFirestore(rec);
  return getServerQuotaSnapshot(req);
}

// ============================================================================
// HITAISHI COMPANION DEDICATED SLIDING-WINDOW RATE LIMITER & QUOTA GUARD
// Enforces per-minute voice/text companion burst limits + daily quota ledger
// ============================================================================

export interface HitaishiRateLimitStatus {
  allowed: boolean;
  hitaishiAllowed?: boolean;
  code?: string;
  limitPerMinute: number;
  remainingPerMinute: number;
  resetAtMs: number;
  retryAfterSec: number;
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  plan: SubscriptionPlanTier;
  message?: string;
}

const HITAISHI_WINDOW_MS = 60_000;
const HITAISHI_UNAUTH_MAX_PER_MIN = 15;
const HITAISHI_AUTH_MAX_PER_MIN = 35;

export async function verifyHitaishiRateLimitAndQuota(
  req: Request,
  options?: { consume?: boolean }
): Promise<HitaishiRateLimitStatus> {
  const consume = options?.consume !== false;
  const uid = req.auth?.uid || null;
  const clientIp = resolveTrustedClientIp(req);
  const principalKey = uid ? `uid:${uid}` : `ip:${clientIp}`;
  const bucketKey = `${principalKey}:hitaishi_companion`;
  const snapshot = getServerQuotaSnapshot(req);
  const maxPerMin =
    snapshot.plan === 'fire'
      ? 120
      : uid
      ? HITAISHI_AUTH_MAX_PER_MIN
      : HITAISHI_UNAUTH_MAX_PER_MIN;
  const dailyUsed = snapshot.messagesUsed;
  const dailyLimit = snapshot.limits.messageLimit;
  const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);

  if (snapshot.plan === 'spark') {
    return {
      allowed: false,
      hitaishiAllowed: false,
      code: 'hitaishi/not_in_spark_plan',
      limitPerMinute: 0,
      remainingPerMinute: 0,
      resetAtMs: Date.now() + HITAISHI_WINDOW_MS,
      retryAfterSec: 0,
      dailyUsed,
      dailyLimit: 0,
      dailyRemaining: 0,
      plan: 'spark',
      message:
        'Hitaishi Live 3D Voice Companion is not included in the Spark plan. Upgrade to Fire Unlimited ($9/mo) for unlimited Hitaishi access.',
    };
  }

  if (!consume) {
    return {
      allowed: dailyRemaining > 0,
      hitaishiAllowed: true,
      limitPerMinute: maxPerMin,
      remainingPerMinute: maxPerMin,
      resetAtMs: Date.now() + HITAISHI_WINDOW_MS,
      retryAfterSec: 0,
      dailyUsed,
      dailyLimit,
      dailyRemaining,
      plan: snapshot.plan,
    };
  }

  let burstCheck: RateLimitCheckResult;
  try {
    burstCheck = await primaryStore.incrementAndCheck(
      bucketKey,
      HITAISHI_WINDOW_MS,
      maxPerMin
    );
  } catch {
    burstCheck = await emergencyFallbackStore.incrementAndCheck(
      bucketKey,
      HITAISHI_WINDOW_MS,
      maxPerMin
    );
  }

  if (!burstCheck.allowed) {
    return {
      allowed: false,
      hitaishiAllowed: true,
      limitPerMinute: burstCheck.limit,
      remainingPerMinute: 0,
      resetAtMs: burstCheck.resetAtMs,
      retryAfterSec: burstCheck.retryAfterSec,
      dailyUsed,
      dailyLimit,
      dailyRemaining,
      plan: snapshot.plan,
      message: `Hitaishi rate limit reached (${burstCheck.limit}/min). Please wait ${burstCheck.retryAfterSec}s.`,
    };
  }

  const enforceInTest = req.headers['x-zeno-enforce-quota'] === 'true';
  if (!isTestRuntime() || enforceInTest) {
    if (dailyUsed >= dailyLimit) {
      return {
        allowed: false,
        hitaishiAllowed: true,
        limitPerMinute: burstCheck.limit,
        remainingPerMinute: burstCheck.remaining,
        resetAtMs: burstCheck.resetAtMs,
        retryAfterSec: 30,
        dailyUsed,
        dailyLimit,
        dailyRemaining: 0,
        plan: snapshot.plan,
        message: `Daily Hitaishi & AI message quota reached (${dailyUsed}/${dailyLimit} on ${snapshot.limits.name}). Upgrade to Fire Unlimited for unlimited access.`,
      };
    }
  }

  const updatedSnapshot = recordServerQuotaConsumption(req, { messages: 1 });
  return {
    allowed: true,
    hitaishiAllowed: true,
    limitPerMinute: burstCheck.limit,
    remainingPerMinute: burstCheck.remaining,
    resetAtMs: burstCheck.resetAtMs,
    retryAfterSec: 0,
    dailyUsed: updatedSnapshot.messagesUsed,
    dailyLimit: updatedSnapshot.limits.messageLimit,
    dailyRemaining: Math.max(
      0,
      updatedSnapshot.limits.messageLimit - updatedSnapshot.messagesUsed
    ),
    plan: updatedSnapshot.plan,
  };
}

export function getAuthoritativePlanForUid(uid: string | null): SubscriptionPlanTier {
  if (!uid) return 'free';
  if (billingEntitlementResolver) {
    try {
      const eff = billingEntitlementResolver(uid);
      if (eff.hasBillingRecord && eff.status !== 'none') {
        return normalizePlanTier(eff.plan);
      }
    } catch {}
  }
  const saved = planByPrincipal.get(`uid:${uid}`);
  return saved ? normalizePlanTier(saved.plan) : 'free';
}

export async function checkHitaishiWebSocketRateLimit(
  clientIp: string,
  bucketSuffix = 'ws_connect',
  maxPerMin = 20
): Promise<RateLimitCheckResult> {
  const key = `ip:${clientIp || 'unknown'}:hitaishi_${bucketSuffix}`;
  try {
    return await primaryStore.incrementAndCheck(key, HITAISHI_WINDOW_MS, maxPerMin);
  } catch {
    return await emergencyFallbackStore.incrementAndCheck(key, HITAISHI_WINDOW_MS, maxPerMin);
  }
}

