import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';
import { YoutubeTranscript } from 'youtube-transcript';
import { z } from 'zod';
import { callNipuxJson, isNipuxConfigured } from './nipuxClient';
import { parseRssOrAtomXml, type ParsedFeedItem } from './rssFeedEngine';

export type StudyTopicId =
  | 'CurrentAffairs'
  | 'ExamAlerts'
  | 'OrganicChemistry'
  | 'Physics'
  | 'Calculus'
  | 'Python'
  | 'CSandGATE'
  | 'Biology'
  | 'Science'
  | 'Tech'
  | 'History';

export interface StudyTopicOption {
  id: StudyTopicId;
  label: string;
  shortDesc: string;
}

export interface CuratedStudySource {
  id: string;
  label: string;
  url: string;
  kind: 'youtube' | 'study-with-me' | 'rss';
  category: 'explainer' | 'study-with-me' | 'exam-alert' | 'digest';
  topics: StudyTopicId[];
  siteDomain: string;
  badge: string;
}

export interface StudyFeedItem {
  id: string;
  sourceId: string;
  sourceLabel: string;
  kind: 'youtube' | 'study-with-me' | 'rss';
  category: 'explainer' | 'study-with-me' | 'exam-alert' | 'digest';
  topics: StudyTopicId[];
  title: string;
  snippet?: string;
  url: string;
  domain: string;
  author?: string;
  thumbnailUrl?: string;
  publishedAt?: number;
  videoId?: string;
  embedUrl?: string;
}

export const STUDY_TOPICS: StudyTopicOption[] = [
  { id: 'CurrentAffairs', label: '#CurrentAffairs', shortDesc: 'Editorials & daily policy briefs' },
  { id: 'ExamAlerts', label: '#ExamAlerts', shortDesc: 'Admissions, scholarships & notices' },
  { id: 'Python', label: '#Python', shortDesc: 'Coding, engineering & AI tools' },
  { id: 'CSandGATE', label: '#CSandGATE', shortDesc: 'Algorithms, OS, DBMS & networks' },
  { id: 'Physics', label: '#Physics', shortDesc: 'Mechanics, EM, JEE/NEET & intuition' },
  { id: 'OrganicChemistry', label: '#OrganicChemistry', shortDesc: 'Mechanisms, reactions & problem sets' },
  { id: 'Calculus', label: '#Calculus', shortDesc: 'Linear algebra, proofs & visual math' },
  { id: 'Science', label: '#Science', shortDesc: 'Research breakthroughs & STEM digests' },
  { id: 'Biology', label: '#Biology', shortDesc: 'Cells, physiology & life sciences' },
  { id: 'Tech', label: '#Tech', shortDesc: 'Software, startups & industry shifts' },
  { id: 'History', label: '#History', shortDesc: 'World history, civics & timelines' },
];

