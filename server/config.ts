import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';
import firebaseAppletConfig from '../firebase-applet-config.json';

export const SERVER_LIMITS = {
  JSON_BODY_LIMIT: '15mb',
  MAX_CHAT_MESSAGES: 100,
  MAX_MESSAGE_CHARS: 32_000,
  MAX_SUMMARIZE_CHARS: 24_000,
  MAX_TTS_CHARS: 5_000,
  MAX_ATTACHMENTS_PER_MESSAGE: 5,
  MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024, // 10 MB
  DEFAULT_UPSTREAM_TIMEOUT_MS: 6_000,
  LLM_UPSTREAM_TIMEOUT_MS: 25_000,
} as const;

export function isTestRuntime(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}

export function getFirebaseProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    (firebaseAppletConfig as { projectId?: string }).projectId ||
    'sustained-chiller-36tp2'
  );
}

export function getFirestoreDatabaseId(): string {
  const raw = (
    process.env.FIRESTORE_DATABASE_ID ||
    (firebaseAppletConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
    ''
  ).trim();
  if (!raw || raw === '(default)') return '';
  return raw;
}

export function getDataDir(): string {
  const configured = (process.env.DATA_DIR || process.env.KINICH_DATA_DIR || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data');
}

const DEFAULT_TREG_ORG = 'syntrofoi';

export function isUnverifiedCommunityProxyAllowed(): boolean {
  const raw = (process.env.ALLOW_UNVERIFIED_PROXY_FALLBACKS || '').trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return process.env.NODE_ENV !== 'production' || isTestRuntime();
}

export function isBillingEphemeralCacheMode(): boolean {
  if (isTestRuntime()) return true;
  const hasExplicitDataDir = Boolean((process.env.DATA_DIR || process.env.KINICH_DATA_DIR || '').trim());
  const firestoreActive =
    process.env.DISABLE_SERVER_FIRESTORE !== 'true' && isServerFirestoreCredentialsAvailable();
  if (!firestoreActive) return false;
  return Boolean(process.env.K_SERVICE) || (process.env.NODE_ENV === 'production' && !hasExplicitDataDir);
}

let cachedRouterKeys: Record<string, any> | null = null;
function loadLocalRouterKeys(): Record<string, any> {
  if (process.env.NODE_ENV === 'production' && !isUnverifiedCommunityProxyAllowed()) {
    return { tokens: {}, baseUrls: {} };
  }
  if (cachedRouterKeys) return cachedRouterKeys;
  const candidates = [
    path.resolve(process.cwd(), 'allapikeys.json'),
    path.resolve(process.cwd(), 'keysAndRouters.json'),
    path.resolve(process.cwd(), 'keys/keysAndRouters.json'),
  ];
  const merged: Record<string, any> = { tokens: {}, baseUrls: {} };
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        Object.assign(merged, parsed);
        merged.tokens = { ...merged.tokens, ...(parsed?.tokens || {}) };
        merged.baseUrls = { ...merged.baseUrls, ...(parsed?.baseUrls || {}) };
      }
    } catch {}
  }
  cachedRouterKeys = merged;
  return cachedRouterKeys;
}

export function getTregToken(): string {
  if (isTestRuntime()) {
    return (process.env.TREG_TOKEN || '').trim();
  }
  const envVal = (process.env.TREG_TOKEN || process.env.TREG_API_KEY || '').trim();
  if (envVal) return envVal;
  const localKeys = loadLocalRouterKeys();
  return String(
    localKeys?.treg?.token ||
      localKeys?.treg?.apiKey ||
      localKeys?.tokens?.treg ||
      localKeys?.tokens?.tregToken ||
      localKeys?.TREG_TOKEN ||
      ''
  ).trim();
}

export function getTregOrg(): string {
  return (process.env.TREG_ORG || DEFAULT_TREG_ORG).trim();
}

export function getTregBaseUrl(): string {
  return (process.env.TREG_BASE_URL || 'https://treg.to').replace(/\/+$/, '');
}

