import { Router, type Request, type Response } from 'express';
import {
  DEFAULT_AGENT_SWARM_CONFIG,
  normalizeAgentSwarmConfig,
  type AgentSwarmConfig,
} from '../src/lib/agentSwarmConfig';

const swarmConfigByPrincipal = new Map<string, AgentSwarmConfig>();

function getPrincipalKey(req: Request): string {
  const uid = req.auth?.uid;
  if (uid) return `uid:${uid}`;
  const clientId =
    typeof req.headers['x-zeno-client-id'] === 'string' ? req.headers['x-zeno-client-id'].trim() : '';
  return clientId ? `cid:${clientId.slice(0, 80)}` : 'default';
}

export function getServerAgentSwarmConfig(principalKey = 'default'): AgentSwarmConfig {
  return swarmConfigByPrincipal.get(principalKey) || DEFAULT_AGENT_SWARM_CONFIG;
}

export function createAgentSwarmRouter(): Router {
  const router = Router();

  router.get('/api/agent/swarm-config', (req: Request, res: Response) => {
    const key = getPrincipalKey(req);
    return res.json({
      ok: true,
      config: getServerAgentSwarmConfig(key),
    });
  });

  router.post('/api/agent/swarm-config', (req: Request, res: Response) => {
    const key = getPrincipalKey(req);
    const body = req.body && typeof req.body === 'object' ? (req.body.config || req.body) : {};
    const next = normalizeAgentSwarmConfig(body);
    swarmConfigByPrincipal.set(key, next);
    return res.json({
      ok: true,
      config: next,
    });
  });

  return router;
}
