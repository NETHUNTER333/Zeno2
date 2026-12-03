import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import {
  getAiSdkOrchestratorRegistry,
  resolvePendingToolApproval,
  runMultiAgentOrchestration,
  type OrchestrationMode,
} from './aiSdkOrchestrator';
import { getEffectiveServerUserPlan } from './billingEngine';
import {
  DAILY_AGENT_TOKEN_CAPS,
  getUserAgentUsage,
  type VaultItemInput,
} from './agentFramework';

const ORCHESTRATE_REQUEST_SCHEMA = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(6000),
  mode: z.enum(['auto', 'research', 'study', 'council']).optional().default('auto'),
  stream: z.boolean().optional().default(true),
  requireWriteApproval: z.boolean().optional().default(false),
  preferredLanguage: z.string().max(48).optional(),
  clientSessionId: z.string().max(96).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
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

export function registerAiSdkAgentRoutes(app: Express): void {
  // GET /api/agents/sdk/registry — Discover Vercel AI SDK tools, specialist agents, modes & provider health
  app.get('/api/agents/sdk/registry', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      ...getAiSdkOrchestratorRegistry(),
    });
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
    req.on('close', () => {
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

    if (!body.stream) {
      const result = await runMultiAgentOrchestration({
        userId,
        userTier,
        prompt: body.prompt,
        history: body.history,
        mode: body.mode as OrchestrationMode,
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

    try {
      await runMultiAgentOrchestration({
        userId,
        userTier,
        prompt: body.prompt,
        history: body.history,
        mode: body.mode as OrchestrationMode,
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
    });

    if (!outcome.ok) {
      return res.status(403).json(outcome);
    }
    return res.json(outcome);
  });
}