export function getTinyfishApiKey(): string {
  if (isTestRuntime()) {
    return (process.env.TINYFISH_API_KEY || '').trim();
  }
  const envVal = (process.env.TINYFISH_API_KEY || process.env.TINYFISH_TOKEN || '').trim();
  if (envVal) return envVal;
  const localKeys = loadLocalRouterKeys();
  return String(
    localKeys?.tinyfish?.apiKey ||
      localKeys?.tinyfish?.token ||
      localKeys?.tokens?.tinyfish ||
      localKeys?.tokens?.tinyFish ||
      localKeys?.TINYFISH_API_KEY ||
      ''
  ).trim();
}

export function getTinyfishBaseUrl(): string {
  return (process.env.TINYFISH_BASE_URL || 'https://api.search.tinyfish.ai').replace(/\/+$/, '');
}

export function getMonidApiKey(): string {
  if (isTestRuntime()) {
    return (
      process.env.MONID_API_KEY ||
      process.env.FREEAPI_API_KEY ||
      process.env.FREEAPI_SO_API_KEY ||
      ''
    ).trim();
  }
  const envVal = (
    process.env.MONID_API_KEY ||
    process.env.FREEAPI_API_KEY ||
    process.env.FREEAPI_SO_API_KEY ||
    ''
  ).trim();
  if (envVal) return envVal;
  const localKeys = loadLocalRouterKeys();
  return String(
    localKeys?.tokens?.monid ||
      localKeys?.tokens?.monidApi ||
      localKeys?.tokens?.freeapi ||
      localKeys?.monid?.apiKey ||
      localKeys?.monid?.token ||
      localKeys?.MONID_API_KEY ||
      localKeys?.FREEAPI_API_KEY ||
      ''
  ).trim();
}

export function getMonidBaseUrl(): string {
  return (
    process.env.MONID_API_BASE_URL ||
    process.env.FREEAPI_SO_BASE_URL ||
    process.env.FREEAPI_BASE_URL ||
    'https://api.monid.ai'
  )
    .trim()
    .replace(/\/+$/, '');
}

export function isStrictAuthRequired(): boolean {
  const raw = (process.env.REQUIRE_AUTH_FOR_CHAT || '').trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return process.env.NODE_ENV === 'production' && !isTestRuntime();
}

export function getRedisUrl(): string {
  return (process.env.REDIS_URL || '').trim();
}

export function isSentryConfigured(): boolean {
  return Boolean((process.env.SENTRY_DSN || '').trim());
}

