import { createEmptyCard, fsrs, Rating, State, type Card } from 'ts-fsrs';

export type ExamLevel = 'school' | 'national' | 'international' | 'university' | 'certification';
export type MockDifficulty = 'foundation' | 'exam' | 'hard';

export interface ExamResource {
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
  auditedAt?: number;
  status?: 'verified' | 'reachable' | 'unverified';
  wordCount?: number;
  readMinutes?: number;
  usefulnessScore?: number;
  usefulnessLabel?: 'Essential' | 'High value' | 'Supplementary' | 'Dated';
  bestFor?: string;
  usefulnessReason?: string;
  hasSolutions?: boolean;
}

export interface ExamBriefConcept {
  title: string;
  explanation: string;
  weightage: 'High' | 'Medium' | 'Core';
}

export interface ExamResearchPack {
  id: string;
  query: string;
  examName: string;
  level: ExamLevel;
  summary: string;
  examPattern: string;
  keyConcepts: ExamBriefConcept[];
  subTopics: string[];
  studyTips: string[];
  resources: ExamResource[];
  stats: {
    totalSources: number;
    pdfCount: number;
    pastPaperCount?: number;
    extractedCount: number;
    verifiedCount?: number;
    yearsCovered?: number[];
    yearRange?: string;
    totalReadMinutes?: number;
    researchedAt: number;
    auditedAt?: number;
  };
  createdAt: number;
}

export interface MockQuestion {
  id: string;
  topic: string;
  difficulty: MockDifficulty;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceHint: string;
}

export interface MockTopicBreakdown {
  topic: string;
  correct: number;
  wrong: number;
  skipped: number;
  total: number;
  accuracyPct: number;
}

export interface MockTestAttempt {
  id: string;
  title: string;
  topic: string;
  examName: string;
  difficulty: MockDifficulty;
  negativeMarking: boolean;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  rawScore: number;
  maxScore: number;
  accuracyPct: number;
  timeTakenSec: number;
  recommendedMinutes?: number;
  avgSecPerQuestion?: number;
  sourceYears?: number[];
  sourceCount?: number;
  verdictLabel?: 'Ready to level up' | 'Solid progress' | 'Needs review';
  verdictNote?: string;
  questions: MockQuestion[];
  answers: Record<string, number>;
  topicBreakdown: MockTopicBreakdown[];
  completedAt: number;
}

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface TopicRetentionRecord {
  topic: string;
  examName: string;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  attempts: number;
  lastScorePct: number;
  stabilityDays: number;
  difficultyScore?: number;
  dueAt?: number;
  reps?: number;
  lapses?: number;
  lastReviewedAt: number;
  fsrsCard?: SerializedFsrsCard;
}

export interface FeynmanSession {
  id: string;
  topic: string;
  examName: string;
  explanation: string;
  scorePct: number;
  clarityPct: number;
  accuracyPct: number;
  completenessPct: number;
  verdict: string;
  nailed: string[];
  gaps: string[];
  missingTerms: string[];
  modelAnswer: string;
  createdAt: number;
}

export interface VivaTurn {
  role: 'examiner' | 'student';
  text: string;
  scorePct?: number;
  feedback?: string;
  followUpFocus?: string;
  timestamp: number;
}

export interface VivaSession {
  id: string;
  topic: string;
  examName: string;
  turns: VivaTurn[];
  averageScorePct: number;
  completed: boolean;
  finalFeedback?: string;
  updatedAt: number;
}

export interface SkillGraphNode {
  id: string;
  title: string;
  tier: 'foundation' | 'core' | 'application';
  whyItMatters: string;
  dependsOn: string[];
}

export interface SkillGraph {
  id: string;
  topic: string;
  examName: string;
  nodes: SkillGraphNode[];
  createdAt: number;
}

export interface ScannedStudyDoc {
  id: string;
  title: string;
  markdown: string;
  formulasFound: number;
  wordCount: number;
  readMinutes: number;
  examYear?: number;
  createdAt: number;
}

export interface FsrsSettings {
  desiredRetention: number;
  targetExamDate?: string;
}

export interface ExamAgentState {
  researchPacks: ExamResearchPack[];
  mockAttempts: MockTestAttempt[];
  topicMastery: Record<string, TopicRetentionRecord>;
  feynmanHistory: FeynmanSession[];
  vivaHistory: VivaSession[];
  skillGraphs: SkillGraph[];
  scannedDocs: ScannedStudyDoc[];
  fsrsSettings: FsrsSettings;
}

