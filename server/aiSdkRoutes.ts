import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import {
  getAiSdkOrchestratorRegistry,
  resolvePendingToolApproval,
  runMultiAgentOrchestration,
  type OrchestrationMode,
} from './aiSdkOrchestrator';
import { getEffectiveServerUserPlan } from './billingEngine';
import { validateSafePublicUrl } from './config';
import {
  DAILY_AGENT_TOKEN_CAPS,
  getUserAgentUsage,
  type VaultItemInput,
} from './agentFramework';
import {
  CURATED_SKILL_CATALOG,
  DEFAULT_COMPOSIO_MCP_URL,
  DEFAULT_MINDCASE_MCP_URL,
  getFloviaConfig,
  getMindcaseApiSchema,
  installAgentSkill,
  isValidMindcaseApiId,
  listComposioMcpTools,
  listGmailMessages,
  listGoogleCalendarEvents,
  listGoogleTasks,
  loadInstalledAgentSkills,
  MINDCASE_API_BASE,
  queryFloviaWebData,
  readGoogleDriveFileContent,
  runMindcaseApi,
  searchGoogleDriveFiles,
  searchMindcaseApis,
  setAgentSkillEnabled,
} from './agentSkillsAndMcp';

const ORCHESTRATE_REQUEST_SCHEMA = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(6000),
  mode: z.enum(['auto', 'research', 'study', 'council', 'anatomy']).optional().default('auto'),
  stream: z.boolean().optional().default(true),
  selectedModel: z.string().max(160).optional(),
  activeSkillIds: z.array(z.string().max(80)).max(12).optional(),
  composioMcpUrl: z.string().url().max(300).optional(),
  composioApiKey: z.string().max(240).optional(),
  requireWriteApproval: z.boolean().optional().default(false),
  preferredLanguage: z.string().max(48).optional(),
  clientSessionId: z.string().max(96).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(40000),
      })
    )
    .max(12)
    .optional(),
  vaultItems: z.array(z.any()).max(40).optional(),
  agentMemory: z.array(z.string().max(240)).max(30).optional(),
});

const APPROVE_REQUEST_SCHEMA = z.object({
  approvalId: z.string().trim().min(4).max(120),
  signature: z.string().trim().min(16).max(200),
  approved: z.boolean(),
  clientSessionId: z.string().max(96).optional(),
});

const INSTALL_SKILL_SCHEMA = z.object({
  commandOrRepo: z.string().max(240).optional(),
  skillName: z.string().max(100).optional(),
  customMarkdown: z.string().max(12000).optional(),
});

const TOGGLE_SKILL_SCHEMA = z.object({
  skillId: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
});

const COMPOSIO_TEST_SCHEMA = z.object({
  mcpUrl: z.string().url().max(300).optional(),
  apiKey: z.string().max(240).optional(),
});

const FLOVIA_TEST_SCHEMA = z.object({
  query: z.string().trim().min(2).max(160).optional().default('latest AI agents updates'),
});

const MINDCASE_RUN_SCHEMA = z.object({
  apiId: z.string().trim().min(2).max(140),
  params: z.record(z.string(), z.unknown()).optional().default({}),
});

const WORKSPACE_PREVIEW_SCHEMA = z.object({
  service: z.enum(['calendar', 'gmail', 'tasks', 'drive']),
  query: z.string().max(160).optional(),
  maxResults: z.number().int().min(1).max(15).optional().default(10),
});

const DRIVE_FILE_DOWNLOAD_SCHEMA = z.object({
  fileId: z.string().trim().min(1, 'fileId is required').max(200),
  fileName: z.string().max(260).optional(),
  mimeType: z.string().max(160).optional(),
});

