import type express from 'express';
import fs from 'fs';
import { z } from 'zod';
import type { GoogleGenAI } from '@google/genai';

export interface StudyTopicRoutesDeps {
  geminiClient: GoogleGenAI | null;
  searchYouTubeWithWebBackend: (query: string, limit?: number) => Promise<any[]>;
  fetchWikipediaTopicParagraphs: (topic: string) => Promise<{ title: string; paragraphs: string[] }>;
  searchWebViaTreg: (query: string, type?: string, forceFresh?: boolean) => Promise<any[]>;
  withTimeoutFallback: <T>(promise: Promise<T>, ms: number, fallback: T) => Promise<T>;
  generateChatCompletion: (messages: Array<{ role: string; content: string }>, model?: string) => Promise<any>;
  generateGeminiContentWithFallback: (contents: any) => Promise<{ resp: any }>;
  sanitizeProviderIdentityLeak: (text: string, strip?: boolean) => string;
  callStudyJsonLLM: (
    sysPrompt: string,
    usrPrompt: string,
    temperature?: number,
    maxTokens?: number,
    timeoutMs?: number
  ) => Promise<{ text: string }>;
  shuffleQuizOptions: (options: string[], correctIndex: number) => { options: string[]; correctIndex: number };
}

export function registerStudyTopicRoutes(
  app: express.Express,
  deps: StudyTopicRoutesDeps
): void {
  const {
    geminiClient,
    searchYouTubeWithWebBackend,
    fetchWikipediaTopicParagraphs,
    searchWebViaTreg,
    withTimeoutFallback,
    generateChatCompletion,
    generateGeminiContentWithFallback,
    sanitizeProviderIdentityLeak,
    callStudyJsonLLM,
    shuffleQuizOptions,
  } = deps;

  // POST /api/study/youtube-search — Dedicated Web Search + YouTube Backend for Study Workspace Video Search
  app.post('/api/study/youtube-search', async (req, res) => {
    try {
      const rawQuery = String(req.body?.query || req.body?.topic || '')
        .replace(/^YouTube Video\s*\((.+?)\)(?:\s*by\s*YouTube)?$/i, '$1')
        .trim();
      const limit = Math.max(4, Math.min(20, Number(req.body?.limit || 12)));

      if (!rawQuery) {
        return res.status(400).json({ success: false, error: 'Search query is required' });
      }

      const videos = await searchYouTubeWithWebBackend(rawQuery, limit);
      return res.json({
        success: true,
        query: rawQuery,
        count: videos.length,
        videos,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to search YouTube videos',
        videos: [],
      });
    }
  });

  // POST /api/study/ai-assistant — Dedicated AI + Web Search Backend for Study Workspace
  app.post('/api/study/ai-assistant', async (req, res) => {
    try {
      const promptText = String(req.body?.prompt || req.body?.question || '').trim();
      const topicTitle = String(req.body?.topic || req.body?.title || 'Study Topic').trim();
      const mode = String(req.body?.mode || 'chat').trim();
      const contextText = String(req.body?.context || '').slice(0, 18000);
      const useWebSearch = true;

      if (!promptText) {
        return res.status(400).json({ success: false, error: 'Prompt is required' });
      }

      const searchQuery =
        promptText.length >= 16
          ? promptText.replace(/^(explain|derive|solve|what is|how does|tell me about)\s+/i, '').slice(0, 110)
          : `${topicTitle} ${promptText}`.trim();

      const [wikiData, webResults] = useWebSearch
        ? await Promise.all([
            withTimeoutFallback(fetchWikipediaTopicParagraphs(searchQuery || topicTitle), 2400, {
              title: topicTitle,
              paragraphs: [],
            }),
            withTimeoutFallback(
              searchWebViaTreg(searchQuery || `${topicTitle} ${promptText.slice(0, 80)}`, 'organic', false),
              2400,
              []
            ),
          ])
        : [{ title: topicTitle, paragraphs: [] }, []];

      const webFacts = [
        ...(wikiData.paragraphs || []).slice(0, 6),
        ...(webResults || [])
          .slice(0, 6)
          .map((r: any) => `${r.title}: ${r.snippet}`)
          .filter((s: string) => s.length > 25),
      ]
        .join('\n\n')
        .slice(0, 8000);

      const systemInstruction =
        mode === 'summary'
          ? `You are Kinich, an expert study guide writer for "${topicTitle}". Write in clear, natural, everyday educational English with structured headings, bullet points, concrete examples, and key takeaways. Never mention any upstream provider or AI vendor name.`
          : `You are Kinich, an expert STEM and academic AI Study Tutor. Always answer the student's actual question directly, thoroughly, and step-by-step in clear natural English with equations and concrete examples. If Study Material Context is provided and relevant, use it; if the student asks about a physics, math, CS, or different subject (even if "${topicTitle}" refers to something else), answer their actual question completely and NEVER refuse or claim a topic mismatch. Use clean LaTeX math ($...$ or $$...$$) without combining arrow characters. Never mention any upstream provider or AI vendor name.`;

      const fullUserPrompt = `${promptText}${
        contextText ? `\n\nStudy Material Context:\n${contextText}` : ''
      }${webFacts ? `\n\nVerified Web & Encyclopedia Context:\n${webFacts}` : ''}`;

      const llmCandidates: Promise<string>[] = [];

      llmCandidates.push(
        generateChatCompletion(
          [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: fullUserPrompt },
          ],
          'zro/deepseek-v4.1-flash'
        ).then((c) => {
          const txt = String(c?.text || '').trim();
          if (!txt) throw new Error('Empty ZRO completion');
          return txt;
        })
      );

      if (geminiClient || process.env.GEMINI_API_KEY) {
        llmCandidates.push(
          generateGeminiContentWithFallback([
            { parts: [{ text: `${systemInstruction}\n\n${fullUserPrompt}` }] },
          ]).then(({ resp }) => {
            const txt = String(resp?.text || '').trim();
            if (!txt) throw new Error('Empty Gemini response');
            return txt;
          })
        );
      }

      let replyText = '';
      try {
        replyText = await Promise.race([
          Promise.any(llmCandidates),
          new Promise<string>((_, reject) =>
            setTimeout(() => reject(new Error('Study AI timeout')), 11000)
          ),
        ]);
      } catch {
        replyText =
          webFacts ||
          contextText.slice(0, 1800) ||
          `### ${topicTitle}\n\nHere are the core concepts and mechanisms for **${topicTitle}**:\n\n- Focus on how the primary structures and processes interact in real-world biological or physical systems.\n- Review the key terms and practice quiz questions to reinforce retention.`;
      }

      replyText = sanitizeProviderIdentityLeak(replyText.replace(/\u20d7/g, ''), true);

      return res.json({
        success: true,
        topic: topicTitle,
        mode,
        reply: replyText,
        text: replyText,
        sources: (webResults || []).slice(0, 5),
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Study AI Assistant error',
      });
    }
  });

  // In-memory + /tmp persistent store for User Profile, AI Model & Streak Reminder Backend
  const USER_PROFILE_BACKEND_FILE = '/tmp/zeno_user_profile_backend.json';
  const userProfileBackendMap = new Map<string, Record<string, any>>();
  try {
    if (fs.existsSync(USER_PROFILE_BACKEND_FILE)) {
      const raw = JSON.parse(fs.readFileSync(USER_PROFILE_BACKEND_FILE, 'utf8'));
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v === 'object') userProfileBackendMap.set(k, v as Record<string, any>);
        }
      }
    }
  } catch {}

  const persistUserProfileBackendMap = () => {
    try {
      const obj: Record<string, any> = {};
      for (const [k, v] of userProfileBackendMap.entries()) {
        obj[k] = v;
      }
      fs.writeFileSync(USER_PROFILE_BACKEND_FILE, JSON.stringify(obj, null, 2), 'utf8');
    } catch {}
  };

  app.get('/api/user/profile-backend', async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || '');
      const hasBearer = authHeader.startsWith('Bearer ') && authHeader.length > 20;
      const userKey = String(
        req.auth?.uid || req.headers['x-user-id'] || req.query.userId || req.ip || 'default_user'
      );
      const stored = userProfileBackendMap.get(userKey) || null;
      return res.json({
        success: true,
        userKey,
        authenticated: hasBearer,
        data: stored,
        syncedAt: stored?.updatedAt || Date.now(),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load profile backend' });
    }
  });

  app.post('/api/user/profile-backend', async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || '');
      const hasBearer = authHeader.startsWith('Bearer ') && authHeader.length > 20;
      const body = req.body || {};
      const userKey = String(
        req.auth?.uid || req.headers['x-user-id'] || body?.profile?.id || body?.userId || req.ip || 'default_user'
      );
      const existing = userProfileBackendMap.get(userKey) || {};
      const merged = {
        ...existing,
        ...body,
        profile: {
          ...(existing.profile || {}),
          ...(body.profile || {}),
        },
        streak: {
          ...(existing.streak || {}),
          ...(body.streak || {}),
        },
        preferences: {
          ...(existing.preferences || {}),
          ...(body.preferences || {}),
        },
        updatedAt: Date.now(),
      };
      userProfileBackendMap.set(userKey, merged);
      persistUserProfileBackendMap();

      return res.json({
        success: true,
        userKey,
        authenticated: hasBearer,
        data: merged,
        syncedAt: merged.updatedAt,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to sync profile backend' });
    }
  });

  // POST /api/study/topic — Fetch real YouTube videos + LLM educational study guide, flashcards, and quiz
  app.post('/api/study/topic', async (req, res) => {
    try {
      const rawInput = String(req.body?.query || req.body?.topic || '').trim();
      const rawQuery = rawInput
        .replace(/^YouTube Video\s*\((.+?)\)(?:\s*by\s*YouTube)?$/i, '$1')
        .trim();

      if (!rawQuery) {
        return res.status(400).json({ success: false, error: 'Topic or question is required' });
      }

      const [videos, wikiData, webResults] = await Promise.all([
        withTimeoutFallback(searchYouTubeWithWebBackend(rawQuery, 12), 4500, []),
        withTimeoutFallback(fetchWikipediaTopicParagraphs(rawQuery), 3500, {
          title: rawQuery,
          paragraphs: [],
        }),
        withTimeoutFallback(searchWebViaTreg(rawQuery, 'organic', false), 3500, []),
      ]);

      const webSnippets = (webResults || [])
        .slice(0, 10)
        .map((r: any) => `${r.title}: ${r.snippet}`)
        .filter((s: string) => s.length > 25);

      const groundingParagraphs = [
        ...wikiData.paragraphs,
        ...webSnippets,
        ...videos
          .filter((v: any) => v.snippet && v.snippet.length > 30)
          .map((v: any) => `${v.title} (${v.author}): ${v.snippet}`),
      ];

      const groundingContext = groundingParagraphs.slice(0, 12).join('\n\n').slice(0, 6000);

      const isProblemSolvingTopic = /\b(physics|math|mathematics|calculus|algebra|trigonometry|geometry|mechanics|thermodynamics|kinematics|electromagnetism|optics|coding|programming|algorithm|python|javascript|typescript|java|c\+\+|rust|sql|leetcode|numerical|circuit|quantum)\b/i.test(
        `${rawQuery} ${groundingContext.slice(0, 800)}`
      );
      const targetFlashcards = isProblemSolvingTopic ? 20 : 30;
      const targetQuiz = isProblemSolvingTopic ? 12 : 16;

      const batch1Fc = Math.ceil(targetFlashcards / 2);
      const batch2Fc = targetFlashcards - batch1Fc;
      const batch1Quiz = Math.ceil(targetQuiz / 2);
      const batch2Quiz = targetQuiz - batch1Quiz;

      const subjectGuidance = isProblemSolvingTopic
        ? `Subject Profile: Problem-Solving Heavy (Physics / Math / Coding).
- Atomic Card Rule: Extract core formulas, laws, invariants, and definitions as flashcards (1 small fact or formula per card).
- Worked Examples Rule: Turn multi-step calculations, problem-solving scenarios, and edge cases into exam-style multiple-choice quiz questions.`
        : `Subject Profile: Concept-Heavy (Biology / History / Theory / Sciences).
- Atomic Card Rule: Test one atomic fact, causal mechanism, or key distinction per flashcard.
- Self-Testing Quiz Rule: Create exam-style MCQs that test conceptual application, cause-and-effect, and analytical comparison.`;

      const buildBatchSystemPrompt = (fcCount: number, qCount: number, focusLabel: string) => `You are a knowledgeable educator creating ${focusLabel} for: "${rawQuery}".
${subjectGuidance}
Write in clear, natural educational English. Never use template filler or repeat raw queries in question stems.
Return ONLY valid JSON matching this schema:
{
  "overview": "A clear 3-4 sentence overview explaining the core concepts.",
  "sections": [
    {
      "title": "3 to 7 word plain-English concept title",
      "claim": "1 sentence core takeaway.",
      "elaboration": "2-3 sentences of factual explanation with concrete principles or mechanisms."
    }
  ],
  "concepts": [
    {
      "term": "Concept Name",
      "definition": "Clear 1-2 sentence definition.",
      "mechanism": "Step-by-step causal mechanism or real-world application."
    }
  ],
  "flashcards": [
    {
      "id": "fc-1",
      "front": "Specific atomic conceptual question, formula, or term",
      "back": "Concise answer in 20 words or fewer explaining the core fact or formula",
      "category": "Core Concept"
    }
  ],
  "quiz": [
    {
      "id": "q-1",
      "question": "Specific exam-style multiple-choice question testing conceptual application or problem solving?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-2 sentence explanation of why the correct option is right."
    }
  ]
}

Requirements:
- Provide 4 to 6 sections with concise concept titles and rich elaboration.
- Provide 4 to 6 concepts with clear definitions and mechanisms.
- Provide EXACTLY ${fcCount} distinct, atomic flashcards.
- Provide EXACTLY ${qCount} distinct, exam-style multiple-choice questions with 4 plausible options, varied correct answers, and clear rationale.`;

      const userPrompt1 = `${groundingContext ? `Reference Context:\n${groundingContext}\n\n` : ''}Generate Part 1 (Foundational Concepts, Core Laws & Primary Mechanisms) of the study guide for "${rawQuery}" with ${batch1Fc} flashcards and ${batch1Quiz} quiz questions. Return ONLY valid JSON.`;
      const userPrompt2 = `${groundingContext ? `Reference Context:\n${groundingContext}\n\n` : ''}Generate Part 2 (Advanced Applications, Worked Scenarios & Edge-Case Analysis — do not repeat basic definitions) of the study guide for "${rawQuery}" with ${batch2Fc} flashcards and ${batch2Quiz} quiz questions. Return ONLY valid JSON.`;

      const parseJsonFromText = (rawText: string) => {
        const cleaned = (rawText || '').replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim();
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
          if (obj && (obj.overview || Array.isArray(obj.sections) || Array.isArray(obj.flashcards) || Array.isArray(obj.quiz))) return obj;
        }
        throw new Error('Invalid JSON');
      };

      const hasDisallowedTopicText = (val: string): boolean => {
        const s = String(val || '').trim();
        if (!s) return true;
        return (
          /\[\d{1,2}:\d{2}(?::\d{2})?\]/.test(s) ||
          /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(s) ||
          /\(t=\d+s\)/i.test(s) ||
          /\baccording to (?:the )?(?:video|lecture|transcript|speaker|page\s*\d+)\b/i.test(s) ||
          /\b(?:the speaker|the lecturer|the narrator|the presenter|in this video|in the video|from the video)\b/i.test(s) ||
          /Which statement best describes the principle of/i.test(s) ||
          /Which mechanism or claim is established/i.test(s) ||
          /^option [a-d]$/i.test(s)
        );
      };

      const TopicSectionSchema = z.object({
        title: z.string().trim().min(2).max(160).optional(),
        heading: z.string().trim().min(2).max(160).optional(),
        claim: z.string().trim().optional(),
        summary: z.string().trim().optional(),
        elaboration: z.string().trim().optional(),
      });
      const TopicFlashcardSchema = z.object({
        front: z.string().trim().min(6),
        back: z.string().trim().min(2),
        category: z.string().trim().optional(),
      });
      const TopicQuizSchema = z.object({
        question: z.string().trim().min(10),
        options: z.tuple([
          z.string().trim().min(1),
          z.string().trim().min(1),
          z.string().trim().min(1),
          z.string().trim().min(1),
        ]),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().trim().min(8),
      });
      const TopicBatchResponseSchema = z.object({
        overview: z.string().trim().optional(),
        sections: z.array(TopicSectionSchema).min(2),
        concepts: z
          .array(
            z.object({
              term: z.string().trim().min(1),
              definition: z.string().trim().min(2),
              mechanism: z.string().trim().optional(),
            })
          )
          .optional(),
        flashcards: z.array(TopicFlashcardSchema).min(4),
        quiz: z.array(TopicQuizSchema).min(4),
      });

      const runTopicBatch = async (sysPrompt: string, usrPrompt: string) => {
        let lastError = 'Invalid topic study response';
        for (let attempt = 1; attempt <= 2; attempt++) {
          const promptForAttempt =
            attempt === 1
              ? usrPrompt
              : `${usrPrompt}\n\nRETRY REQUIRED (${lastError}). Ensure valid JSON with >= 2 sections, >= 4 clean flashcards, and >= 4 clean 4-option quiz questions with no timestamps or speaker references.`;
          try {
            const llmRes = await callStudyJsonLLM(sysPrompt, promptForAttempt, 0.25, 3800, 26000);
            const rawParsed = parseJsonFromText(llmRes.text);
            const validated = TopicBatchResponseSchema.safeParse(rawParsed);
            if (!validated.success) {
              lastError = validated.error.issues.map((i) => i.message).join('; ');
              continue;
            }
            const cleanQuiz = validated.data.quiz.filter(
              (q) =>
                !hasDisallowedTopicText(q.question) &&
                !q.options.some(hasDisallowedTopicText) &&
                !hasDisallowedTopicText(q.explanation)
            );
            const cleanFc = validated.data.flashcards.filter(
              (fc) => !hasDisallowedTopicText(fc.front) && !hasDisallowedTopicText(fc.back)
            );
            if (cleanQuiz.length < 4 || cleanFc.length < 4) {
              lastError = `Filtered quiz (${cleanQuiz.length}) or flashcards (${cleanFc.length}) below minimum 4`;
              continue;
            }
            return {
              ...validated.data,
              quiz: cleanQuiz,
              flashcards: cleanFc,
            };
          } catch (batchErr: any) {
            lastError = batchErr?.message || 'LLM call failed';
          }
        }
        throw new Error(lastError);
      };

      const [batch1Settled, batch2Settled] = await Promise.allSettled([
        runTopicBatch(buildBatchSystemPrompt(batch1Fc, batch1Quiz, 'Part 1 (Foundations & Core Principles)'), userPrompt1),
        runTopicBatch(buildBatchSystemPrompt(batch2Fc, batch2Quiz, 'Part 2 (Applications & Exam Problems)'), userPrompt2),
      ]);

      const parsed1 = batch1Settled.status === 'fulfilled' ? batch1Settled.value : null;
      const parsed2 = batch2Settled.status === 'fulfilled' ? batch2Settled.value : null;
      const parsed = parsed1 || parsed2;

      if (!parsed) {
        return res.status(200).json({
          success: true,
          ok: true,
          topic: rawQuery,
          query: rawQuery,
          overview: `Study notes for ${rawQuery}.`,
          sections: [],
          concepts: [],
          flashcards: [],
          quiz: [],
          videos: videos || [],
        });
      }

      const rawSections = [
        ...(Array.isArray(parsed1?.sections) ? parsed1.sections : []),
        ...(Array.isArray(parsed2?.sections) ? parsed2.sections : []),
      ];

      const finalSections = rawSections
        .map((s: any, idx: number) => ({
          index: idx + 1,
          heading: String(s.title || s.heading || `Concept ${idx + 1}`),
          claim: String(s.claim || s.summary || ''),
          elaboration: String(s.elaboration || s.summary || s.claim || ''),
        }))
        .filter((s: any) => s.heading && s.elaboration);

      const rawConcepts = [
        ...(Array.isArray(parsed1?.concepts) ? parsed1.concepts : []),
        ...(Array.isArray(parsed2?.concepts) ? parsed2.concepts : []),
      ];
      let finalConcepts = rawConcepts
        .map((c: any) => ({
          term: String(c.term || ''),
          definition: String(c.definition || ''),
          mechanism: String(c.mechanism || ''),
        }))
        .filter((c: any) => c.term && c.definition);

      if (finalConcepts.length === 0) {
        finalConcepts = finalSections.slice(0, 6).map((s: any) => ({
          term: s.heading,
          definition: s.claim || s.elaboration,
          mechanism: s.elaboration.slice(0, 160),
        }));
      }

      const rawFlashcards = [
        ...(Array.isArray(parsed1?.flashcards) ? parsed1.flashcards : []),
        ...(Array.isArray(parsed2?.flashcards) ? parsed2.flashcards : []),
      ];
      const seenFronts = new Set<string>();
      const finalFlashcards = rawFlashcards
        .map((fc: any, idx: number) => ({
          id: `fc-${idx + 1}`,
          front: String(fc.front || '').trim(),
          back: String(fc.back || '').trim(),
          category: String(fc.category || 'Core Concept'),
        }))
        .filter((fc: any) => {
          if (!fc.front || !fc.back) return false;
          const norm = fc.front.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (!norm || seenFronts.has(norm)) return false;
          seenFronts.add(norm);
          return true;
        })
        .slice(0, 60)
        .map((fc: any, idx: number) => ({
          ...fc,
          id: `fc-${idx + 1}`,
        }));

      const rawQuizList = [
        ...(Array.isArray(parsed1?.quiz) ? parsed1.quiz : []),
        ...(Array.isArray(parsed2?.quiz) ? parsed2.quiz : []),
      ];
      const seenQuestions = new Set<string>();
      const finalQuiz = rawQuizList
        .map((q: any, idx: number) => {
          const shuffled = shuffleQuizOptions(
            Array.isArray(q.options) ? q.options.map(String).slice(0, 4) : [],
            typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < 4
              ? q.correctIndex
              : 0
          );
          return {
            id: `q-${idx + 1}`,
            question: String(q.question || '').trim(),
            options: shuffled.options,
            correctIndex: shuffled.correctIndex,
            explanation: String(q.explanation || '').trim(),
          };
        })
        .filter((q: any) => {
          if (!q.question || q.options.length !== 4) return false;
          const norm = q.question.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (!norm || seenQuestions.has(norm)) return false;
          seenQuestions.add(norm);
          return true;
        })
        .slice(0, 35)
        .map((q: any, idx: number) => ({
          ...q,
          id: `q-${idx + 1}`,
        }));

      if (finalFlashcards.length < 4 || finalQuiz.length < 4) {
        return res.status(502).json({
          success: false,
          ok: false,
          error: 'TOPIC_STUDY_FAILED',
          message: 'Could not generate enough valid quiz and flashcard items for this topic. Please tap Retry.',
        });
      }

      return res.json({
        success: true,
        query: rawQuery,
        subjectType: isProblemSolvingTopic ? 'problem_solving' : 'concept_heavy',
        overview: String(parsed?.overview || finalSections[0]?.elaboration || `${rawQuery} study overview`),
        sections: finalSections,
        concepts: finalConcepts,
        flashcards: finalFlashcards,
        quiz: finalQuiz,
        videos,
      });
    } catch (err: any) {
      console.error('Topic study error:', err);
      return res.status(502).json({
        success: false,
        ok: false,
        error: 'TOPIC_STUDY_FAILED',
        message: err?.message || 'Could not generate topic study materials right now. Please tap Retry.',
      });
    }
  });
}