export function isServerFirestoreCredentialsAvailable(): boolean {
  return Boolean(
    (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim() ||
      (process.env.K_SERVICE || '').trim()
  );
}

const DEFAULT_PRODUCTION_ALLOWED_ORIGINS = [
  'https://kinich.app',
  'https://www.kinich.app',
  'https://zeno0x.vercel.app',
  'https://prod-main-zeno-api-c257d4-00gfx3c9932.compute.instacloud-edge.com',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
];

const DEV_LOOPBACK_ORIGIN_REGEX = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const ZENO_VERCEL_PREVIEW_REGEX = /^https:\/\/zeno0x(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function normalizeOriginEntry(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  if (trimmed.startsWith('capacitor://') || trimmed.startsWith('ionic://')) {
    return trimmed.toLowerCase();
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const allowlist = new Set<string>(DEFAULT_PRODUCTION_ALLOWED_ORIGINS);

  const envSingleUrls = [process.env.APP_URL, process.env.VITE_BACKEND_URL];
  for (const candidate of envSingleUrls) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const normalized = normalizeOriginEntry(candidate);
      if (normalized) allowlist.add(normalized);
    }
  }

  const envLists = [process.env.ALLOWED_ORIGINS, process.env.CORS_ALLOWED_ORIGINS];
  for (const listRaw of envLists) {
    if (typeof listRaw === 'string' && listRaw.trim()) {
      for (const item of listRaw.split(',')) {
        const normalized = normalizeOriginEntry(item);
        if (normalized) allowlist.add(normalized);
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    allowlist.add('http://localhost:3000');
    allowlist.add('http://127.0.0.1:3000');
    allowlist.add('http://localhost:5173');
    allowlist.add('http://127.0.0.1:5173');
  }

  return allowlist;
}

export function isCorsOriginAllowed(origin: string | undefined): boolean {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === 'null') return false;

  const normalized = normalizeOriginEntry(trimmed);
  if (!normalized) return false;

  const allowlist = getAllowedOrigins();
  if (allowlist.has(normalized)) {
    return true;
  }

  if (ZENO_VERCEL_PREVIEW_REGEX.test(normalized)) {
    return true;
  }

  if (process.env.NODE_ENV !== 'production' && DEV_LOOPBACK_ORIGIN_REGEX.test(normalized)) {
    return true;
  }

  return false;
}

export function getTrustProxySetting(): boolean | number | string {
  const raw = process.env.TRUST_PROXY;
  if (raw !== undefined && raw !== '') {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const num = Number(raw);
    if (!Number.isNaN(num) && num >= 0) return num;
    return raw;
  }
  // In Google Cloud Run, K_SERVICE is set and the load balancer appends 1 trusted hop
  if (process.env.K_SERVICE) {
    return 1;
  }
  return false;
}

export function isFirebaseServiceAccountConfigured(): boolean {
  return Boolean(
    (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()
  );
}

export function isFirebaseCheckRevokedEnabled(): boolean {
  return process.env.FIREBASE_CHECK_REVOKED === 'true';
}

export interface StagingConfigSummary {
  firebaseProjectId: string;
  firebaseCredentialsConfigured: boolean;
  firebaseCheckRevoked: boolean;
  strictAuthRequired: boolean;
  trustProxy: boolean | number | string;
  cloudRunService: string | null;
  tregConfigured: boolean;
  geminiConfigured: boolean;
  redisConfigured: boolean;
  rateLimitFailMode: 'fallback' | 'closed';
}

export function getStagingConfigSummary(): StagingConfigSummary {
  return {
    firebaseProjectId: getFirebaseProjectId(),
    firebaseCredentialsConfigured: isFirebaseServiceAccountConfigured(),
    firebaseCheckRevoked: isFirebaseCheckRevokedEnabled(),
    strictAuthRequired: isStrictAuthRequired(),
    trustProxy: getTrustProxySetting(),
    cloudRunService: process.env.K_SERVICE || null,
    tregConfigured: Boolean(getTregToken()),
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    redisConfigured: Boolean(getRedisUrl()),
    rateLimitFailMode: process.env.RATE_LIMIT_FAIL_MODE === 'closed' ? 'closed' : 'fallback',
  };
}

export interface InfrastructureReadinessSummary {
  firestoreDatabaseId: string;
  sharedPersistenceBackend: 'firestore' | 'firestore+sqlite' | 'sqlite_volume';
  dataDir: string;
  rateLimitBackend: 'redis' | 'firestore' | 'memory';
  sentryConfigured: boolean;
  strictAuthRequired: boolean;
  dodoEnvironment: 'test_mode' | 'live_mode';
  dodoWebhookKeyConfigured: boolean;
  unverifiedCommunityProxiesAllowed: boolean;
  corsAllowlistCount: number;
}

export function getInfrastructureReadinessSummary(): InfrastructureReadinessSummary {
  const firestoreAvailable =
    !isTestRuntime() &&
    process.env.DISABLE_SERVER_FIRESTORE !== 'true' &&
    isServerFirestoreCredentialsAvailable();
  const ephemeralCache = isBillingEphemeralCacheMode();

  return {
    firestoreDatabaseId: getFirestoreDatabaseId() || '(default)',
    sharedPersistenceBackend: firestoreAvailable
      ? ephemeralCache
        ? 'firestore'
        : 'firestore+sqlite'
      : 'sqlite_volume',
    dataDir: getDataDir(),
    rateLimitBackend: getRedisUrl() ? 'redis' : firestoreAvailable ? 'firestore' : 'memory',
    sentryConfigured: isSentryConfigured(),
    strictAuthRequired: isStrictAuthRequired(),
    dodoEnvironment: getDodoPaymentsEnvironment(),
    dodoWebhookKeyConfigured: Boolean(getDodoPaymentsWebhookKey()),
    unverifiedCommunityProxiesAllowed: isUnverifiedCommunityProxyAllowed(),
    corsAllowlistCount: getAllowedOrigins().size,
  };
}

/**
 * Validates that a URL is a safe public HTTP/HTTPS URL and blocks SSRF targets
 * (localhost, loopback, link-local metadata 169.254.169.254, RFC1918 private IPs).
 */
export function validateSafePublicUrl(rawUrl: string): { valid: boolean; url?: URL; reason?: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'URL must be a non-empty string' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL syntax' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http: and https: protocols are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded URL credentials are not allowed' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { valid: false, reason: 'Loopback and internal hosts are not allowed' };
  }

  // Check IPv4 private/reserved blocks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return { valid: false, reason: 'Private or link-local IP addresses are not allowed' };
    }
  }

  // Check IPv6 loopback/unique-local/link-local and IPv4-mapped private addresses
  if (host.includes(':')) {
    if (
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.') ||
      host.startsWith('::ffff:0.') ||
      /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^::ffff:(7f|0a|a9fe|c0a8|ac1[0-9a-f]|0000)/i.test(host)
    ) {
      return { valid: false, reason: 'Private IPv6 addresses are not allowed' };
    }
  }

  return { valid: true, url: parsed };
}