const STORAGE_KEY = 'kinich_exam_agent_state_v1';
const MS_PER_DAY = 86_400_000;

function readState(): ExamAgentState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        researchPacks: [],
        mockAttempts: [],
        topicMastery: {},
        feynmanHistory: [],
        vivaHistory: [],
        skillGraphs: [],
        scannedDocs: [],
        fsrsSettings: { desiredRetention: 0.9 },
      };
    }
    const parsed = JSON.parse(raw);
    return {
      researchPacks: Array.isArray(parsed?.researchPacks) ? parsed.researchPacks : [],
      mockAttempts: Array.isArray(parsed?.mockAttempts) ? parsed.mockAttempts : [],
      topicMastery: parsed?.topicMastery && typeof parsed.topicMastery === 'object' ? parsed.topicMastery : {},
      feynmanHistory: Array.isArray(parsed?.feynmanHistory) ? parsed.feynmanHistory : [],
      vivaHistory: Array.isArray(parsed?.vivaHistory) ? parsed.vivaHistory : [],
      skillGraphs: Array.isArray(parsed?.skillGraphs) ? parsed.skillGraphs : [],
      scannedDocs: Array.isArray(parsed?.scannedDocs) ? parsed.scannedDocs : [],
      fsrsSettings: {
        desiredRetention:
          typeof parsed?.fsrsSettings?.desiredRetention === 'number'
            ? Math.min(0.97, Math.max(0.8, parsed.fsrsSettings.desiredRetention))
            : 0.9,
        targetExamDate:
          typeof parsed?.fsrsSettings?.targetExamDate === 'string' && parsed.fsrsSettings.targetExamDate
            ? parsed.fsrsSettings.targetExamDate
            : undefined,
      },
    };
  } catch {
    return {
      researchPacks: [],
      mockAttempts: [],
      topicMastery: {},
      feynmanHistory: [],
      vivaHistory: [],
      skillGraphs: [],
      scannedDocs: [],
      fsrsSettings: { desiredRetention: 0.9 },
    };
  }
}

function writeState(state: ExamAgentState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('kinich-exam-agent-updated'));
  } catch {
    // ignore storage quota errors gracefully
  }
}

function topicKey(topic: string, examName?: string): string {
  return `${(examName || '').trim().toLowerCase()}::${topic.trim().toLowerCase()}`;
}

function getScheduler(desiredRetention = 0.9) {
  return fsrs({
    request_retention: Math.min(0.97, Math.max(0.8, desiredRetention)),
    enable_fuzz: false,
  });
}

function hydrateCard(serialized: SerializedFsrsCard | undefined, fallbackNow: number): Card {
  if (serialized && typeof serialized.stability === 'number' && serialized.due) {
    return {
      due: new Date(serialized.due),
      stability: Math.max(0.1, serialized.stability),
      difficulty: Math.min(10, Math.max(1, serialized.difficulty || 5)),
      scheduled_days: Math.max(0, serialized.scheduled_days || 0),
      learning_steps: Math.max(0, serialized.learning_steps || 0),
      reps: Math.max(0, serialized.reps || 0),
      lapses: Math.max(0, serialized.lapses || 0),
      state: (serialized.state ?? State.New) as State,
      last_review: serialized.last_review ? new Date(serialized.last_review) : new Date(fallbackNow),
    };
  }
  return createEmptyCard(new Date(fallbackNow));
}

function serializeCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due.toISOString(),
    stability: Number(card.stability.toFixed(4)),
    difficulty: Number(card.difficulty.toFixed(4)),
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

function scorePctToFsrsRating(scorePct: number) {
  if (scorePct >= 88) return Rating.Easy;
  if (scorePct >= 70) return Rating.Good;
  if (scorePct >= 45) return Rating.Hard;
  return Rating.Again;
}

/**
 * Computes real FSRS v6 retrievability percentage for a topic at a given timestamp.
 */
export function computeRetentionPct(
  record: TopicRetentionRecord,
  now = Date.now(),
  desiredRetention = 0.9
): number {
  const scheduler = getScheduler(desiredRetention);
  if (record.fsrsCard && record.fsrsCard.reps > 0) {
    const card = hydrateCard(record.fsrsCard, record.lastReviewedAt || now);
    const r = scheduler.retrievability(card, new Date(now));
    const pct = typeof r === 'number' && Number.isFinite(r) ? r * 100 : 0;
    return Math.round(Math.max(1, Math.min(100, pct)));
  }
  // Legacy records before FSRS upgrade: graceful exponential fallback
  const elapsedDays = Math.max(0, (now - record.lastReviewedAt) / MS_PER_DAY);
  const stability = Math.max(0.5, record.stabilityDays || 1);
  const baseFactor = Math.min(1, Math.max(0.15, ((record.lastScorePct || 0) / 100) * 0.72 + 0.28));
  return Math.round(Math.max(5, Math.min(100, baseFactor * Math.exp(-elapsedDays / stability) * 100)));
}

