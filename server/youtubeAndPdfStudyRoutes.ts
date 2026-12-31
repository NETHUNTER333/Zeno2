import type express from 'express';
import type { GoogleGenAI } from '@google/genai';

export interface YoutubeAndPdfStudyRoutesDeps {
  geminiClient: GoogleGenAI | null;
  instacloudBaseUrl: string;
  instacloudProjectId: string;
  validateSafePublicUrl: (url: string) => { valid: boolean; reason?: string };
  saveRegisteredPhoneTunnelUrl: (url: string) => { url: string; updatedAt: number };
  getRegisteredPhoneTunnelUrl: () => string;
  registeredPhoneTunnelState: { updatedAt: number };
  extractYouTubeId: (input: string) => string | null;
  videoStudyCache: Map<string, any>;
  studyJobs: Map<string, any>;
  saveVideoStudyCacheToDisk: () => void;
  getServerFirestoreAdapter: () => any;
  studyJobsCollection: string;
  validateStudyBundleJson: (bundle: any, maxSec: number, minQuiz: number, minFc: number, title: string) => { valid: boolean };
  normalizeTranscriptSegments: (segments: any[]) => any[];
  extractYouTubeTranscriptSubclip: (videoId: string) => Promise<{ segments: any[]; title?: string; author?: string }>;
  synthesizeStudyBundleViaLLM: (
    videoId: string,
    title: string,
    author: string,
    segments: any[]
  ) => Promise<{ study: any }>;
  computeAdaptiveStudyTargets: (title: string, text: string, estimatedSeconds: number) => {
    targetFlashcards: number;
    targetQuiz: number;
    numChunks: number;
    subjectType: string;
    subjectLabel: string;
  };
  callStudyJsonLLM: (
    sysPrompt: string,
    usrPrompt: string,
    temperature?: number,
    maxTokens?: number,
    timeoutMs?: number
  ) => Promise<{ text: string }>;
  extractJsonObjectOrArray: (text: string) => any;
  generateGeminiContentWithFallback: (contents: any) => Promise<{ resp: any }>;
  searchWebViaTreg: (query: string, type?: string, forceFresh?: boolean) => Promise<any[]>;
  withTimeoutFallback: <T>(promise: Promise<T>, ms: number, fallback: T) => Promise<T>;
  generateChatCompletion: (messages: Array<{ role: string; content: string }>, model?: string) => Promise<any>;
}

