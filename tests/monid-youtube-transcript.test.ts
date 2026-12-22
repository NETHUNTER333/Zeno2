import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { fetchMonidYouTubeTranscript } from '../server/monidYouTubeTranscript';
import { createYouTubeTranscriptRouter } from '../server/youtubeTranscriptRoutes';

function extractYouTubeId(input: string): string | null {
  const m = String(input || '').match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

describe('Monid YouTube transcript provider', () => {
  const originalKey = process.env.MONID_API_KEY;

  beforeEach(() => {
    process.env.MONID_API_KEY = 'monid_test_key_123';
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.MONID_API_KEY;
    } else {
      process.env.MONID_API_KEY = originalKey;
    }
    vi.restoreAllMocks();
  });

  it('calls Monid /v1/run directly with sft /free/youtube/transcript on sync 200', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          runId: 'run_sync_1',
          status: 'COMPLETED',
          output: {
            videoId: 'aircAruvnKk',
            captionLanguage: 'en',
            fullText: 'But what is a neural network? Let us find out.',
            segments: [
              { start: 0, duration: 3.2, text: 'But what is a neural network?' },
              { start: 3.2, duration: 2.5, text: 'Let us find out.' },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await fetchMonidYouTubeTranscript('aircAruvnKk', 'en', {
      fetchImpl: mockFetch as any,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.monid.ai/v1/run');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer monid_test_key_123');
    expect(JSON.parse(init.body)).toEqual({
      provider: 'sft',
      endpoint: '/free/youtube/transcript',
      input: {
        video: 'https://www.youtube.com/watch?v=aircAruvnKk',
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.provider).toBe('monid');
      expect(result.runId).toBe('run_sync_1');
      expect(result.videoId).toBe('aircAruvnKk');
      expect(result.segments).toHaveLength(2);
      expect(result.segments[0]).toEqual({
        start_s: 0,
        duration_s: 3.2,
        text: 'But what is a neural network?',
      });
      expect(result.fullText).toBe('But what is a neural network? Let us find out.');
    }
  });

  it('polls GET /v1/runs/{runId} when Monid returns async 202', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ runId: 'run_async_42', status: 'RUNNING' }),
          { status: 202, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ runId: 'run_async_42', status: 'RUNNING' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            runId: 'run_async_42',
            status: 'COMPLETED',
            output: {
              videoId: 'kCc8FmEb1nY',
              segments: [{ start: 1.5, duration: 4.0, text: 'Let us build GPT from scratch.' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const result = await fetchMonidYouTubeTranscript('kCc8FmEb1nY', 'en', {
      fetchImpl: mockFetch as any,
      pollIntervalMs: 50,
      maxPollAttempts: 5,
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockFetch.mock.calls[1][0]).toBe('https://api.monid.ai/v1/runs/run_async_42');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.runId).toBe('run_async_42');
      expect(result.segments[0].text).toBe('Let us build GPT from scratch.');
    }
  });

  it('fails clearly with missing_key (503) when MONID_API_KEY is unset', async () => {
    delete process.env.MONID_API_KEY;
    const mockFetch = vi.fn();

    const app = express();
    app.use(express.json());
    app.use(createYouTubeTranscriptRouter({ extractYouTubeId, fetchOptions: { fetchImpl: mockFetch as any } }));

    const res = await request(app)
      .post('/api/youtube/transcript')
      .send({ url: 'https://www.youtube.com/watch?v=aircAruvnKk' });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.provider).toBe('monid');
    expect(res.body.reason).toBe('missing_key');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('handles BLOCKED status from Monid cleanly', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ runId: 'run_blk_1', status: 'BLOCKED', error: 'Blocked by target policy' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await fetchMonidYouTubeTranscript('aircAruvnKk', 'en', {
      fetchImpl: mockFetch as any,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('blocked');
      expect(result.runId).toBe('run_blk_1');
    }
  });

  it('returns transcript payload through /api/youtube/transcript route', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'COMPLETED',
          output: {
            title: 'Neural Networks Intro',
            author: '3Blue1Brown',
            fullText: 'Hello neural networks.',
            segments: [{ start: 0, duration: 2, text: 'Hello neural networks.' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const app = express();
    app.use(express.json());
    app.use(createYouTubeTranscriptRouter({ extractYouTubeId, fetchOptions: { fetchImpl: mockFetch as any } }));

    const res = await request(app)
      .post('/api/youtube/transcript')
      .send({ url: 'https://www.youtube.com/watch?v=aircAruvnKk', lang: 'en' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.provider).toBe('monid');
    expect(res.body.transcript).toBe('Hello neural networks.');
    expect(res.body.segments).toHaveLength(1);
    expect(res.body.title).toBe('Neural Networks Intro');
  });

  it('uses fallbackTranscriptExtractor when MONID_API_KEY is unset', async () => {
    delete process.env.MONID_API_KEY;
    const mockFallback = vi.fn().mockResolvedValueOnce({
      title: 'Fallback Video',
      author: 'Creator',
      provider: 'youtube-official-captions (en)',
      captionLanguage: 'en',
      segments: [
        { start_s: 0, duration_s: 2.5, text: 'Hello from fallback captions.' },
        { start_s: 2.5, duration_s: 3.0, text: 'Working cleanly.' },
      ],
    });

    const app = express();
    app.use(express.json());
    app.use(
      createYouTubeTranscriptRouter({
        extractYouTubeId,
        fallbackTranscriptExtractor: mockFallback,
      })
    );

    const res = await request(app)
      .post('/api/youtube/transcript')
      .send({ url: 'https://www.youtube.com/watch?v=aircAruvnKk', lang: 'en' });

    expect(mockFallback).toHaveBeenCalledWith('aircAruvnKk', 'en');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.provider).toBe('youtube-official-captions (en)');
    expect(res.body.segmentCount).toBe(2);
    expect(res.body.wordCount).toBe(6);
    expect(res.body.transcript).toBe('Hello from fallback captions. Working cleanly.');
  });

  it('returns clear 503 error with fallbackAttempted when Monid is unset and fallback returns null', async () => {
    delete process.env.MONID_API_KEY;
    const mockFallback = vi.fn().mockResolvedValueOnce(null);

    const app = express();
    app.use(express.json());
    app.use(
      createYouTubeTranscriptRouter({
        extractYouTubeId,
        fallbackTranscriptExtractor: mockFallback,
      })
    );

    const res = await request(app)
      .post('/api/youtube/transcript')
      .send({ url: 'https://www.youtube.com/watch?v=aircAruvnKk' });

    expect(mockFallback).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.fallbackAttempted).toBe(true);
    expect(String(res.body.error || '')).toContain('MONID_API_KEY');
  });
});