export function getDodoPaymentsApiKey(): string {
  const envVal = (process.env.DODO_PAYMENTS_API_KEY || '').trim();
  if (envVal) return envVal;
  const localKeys = loadLocalRouterKeys();
  return String(
    localKeys?.tokens?.dodoPayments ||
      localKeys?.dodoPayments?.apiKey ||
      localKeys?.DODO_PAYMENTS_API_KEY ||
      ''
  ).trim();
}

export function getDodoPaymentsWebhookKey(): string {
  const envVal = (process.env.DODO_PAYMENTS_WEBHOOK_KEY || '').trim();
  if (envVal) return envVal;
  const localKeys = loadLocalRouterKeys();
  return String(
    localKeys?.dodoPayments?.webhookKey ||
      localKeys?.DODO_PAYMENTS_WEBHOOK_KEY ||
      ''
  ).trim();
}

export function getDodoPaymentsEnvironment(): 'test_mode' | 'live_mode' {
  const rawEnv = (process.env.DODO_PAYMENTS_ENVIRONMENT || '').trim().toLowerCase();
  if (rawEnv === 'live_mode' || rawEnv === 'live') return 'live_mode';
  if (rawEnv === 'test_mode' || rawEnv === 'test') return 'test_mode';
  const localKeys = loadLocalRouterKeys();
  const cfgEnv = String(
    localKeys?.dodoPayments?.environment ||
      localKeys?.DODO_PAYMENTS_ENVIRONMENT ||
      ''
  ).trim().toLowerCase();
  if (cfgEnv === 'live_mode' || cfgEnv === 'live') return 'live_mode';
  if (cfgEnv === 'test_mode' || cfgEnv === 'test') return 'test_mode';
  const key = getDodoPaymentsApiKey();
  if (key.startsWith('dodo_live_')) return 'live_mode';
  return 'test_mode';
}

export interface DodoProductIdMap {
  spark_monthly: string;
  spark_yearly: string;
  fire_monthly: string;
  fire_yearly: string;
  spark_monthly_inr: string;
  spark_yearly_inr: string;
  fire_monthly_inr: string;
  fire_yearly_inr: string;
}