export const CURATED_STUDY_SOURCES: ReadonlyArray<CuratedStudySource> = [
  // Educational YouTube Concept Explainers (verified live Atom feeds)
  {
    id: 'yt-3b1b',
    label: '3Blue1Brown',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCYO_jab_esuFRV4b17AJtAw',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Calculus', 'Physics', 'Science'],
    siteDomain: 'youtube.com',
    badge: 'Visual Math',
  },
  {
    id: 'yt-crashcourse',
    label: 'CrashCourse',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCX6b17PVsYBQ0ip5gyeme-Q',
    kind: 'youtube',
    category: 'explainer',
    topics: ['History', 'Biology', 'Science', 'OrganicChemistry'],
    siteDomain: 'youtube.com',
    badge: 'Explainer',
  },
  {
    id: 'yt-khan',
    label: 'Khan Academy',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC4a-Gbdw7vOaccHmFo40b9g',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Calculus', 'Physics', 'OrganicChemistry', 'Biology'],
    siteDomain: 'youtube.com',
    badge: 'Fundamentals',
  },
  {
    id: 'yt-orgchem',
    label: 'Organic Chemistry Tutor',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCEWpbFLzoYGPfuWUMFPSaoA',
    kind: 'youtube',
    category: 'explainer',
    topics: ['OrganicChemistry', 'Calculus', 'Physics'],
    siteDomain: 'youtube.com',
    badge: 'Step-by-Step',
  },
  {
    id: 'yt-pw',
    label: 'Physics Wallah',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCiGyWN6DEbnj2alu7iapuKQ',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Physics', 'OrganicChemistry', 'ExamAlerts', 'Biology'],
    siteDomain: 'youtube.com',
    badge: 'JEE / NEET',
  },
  {
    id: 'yt-gatesmashers',
    label: 'Gate Smashers',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCJihyK0A38SZ6SdJirEdIOw',
    kind: 'youtube',
    category: 'explainer',
    topics: ['CSandGATE', 'Python', 'ExamAlerts'],
    siteDomain: 'youtube.com',
    badge: 'CS & GATE',
  },
  {
    id: 'yt-corey',
    label: 'Corey Schafer',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCCezIgC97PvUuR4_gbFUs5g',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Python', 'CSandGATE', 'Tech'],
    siteDomain: 'youtube.com',
    badge: 'Python',
  },
  {
    id: 'yt-fireship',
    label: 'Fireship',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Python', 'Tech', 'CSandGATE'],
    siteDomain: 'youtube.com',
    badge: '100s Explainers',
  },
  {
    id: 'yt-veritasium',
    label: 'Veritasium',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Physics', 'Science', 'Calculus'],
    siteDomain: 'youtube.com',
    badge: 'Deep Dive',
  },
  {
    id: 'yt-2mp',
    label: 'Two Minute Papers',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCbfYPyITQ-7l4upoX8nvctg',
    kind: 'youtube',
    category: 'explainer',
    topics: ['Science', 'Tech', 'Python'],
    siteDomain: 'youtube.com',
    badge: 'Research Brief',
  },
  // Study-With-Me Ambient Stream Channel
  {
    id: 'yt-lofigirl',
    label: 'Lofi Girl',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSJ4gkVC6NrvII8umztf0Ow',
    kind: 'study-with-me',
    category: 'study-with-me',
    topics: ['CurrentAffairs', 'ExamAlerts', 'Physics', 'Calculus', 'Python', 'CSandGATE', 'OrganicChemistry', 'Biology', 'Science', 'Tech', 'History'],
    siteDomain: 'youtube.com',
    badge: 'Ambient Focus',
  },
  // Official Exam Alerts, Editorials & Reputable STEM/Tech RSS Feeds (verified live 200 XML OK)
  {
    id: 'rss-hindu-edu',
    label: 'The Hindu Education',
    url: 'https://www.thehindu.com/education/feeder/default.rss',
    kind: 'rss',
    category: 'exam-alert',
    topics: ['ExamAlerts', 'CurrentAffairs'],
    siteDomain: 'thehindu.com',
    badge: 'Exam & Career',
  },
  {
    id: 'rss-hindu-editorial',
    label: 'The Hindu Editorial',
    url: 'https://www.thehindu.com/opinion/editorial/feeder/default.rss',
    kind: 'rss',
    category: 'digest',
    topics: ['CurrentAffairs', 'History', 'ExamAlerts'],
    siteDomain: 'thehindu.com',
    badge: 'Editorial',
  },
  {
    id: 'rss-hindu-sci',
    label: 'The Hindu Science',
    url: 'https://www.thehindu.com/sci-tech/science/feeder/default.rss',
    kind: 'rss',
    category: 'digest',
    topics: ['Science', 'Biology', 'Physics', 'CurrentAffairs'],
    siteDomain: 'thehindu.com',
    badge: 'Science Digest',
  },
  {
    id: 'rss-bbc-science',
    label: 'BBC Science',
    url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
    kind: 'rss',
    category: 'digest',
    topics: ['Science', 'Biology', 'CurrentAffairs'],
    siteDomain: 'bbc.co.uk',
    badge: 'STEM News',
  },
  {
    id: 'rss-sciencedaily',
    label: 'ScienceDaily',
    url: 'https://www.sciencedaily.com/rss/all.xml',
    kind: 'rss',
    category: 'digest',
    topics: ['Science', 'Biology', 'OrganicChemistry', 'Physics'],
    siteDomain: 'sciencedaily.com',
    badge: 'Research',
  },
  {
    id: 'rss-quanta',
    label: 'Quanta Magazine',
    url: 'https://www.quantamagazine.org/feed/',
    kind: 'rss',
    category: 'digest',
    topics: ['Calculus', 'Physics', 'CSandGATE', 'Biology'],
    siteDomain: 'quantamagazine.org',
    badge: 'Deep STEM',
  },
  {
    id: 'rss-physorg',
    label: 'Phys.org',
    url: 'https://phys.org/rss-feed/',
    kind: 'rss',
    category: 'digest',
    topics: ['Physics', 'OrganicChemistry', 'Science'],
    siteDomain: 'phys.org',
    badge: 'Physics & Chem',
  },
  {
    id: 'rss-techcrunch',
    label: 'TechCrunch',
    url: 'https://techcrunch.com/feed/',
    kind: 'rss',
    category: 'digest',
    topics: ['Tech', 'Python', 'CurrentAffairs'],
    siteDomain: 'techcrunch.com',
    badge: 'Tech Digest',
  },
  {
    id: 'rss-mit-ai',
    label: 'MIT News AI',
    url: 'https://news.mit.edu/rss/topic/artificial-intelligence2',
    kind: 'rss',
    category: 'digest',
    topics: ['CSandGATE', 'Python', 'Tech', 'Science'],
    siteDomain: 'news.mit.edu',
    badge: 'MIT Brief',
  },
  {
    id: 'rss-ars',
    label: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    kind: 'rss',
    category: 'digest',
    topics: ['Tech', 'CSandGATE', 'Science'],
    siteDomain: 'arstechnica.com',
    badge: 'Deep Tech',
  },
];

