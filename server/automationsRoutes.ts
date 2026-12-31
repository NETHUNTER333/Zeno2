import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { callAgentLlm } from './agentFramework';
import {
  callComposioMcpTool,
  DEFAULT_COMPOSIO_MCP_URL,
  listComposioMcpTools,
} from './agentSkillsAndMcp';
import {
  createV3ConnectLink,
  executeV3Tool,
  getComposioKeyMode,
  getComposioServerApiKey,
  isComposioConsumerKey,
  isValidComposioToolSlug,
  isWriteToolSlug,
  listV3Tools,
} from './composioClient';

const COMPOSIO_API_BASE_V3 = 'https://backend.composio.dev/api/v3';
const COMPOSIO_API_BASE_V2 = 'https://backend.composio.dev/api/v2';

export type ConnectorCategory = 'productivity' | 'crm' | 'dev' | 'communication' | 'study';

export interface ConnectorCatalogItem {
  slug: string;
  composioToolkit: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  authMode: 'composio' | 'google_workspace';
  sampleActions: string[];
  popular?: boolean;
}

export interface AutomationTemplate {
  id: string;
  title: string;
  category: 'study' | 'work' | 'crm' | 'daily';
  triggerLabel: string;
  connectors: string[];
  prompt: string;
  requiresApproval: boolean;
}