export function registerYoutubeAndPdfStudyRoutes(
  app: express.Express,
  deps: YoutubeAndPdfStudyRoutesDeps
): void {
  const {
    geminiClient,
    instacloudBaseUrl,
    instacloudProjectId,
    validateSafePublicUrl,
    saveRegisteredPhoneTunnelUrl,
    getRegisteredPhoneTunnelUrl,
    registeredPhoneTunnelState,
    extractYouTubeId,
    videoStudyCache,
    studyJobs,
    saveVideoStudyCacheToDisk,
    getServerFirestoreAdapter,
    studyJobsCollection,
    validateStudyBundleJson,
    normalizeTranscriptSegments,
    extractYouTubeTranscriptSubclip,
    synthesizeStudyBundleViaLLM,
    computeAdaptiveStudyTargets,
    callStudyJsonLLM,
    extractJsonObjectOrArray,
    generateGeminiContentWithFallback,
    searchWebViaTreg,
    withTimeoutFallback,
    generateChatCompletion,
  } = deps;

  // POST /api/phone/register & GET /api/phone/status
  app.post('/api/phone/register', (req, res) => {
    const incomingUrl = String(req.body?.url || req.body?.tunnelUrl || '').trim();
    const urlCheck = validateSafePublicUrl(incomingUrl);
    if (!urlCheck.valid) {
      return res.status(400).json({
        success: false,
        code: 'phone/unsafe-tunnel-url',
        error: urlCheck.reason || 'Valid public https tunnel URL is required',
      });
    }
    const saved = saveRegisteredPhoneTunnelUrl(incomingUrl);
    return res.status(200).json({
      success: true,
      url: saved.url,
      updatedAt: saved.updatedAt,
    });
  });

  app.get('/api/phone/status', (_req, res) => {
    const activeUrl = getRegisteredPhoneTunnelUrl();
    return res.status(200).json({
      success: true,
      online: Boolean(activeUrl),
      url: activeUrl || null,
      updatedAt: registeredPhoneTunnelState.updatedAt || null,
    });
  });

  // GET /api/youtube/study/status & GET /api/youtube/study/job/:jobId
  app.get('/api/youtube/study/status', async (req, res) => {
    const jobId = String(req.query.jobId || '').trim();
    const videoId = String(req.query.videoId || '').trim();
    const cleanVideoId = extractYouTubeId(videoId) || videoId;

    const cached = (cleanVideoId && videoStudyCache.get(cleanVideoId)) || (jobId && videoStudyCache.get(jobId));
    if (
      cached &&
      Array.isArray(cached.quiz) &&
      cached.quiz.length >= 5 &&
      Array.isArray(cached.flashcards) &&
      cached.flashcards.length >= 5
    ) {
      return res.json({
        success: true,
        jobId: cleanVideoId || jobId,
        status: 'completed',
        partial: false,
        completedStages: ['chapters', 'flashcards', 'quiz'],
        study: cached,
      });
    }

    const job = (jobId && studyJobs.get(jobId)) || (cleanVideoId && studyJobs.get(cleanVideoId));
    if (job && job.study && Array.isArray(job.study.quiz) && job.study.quiz.length >= 5) {
      return res.json({
        success: true,
        jobId: job.jobId,
        status: job.status,
        partial: job.partial,
        completedStages: job.completedStages,
        study: job.study,
      });
    }

    const lookupId = cleanVideoId || jobId;
    const fsAdapter = lookupId ? getServerFirestoreAdapter() : null;
    if (fsAdapter && lookupId) {
      try {
        const persisted = await fsAdapter.getDoc(studyJobsCollection, lookupId);
        if (persisted?.study && Array.isArray(persisted.study.quiz) && persisted.study.quiz.length >= 5) {
          videoStudyCache.set(lookupId, persisted.study);
          return res.json({
            success: true,
            jobId: lookupId,
            status: 'completed',
            partial: false,
            completedStages: ['chapters', 'flashcards', 'quiz'],
            study: persisted.study,
          });
        }
      } catch {}
    }

    return res.status(404).json({
      success: false,
      error: 'No active or cached study job found for this video.',
    });
  });

  app.get('/api/youtube/study/job/:jobId', async (req, res) => {
    const jobId = String(req.params.jobId || '').trim();
    const cleanJobId = extractYouTubeId(jobId) || jobId;
    const cached = videoStudyCache.get(cleanJobId) || videoStudyCache.get(jobId);

    if (
      cached &&
      Array.isArray(cached.quiz) &&
      cached.quiz.length >= 5 &&
      Array.isArray(cached.flashcards) &&
      cached.flashcards.length >= 5
    ) {
      return res.json({
        success: true,
        jobId,
        status: 'completed',
        partial: false,
        completedStages: ['chapters', 'flashcards', 'quiz'],
        study: cached,
      });
    }

    const job = studyJobs.get(cleanJobId) || studyJobs.get(jobId);
    if (job && job.study && Array.isArray(job.study.quiz) && job.study.quiz.length >= 5) {
      return res.json({
        success: true,
        jobId: job.jobId,
        status: job.status,
        partial: job.partial,
        completedStages: job.completedStages,
        study: job.study,
      });
    }

    const fsAdapter = cleanJobId ? getServerFirestoreAdapter() : null;
    if (fsAdapter && cleanJobId) {
      try {
        const persisted = await fsAdapter.getDoc(studyJobsCollection, cleanJobId);
        if (persisted?.study && Array.isArray(persisted.study.quiz) && persisted.study.quiz.length >= 5) {
          videoStudyCache.set(cleanJobId, persisted.study);
          return res.json({
            success: true,
            jobId: cleanJobId,
            status: 'completed',
            partial: false,
            completedStages: ['chapters', 'flashcards', 'quiz'],
            study: persisted.study,
          });
        }
      } catch {}
    }

    return res.status(404).json({
      success: false,
      error: 'Study job not found.',
    });
  });

  // POST /api/youtube/study — Single-pass summary-grounded LLM Study Synthesis
  app.post('/api/youtube/study', async (req, res) => {
    try {
      const {
        videoId = '',
        videoTitle = '',
        videoAuthor = '',
        segments = [],
        forceRefresh = false,
      } = req.body || {};

      const cleanVideoId =
        extractYouTubeId(String(videoId || req.body?.url || '')) || String(videoId || '').trim();

      if (cleanVideoId && !forceRefresh) {
        if (videoStudyCache.has(cleanVideoId)) {
          const cached = videoStudyCache.get(cleanVideoId);
          const cachedCheck = validateStudyBundleJson(cached, 3600, 5, 5, '');
          if (cachedCheck.valid) {
            return res.json({
              success: true,
              cached: true,
              partial: false,
              status: 'completed',
              jobId: cleanVideoId,
              completedStages: ['chapters', 'flashcards', 'quiz'],
              instaCloudProjectId: instacloudProjectId,
              instaCloudUrl: instacloudBaseUrl,
              study: {
                ...cached,
                metrics: {
                  ...(cached.metrics || {}),
                  cached: true,
                },
              },
            });
          } else {
            videoStudyCache.delete(cleanVideoId);
          }
        }
      }

      let activeSegments = normalizeTranscriptSegments(segments);
      let resolvedTitle = String(videoTitle || '').trim();
      let resolvedAuthor = String(videoAuthor || '').trim();

      if (activeSegments.length === 0 && cleanVideoId) {
        const extracted = await extractYouTubeTranscriptSubclip(cleanVideoId);
        activeSegments = normalizeTranscriptSegments(extracted.segments || []);
        if (extracted.title && (!resolvedTitle || resolvedTitle === 'YouTube Video')) {
          resolvedTitle = extracted.title;
        }
        if (extracted.author && (!resolvedAuthor || resolvedAuthor === 'Creator')) {
          resolvedAuthor = extracted.author;
        }
      }

      if (!resolvedTitle) resolvedTitle = 'Video Lecture';
      if (!resolvedAuthor) resolvedAuthor = 'Creator';

      if (activeSegments.length === 0) {
        return res.status(422).json({
          success: false,
          ok: false,
          error: 'TRANSCRIPT_REQUIRED',
          message: 'Real transcript segments are required to generate study materials.',
        });
      }

      const { study } = await synthesizeStudyBundleViaLLM(
        cleanVideoId,
        resolvedTitle,
        resolvedAuthor,
        activeSegments
      );

      if (cleanVideoId) {
        videoStudyCache.set(cleanVideoId, study);
        saveVideoStudyCacheToDisk();
        const jobRecord = {
          jobId: cleanVideoId,
          videoId: cleanVideoId,
          status: 'completed' as const,
          partial: false,
          completedStages: ['chapters', 'flashcards', 'quiz'],
          study,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        studyJobs.set(cleanVideoId, jobRecord);
        const fsAdapter = getServerFirestoreAdapter();
        if (fsAdapter) {
          void fsAdapter.setDoc(studyJobsCollection, cleanVideoId, jobRecord).catch(() => {});
        }
      }

      return res.json({
        success: true,
        cached: false,
        partial: false,
        status: 'completed',
        jobId: cleanVideoId || `study-job-${Date.now()}`,
        completedStages: ['chapters', 'flashcards', 'quiz'],
        instaCloudProjectId: instacloudProjectId,
        instaCloudUrl: instacloudBaseUrl,
        study,
      });
    } catch (err: any) {
      console.error('YouTube study synthesis error:', err);
      return res.status(502).json({
        success: false,
        ok: false,
        error: 'STUDY_SYNTHESIS_FAILED',
        message:
          err?.message ||
          'Could not synthesize study materials right now due to a network timeout. Please tap Retry.',
      });
    }
  });

  // POST /api/pdf/study — Adaptive Quiz, Flashcards, Executive Summary, Deep Concepts & Cheatsheet
  app.post('/api/pdf/study', async (req, res) => {
    try {
      const {
        title = 'Uploaded Document.pdf',
        textContent = '',
        pageCount = 1,
        difficulty = 'medium',
      } = req.body || {};

      const cleanTitle = String(title || 'Uploaded Document').replace(/\.pdf$/i, '').trim() || 'Document';
      const rawText = String(textContent || '').trim() || `Document Title: ${cleanTitle}`;
      const safePages = Math.max(1, Number(pageCount) || Math.ceil(rawText.split(/\s+/).length / 300));
      const safeDiff: 'easy' | 'medium' | 'hard' =
        difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'medium';

      const estimatedSeconds = Math.max(1800, safePages * 150);
      const adaptive = computeAdaptiveStudyTargets(cleanTitle, rawText, estimatedSeconds);
      const targetFlashcards = adaptive.targetFlashcards;
      const targetQuiz = adaptive.targetQuiz;
      const numBatches = Math.max(2, Math.min(3, adaptive.numChunks));

      const difficultyDirective =
        safeDiff === 'easy'
          ? `COGNITIVE TIER — EASY (Foundational Recall & Core Definitions):
- Design questions and atomic flashcards that test fundamental terminology, high-level purpose, primary architectural building blocks, and headline findings.`
          : safeDiff === 'hard'
          ? `COGNITIVE TIER — HARD (First-Principles Math, Asymptotic Complexity, Edge Cases & Ablations):
- Design rigorous exam/research-level questions and flashcards that test derivations, boundary conditions, failure modes, and multi-step analytical trade-offs.`
          : `COGNITIVE TIER — MEDIUM (Operational Mechanisms, Sub-Layer Interactions & Architectural Trade-Offs):
- Design applied mechanism questions and atomic flashcards that test operational interactions step-by-step, cause-and-effect dynamics, and worked applications.`;

      const runPdfBatch = async (batchIdx: number) => {
        const sliceLen = Math.ceil(Math.min(rawText.length, 24000) / numBatches);
        const excerpt = rawText.slice(batchIdx * sliceLen, (batchIdx + 1) * sliceLen) || rawText.slice(0, 8000);
        const batchFc = Math.ceil(targetFlashcards / numBatches);
        const batchQuiz = Math.ceil(targetQuiz / numBatches);

        const sysPrompt = `You are an elite academic & technical assessment synthesizer.
Analyze the following document section (Part ${batchIdx + 1} of ${numBatches}) and return a Study, Flashcards & Quiz Bundle in strict JSON format.
Subject Profile: ${adaptive.subjectLabel}
${difficultyDirective}
- Atomic Card Rule: Each flashcard tests ONE small fact, formula, or mechanism (15-28 word answer).
- Worked Examples Rule: Turn worked problems or scenarios into 4-option multiple-choice quiz questions.`;

        const usrPrompt = `Document Title: "${cleanTitle}" (Part ${batchIdx + 1} of ${numBatches})
Total Pages: ${safePages}
Target Difficulty: ${safeDiff.toUpperCase()}

Document Excerpt:
${excerpt}

Return ONLY valid JSON matching this exact structure:
{
  "summary": {
    "overview": "2-3 crisp sentences explaining the core thesis and conclusions.",
    "keyPoints": ["Takeaway 1", "Takeaway 2"],
    "sections": [
      { "pageNumber": ${batchIdx + 1}, "title": "Section Title", "summary": "Clear 1-2 sentence summary." }
    ]
  },
  "explanation": {
    "coreThesis": "First-principles synthesis of how the subject works.",
    "concepts": [
      { "term": "Concept Name", "definition": "Rigorous definition.", "mechanism": "How it works.", "pageRef": ${batchIdx + 1} }
    ]
  },
  "flashcards": [
    {
      "id": "pdf-fc-${safeDiff}-1",
      "front": "Focused atomic conceptual or formula question",
      "back": "Concise, accurate answer in 15-28 words",
      "category": "Core Concept",
      "pageRef": ${batchIdx + 1},
      "difficulty": "${safeDiff}"
    }
  ],
  "quiz": [
    {
      "id": "pdf-q-${safeDiff}-1",
      "question": "Distinct exam-style multiple-choice question?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-2 sentence explanation of why this option is correct.",
      "pageRef": ${batchIdx + 1},
      "difficulty": "${safeDiff}"
    }
  ],
  "cheatsheet": {
    "formulasOrRules": [
      { "label": "Core Principle", "expression": "Formula or rule", "meaning": "Practical application" }
    ],
    "examTips": ["High-yield rapid review point"]
  }
}

Requirements:
- Generate EXACTLY ${batchFc} atomic flashcards.
- Generate EXACTLY ${batchQuiz} multiple-choice quiz questions with 4 options each.
- Generate 3 to 5 sections and 3 to 5 concepts.`;

        const llmRes = await callStudyJsonLLM(sysPrompt, usrPrompt, 0.25, 3800, 24000);
        return extractJsonObjectOrArray(llmRes.text);
      };

      const settled = await Promise.allSettled(
        Array.from({ length: numBatches }, (_, idx) => runPdfBatch(idx))
      );

      const validBatches = settled
        .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled' && Boolean(r.value))
        .map((r) => r.value);

      if (validBatches.length === 0) {
        throw new Error('Could not synthesize PDF study bundle right now. Please retry.');
      }

      const mergedSections = validBatches.flatMap((b) => (Array.isArray(b?.summary?.sections) ? b.summary.sections : []));
      const mergedKeyPoints = validBatches.flatMap((b) => (Array.isArray(b?.summary?.keyPoints) ? b.summary.keyPoints : []));
      const mergedConcepts = validBatches.flatMap((b) => (Array.isArray(b?.explanation?.concepts) ? b.explanation.concepts : []));
      const mergedFlashcards = validBatches
        .flatMap((b) => (Array.isArray(b?.flashcards) ? b.flashcards : []))
        .map((fc: any, idx: number) => ({
          ...fc,
          id: `pdf-fc-${safeDiff}-${idx + 1}`,
        }));
      const mergedQuiz = validBatches
        .flatMap((b) => (Array.isArray(b?.quiz) ? b.quiz : []))
        .filter((q: any) => q?.question && Array.isArray(q?.options) && q.options.length === 4)
        .map((q: any, idx: number) => ({
          ...q,
          id: `pdf-q-${safeDiff}-${idx + 1}`,
        }));
      const mergedFormulas = validBatches.flatMap((b) =>
        Array.isArray(b?.cheatsheet?.formulasOrRules) ? b.cheatsheet.formulasOrRules : []
      );
      const mergedTips = validBatches.flatMap((b) =>
        Array.isArray(b?.cheatsheet?.examTips) ? b.cheatsheet.examTips : []
      );

      const parsedBundle = {
        title: cleanTitle,
        subjectType: adaptive.subjectType,
        subjectLabel: adaptive.subjectLabel,
        summary: {
          overview: validBatches.map((b) => b?.summary?.overview).filter(Boolean).join(' ') || `Comprehensive study synthesis for ${cleanTitle}.`,
          keyPoints: mergedKeyPoints,
          sections: mergedSections,
          chapters: mergedSections.map((s: any, idx: number) => ({
            timestamp: idx * 60,
            title: String(s.title || `Section ${idx + 1}`),
            summary: String(s.summary || ''),
          })),
        },
        explanation: {
          coreThesis: validBatches[0]?.explanation?.coreThesis || validBatches[0]?.summary?.overview || '',
          concepts: mergedConcepts,
        },
        flashcards: mergedFlashcards,
        quiz: mergedQuiz,
        cheatsheet: {
          formulasOrRules: mergedFormulas,
          examTips: mergedTips,
        },
      };

      return res.json({
        success: true,
        study: parsedBundle,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err.message || 'Failed to synthesize PDF study bundle',
      });
    }
  });

  // POST /api/youtube/chat — Contextual Q&A grounded in the timestamped video transcript
  app.post('/api/youtube/chat', async (req, res) => {
    try {
      const {
        videoTitle = 'YouTube Video',
        videoAuthor = 'Creator',
        segments = [],
        question = '',
        history = [],
      } = req.body || {};

      const cleanQuestion = String(question || '').trim();
      if (!cleanQuestion) {
        return res.status(400).json({ success: false, error: 'Question is required' });
      }

      const activeSegments: Array<{ start_s: number; duration_s: number; text: string }> = Array.isArray(segments)
        ? segments
        : [];

      const formatMmSs = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      };

      const transcriptContext = activeSegments
        .map((s) => `[${formatMmSs(s.start_s)}] ${s.text}`)
        .join('\n')
        .slice(0, 14000);

      const systemPrompt = `You are a precise study assistant answering questions about the YouTube video "${videoTitle}" by ${videoAuthor}.
Ground your answers strictly in the timestamped transcript below.
Whenever you reference a specific claim, concept, or step from the video, cite its timestamp in brackets like [02:15] so the user can click it to jump to that moment in the video.
Keep your answer clear, structured, and free of filler.

Timestamped Video Transcript:
${transcriptContext}`;

      let answer = '';
      if (geminiClient || process.env.GEMINI_API_KEY) {
        try {
          const historyText = Array.isArray(history)
            ? history
                .slice(-6)
                .map((h: any) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
                .join('\n')
            : '';
          const { resp } = await generateGeminiContentWithFallback([
            {
              parts: [
                {
                  text: `${systemPrompt}\n\n${historyText ? `Prior conversation:\n${historyText}\n\n` : ''}User Question: ${cleanQuestion}`,
                },
              ],
            },
          ]);
          answer = resp.text?.trim() || '';
        } catch {}
      }

      if (!answer) {
        try {
          const webContextResults = await withTimeoutFallback(
            searchWebViaTreg(`${videoTitle} ${cleanQuestion.slice(0, 80)}`, 'organic', false),
            2000,
            []
          );
          const webSnippetBlock = (webContextResults || [])
            .slice(0, 4)
            .map((r: any, idx: number) => `[Web ${idx + 1}] ${r.title}: ${r.snippet}`)
            .join('\n');
          const completion = await generateChatCompletion(
            [
              {
                role: 'system',
                content: webSnippetBlock
                  ? `${systemPrompt}\n\nLive Web Context:\n${webSnippetBlock}`
                  : systemPrompt,
              },
              ...(Array.isArray(history) ? history.slice(-6) : []),
              { role: 'user', content: cleanQuestion },
            ],
            'zro/deepseek-v4.1-flash'
          );
          answer = completion.text?.trim() || '';
        } catch {}
      }

      if (!answer) {
        try {
          const icChatRes = await fetch(`${instacloudBaseUrl}/api/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-InstaCloud-Project': instacloudProjectId,
            },
            body: JSON.stringify({
              title: videoTitle,
              question: cleanQuestion,
              segments: activeSegments,
            }),
            signal: AbortSignal.timeout(3500),
          });
          if (icChatRes.ok) {
            const icChatJson: any = await icChatRes.json();
            if (icChatJson?.answer) answer = icChatJson.answer;
          }
        } catch {}
      }

      if (!answer) {
        const qWords = cleanQuestion
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length > 3);
        const matched = activeSegments
          .filter((s) => qWords.some((w) => s.text.toLowerCase().includes(w)))
          .slice(0, 4);
        const relevant = matched.length > 0 ? matched : activeSegments.slice(0, 4);
        answer =
          `Based on the transcript of **${videoTitle}**:\n\n` +
          relevant.map((s) => `- **[${formatMmSs(s.start_s)}]**: ${s.text}`).join('\n');
      }

      return res.json({
        success: true,
        instaCloudProjectId: instacloudProjectId,
        answer,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err.message || 'Failed to answer question from video transcript',
      });
    }
  });
}