function extractWorkspaceToken(req: Request): string {
  const headerVal = req.headers['x-workspace-access-token'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  return '';
}

function extractComposioKey(req: Request, bodyKey?: string): string {
  if (bodyKey && bodyKey.trim()) return bodyKey.trim();
  const headerVal = req.headers['x-composio-key'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  return process.env.COMPOSIO_API_KEY?.trim() || process.env.COMPOSIO_CONSUMER_API_KEY?.trim() || '';
}

export function registerAiSdkAgentRoutes(app: Express): void {
  // GET /api/agents/sdk/registry — Discover Vercel AI SDK tools, specialist agents, modes, SKILL.md packages & provider health
  app.get('/api/agents/sdk/registry', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      ...getAiSdkOrchestratorRegistry(),
    });
  });

  // GET /api/agents/skills — List active backend skills and optional Kinich add-ons
  app.get('/api/agents/skills', (_req: Request, res: Response) => {
    const installed = loadInstalledAgentSkills();
    return res.json({
      ok: true,
      installed,
      catalog: CURATED_SKILL_CATALOG,
    });
  });

  // POST /api/agents/skills/install — Install an open-standard Agent Skill from `npx skills add <owner/repo>` or custom SKILL.md
  app.post('/api/agents/skills/install', (req: Request, res: Response) => {
    const parsed = INSTALL_SKILL_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid skill install request.',
      });
    }
    if (!parsed.data.commandOrRepo && !parsed.data.skillName && !parsed.data.customMarkdown) {
      return res.status(400).json({
        ok: false,
        error: 'Provide a repository/CLI command (e.g. "npx skills add anthropics/skills --skill frontend-design") or custom SKILL.md markdown.',
      });
    }
    const skill = installAgentSkill(parsed.data);
    return res.json({
      ok: true,
      skill,
      installed: loadInstalledAgentSkills(),
    });
  });

  // POST /api/agents/skills/toggle — Enable or disable an installed SKILL.md package
  app.post('/api/agents/skills/toggle', (req: Request, res: Response) => {
    const parsed = TOGGLE_SKILL_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid toggle payload.',
      });
    }
    const updated = setAgentSkillEnabled(parsed.data.skillId, parsed.data.enabled);
    if (!updated) {
      return res.status(404).json({
        ok: false,
        error: `Skill "${parsed.data.skillId}" not found.`,
      });
    }
    return res.json({
      ok: true,
      skill: updated,
      installed: loadInstalledAgentSkills(),
    });
  });

  // GET /api/agents/connectors/status — Check Google Workspace & Composio MCP connector status
  app.get('/api/agents/connectors/status', (req: Request, res: Response) => {
    const workspaceToken = extractWorkspaceToken(req);
    const composioKey = extractComposioKey(req);
    const installedSkills = loadInstalledAgentSkills();
    return res.json({
      ok: true,
      googleWorkspace: {
        connected: Boolean(workspaceToken),
        services: ['Google Calendar', 'Gmail', 'Google Tasks', 'Google Drive'],
        scopes: [
          'https://www.googleapis.com/auth/calendar.events',
          'https://www.googleapis.com/auth/gmail.readonly',
          'https://www.googleapis.com/auth/gmail.compose',
          'https://www.googleapis.com/auth/tasks',
          'https://www.googleapis.com/auth/drive.readonly',
        ],
      },
      composioMcp: {
        endpoint: DEFAULT_COMPOSIO_MCP_URL,
        hasApiKey: Boolean(composioKey),
      },
      flovia: {
        role: 'default',
        mcpEndpoint: getFloviaConfig().mcpUrl,
        configured: Boolean(getFloviaConfig().apiKey),
      },
      mindcase: {
        role: 'fallback',
        apiBase: MINDCASE_API_BASE,
        mcpEndpoint: DEFAULT_MINDCASE_MCP_URL,
        skillsDoc: 'https://mindcase.co/skills.md',
        hasApiKey: Boolean(process.env.MINDCASE_API_KEY?.trim()),
        autoFallbackTo: 'flovia',
      },
      skills: {
        installedCount: installedSkills.length,
        enabledCount: installedSkills.filter((s) => s.enabled).length,
      },
    });
  });

  // GET /api/agents/connectors/mindcase/search — Search Mindcase's 260+ structured web data APIs (no key required)
  app.get('/api/agents/connectors/mindcase/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = Number(req.query.limit || 5);
    const offset = Number(req.query.offset || 0);
    if (!q) {
      return res.status(400).json({ ok: false, error: 'Query parameter "q" is required.' });
    }
    const out = await searchMindcaseApis(q, Number.isFinite(limit) ? limit : 5, Number.isFinite(offset) ? offset : 0);
    return res.status(out.ok ? 200 : 502).json(out);
  });

  // GET /api/agents/connectors/mindcase/schema — Read input parameters & pricing schema for a Mindcase API id
  app.get('/api/agents/connectors/mindcase/schema', async (req: Request, res: Response) => {
    const apiId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const expandRaw = typeof req.query.expand === 'string' ? req.query.expand.trim() : '';
    const expand =
      expandRaw === 'options' || expandRaw === 'sample' || expandRaw === 'full'
        ? expandRaw
        : undefined;
    if (!apiId) {
      return res.status(400).json({ ok: false, error: 'Query parameter "id" (group/slug) is required.' });
    }
    const out = await getMindcaseApiSchema(apiId, expand);
    return res.status(out.ok ? 200 : 400).json(out);
  });

  // POST /api/agents/connectors/flovia/test — Live backend probe for Flovia MCP + web/X fallback
  app.post('/api/agents/connectors/flovia/test', async (req: Request, res: Response) => {
    const parsed = FLOVIA_TEST_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid Flovia test query.' });
    }
    const startedAt = Date.now();
    const cfg = getFloviaConfig();
    try {
      const live = await queryFloviaWebData(parsed.data.query, {
        maxResults: 3,
        includeSocial: false,
        allowMindcaseFallback: false,
      });
      const latencyMs = Date.now() - startedAt;
      const mode = cfg.apiKey ? 'Flovia MCP' : 'Live web fallback';
      return res.json({
        ok: true,
        connected: live.ok && live.count > 0,
        endpoint: cfg.mcpUrl,
        configured: Boolean(cfg.apiKey),
        mode,
        latencyMs,
        statusMessage:
          live.ok && live.count > 0
            ? `${mode} live (${live.count} verified results in ${latencyMs}ms).`
            : live.notice || `${mode} reachable, returned no results.`,
        tools: (live.results || []).slice(0, 3).map((r) => ({
          name: r.title.slice(0, 64),
          description: r.url || r.snippet || '',
        })),
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        connected: false,
        latencyMs: Date.now() - startedAt,
        statusMessage: err?.message || 'Could not reach Flovia backend service.',
        tools: [],
      });
    }
  });

  // POST /api/agents/connectors/mindcase/run — Execute a Mindcase structured API on the backend with automatic Flovia fallback
  app.post('/api/agents/connectors/mindcase/run', async (req: Request, res: Response) => {
    const parsed = MINDCASE_RUN_SCHEMA.safeParse(req.body || {});
    if (!parsed.success || !isValidMindcaseApiId(parsed.data.apiId)) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid Mindcase API id (group/slug).' });
    }
    try {
      const out = await runMindcaseApi(parsed.data.apiId, parsed.data.params, {
        waitTimeoutSec: 12,
      });
      return res.status(out.ok ? 200 : 502).json(out);
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        apiId: parsed.data.apiId,
        error: err?.message || 'Could not execute Mindcase API.',
      });
    }
  });

  // POST /api/agents/connectors/composio/test — Probe Composio MCP (https://connect.composio.dev/mcp) and list tools
  app.post('/api/agents/connectors/composio/test', async (req: Request, res: Response) => {
    const parsed = COMPOSIO_TEST_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid Composio MCP test payload.',
      });
    }
    const mcpEndpoint = parsed.data.mcpUrl || DEFAULT_COMPOSIO_MCP_URL;
    const urlCheck = validateSafePublicUrl(mcpEndpoint);
    if (!urlCheck.valid) {
      return res.status(400).json({
        ok: false,
        code: 'agents/unsafe-mcp-url',
        error: urlCheck.reason || 'MCP endpoint must be a valid public HTTP/HTTPS URL.',
      });
    }
    const discovery = await listComposioMcpTools({
      mcpUrl: mcpEndpoint,
      apiKey: extractComposioKey(req, parsed.data.apiKey),
    });
    return res.json({
      ok: true,
      ...discovery,
    });
  });

  // POST /api/agents/connectors/workspace/preview — Live read preview of Calendar, Gmail, Tasks, or Drive
  app.post('/api/agents/connectors/workspace/preview', async (req: Request, res: Response) => {
    const parsed = WORKSPACE_PREVIEW_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid Workspace preview request.',
      });
    }
    const token = extractWorkspaceToken(req);
    if (!token) {
      return res.status(401).json({
        ok: false,
        error: 'Google Workspace is not connected. Click "Connect Google Workspace" to sign in and authorize access.',
      });
    }

    const { service, query, maxResults } = parsed.data;
    if (service === 'calendar') {
      const out = await listGoogleCalendarEvents(token, { maxResults, query });
      return res.status(out.ok ? 200 : 502).json(out);
    }
    if (service === 'gmail') {
      const out = await listGmailMessages(token, { maxResults, query });
      return res.status(out.ok ? 200 : 502).json(out);
    }
    if (service === 'tasks') {
      const out = await listGoogleTasks(token, { maxResults });
      return res.status(out.ok ? 200 : 502).json(out);
    }
    const out = await searchGoogleDriveFiles(token, { pageSize: maxResults, query });
    const errStatus = out.statusCode === 401 ? 401 : 502;
    return res.status(out.ok ? 200 : errStatus).json(out);
  });

  // POST /api/agents/connectors/workspace/drive/file — Download or export real Google Drive file contents
  app.post('/api/agents/connectors/workspace/drive/file', async (req: Request, res: Response) => {
    const parsed = DRIVE_FILE_DOWNLOAD_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid Drive file download request.',
      });
    }
    const token = extractWorkspaceToken(req);
    if (!token) {
      return res.status(401).json({
        ok: false,
        error: 'Google Drive session is not connected. Reconnect Google Drive to download file contents.',
      });
    }

    const out = await readGoogleDriveFileContent(token, parsed.data);
    if (!out.ok) {
      const status =
        out.statusCode === 401 || out.statusCode === 404 || out.statusCode === 413 || out.statusCode === 415
          ? out.statusCode
          : 502;
      return res.status(status).json(out);
    }
    return res.json(out);
  });

  // POST /api/agents/orchestrate — Execute multi-agent Vercel AI SDK tool calling (SSE streaming or JSON)
  app.post('/api/agents/orchestrate', async (req: Request, res: Response) => {
    const parsed = ORCHESTRATE_REQUEST_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid orchestration request payload.',
      });
    }

    const body = parsed.data;
    if (body.composioMcpUrl) {
      const mcpCheck = validateSafePublicUrl(body.composioMcpUrl);
      if (!mcpCheck.valid) {
        return res.status(400).json({
          ok: false,
          code: 'agents/unsafe-mcp-url',
          error: mcpCheck.reason || 'Custom MCP URL must be a valid public HTTP/HTTPS URL.',
        });
      }
    }
    const authenticatedUid = req.auth?.uid || req.firebaseUid || null;
    const userId = authenticatedUid || body.clientSessionId || 'anon_student';
    const userTier: 'free' | 'spark' | 'fire' = authenticatedUid
      ? getEffectiveServerUserPlan(authenticatedUid).plan
      : 'free';

    const usage = getUserAgentUsage(userId);
    const dailyTokenCap = DAILY_AGENT_TOKEN_CAPS[userTier] || DAILY_AGENT_TOKEN_CAPS.free;
    if (usage.totalTokensUsed >= dailyTokenCap) {
      return res.status(429).json({
        ok: false,
        error: 'Daily agent token cap reached for your current tier.',
        dailyTokenCap,
        totalTokensUsed: usage.totalTokensUsed,
      });
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const sanitizedVaultItems: VaultItemInput[] = Array.isArray(body.vaultItems)
      ? body.vaultItems
          .filter((v) => v && typeof v === 'object' && typeof v.title === 'string')
          .slice(0, 40)
          .map((v, idx) => ({
            id: String(v.id || `vault-${idx}`),
            type: v.type || 'note',
            title: String(v.title).slice(0, 180),
            subject: v.subject ? String(v.subject).slice(0, 80) : undefined,
            chapter: v.chapter ? String(v.chapter).slice(0, 100) : undefined,
            tags: Array.isArray(v.tags) ? v.tags.slice(0, 8).map(String) : undefined,
            content: String(v.content || v.summary || '').slice(0, 2000),
            summary: v.summary ? String(v.summary).slice(0, 500) : undefined,
            timestamps: Array.isArray(v.timestamps)
              ? v.timestamps.slice(0, 6).map((t: any) => (typeof t === 'string' ? t : t?.label || ''))
              : undefined,
          }))
      : [];

    const workspaceAccessToken = extractWorkspaceToken(req);
    const composioApiKey = extractComposioKey(req, body.composioApiKey);

    if (!body.stream) {
      const result = await runMultiAgentOrchestration({
        userId,
        userTier,
        prompt: body.prompt,
        history: body.history,
        mode: body.mode as OrchestrationMode,
        selectedModel: body.selectedModel,
        activeSkillIds: body.activeSkillIds,
        workspaceAccessToken,
        composioApiKey,
        composioMcpUrl: body.composioMcpUrl,
        vaultItems: sanitizedVaultItems,
        agentMemory: body.agentMemory,
        requireWriteApproval: body.requireWriteApproval,
        preferredLanguage: body.preferredLanguage,
        abortSignal: abortController.signal,
      });
      return res.status(result.ok ? 200 : 503).json(result);
    }

    // SSE Streaming Mode
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeSse = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const heartbeatTimer = setInterval(() => {
      if (!res.writableEnded) {
        try {
          res.write(`: keepalive ${Date.now()}\n\n`);
        } catch {
          clearInterval(heartbeatTimer);
        }
      }
    }, 3000);
    res.on('close', () => clearInterval(heartbeatTimer));

    try {
      await runMultiAgentOrchestration({
        userId,
        userTier,
        prompt: body.prompt,
        history: body.history,
        mode: body.mode as OrchestrationMode,
        selectedModel: body.selectedModel,
        activeSkillIds: body.activeSkillIds,
        workspaceAccessToken,
        composioApiKey,
        composioMcpUrl: body.composioMcpUrl,
        vaultItems: sanitizedVaultItems,
        agentMemory: body.agentMemory,
        requireWriteApproval: body.requireWriteApproval,
        preferredLanguage: body.preferredLanguage,
        abortSignal: abortController.signal,
        onEvent: (event) => {
          writeSse(event.type, event.payload);
        },
      });
    } catch (err: any) {
      writeSse('error', { error: err?.message || 'Agent orchestration failed.' });
    } finally {
      clearInterval(heartbeatTimer);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // POST /api/agents/orchestrate/approve — Resolve an HMAC-signed pending tool approval
  app.post('/api/agents/orchestrate/approve', async (req: Request, res: Response) => {
    const parsed = APPROVE_REQUEST_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid approval payload.',
      });
    }

    const authenticatedUid = req.auth?.uid || req.firebaseUid || null;
    const userId = authenticatedUid || parsed.data.clientSessionId || 'anon_student';
    const userTier: 'free' | 'spark' | 'fire' = authenticatedUid
      ? getEffectiveServerUserPlan(authenticatedUid).plan
      : 'free';

    const outcome = await resolvePendingToolApproval({
      approvalId: parsed.data.approvalId,
      signature: parsed.data.signature,
      userId,
      userTier,
      approved: parsed.data.approved,
      workspaceAccessToken: extractWorkspaceToken(req),
    });

    if (!outcome.ok) {
      return res.status(403).json(outcome);
    }
    return res.json(outcome);
  });
}
