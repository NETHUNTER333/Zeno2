import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, extractTopicFromText, resolveCoreTopic } from '../server';
import { resetAllRateLimiters } from '../server/rateLimiter';
import { searchWebReliable } from '../server/searchProviders';
import { evaluateWebSearchIntent } from '../src/lib/webSearchIntentRouter';

describe('Phase 5 & 6 — Search Provider Reliability, SSRF Protection, and Chat Regression', () => {
  const originalTregToken = process.env.TREG_TOKEN;
  const originalFetch = global.fetch;

  beforeEach(async () => {
    await resetAllRateLimiters();
  });

  afterEach(() => {
    process.env.TREG_TOKEN = originalTregToken;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('operates without TREG_TOKEN using public fallback and never claims results came from Treg', async () => {
    delete process.env.TREG_TOKEN;

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = String(input);
      if (urlStr.includes('html.duckduckgo.com')) {
        return new Response(
          `<div class="result__body"><a class="result__a" href="https://example.org/quantum">Quantum Article</a><a class="result__snippet">Detailed snippet</a></div>`,
          { status: 200 }
        );
      }
      if (urlStr.includes('en.wikipedia.org/w/api.php')) {
        return new Response(
          JSON.stringify({
            query: {
              search: [{ title: 'Quantum computing', snippet: 'Wikipedia summary' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const outcome = await searchWebReliable('quantum computing', 'organic');
    expect(outcome.tregConfigured).toBe(false);
    expect(outcome.providerUsed).toBe('public_fallback');
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.providerStatus).toBe('degraded_fallback');
    expect(outcome.toolLabel).toBe('public.web.search.fallback');
    expect(outcome.results.length).toBeGreaterThanOrEqual(2);
    expect(outcome.results.some((r) => r.provider === 'duckduckgo')).toBe(true);
  });

  it('uses Treg when TREG_TOKEN is configured, retries transient 503 once, and attributes results to treg', async () => {
    process.env.TREG_TOKEN = 'test_server_treg_token';
    let tregCalls = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = String(input);
      if (urlStr.includes('treg.to/call/treg.google.serp.organic')) {
        tregCalls += 1;
        if (tregCalls === 1) {
          return new Response('Service Unavailable', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            output: {
              results: [
                {
                  position: 1,
                  title: 'Treg Primary Result',
                  url: 'https://treg-verified.example.com/doc',
                  snippet: 'Verified primary search result',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Unexpected call', { status: 500 });
    }) as any;

    const outcome = await searchWebReliable('distributed systems', 'organic');
    expect(tregCalls).toBe(2);
    expect(outcome.tregConfigured).toBe(true);
    expect(outcome.providerUsed).toBe('treg');
    expect(outcome.fallbackUsed).toBe(false);
    expect(outcome.providerStatus).toBe('ok');
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0].provider).toBe('treg');
  });

  it('distinguishes genuinely empty search results from total provider unavailability', async () => {
    process.env.TREG_TOKEN = 'test_server_treg_token';

    // Case 1: Treg returns 200 OK with empty results array
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ output: { results: [] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any;

    const emptyOutcome = await searchWebReliable('xyznonexistentquery999999', 'organic');
    expect(emptyOutcome.providerStatus).toBe('empty_results');
    expect(emptyOutcome.providerUsed).toBe('treg');
    expect(emptyOutcome.results).toEqual([]);

    // Case 2: Both Treg and public fallback providers fail with HTTP 500
    global.fetch = vi.fn(async () => {
      return new Response('Upstream Down', { status: 500 });
    }) as any;

    const unavailableOutcome = await searchWebReliable('test query', 'organic');
    expect(unavailableOutcome.providerStatus).toBe('unavailable');
    expect(unavailableOutcome.providerUsed).toBe('none');
    expect(unavailableOutcome.tregError).toContain('Treg API error (500)');
  });

  it('blocks SSRF targets (localhost, 127.0.0.1, cloud metadata 169.254.169.254, RFC1918) on /api/treg/extract', async () => {
    const ssrfUrls = [
      'http://127.0.0.1:3000/api/health',
      'http://localhost:8080/admin',
      'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
      'http://10.0.0.12/internal',
      'http://192.168.1.1/router',
      'file:///etc/passwd',
    ];

    for (const badUrl of ssrfUrls) {
      const res = await request(app).post('/api/treg/extract').send({ url: badUrl });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('validation/unsafe-url');
    }
  });

  it('validates /api/chat payload structure and rejects oversized or invalid attachments', async () => {
    const emptyRes = await request(app).post('/api/chat').send({ messages: [] });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('validation/invalid-messages');

    const badAttachmentRes = await request(app)
      .post('/api/chat')
      .send({
        messages: [
          {
            role: 'user',
            content: 'Analyze this binary',
            attachments: [
              {
                name: 'malware.exe',
                type: 'application/x-msdownload',
                size: 1024,
              },
            ],
          },
        ],
      });
    expect(badAttachmentRes.status).toBe(400);
    expect(badAttachmentRes.body.code).toBe('validation/invalid-messages');
  });

  it('does not trigger online web search or attach unrelated images on WhatsApp bio/emoji relationship queries', async () => {
    const calledUrls: string[] = [];
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(urlStr);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '✨💌 usually gives a sweet, affectionate vibe, though a WhatsApp bio alone does not prove it was meant for one specific person.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const res = await request(app)
      .post('/api/chat')
      .send({
        messages: [
          {
            role: 'user',
            content: 'She has ✨💌 in her WhatsApp bio, does it mean she kept it specifically for me?',
          },
        ],
        searchQuery: 'She has ✨💌 in her WhatsApp bio, does it mean she kept it specifically for me?',
        webSearch: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.searchSources ?? []).toEqual([]);
    expect(res.body.images ?? []).toEqual([]);
    const searchOrImageCalls = calledUrls.filter((u) =>
      /treg\.to|duckduckgo\.com|wikipedia\.org|wikimedia\.org|tinyfish\.io|reddit\.com/i.test(u)
    );
    expect(searchOrImageCalls).toEqual([]);
  });

  it('classifies dynamic web search intent accurately: triggers only on latest/temporal, profile/entity, or explicit search commands', async () => {
    // Queries that MUST NOT trigger online web search
    const nonSearchQueries = [
      'hey bro how are you doing',
      'She has ✨💌 in her WhatsApp bio, did she keep it for me?',
      'should I text my crush back or wait?',
      'explain how photosynthesis works in simple terms',
      'write a React hook for debouncing input',
      'solve 3x + 9 = 24',
      'write a short story about an astronaut',
    ];
    for (const q of nonSearchQueries) {
      const decision = evaluateWebSearchIntent(q);
      expect(decision.shouldSearch, `Expected shouldSearch=false for "${q}"`).toBe(false);
    }

    // Queries that MUST trigger online web search (latest, profile, live prices, explicit search)
    const searchQueries = [
      'latest AI news this week',
      'who is Jensen Huang and what is his profile',
      'Sam Altman biography and net worth',
      'current Bitcoin price today',
      'search online for React 19 release notes',
      'weather forecast in Tokyo today',
    ];
    for (const q of searchQueries) {
      const decision = evaluateWebSearchIntent(q);
      expect(decision.shouldSearch, `Expected shouldSearch=true for "${q}"`).toBe(true);
    }

    // Verify /api/search/live also returns empty sources immediately on non-search chat messages
    const liveRes = await request(app)
      .post('/api/search/live')
      .send({
        query: 'She has ✨💌 in her WhatsApp bio, does it mean she likes me?',
        searchMode: 'organic',
      });
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.sources).toEqual([]);
  });

  it('preserves multi-turn conversation context and normalizes repetitive follow-up queries about exam applications', () => {
    const noisyFollowUp =
      'Like broo like application like for to write exam to write exam for exam to write exam any news research online for 2027';
    const cleaned = extractTopicFromText(noisyFollowUp);
    expect(cleaned.toLowerCase()).not.toContain('broo');
    expect(cleaned.toLowerCase()).toContain('application');
    expect(cleaned.toLowerCase()).toContain('registration');
    expect(cleaned.toLowerCase()).toContain('2027');

    const threadMessages = [
      { role: 'user', content: 'How should I prepare for the NEET UG medical entrance exam?' },
      {
        role: 'assistant',
        content: '## NEET UG Preparation Strategy\n1. Master NCERT Biology, Physics, and Chemistry.\n2. Practice mock tests under timed conditions.',
      },
      { role: 'user', content: noisyFollowUp },
    ];

    const resolvedTopic = resolveCoreTopic(noisyFollowUp, threadMessages);
    expect(resolvedTopic.toLowerCase()).toContain('neet');
    expect(resolvedTopic.toLowerCase()).toContain('application');
    expect(resolvedTopic.toLowerCase()).toContain('2027');
  });

  it('extracts clean Readability Markdown, headings, tables, code blocks, and links while stripping nav/footer/script noise', async () => {
    global.fetch = vi.fn(async () => {
      const html = `<!doctype html>
        <html>
          <head>
            <title>Understanding Transformers - Tech Journal</title>
            <meta name="author" content="Ada Lovelace" />
            <meta property="og:site_name" content="Tech Journal" />
            <meta property="og:description" content="Deep architecture walkthrough of self-attention layers." />
          </head>
          <body>
            <nav><a href="/login">Sign In</a><a href="/pricing">Pricing</a></nav>
            <article>
              <h1>Understanding Transformers</h1>
              <p>Self-attention computes pairwise token weights across a sequence cleanly and in parallel.</p>
              <h2>Attention Math</h2>
              <p>Scaled dot-product attention uses queries, keys, and values with dimension scaling.</p>
              <pre><code class="language-python">def attn(q, k, v):\n    return q @ k.T</code></pre>
              <table>
                <tr><th>Layer</th><th>Role</th></tr>
                <tr><td>MHA</td><td>Context mixing</td></tr>
              </table>
              <p>Read the <a href="/docs/attention">attention reference</a> for proofs.</p>
            </article>
            <footer>Copyright 2026 Cookie Preferences</footer>
            <script>window.__tracking = true;</script>
          </body>
        </html>`;
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://techjournal.example.com/transformers' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.title).toContain('Understanding Transformers');
    expect(res.body.author).toBe('Ada Lovelace');
    expect(res.body.siteName).toBe('Tech Journal');
    expect(res.body.sourceType).toBe('article');
    expect(res.body.markdown).toContain('## Attention Math');
    expect(res.body.markdown).toContain('```python');
    expect(res.body.markdown).toContain('| Layer | Role |');
    expect(res.body.markdown).toContain('https://techjournal.example.com/docs/attention');
    expect(res.body.markdown).not.toContain('Cookie Preferences');
    expect(res.body.markdown).not.toContain('window.__tracking');
    expect(res.body.headings.some((h: any) => h.text === 'Attention Math')).toBe(true);
    expect(res.body.codeBlocksCount).toBe(1);
    expect(res.body.wordCount).toBeGreaterThan(10);
  });

  it('extracts GitHub repository metadata, language breakdown, file tree, and README via /api/treg/extract', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u === 'https://api.github.com/repos/karpathy/nanoGPT') {
        return new Response(
          JSON.stringify({
            full_name: 'karpathy/nanoGPT',
            description: 'The simplest, fastest repository for training/finetuning medium-sized GPTs.',
            stargazers_count: 39000,
            forks_count: 6500,
            language: 'Python',
            license: { spdx_id: 'MIT' },
            topics: ['gpt', 'llm', 'pytorch'],
            default_branch: 'master',
            html_url: 'https://github.com/karpathy/nanoGPT',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://api.github.com/repos/karpathy/nanoGPT/readme') {
        return new Response('# nanoGPT\n\nTrain GPT-2 in 2 hours.\n\n## install\n\n```bash\npip install torch\n```', {
          status: 200,
        });
      }
      if (u.startsWith('https://api.github.com/repos/karpathy/nanoGPT/contents')) {
        return new Response(
          JSON.stringify([
            { name: 'config', type: 'dir', html_url: 'https://github.com/karpathy/nanoGPT/tree/master/config' },
            { name: 'model.py', type: 'file', html_url: 'https://github.com/karpathy/nanoGPT/blob/master/model.py' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://api.github.com/repos/karpathy/nanoGPT/languages') {
        return new Response(JSON.stringify({ Python: 98000, Shell: 2000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://github.com/karpathy/nanoGPT' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceType).toBe('github_repo');
    expect(res.body.provider).toBe('github_api');
    expect(res.body.stats?.stars).toBe(39000);
    expect(res.body.stats?.fileTree).toContain('📄 model.py');
    expect(res.body.stats?.languages?.[0]?.name).toBe('Python');
    expect(res.body.markdown).toContain('Train GPT-2 in 2 hours.');
  });

  it('allows arXiv URLs (including /pdf/) and extracts paper metadata and abstract cleanly', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('export.arxiv.org/api/query')) {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>
           <feed xmlns="http://www.w3.org/2005/Atom">
             <entry>
               <title>Attention Is All You Need</title>
               <summary>We propose a new simple network architecture, the Transformer.</summary>
               <published>2017-06-12T17:57:34Z</published>
               <author><name>Ashish Vaswani</name></author>
               <category term="cs.CL"/>
             </entry>
           </feed>`,
          { status: 200, headers: { 'Content-Type': 'application/xml' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://arxiv.org/pdf/1706.03762.pdf' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceType).toBe('arxiv');
    expect(res.body.provider).toBe('arxiv_api');
    expect(res.body.title).toBe('Attention Is All You Need');
    expect(res.body.stats?.arxivId).toBe('1706.03762');
    expect(res.body.markdown).toContain('Ashish Vaswani');
  });

  it('extracts YouTube video metadata, description, and timestamped captions via /api/treg/extract', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('youtube.com/oembed')) {
        return new Response(
          JSON.stringify({
            title: 'But what is a neural network?',
            author_name: '3Blue1Brown',
            thumbnail_url: 'https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://www.youtube.com/watch?v=aircAruvnKk') {
        const playerJson = JSON.stringify({
          videoDetails: {
            videoId: 'aircAruvnKk',
            title: 'But what is a neural network?',
            author: '3Blue1Brown',
            lengthSeconds: '1153',
            viewCount: '18500000',
            shortDescription: 'Chapters and visual intuition behind deep learning.',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  languageCode: 'en',
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=aircAruvnKk&lang=en',
                },
              ],
            },
          },
        });
        return new Response(
          `<html><script>var ytInitialPlayerResponse = ${playerJson};</script></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      if (u.startsWith('https://www.youtube.com/api/timedtext')) {
        return new Response(
          JSON.stringify({
            events: [
              { tStartMs: 2000, segs: [{ utf8: 'This is the number three.' }] },
              { tStartMs: 12000, segs: [{ utf8: 'Imagine each neuron holds a number between zero and one.' }] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://www.youtube.com/watch?v=aircAruvnKk' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceType).toBe('youtube');
    expect(res.body.title).toContain('neural network');
    expect(res.body.author).toBe('3Blue1Brown');
    expect(res.body.stats?.videoId).toBe('aircAruvnKk');
    expect(res.body.stats?.durationSec).toBe(1153);
    expect(res.body.markdown).toContain('## Description');
    expect(res.body.markdown).toContain('## Transcript');
    expect(res.body.markdown).toContain('neuron holds a number');
  });

  it('extracts X / Twitter posts, quoted posts, and engagement stats via /api/treg/extract', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('api.fxtwitter.com/karpathy/status/1234567890')) {
        return new Response(
          JSON.stringify({
            tweet: {
              id: '1234567890',
              url: 'https://x.com/karpathy/status/1234567890',
              text: 'Training small language models cleanly on a single GPU.',
              created_at: '2026-01-10T12:00:00Z',
              likes: 4200,
              retweets: 650,
              replies: 180,
              views: 310000,
              author: { name: 'Andrej Karpathy', screen_name: 'karpathy' },
              quote: {
                author: { screen_name: 'openai' },
                text: 'Scaling laws research update.',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://x.com/karpathy/status/1234567890' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceType).toBe('social_x');
    expect(res.body.provider).toBe('fxtwitter_api');
    expect(res.body.stats?.likes).toBe(4200);
    expect(res.body.markdown).toContain('Training small language models cleanly');
    expect(res.body.markdown).toContain('Quoted @openai');
  });

  it('extracts Reddit threads with top comments and Bluesky posts via /api/treg/extract', async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('reddit.com/r/MachineLearning/comments/abc123/test_post.json')) {
        return new Response(
          JSON.stringify([
            {
              data: {
                children: [
                  {
                    data: {
                      subreddit: 'MachineLearning',
                      title: '[R] Fast Attention Kernels',
                      author: 'researcher1',
                      selftext: 'We benchmarked tiled FlashAttention kernels across Hopper GPUs.',
                      score: 842,
                      num_comments: 54,
                      permalink: '/r/MachineLearning/comments/abc123/test_post/',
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
                    data: {
                      author: 'kernel_dev',
                      body: 'Great speedup on long-context workloads!',
                      ups: 120,
                    },
                  },
                ],
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('public.api.bsky.app/xrpc/app.bsky.feed.getPostThread')) {
        return new Response(
          JSON.stringify({
            thread: {
              post: {
                author: { displayName: 'Bluesky Dev', handle: 'dev.bsky.social' },
                record: { text: 'Open protocols make social feeds extractable!', createdAt: '2026-02-01T10:00:00Z' },
                likeCount: 95,
                repostCount: 18,
                replyCount: 4,
              },
              replies: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const redditRes = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://www.reddit.com/r/MachineLearning/comments/abc123/test_post/' });
    expect(redditRes.status).toBe(200);
    expect(redditRes.body.success).toBe(true);
    expect(redditRes.body.sourceType).toBe('social_reddit');
    expect(redditRes.body.stats?.subreddit).toBe('MachineLearning');
    expect(redditRes.body.markdown).toContain('tiled FlashAttention kernels');
    expect(redditRes.body.markdown).toContain('kernel_dev');

    const bskyRes = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://bsky.app/profile/dev.bsky.social/post/3kabcdef' });
    expect(bskyRes.status).toBe(200);
    expect(bskyRes.body.success).toBe(true);
    expect(bskyRes.body.sourceType).toBe('social_bluesky');
    expect(bskyRes.body.markdown).toContain('Open protocols make social feeds extractable!');
  });

  it('extracts Next.js SPA __NEXT_DATA__ hydration copy and VideoObject JSON-LD metadata for JS-rendered sites', async () => {
    global.fetch = vi.fn(async () => {
      const html = `<!doctype html>
        <html>
          <head>
            <title>Product Launch Keynote</title>
            <meta property="og:video" content="https://cdn.example.com/keynote.mp4" />
            <script type="application/ld+json">
              {"@type":"VideoObject","name":"Product Launch Keynote","description":"Live architecture walkthrough.","duration":"PT12M30S"}
            </script>
          </head>
          <body>
            <div id="__next"></div>
            <script id="__NEXT_DATA__" type="application/json">
              {"props":{"pageProps":{"story":{"summary":"Our new inference engine cuts tail latency by 45% across distributed GPU clusters."}}}}
            </script>
          </body>
        </html>`;
      return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }) as any;

    const res = await request(app)
      .post('/api/treg/extract')
      .send({ url: 'https://videoplatform.example.com/watch/keynote' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceType).toBe('video');
    expect(res.body.stats?.durationSec).toBe(750);
    expect(res.body.markdown).toContain('cuts tail latency by 45%');
    expect(res.body.markdown).toContain('https://cdn.example.com/keynote.mp4');
  });
});