export const CONNECTOR_CATALOG: ConnectorCatalogItem[] = [
  // Productivity & Google Workspace
  {
    slug: 'gmail',
    composioToolkit: 'gmail',
    name: 'Gmail',
    category: 'productivity',
    description: 'Search threads, summarize unread mail, and draft replies.',
    authMode: 'composio',
    sampleActions: ['Fetch recent emails', 'Search inbox', 'Create draft'],
    popular: true,
  },
  {
    slug: 'googlecalendar',
    composioToolkit: 'googlecalendar',
    name: 'Google Calendar',
    category: 'productivity',
    description: 'Inspect upcoming events and schedule focused study blocks.',
    authMode: 'composio',
    sampleActions: ['List upcoming events', 'Find free slots', 'Create event'],
    popular: true,
  },
  {
    slug: 'googledrive',
    composioToolkit: 'googledrive',
    name: 'Google Drive',
    category: 'productivity',
    description: 'Search PDFs, lecture notes, and save clean Markdown exports.',
    authMode: 'composio',
    sampleActions: ['Search files', 'Read document', 'Upload study notes'],
    popular: true,
  },
  {
    slug: 'googletasks',
    composioToolkit: 'googletasks',
    name: 'Google Tasks',
    category: 'study',
    description: 'Turn missed mock-test topics into prioritized daily tasks.',
    authMode: 'composio',
    sampleActions: ['List task lists', 'Add due review task', 'Mark complete'],
    popular: true,
  },
  {
    slug: 'googlesheets',
    composioToolkit: 'googlesheets',
    name: 'Google Sheets',
    category: 'productivity',
    description: 'Log mock scores, study hours, or structured tables.',
    authMode: 'composio',
    sampleActions: ['Read rows', 'Append score row', 'Create tracker'],
  },
  {
    slug: 'googledocs',
    composioToolkit: 'googledocs',
    name: 'Google Docs',
    category: 'study',
    description: 'Export scanned notes and research briefs into formatted docs.',
    authMode: 'composio',
    sampleActions: ['Read doc', 'Create study guide'],
  },
  {
    slug: 'notion',
    composioToolkit: 'notion',
    name: 'Notion',
    category: 'study',
    description: 'Sync study notes, mock reviews, and exam syllabi to Notion databases.',
    authMode: 'composio',
    sampleActions: ['Search pages', 'Create study page', 'Append summary'],
    popular: true,
  },
  // CRM & Business ("the force" = Salesforce + HubSpot + Jira)
  {
    slug: 'salesforce',
    composioToolkit: 'salesforce',
    name: 'Salesforce',
    category: 'crm',
    description: 'Query accounts, leads, opportunities, and draft pipeline follow-ups.',
    authMode: 'composio',
    sampleActions: ['Search leads', 'Inspect opportunity', 'Log activity note'],
    popular: true,
  },
  {
    slug: 'hubspot',
    composioToolkit: 'hubspot',
    name: 'HubSpot',
    category: 'crm',
    description: 'Look up contacts, deals, and summarize recent CRM notes.',
    authMode: 'composio',
    sampleActions: ['Find contacts', 'List open deals', 'Draft follow-up'],
  },
  {
    slug: 'airtable',
    composioToolkit: 'airtable',
    name: 'Airtable',
    category: 'crm',
    description: 'Read bases, update trackers, and sync structured records.',
    authMode: 'composio',
    sampleActions: ['List records', 'Create record', 'Update status'],
  },
  // Dev & Issue Tracking
  {
    slug: 'github',
    composioToolkit: 'github',
    name: 'GitHub',
    category: 'dev',
    description: 'List issues, summarize pull requests, and inspect repositories.',
    authMode: 'composio',
    sampleActions: ['List issues', 'Search repos', 'Summarize PR'],
    popular: true,
  },
  {
    slug: 'linear',
    composioToolkit: 'linear',
    name: 'Linear',
    category: 'dev',
    description: 'Browse sprint issues, triage blockers, and draft issue specs.',
    authMode: 'composio',
    sampleActions: ['List issues', 'Filter by cycle', 'Create issue'],
    popular: true,
  },
  {
    slug: 'jira',
    composioToolkit: 'jira',
    name: 'Jira',
    category: 'dev',
    description: 'Check tickets, summarize sprint progress, and create tasks.',
    authMode: 'composio',
    sampleActions: ['Search tickets', 'Read issue', 'Add comment'],
  },
  // Communication
  {
    slug: 'slack',
    composioToolkit: 'slack',
    name: 'Slack',
    category: 'communication',
    description: 'List channels, catch up on threads, and draft updates.',
    authMode: 'composio',
    sampleActions: ['List channels', 'Read recent messages', 'Draft post'],
    popular: true,
  },
  {
    slug: 'discord',
    composioToolkit: 'discord',
    name: 'Discord',
    category: 'communication',
    description: 'Check study group messages and post revision reminders.',
    authMode: 'composio',
    sampleActions: ['List channels', 'Fetch messages', 'Send reminder'],
  },
  {
    slug: 'twitter',
    composioToolkit: 'twitter',
    name: 'X (Twitter)',
    category: 'communication',
    description: 'Search threads, monitor lists, and draft research summaries.',
    authMode: 'composio',
    sampleActions: ['Search posts', 'Read timeline', 'Draft thread'],
  },
  {
    slug: 'youtube',
    composioToolkit: 'youtube',
    name: 'YouTube',
    category: 'study',
    description: 'Pull playlist lectures and video notes straight into Study Space.',
    authMode: 'composio',
    sampleActions: ['Search lectures', 'List playlist items'],
  },
];

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'tpl-morning-exam-brief',
    title: 'Morning study & inbox brief',
    category: 'daily',
    triggerLabel: 'On demand / Daily',
    connectors: ['gmail', 'googlecalendar', 'googletasks'],
    prompt: 'Summarize today’s calendar events, urgent unread emails, and top 3 priority tasks so I can plan a focused study session.',
    requiresApproval: false,
  },
  {
    id: 'tpl-mock-weak-to-tasks',
    title: 'Sync weak mock topics to Tasks',
    category: 'study',
    triggerLabel: 'After mock test',
    connectors: ['googletasks', 'notion'],
    prompt: 'Create a short prioritized revision checklist from my weak mock-test topics and prepare tasks I can add to Google Tasks or Notion.',
    requiresApproval: true,
  },
  {
    id: 'tpl-fsrs-calendar-block',
    title: 'Schedule FSRS review block',
    category: 'study',
    triggerLabel: 'Weekly',
    connectors: ['googlecalendar'],
    prompt: 'Check my open calendar slots over the next 2 days and propose a focused 45-minute spaced-repetition review block.',
    requiresApproval: true,
  },
  {
    id: 'tpl-salesforce-pipeline-digest',
    title: 'Salesforce pipeline digest',
    category: 'crm',
    triggerLabel: 'On demand / Weekly',
    connectors: ['salesforce', 'slack'],
    prompt: 'Pull open Salesforce opportunities and summarize deals needing follow-up this week into a concise Slack-ready briefing.',
    requiresApproval: false,
  },
  {
    id: 'tpl-github-linear-standup',
    title: 'GitHub & Linear standup',
    category: 'work',
    triggerLabel: 'Daily',
    connectors: ['github', 'linear', 'slack'],
    prompt: 'Summarize my open GitHub PRs and active Linear issues into a crisp 5-line standup update.',
    requiresApproval: false,
  },
  {
    id: 'tpl-notes-to-drive',
    title: 'Archive scanned notes to Drive',
    category: 'study',
    triggerLabel: 'After scan',
    connectors: ['googledrive', 'notion'],
    prompt: 'Format my scanned notes into a clean Markdown study sheet ready to save in Google Drive or Notion.',
    requiresApproval: true,
  },
];