const ALLOWLISTED_SOURCE_URLS = new Set(CURATED_STUDY_SOURCES.map((s) => s.url));
const FEED_CACHE = new Map<string, { expiresAt: number; items: StudyFeedItem[] }>();
const SUMMARY_CACHE = new Map<
  string,
  { expiresAt: number; bullets: string[]; chapters: Array<{ time: string; seconds: number; label: string }>; usedTranscript: boolean }
>();

const FEED_CACHE_TTL_MS = 10 * 60 * 1000;
const SUMMARY_CACHE_TTL_MS = 60 * 60 * 1000;
const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const STUDY_FEED_BODY_SCHEMA = z.object({
  topics: z.array(z.string().trim().min(1).max(40)).max(12).optional().default([]),
  section: z.enum(['daily', 'videos', 'study-with-me', 'news']).optional().default('daily'),
  dailyCap: z.number().int().min(10).max(15).optional().default(12),
  forceRefresh: z.boolean().optional().default(false),
});

const VIDEO_SUMMARY_SCHEMA = z.object({
  videoId: z.string().trim().regex(YOUTUBE_VIDEO_ID_RE, 'Invalid YouTube video ID'),
  title: z.string().trim().min(1).max(240),
  channel: z.string().trim().max(120).optional().default('YouTube Educator'),
  snippet: z.string().trim().max(800).optional().default(''),
});

const CURRENT_AFFAIRS_SCHEMA = z.object({
  headlines: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(240),
        source: z.string().trim().max(80),
        snippet: z.string().trim().max(400).optional(),
        url: z.string().trim().url().max(1000).optional(),
      })
    )
    .min(1)
    .max(10),
  topicFocus: z.string().trim().max(80).optional().default('Current Affairs & Exams'),
});