function applyFsrsReview(
  state: ExamAgentState,
  input: {
    topic: string;
    examName: string;
    scorePct: number;
    correct?: number;
    wrong?: number;
    skipped?: number;
    now?: number;
  }
): TopicRetentionRecord {
  const now = input.now ?? Date.now();
  const key = topicKey(input.topic, input.examName);
  const prev = state.topicMastery[key];
  const scheduler = getScheduler(state.fsrsSettings.desiredRetention);
  const baseCard = hydrateCard(prev?.fsrsCard, prev?.lastReviewedAt || now);
  const rating = scorePctToFsrsRating(input.scorePct);
  const next = scheduler.next(baseCard, new Date(now), rating);
  const updatedCard = next.card;

  const record: TopicRetentionRecord = {
    topic: input.topic,
    examName: input.examName,
    correctCount: (prev?.correctCount || 0) + (input.correct ?? 0),
    wrongCount: (prev?.wrongCount || 0) + (input.wrong ?? 0),
    skippedCount: (prev?.skippedCount || 0) + (input.skipped ?? 0),
    attempts: (prev?.attempts || 0) + 1,
    lastScorePct: Math.round(input.scorePct),
    stabilityDays: Number(Math.max(0.1, updatedCard.stability).toFixed(2)),
    difficultyScore: Number(updatedCard.difficulty.toFixed(2)),
    dueAt: updatedCard.due.getTime(),
    reps: updatedCard.reps,
    lapses: updatedCard.lapses,
    lastReviewedAt: now,
    fsrsCard: serializeCard(updatedCard),
  };

  state.topicMastery[key] = record;
  return record;
}

export function buildSourceContextFromPack(
  pack: ExamResearchPack | null,
  selectedResourceIds?: string[],
  scannedDocs?: ScannedStudyDoc[]
): string {
  const parts: string[] = [];
  if (pack) {
    if (pack.summary) parts.push(`Overview: ${pack.summary}`);
    if (pack.keyConcepts.length > 0) {
      parts.push(
        'Key concepts:\n' + pack.keyConcepts.map((c) => `- ${c.title}: ${c.explanation}`).join('\n')
      );
    }
    const chosen = pack.resources.filter((r) => {
      if (!r.extractedText) return false;
      if (selectedResourceIds && selectedResourceIds.length > 0) {
        return selectedResourceIds.includes(r.id);
      }
      return true;
    });
    for (const res of chosen.slice(0, 3)) {
      parts.push(`Source (${res.title}):\n${res.extractedText!.slice(0, 2600)}`);
    }
  }
  if (scannedDocs && scannedDocs.length > 0) {
    for (const doc of scannedDocs.slice(0, 2)) {
      parts.push(`Scanned Notes (${doc.title}):\n${doc.markdown.slice(0, 2000)}`);
    }
  }
  return parts.join('\n\n').slice(0, 14000);
}

