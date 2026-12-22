import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  buildPostMarkdownExport,
  createSavedItemsRouter,
  deleteSavedItemForUser,
  detectSavedItemKind,
  getSavedItemForUser,
  normalizeSavedItemInput,
  searchSavedBookmarksForAgent,
  upsertSavedItem,
} from '../server/savedItemsRoutes';
import { formatPostAsMarkdown } from '../src/lib/postDownloader';

describe('Saved bookmarks & media library', () => {
  it('detects item kinds accurately across X, Reddit, YouTube, TikTok, LinkedIn, MP4, MP3, web, and notes', () => {
    expect(detectSavedItemKind('https://x.com/user/status/1234567890')).toBe('x');
    expect(detectSavedItemKind('https://twitter.com/user/status/1234567890')).toBe('x');
    expect(detectSavedItemKind('https://www.reddit.com/r/MachineLearning/comments/abc123/test/')).toBe('reddit');
    expect(detectSavedItemKind('https://www.youtube.com/watch?v=aircAruvnKk')).toBe('youtube');
    expect(detectSavedItemKind('https://youtu.be/aircAruvnKk')).toBe('youtube');
    expect(detectSavedItemKind('https://www.tiktok.com/@creator/video/123')).toBe('tiktok');
    expect(detectSavedItemKind('https://www.linkedin.com/posts/abc')).toBe('linkedin');
    expect(detectSavedItemKind('https://cdn.example.com/clip.mp4')).toBe('mp4');
    expect(detectSavedItemKind('https://cdn.example.com/track.mp3')).toBe('mp3');
    expect(detectSavedItemKind('https://example.com/article')).toBe('web');
    expect(detectSavedItemKind('')).toBe('note');
  });

  it('rejects unsafe schemes and private/loopback URLs', () => {
    expect(normalizeSavedItemInput('user_1', { title: 'Bad JS', url: 'javascript:alert(1)' })).toBeNull();
    expect(normalizeSavedItemInput('user_1', { title: 'Loopback', url: 'http://127.0.0.1:8080/secret' })).toBeNull();
    expect(normalizeSavedItemInput('user_1', { title: 'Meta', url: 'http://169.254.169.254/latest/meta-data/' })).toBeNull();
    expect(normalizeSavedItemInput('user_1', { title: 'Data', url: 'data:text/html,hi' })).toBeNull();
  });

  it('persists, isolates by user, searches, favorites, and deletes items in SQLite', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinich-saved-test-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    try {
      const xItem = normalizeSavedItemInput('user_alice', {
        id: 'bm_x_1',
        title: 'Transformers Deep Dive',
        url: 'https://x.com/karpathy/status/1234567890',
        authorHandle: 'karpathy',
        text: 'Attention mechanisms explained clearly.',
        tags: ['ai', 'transformers'],
        isFavorite: true,
      })!;
      const mp3Item = normalizeSavedItemInput('user_alice', {
        id: 'bm_mp3_1',
        title: 'Lo-Fi Focus Mix',
        url: 'https://cdn.example.com/lofi-mix.mp3',
        notes: 'Favorite coding audio',
        tags: ['music'],
      })!;
      const bobItem = normalizeSavedItemInput('user_bob', {
        id: 'bm_bob_1',
        title: 'Bob Private Note',
        url: 'note://local',
        text: 'Secret project',
      })!;

      upsertSavedItem(xItem, dbPath);
      upsertSavedItem(mp3Item, dbPath);
      upsertSavedItem(bobItem, dbPath);

      const aliceFavs = searchSavedBookmarksForAgent('user_alice', '', { favoritesOnly: true }, dbPath);
      expect(aliceFavs.map((i) => i.id)).toEqual(['bm_x_1']);

      const aliceSearch = searchSavedBookmarksForAgent('user_alice', 'lofi mp3', {}, dbPath);
      expect(aliceSearch.map((i) => i.id)).toEqual(['bm_mp3_1']);

      // Cross-user isolation
      expect(getSavedItemForUser('user_alice', 'bm_bob_1', dbPath)).toBeNull();
      expect(deleteSavedItemForUser('user_alice', 'bm_bob_1', dbPath)).toBe(false);

      expect(deleteSavedItemForUser('user_alice', 'bm_mp3_1', dbPath)).toBe(true);
      expect(getSavedItemForUser('user_alice', 'bm_mp3_1', dbPath)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports downloadable Markdown and JSON post archives via /api/posts/download', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinich-dl-test-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    const app = express();
    app.use(express.json());
    app.use(createSavedItemsRouter(dbPath));
    const server = app.listen(0);
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      const mdRes = await fetch(`http://127.0.0.1:${port}/api/posts/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'x',
          title: 'Great AI Thread',
          url: 'https://x.com/user/status/9876543210',
          authorName: 'Jane Doe',
          authorHandle: 'janedoe',
          text: 'Key takeaway from today.',
          format: 'md',
        }),
      });
      expect(mdRes.status).toBe(200);
      expect(mdRes.headers.get('content-disposition')).toContain('great-ai-thread.md');
      const mdBody = await mdRes.text();
      expect(mdBody).toContain('# Great AI Thread');
      expect(mdBody).toContain('@janedoe');

      const jsonRes = await fetch(`http://127.0.0.1:${port}/api/posts/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'reddit',
          title: 'Research Summary',
          url: 'https://www.reddit.com/r/science/comments/abc/title/',
          text: 'Findings overview',
          format: 'json',
        }),
      });
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('content-disposition')).toContain('.json');
      const parsed = await jsonRes.json();
      expect(parsed.kind).toBe('reddit');
      expect(parsed.title).toBe('Research Summary');
    } finally {
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('produces identical clean Markdown from client and server export helpers', () => {
    const sample = {
      kind: 'youtube',
      title: 'Linear Algebra Essence',
      url: 'https://www.youtube.com/watch?v=aircAruvnKk',
      authorName: '3Blue1Brown',
      notes: 'Watch again before exam',
      tags: ['math', 'vectors'],
      savedAt: 1700000000000,
    };
    expect(formatPostAsMarkdown(sample)).toBe(buildPostMarkdownExport(sample));
  });

  it('keeps Like/Dislike buttons removed from AI message popup and Deep Research actions', () => {
    const grokMsg = fs.readFileSync(path.resolve(process.cwd(), 'src/components/GrokChatMessage.tsx'), 'utf8');
    const deepRes = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DeepResearchModal.tsx'), 'utf8');
    expect(grokMsg).not.toContain('ThumbsUp');
    expect(grokMsg).not.toContain('ThumbsDown');
    expect(deepRes).not.toContain('ThumbsUp');
    expect(deepRes).not.toContain('ThumbsDown');
  });

  it('locks /users/{userId}/saved_items in firestore.rules and declares SavedLibraryItem in blueprint', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));
    expect(rules).toContain('function isValidSavedLibraryItem(');
    expect(rules).toContain('match /saved_items/{itemId}');
    expect(blueprint.entities.SavedLibraryItem).toBeDefined();
    expect(blueprint.firestore['/users/{userId}/saved_items/{itemId}']).toBeDefined();
  });
});
