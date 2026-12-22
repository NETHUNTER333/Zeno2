import express from 'express';
import http from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSwarmResearchDirective,
  normalizeAgentSwarmConfig,
} from '../src/lib/agentSwarmConfig';
import { createAgentSwarmRouter } from '../server/agentSwarmRoutes';
import {
  createSocialAndMediaRouter,
  normalizeFxTwitterPayload,
  normalizeRedditListing,
  parseXStatusUrl,
  validateSafePublicHttpUrl,
} from '../server/socialAndMediaRoutes';

function startRouter(router: express.Router) {
  const app = express();
  app.use(express.json());
  app.use(router);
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

describe('Agent Swarm Controls & Config Routes', () => {
  it('clamps out-of-bounds agent count, searches, and fetches', () => {
    const cfg = normalizeAgentSwarmConfig({
      effort: 'max',
      agentCount: 99,
      maxSearches: 0,
      maxFetches: 500,
      citationStrictness: 'academic',
    });
    expect(cfg.agentCount).toBe(8);
    expect(cfg.maxSearches).toBe(1);
    expect(cfg.maxFetches).toBe(40);
    expect(cfg.citationStrictness).toBe('academic');

    const directive = buildSwarmResearchDirective(cfg);
    expect(directive).toContain('MAX');
    expect(directive).toContain('8 parallel agents');
    expect(directive).toContain('up to 40 page fetches');
  });

  it('persists swarm config per client via GET/POST /api/agent/swarm-config', async () => {
    const srv = await startRouter(createAgentSwarmRouter());
    try {
      const postRes = await fetch(`${srv.url}/api/agent/swarm-config`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-zeno-client-id': 'swarm-test-1',
        },
        body: JSON.stringify({
          effort: 'deep',
          agentCount: 5,
          maxSearches: 20,
          maxFetches: 24,
          autoCrossVerify: true,
        }),
      });
      const postJson = await postRes.json();
      expect(postRes.status).toBe(200);
      expect(postJson.config.effort).toBe('deep');
      expect(postJson.config.agentCount).toBe(5);

      const getRes = await fetch(`${srv.url}/api/agent/swarm-config`, {
        headers: { 'x-zeno-client-id': 'swarm-test-1' },
      });
      const getJson = await getRes.json();
      expect(getJson.config.maxSearches).toBe(20);
      expect(getJson.config.autoCrossVerify).toBe(true);
    } finally {
      await srv.close();
    }
  });
});

describe('Social & Media Pull Guards and Normalizers', () => {
  it('blocks private, loopback, metadata, and non-http URLs', () => {
    expect(validateSafePublicHttpUrl('http://127.0.0.1:3000/secret')).toBeNull();
    expect(validateSafePublicHttpUrl('http://localhost/admin')).toBeNull();
    expect(validateSafePublicHttpUrl('http://169.254.169.254/latest/meta-data')).toBeNull();
    expect(validateSafePublicHttpUrl('http://10.0.0.5/internal')).toBeNull();
    expect(validateSafePublicHttpUrl('http://192.168.1.10/router')).toBeNull();
    expect(validateSafePublicHttpUrl('javascript:alert(1)')).toBeNull();
    expect(validateSafePublicHttpUrl('file:///etc/passwd')).toBeNull();
    expect(validateSafePublicHttpUrl('https://x.com/nasa/status/1234567890')).not.toBeNull();
  });

  it('parses X status URLs and normalizes fxtwitter post payloads with video', () => {
    expect(parseXStatusUrl('https://x.com/NASA/status/1800000000000000000')).toEqual({
      handle: 'NASA',
      id: '1800000000000000000',
    });

    const post = normalizeFxTwitterPayload(
      {
        tweet: {
          id: '1800000000000000000',
          url: 'https://x.com/NASA/status/1800000000000000000',
          text: 'Liftoff confirmed!',
          likes: 4200,
          retweets: 900,
          replies: 120,
          views: 50000,
          author: {
            name: 'NASA',
            screen_name: 'NASA',
            avatar_url: 'https://pbs.twimg.com/profile_images/nasa.jpg',
            verification: { verified: true },
          },
          media: {
            videos: [
              {
                type: 'video',
                url: 'https://video.twimg.com/ext_tw_video/123/vid.mp4',
                thumbnail_url: 'https://pbs.twimg.com/thumb.jpg',
                duration: 18.4,
              },
            ],
          },
        },
      },
      'https://x.com/NASA/status/1800000000000000000'
    );
    expect(post?.platform).toBe('x');
    expect(post?.verified).toBe(true);
    expect(post?.media[0].url).toContain('.mp4');
    expect(post?.media[0].durationSec).toBe(18);
  });

  it('normalizes Reddit listing JSON safely', () => {
    const posts = normalizeRedditListing({
      data: {
        children: [
          {
            data: {
              id: 'abc123',
              subreddit: 'MachineLearning',
              author: 'researcher',
              title: 'New efficient attention paper',
              selftext: 'Summary of benchmarks.',
              ups: 340,
              num_comments: 42,
              permalink: '/r/MachineLearning/comments/abc123/new_paper/',
              created_utc: 1730000000,
            },
          },
        ],
      },
    });
    expect(posts).toHaveLength(1);
    expect(posts[0].subreddit).toBe('MachineLearning');
    expect(posts[0].upvotes).toBe(340);
    expect(posts[0].url).toContain('https://www.reddit.com/r/MachineLearning');
  });

  it('rejects private URLs and returns honest 422 for unsupported direct YouTube streams', async () => {
    const mockFetch = vi.fn();
    const srv = await startRouter(createSocialAndMediaRouter(mockFetch as unknown as typeof fetch));
    try {
      const ssrfRes = await fetch(`${srv.url}/api/media/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1:8080/video.mp4', format: 'mp4' }),
      });
      expect(ssrfRes.status).toBe(400);

      const ytRes = await fetch(`${srv.url}/api/media/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=aircAruvnKk', format: 'mp3' }),
      });
      expect(ytRes.status).toBe(422);
    } finally {
      await srv.close();
    }
  });
});