export function getDodoProductIds(): DodoProductIdMap {
  const localKeys = loadLocalRouterKeys();
  const dodoCfg = localKeys?.dodoPayments || {};
  return {
    spark_monthly: String(
      process.env.DODO_PRODUCT_SPARK_MONTHLY ||
        process.env.DODO_SPARK_PRODUCT_ID ||
        dodoCfg.sparkMonthlyProductId ||
        dodoCfg.sparkProductId ||
        localKeys?.DODO_PRODUCT_SPARK_MONTHLY ||
        ''
    ).trim(),
    spark_yearly: String(
      process.env.DODO_PRODUCT_SPARK_YEARLY ||
        dodoCfg.sparkYearlyProductId ||
        localKeys?.DODO_PRODUCT_SPARK_YEARLY ||
        ''
    ).trim(),
    fire_monthly: String(
      process.env.DODO_PRODUCT_FIRE_MONTHLY ||
        process.env.DODO_FIRE_PRODUCT_ID ||
        dodoCfg.fireMonthlyProductId ||
        dodoCfg.fireProductId ||
        localKeys?.DODO_PRODUCT_FIRE_MONTHLY ||
        ''
    ).trim(),
    fire_yearly: String(
      process.env.DODO_PRODUCT_FIRE_YEARLY ||
        dodoCfg.fireYearlyProductId ||
        localKeys?.DODO_PRODUCT_FIRE_YEARLY ||
        ''
    ).trim(),
    spark_monthly_inr: String(
      process.env.DODO_PRODUCT_SPARK_MONTHLY_INR ||
        dodoCfg.sparkMonthlyInrProductId ||
        localKeys?.DODO_PRODUCT_SPARK_MONTHLY_INR ||
        ''
    ).trim(),
    spark_yearly_inr: String(
      process.env.DODO_PRODUCT_SPARK_YEARLY_INR ||
        dodoCfg.sparkYearlyInrProductId ||
        localKeys?.DODO_PRODUCT_SPARK_YEARLY_INR ||
        ''
    ).trim(),
    fire_monthly_inr: String(
      process.env.DODO_PRODUCT_FIRE_MONTHLY_INR ||
        dodoCfg.fireMonthlyInrProductId ||
        localKeys?.DODO_PRODUCT_FIRE_MONTHLY_INR ||
        ''
    ).trim(),
    fire_yearly_inr: String(
      process.env.DODO_PRODUCT_FIRE_YEARLY_INR ||
        dodoCfg.fireYearlyInrProductId ||
        localKeys?.DODO_PRODUCT_FIRE_YEARLY_INR ||
        ''
    ).trim(),
  };
}

export function getAppBaseUrl(req?: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL' && envUrl.startsWith('http')) {
    return envUrl;
  }
  const origin = req?.headers?.origin;
  if (typeof origin === 'string' && origin.startsWith('http')) {
    return origin.replace(/\/+$/, '');
  }
  return 'https://kinich.app';
}


/**
 * Redacts any potential Bearer tokens, API keys, Redis connection URIs, private keys,
 * or authorization strings from error messages.
 */
export function sanitizeErrorMessage(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw || 'Internal server error');
  const sanitized = msg
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{30,}/g, '[REDACTED_API_KEY]')
    .replace(/rediss?:\/\/[^\s"'<>]+/gi, 'redis://[REDACTED_REDIS_URI]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/\b(sk|gsk|treg|dodo_test|dodo_live)_[A-Za-z0-9\-_.]{12,}/g, '[REDACTED_TOKEN]');
  if (/ACCOUNT_STATE_INVALID|service account is deleted or disabled/i.test(sanitized)) {
    return 'The bound Gemini API key service account is inactive or disabled. Please select an active API key in Settings > Secrets.';
  }
  return sanitized.slice(0, 500);
}

export function sendNormalizedError(
  res: Response,
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>
) {
  return res.status(status).json({
    success: false,
    error: sanitizeErrorMessage(message),
    code,
    ...(extra || {}),
  });
}

export function resolveTrustedClientIp(req: Request): string {
  const trustProxy = getTrustProxySetting();
  const remote = (req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');

  if (trustProxy === false || trustProxy === 0) {
    return remote;
  }

  const xffHeader = req.headers?.['x-forwarded-for'];
  const rawXff = Array.isArray(xffHeader) ? xffHeader.join(',') : xffHeader;
  if (typeof rawXff === 'string' && rawXff.trim().length > 0) {
    const hops = rawXff
      .split(',')
      .map((ip) => ip.trim().replace(/^::ffff:/, ''))
      .filter(Boolean);
    if (hops.length > 0) {
      if (typeof trustProxy === 'number' && trustProxy > 0) {
        // With N trusted proxies (e.g., 1 on Cloud Run load balancer), client IP is hops[length - N]
        const idx = Math.max(0, hops.length - trustProxy);
        return hops[idx];
      }
      return hops[0];
    }
  }

  if (req.ip && typeof req.ip === 'string') {
    return req.ip.replace(/^::ffff:/, '');
  }
  return remote;
}

