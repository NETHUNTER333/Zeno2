import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { callAgentLlm } from './agentFramework';
import { isGeminiAuthBlocked } from './aiSdkModels';
import { searchScholarlyLiterature, searchWebReliable } from './searchProviders';
import { extractUrlContent } from './urlExtractor';

const FEYNMAN_SCHEMA = z.object({
  topic: z.string().trim().min(2).max(200),
  examName: z.string().trim().max(120).optional().default(''),
  explanation: z.string().trim().min(10).max(5000),
  sourceContext: z.string().max(5000).optional().default(''),
});

const PREREQUISITE_SCHEMA = z.object({
  topic: z.string().trim().min(2).max(200),
  examName: z.string().trim().max(120).optional().default(''),
  sourceContext: z.string().max(4000).optional().default(''),
});

const VIVA_SCHEMA = z.object({
  topic: z.string().trim().min(2).max(200),
  examName: z.string().trim().max(120).optional().default(''),
  mode: z.enum(['start', 'reply', 'finish']).default('start'),
  difficulty: z.enum(['foundation', 'exam', 'hard']).optional().default('exam'),
  turns: z
    .array(
      z.object({
        role: z.enum(['examiner', 'student']),
        text: z.string().min(1).max(2500),
      })
    )
    .max(16)
    .optional()
    .default([]),
  sourceContext: z.string().max(4000).optional().default(''),
});

const VISION_EXTRACT_SCHEMA = z.object({
  imageDataUrl: z.string().min(30).max(7_500_000),
  hint: z.string().trim().max(240).optional().default(''),
});

const RESEARCH_SCHEMA = z.object({
  query: z.string().trim().min(2).max(240),
  examName: z.string().trim().max(120).optional().default(''),
  level: z.enum(['school', 'national', 'international', 'university', 'certification']).optional().default('national'),
  includeScholarly: z.boolean().optional().default(true),
  maxExtractSources: z.number().int().min(0).max(4).optional().default(3),
});

const EXTRACT_SCHEMA = z.object({
  url: z.string().trim().min(8).max(2048),
});

const MOCK_TEST_SCHEMA = z.object({
  topic: z.string().trim().min(2).max(240),
  examName: z.string().trim().max(120).optional().default(''),
  difficulty: z.enum(['foundation', 'exam', 'hard']).optional().default('exam'),
  questionCount: z.number().int().min(3).max(20).optional().default(10),
  negativeMarking: z.boolean().optional().default(false),
  focusTopics: z.array(z.string().trim().min(1).max(120)).max(8).optional().default([]),
  sourceContext: z.string().max(18000).optional().default(''),
  sourceYears: z.array(z.number().int().min(1990).max(2030)).max(12).optional().default([]),
  sourceCount: z.number().int().min(0).max(50).optional().default(0),
});

