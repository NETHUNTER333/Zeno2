import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { callNipuxJson, isNipuxConfigured } from './nipuxClient';
import { parseRssOrAtomXml, type ParsedFeedItem } from './rssFeedEngine';

export type GithubLang = 'all' | 'python' | 'typescript' | 'rust';
export type Top3SourceKind = 'github' | 'hn' | 'producthunt' | 'lobsters' | 'tldr' | 'opensource-ai';

export interface DailyTop3RawItem {
  id: string;
  kind: Top3SourceKind;
  sourceLabel: string;
  title: string;
  description: string;
  url: string;
  domain: string;
  publishedAt?: number;
  author?: string;
  feedUrl: string;
  points?: number;
  commentsCount?: number;
  commentsUrl?: string;
}

export interface GithubFormattedThread {
  kind: 'github';
  hook: string;
  techStack: string[];
  bestUseCase: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  weekendIdea: string;
}

export interface HnFormattedThread {
  kind: 'hn';
  tldr: string;
  whyItMatters: string;
}

export interface ProductHuntFormattedThread {
  kind: 'producthunt';
  plainEnglish: string;
  audienceAndPricing: string;
  verdict: string;
}

export interface BonusFormattedThread {
  kind: 'bonus';
  tldr: string;
  whyItMatters: string;
}

export type FormattedTop3Thread =
  | GithubFormattedThread
  | HnFormattedThread
  | ProductHuntFormattedThread
  | BonusFormattedThread;

const GITHUB_FEEDS: Record<GithubLang, string> = {
  all: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/all.xml',
  python: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/python.xml',
  typescript: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/typescript.xml',
  rust: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/rust.xml',
};

const FIXED_FEEDS = {
  hn100: 'https://hnrss.org/frontpage?points=100',
  hnFallback: 'https://hnrss.org/frontpage',
  productHunt: 'https://www.producthunt.com/feed',
  lobsters: 'https://lobste.rs/rss',
  tldrTech: 'https://tldr.tech/api/rss/tech',
  localLlamaHn: 'https://hnrss.org/newest?q=LLM&points=50',
  huggingFace: 'https://huggingface.co/blog/feed.xml',
} as const;

const RAW_CACHE = new Map<
  string,
  {
    expiresAt: number;
    fetchedAt: number;
    primary: DailyTop3RawItem[];
    bonus: DailyTop3RawItem[];
  }
>();

const FORMAT_CACHE = new Map<string, { expiresAt: number; formatted: FormattedTop3Thread }>();

const RAW_TTL_MS = 15 * 60 * 1000;
const FORMAT_TTL_MS = 12 * 60 * 60 * 1000;