export const ExamAgentStore = {
  getState(): ExamAgentState {
    return readState();
  },

  updateFsrsSettings(patch: Partial<FsrsSettings>): FsrsSettings {
    const state = readState();
    state.fsrsSettings = {
      desiredRetention:
        typeof patch.desiredRetention === 'number'
          ? Math.min(0.97, Math.max(0.8, patch.desiredRetention))
          : state.fsrsSettings.desiredRetention,
      targetExamDate:
        patch.targetExamDate !== undefined
          ? patch.targetExamDate || undefined
          : state.fsrsSettings.targetExamDate,
    };
    writeState(state);
    return state.fsrsSettings;
  },

  saveResearchPack(pack: Omit<ExamResearchPack, 'id' | 'createdAt'> & { id?: string }): ExamResearchPack {
    const state = readState();
    const record: ExamResearchPack = {
      ...pack,
      id: pack.id || `pack_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    state.researchPacks = [record, ...state.researchPacks.filter((p) => p.id !== record.id)].slice(0, 30);
    writeState(state);
    return record;
  },

  updateResourceExtraction(
    packId: string,
    resourceId: string,
    extracted: {
      title: string;
      content: string;
      pageCount?: number;
      wordCount?: number;
      readMinutes?: number;
      examYear?: number;
      yearRange?: string;
      auditedAt?: number;
    }
  ): ExamResearchPack | null {
    const state = readState();
    const pack = state.researchPacks.find((p) => p.id === packId);
    if (!pack) return null;
    const res = pack.resources.find((r) => r.id === resourceId);
    if (!res) return null;
    res.extracted = true;
    res.status = 'verified';
    res.extractedTitle = extracted.title;
    res.extractedText = extracted.content;
    if (extracted.pageCount) res.extractedPages = extracted.pageCount;
    if (extracted.wordCount) res.wordCount = extracted.wordCount;
    if (extracted.readMinutes) res.readMinutes = extracted.readMinutes;
    if (extracted.examYear && !res.examYear) res.examYear = extracted.examYear;
    if (extracted.yearRange && !res.yearRange) res.yearRange = extracted.yearRange;
    res.auditedAt = extracted.auditedAt || Date.now();
    if (typeof res.usefulnessScore === 'number') {
      res.usefulnessScore = Math.min(99, res.usefulnessScore + 6);
    }
    pack.stats.extractedCount = pack.resources.filter((r) => r.extracted).length;
    pack.stats.verifiedCount = pack.resources.filter((r) => r.status === 'verified').length;
    pack.stats.auditedAt = Date.now();
    const years = Array.from(
      new Set(pack.resources.map((r) => r.examYear).filter((y): y is number => typeof y === 'number'))
    ).sort((a, b) => a - b);
    pack.stats.yearsCovered = years;
    pack.stats.yearRange =
      years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years.length === 1 ? String(years[0]) : undefined;
    writeState(state);
    return pack;
  },

  deleteResearchPack(packId: string): void {
    const state = readState();
    state.researchPacks = state.researchPacks.filter((p) => p.id !== packId);
    writeState(state);
  },

  saveScannedDoc(doc: Omit<ScannedStudyDoc, 'id' | 'createdAt'>): ScannedStudyDoc {
    const state = readState();
    const record: ScannedStudyDoc = {
      ...doc,
      id: `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    state.scannedDocs = [record, ...state.scannedDocs].slice(0, 25);
    writeState(state);
    return record;
  },

  deleteScannedDoc(docId: string): void {
    const state = readState();
    state.scannedDocs = state.scannedDocs.filter((d) => d.id !== docId);
    writeState(state);
  },

  recordFeynmanSession(session: Omit<FeynmanSession, 'id' | 'createdAt'>): FeynmanSession {
    const state = readState();
    const record: FeynmanSession = {
      ...session,
      id: `feyn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    state.feynmanHistory = [record, ...state.feynmanHistory].slice(0, 40);
    applyFsrsReview(state, {
      topic: session.topic,
      examName: session.examName,
      scorePct: session.scorePct,
      correct: session.scorePct >= 65 ? 1 : 0,
      wrong: session.scorePct < 65 ? 1 : 0,
    });
    writeState(state);
    return record;
  },

  saveVivaSession(session: VivaSession): VivaSession {
    const state = readState();
    state.vivaHistory = [session, ...state.vivaHistory.filter((s) => s.id !== session.id)].slice(0, 30);
    if (session.completed && session.turns.some((t) => typeof t.scorePct === 'number')) {
      applyFsrsReview(state, {
        topic: session.topic,
        examName: session.examName,
        scorePct: session.averageScorePct,
        correct: session.averageScorePct >= 65 ? 1 : 0,
        wrong: session.averageScorePct < 65 ? 1 : 0,
      });
    }
    writeState(state);
    return session;
  },

  saveSkillGraph(graph: Omit<SkillGraph, 'id' | 'createdAt'>): SkillGraph {
    const state = readState();
    const record: SkillGraph = {
      ...graph,
      id: `graph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    state.skillGraphs = [
      record,
      ...state.skillGraphs.filter((g) => g.topic.toLowerCase() !== record.topic.toLowerCase()),
    ].slice(0, 20);
    writeState(state);
    return record;
  },

  recordMockAttempt(attemptInput: {
    title: string;
    topic: string;
    examName: string;
    difficulty: MockDifficulty;
    negativeMarking: boolean;
    questions: MockQuestion[];
    answers: Record<string, number>;
    timeTakenSec: number;
    recommendedMinutes?: number;
    sourceYears?: number[];
    sourceCount?: number;
  }): MockTestAttempt {
    const { questions, answers, negativeMarking } = attemptInput;
    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;

    const breakdownMap = new Map<string, MockTopicBreakdown>();
    for (const q of questions) {
      const subTopic = q.topic || attemptInput.topic;
      if (!breakdownMap.has(subTopic)) {
        breakdownMap.set(subTopic, { topic: subTopic, correct: 0, wrong: 0, skipped: 0, total: 0, accuracyPct: 0 });
      }
      const bucket = breakdownMap.get(subTopic)!;
      bucket.total += 1;

      const ans = answers[q.id];
      if (typeof ans !== 'number') {
        skippedCount += 1;
        bucket.skipped += 1;
      } else if (ans === q.correctIndex) {
        correctCount += 1;
        bucket.correct += 1;
      } else {
        wrongCount += 1;
        bucket.wrong += 1;
      }
    }

    const topicBreakdown = Array.from(breakdownMap.values()).map((b) => ({
      ...b,
      accuracyPct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0,
    }));

    const maxScore = questions.length * (negativeMarking ? 4 : 1);
    const rawScore = negativeMarking ? Math.max(0, correctCount * 4 - wrongCount * 1) : correctCount;
    const accuracyPct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
    const safeTimeSec = Math.max(1, attemptInput.timeTakenSec);
    const recommendedMinutes = attemptInput.recommendedMinutes || Math.max(5, Math.ceil(questions.length * 1.5));
    const avgSecPerQuestion = questions.length > 0 ? Math.round(safeTimeSec / questions.length) : 0;
    const targetSecPerQ = Math.round((recommendedMinutes * 60) / Math.max(1, questions.length));
    const weakCount = topicBreakdown.filter((t) => t.accuracyPct < 70).length;

    let verdictLabel: MockTestAttempt['verdictLabel'] = 'Needs review';
    let verdictNote = '';
    if (accuracyPct >= 80 && avgSecPerQuestion <= targetSecPerQ * 1.1) {
      verdictLabel = 'Ready to level up';
      verdictNote = `Strong accuracy (${accuracyPct}%) at ${avgSecPerQuestion}s/q pace. Try a harder mock next.`;
    } else if (accuracyPct >= 60) {
      verdictLabel = 'Solid progress';
      verdictNote =
        weakCount > 0
          ? `Useful diagnostic — flagged ${weakCount} weak sub-topic${weakCount === 1 ? '' : 's'} to retest (${avgSecPerQuestion}s/q).`
          : `Good pace (${avgSecPerQuestion}s/q vs ${targetSecPerQ}s target). Review missed explanations to lock it in.`;
    } else {
      verdictLabel = 'Needs review';
      verdictNote = `High-value learning test — save missed questions to Daily Recall and teach weak concepts back.`;
    }

    const attempt: MockTestAttempt = {
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: attemptInput.title,
      topic: attemptInput.topic,
      examName: attemptInput.examName,
      difficulty: attemptInput.difficulty,
      negativeMarking,
      totalQuestions: questions.length,
      correctCount,
      wrongCount,
      skippedCount,
      rawScore,
      maxScore,
      accuracyPct,
      timeTakenSec: safeTimeSec,
      recommendedMinutes,
      avgSecPerQuestion,
      sourceYears: attemptInput.sourceYears || [],
      sourceCount: attemptInput.sourceCount || 0,
      verdictLabel,
      verdictNote,
      questions,
      answers,
      topicBreakdown,
      completedAt: Date.now(),
    };

    const state = readState();
    state.mockAttempts = [attempt, ...state.mockAttempts].slice(0, 60);

    const now = Date.now();
    for (const bucket of topicBreakdown) {
      applyFsrsReview(state, {
        topic: bucket.topic,
        examName: attemptInput.examName,
        scorePct: bucket.accuracyPct,
        correct: bucket.correct,
        wrong: bucket.wrong,
        skipped: bucket.skipped,
        now,
      });
    }

    writeState(state);
    return attempt;
  },

  deleteMockAttempt(attemptId: string): void {
    const state = readState();
    state.mockAttempts = state.mockAttempts.filter((a) => a.id !== attemptId);
    writeState(state);
  },

  findTopicRetention(topic: string, now = Date.now()): number | null {
    const state = readState();
    const target = topic.trim().toLowerCase();
    const hit = Object.values(state.topicMastery).find(
      (r) =>
        r.topic.toLowerCase() === target ||
        r.topic.toLowerCase().includes(target) ||
        target.includes(r.topic.toLowerCase())
    );
    if (!hit) return null;
    return computeRetentionPct(hit, now, state.fsrsSettings.desiredRetention);
  },

  getRetentionOverview(now = Date.now()) {
    const state = readState();
    const desired = state.fsrsSettings.desiredRetention || 0.9;
    const records = Object.values(state.topicMastery).map((r) => {
      const retentionPct = computeRetentionPct(r, now, desired);
      const dueAt = r.dueAt ?? (r.fsrsCard?.due ? new Date(r.fsrsCard.due).getTime() : now);
      return {
        ...r,
        retentionPct,
        dueAt,
        isDueNow: dueAt <= now + 3_600_000,
        daysUntilDue: Math.max(0, Math.ceil((dueAt - now) / MS_PER_DAY)),
        daysSinceReview: Math.max(0, Math.floor((now - r.lastReviewedAt) / MS_PER_DAY)),
      };
    });
    records.sort((a, b) => a.retentionPct - b.retentionPct);

    const overallRetentionPct =
      records.length > 0
        ? Math.round(records.reduce((sum, r) => sum + r.retentionPct, 0) / records.length)
        : 0;
    const avgScorePct =
      state.mockAttempts.length > 0
        ? Math.round(state.mockAttempts.reduce((sum, a) => sum + a.accuracyPct, 0) / state.mockAttempts.length)
        : 0;
    const weakTopics = records.filter((r) => r.retentionPct < Math.round(desired * 100 - 15));
    const dueNowCount = records.filter((r) => r.isDueNow).length;
    const totalQuestionsAnswered = state.mockAttempts.reduce((sum, a) => sum + a.totalQuestions, 0);
    const totalStudyTimeSec = state.mockAttempts.reduce((sum, a) => sum + (a.timeTakenSec || 0), 0);
    const savedPdfsCount = state.researchPacks.reduce((sum, p) => sum + p.stats.pdfCount, 0);
    const savedPastPapersCount = state.researchPacks.reduce(
      (sum, p) => sum + (p.stats.pastPaperCount ?? p.resources.filter((r) => r.kind === 'past_paper').length),
      0
    );
    const allYears = Array.from(
      new Set(
        state.researchPacks.flatMap((p) =>
          p.stats.yearsCovered && p.stats.yearsCovered.length > 0
            ? p.stats.yearsCovered
            : p.resources.map((r) => r.examYear).filter((y): y is number => typeof y === 'number')
        )
      )
    ).sort((a, b) => a - b);
    const lastAuditedAt = state.researchPacks.reduce(
      (max, p) => Math.max(max, p.stats.auditedAt || p.stats.researchedAt || p.createdAt),
      0
    );

    let daysUntilExam: number | null = null;
    let projectedRetentionAtExam: number | null = null;
    if (state.fsrsSettings.targetExamDate) {
      const targetTs = new Date(`${state.fsrsSettings.targetExamDate}T09:00:00`).getTime();
      if (Number.isFinite(targetTs)) {
        daysUntilExam = Math.max(0, Math.ceil((targetTs - now) / MS_PER_DAY));
        if (records.length > 0) {
          projectedRetentionAtExam = Math.round(
            records.reduce((sum, r) => sum + computeRetentionPct(r, targetTs, desired), 0) / records.length
          );
        }
      }
    }

    const dailyReviewTarget =
      daysUntilExam !== null && daysUntilExam > 0 && records.length > 0
        ? Math.max(1, Math.ceil((weakTopics.length + dueNowCount) / Math.min(daysUntilExam, 7)))
        : Math.max(0, dueNowCount);

    return {
      overallRetentionPct,
      avgScorePct,
      testsTaken: state.mockAttempts.length,
      totalQuestionsAnswered,
      totalStudyTimeSec,
      savedPdfsCount,
      savedPastPapersCount,
      yearsCovered: allYears,
      yearRange:
        allYears.length > 1
          ? `${allYears[0]}–${allYears[allYears.length - 1]}`
          : allYears.length === 1
          ? String(allYears[0])
          : '',
      lastAuditedAt,
      desiredRetention: desired,
      targetExamDate: state.fsrsSettings.targetExamDate,
      daysUntilExam,
      projectedRetentionAtExam,
      dueNowCount,
      dailyReviewTarget,
      weakTopics,
      topics: records,
      recentTrend: [...state.mockAttempts]
        .slice(0, 10)
        .reverse()
        .map((a, i) => ({
          label: `#${i + 1}`,
          name: a.topic.slice(0, 18),
          score: a.accuracyPct,
        })),
    };
  },
};