const MICRO_THREAD_SCHEMA = z.object({
  format: z.enum(['flashcard', 'cheatsheet']),
  topic: z.string().trim().min(1).max(80),
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeStudyTopic(raw: string): StudyTopicId | null {
  const cleaned = raw.replace(/^#/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const t of STUDY_TOPICS) {
    const k = t.id.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleaned === k) return t.id;
  }
  if (cleaned === 'cs' || cleaned === 'gate' || cleaned === 'dsa') return 'CSandGATE';
  if (cleaned === 'chem' || cleaned === 'organic' || cleaned === 'chemistry') return 'OrganicChemistry';
  if (cleaned === 'math' || cleaned === 'maths') return 'Calculus';
  if (cleaned === 'exams' || cleaned === 'exam' || cleaned === 'scholarships') return 'ExamAlerts';
  if (cleaned === 'news' || cleaned === 'editorial' || cleaned === 'current') return 'CurrentAffairs';
  if (cleaned === 'coding' || cleaned === 'programming') return 'Python';
  return null;
}

function formatSecTimestamp(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseTimeToSeconds(raw: string): number {
  const parts = raw
    .trim()
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

async function fetchAllowlistedSource(
  source: CuratedStudySource,
  limit = 4,
  forceRefresh = false
): Promise<StudyFeedItem[]> {
  if (!ALLOWLISTED_SOURCE_URLS.has(source.url)) return [];
  const now = Date.now();
  const cached = FEED_CACHE.get(source.id);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.items.slice(0, limit);
  }

  try {
    const res = await fetch(source.url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'KinichStudyFeed/1.0',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return cached?.items.slice(0, limit) || [];
    const xml = await res.text();
    if (xml.length > 2_500_000 || !/<(?:rss|feed|rdf:RDF|item|entry)[\s>]/i.test(xml)) {
      return cached?.items.slice(0, limit) || [];
    }

    const parsed = parseRssOrAtomXml(xml, {
      sourceLabel: source.label,
      topic: source.topics[0] || 'Science',
      kind: source.kind === 'rss' ? 'rss' : 'youtube',
      limit: Math.max(limit, 5),
    });

    const mapped: StudyFeedItem[] = parsed.items.map((item: ParsedFeedItem) => {
      const validVid = item.videoId && YOUTUBE_VIDEO_ID_RE.test(item.videoId) ? item.videoId : undefined;
      return {
        id: `${source.id}-${item.id}`,
        sourceId: source.id,
        sourceLabel: source.label,
        kind: source.kind,
        category: source.category,
        topics: source.topics,
        title: item.title,
        snippet: item.snippet,
        url: item.url,
        domain: source.siteDomain,
        author: item.author || source.label,
        thumbnailUrl: validVid ? `https://i.ytimg.com/vi/${validVid}/hqdefault.jpg` : item.thumbnailUrl,
        publishedAt: item.publishedAt,
        videoId: validVid,
        embedUrl: validVid
          ? `https://www.youtube-nocookie.com/embed/${validVid}?rel=0&modestbranding=1&iv_load_policy=3`
          : undefined,
      };
    });

    FEED_CACHE.set(source.id, { expiresAt: now + FEED_CACHE_TTL_MS, items: mapped });
    return mapped.slice(0, limit);
  } catch {
    return cached?.items.slice(0, limit) || [];
  }
}

function roundRobinInterleave(groups: StudyFeedItem[][], cap: number): StudyFeedItem[] {
  const out: StudyFeedItem[] = [];
  const seenUrls = new Set<string>();
  let index = 0;
  let progressed = true;
  while (out.length < cap && progressed) {
    progressed = false;
    for (const group of groups) {
      if (index < group.length && out.length < cap) {
        progressed = true;
        const item = group[index];
        if (!seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          out.push(item);
        }
      }
    }
    index += 1;
  }
  return out;
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err || 'AI request failed');
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg)) {
    return {
      status: 503,
      message: 'Please verify your Gemini API key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return {
      status: 429,
      message: 'AI summary quota is temporarily busy. Try again in a moment.',
    };
  }
  return {
    status: 502,
    message: 'Could not reach the AI summary service right now. Try again shortly.',
  };
}