const FORMAT_REQUEST_SCHEMA = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        kind: z.enum(['github', 'hn', 'producthunt', 'lobsters', 'tldr', 'opensource-ai']),
        title: z.string().trim().min(1).max(300),
        description: z.string().trim().max(1500).optional().default(''),
        url: z.string().trim().url().max(1000),
      })
    )
    .min(1)
    .max(12),
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function decodeHtmlEntitiesLite(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function cleanSafeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Strips ugly feed boilerplate (hnrss Article URL/Comments URL, Product Hunt Discussion|Link,
 * raw GitHubTrendingRSS URL blocks & leading decorative emoji clutter) and extracts HN metadata.
 */
function sanitizeFeedItem(
  item: ParsedFeedItem,
  kind: Top3SourceKind,
  rawXmlBlock?: string
): {
  description: string;
  points?: number;
  commentsCount?: number;
  commentsUrl?: string;
} {
  const rawDesc = decodeHtmlEntitiesLite(item.snippet || '');

  if (kind === 'hn' || kind === 'opensource-ai') {
    const srcText = rawXmlBlock ? decodeHtmlEntitiesLite(rawXmlBlock) : rawDesc;
    const ptsMatch = srcText.match(/Points:\s*(\d+)/i);
    const cmtMatch = srcText.match(/#\s*Comments:\s*(\d+)/i);
    const commentsTagMatch = srcText.match(/<comments>([\s\S]*?)<\/comments>/i);
    const cmtUrlMatch = srcText.match(/Comments URL:\s*(?:<a[^>]*href=["']([^"']+)["'][^>]*>|(https?:\/\/[^\s<]+))/i);

    const points = ptsMatch ? Number(ptsMatch[1]) : undefined;
    const commentsCount = cmtMatch ? Number(cmtMatch[1]) : undefined;
    const commentsUrl = cleanSafeHttpUrl(commentsTagMatch?.[1] || cmtUrlMatch?.[1] || cmtUrlMatch?.[2]);

    const looksLikeHnBoilerplate = /Article URL:|Comments URL:|Points:\s*\d+|#\s*Comments:/i.test(rawDesc);
    const cleaned = looksLikeHnBoilerplate
      ? ''
      : rawDesc.replace(/\s+/g, ' ').trim();

    return {
      description: cleaned,
      points: Number.isFinite(points) ? points : undefined,
      commentsCount: Number.isFinite(commentsCount) ? commentsCount : undefined,
      commentsUrl,
    };
  }

  if (kind === 'producthunt') {
    const cleaned = rawDesc
      .replace(/\s*Discussion\s*\|\s*Link\s*$/i, '')
      .replace(/\s*\|\s*Link\s*$/i, '')
      .replace(/\s*Discussion\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { description: cleaned };
  }

  if (kind === 'github') {
    let cleaned = rawDesc;
    if (rawXmlBlock) {
      const descMatch = rawXmlBlock.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
      if (descMatch?.[1]) {
        const html = decodeHtmlEntitiesLite(descMatch[1]);
        const firstP = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (firstP?.[1]) {
          cleaned = firstP[1].replace(/<[^>]+>/g, ' ');
        }
      }
    }
    cleaned = cleaned
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\|[\s\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+.*$/g, '')
      .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { description: cleaned };
  }

  // Lobsters / TLDR Tech
  const cleaned = rawDesc
    .replace(/\bComments\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { description: cleaned };
}

function splitXmlBlocks(xml: string): string[] {
  const isAtom = /<entry[\s>]/i.test(xml);
  const re = isAtom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  const blocks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null && blocks.length < 15) {
    blocks.push(m[1] || '');
  }
  return blocks;
}

async function fetchFixedRss(
  url: string,
  sourceLabel: string,
  kind: Top3SourceKind,
  limit: number
): Promise<DailyTop3RawItem[]> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'KinichDailyTop3/1.0',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    if (xml.length > 3_000_000 || !/<(?:rss|feed|rdf:RDF|item|entry)[\s>]/i.test(xml)) {
      return [];
    }
    const rawBlocks = splitXmlBlocks(xml);
    const parsed = parseRssOrAtomXml(xml, {
      sourceLabel,
      topic: kind,
      kind: 'rss',
      limit: Math.max(limit, 3),
    });
    return parsed.items.slice(0, limit).map((item: ParsedFeedItem, idx: number) => {
      const cleaned = sanitizeFeedItem(item, kind, rawBlocks[idx]);
      return {
        id: `${kind}-${item.id}`,
        kind,
        sourceLabel,
        title: item.title,
        description: cleaned.description,
        url: item.url,
        domain: item.domain,
        publishedAt: item.publishedAt,
        author: item.author,
        feedUrl: url,
        points: cleaned.points,
        commentsCount: cleaned.commentsCount,
        commentsUrl: cleaned.commentsUrl,
      };
    });
  } catch {
    return [];
  }
}

type Top3FormatItem = z.infer<typeof FORMAT_REQUEST_SCHEMA>['items'][number];

function buildTop3Prompt(item: Top3FormatItem): { system: string; prompt: string } {
  if (item.kind === 'github') {
    return {
      system: 'Return crisp, grounded developer copy with zero marketing buzzwords. JSON keys: hook (string), techStack (string[]), bestUseCase (string), difficulty ("Easy"|"Medium"|"Hard"), weekendIdea (string).',
      prompt: `Summarize this GitHub trending repository into a 3-part micro-thread for a developer.\nPost 1 (Hook): One punchy sentence explaining what this repo does and why people are starring it right now (no buzzwords).\nPost 2 (Stack & Use Case): Tech Stack list (2-4 items), Best Use Case (1 short line), and Setup Difficulty (exactly Easy, Medium, or Hard).\nPost 3 (Action): A single line suggesting a quick weekend project idea using this repo.\nInput: ${item.title} - ${item.description || 'No description'} - ${item.url}`,
    };
  }
  if (item.kind === 'hn') {
    return {
      system: 'Smart, slightly skeptical, direct plain-English tech briefing. JSON keys: tldr (string), whyItMatters (string).',
      prompt: `Turn this Hacker News post into a sharp, casual 2-card thread.\nCard 1 (The TL;DR): Explain the core news or debate in 2 plain-English sentences without clickbait.\nCard 2 (Why It Matters): One sentence on how this impacts developers, startups, or tech users right now.\nInput: ${item.title} - ${item.description || item.url}`,
    };
  }
  if (item.kind === 'producthunt') {
    return {
      system: 'Honest, zero-hype product reviewer. Plain English only. JSON keys: plainEnglish (string), audienceAndPricing (string), verdict (string).',
      prompt: `Summarize this Product Hunt launch into a quick 'Worth Trying?' card.\nLine 1: What it actually does in plain English (strip out all marketing fluff).\nLine 2: Who it's for + whether it looks free, freemium, or paid.\nLine 3: Give it a 1-sentence honest verdict on whether it solves a real problem or is just another AI wrapper.\nInput: ${item.title} - ${item.description || item.url}`,
    };
  }
  return {
    system: 'Concise, technical, zero clickbait. JSON keys: tldr (string), whyItMatters (string).',
    prompt: `Turn this high-signal developer news item into a sharp 2-card thread.\nCard 1 (The TL;DR): Explain the core takeaway in 2 plain-English sentences.\nCard 2 (Why It Matters): One sentence on why developers or AI builders should care.\nInput: ${item.title} - ${item.description || item.url}`,
  };
}

function normalizeFormattedTop3(item: Top3FormatItem, raw: Record<string, unknown>): FormattedTop3Thread {
  if (item.kind === 'github') {
    const diff: 'Easy' | 'Medium' | 'Hard' =
      raw.difficulty === 'Easy' || raw.difficulty === 'Hard' ? raw.difficulty : 'Medium';
    return {
      kind: 'github',
      hook: String(raw.hook || item.description || item.title).slice(0, 260),
      techStack: Array.isArray(raw.techStack)
        ? raw.techStack.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 5)
        : [],
      bestUseCase: String(raw.bestUseCase || '').slice(0, 180),
      difficulty: diff,
      weekendIdea: String(raw.weekendIdea || '').slice(0, 220),
    };
  }
  if (item.kind === 'hn') {
    return {
      kind: 'hn',
      tldr: String(raw.tldr || item.title).slice(0, 340),
      whyItMatters: String(raw.whyItMatters || '').slice(0, 220),
    };
  }
  if (item.kind === 'producthunt') {
    return {
      kind: 'producthunt',
      plainEnglish: String(raw.plainEnglish || item.description || item.title).slice(0, 240),
      audienceAndPricing: String(raw.audienceAndPricing || 'Developers / teams · Pricing unclear').slice(0, 180),
      verdict: String(raw.verdict || '').slice(0, 220),
    };
  }
  return {
    kind: 'bonus',
    tldr: String(raw.tldr || item.title).slice(0, 320),
    whyItMatters: String(raw.whyItMatters || '').slice(0, 220),
  };
}

