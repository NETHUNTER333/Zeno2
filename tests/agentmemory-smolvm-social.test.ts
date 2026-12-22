import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  autoCaptureMemoryFromUserTurn,
  consolidateMemories,
  forgetMemory,
  rememberMemory,
  setAgentMemoryDbPathForTests,
  smartSearchMemories,
} from '../server/agentMemoryEngine';
import {
  detectBrandXHandle,
  detectChatSocialIntent,
  pullSocialContextForChat,
} from '../server/chatSocialPuller';
import {
  getUserSandboxRuntime,
  probeSmolvmAvailability,
  runInSmolvmSandbox,
  setUserSandboxRuntime,
} from '../server/smolvmSandbox';

let tmpDir: string | null = null;

afterEach(() => {
  setAgentMemoryDbPathForTests(null);
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  }
});

describe('AgentMemory engine (rohitg00/agentmemory-compatible)', () => {
  it('stores compressed memories, expands via concept graph, isolates users, and deletes', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-test-'));
    setAgentMemoryDbPathForTests(path.join(tmpDir, 'agentmemory.sqlite'));

    const m1 = rememberMemory('user_a', {
      content: 'Chose JWT refresh token rotation for mobile authentication security.',
      concepts: ['auth-tokens', 'mobile-app'],
      kind: 'decision',
      importance: 0.9,
    });
    rememberMemory('user_a', {
      content: 'Remember to enable biometric lock on Android build.',
      concepts: ['mobile-app', 'android'],
      kind: 'preference',
      importance: 0.8,
    });
    rememberMemory('user_b', {
      content: 'Secret user_b JWT note that must never leak to user_a.',
      concepts: ['auth-tokens'],
      kind: 'fact',
    });

    // BM25 hit on m1 + 1-hop graph expansion via 'mobile-app' to Android memory
    const results = smartSearchMemories('user_a', 'jwt refresh rotation', 6);
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results[0].id).toBe(m1.id);
    expect(results.some((r) => r.matchType === 'graph')).toBe(true);
    expect(results.every((r) => r.userId === 'user_a')).toBe(true);

    // Auto-capture from natural phrasing
    const auto = autoCaptureMemoryFromUserTurn('user_a', 'Remember that my favorite language is TypeScript.');
    expect(auto).not.toBeNull();
    expect(auto?.kind).toBe('fact');

    // Consolidate keeps unique items cleanly
    const cons = consolidateMemories('user_a');
    expect(cons.kept).toBeGreaterThanOrEqual(2);

    // Forget removes strictly owned entry
    expect(forgetMemory('user_b', m1.id)).toBe(false);
    expect(forgetMemory('user_a', m1.id)).toBe(true);
  });
});

describe('Normal-chat social puller', () => {
  it('detects known brand handles like OpenAI and social intents across platforms', () => {
    expect(detectBrandXHandle('latest post from open ai')).toBe('OpenAI');
    expect(detectBrandXHandle('what did @sama tweet?')).toBe('sama');

    const redditIntent = detectChatSocialIntent('pull reddit comments from r/LocalLLaMA about agents');
    expect(redditIntent.wantsReddit).toBe(true);
    expect(redditIntent.wantsComments).toBe(true);
    expect(redditIntent.subreddit).toBe('LocalLLaMA');

    const ttIntent = detectChatSocialIntent('show me tiktok trends about coding');
    expect(ttIntent.wantsTikTok).toBe(true);

    const ytIntent = detectChatSocialIntent('pull this yt video https://youtu.be/dQw4w9WgXcQ');
    expect(ytIntent.wantsYouTube).toBe(true);
  });

  it('pulls Reddit post and top comments with mocked fetch', async () => {
    const fakeReddit = [
      {
        data: {
          children: [
            {
              kind: 't3',
              data: {
                id: 'abc123',
                subreddit: 'programming',
                author: 'dev_user',
                title: 'Fast local sandboxes',
                selftext: 'Discussion about lightweight microVMs.',
                permalink: '/r/programming/comments/abc123/fast_local_sandboxes/',
                ups: 420,
                num_comments: 35,
              },
            },
          ],
        },
      },
      {
        data: {
          children: [
            {
              kind: 't1',
              data: { author: 'commenter1', body: 'Sub-second boots are a game changer.', ups: 88 },
            },
          ],
        },
      },
    ];

    const fakeFetch = (async () =>
      new Response(JSON.stringify(fakeReddit), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;

    const pulled = await pullSocialContextForChat(
      'https://www.reddit.com/r/programming/comments/abc123/fast_local_sandboxes/',
      { fetchImpl: fakeFetch }
    );
    expect(pulled.redditPosts.length).toBe(1);
    expect(pulled.redditPosts[0].topComments?.length).toBe(1);
    expect(pulled.groundingBlock).toContain('Sub-second boots are a game changer');
  });
});

describe('SmolVM sandbox runtime option', () => {
  it('reports availability honestly, rejects non-allowlisted images, and stores user preference', async () => {
    setUserSandboxRuntime('user_rt', 'smolvm');
    expect(getUserSandboxRuntime('user_rt')).toBe('smolvm');

    const status = await probeSmolvmAvailability();
    expect(typeof status.available).toBe('boolean');
    expect(status.mobileBridgeNote).toContain('Android');

    const blocked = await runInSmolvmSandbox({ command: ['echo', 'hi'], image: 'evil/untrusted:latest' });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('allowlist');
  });
});
