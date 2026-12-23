import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { pickBestXVideoUrl, validateSafePublicHttpUrl } from './socialAndMediaRoutes';

const X_AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
const X_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const X_API_BASE = 'https://api.x.com/2';
const X_SCOPES = 'tweet.read users.read bookmark.read bookmark.write offline.access';

const STATE_COOKIE_NAME = 'x_oauth_state_nonce';
const SESSION_COOKIE_NAME = 'x_oauth_session';
const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const MAX_SESSIONS = 5000;
const CALLBACK_PATHS = ['/auth/callback', '/auth/callback/'];

export interface XUserProfile {
  id: string;
  name: string;
  username: string;
  profileImageUrl?: string;
  verified?: boolean;
}

export interface XTweetMediaItem {
  key: string;
  type: 'photo' | 'video' | 'animated_gif';
  url?: string;
  previewImageUrl?: string;
  videoUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

export interface XTimelineTweet {
  id: string;
  url: string;
  text: string;
  createdAt?: string;
  author: XUserProfile;
  metrics: {
    replies: number;
    retweets: number;
    likes: number;
    bookmarks: number;
    views: number;
  };
  media: XTweetMediaItem[];
  bookmarked?: boolean;
}

interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

interface XOAuthSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  user: XUserProfile;
  createdAt: number;
  lastUsedAt: number;
}

interface XOAuthStore {
  pendingStates: Map<string, PendingOAuthState>;
  sessions: Map<string, XOAuthSession>;
}

const GLOBAL_STORE_KEY = '__kinich_x_oauth_store_v1__';

function getStore(): XOAuthStore {
  const g = globalThis as Record<string, any>;
  if (!g[GLOBAL_STORE_KEY]) {
    g[GLOBAL_STORE_KEY] = {
      pendingStates: new Map<string, PendingOAuthState>(),
      sessions: new Map<string, XOAuthSession>(),
    } satisfies XOAuthStore;
  }
  return g[GLOBAL_STORE_KEY] as XOAuthStore;
}