async function formatOneWithNipux(item: Top3FormatItem): Promise<FormattedTop3Thread | null> {
  const { system, prompt } = buildTop3Prompt(item);
  const data = await callNipuxJson<Record<string, unknown>>({
    systemPrompt: system,
    prompt,
    timeoutMs: 9000,
    maxTokens: 600,
    reasoningEffort: 'none',
  });
  if (!data || typeof data !== 'object') return null;
  return normalizeFormattedTop3(item, data);
}

async function formatOneWithGemini(
  ai: GoogleGenAI,
  item: Top3FormatItem
): Promise<FormattedTop3Thread> {
  if (item.kind === 'github') {
    const prompt = `Summarize this GitHub trending repository into a 3-part micro-thread for a developer.
Post 1 (Hook): One punchy sentence explaining what this repo does and why people are starring it right now (no buzzwords).
Post 2 (Stack & Use Case): Tech Stack list (2-4 items), Best Use Case (1 short line), and Setup Difficulty (exactly Easy, Medium, or Hard).
Post 3 (Action): A single line suggesting a quick weekend project idea using this repo.
Input: ${item.title} - ${item.description || 'No description'} - ${item.url}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Return crisp, grounded developer copy with zero marketing buzzwords.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            hook: { type: 'string' },
            techStack: { type: 'array', items: { type: 'string' } },
            bestUseCase: { type: 'string' },
            difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
            weekendIdea: { type: 'string' },
          },
          required: ['hook', 'techStack', 'bestUseCase', 'difficulty', 'weekendIdea'],
        },
      },
    });
    const d = JSON.parse((interaction.output_text || '').trim());
    const diff: 'Easy' | 'Medium' | 'Hard' =
      d.difficulty === 'Easy' || d.difficulty === 'Hard' ? d.difficulty : 'Medium';
    return {
      kind: 'github',
      hook: String(d.hook || item.description || item.title).slice(0, 260),
      techStack: Array.isArray(d.techStack)
        ? d.techStack.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 5)
        : [],
      bestUseCase: String(d.bestUseCase || '').slice(0, 180),
      difficulty: diff,
      weekendIdea: String(d.weekendIdea || '').slice(0, 220),
    };
  }

  if (item.kind === 'hn') {
    const prompt = `Turn this Hacker News post into a sharp, casual 2-card thread.
Card 1 (The TL;DR): Explain the core news or debate in 2 plain-English sentences without clickbait.
Card 2 (Why It Matters): One sentence on how this impacts developers, startups, or tech users right now.
Keep the tone smart, slightly skeptical, and direct.
Input: ${item.title} - ${item.description || item.url}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Smart, slightly skeptical, direct plain-English tech briefing.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            tldr: { type: 'string' },
            whyItMatters: { type: 'string' },
          },
          required: ['tldr', 'whyItMatters'],
        },
      },
    });
    const d = JSON.parse((interaction.output_text || '').trim());
    return {
      kind: 'hn',
      tldr: String(d.tldr || item.title).slice(0, 340),
      whyItMatters: String(d.whyItMatters || '').slice(0, 220),
    };
  }

  if (item.kind === 'producthunt') {
    const prompt = `Summarize this Product Hunt launch into a quick 'Worth Trying?' card.
Line 1: What it actually does in plain English (strip out all marketing fluff).
Line 2: Who it's for + whether it looks free, freemium, or paid.
Line 3: Give it a 1-sentence honest verdict on whether it solves a real problem or is just another AI wrapper.
Input: ${item.title} - ${item.description || item.url}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Honest, zero-hype product reviewer. Plain English only.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            plainEnglish: { type: 'string' },
            audienceAndPricing: { type: 'string' },
            verdict: { type: 'string' },
          },
          required: ['plainEnglish', 'audienceAndPricing', 'verdict'],
        },
      },
    });
    const d = JSON.parse((interaction.output_text || '').trim());
    return {
      kind: 'producthunt',
      plainEnglish: String(d.plainEnglish || item.description || item.title).slice(0, 240),
      audienceAndPricing: String(d.audienceAndPricing || 'Developers / teams · Pricing unclear').slice(0, 180),
      verdict: String(d.verdict || '').slice(0, 220),
    };
  }

  const prompt = `Turn this high-signal developer news item into a sharp 2-card thread.
Card 1 (The TL;DR): Explain the core takeaway in 2 plain-English sentences.
Card 2 (Why It Matters): One sentence on why developers or AI builders should care.
Input: ${item.title} - ${item.description || item.url}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction: 'Concise, technical, zero clickbait.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          tldr: { type: 'string' },
          whyItMatters: { type: 'string' },
        },
        required: ['tldr', 'whyItMatters'],
      },
    },
  });
  const d = JSON.parse((interaction.output_text || '').trim());
  return {
    kind: 'bonus',
    tldr: String(d.tldr || item.title).slice(0, 320),
    whyItMatters: String(d.whyItMatters || '').slice(0, 220),
  };
}

