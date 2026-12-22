import { Router, type Request, type Response } from 'express';
import {
  MONID_FREE_TOOLS,
  discoverMonidTools,
  getDefaultEnabledMonidToolIds,
  inspectMonidTool,
  isMonidConfigured,
  runMonidFreeTool,
  type RunMonidOptions,
} from './monidFreeTools';

// In-memory per-user/client enabled free tool IDs (synced from UI Settings & Agent Skills)
const enabledToolsByPrincipal = new Map<string, Set<string>>();

function getPrincipalKey(req: Request): string {
  const uid = req.auth?.uid;
  if (uid) return `uid:${uid}`;
  const clientId = typeof req.headers['x-zeno-client-id'] === 'string' ? req.headers['x-zeno-client-id'].trim() : '';
  return clientId ? `cid:${clientId.slice(0, 80)}` : 'default';
}

export function getEnabledMonidToolIds(principalKey = 'default'): string[] {
  const stored = enabledToolsByPrincipal.get(principalKey);
  if (!stored) return getDefaultEnabledMonidToolIds();
  return Array.from(stored);
}

export function createMonidFreeToolsRouter(options?: RunMonidOptions): Router {
  const router = Router();
  const validIds = new Set(MONID_FREE_TOOLS.map((t) => t.id));

  // GET /api/monid/tools — List all 19 free Monid SFT tools + enabled state
  router.get('/api/monid/tools', (req: Request, res: Response) => {
    const key = getPrincipalKey(req);
    const enabledSet = new Set(getEnabledMonidToolIds(key));
    return res.json({
      ok: true,
      configured: isMonidConfigured(),
      provider: 'sft',
      count: MONID_FREE_TOOLS.length,
      tools: MONID_FREE_TOOLS.map((t) => ({
        ...t,
        enabled: enabledSet.has(t.id),
      })),
    });
  });

  // POST /api/monid/enabled — Toggle one or replace enabled free tool IDs
  router.post('/api/monid/enabled', (req: Request, res: Response) => {
    const key = getPrincipalKey(req);
    const { toolId, enabled, enabledIds } = req.body || {};

    if (Array.isArray(enabledIds)) {
      const next = new Set<string>(
        enabledIds
          .map((id) => String(id || '').trim())
          .filter((id) => validIds.has(id))
      );
      enabledToolsByPrincipal.set(key, next);
      return res.json({ ok: true, enabledIds: Array.from(next) });
    }

    if (typeof toolId === 'string' && validIds.has(toolId)) {
      const current = new Set(getEnabledMonidToolIds(key));
      if (enabled) current.add(toolId);
      else current.delete(toolId);
      enabledToolsByPrincipal.set(key, current);
      return res.json({ ok: true, toolId, enabled: Boolean(enabled), enabledIds: Array.from(current) });
    }

    return res.status(400).json({ ok: false, error: 'Provide a valid toolId or enabledIds array.' });
  });

  // POST /api/monid/run — Execute an allowlisted free (/free/*) Monid tool
  router.post('/api/monid/run', async (req: Request, res: Response) => {
    const { toolId, endpoint, input } = req.body || {};
    const target = String(toolId || endpoint || '').trim();
    if (!target) {
      return res.status(400).json({ ok: false, error: 'toolId or endpoint is required.' });
    }
    const result = await runMonidFreeTool(
      target,
      input && typeof input === 'object' ? (input as Record<string, unknown>) : {},
      options
    );
    return res.status(result.statusCode).json(result);
  });

  // POST /api/monid/discover — Free Monid catalog discovery
  router.post('/api/monid/discover', async (req: Request, res: Response) => {
    const q = String(req.body?.query || '').trim();
    const result = await discoverMonidTools(q, options);
    return res.status(result.statusCode).json(result);
  });

  // POST /api/monid/inspect — Free Monid endpoint schema inspector
  router.post('/api/monid/inspect', async (req: Request, res: Response) => {
    const provider = String(req.body?.provider || 'sft').trim();
    const endpoint = String(req.body?.endpoint || '').trim();
    const result = await inspectMonidTool(provider, endpoint, options);
    return res.status(result.statusCode).json(result);
  });

  return router;
}