export function registerStudyFeedRoutes(app: Express): void {
  // 1. Curated educational channels, news/exam RSS sources & topic filters
  app.get('/api/study-feed/sources', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      topics: STUDY_TOPICS,
      sources: CURATED_STUDY_SOURCES.map((s) => ({
        id: s.id,
        label: s.label,
        kind: s.kind,
        category: s.category,
        topics: s.topics,
        siteDomain: s.siteDomain,
        badge: s.badge,
      })),
    });
  });

  // 2. Distraction-free curated feed strictly capped at 10-15 items (no infinite scroll)
  app.post('/api/study-feed/feed', async (req: Request, res: Response) => {
    const parsed = STUDY_FEED_BODY_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid study feed request.' });
    }

    const { section, dailyCap, forceRefresh } = parsed.data;
    const requestedTopics = parsed.data.topics
      .map(normalizeStudyTopic)
      .filter((t): t is StudyTopicId => t !== null);
    const activeSet = new Set<StudyTopicId>(requestedTopics);

    let candidates = CURATED_STUDY_SOURCES.filter((src) => {
      if (section === 'videos') return src.kind === 'youtube';
      if (section === 'study-with-me') return src.kind === 'study-with-me';
      if (section === 'news') return src.kind === 'rss';
      return src.kind === 'youtube' || src.kind === 'rss';
    });

    if (activeSet.size > 0 && section !== 'study-with-me') {
      const topicMatched = candidates.filter((src) => src.topics.some((t) => activeSet.has(t)));
      if (topicMatched.length > 0) {
        candidates = topicMatched;
      }
    }

    // Keep concurrent upstream fetches lean and balanced
    const selectedSources =
      section === 'daily'
        ? [
            ...candidates.filter((c) => c.kind === 'youtube').slice(0, 4),
            ...candidates.filter((c) => c.category === 'exam-alert').slice(0, 2),
            ...candidates.filter((c) => c.category === 'digest').slice(0, 4),
          ]
        : candidates.slice(0, section === 'study-with-me' ? 2 : 8);

    const perSourceLimit = section === 'study-with-me' ? 6 : 3;
    const groups = await Promise.all(
      selectedSources.map((src) => fetchAllowlistedSource(src, perSourceLimit, forceRefresh))
    );

    // Sort items inside each source by recency before interleaving
    for (const g of groups) {
      g.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
    }

    const cap = section === 'study-with-me' ? Math.min(dailyCap, 6) : dailyCap;
    const items = roundRobinInterleave(groups, cap);

    return res.json({
      ok: true,
      section,
      dailyCap: cap,
      totalAvailable: items.length,
      sourcesUsed: selectedSources.map((s) => s.label),
      fetchedAt: Date.now(),
      items,
    });
  });

  // 3. AI-generated bulleted video summary & timestamped chapters (server-side Gemini Interactions API)
  app.post('/api/study-feed/video-summary', async (req: Request, res: Response) => {
    const parsed = VIDEO_SUMMARY_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid video summary request.' });
    }
    const { videoId, title, channel, snippet } = parsed.data;

    const cached = SUMMARY_CACHE.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({
        ok: true,
        videoId,
        bullets: cached.bullets,
        chapters: cached.chapters,
        usedTranscript: cached.usedTranscript,
        fromCache: true,
      });
    }

    const hasNipux = isNipuxConfigured();
    const ai = getGeminiClient();
    if (!hasNipux && !ai) {
      return res.status(503).json({
        ok: false,
        error: 'No AI key is configured on the server. Add NIPUX_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    let transcriptLines = '';
    let usedTranscript = false;
    try {
      const segs = await YoutubeTranscript.fetchTranscript(videoId);
      if (Array.isArray(segs) && segs.length > 0) {
        usedTranscript = true;
        // Sample evenly up to 90 transcript cues so context stays fast and accurate
        const step = Math.max(1, Math.floor(segs.length / 90));
        const sampled: string[] = [];
        for (let i = 0; i < segs.length; i += step) {
          const s = segs[i];
          const sec = Number(s?.offset ?? 0) > 5000 ? Math.floor(Number(s.offset) / 1000) : Math.floor(Number(s?.offset ?? 0));
          const text = String(s?.text || '').replace(/\s+/g, ' ').trim();
          if (text) sampled.push(`[${formatSecTimestamp(sec)}] ${text}`);
        }
        transcriptLines = sampled.join('\n').slice(0, 12000);
      }
    } catch {
      usedTranscript = false;
    }

    const prompt = usedTranscript
      ? `Summarize this educational YouTube video for a student who wants to skim before watching.\nTitle: ${title}\nChannel: ${channel}\nTimestamped Transcript:\n${transcriptLines}\n\nReturn 4 concise bullet takeaways and 4-5 timestamped chapter markers using the real timestamps from the transcript.`
      : `Create a study-preview guide for this educational YouTube video so a student can skim key concepts before watching.\nTitle: ${title}\nChannel: ${channel}\nDescription: ${snippet || 'No transcript available.'}\n\nReturn 4 concise bullet takeaways focusing on what to pay attention to, and 3-4 logical study checkpoints starting at 0:00 (clearly labeled as preview checkpoints rather than claiming exact transcript quotes).`;

    try {
      let data: {
        bullets?: string[];
        chapters?: Array<{ time: string; label: string }>;
      } | null = null;

      if (hasNipux) {
        data = await callNipuxJson<{
          bullets?: string[];
          chapters?: Array<{ time: string; label: string }>;
        }>({
          systemPrompt:
            'You are a concise study assistant. Produce crisp, accurate, zero-fluff academic bullets and chapter markers strictly grounded in the provided video info. JSON keys: bullets (string[]), chapters ({time: string, label: string}[]).',
          prompt,
          timeoutMs: 11_000,
          maxTokens: 900,
          reasoningEffort: 'none',
        });
      }

      if (!data && ai) {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'You are a concise study assistant. Produce crisp, accurate, zero-fluff academic bullets and chapter markers strictly grounded in the provided video info.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                bullets: {
                  type: 'array',
                  items: { type: 'string' },
                  description: '3 to 5 concise study takeaway bullets.',
                },
                chapters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      time: { type: 'string', description: 'Timestamp formatted like 0:00 or 4:20' },
                      label: { type: 'string', description: 'Short 3-8 word chapter label' },
                    },
                    required: ['time', 'label'],
                  },
                  description: '3 to 5 skimmable chapters.',
                },
              },
              required: ['bullets', 'chapters'],
            },
          },
        });
        data = JSON.parse((interaction.output_text || '').trim()) as {
          bullets?: string[];
          chapters?: Array<{ time: string; label: string }>;
        };
      }

      if (!data) {
        throw new Error('Could not generate video summary right now.');
      }

      const bullets = Array.isArray(data.bullets)
        ? data.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 5)
        : [];
      const chapters = Array.isArray(data.chapters)
        ? data.chapters
            .map((c) => {
              const time = String(c?.time || '0:00').trim().slice(0, 10);
              const label = String(c?.label || '').trim().slice(0, 90);
              return { time, seconds: parseTimeToSeconds(time), label };
            })
            .filter((c) => c.label.length > 0)
            .slice(0, 6)
        : [];

      SUMMARY_CACHE.set(videoId, {
        expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
        bullets,
        chapters,
        usedTranscript,
      });

      return res.json({ ok: true, videoId, bullets, chapters, usedTranscript, fromCache: false });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ ok: false, error: mapped.message });
    }
  });

  // 4. One-Minute Current Affairs bite-sized thread digest over live RSS headlines
  app.post('/api/study-feed/current-affairs', async (req: Request, res: Response) => {
    const parsed = CURRENT_AFFAIRS_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Provide at least one headline to summarize.' });
    }
    const hasNipux = isNipuxConfigured();
    const ai = getGeminiClient();
    if (!hasNipux && !ai) {
      return res.status(503).json({
        ok: false,
        error: 'No AI key is configured on the server. Add NIPUX_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const digestInput = parsed.data.headlines
      .map((h, i) => `${i + 1}. [${h.source}] ${h.title}${h.snippet ? ` — ${h.snippet}` : ''}`)
      .join('\n');

    const prompt = `Turn these verified news/exam headlines into a calm, distraction-free "One-Minute Current Affairs" micro-learning thread (3 to 5 connected short posts) focused on ${parsed.data.topicFocus}:\n\n${digestInput}`;

    try {
      let data: { title?: string; readTimeLabel?: string; posts?: unknown[] } | null = null;
      if (hasNipux) {
        data = await callNipuxJson<{ title?: string; readTimeLabel?: string; posts?: unknown[] }>({
          systemPrompt:
            'Write neutral, exam-ready, zero-clickbait current affairs cards designed for a 5-minute study break. Cite the source names inline. JSON keys: title (string), readTimeLabel (string), posts ({heading: string, body: string, examNote?: string}[]).',
          prompt,
          timeoutMs: 11_000,
          maxTokens: 1100,
          reasoningEffort: 'none',
        });
      }
      if (!data && ai) {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'Write neutral, exam-ready, zero-clickbait current affairs cards designed for a 5-minute study break. Cite the source names inline.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                readTimeLabel: { type: 'string' },
                posts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      heading: { type: 'string' },
                      body: { type: 'string' },
                      examNote: { type: 'string' },
                    },
                    required: ['heading', 'body'],
                  },
                },
              },
              required: ['title', 'posts'],
            },
          },
        });
        data = JSON.parse((interaction.output_text || '').trim());
      }
      if (!data) {
        throw new Error('Could not generate current affairs digest.');
      }
      return res.json({
        ok: true,
        title: String(data?.title || 'One-Minute Current Affairs').slice(0, 140),
        readTimeLabel: String(data?.readTimeLabel || '1 min read').slice(0, 32),
        posts: Array.isArray(data?.posts) ? data.posts.slice(0, 5) : [],
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ ok: false, error: mapped.message });
    }
  });

  // 5. Generate a fresh Flashcard Thread or Cheat-Sheet Carousel for any active study topic
  app.post('/api/study-feed/micro-thread', async (req: Request, res: Response) => {
    const parsed = MICRO_THREAD_SCHEMA.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid micro-thread request.' });
    }
    const hasNipux = isNipuxConfigured();
    const ai = getGeminiClient();
    if (!hasNipux && !ai) {
      return res.status(503).json({
        ok: false,
        error: 'No AI key is configured on the server. Add NIPUX_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const { format, topic } = parsed.data;
    const isFlashcard = format === 'flashcard';
    const prompt = isFlashcard
      ? `Create 1 high-yield exam practice Flashcard Thread on "${topic}". The first card asks a clear, challenging question; include 3 to 4 step-by-step reply cards explaining the solution cleanly, plus a short concise takeaway for the final answer.`
      : `Create 1 crisp Cheat-Sheet Carousel on "${topic}" broken into 4 to 5 digestible swipeable cards (formulas, key vocabulary, reaction rules, or historical timeline milestones).`;

    try {
      let data: Record<string, unknown> | null = null;
      if (hasNipux) {
        data = await callNipuxJson<Record<string, unknown>>({
          systemPrompt: isFlashcard
            ? 'You create crisp, accurate academic micro-learning threads for focused students. Keep each card under 35 words. Avoid filler. JSON keys: title (string), question (string), hint (string), steps ({label: string, text: string}[]), answer (string).'
            : 'You create crisp, accurate academic micro-learning threads for focused students. Keep each card under 35 words. Avoid filler. JSON keys: title (string), subtitle (string), slides ({label: string, formulaOrTerm: string, explanation: string}[]).',
          prompt,
          timeoutMs: 11_000,
          maxTokens: 1100,
          reasoningEffort: 'none',
        });
      }
      if (!data && ai) {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'You create crisp, accurate academic micro-learning threads for focused students. Keep each card under 35 words. Avoid filler.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: isFlashcard
              ? {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    question: { type: 'string' },
                    hint: { type: 'string' },
                    steps: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string' },
                          text: { type: 'string' },
                        },
                        required: ['label', 'text'],
                      },
                    },
                    answer: { type: 'string' },
                  },
                  required: ['title', 'question', 'steps', 'answer'],
                }
              : {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    subtitle: { type: 'string' },
                    slides: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string' },
                          formulaOrTerm: { type: 'string' },
                          explanation: { type: 'string' },
                        },
                        required: ['label', 'formulaOrTerm', 'explanation'],
                      },
                    },
                  },
                  required: ['title', 'slides'],
                },
          },
        });
        data = JSON.parse((interaction.output_text || '').trim());
      }
      if (!data) {
        throw new Error('Could not generate study micro-thread.');
      }
      return res.json({ ok: true, format, topic, thread: data });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ ok: false, error: mapped.message });
    }
  });
}