interface DiscoveredResource {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  kind: 'pdf' | 'paper' | 'notes' | 'past_paper' | 'syllabus';
  extractedText?: string;
  extractedTitle?: string;
  extractedPages?: number;
  extracted?: boolean;
  // Audit metadata
  examYear?: number;
  yearRange?: string;
  auditedAt: number;
  status: 'verified' | 'reachable' | 'unverified';
  wordCount?: number;
  readMinutes?: number;
  usefulnessScore: number;
  usefulnessLabel: 'Essential' | 'High value' | 'Supplementary' | 'Dated';
  bestFor: string;
  usefulnessReason: string;
  hasSolutions?: boolean;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractDomain(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function classifyResourceKind(url: string, title: string, snippet: string): DiscoveredResource['kind'] {
  const lowerUrl = url.toLowerCase();
  const text = `${title} ${snippet}`.toLowerCase();
  if (
    /\.pdf(\?|#|$)/i.test(lowerUrl) ||
    /arxiv\.org\/pdf\//i.test(lowerUrl) ||
    /filetype:pdf|download\s+pdf|\[pdf\]/i.test(text)
  ) {
    return 'pdf';
  }
  if (/arxiv\.org|pubmed|pmc\.ncbi|nature\.com|sciencedirect|springer|ieee\.org|doi\.org|semanticscholar/i.test(lowerUrl)) {
    return 'paper';
  }
  if (/previous\s+year|past\s+paper|pyq|question\s+paper|sample\s+paper|mock\s+test|solved\s+paper/i.test(text)) {
    return 'past_paper';
  }
  if (/syllabus|exam\s+pattern|official\s+guide|curriculum|blueprint/i.test(text)) {
    return 'syllabus';
  }
  return 'notes';
}

function parseJsonFromLlm(raw: string): any | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function stripBoilerplateText(raw: string, maxLen = 4500): string {
  return String(raw || '')
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

function detectExamYears(text: string): { year?: number; yearRange?: string } {
  const maxYear = new Date().getFullYear() + 1;
  const matches = Array.from(String(text || '').matchAll(/\b(199\d|20[0-2]\d|2030)\b/g))
    .map((m) => Number(m[1]))
    .filter((y) => y >= 1995 && y <= maxYear);
  if (matches.length === 0) return {};
  const unique = Array.from(new Set(matches)).sort((a, b) => a - b);
  const latest = unique[unique.length - 1];
  const earliest = unique[0];
  return {
    year: latest,
    yearRange: unique.length > 1 && latest - earliest >= 1 && latest - earliest <= 20 ? `${earliest}–${latest}` : String(latest),
  };
}

function estimateReadMinutes(text?: string, pages?: number): { wordCount?: number; readMinutes?: number } {
  if (text && text.trim()) {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const fromWords = Math.max(1, Math.round(words / 200));
    const fromPages = pages && pages > 0 ? Math.max(fromWords, Math.round(pages * 2)) : fromWords;
    return { wordCount: words, readMinutes: fromPages };
  }
  if (pages && pages > 0) {
    return { readMinutes: Math.max(1, Math.round(pages * 2.5)) };
  }
  return {};
}

function auditResource(resource: DiscoveredResource): DiscoveredResource {
  const nowYear = new Date().getFullYear();
  const combined = `${resource.title} ${resource.snippet} ${resource.url} ${resource.extractedText?.slice(0, 1200) || ''}`;
  const detected = detectExamYears(combined);
  const year = detected.year ?? resource.examYear;
  const yearRange = detected.yearRange ?? resource.yearRange;
  const hasSolutions = /\b(solved|solution|solutions|answer\s*key|worked\s*example|explanations?|marking\s*scheme|rubric)\b/i.test(combined);
  const isOfficial = /\.(gov|edu|ac\.[a-z]{2}|nic\.in|org)\b/i.test(resource.domain) || /ncert|mit\.edu|openstax|collegeboard|ets\.org|nta\.ac|upsc|arxiv|pubmed|pmc\.ncbi/i.test(resource.domain);

  const readStats = estimateReadMinutes(resource.extractedText, resource.extractedPages);

  let score = 45;
  if (resource.kind === 'past_paper') score += 20;
  else if (resource.kind === 'syllabus') score += 16;
  else if (resource.kind === 'pdf') score += 14;
  else if (resource.kind === 'paper') score += 12;
  else score += 6;

  if (hasSolutions) score += 12;
  if (isOfficial) score += 10;
  if (resource.extracted) score += 8;

  if (year) {
    const age = nowYear - year;
    if (age <= 2) score += 12;
    else if (age <= 4) score += 6;
    else if (age >= 7) score -= 14;
  }

  score = Math.max(20, Math.min(99, score));

  let usefulnessLabel: DiscoveredResource['usefulnessLabel'] = 'Supplementary';
  if (year && nowYear - year >= 7 && resource.kind !== 'paper') {
    usefulnessLabel = 'Dated';
  } else if (score >= 82) {
    usefulnessLabel = 'Essential';
  } else if (score >= 66) {
    usefulnessLabel = 'High value';
  }

  let bestFor = 'Concept review';
  if (resource.kind === 'past_paper') bestFor = hasSolutions ? 'Timed mock + checking answers' : 'Timed exam practice';
  else if (resource.kind === 'syllabus') bestFor = 'Mapping what to study';
  else if (resource.kind === 'paper') bestFor = 'Deep technical reference';
  else if (resource.kind === 'pdf') bestFor = hasSolutions ? 'Notes & worked problems' : 'Structured reading & mock prep';

  const reasons: string[] = [];
  if (year) {
    const age = nowYear - year;
    reasons.push(age <= 2 ? `Recent ${yearRange || year}` : age >= 7 ? `Older (${yearRange || year})` : `${yearRange || year}`);
  } else {
    reasons.push('Year not listed');
  }
  if (isOfficial) reasons.push('trusted academic/official domain');
  if (hasSolutions) reasons.push('includes solutions/keys');
  if (resource.extracted) reasons.push('text verified & extracted');
  const usefulnessReason =
    reasons.length > 0
      ? `${reasons[0][0].toUpperCase()}${reasons[0].slice(1)}${reasons.length > 1 ? ` · ${reasons.slice(1).join(' · ')}` : ''}.`
      : 'General reference for mock test grounding.';

  return {
    ...resource,
    examYear: year,
    yearRange,
    auditedAt: Date.now(),
    status: resource.extracted ? 'verified' : resource.domain ? 'reachable' : 'unverified',
    wordCount: readStats.wordCount ?? resource.wordCount,
    readMinutes: readStats.readMinutes ?? (resource.kind === 'past_paper' ? 45 : resource.kind === 'pdf' ? 15 : 8),
    usefulnessScore: score,
    usefulnessLabel,
    bestFor,
    usefulnessReason,
    hasSolutions,
  };
}

export function registerExamPrepAgentRoutes(app: Express): void {
  // 1. Live Exam Research & PDF / Notes Browser Agent
  app.post('/api/study/exam-agent/research', async (req: Request, res: Response) => {
    const parsed = RESEARCH_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid exam or study topic.' });
    }

    const { query, examName, level, includeScholarly, maxExtractSources } = parsed.data;
    const examPrefix = examName ? `${examName} ` : '';
    const baseTopic = `${examPrefix}${query}`.trim();

    const searchQueries = [
      `${baseTopic} notes pdf filetype:pdf`,
      `${baseTopic} previous year question paper syllabus solved pdf`,
      `${baseTopic} complete study guide key concepts`,
    ];

    try {
      const searchTasks: Array<Promise<Array<{ title: string; url: string; snippet: string }>>> = searchQueries.map(
        async (q) => {
          try {
            const outcome = await searchWebReliable(q, 'organic', false);
            return (outcome?.results || [])
              .filter((r) => r?.url && isSafeHttpUrl(r.url))
              .slice(0, 8)
              .map((r) => ({
                title: String(r.title || '').trim(),
                url: String(r.url || '').trim(),
                snippet: String(r.snippet || '').trim(),
              }));
          } catch {
            return [];
          }
        }
      );

      if (includeScholarly) {
        searchTasks.push(
          (async () => {
            try {
              const papers = await searchScholarlyLiterature(baseTopic);
              return (Array.isArray(papers) ? papers : [])
                .filter((p: any) => (p?.url || p?.link) && isSafeHttpUrl(p.url || p.link))
                .slice(0, 5)
                .map((p: any) => ({
                  title: String(p.title || '').trim(),
                  url: String(p.url || p.link || '').trim(),
                  snippet: String(p.snippet || p.abstract || '').trim(),
                }));
            } catch {
              return [];
            }
          })()
        );
      }

      const batches = await Promise.all(searchTasks);
      const seenUrls = new Set<string>();
      const resources: DiscoveredResource[] = [];

      for (const batch of batches) {
        for (const item of batch) {
          const normalized = item.url.split('#')[0].replace(/\/$/, '');
          if (!normalized || seenUrls.has(normalized) || !item.title) continue;
          seenUrls.add(normalized);
          const initial = {
            id: `res_${resources.length + 1}_${Date.now().toString(36)}`,
            title: item.title.slice(0, 180),
            url: item.url,
            domain: extractDomain(item.url),
            snippet: item.snippet.slice(0, 320),
            kind: classifyResourceKind(item.url, item.title, item.snippet),
            auditedAt: Date.now(),
            status: 'reachable' as const,
            usefulnessScore: 50,
            usefulnessLabel: 'Supplementary' as const,
            bestFor: 'Concept review',
            usefulnessReason: '',
          };
          resources.push(auditResource(initial));
          if (resources.length >= 16) break;
        }
        if (resources.length >= 16) break;
      }

      // Prioritize real PDFs, syllabus, past papers, and scholarly papers first
      const kindRank: Record<DiscoveredResource['kind'], number> = {
        pdf: 0,
        past_paper: 1,
        syllabus: 2,
        paper: 3,
        notes: 4,
      };
      resources.sort((a, b) => kindRank[a.kind] - kindRank[b.kind] || b.usefulnessScore - a.usefulnessScore);

      // Clean-Markdown / PDF extraction step (Firecrawl / Crawl4AI style, SSRF-safe)
      const toExtract = resources.slice(0, maxExtractSources);
      await Promise.all(
        toExtract.map(async (resource, idx) => {
          try {
            const extracted = await extractUrlContent(resource.url, 8500);
            if (extracted?.ok && extracted.content && extracted.content.trim().length > 140) {
              resource.extracted = true;
              resource.extractedTitle = String(extracted.title || resource.title).slice(0, 180);
              resource.extractedText = stripBoilerplateText(extracted.content, 4800);
              if (typeof (extracted as any).pageCount === 'number') {
                resource.extractedPages = (extracted as any).pageCount;
              }
              resources[idx] = auditResource(resource);
            } else {
              resource.status = 'unverified';
            }
          } catch {
            resource.status = 'unverified';
          }
        })
      );

      // Re-sort slightly favoring verified & high usefulness
      resources.sort((a, b) => b.usefulnessScore - a.usefulnessScore || kindRank[a.kind] - kindRank[b.kind]);

      const sourceDigest = resources
        .slice(0, 8)
        .map((r, i) => {
          const body = r.extractedText ? `\nExcerpt: ${r.extractedText.slice(0, 1400)}` : '';
          return `[${i + 1}] (${r.kind.toUpperCase()}) ${r.title} — ${r.domain}\nSnippet: ${r.snippet}${body}`;
        })
        .join('\n\n');

      const llmRes = await callAgentLlm({
        responseMimeType: 'application/json',
        preferredProvider: 'flm/auto',
        timeoutMs: 14000,
        systemPrompt: [
          'You are an expert exam preparation researcher for national and international exams (JEE, NEET, UPSC, GATE, SAT, ACT, MCAT, GRE, GMAT, IELTS, TOEFL, IB, AP, A-Levels, USMLE, LSAT, university exams).',
          'Synthesize a crisp, high-yield study brief strictly from the real search results and extracted PDF/page excerpts provided.',
          'Return ONLY valid JSON matching this exact shape:',
          '{',
          '  "summary": "2-3 concise sentences explaining the topic scope and exam relevance.",',
          '  "examPattern": "Short note on how this topic is typically tested (or general study scope).",',
          '  "keyConcepts": [',
          '    { "title": "Concept name", "explanation": "Clear 1-2 sentence explanation with formula/fact if relevant.", "weightage": "High|Medium|Core" }',
          '  ],',
          '  "subTopics": ["Sub-topic 1", "Sub-topic 2", "Sub-topic 3", "Sub-topic 4", "Sub-topic 5"],',
          '  "studyTips": ["Concrete exam tip 1", "Concrete exam tip 2", "Concrete exam tip 3"]',
          '}',
          'Do NOT fabricate URLs. Keep explanations accurate, concise, and exam-ready.',
        ].join('\n'),
        prompt: [
          `Target exam: ${examName || 'General / Competitive Exam'} (${level} level)`,
          `Topic: ${query}`,
          '',
          sourceDigest ? `Verified web & PDF sources:\n${sourceDigest}` : 'No live excerpts returned; provide an accurate structured syllabus brief for this topic.',
        ].join('\n'),
      });

      const briefRaw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
      const brief = {
        summary:
          typeof briefRaw?.summary === 'string' && briefRaw.summary.trim()
            ? briefRaw.summary.trim()
            : `Study research brief for ${baseTopic}. Open any of the discovered PDFs or notes below to extract full text or launch a timed mock test.`,
        examPattern:
          typeof briefRaw?.examPattern === 'string' ? briefRaw.examPattern.trim() : '',
        keyConcepts: Array.isArray(briefRaw?.keyConcepts)
          ? briefRaw.keyConcepts
              .filter((c: any) => c && typeof c.title === 'string' && typeof c.explanation === 'string')
              .slice(0, 8)
              .map((c: any) => ({
                title: String(c.title).trim().slice(0, 120),
                explanation: String(c.explanation).trim().slice(0, 500),
                weightage: ['High', 'Medium', 'Core'].includes(c.weightage) ? c.weightage : 'Core',
              }))
          : [],
        subTopics: Array.isArray(briefRaw?.subTopics)
          ? briefRaw.subTopics
              .filter((s: any) => typeof s === 'string' && s.trim())
              .map((s: string) => s.trim().slice(0, 90))
              .slice(0, 8)
          : [query],
        studyTips: Array.isArray(briefRaw?.studyTips)
          ? briefRaw.studyTips
              .filter((t: any) => typeof t === 'string' && t.trim())
              .map((t: string) => t.trim().slice(0, 260))
              .slice(0, 5)
          : [],
      };

      const pdfCount = resources.filter((r) => r.kind === 'pdf' || r.kind === 'paper').length;
      const pastPaperCount = resources.filter((r) => r.kind === 'past_paper').length;
      const extractedCount = resources.filter((r) => r.extracted).length;
      const verifiedCount = resources.filter((r) => r.status === 'verified').length;
      const years = Array.from(new Set(resources.map((r) => r.examYear).filter((y): y is number => typeof y === 'number'))).sort((a, b) => a - b);
      const totalReadMinutes = resources.slice(0, 8).reduce((sum, r) => sum + (r.readMinutes || 0), 0);
      const auditedAt = Date.now();

      return res.json({
        ok: true,
        query,
        examName,
        level,
        brief,
        resources,
        stats: {
          totalSources: resources.length,
          pdfCount,
          pastPaperCount,
          extractedCount,
          verifiedCount,
          yearsCovered: years,
          yearRange: years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years.length === 1 ? String(years[0]) : undefined,
          totalReadMinutes,
          researchedAt: auditedAt,
          auditedAt,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Research agent failed. Please try again.',
      });
    }
  });

  // 2. Safe On-Demand PDF / Study Page Extractor (Read inside app)
  app.post('/api/study/exam-agent/extract', async (req: Request, res: Response) => {
    const parsed = EXTRACT_SCHEMA.safeParse(req.body);
    if (!parsed.success || !isSafeHttpUrl(parsed.data.url)) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid public http(s) URL.' });
    }

    try {
      const extracted = await extractUrlContent(parsed.data.url, 12000);
      if (!extracted?.ok || !extracted.content?.trim()) {
        return res.status(422).json({
          ok: false,
          error: extracted?.error || 'Could not extract readable text from this link. Try opening it directly.',
        });
      }

      const cleaned = stripBoilerplateText(extracted.content, 16000);
      const pageCount = typeof (extracted as any).pageCount === 'number' ? (extracted as any).pageCount : undefined;
      const readStats = estimateReadMinutes(cleaned, pageCount);
      const yearInfo = detectExamYears(`${extracted.title || ''} ${parsed.data.url} ${cleaned.slice(0, 1500)}`);

      return res.json({
        ok: true,
        url: parsed.data.url,
        title: String(extracted.title || extractDomain(parsed.data.url)).slice(0, 180),
        sourceType: extracted.sourceType || 'article',
        content: cleaned,
        pageCount,
        wordCount: readStats.wordCount,
        readMinutes: readStats.readMinutes,
        examYear: yearInfo.year,
        yearRange: yearInfo.yearRange,
        auditedAt: Date.now(),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to read document.',
      });
    }
  });

  // 3. Exam-Authentic Timed Mock Test Generator (fast parallel batches to avoid gateway timeouts)
  app.post('/api/study/exam-agent/mock-test', async (req: Request, res: Response) => {
    const parsed = MOCK_TEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid mock test settings.' });
    }

    const { topic, examName, difficulty, questionCount, negativeMarking, focusTopics, sourceContext } = parsed.data;
    const examLabel = examName ? `${examName} — ${topic}` : topic;
    const difficultyGuide =
      difficulty === 'foundation'
        ? 'clear conceptual & definition-level questions to build accuracy'
        : difficulty === 'hard'
        ? 'challenging multi-step application, edge-case, and trap-option questions matching top-percentile exam difficulty'
        : 'realistic national/international exam standard questions balancing concept recall and analytical reasoning';

    const trimmedContext = sourceContext.trim().slice(0, 4200);
    const maxPerBatch = 7;
    const batchSizes: number[] = [];
    let remaining = questionCount;
    while (remaining > 0) {
      const size = Math.min(maxPerBatch, remaining);
      batchSizes.push(size);
      remaining -= size;
    }

    const runBatch = async (size: number, batchIdx: number) => {
      const llmRes = await callAgentLlm({
        responseMimeType: 'application/json',
        preferredProvider: 'flm/auto',
        timeoutMs: 14000,
        systemPrompt: [
          'You are an exam paper setter creating high-accuracy multiple-choice mock tests.',
          'Output ONLY valid JSON matching this exact schema:',
          '{',
          '  "title": "Short Mock Test Title",',
          '  "questions": [',
          '    {',
          '      "topic": "Specific sub-topic (2-4 words)",',
          '      "difficulty": "foundation|exam|hard",',
          '      "question": "Clear question text.",',
          '      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],',
          '      "correctIndex": 0,',
          '      "explanation": "Concise explanation of why the correct option is right.",',
          '      "sourceHint": "Short source label"',
          '    }',
          '  ]',
          '}',
          'Rules: exactly 4 distinct options per question, vary correctIndex (0-3), no "A)" prefixes, keep explanations concise.',
        ].join('\n'),
        prompt: [
          `Create exactly ${size} unique multiple-choice questions (set ${batchIdx + 1}/${batchSizes.length}) for: ${examLabel}.`,
          `Difficulty: ${difficulty} (${difficultyGuide}).`,
          negativeMarking ? 'Include realistic exam distractors (negative marking enabled).' : '',
          focusTopics.length > 0 ? `Prioritize these sub-topics: ${focusTopics.join(', ')}.` : '',
          batchIdx > 0 ? `Cover different angles/sub-topics than set 1 so questions do not repeat.` : '',
          trimmedContext ? `Reference excerpts:\n${trimmedContext}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      });
      const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
      return {
        title: typeof raw?.title === 'string' ? raw.title.trim() : '',
        questions: Array.isArray(raw?.questions) ? raw.questions : [],
      };
    };

    try {
      const batchPromise = Promise.allSettled(batchSizes.map((size, idx) => runBatch(size, idx)));
      const deadlinePromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Mock test generation timed out. Try 5 or 10 questions.')), 24000)
      );

      const settled = await Promise.race([batchPromise, deadlinePromise]);
      let detectedTitle = '';
      const seenPrompts = new Set<string>();
      const questions: Array<{
        id: string;
        topic: string;
        difficulty: 'foundation' | 'exam' | 'hard';
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
        sourceHint: string;
      }> = [];

      for (const item of settled) {
        if (item.status !== 'fulfilled' || !item.value) continue;
        if (!detectedTitle && item.value.title) detectedTitle = item.value.title;
        for (const q of item.value.questions) {
          const options = Array.isArray(q?.options)
            ? q.options
                .map((o: any) => String(o || '').replace(/^[A-D][).:\-]\s*/i, '').trim())
                .filter(Boolean)
                .slice(0, 4)
            : [];
          const qText = String(q?.question || '').trim();
          const normKey = qText.toLowerCase().slice(0, 90);
          if (!qText || options.length !== 4 || seenPrompts.has(normKey)) continue;
          seenPrompts.add(normKey);
          const correctIndex =
            Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 ? q.correctIndex : 0;
          questions.push({
            id: `mq_${Date.now().toString(36)}_${questions.length}`,
            topic: String(q.topic || topic).trim().slice(0, 80),
            difficulty: ['foundation', 'exam', 'hard'].includes(q.difficulty) ? q.difficulty : difficulty,
            question: qText.slice(0, 1200),
            options,
            correctIndex,
            explanation: String(q.explanation || 'Review the core concept from your study notes.').trim().slice(0, 900),
            sourceHint: String(q.sourceHint || 'Exam syllabus').trim().slice(0, 80),
          });
          if (questions.length >= questionCount) break;
        }
        if (questions.length >= questionCount) break;
      }

      if (questions.length === 0) {
        return res.status(502).json({
          ok: false,
          error: 'Could not generate questions right now. Please try again with fewer questions.',
        });
      }

      return res.json({
        ok: true,
        title: detectedTitle ? detectedTitle.slice(0, 120) : `${examLabel} Mock Test`,
        topic,
        examName,
        difficulty,
        negativeMarking,
        durationMinutes: Math.max(5, Math.ceil(questions.length * 1.5)),
        questions,
        generatedAt: Date.now(),
        sourceYears: parsed.data.sourceYears || [],
        sourceCount: parsed.data.sourceCount || 0,
      });
    } catch (err: any) {
      return res.status(504).json({
        ok: false,
        error: err?.message || 'Mock test generation took too long. Please try again.',
      });
    }
  });

  // 4. Feynman "Teach It Back" Active Recall Grader
  app.post('/api/study/exam-agent/feynman', async (req: Request, res: Response) => {
    const parsed = FEYNMAN_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Write at least a short sentence explaining the topic.' });
    }
    const { topic, examName, explanation, sourceContext } = parsed.data;
    const examLabel = examName ? `${examName} — ${topic}` : topic;

    try {
      const llmRes = await callAgentLlm({
        responseMimeType: 'application/json',
        preferredProvider: 'flm/auto',
        timeoutMs: 15000,
        systemPrompt: [
          'You are a sharp, encouraging exam grader evaluating a student using the Feynman Technique (teaching a concept in their own words).',
          'Grade honestly — do NOT flatter vague or incomplete answers. Spot real conceptual gaps and missing exam-critical terms.',
          'Output ONLY valid JSON matching this exact shape:',
          '{',
          '  "scorePct": 0,',
          '  "clarityPct": 0,',
          '  "accuracyPct": 0,',
          '  "completenessPct": 0,',
          '  "verdict": "One concise honest sentence summarizing their mastery.",',
          '  "nailed": ["Specific thing they explained accurately"],',
          '  "gaps": ["Exact misconception, logic gap, or skipped step"],',
          '  "missingTerms": ["Key exam term or formula missing"],',
          '  "modelAnswer": "Tight, crystal-clear 3-5 sentence explanation that scores 100%."',
          '}',
          'All percentages must be integers 0-100.',
        ].join('\n'),
        prompt: [
          `Topic: ${examLabel}`,
          sourceContext.trim() ? `Reference notes:\n${sourceContext.trim().slice(0, 3500)}` : '',
          `Student's explanation:\n"""${explanation}"""`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      });

      const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
      if (!raw || typeof raw.scorePct !== 'number') {
        return res.status(502).json({ ok: false, error: 'Could not grade your explanation right now. Please try again.' });
      }
      const clampPct = (v: any, fb = 50) =>
        Number.isFinite(Number(v)) ? Math.round(Math.max(0, Math.min(100, Number(v)))) : fb;
      const toStrList = (arr: any, max = 5) =>
        Array.isArray(arr)
          ? arr
              .filter((x) => typeof x === 'string' && x.trim())
              .map((x: string) => x.trim().slice(0, 260))
              .slice(0, max)
          : [];

      return res.json({
        ok: true,
        topic,
        examName,
        scorePct: clampPct(raw.scorePct),
        clarityPct: clampPct(raw.clarityPct, clampPct(raw.scorePct)),
        accuracyPct: clampPct(raw.accuracyPct, clampPct(raw.scorePct)),
        completenessPct: clampPct(raw.completenessPct, clampPct(raw.scorePct)),
        verdict: typeof raw.verdict === 'string' ? raw.verdict.trim().slice(0, 280) : 'Good active recall attempt.',
        nailed: toStrList(raw.nailed, 5),
        gaps: toStrList(raw.gaps, 5),
        missingTerms: toStrList(raw.missingTerms, 6),
        modelAnswer: typeof raw.modelAnswer === 'string' ? raw.modelAnswer.trim().slice(0, 1400) : '',
      });
    } catch (err: any) {
      return res.status(504).json({ ok: false, error: err?.message || 'Grading timed out. Please try again.' });
    }
  });

  // 5. Prerequisite Weak-Spot Knowledge Graph
  app.post('/api/study/exam-agent/prerequisites', async (req: Request, res: Response) => {
    const parsed = PREREQUISITE_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid topic.' });
    }
    const { topic, examName, sourceContext } = parsed.data;
    const examLabel = examName ? `${examName} — ${topic}` : topic;

    try {
      const llmRes = await callAgentLlm({
        responseMimeType: 'application/json',
        preferredProvider: 'flm/auto',
        timeoutMs: 14000,
        systemPrompt: [
          'You build clean prerequisite dependency maps for mastery learning (DAG from foundations -> core concepts -> exam applications).',
          'Output ONLY valid JSON matching this exact shape:',
          '{',
          '  "nodes": [',
          '    {',
          '      "id": "short-slug",',
          '      "title": "2-4 Word Concept",',
          '      "tier": "foundation|core|application",',
          '      "whyItMatters": "1 concise sentence explaining why this unlocks the next concept.",',
          '      "dependsOn": ["earlier-slug"]',
          '    }',
          '  ]',
          '}',
          'Rules: 6 to 9 nodes total (2-3 foundation, 2-3 core, 2-3 application). Every dependsOn id must reference an earlier node id. Keep titles short and exam-accurate.',
        ].join('\n'),
        prompt: [
          `Build the prerequisite learning map for: ${examLabel}`,
          sourceContext.trim() ? `Context:\n${sourceContext.trim().slice(0, 2600)}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      });

      const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
      const rawNodes: any[] = Array.isArray(raw?.nodes) ? raw.nodes : [];
      const validIds = new Set<string>();
      const nodes = rawNodes
        .slice(0, 10)
        .map((n, idx) => {
          const title = String(n?.title || '').trim().slice(0, 60);
          if (!title) return null;
          const id = String(n?.id || `node-${idx + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .slice(0, 32);
          const tier: 'foundation' | 'core' | 'application' =
            n?.tier === 'foundation' || n?.tier === 'core' || n?.tier === 'application'
              ? n.tier
              : idx < 3
              ? 'foundation'
              : idx < 6
              ? 'core'
              : 'application';
          const dependsOn = Array.isArray(n?.dependsOn)
            ? n.dependsOn
                .map((d: any) => String(d || '').toLowerCase().trim())
                .filter((d: string) => validIds.has(d))
                .slice(0, 3)
            : [];
          validIds.add(id);
          return {
            id,
            title,
            tier,
            whyItMatters: String(n?.whyItMatters || '').trim().slice(0, 220),
            dependsOn,
          };
        })
        .filter((n): n is NonNullable<typeof n> => Boolean(n));

      if (nodes.length < 3) {
        return res.status(502).json({ ok: false, error: 'Could not build prerequisite map. Please try again.' });
      }

      return res.json({ ok: true, topic, examName, nodes });
    } catch (err: any) {
      return res.status(504).json({ ok: false, error: err?.message || 'Skill map generation timed out.' });
    }
  });

  // 6. Interactive Oral Exam / Viva Examiner (turn-by-turn probing)
  app.post('/api/study/exam-agent/viva', async (req: Request, res: Response) => {
    const parsed = VIVA_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Invalid viva request.' });
    }
    const { topic, examName, mode, difficulty, turns, sourceContext } = parsed.data;
    const examLabel = examName ? `${examName} — ${topic}` : topic;
    const transcript = turns
      .map((t) => `${t.role === 'examiner' ? 'Examiner' : 'Student'}: ${t.text}`)
      .join('\n\n');

    try {
      if (mode === 'finish') {
        const llmRes = await callAgentLlm({
          responseMimeType: 'application/json',
          preferredProvider: 'flm/auto',
          timeoutMs: 14000,
          systemPrompt: [
            'You are a fair, tough oral examiner concluding a viva exam.',
            'Output ONLY valid JSON:',
            '{ "finalFeedback": "2-3 concise sentences summarizing strengths, weak reasoning, and exact next study focus.", "overallScorePct": 0 }',
          ].join('\n'),
          prompt: `Topic: ${examLabel} (${difficulty})\n\nTranscript:\n${transcript || 'No answers recorded.'}`,
        });
        const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
        return res.json({
          ok: true,
          finalFeedback:
            typeof raw?.finalFeedback === 'string' && raw.finalFeedback.trim()
              ? raw.finalFeedback.trim().slice(0, 600)
              : 'Viva complete. Review the questions where your explanation hesitated and drill them again.',
          overallScorePct:
            typeof raw?.overallScorePct === 'number'
              ? Math.round(Math.max(0, Math.min(100, raw.overallScorePct)))
              : undefined,
        });
      }

      if (mode === 'start') {
        const llmRes = await callAgentLlm({
          responseMimeType: 'application/json',
          preferredProvider: 'flm/auto',
          timeoutMs: 12000,
          systemPrompt: [
            'You are a crisp oral examiner starting a real viva / interview exam.',
            'Ask ONE sharp, direct opening question (no fluff, no greetings, max 2 sentences) that tests genuine understanding rather than rote definition.',
            'Output ONLY valid JSON: { "question": "...", "followUpFocus": "Short 2-4 word skill tested" }',
          ].join('\n'),
          prompt: [
            `Topic: ${examLabel}`,
            `Difficulty: ${difficulty}`,
            sourceContext.trim() ? `Notes context:\n${sourceContext.trim().slice(0, 2600)}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        });
        const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
        return res.json({
          ok: true,
          question:
            typeof raw?.question === 'string' && raw.question.trim()
              ? raw.question.trim().slice(0, 420)
              : `Explain the core mechanism behind ${topic} and what breaks if one key assumption fails.`,
          followUpFocus: typeof raw?.followUpFocus === 'string' ? raw.followUpFocus.trim().slice(0, 80) : 'Core reasoning',
        });
      }

      // mode === 'reply': score student's last turn and interrupt with a sharp follow-up
      const llmRes = await callAgentLlm({
        responseMimeType: 'application/json',
        preferredProvider: 'flm/auto',
        timeoutMs: 14000,
        systemPrompt: [
          'You are a sharp oral examiner conducting a live viva.',
          'Evaluate the student\'s LATEST answer honestly (0-100), give ONE concise sentence of feedback (spot any flaw or missing logic), and ask ONE incisive follow-up "why?" / "what if?" / edge-case question (max 2 sentences).',
          'Output ONLY valid JSON:',
          '{ "scorePct": 0, "feedback": "...", "question": "...", "followUpFocus": "Short 2-4 word skill tested" }',
        ].join('\n'),
        prompt: [
          `Topic: ${examLabel} (${difficulty})`,
          sourceContext.trim() ? `Notes:\n${sourceContext.trim().slice(0, 2400)}` : '',
          `Conversation so far:\n${transcript}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      });
      const raw = llmRes?.text ? parseJsonFromLlm(llmRes.text) : null;
      if (!raw || typeof raw.question !== 'string') {
        return res.status(502).json({ ok: false, error: 'Could not evaluate answer right now. Please try again.' });
      }
      return res.json({
        ok: true,
        scorePct:
          typeof raw.scorePct === 'number'
            ? Math.round(Math.max(0, Math.min(100, raw.scorePct)))
            : 60,
        feedback: typeof raw.feedback === 'string' ? raw.feedback.trim().slice(0, 320) : 'Keep reasoning step by step.',
        question: raw.question.trim().slice(0, 420),
        followUpFocus: typeof raw.followUpFocus === 'string' ? raw.followUpFocus.trim().slice(0, 80) : 'Follow-up check',
      });
    } catch (err: any) {
      return res.status(504).json({ ok: false, error: err?.message || 'Examiner timed out. Please try again.' });
    }
  });

  // 7. Scanned PDF Page / Math Formula / Handwritten Notes Vision Extractor
  app.post('/api/study/exam-agent/vision-extract', async (req: Request, res: Response) => {
    const parsed = VISION_EXTRACT_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: 'Please upload a valid PNG, JPG, or WebP image (under 5 MB).' });
    }

    const match = parsed.data.imageDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) {
      return res.status(400).json({ ok: false, error: 'Only PNG, JPG, and WebP images are supported.' });
    }

    const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const base64Data = match[2].replace(/\s+/g, '');

    if (isGeminiAuthBlocked()) {
      return res.status(503).json({ ok: false, error: 'Vision extraction is temporarily unavailable right now.' });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({ ok: false, error: 'Vision extraction key is not configured on the server.' });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: [
                  'Transcribe and structure this scanned exam page, textbook screenshot, or handwritten note into clean Markdown.',
                  'Convert EVERY math, physics, or chemistry equation accurately into LaTeX ($...$ inline, $$...$$ block).',
                  'Preserve tables cleanly using Markdown table syntax, keep question numbers intact, and skip page clutter/watermarks.',
                  'First line MUST be a short clear title prefixed with "# ".',
                  parsed.data.hint ? `User note: ${parsed.data.hint}` : '',
                ]
                  .filter(Boolean)
                  .join('\n'),
              },
              {
                inlineData: { mimeType, data: base64Data },
              },
            ],
          },
        ],
      });

