import express from 'express';
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MONID_FREE_TOOLS, runMonidFreeTool } from '../server/monidFreeTools';
import { createMonidFreeToolsRouter } from '../server/monidFreeToolsRoutes';

function startTestServer(options?: Parameters<typeof createMonidFreeToolsRouter>[0]) {
  const app = express();
  app.use(express.json());
  app.use(createMonidFreeToolsRouter(options));
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

describe('Monid Free Tools Catalog & Routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.MONID_API_KEY;
  });

  it('registers all 19 free SFT endpoints across YouTube, Reddit, TikTok, and LinkedIn', () => {
    expect(MONID_FREE_TOOLS).toHaveLength(19);
    const counts = MONID_FREE_TOOLS.reduce<Record<string, number>>((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + 1;
      expect(t.provider).toBe('sft');
      expect(t.endpoint.startsWith('/free/')).toBe(true);
      expect(t.costLabel).toBe('$0.00');
      return acc;
    }, {});
    expect(counts).toEqual({
      youtube: 6,
      reddit: 5,
      tiktok: 6,
      linkedin: 2,
    });
  });

  it('rejects non-allowlisted paid endpoints with 403', async () => {
    const result = await runMonidFreeTool('/paid/linkedin/enrich', { url: 'https://linkedin.com/in/test' }, {
      apiKey: 'monid_test_key',
    });
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.reason).toBe('not_allowlisted');
  });

  it('returns 503 missing_key when MONID_API_KEY is unset', async () => {
    const result = await runMonidFreeTool('youtube_search', { query: 'calculus' }, { apiKey: '' });
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(503);
    expect(result.reason).toBe('missing_key');
  });

  it('supports synchronous 200 and asynchronous 202 polling responses', async () => {
    // Sync 200
    const syncFetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'SUCCEEDED', output: { results: [{ title: 'Video 1' }] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const syncRes = await runMonidFreeTool(
      'youtube_search',
      { query: 'quantum' },
      { apiKey: 'test_key', fetchImpl: syncFetch as unknown as typeof fetch }
    );
    expect(syncRes.ok).toBe(true);
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.data).toEqual({ results: [{ title: 'Video 1' }] });

    // Async 202 -> polling -> SUCCEEDED
    const asyncFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runId: 'run_abc', status: 'PENDING' }), {
          status: 202,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'SUCCEEDED', output: { posts: [{ id: 'p1' }] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );
    const asyncRes = await runMonidFreeTool(
      'reddit_search',
      { query: 'robotics' },
      {
        apiKey: 'test_key',
        fetchImpl: asyncFetch as unknown as typeof fetch,
        pollIntervalMs: 1,
        maxPollAttempts: 3,
      }
    );
    expect(asyncRes.ok).toBe(true);
    expect(asyncRes.runId).toBe('run_abc');
    expect(asyncRes.data).toEqual({ posts: [{ id: 'p1' }] });
    expect(asyncFetch).toHaveBeenCalledTimes(2);
  });

  it('serves GET /api/monid/tools and persists toggles via POST /api/monid/enabled', async () => {
    const srv = await startTestServer({ apiKey: 'test_key' });
    try {
      const listRes = await fetch(`${srv.url}/api/monid/tools`, {
        headers: { 'x-zeno-client-id': 'test-client-1' },
      });
      const listJson = await listRes.json();
      expect(listRes.status).toBe(200);
      expect(listJson.count).toBe(19);
      expect(listJson.tools).toHaveLength(19);

      const toggleRes = await fetch(`${srv.url}/api/monid/enabled`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-zeno-client-id': 'test-client-1',
        },
        body: JSON.stringify({ toolId: 'tiktok_search', enabled: false }),
      });
      const toggleJson = await toggleRes.json();
      expect(toggleRes.status).toBe(200);
      expect(toggleJson.enabled).toBe(false);

      const verifyRes = await fetch(`${srv.url}/api/monid/tools`, {
        headers: { 'x-zeno-client-id': 'test-client-1' },
      });
      const verifyJson = await verifyRes.json();
      const tiktok = verifyJson.tools.find((t: { id: string }) => t.id === 'tiktok_search');
      expect(tiktok?.enabled).toBe(false);
    } finally {
      await srv.close();
    }
  });
});
