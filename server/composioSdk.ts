import { Composio } from '@composio/core';

let cachedClient: Composio | null = null;
let cachedKey = '';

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

export function getComposioSdkClient(): Composio | null {
  const apiKey = getComposioServerApiKey();
  if (!apiKey || isComposioConsumerKey(apiKey)) {
    return null;
  }
  if (cachedClient && cachedKey === apiKey) {
    return cachedClient;
  }
  cachedClient = new Composio({ apiKey });
  cachedKey = apiKey;
  return cachedClient;
}

export interface SdkConnectedAccountSummary {
  accountId: string;
  status: 'connected' | 'pending';
}

export async function listSdkConnectedAccounts(userId: string): Promise<{
  reachable: boolean;
  connectedBySlug: Map<string, SdkConnectedAccountSummary>;
  error?: string;
}> {
  const connectedBySlug = new Map<string, SdkConnectedAccountSummary>();
  const client = getComposioSdkClient();
  if (!client) {
    return { reachable: false, connectedBySlug, error: 'Project COMPOSIO_API_KEY not configured.' };
  }

  try {
    const res: any = await client.connectedAccounts.list({
      userIds: [userId],
      limit: 100,
    });
    const items: any[] = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
    for (const item of items) {
      const slug = String(item?.toolkit?.slug || item?.appName || item?.appUniqueId || '')
        .toLowerCase()
        .trim();
      const status = String(item?.status || '').toUpperCase();
      if (slug && (status === 'ACTIVE' || status === 'INITIATED' || status === 'CONNECTED')) {
        connectedBySlug.set(slug, {
          accountId: String(item?.id || item?.nanoid || ''),
          status: status === 'INITIATED' ? 'pending' : 'connected',
        });
      }
    }
    return { reachable: true, connectedBySlug };
  } catch (err: any) {
    return {
      reachable: false,
      connectedBySlug,
      error: err?.message || 'Could not reach Composio connected accounts.',
    };
  }
}

export async function createSdkConnectLink(
  userId: string,
  toolkitSlug: string,
  callbackUrl?: string
): Promise<{
  ok: boolean;
  redirectUrl?: string;
  connectionId?: string;
  error?: string;
}> {
  const client = getComposioSdkClient();
  if (!client) {
    return { ok: false, error: 'Add a project COMPOSIO_API_KEY (ak_...) in Settings → Secrets first.' };
  }

  const safeCallback = callbackUrl && isSafeHttpsUrl(callbackUrl) ? callbackUrl : undefined;

  try {
    if (safeCallback) {
      try {
        const configs: any = await client.authConfigs.list({ toolkit: toolkitSlug, limit: 5 } as any);
        const items: any[] = Array.isArray(configs?.items) ? configs.items : [];
        const authConfigId = items[0]?.id;
        if (authConfigId) {
          const req: any = await client.connectedAccounts.link(userId, String(authConfigId), {
            callbackUrl: safeCallback,
          });
          const redirectUrl = req?.redirectUrl || req?.redirect_url;
          if (isSafeHttpsUrl(redirectUrl)) {
            return {
              ok: true,
              redirectUrl,
              connectionId: req?.id ? String(req.id) : undefined,
            };
          }
        }
      } catch {
        // Fall through to toolkits.authorize, which auto-creates an auth config if missing
      }
    }

    const req: any = await client.toolkits.authorize(userId, toolkitSlug);
    const redirectUrl = req?.redirectUrl || req?.redirect_url;
    if (isSafeHttpsUrl(redirectUrl)) {
      return {
        ok: true,
        redirectUrl,
        connectionId: req?.id ? String(req.id) : undefined,
      };
    }

    return {
      ok: false,
      error: `Composio did not return an OAuth redirect URL for ${toolkitSlug}. Check the toolkit in your Composio dashboard.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || `Could not start ${toolkitSlug} connection via Composio SDK.`,
    };
  }
}

export async function deleteSdkConnectedAccount(accountId: string): Promise<boolean> {
  const client = getComposioSdkClient();
  if (!client || !accountId) return false;
  try {
    await client.connectedAccounts.delete(accountId);
    return true;
  } catch {
    return false;
  }
}

export interface SdkToolSummary {
  slug: string;
  name: string;
  toolkit: string;
  description: string;
  requiresApproval: boolean;
  inputParameters?: Record<string, unknown>;
}

export async function listSdkTools(params: {
  toolkit?: string;
  search?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  tools: SdkToolSummary[];
  error?: string;
}> {
  const client = getComposioSdkClient();
  if (!client) {
    return {
      ok: false,
      tools: [],
      error: 'Add a project COMPOSIO_API_KEY (ak_...) in Settings → Secrets to browse Composio tools.',
    };
  }

  try {
    const query: Record<string, unknown> = {
      limit: Math.min(Math.max(params.limit || 20, 1), 40),
    };
    if (params.toolkit?.trim()) {
      query.toolkits = [params.toolkit.trim().toLowerCase()];
    }
    if (params.search?.trim()) {
      query.search = params.search.trim().slice(0, 120);
    }

    const raw: any = await client.tools.getRawComposioTools(query as any);
    const items: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    const tools: SdkToolSummary[] = items.map((t: any) => {
      const slug = String(t?.slug || t?.name || '').toUpperCase();
      return {
        slug,
        name: String(t?.name || slug),
        toolkit: String(t?.toolkit?.slug || t?.appName || params.toolkit || '').toLowerCase(),
        description: String(t?.description || '').slice(0, 260),
        requiresApproval: isWriteToolSlug(slug),
        inputParameters:
          t?.inputParameters && typeof t.inputParameters === 'object' ? t.inputParameters : undefined,
      };
    });
    return { ok: true, tools: tools.filter((t) => Boolean(t.slug)) };
  } catch (err: any) {
    return {
      ok: false,
      tools: [],
      error: err?.message || 'Could not fetch tools from Composio.',
    };
  }
}

export async function executeSdkTool(params: {
  userId: string;
  toolSlug: string;
  args: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  toolSlug: string;
  data?: unknown;
  error?: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const normalizedSlug = params.toolSlug.trim().toUpperCase();
  const client = getComposioSdkClient();
  if (!client) {
    return {
      ok: false,
      toolSlug: normalizedSlug,
      error: 'Add a project COMPOSIO_API_KEY (ak_...) in Settings → Secrets to execute Composio tools.',
      latencyMs: Date.now() - startedAt,
    };
  }

  try {
    const result: any = await client.tools.execute(
      normalizedSlug,
      {
        userId: params.userId,
        arguments: params.args || {},
        dangerouslySkipVersionCheck: true,
      },
      { signal: AbortSignal.timeout(15_000) }
    );
    const successful = result?.successful !== false;
    return {
      ok: successful,
      toolSlug: normalizedSlug,
      data: result?.data ?? result,
      error: successful ? undefined : String(result?.error || 'Tool call returned unsuccessful status.'),
      latencyMs: Date.now() - startedAt,
    };
  } catch (err: any) {
    return {
      ok: false,
      toolSlug: normalizedSlug,
      error: err?.message || `Failed to execute ${normalizedSlug}.`,
      latencyMs: Date.now() - startedAt,
    };
  }
}