export function registerDailyTop3Routes(app: Express): void {
  // 1. Live Daily Top 1 or Top 3 from GitHub Trending, Hacker News (100+ pts), Product Hunt + Bonus Dev Feeds
  app.get('/api/daily-top3', async (req: Request, res: Response) => {
    const rawLang = String(req.query?.lang || 'all').toLowerCase();
    const lang: GithubLang =
      rawLang === 'python' || rawLang === 'typescript' || rawLang === 'rust' ? rawLang : 'all';
    const count = Number(req.query?.count) === 3 ? 3 : 1;
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';

    const cacheKey = `${lang}:${count}`;
    const now = Date.now();
    const cached = RAW_CACHE.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > now) {
      const cachedFormatted: Record<string, FormattedTop3Thread> = {};
      for (const it of [...cached.primary, ...cached.bonus]) {
        const fc = FORMAT_CACHE.get(`${it.kind}:${it.url}`);
        if (fc && fc.expiresAt > now) cachedFormatted[it.id] = fc.formatted;
      }
      return res.json({
        ok: true,
        lang,
        count,
        fetchedAt: cached.fetchedAt,
        fromCache: true,
        primary: cached.primary,
        bonus: cached.bonus,
        formatted: cachedFormatted,
      });
    }

    const langDisplay =
      lang === 'python' ? 'Python' : lang === 'typescript' ? 'TypeScript' : lang === 'rust' ? 'Rust' : 'Trending';

    const [ghRes, hnRes, phRes, lobRes, tldrRes, ossAiRes, hfRes] = await Promise.all([
      fetchFixedRss(GITHUB_FEEDS[lang], `GitHub · ${langDisplay}`, 'github', count),
      fetchFixedRss(FIXED_FEEDS.hn100, 'Hacker News', 'hn', count),
      fetchFixedRss(FIXED_FEEDS.productHunt, 'Product Hunt', 'producthunt', count),
      fetchFixedRss(FIXED_FEEDS.lobsters, 'Lobsters', 'lobsters', 2),
      fetchFixedRss(FIXED_FEEDS.tldrTech, 'TLDR Tech', 'tldr', 2),
      fetchFixedRss(FIXED_FEEDS.localLlamaHn, 'Open-Source AI', 'opensource-ai', 2),
      fetchFixedRss(FIXED_FEEDS.huggingFace, 'Hugging Face', 'opensource-ai', 1),
    ]);

    const hnItems =
      hnRes.length > 0
        ? hnRes
        : await fetchFixedRss(FIXED_FEEDS.hnFallback, 'Hacker News', 'hn', count);

    const primary: DailyTop3RawItem[] = [...ghRes, ...hnItems, ...phRes];
    const bonus: DailyTop3RawItem[] = [
      ...lobRes.slice(0, 1),
      ...tldrRes.slice(0, 1),
      ...(ossAiRes.length > 0 ? ossAiRes.slice(0, 1) : hfRes.slice(0, 1)),
    ];

    RAW_CACHE.set(cacheKey, {
      expiresAt: now + RAW_TTL_MS,
      fetchedAt: now,
      primary,
      bonus,
    });

    const cachedFormatted: Record<string, FormattedTop3Thread> = {};
    for (const it of [...primary, ...bonus]) {
      const fc = FORMAT_CACHE.get(`${it.kind}:${it.url}`);
      if (fc && fc.expiresAt > now) cachedFormatted[it.id] = fc.formatted;
    }

    return res.json({
      ok: true,
      lang,
      count,
      fetchedAt: now,
      fromCache: false,
      primary,
      bonus,
      formatted: cachedFormatted,
    });
  });

  // 2. Format raw RSS items into punchy thread cards using Prompts A, B, and C via Gemini
  app.post('/api/daily-top3/format', async (req: Request, res: Response) => {
    const parsed = FORMAT_REQUEST_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid thread format payload.' });
    }

    const hasNipux = isNipuxConfigured();
    const ai = getGeminiClient();
    if (!hasNipux && !ai) {
      return res.status(503).json({
        ok: false,
        error: 'No AI formatter key is configured on the server. Add NIPUX_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const now = Date.now();
    const formatted: Record<string, FormattedTop3Thread> = {};
    const errors: Record<string, string> = {};

    await Promise.all(
      parsed.data.items.map(async (item) => {
        const key = `${item.kind}:${item.url}`;
        const hit = FORMAT_CACHE.get(key);
        if (hit && hit.expiresAt > now) {
          formatted[item.id] = hit.formatted;
          return;
        }
        try {
          let result: FormattedTop3Thread | null = null;
          if (hasNipux) {
            result = await formatOneWithNipux(item);
          }
          if (!result && ai) {
            result = await formatOneWithGemini(ai, item);
          }
          if (!result) {
            throw new Error('All AI formatters returned empty output');
          }
          FORMAT_CACHE.set(key, { expiresAt: now + FORMAT_TTL_MS, formatted: result });
          formatted[item.id] = result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors[item.id] = /429|RESOURCE_EXHAUSTED/i.test(msg)
            ? 'Rate limit busy — retry in a moment.'
            : /401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)
              ? 'Check your API key in Settings > Secrets.'
              : 'Could not format this item right now.';
        }
      })
    );

    return res.json({
      ok: Object.keys(formatted).length > 0,
      formatted,
      errors,
    });
  });
}