const CONNECTOR_SLUG_SET = new Set(CONNECTOR_CATALOG.map((c) => c.slug));

const CONNECT_SCHEMA = z.object({
  callbackUrl: z.string().url().max(600).optional(),
  entityId: z.string().trim().min(2).max(160).optional(),
});

const RUN_AUTOMATION_SCHEMA = z.object({
  ruleId: z.string().trim().max(128).optional(),
  title: z.string().trim().min(2).max(140),
  prompt: z.string().trim().min(4).max(2000),
  connectors: z.array(z.string().trim().toLowerCase().max(48)).max(6).default([]),
  requiresApproval: z.boolean().optional().default(false),
  approved: z.boolean().optional().default(false),
});

const EXECUTE_TOOL_SCHEMA = z.object({
  toolSlug: z.string().trim().min(3).max(96),
  arguments: z.record(z.string(), z.unknown()).optional().default({}),
  approved: z.boolean().optional().default(false),
});

function getComposioApiKey(): string {
  return getComposioServerApiKey();
}

function getSafeEntityId(req: Request, bodyEntityId?: string): string {
  const fromAuth = req.auth?.email || req.auth?.uid;
  if (fromAuth) return fromAuth.trim().toLowerCase().slice(0, 140);
  if (bodyEntityId && bodyEntityId.trim()) return bodyEntityId.trim().toLowerCase().slice(0, 140);
  return 'default-user';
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

export function isAllowedConnectorSlug(slug: string): boolean {
  return CONNECTOR_SLUG_SET.has(slug.trim().toLowerCase());
}

export function isWriteActionPrompt(prompt: string): boolean {
  return /\b(send|reply|post|tweet|publish|delete|remove|drop|create|add|schedule|book|update|archive|log|write)\b/i.test(
    prompt
  );
}

async function fetchComposioJson(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const apiKey = getComposioApiKey();
  if (!apiKey) return { ok: false, status: 0, data: { error: 'COMPOSIO_API_KEY not configured' } };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 9000);
  try {
    const res = await fetch(url, {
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
      data: { error: err?.name === 'AbortError' ? 'Composio request timed out.' : 'Could not reach Composio.' },
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function listConnectedAccountsFromComposio(entityId: string): Promise<{
  reachable: boolean;
  connectedBySlug: Map<string, { accountId: string; status: string }>;
}> {
  const connectedBySlug = new Map<string, { accountId: string; status: string }>();
  if (!getComposioApiKey()) return { reachable: false, connectedBySlug };

  // Try v3 connected_accounts first
  const v3Url = `${COMPOSIO_API_BASE_V3}/connected_accounts?user_ids=${encodeURIComponent(entityId)}&limit=100`;
  const v3 = await fetchComposioJson(v3Url, { method: 'GET', timeoutMs: 7000 });
  if (v3.ok) {
    const items: any[] = Array.isArray(v3.data?.items)
      ? v3.data.items
      : Array.isArray(v3.data)
      ? v3.data
      : [];
    for (const item of items) {
      const slug = String(item?.toolkit?.slug || item?.appName || item?.appUniqueId || '')
        .toLowerCase()
        .trim();
      const status = String(item?.status || 'UNKNOWN').toUpperCase();
      if (slug && (status === 'ACTIVE' || status === 'INITIATED' || status === 'CONNECTED')) {
        connectedBySlug.set(slug, {
          accountId: String(item?.id || item?.nanoid || ''),
          status: status === 'INITIATED' ? 'pending' : 'connected',
        });
      }
    }
    return { reachable: true, connectedBySlug };
  }

  // Fallback to v2 connectedAccounts endpoint
  const v2Url = `${COMPOSIO_API_BASE_V2}/connectedAccounts?entityId=${encodeURIComponent(entityId)}&pageSize=100`;
  const v2 = await fetchComposioJson(v2Url, { method: 'GET', timeoutMs: 7000 });
  if (v2.ok) {
    const items: any[] = Array.isArray(v2.data?.items) ? v2.data.items : [];
    for (const item of items) {
      const slug = String(item?.appName || item?.appUniqueId || '').toLowerCase().trim();
      const status = String(item?.status || '').toUpperCase();
      if (slug && (status === 'ACTIVE' || status === 'INITIATED')) {
        connectedBySlug.set(slug, {
          accountId: String(item?.id || ''),
          status: status === 'INITIATED' ? 'pending' : 'connected',
        });
      }
    }
    return { reachable: true, connectedBySlug };
  }

  return { reachable: false, connectedBySlug };
}

const mcpConnectionCache = new Map<string, Map<string, { accountId: string; status: string }>>();

function parseMcpToolPayload(result: unknown): any {
  if (!result) return null;
  if (typeof result === 'string') {
    try {
      return JSON.parse(result);
    } catch {
      return { text: result };
    }
  }
  if (typeof result === 'object') {
    const r = result as any;
    if (Array.isArray(r.content)) {
      for (const part of r.content) {
        if (typeof part?.text === 'string') {
          try {
            return JSON.parse(part.text);
          } catch {
            // keep looking
          }
        }
      }
      const joined = r.content.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim();
      if (joined) return { text: joined };
    }
    return r;
  }
  return result;
}

function findFirstHttpsRedirect(obj: unknown, depth = 0): string | undefined {
  if (!obj || depth > 6) return undefined;
  if (typeof obj === 'string') {
    const m = obj.match(/https:\/\/[^\s"'<>)\]]+/);
    if (m && isSafeHttpsUrl(m[0])) return m[0];
    return undefined;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = findFirstHttpsRedirect(item, depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  if (typeof obj === 'object') {
    const rec = obj as Record<string, unknown>;
    for (const key of ['redirect_url', 'redirectUrl', 'auth_url', 'authUrl', 'connect_url', 'url', 'link']) {
      const val = rec[key];
      if (typeof val === 'string' && isSafeHttpsUrl(val)) return val;
    }
    for (const val of Object.values(rec)) {
      const hit = findFirstHttpsRedirect(val, depth + 1);
      if (hit) return hit;
    }
  }
  return undefined;
}

function extractMcpStatuses(payload: any, fallbackToolkit?: string): Map<string, { accountId: string; status: string }> {
  const map = new Map<string, { accountId: string; status: string }>();
  const scan = (node: any, depth = 0) => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((n) => scan(n, depth + 1));
      return;
    }
    if (typeof node === 'object') {
      const tk = String(node.toolkit || node.toolkit_slug || node.app || node.slug || fallbackToolkit || '').toLowerCase().trim();
      const rawStatus = String(node.status || node.connection_status || '').toUpperCase();
      if (tk && (rawStatus === 'ACTIVE' || rawStatus === 'CONNECTED' || rawStatus === 'SUCCESS')) {
        map.set(tk, { accountId: String(node.connected_account_id || node.id || 'mcp'), status: 'connected' });
      } else if (tk && (rawStatus === 'INITIATED' || rawStatus === 'PENDING')) {
        if (!map.has(tk)) {
          map.set(tk, { accountId: String(node.connected_account_id || node.id || ''), status: 'pending' });
        }
      }
      if (node.results && typeof node.results === 'object') {
        for (const [k, v] of Object.entries(node.results)) {
          scan({ ...(typeof v === 'object' && v ? v : {}), toolkit: k }, depth + 1);
        }
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object') scan(v, depth + 1);
      }
    }
  };
  scan(payload);
  return map;
}

export function registerAutomationsRoutes(app: Express): void {
  // 1. Curated Connectors, Add-ons & Live Composio Connection Status (keys stay strictly server-side)
  app.get('/api/automations/apps', async (req: Request, res: Response) => {
    const apiKey = getComposioApiKey();
    const configured = Boolean(apiKey);
    const consumerKeyMode = configured && isComposioConsumerKey(apiKey);
    const entityId = getSafeEntityId(req);

    let reachable = false;
    let connectedBySlug = new Map<string, { accountId: string; status: string }>();

    if (configured && consumerKeyMode) {
      const mcpProbe = await listComposioMcpTools({
        mcpUrl: process.env.COMPOSIO_MCP_URL?.trim() || DEFAULT_COMPOSIO_MCP_URL,
        apiKey,
      });
      reachable = mcpProbe.connected;
      const cached = mcpConnectionCache.get(entityId);
      if (cached) {
        connectedBySlug = new Map(cached);
      }
    } else if (configured) {
      const live = await listConnectedAccountsFromComposio(entityId);
      reachable = live.reachable;
      connectedBySlug = live.connectedBySlug;
    }

    const apps = CONNECTOR_CATALOG.map((item) => {
      const hit = connectedBySlug.get(item.composioToolkit);
      return {
        ...item,
        status: hit ? hit.status : 'disconnected',
        connectedAccountId: hit?.accountId || undefined,
      };
    });

    return res.json({
      ok: true,
      configured,
      composioMode: !configured ? 'unconfigured' : consumerKeyMode ? 'mcp_consumer' : 'rest_project',
      composioReachable: reachable,
      accountHint: req.auth?.email || null,
      apps,
      templates: AUTOMATION_TEMPLATES,
      checkedAt: Date.now(),
    });
  });

  // 2. Initiate Backend-Managed Composio OAuth Connection Link
  app.post('/api/automations/apps/:slug/connect', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!isAllowedConnectorSlug(slug)) {
      return res.status(400).json({ ok: false, error: 'Unsupported connector app.' });
    }
    const parsed = CONNECT_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid connection request.' });
    }

    const apiKey = getComposioApiKey();
    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        requiresSecret: true,
        error: 'Add COMPOSIO_API_KEY in Settings → Secrets to connect apps securely on the server.',
      });
    }

    const appMeta = CONNECTOR_CATALOG.find((c) => c.slug === slug)!;
    const entityId = getSafeEntityId(req, parsed.data.entityId);

    if (isComposioConsumerKey(apiKey)) {
      const mcpUrl = process.env.COMPOSIO_MCP_URL?.trim() || DEFAULT_COMPOSIO_MCP_URL;
      const mcpRes = await callComposioMcpTool(
        'COMPOSIO_MANAGE_CONNECTIONS',
        { toolkits: [appMeta.composioToolkit] },
        { mcpUrl, apiKey }
      );
      const parsedPayload = parseMcpToolPayload(mcpRes.result);
      const redirectUrl = findFirstHttpsRedirect(parsedPayload) || findFirstHttpsRedirect(mcpRes.result);
      const statuses = extractMcpStatuses(parsedPayload, appMeta.composioToolkit);
      const hit = statuses.get(appMeta.composioToolkit);

      if (hit) {
        const entityCache = mcpConnectionCache.get(entityId) || new Map();
        entityCache.set(appMeta.composioToolkit, hit);
        mcpConnectionCache.set(entityId, entityCache);
      }

      if (redirectUrl) {
        const entityCache = mcpConnectionCache.get(entityId) || new Map();
        entityCache.set(appMeta.composioToolkit, { accountId: hit?.accountId || '', status: 'pending' });
        mcpConnectionCache.set(entityId, entityCache);
        return res.json({
          ok: true,
          slug,
          redirectUrl,
          connectionId: hit?.accountId || undefined,
          status: 'pending',
          via: 'mcp_consumer',
        });
      }

      if (hit?.status === 'connected') {
        return res.json({
          ok: true,
          slug,
          connectionId: hit.accountId || undefined,
          status: 'connected',
          via: 'mcp_consumer',
          message: `${appMeta.name} is already connected in Composio.`,
        });
      }

      if (mcpRes.ok) {
        return res.status(502).json({
          ok: false,
          composioMode: 'mcp_consumer',
          error:
            (typeof parsedPayload?.error === 'string' && parsedPayload.error) ||
            (typeof parsedPayload?.message === 'string' && parsedPayload.message) ||
            (typeof parsedPayload?.text === 'string' && parsedPayload.text.slice(0, 260)) ||
            `Composio MCP did not return an OAuth link for ${appMeta.name}. Enable ${appMeta.name} in your Composio dashboard.`,
          raw: parsedPayload,
        });
      }

      return res.status(502).json({
        ok: false,
        composioMode: 'mcp_consumer',
        error: mcpRes.error || `Could not reach Composio MCP to connect ${appMeta.name}.`,
      });
    }
    const safeCallback =
      parsed.data.callbackUrl && isSafeHttpsUrl(parsed.data.callbackUrl)
        ? parsed.data.callbackUrl
        : undefined;

    // Primary path: Composio v3 Connect Link (auto-creates managed auth config if missing)
    const v3Link = await createV3ConnectLink(entityId, appMeta.composioToolkit, safeCallback);
    if (v3Link.ok && v3Link.redirectUrl) {
      return res.json({
        ok: true,
        slug,
        redirectUrl: v3Link.redirectUrl,
        connectionId: v3Link.connectionId,
        status: 'pending',
        via: 'v3_link',
      });
    }

    // Attempt v3 auth config lookup + link creation
    const configsRes = await fetchComposioJson(
      `${COMPOSIO_API_BASE_V3}/auth_configs?toolkit_slug=${encodeURIComponent(appMeta.composioToolkit)}&limit=5`,
      { method: 'GET' }
    );
    const authConfigId = configsRes.ok && Array.isArray(configsRes.data?.items)
      ? configsRes.data.items[0]?.id
      : undefined;

    if (authConfigId) {
      const linkRes = await fetchComposioJson(`${COMPOSIO_API_BASE_V3}/connected_accounts`, {
        method: 'POST',
        body: JSON.stringify({
          auth_config: { id: authConfigId },
          connection: {
            user_id: entityId,
            ...(safeCallback ? { redirect_url: safeCallback } : {}),
          },
        }),
      });
      const redirectUrl = linkRes.data?.redirect_url || linkRes.data?.redirectUrl;
      if (linkRes.ok && isSafeHttpsUrl(redirectUrl)) {
        return res.json({
          ok: true,
          slug,
          redirectUrl,
          connectionId: linkRes.data?.id || undefined,
          status: 'pending',
        });
      }
    }

    // Fallback to v2 connectedAccounts initiate flow
    const v2Res = await fetchComposioJson(`${COMPOSIO_API_BASE_V2}/connectedAccounts`, {
      method: 'POST',
      body: JSON.stringify({
        integrationId: appMeta.composioToolkit,
        appName: appMeta.composioToolkit,
        entityId,
        ...(safeCallback ? { redirectUri: safeCallback } : {}),
      }),
    });
    const v2Redirect = v2Res.data?.redirectUrl || v2Res.data?.redirect_url;
    if (v2Res.ok && isSafeHttpsUrl(v2Redirect)) {
      return res.json({
        ok: true,
        slug,
        redirectUrl: v2Redirect,
        connectionId: v2Res.data?.connectedAccountId || v2Res.data?.id || undefined,
        status: 'pending',
      });
    }

    return res.status(502).json({
      ok: false,
      error: `Could not start ${appMeta.name} OAuth in Composio yet. Enable the ${appMeta.name} auth config inside your Composio dashboard first.`,
    });
  });

  // 3. Disconnect Connected Account via Backend Composio
  app.delete('/api/automations/apps/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!isAllowedConnectorSlug(slug)) {
      return res.status(400).json({ ok: false, error: 'Unsupported connector app.' });
    }
    if (!getComposioApiKey()) {
      return res.status(503).json({
        ok: false,
        error: 'Add COMPOSIO_API_KEY in Settings → Secrets to manage connected accounts.',
      });
    }

    const entityId = getSafeEntityId(req);
    const live = await listConnectedAccountsFromComposio(entityId);
    const existing = live.connectedBySlug.get(slug);
    if (!existing?.accountId) {
      return res.json({ ok: true, slug, status: 'disconnected' });
    }

    const delV3 = await fetchComposioJson(
      `${COMPOSIO_API_BASE_V3}/connected_accounts/${encodeURIComponent(existing.accountId)}`,
      { method: 'DELETE' }
    );
    if (!delV3.ok) {
      await fetchComposioJson(
        `${COMPOSIO_API_BASE_V2}/connectedAccounts/${encodeURIComponent(existing.accountId)}`,
        { method: 'DELETE' }
      );
    }

    return res.json({ ok: true, slug, status: 'disconnected' });
  });

  // 3b. Browse real Composio v3 tools (supports toolkit filter & text search)
  app.get('/api/automations/tools', async (req: Request, res: Response) => {
    const toolkit = typeof req.query.toolkit === 'string' ? req.query.toolkit.trim().toLowerCase() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limitRaw = Number(req.query.limit || 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.round(limitRaw), 1), 40) : 20;

    const mode = getComposioKeyMode();
    if (mode === 'unconfigured') {
      return res.json({
        ok: true,
        configured: false,
        composioMode: mode,
        tools: [],
        message: 'Add a project COMPOSIO_API_KEY (ak_...) in Settings → Secrets to browse and run real Composio tools.',
      });
    }
    if (mode === 'mcp_consumer') {
      const mcpUrl = process.env.COMPOSIO_MCP_URL?.trim() || DEFAULT_COMPOSIO_MCP_URL;
      const apiKey = getComposioApiKey();
      const useCase = [toolkit && toolkit !== 'all' ? toolkit : '', search].filter(Boolean).join(' ').trim();

      if (useCase) {
        const searchRes = await callComposioMcpTool(
          'COMPOSIO_SEARCH_TOOLS',
          { queries: [{ use_case: useCase }] },
          { mcpUrl, apiKey }
        );
        const payload = parseMcpToolPayload(searchRes.result);
        const discovered: Array<{ slug: string; name: string; toolkit: string; description: string; requiresApproval: boolean }> = [];
        const seen = new Set<string>();
        const walkTools = (node: any, depth = 0) => {
          if (!node || depth > 7 || discovered.length >= limit) return;
          if (Array.isArray(node)) {
            node.forEach((item) => walkTools(item, depth + 1));
            return;
          }
          if (typeof node === 'object') {
            const slug = String(node.tool_slug || node.slug || node.name || '').toUpperCase();
            if (isValidComposioToolSlug(slug) && slug.includes('_') && !seen.has(slug)) {
              seen.add(slug);
              discovered.push({
                slug,
                name: String(node.name || slug),
                toolkit: String(node.toolkit || toolkit || 'mcp').toLowerCase(),
                description: String(node.description || '').slice(0, 260),
                requiresApproval: isWriteToolSlug(slug),
              });
            }
            for (const v of Object.values(node)) {
              if (v && typeof v === 'object') walkTools(v, depth + 1);
            }
          }
        };
        walkTools(payload);
        if (discovered.length > 0) {
          return res.json({
            ok: true,
            configured: true,
            composioMode: mode,
            tools: discovered.slice(0, limit),
          });
        }
      }

      const mcp = await listComposioMcpTools({ mcpUrl, apiKey });
      return res.json({
        ok: true,
        configured: true,
        composioMode: mode,
        tools: mcp.tools.map((t) => ({
          slug: String(t.name || '').toUpperCase(),
          name: String(t.name || ''),
          toolkit: toolkit || 'mcp',
          description: String(t.description || '').slice(0, 260),
          requiresApproval: isWriteToolSlug(String(t.name || '')),
        })),
        message: mcp.statusMessage,
      });
    }

    const out = await listV3Tools({ toolkit: toolkit || undefined, search: search || undefined, limit });
    return res.status(out.ok ? 200 : 502).json({
      ok: out.ok,
      configured: true,
      composioMode: mode,
      tools: out.tools,
      error: out.error,
    });
  });

  // 3c. Execute a real Composio v3 tool call (approval-gated for write tools)
  app.post('/api/automations/tools/execute', async (req: Request, res: Response) => {
    const parsed = EXECUTE_TOOL_SCHEMA.safeParse(req.body || {});
    if (!parsed.success || !isValidComposioToolSlug(parsed.data.toolSlug)) {
      return res.status(400).json({
        ok: false,
        error: 'Provide a valid Composio tool slug (e.g. HACKERNEWS_GET_UPDATES).',
      });
    }

    const toolSlug = parsed.data.toolSlug.trim().toUpperCase();
    const needsApproval = isWriteToolSlug(toolSlug);
    if (needsApproval && !parsed.data.approved) {
      return res.status(409).json({
        ok: false,
        requiresApproval: true,
        toolSlug,
        error: `${toolSlug} may modify external data. Please confirm before executing.`,
      });
    }

    const mode = getComposioKeyMode();
    if (mode === 'unconfigured') {
      return res.status(503).json({
        ok: false,
        requiresSecret: true,
        error: 'Add COMPOSIO_API_KEY (ak_...) in Settings → Secrets to run real Composio tools.',
      });
    }
    if (mode === 'mcp_consumer') {
      const mcpUrl = process.env.COMPOSIO_MCP_URL?.trim() || DEFAULT_COMPOSIO_MCP_URL;
      const apiKey = getComposioApiKey();
      const mcpExec = toolSlug.startsWith('COMPOSIO_')
        ? await callComposioMcpTool(toolSlug, parsed.data.arguments || {}, { mcpUrl, apiKey })
        : await callComposioMcpTool(
            'COMPOSIO_MULTI_EXECUTE_TOOL',
            {
              tools: [
                {
                  tool_slug: toolSlug,
                  arguments: parsed.data.arguments || {},
                },
              ],
            },
            { mcpUrl, apiKey }
          );
      const parsedPayload = parseMcpToolPayload(mcpExec.result) as any;
      const innerFirstErr =
        parsedPayload?.data?.results?.[0]?.error ||
        parsedPayload?.error ||
        mcpExec.error;
      const toolOk = mcpExec.ok && parsedPayload?.successful !== false;
      return res.status(toolOk ? 200 : 400).json({
        ok: toolOk,
        toolSlug,
        latencyMs: mcpExec.latencyMs,
        data: parsedPayload,
        error: toolOk ? undefined : String(innerFirstErr || `Tool ${toolSlug} failed.`),
        via: 'mcp_consumer',
      });
    }

    const entityId = getSafeEntityId(req);
    const result = await executeV3Tool({
      userId: entityId,
      toolSlug,
      args: parsed.data.arguments || {},
    });
    return res.status(result.ok ? 200 : 502).json(result);
  });

  // 4. Execute Automation Rule (with explicit approval gate for write actions)
  app.post('/api/automations/run', async (req: Request, res: Response) => {
    const parsed = RUN_AUTOMATION_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid automation request.' });
    }

    const { title, prompt, connectors, requiresApproval, approved } = parsed.data;
    const validConnectors = connectors.filter((c) => isAllowedConnectorSlug(c));
    const needsConfirm = requiresApproval || isWriteActionPrompt(prompt);

    if (needsConfirm && !approved) {
      return res.status(409).json({
        ok: false,
        requiresApproval: true,
        connectors: validConnectors,
        error: 'This automation can modify external apps. Please confirm before running.',
      });
    }

    const apiKey = getComposioApiKey();
    const configured = Boolean(apiKey);
    const consumerKeyMode = configured && isComposioConsumerKey(apiKey);
    const entityId = getSafeEntityId(req);

    let mcpToolCount = 0;
    let activeApps: string[] = [];
    let missingApps: string[] = validConnectors;

    if (configured && consumerKeyMode) {
      const mcpProbe = await listComposioMcpTools({
        mcpUrl: process.env.COMPOSIO_MCP_URL?.trim() || DEFAULT_COMPOSIO_MCP_URL,
        apiKey,
      });
      if (mcpProbe.connected) {
        mcpToolCount = mcpProbe.tools.length;
        activeApps = validConnectors;
        missingApps = [];
      }
    } else if (configured) {
      const live = await listConnectedAccountsFromComposio(entityId);
      activeApps = validConnectors.filter((c) => live.connectedBySlug.has(c));
      missingApps = validConnectors.filter((c) => !live.connectedBySlug.has(c));
    }

    try {
      const llmRes = await callAgentLlm({
        preferredProvider: 'flm/auto',
        timeoutMs: 14000,
        systemPrompt: [
          'You are the backend Automations & Connectors runner.',
          'Produce a crisp, practical execution brief in clean Markdown (max 6 short bullets or numbered steps).',
          'NEVER fabricate private emails, Salesforce records, or calendar events you did not receive.',
          'If any requested connector is not yet connected, clearly list what is ready to execute and which app needs one-click authorization in the Connectors tab.',
        ].join('\n'),
        prompt: [
          `Automation: ${title}`,
          `Requested connectors: ${validConnectors.join(', ') || 'none'}`,
          `Authorized in backend: ${activeApps.join(', ') || 'none yet'}`,
          `Not yet connected: ${missingApps.join(', ') || 'none'}`,
          `Composio configured: ${
            !configured
              ? 'no (COMPOSIO_API_KEY unset)'
              : consumerKeyMode
              ? `yes (ck_ consumer MCP mode, ${mcpToolCount} tools reachable)`
              : 'yes (project REST mode)'
          }`,
          `Task: ${prompt}`,
        ].join('\n'),
      });

      const summary =
        llmRes?.text?.trim() ||
        `Prepared "${title}" (${validConnectors.join(', ') || 'general'}). Connect missing apps in the Connectors tab to run live actions.`;

      return res.json({
        ok: true,
        title,
        status: missingApps.length === 0 && configured ? 'completed' : 'needs_connection',
        connectedUsed: activeApps,
        missingApps,
        summary,
        ranAt: Date.now(),
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: err?.message || 'Automation runner failed. Please try again.',
      });
    }
  });
}
