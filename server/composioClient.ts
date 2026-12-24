const COMPOSIO_API_BASE_V3 = 'https://backend.composio.dev/api/v3';
const TOOL_SLUG_REGEX = /^[A-Z0-9_]{3,96}$/;
const WRITE_TOOL_REGEX =
  /(^|_)(SEND|CREATE|DELETE|REMOVE|UPDATE|PATCH|PUT|POST|ADD|ARCHIVE|MODIFY|REPLY|UPLOAD|WRITE|DROP|TRASH|SHARE|INVITE|APPROVE|MERGE|CLOSE|REOPEN|BOOK|SCHEDULE|MOVE|RENAME|COPY|SET)(_|$)/i;

export function getComposioServerApiKey(): string {
  return (process.env.COMPOSIO_API_KEY || process.env.COMPOSIO_CONSUMER_API_KEY || '').trim();
}

export function isComposioConsumerKey(key: string): boolean {
  return /^ck_/i.test(key.trim());
}

export function getComposioKeyMode(): 'unconfigured' | 'mcp_consumer' | 'rest_project' {
  const key = getComposioServerApiKey();
  if (!key) return 'unconfigured';
  return isComposioConsumerKey(key) ? 'mcp_consumer' : 'rest_project';
}

export function isValidComposioToolSlug(slug: string): boolean {
  return TOOL_SLUG_REGEX.test(slug.trim().toUpperCase());
}