      const markdown = String(response?.text || '').trim();
      if (!markdown) {
        return res.status(422).json({ ok: false, error: 'Could not read any clear text or formulas from that image.' });
      }

      const titleMatch = markdown.match(/^#\s+(.+)$/m);
      const title = titleMatch ? titleMatch[1].trim().slice(0, 120) : parsed.data.hint || 'Scanned Study Notes';
      const cleanedMarkdown = markdown.slice(0, 16000);
      const formulasFound =
        (cleanedMarkdown.match(/\$\$[\s\S]*?\$\$/g)?.length || 0) +
        (cleanedMarkdown.match(/(?<!\$)\$(?!\$)[^$\n]+?\$(?!\$)/g)?.length || 0);
      const readStats = estimateReadMinutes(cleanedMarkdown);
      const yearInfo = detectExamYears(`${title} ${cleanedMarkdown.slice(0, 1200)}`);

      return res.json({
        ok: true,
        title,
        markdown: cleanedMarkdown,
        formulasFound,
        wordCount: readStats.wordCount || cleanedMarkdown.split(/\s+/).filter(Boolean).length,
        readMinutes: readStats.readMinutes || 2,
        examYear: yearInfo.year,
        auditedAt: Date.now(),
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: err?.message || 'Vision extraction failed. Try a clearer photo or crop tighter.',
      });
    }
  });
}