function pruneMap<T extends { expiresAt?: number; lastUsedAt?: number }>(
  map: Map<string, T>,
  maxSize: number,
  ttlMs?: number
): void {
  const now = Date.now();
  for (const [k, v] of map) {
    if (typeof v.expiresAt === 'number' && v.expiresAt <= now) {
      map.delete(k);
    } else if (ttlMs && typeof v.lastUsedAt === 'number' && now - v.lastUsedAt > ttlMs) {
      map.delete(k);
    }
  }
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

export function getExpectedAppOrigin(): string {
  const raw = (process.env['APP_URL'] || '').trim().replace(/\/+$/, '');
  if (raw && raw !== 'MY_APP_URL') {
    try {
      return new URL(raw).origin;
    } catch {
      // fall through to localhost
    }
  }
  return 'http://localhost:3000';
}

export function getXCallbackUrl(): string {
  return `${getExpectedAppOrigin()}/auth/callback`;
}

function getXClientCredentials(): { clientId: string; clientSecret: string } {
  return {
    clientId: (process.env['X_CLIENT_ID'] || '').trim(),
    clientSecret: (process.env['X_CLIENT_SECRET'] || '').trim(),
  };
}

function isXConfigured(): boolean {
  return Boolean(getXClientCredentials().clientId);
}

function parseCookies(headerValue: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(headerValue) ? headerValue.join('; ') : String(headerValue || '');
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64UrlEncode(crypto.randomBytes(48));
  const codeChallenge = base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

function isSecureCookieContext(): boolean {
  return getExpectedAppOrigin().startsWith('https://');
}

function setStateNonceCookie(res: Response, nonce: string): void {
  const parts = [
    `${STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}`,
    'HttpOnly',
    'SameSite=None',
    'Path=/auth/callback',
    `Max-Age=${Math.floor(STATE_TTL_MS / 1000)}`,
  ];
  if (isSecureCookieContext()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearStateNonceCookie(res: Response): void {
  const parts = [
    `${STATE_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=None',
    'Path=/auth/callback',
    'Max-Age=0',
  ];
  if (isSecureCookieContext()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function setSessionCookie(res: Response, sessionId: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=None',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecureCookieContext()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=None',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecureCookieContext()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function hasValidMutationOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!origin) return false;
  return origin === getExpectedAppOrigin();
}

function getActiveSession(req: Request): { sessionId: string; session: XOAuthSession } | null {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE_NAME];
  if (!sessionId) return null;
  const store = getStore();
  pruneMap(store.sessions, MAX_SESSIONS, SESSION_TTL_MS);
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  session.lastUsedAt = Date.now();
  return { sessionId, session };
}

function renderPopupResultHtml(ok: boolean, message: string): string {
  const payload = JSON.stringify({
    type: ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    provider: 'x',
    message,
  }).replace(/</g, '\\u003c');
  const expectedOriginJson = JSON.stringify(getExpectedAppOrigin()).replace(/</g, '\\u003c');
  const safeText = message
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>X Account Connection</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0a0a0a; color: #f5f5f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 360px; border: 1px solid #262626; border-radius: 16px; padding: 24px; background: #141414; }
    h1 { font-size: 16px; font-weight: 600; margin: 0 0 8px; }
    p { font-size: 13px; color: #a3a3a3; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${ok ? 'X account connected' : 'Connection failed'}</h1>
    <p>${safeText}</p>
  </div>
  <script>
    (function () {
      var data = ${payload};
      var targetOrigin = ${expectedOriginJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, targetOrigin);
        }
      } catch (e) {}
      setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, ${ok ? 450 : 1800});
    })();
  </script>
</body>
</html>`;
}

async function exchangeToken(params: Record<string, string>): Promise<{
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}> {
  const { clientId, clientSecret } = getXClientCredentials();
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  const body = new URLSearchParams(params);
  if (clientSecret) {
    headers['Authorization'] = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  } else {
    body.set('client_id', clientId);
  }

  const resp = await fetch(X_TOKEN_URL, {
    method: 'POST',
    headers,
    body: body.toString(),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
  if (!resp.ok || !data?.access_token) {
    const detail = data?.error_description || data?.error || `HTTP ${resp.status}`;
    throw new Error(`X token exchange failed: ${String(detail).slice(0, 180)}`);
  }
  return {
    access_token: String(data.access_token),
    refresh_token: data.refresh_token ? String(data.refresh_token) : undefined,
    expires_in: typeof data.expires_in === 'number' ? data.expires_in : undefined,
    scope: data.scope ? String(data.scope) : undefined,
  };
}

async function ensureFreshAccessToken(sessionId: string, session: XOAuthSession): Promise<string> {
  const needsRefresh =
    typeof session.expiresAt === 'number' &&
    Date.now() > session.expiresAt - 60_000 &&
    Boolean(session.refreshToken);

  if (!needsRefresh) return session.accessToken;

  try {
    const refreshed = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken!,
    });
    session.accessToken = refreshed.access_token;
    if (refreshed.refresh_token) session.refreshToken = refreshed.refresh_token;
    if (refreshed.expires_in) session.expiresAt = Date.now() + refreshed.expires_in * 1000;
    if (refreshed.scope) session.scope = refreshed.scope;
    session.lastUsedAt = Date.now();
    getStore().sessions.set(sessionId, session);
  } catch {
    // Keep existing token so caller receives X's authoritative 401 if invalid
  }
  return session.accessToken;
}

async function fetchXMe(accessToken: string): Promise<XUserProfile> {
  const url = `${X_API_BASE}/users/me?user.fields=profile_image_url,verified,name,username`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  const json = (await resp.json().catch(() => null)) as Record<string, any> | null;
  if (!resp.ok || !json?.data?.id) {
    const detail = json?.detail || json?.title || `HTTP ${resp.status}`;
    throw new Error(`Unable to fetch X profile: ${String(detail).slice(0, 160)}`);
  }
  const d = json.data;
  const rawAvatar = typeof d.profile_image_url === 'string' ? d.profile_image_url.replace('_normal.', '_bigger.') : '';
  return {
    id: String(d.id),
    name: String(d.name || d.username || 'X User'),
    username: String(d.username || ''),
    profileImageUrl: validateSafePublicHttpUrl(rawAvatar) ? rawAvatar : undefined,
    verified: Boolean(d.verified),
  };
}

function normalizeXTweetsPayload(payload: any, defaultBookmarked = false): {
  tweets: XTimelineTweet[];
  nextToken: string | null;
} {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const usersById = new Map<string, XUserProfile>();
  const mediaByKey = new Map<string, XTweetMediaItem>();

  const includesUsers = Array.isArray(payload?.includes?.users) ? payload.includes.users : [];
  for (const u of includesUsers) {
    if (!u?.id) continue;
    const rawAvatar = typeof u.profile_image_url === 'string' ? u.profile_image_url.replace('_normal.', '_bigger.') : '';
    usersById.set(String(u.id), {
      id: String(u.id),
      name: String(u.name || u.username || 'X User'),
      username: String(u.username || ''),
      profileImageUrl: validateSafePublicHttpUrl(rawAvatar) ? rawAvatar : undefined,
      verified: Boolean(u.verified),
    });
  }

  const includesMedia = Array.isArray(payload?.includes?.media) ? payload.includes.media : [];
  for (const m of includesMedia) {
    const key = String(m?.media_key || '');
    if (!key) continue;
    const type: XTweetMediaItem['type'] =
      m.type === 'video' ? 'video' : m.type === 'animated_gif' ? 'animated_gif' : 'photo';
    const rawUrl = typeof m.url === 'string' && validateSafePublicHttpUrl(m.url) ? m.url : undefined;
    const preview =
      typeof m.preview_image_url === 'string' && validateSafePublicHttpUrl(m.preview_image_url)
        ? m.preview_image_url
        : undefined;
    const videoUrl = type === 'video' || type === 'animated_gif' ? pickBestXVideoUrl(m) || undefined : undefined;
    mediaByKey.set(key, {
      key,
      type,
      url: rawUrl,
      previewImageUrl: preview,
      videoUrl,
      durationSec: typeof m.duration_ms === 'number' && m.duration_ms > 0 ? Math.round(m.duration_ms / 1000) : undefined,
      width: typeof m.width === 'number' ? m.width : undefined,
      height: typeof m.height === 'number' ? m.height : undefined,
    });
  }

  const tweets: XTimelineTweet[] = data.map((t: any) => {
    const author = usersById.get(String(t?.author_id || '')) || {
      id: String(t?.author_id || ''),
      name: 'X User',
      username: 'i',
    };
    const mediaKeys: string[] = Array.isArray(t?.attachments?.media_keys) ? t.attachments.media_keys : [];
    const media: XTweetMediaItem[] = [];
    for (const k of mediaKeys) {
      const item = mediaByKey.get(String(k));
      if (item) media.push(item);
    }
    const m = t?.public_metrics || {};
    const handle = author.username || 'i';
    const tweetId = String(t?.id || '');
    return {
      id: tweetId,
      url: `https://x.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(tweetId)}`,
      text: String(t?.text || ''),
      createdAt: t?.created_at ? String(t.created_at) : undefined,
      author,
      metrics: {
        replies: Number(m.reply_count) || 0,
        retweets: Number(m.retweet_count) || 0,
        likes: Number(m.like_count) || 0,
        bookmarks: Number(m.bookmark_count) || 0,
        views: Number(m.impression_count) || 0,
      },
      media,
      bookmarked: defaultBookmarked,
    };
  });

  const nextToken =
    typeof payload?.meta?.next_token === 'string' && payload.meta.next_token.trim()
      ? payload.meta.next_token.trim()
      : null;

  return { tweets, nextToken };
}

function buildXTimelineQuery(paginationToken?: string): string {
  const qs = new URLSearchParams({
    max_results: '20',
    expansions: 'attachments.media_keys,author_id',
    'tweet.fields': 'created_at,public_metrics,entities,attachments',
    'media.fields': 'url,preview_image_url,variants,type,duration_ms,width,height',
    'user.fields': 'name,username,profile_image_url,verified',
  });
  if (paginationToken && /^[A-Za-z0-9_-]{4,128}$/.test(paginationToken)) {
    qs.set('pagination_token', paginationToken);
  }
  return qs.toString();
}

function mapXApiError(status: number, body: any): { httpStatus: number; message: string } {
  const detail = String(body?.detail || body?.title || body?.error || '').trim();
  if (status === 401) {
    return { httpStatus: 401, message: 'Your X session expired. Reconnect your account.' };
  }
  if (status === 403) {
    return {
      httpStatus: 403,
      message: detail || 'Your X Developer app tier does not allow access to this endpoint.',
    };
  }
  if (status === 429) {
    return {
      httpStatus: 429,
      message: 'X API rate limit reached. Wait a minute and try refreshing.',
    };
  }
  return {
    httpStatus: status >= 400 && status < 500 ? status : 500,
    message: detail || `X API request failed (HTTP ${status}).`,
  };
}

export function __consumePendingXStateForTest(state: string, nonce: string): boolean {
  const store = getStore();
  const entry = store.pendingStates.get(state);
  store.pendingStates.delete(state);
  if (!entry || entry.expiresAt < Date.now()) return false;
  return constantTimeHexEqual(entry.nonceHash, sha256Hex(nonce));
}

export function __registerPendingXStateForTest(state: string, nonce: string, ttlMs = STATE_TTL_MS): void {
  const store = getStore();
  store.pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier: 'test-verifier',
    expiresAt: Date.now() + ttlMs,
  });
}

export function createXOAuthRouter(): Router {
  const router = Router();

  router.get('/api/auth/x/status', (req: Request, res: Response) => {
    const active = getActiveSession(req);
    return res.json({
      configured: isXConfigured(),
      connected: Boolean(active),
      user: active?.session.user || null,
      redirectUri: getXCallbackUrl(),
    });
  });

  router.get('/api/auth/x/url', (_req: Request, res: Response) => {
    const { clientId } = getXClientCredentials();
    if (!clientId) {
      return res.status(500).json({
        ok: false,
        configured: false,
        redirectUri: getXCallbackUrl(),
        error: 'X OAuth credentials are not configured yet. Add X_CLIENT_ID (and X_CLIENT_SECRET for confidential apps) in Secrets.',
      });
    }

    const store = getStore();
    pruneMap(store.pendingStates, MAX_PENDING_STATES);

    const state = base64UrlEncode(crypto.randomBytes(24));
    const nonce = base64UrlEncode(crypto.randomBytes(24));
    const { codeVerifier, codeChallenge } = createPkcePair();

    store.pendingStates.set(state, {
      nonceHash: sha256Hex(nonce),
      codeVerifier,
      expiresAt: Date.now() + STATE_TTL_MS,
    });

    setStateNonceCookie(res, nonce);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: getXCallbackUrl(),
      scope: X_SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    return res.json({
      ok: true,
      configured: true,
      url: `${X_AUTHORIZE_URL}?${params.toString()}`,
    });
  });

  router.get(CALLBACK_PATHS, async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');

    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc = typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const cookies = parseCookies(req.headers.cookie);
    const nonce = cookies[STATE_COOKIE_NAME] || '';
    clearStateNonceCookie(res);

    if (errorParam) {
      return res
        .status(400)
        .send(renderPopupResultHtml(false, errorDesc || `Authorization canceled (${errorParam}).`));
    }

    if (!code || !state || !nonce) {
      return res
        .status(400)
        .send(renderPopupResultHtml(false, 'Missing OAuth callback parameters. Please try connecting again.'));
    }

    const store = getStore();
    const pending = store.pendingStates.get(state);
    store.pendingStates.delete(state);

    if (!pending || pending.expiresAt < Date.now()) {
      return res
        .status(400)
        .send(renderPopupResultHtml(false, 'This sign-in request expired. Please try connecting again.'));
    }

    if (!constantTimeHexEqual(pending.nonceHash, sha256Hex(nonce))) {
      return res
        .status(400)
        .send(renderPopupResultHtml(false, 'Browser session verification failed. Please retry from the same tab.'));
    }

    try {
      const tokens = await exchangeToken({
        code,
        grant_type: 'authorization_code',
        redirect_uri: getXCallbackUrl(),
        code_verifier: pending.codeVerifier,
      });

      const user = await fetchXMe(tokens.access_token);
      pruneMap(store.sessions, MAX_SESSIONS, SESSION_TTL_MS);

      const sessionId = base64UrlEncode(crypto.randomBytes(32));
      const now = Date.now();
      store.sessions.set(sessionId, {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: tokens.expires_in ? now + tokens.expires_in * 1000 : undefined,
        scope: tokens.scope,
        user,
        createdAt: now,
        lastUsedAt: now,
      });

      setSessionCookie(res, sessionId);
      return res.status(200).send(renderPopupResultHtml(true, `Signed in as @${user.username}. You can return to Kinich.`));
    } catch (err: any) {
      const msg = err?.message ? String(err.message).slice(0, 180) : 'Unable to complete X sign-in.';
      return res.status(500).send(renderPopupResultHtml(false, msg));
    }
  });

  router.post('/api/auth/x/logout', (req: Request, res: Response) => {
    if (!hasValidMutationOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origin mismatch.' });
    }
    const active = getActiveSession(req);
    if (active) {
      getStore().sessions.delete(active.sessionId);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/api/x/timeline', async (req: Request, res: Response) => {
    const active = getActiveSession(req);
    if (!active) {
      return res.status(401).json({ ok: false, error: 'Connect your X account first.' });
    }
    const token = await ensureFreshAccessToken(active.sessionId, active.session);
    const paginationToken = typeof req.query.pagination_token === 'string' ? req.query.pagination_token : undefined;
    const url = `${X_API_BASE}/users/${encodeURIComponent(active.session.user.id)}/timelines/reverse_chronological?${buildXTimelineQuery(paginationToken)}`;

    try {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        const mapped = mapXApiError(resp.status, json);
        return res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
      }
      const { tweets, nextToken } = normalizeXTweetsPayload(json, false);
      return res.json({ ok: true, tweets, nextToken, user: active.session.user });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load X home feed.' });
    }
  });

  router.get('/api/x/bookmarks', async (req: Request, res: Response) => {
    const active = getActiveSession(req);
    if (!active) {
      return res.status(401).json({ ok: false, error: 'Connect your X account first.' });
    }
    const token = await ensureFreshAccessToken(active.sessionId, active.session);
    const paginationToken = typeof req.query.pagination_token === 'string' ? req.query.pagination_token : undefined;
    const url = `${X_API_BASE}/users/${encodeURIComponent(active.session.user.id)}/bookmarks?${buildXTimelineQuery(paginationToken)}`;

    try {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        const mapped = mapXApiError(resp.status, json);
        return res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
      }
      const { tweets, nextToken } = normalizeXTweetsPayload(json, true);
      return res.json({ ok: true, tweets, nextToken, user: active.session.user });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load X bookmarks.' });
    }
  });

  router.post('/api/x/bookmarks', async (req: Request, res: Response) => {
    if (!hasValidMutationOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origin mismatch.' });
    }
    const active = getActiveSession(req);
    if (!active) {
      return res.status(401).json({ ok: false, error: 'Connect your X account first.' });
    }
    const tweetId = String(req.body?.tweetId || '').trim();
    if (!/^\d{5,25}$/.test(tweetId)) {
      return res.status(400).json({ ok: false, error: 'Invalid post ID.' });
    }
    const token = await ensureFreshAccessToken(active.sessionId, active.session);
    const url = `${X_API_BASE}/users/${encodeURIComponent(active.session.user.id)}/bookmarks`;

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ tweet_id: tweetId }),
        signal: AbortSignal.timeout(10000),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        const mapped = mapXApiError(resp.status, json);
        return res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
      }
      return res.json({ ok: true, bookmarked: Boolean(json?.data?.bookmarked ?? true) });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to bookmark post.' });
    }
  });

  router.delete('/api/x/bookmarks/:tweetId', async (req: Request, res: Response) => {
    if (!hasValidMutationOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origin mismatch.' });
    }
    const active = getActiveSession(req);
    if (!active) {
      return res.status(401).json({ ok: false, error: 'Connect your X account first.' });
    }
    const tweetId = String(req.params.tweetId || '').trim();
    if (!/^\d{5,25}$/.test(tweetId)) {
      return res.status(400).json({ ok: false, error: 'Invalid post ID.' });
    }
    const token = await ensureFreshAccessToken(active.sessionId, active.session);
    const url = `${X_API_BASE}/users/${encodeURIComponent(active.session.user.id)}/bookmarks/${encodeURIComponent(tweetId)}`;

    try {
      const resp = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) {
        const mapped = mapXApiError(resp.status, json);
        return res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
      }
      return res.json({ ok: true, bookmarked: false });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to remove bookmark.' });
    }
  });

  return router;
}