export function isWriteToolSlug(slug: string): boolean {
  return WRITE_TOOL_REGEX.test(slug.trim().toUpperCase());
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchComposioV3(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const apiKey = getComposioServerApiKey();
  if (!apiKey || isComposioConsumerKey(apiKey)) {
    return {
      ok: false,
      status: 0,
      data: { error: 'Project COMPOSIO_API_KEY (ak_...) is not configured.' },
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  try {
    const res = await fetch(`${COMPOSIO_API_BASE_V3}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        ...(options.headers || {}),
      },
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    return {
      ok: false,
      status: 504,
      data: {
        error:
          err?.name === 'AbortError'
            ? 'Composio request timed out.'
            : err?.message || 'Could not reach Composio API.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface ComposioToolSummary {
  slug: string;
  name: string;
  toolkit: string;
  description: string;
  requiresApproval: boolean;
  inputParameters?: Record<string, unknown>;
}

/**
 * Ensures an auth config exists for a toolkit (auto-creating a Composio-managed config when missing)
 * and creates a hosted OAuth Connect Link via Composio v3 REST API.
 */
export async function createV3ConnectLink(
  userId: string,
  toolkitSlug: string,
  callbackUrl?: string
): Promise<{
  ok: boolean;
  redirectUrl?: string;
  connectionId?: string;
  error?: string;
}> {
  const safeCallback = callbackUrl && isSafeHttpsUrl(callbackUrl) ? callbackUrl : undefined;

  // 1. Find existing auth config for toolkit
  let authConfigId: string | undefined;
  const listRes = await fetchComposioV3(
    `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=5`,
    { method: 'GET' }
  );
  if (listRes.ok && Array.isArray(listRes.data?.items) && listRes.data.items.length > 0) {
    authConfigId = String(listRes.data.items[0].id || '');
  }

  // 2. Auto-create a Composio-managed auth config if none exists yet
  if (!authConfigId) {
    const createRes = await fetchComposioV3('/auth_configs', {
      method: 'POST',
      body: JSON.stringify({
        toolkit: { slug: toolkitSlug },
        auth_config: { type: 'use_composio_managed_auth' },
      }),
    });
    if (createRes.ok) {
      authConfigId = String(
        createRes.data?.auth_config?.id || createRes.data?.id || ''
      );
    }
  }

  if (!authConfigId) {
    return {
      ok: false,
      error: `Could not find or create an auth config for ${toolkitSlug}. Enable it in your Composio dashboard.`,
    };
  }

  // 3. Create hosted Connect Link (v3 /connected_accounts/link)
  const linkRes = await fetchComposioV3('/connected_accounts/link', {
    method: 'POST',
    body: JSON.stringify({
      auth_config_id: authConfigId,
      user_id: userId,
      ...(safeCallback ? { callback_url: safeCallback } : {}),
    }),
  });
  const redirectUrl = linkRes.data?.redirect_url || linkRes.data?.redirectUrl;
  if (linkRes.ok && isSafeHttpsUrl(redirectUrl)) {
    return {
      ok: true,
      redirectUrl,
      connectionId: linkRes.data?.id ? String(linkRes.data.id) : undefined,
    };
  }

  return {
    ok: false,
    error:
      linkRes.data?.message ||
      linkRes.data?.error ||
      `Composio did not return a login URL for ${toolkitSlug}.`,
  };
}

/**
 * List real Composio tools via `GET /api/v3/tools` (supports toolkit filter & text search).
 */
export async function listV3Tools(params: {
  toolkit?: string;
  search?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  tools: ComposioToolSummary[];
  error?: string;
}> {
  const qs = new URLSearchParams();
  qs.set('limit', String(Math.min(Math.max(params.limit || 20, 1), 40)));
  if (params.toolkit?.trim()) {
    qs.set('toolkit_slug', params.toolkit.trim().toLowerCase());
  }
  if (params.search?.trim()) {
    qs.set('search', params.search.trim().slice(0, 120));
  }

  const out = await fetchComposioV3(`/tools?${qs.toString()}`, { method: 'GET' });
  if (!out.ok) {
    return {
      ok: false,
      tools: [],
      error:
        out.data?.message ||
        out.data?.error ||
        `Composio returned HTTP ${out.status} while listing tools.`,
    };
  }

  const items: any[] = Array.isArray(out.data?.items)
    ? out.data.items
    : Array.isArray(out.data)
    ? out.data
    : [];
  const tools: ComposioToolSummary[] = items
    .map((t: any) => {
      const slug = String(t?.slug || t?.name || '').toUpperCase();
      return {
        slug,
        name: String(t?.name || slug),
        toolkit: String(t?.toolkit?.slug || t?.appName || params.toolkit || '').toLowerCase(),
        description: String(t?.description || '').slice(0, 260),
        requiresApproval: isWriteToolSlug(slug),
        inputParameters:
          t?.input_parameters && typeof t.input_parameters === 'object'
            ? t.input_parameters
            : t?.inputParameters && typeof t.inputParameters === 'object'
            ? t.inputParameters
            : undefined,
      };
    })
    .filter((t) => Boolean(t.slug));

  return { ok: true, tools };
}

/**
 * Execute a real Composio tool via `POST /api/v3/tools/execute/{tool_slug}`.
 */
export async function executeV3Tool(params: {
  userId: string;
  toolSlug: string;
  args: Record<string, unknown>;
  connectedAccountId?: string;
}): Promise<{
  ok: boolean;
  toolSlug: string;
  data?: unknown;
  error?: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const normalizedSlug = params.toolSlug.trim().toUpperCase();
  if (!isValidComposioToolSlug(normalizedSlug)) {
    return {
      ok: false,
      toolSlug: normalizedSlug,
      error: 'Invalid Composio tool slug format.',
      latencyMs: 0,
    };
  }

  const body: Record<string, unknown> = {
    user_id: params.userId,
    arguments: params.args || {},
  };
  if (params.connectedAccountId) {
    body.connected_account_id = params.connectedAccountId;
  }

  const out = await fetchComposioV3(`/tools/execute/${encodeURIComponent(normalizedSlug)}`, {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: 15_000,
  });

  const latencyMs = Date.now() - startedAt;
  if (!out.ok) {
    return {
      ok: false,
      toolSlug: normalizedSlug,
      error:
        out.data?.message ||
        out.data?.error ||
        `Composio returned HTTP ${out.status} while executing ${normalizedSlug}.`,
      latencyMs,
    };
  }

  const successful = out.data?.successful !== false;
  return {
    ok: successful,
    toolSlug: normalizedSlug,
    data: out.data?.data ?? out.data,
    error: successful
      ? undefined
      : String(out.data?.error || 'Tool call reported unsuccessful status.'),
    latencyMs,
  };
}
