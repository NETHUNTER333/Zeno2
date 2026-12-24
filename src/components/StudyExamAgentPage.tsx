import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Flag,
  Loader2,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import { apiFetch } from '../lib/apiBase';
import {
  ExamAgentStore,
  buildSourceContextFromPack,
  type ExamLevel,
  type ExamResearchPack,
  type ExamResource,
  type MockDifficulty,
  type MockQuestion,
  type MockTestAttempt,
  type ScannedStudyDoc,
} from '../lib/examAgentStore';
import { StudyLoopStore } from '../lib/studyLoopStore';
import { initExamAgentCloudSync } from '../lib/examAgentCloudSync';
import { MathMarkdown } from './MathMarkdown';
import { StudyExamPracticeTab } from './StudyExamPracticeTab';

type AgentTab = 'research' | 'mock' | 'practice' | 'retention' | 'history';

interface StudyExamAgentPageProps {
  isDark?: boolean;
  initialTopic?: string;
  onBack: () => void;
  onAskTutor?: (prompt: string, topicOverride?: string) => void;
}

const EXAM_PRESETS = [
  'JEE Main',
  'NEET',
  'UPSC',
  'GATE',
  'SAT',
  'MCAT',
  'GRE',
  'IELTS',
  'IB',
  'USMLE',
];

const KIND_LABELS: Record<ExamResource['kind'], string> = {
  pdf: 'PDF',
  past_paper: 'Past paper',
  syllabus: 'Syllabus',
  paper: 'Paper',
  notes: 'Notes',
};

function safeHttpHref(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatAuditDate(ts?: number): string {
  if (!ts) return 'Unchecked';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatMinutesLabel(mins?: number): string | null {
  if (!mins || mins <= 0) return null;
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `~${h}h ${m}m` : `~${h}h`;
  }
  return `~${mins} min`;
}

function formatTotalStudyTime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

async function safeReadJson(res: Response): Promise<{ ok: boolean; data: any; isHtmlError?: boolean; error?: string }> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const looksLikeHtml = contentType.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(rawText);
  if (looksLikeHtml) {
    return {
      ok: false,
      data: null,
      isHtmlError: true,
      error:
        res.status === 504 || res.status === 502 || res.status === 503
          ? 'The server timed out or restarted while building this request. Please try again.'
          : res.status === 404
          ? 'The exam agent endpoint is still loading. Please refresh and try again.'
          : 'Received an unexpected web page instead of JSON. Please try again in a moment.',
    };
  }
  if (!rawText.trim()) {
    return { ok: false, data: null, error: 'Empty response from server. Please try again.' };
  }
  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, data: null, error: 'Could not read server response. Please try again.' };
  }
}

export const StudyExamAgentPage: React.FC<StudyExamAgentPageProps> = ({
  isDark = true,
  initialTopic = '',
  onBack,
}) => {
  const [tab, setTab] = useState<AgentTab>('research');
  const [storeVersion, setStoreVersion] = useState(0);

  // Research state
  const [queryInput, setQueryInput] = useState(initialTopic);
  const [examNameInput, setExamNameInput] = useState('');
  const [examLevel, setExamLevel] = useState<ExamLevel>('national');
  const [includeScholarly, setIncludeScholarly] = useState(true);
  const [showResearchOptions, setShowResearchOptions] = useState(false);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStepLabel, setResearchStepLabel] = useState('');
  const [researchError, setResearchError] = useState<string | null>(null);
  const [activePack, setActivePack] = useState<ExamResearchPack | null>(null);
  const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
  const [resourceFilter, setResourceFilter] = useState<'all' | 'past_paper' | 'pdf' | 'recent' | 'essential'>('all');
  const [resourceSort, setResourceSort] = useState<'useful' | 'newest' | 'shortest'>('useful');

  // Inline Document Reader state
  const [readerResource, setReaderResource] = useState<ExamResource | null>(null);
  const [readerScannedDoc, setReaderScannedDoc] = useState<ScannedStudyDoc | null>(null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerError, setReaderError] = useState<string | null>(null);

  // Scan page (Vision OCR) state
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // FSRS Goal Settings Modal state
  const [showFsrsGoalModal, setShowFsrsGoalModal] = useState(false);
  const [goalDateDraft, setGoalDateDraft] = useState('');
  const [goalRetentionDraft, setGoalRetentionDraft] = useState(90);

  // Mock test config state
  const [mockTopic, setMockTopic] = useState(initialTopic);
  const [mockExamName, setMockExamName] = useState('');
  const [mockDifficulty, setMockDifficulty] = useState<MockDifficulty>('exam');
  const [mockCount, setMockCount] = useState<number>(10);
  const [mockNegativeMarking, setMockNegativeMarking] = useState(false);
  const [mockUsePackContext, setMockUsePackContext] = useState(true);
  const [mockFocusWeakOnly, setMockFocusWeakOnly] = useState(false);
  const [mockLoading, setMockLoading] = useState(false);
  const [mockError, setMockError] = useState<string | null>(null);

  // Active Mock Runner state
  const [activeMock, setActiveMock] = useState<{
    title: string;
    topic: string;
    examName: string;
    difficulty: MockDifficulty;
    negativeMarking: boolean;
    durationMinutes: number;
    questions: MockQuestion[];
    startedAt: number;
    sourceYears?: number[];
    sourceCount?: number;
  } | null>(null);
  const [mockIndex, setMockIndex] = useState(0);
  const [mockAnswers, setMockAnswers] = useState<Record<string, number>>({});
  const [mockFlagged, setMockFlagged] = useState<Record<string, boolean>>({});
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reviewAttempt, setReviewAttempt] = useState<MockTestAttempt | null>(null);
  const [recallToast, setRecallToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setRecallToast(msg);
    window.setTimeout(() => setRecallToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  // Subscribe to store updates & start authenticated Firestore sync
  useEffect(() => {
    initExamAgentCloudSync();
    const refresh = () => setStoreVersion((v) => v + 1);
    window.addEventListener('kinich-exam-agent-updated', refresh);
    return () => window.removeEventListener('kinich-exam-agent-updated', refresh);
  }, []);

  const agentState = useMemo(() => ExamAgentStore.getState(), [storeVersion]);
  const retention = useMemo(() => ExamAgentStore.getRetentionOverview(), [storeVersion]);

  const filteredResources = useMemo(() => {
    if (!activePack) return [];
    const recentCutoff = new Date().getFullYear() - 3;
    let list = [...activePack.resources];
    if (resourceFilter === 'past_paper') list = list.filter((r) => r.kind === 'past_paper');
    else if (resourceFilter === 'pdf') list = list.filter((r) => r.kind === 'pdf' || r.kind === 'paper');
    else if (resourceFilter === 'recent') list = list.filter((r) => typeof r.examYear === 'number' && r.examYear >= recentCutoff);
    else if (resourceFilter === 'essential') list = list.filter((r) => (r.usefulnessScore ?? 0) >= 66 || r.usefulnessLabel === 'Essential' || r.usefulnessLabel === 'High value');

    if (resourceSort === 'newest') {
      list.sort((a, b) => (b.examYear || 0) - (a.examYear || 0) || (b.usefulnessScore || 0) - (a.usefulnessScore || 0));
    } else if (resourceSort === 'shortest') {
      list.sort((a, b) => (a.readMinutes || 999) - (b.readMinutes || 999));
    } else {
      list.sort((a, b) => (b.usefulnessScore || 0) - (a.usefulnessScore || 0) || (b.examYear || 0) - (a.examYear || 0));
    }
    return list;
  }, [activePack, resourceFilter, resourceSort]);

  // Restore latest pack softly on mount
  useEffect(() => {
    if (!activePack && agentState.researchPacks.length > 0 && !initialTopic) {
      const latest = agentState.researchPacks[0];
      setActivePack(latest);
      setMockTopic((prev) => prev || latest.query);
      setMockExamName((prev) => prev || latest.examName);
    }
  }, [agentState.researchPacks, activePack, initialTopic]);

  // Active mock timer
  useEffect(() => {
    if (!activeMock) return;
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - activeMock.startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeMock]);

  // Theme tokens (strict monochrome, spacious, calm)
  const bgPage = isDark ? 'bg-[#09090b] text-zinc-100' : 'bg-[#fafafa] text-zinc-900';
  const surface = isDark ? 'bg-[#121215] border-white/[0.08]' : 'bg-white border-black/[0.07]';
  const surfaceSubtle = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.035]';
  const borderHair = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const primaryBtn = isDark
    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
    : 'bg-zinc-900 text-white hover:bg-zinc-800';
  const secondaryBtn = isDark
    ? 'bg-white/[0.06] text-zinc-100 hover:bg-white/[0.11] border border-white/[0.08]'
    : 'bg-white text-zinc-900 hover:bg-zinc-100 border border-black/[0.09]';
  const inputCls = isDark
    ? 'bg-[#121215] border-white/[0.1] text-zinc-100 placeholder:text-zinc-500 focus:border-white/30'
    : 'bg-white border-black/[0.1] text-zinc-900 placeholder:text-zinc-400 focus:border-black/30';

  const handleRunResearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = queryInput.trim();
    if (!q || researchLoading) return;

    setResearchError(null);
    setResearchLoading(true);
    setResearchStepLabel('Searching PDFs, syllabus & study notes...');

    const stepTimer1 = window.setTimeout(() => {
      setResearchStepLabel('Extracting clean text from top sources...');
    }, 2400);
    const stepTimer2 = window.setTimeout(() => {
      setResearchStepLabel('Building exam brief & sub-topic map...');
    }, 5500);

    try {
      const res = await apiFetch('/api/study/exam-agent/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          examName: examNameInput.trim(),
          level: examLevel,
          includeScholarly,
          maxExtractSources: 3,
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not complete research.');
      }
      const data = parsed.data;

      const saved = ExamAgentStore.saveResearchPack({
        query: data.query || q,
        examName: data.examName || examNameInput.trim(),
        level: data.level || examLevel,
        summary: data.brief?.summary || '',
        examPattern: data.brief?.examPattern || '',
        keyConcepts: data.brief?.keyConcepts || [],
        subTopics: data.brief?.subTopics || [q],
        studyTips: data.brief?.studyTips || [],
        resources: data.resources || [],
        stats: data.stats || {
          totalSources: (data.resources || []).length,
          pdfCount: 0,
          extractedCount: 0,
          researchedAt: Date.now(),
        },
      });

      setActivePack(saved);
      setSelectedResourceIds(saved.resources.filter((r) => r.extracted).map((r) => r.id));
      setMockTopic(saved.query);
      setMockExamName(saved.examName);
    } catch (err: any) {
      setResearchError(err?.message || 'Research failed. Please try again.');
    } finally {
      window.clearTimeout(stepTimer1);
      window.clearTimeout(stepTimer2);
      setResearchLoading(false);
      setResearchStepLabel('');
    }
  };

  const handleOpenReader = async (resource: ExamResource) => {
    setReaderError(null);
    setReaderResource(resource);
    if (resource.extractedText) return;

    setReaderLoading(true);
    try {
      const res = await apiFetch('/api/study/exam-agent/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: resource.url }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not extract readable text from this document.');
      }
      const data = parsed.data;
      const updatedRes: ExamResource = {
        ...resource,
        extracted: true,
        status: 'verified',
        extractedTitle: data.title || resource.title,
        extractedText: data.content,
        extractedPages: data.pageCount,
        wordCount: data.wordCount ?? resource.wordCount,
        readMinutes: data.readMinutes ?? resource.readMinutes,
        examYear: resource.examYear ?? data.examYear,
        yearRange: resource.yearRange ?? data.yearRange,
        auditedAt: data.auditedAt || Date.now(),
      };
      setReaderResource(updatedRes);
      if (activePack) {
        const updatedPack = ExamAgentStore.updateResourceExtraction(activePack.id, resource.id, {
          title: updatedRes.extractedTitle || resource.title,
          content: data.content,
          pageCount: data.pageCount,
          wordCount: data.wordCount,
          readMinutes: data.readMinutes,
          examYear: data.examYear,
          yearRange: data.yearRange,
          auditedAt: data.auditedAt,
        });
        if (updatedPack) {
          setActivePack({ ...updatedPack });
          setSelectedResourceIds((prev) =>
            prev.includes(resource.id) ? prev : [...prev, resource.id]
          );
        }
      }
    } catch (err: any) {
      setReaderError(err?.message || 'Unable to read this file inside the app.');
    } finally {
      setReaderLoading(false);
    }
  };

  const handleScanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setScanError('Please upload a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setScanError('Image must be under 5 MB. Crop tighter and try again.');
      return;
    }

    setScanError(null);
    setScanLoading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the selected image.'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch('/api/study/exam-agent/vision-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: dataUrl,
          hint: queryInput.trim() || examNameInput.trim() || file.name.replace(/\.[^.]+$/, ''),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not scan that page.');
      }

      const saved = ExamAgentStore.saveScannedDoc({
        title: parsed.data.title || 'Scanned Study Notes',
        markdown: parsed.data.markdown || '',
        formulasFound: Number(parsed.data.formulasFound || 0),
        wordCount: Number(parsed.data.wordCount || 0),
        readMinutes: Number(parsed.data.readMinutes || 2),
        examYear: typeof parsed.data.examYear === 'number' ? parsed.data.examYear : undefined,
      });
      setReaderResource(null);
      setReaderError(null);
      setReaderScannedDoc(saved);
      showToast(`Scanned "${saved.title}" · ready for mock tests & practice.`);
    } catch (err: any) {
      setScanError(err?.message || 'Scan failed. Try a clearer photo.');
    } finally {
      setScanLoading(false);
    }
  };

  const handleOpenFsrsGoal = () => {
    setGoalDateDraft(retention.targetExamDate || '');
    setGoalRetentionDraft(Math.round((retention.desiredRetention || 0.9) * 100));
    setShowFsrsGoalModal(true);
  };

  const handleSaveFsrsGoal = (e: React.FormEvent) => {
    e.preventDefault();
    ExamAgentStore.updateFsrsSettings({
      targetExamDate: goalDateDraft.trim() || undefined,
      desiredRetention: Math.min(0.97, Math.max(0.8, goalRetentionDraft / 100)),
    });
    setShowFsrsGoalModal(false);
    showToast('Updated FSRS memory schedule.');
  };

  const handleToggleResourceSelection = (id: string) => {
    setSelectedResourceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleStartMockTest = async (overrides?: {
    topic?: string;
    examName?: string;
    focusTopics?: string[];
    count?: number;
  }) => {
    const topicToUse = (overrides?.topic ?? mockTopic).trim();
    if (!topicToUse || mockLoading) {
      setMockError('Enter a topic first or run Research to pick one.');
      return;
    }

    const examToUse = (overrides?.examName ?? mockExamName).trim();
    const focusTopics =
      overrides?.focusTopics ??
      (mockFocusWeakOnly
        ? retention.weakTopics.map((t) => t.topic).slice(0, 6)
        : activePack?.subTopics?.slice(0, 5) || []);

    const sourceContext =
      mockUsePackContext && (activePack || agentState.scannedDocs.length > 0)
        ? buildSourceContextFromPack(activePack, selectedResourceIds, agentState.scannedDocs)
        : '';

    setMockError(null);
    setReviewAttempt(null);
    setMockLoading(true);
    setTab('mock');

    const chosenResources =
      mockUsePackContext && activePack
        ? activePack.resources.filter((r) => selectedResourceIds.includes(r.id))
        : [];
    const sourceYears = Array.from(
      new Set(chosenResources.map((r) => r.examYear).filter((y): y is number => typeof y === 'number'))
    ).sort((a, b) => a - b);

    const requestBody = JSON.stringify({
      topic: topicToUse,
      examName: examToUse,
      difficulty: mockDifficulty,
      questionCount: overrides?.count ?? mockCount,
      negativeMarking: mockNegativeMarking,
      focusTopics,
      sourceContext,
      sourceYears,
      sourceCount: chosenResources.length,
    });

    try {
      let data: any = null;
      let lastError = 'Could not generate mock test.';
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await apiFetch('/api/study/exam-agent/mock-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        });
        const parsed = await safeReadJson(res);
        if (parsed.ok && res.ok && parsed.data?.ok && Array.isArray(parsed.data.questions) && parsed.data.questions.length > 0) {
          data = parsed.data;
          break;
        }
        lastError = parsed.error || parsed.data?.error || lastError;
        if (!parsed.isHtmlError && res.status >= 400 && res.status < 500) break;
      }

      if (!data) {
        throw new Error(lastError);
      }

      setActiveMock({
        title: data.title || `${topicToUse} Mock Test`,
        topic: topicToUse,
        examName: examToUse,
        difficulty: data.difficulty || mockDifficulty,
        negativeMarking: Boolean(data.negativeMarking),
        durationMinutes: data.durationMinutes || Math.max(5, Math.ceil(data.questions.length * 1.5)),
        questions: data.questions,
        startedAt: Date.now(),
        sourceYears: Array.isArray(data.sourceYears) ? data.sourceYears : sourceYears,
        sourceCount: typeof data.sourceCount === 'number' ? data.sourceCount : chosenResources.length,
      });
      setMockIndex(0);
      setMockAnswers({});
      setMockFlagged({});
      setElapsedSec(0);
    } catch (err: any) {
      setMockError(err?.message || 'Mock test generation failed. Try 5 or 10 questions.');
    } finally {
      setMockLoading(false);
    }
  };

  const handleSubmitMock = () => {
    if (!activeMock) return;
    const attempt = ExamAgentStore.recordMockAttempt({
      title: activeMock.title,
      topic: activeMock.topic,
      examName: activeMock.examName,
      difficulty: activeMock.difficulty,
      negativeMarking: activeMock.negativeMarking,
      questions: activeMock.questions,
      answers: mockAnswers,
      timeTakenSec: Math.max(1, elapsedSec),
      recommendedMinutes: activeMock.durationMinutes,
      sourceYears: activeMock.sourceYears,
      sourceCount: activeMock.sourceCount,
    });
    setActiveMock(null);
    setReviewAttempt(attempt);
  };

  const handleSaveMissedToRecall = async (attempt: MockTestAttempt) => {
    const missed = attempt.questions.filter((q) => attempt.answers[q.id] !== q.correctIndex);
    if (missed.length === 0) {
      setRecallToast('Nothing missed — great run.');
      window.setTimeout(() => setRecallToast(null), 2600);
      return;
    }

    const result = await StudyLoopStore.addCardsToRecall(
      missed.map((q) => ({
        type: 'quiz' as const,
        front: q.question,
        back: `${q.options[q.correctIndex]}\n\n${q.explanation}`,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        subject: attempt.examName || attempt.topic,
        chapter: q.topic || attempt.topic,
      }))
    );

    if (result.ok) {
      setRecallToast(`Saved ${result.addedCount} missed question${result.addedCount === 1 ? '' : 's'} to Daily Recall.`);
      window.setTimeout(() => setRecallToast(null), 3200);
    } else if (result.requiresSignIn) {
      setRecallToast('Sign in to save cards to Daily Recall.');
      window.setTimeout(() => setRecallToast(null), 3200);
    }
  };

  const currentQuestion = activeMock?.questions[mockIndex] || null;
  const remainingSec = activeMock ? Math.max(0, activeMock.durationMinutes * 60 - elapsedSec) : 0;

  return (
    <div className={`min-h-full w-full flex flex-col ${bgPage}`}>
      {/* Sticky Minimal Top Header */}
      <header
        className={`sticky top-0 z-20 border-b backdrop-blur-md ${
          isDark ? 'bg-[#09090b]/90 border-white/[0.07]' : 'bg-[#fafafa]/90 border-black/[0.07]'
        }`}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark ? 'hover:bg-white/[0.08] text-zinc-200' : 'hover:bg-black/[0.06] text-zinc-800'
              }`}
              aria-label="Back to Study Space"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
            </button>
            <h1 className="text-sm sm:text-[15px] font-semibold tracking-tight truncate">
              Exam Agent
            </h1>
          </div>

          <nav
            aria-label="Exam Agent views"
            className={`inline-flex items-center p-1 rounded-full overflow-x-auto max-w-full ${surfaceSubtle}`}
          >
            {(
              [
                { id: 'research', label: 'Research' },
                { id: 'mock', label: 'Mock' },
                { id: 'practice', label: 'Practice' },
                { id: 'retention', label: 'Retention' },
                { id: 'history', label: 'History' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? isDark
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'bg-zinc-900 text-white shadow-sm'
                    : `${muted} hover:text-current`
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-9 space-y-8 pb-20">
        {recallToast && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-2 ${surface}`}
          >
            <span>{recallToast}</span>
            <button
              type="button"
              onClick={() => setRecallToast(null)}
              className={`cursor-pointer ${muted} hover:text-current`}
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 1: RESEARCH (WEB + PDFs + NOTES + SYLLABUS BRIEF)        */}
        {/* ============================================================ */}
        {tab === 'research' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Research any exam or topic
              </h2>
              <p className={`text-sm sm:text-[15px] leading-relaxed max-w-2xl ${muted}`}>
                Finds real PDFs, past papers, and study notes online, reads the top sources for you, and turns them into timed mock tests.
              </p>
            </div>

            {/* Rounded Search Form */}
            <form onSubmit={handleRunResearch} className="space-y-4">
              <div className={`rounded-3xl border p-2 sm:p-2.5 flex items-center gap-2 transition-colors ${inputCls}`}>
                <Search className={`w-4 h-4 ml-3 shrink-0 ${muted}`} strokeWidth={1.6} />
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Topic, e.g. Thermodynamics, Organic Chemistry, Constitutional Law..."
                  className="flex-1 min-w-0 bg-transparent outline-none text-sm py-2"
                />
                <input
                  ref={scanInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleScanFileChange}
                />
                <button
                  type="button"
                  onClick={() => scanInputRef.current?.click()}
                  disabled={scanLoading}
                  className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 hover:opacity-75`}
                  aria-label="Scan page or notes"
                  title="Scan page (photo or screenshot)"
                >
                  {scanLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.6} />
                  ) : (
                    <Camera className="w-4 h-4" strokeWidth={1.6} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowResearchOptions((v) => !v)}
                  className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    showResearchOptions ? surfaceSubtle : 'hover:opacity-75'
                  }`}
                  aria-label="Exam options"
                  title="Exam options"
                >
                  <SlidersHorizontal className="w-4 h-4" strokeWidth={1.6} />
                </button>
                <button
                  type="submit"
                  disabled={researchLoading || !queryInput.trim()}
                  className={`px-5 h-10 rounded-full text-xs sm:text-sm font-medium transition-all cursor-pointer disabled:opacity-40 shrink-0 ${primaryBtn}`}
                >
                  {researchLoading ? 'Searching...' : 'Research'}
                </button>
              </div>

              {(scanLoading || scanError) && (
                <div className={`rounded-2xl border px-4 py-2.5 text-xs flex items-center gap-2 ${surface}`}>
                  {scanLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin opacity-70" />
                      <span>Extracting text and LaTeX formulas from your page...</span>
                    </>
                  ) : (
                    <span className="flex-1">{scanError}</span>
                  )}
                </div>
              )}

              {/* Quiet Exam Presets */}
              <div className="flex flex-wrap items-center gap-1.5 px-1">
                {EXAM_PRESETS.map((preset) => {
                  const active = examNameInput === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setExamNameInput(active ? '' : preset)}
                      className={`px-3 py-1 rounded-full text-xs transition-colors cursor-pointer ${
                        active
                          ? isDark
                            ? 'bg-white text-zinc-950 font-medium'
                            : 'bg-zinc-900 text-white font-medium'
                          : `${surfaceSubtle} ${muted} hover:text-current`
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              {/* Collapsible Options Popup/Drawer */}
              {showResearchOptions && (
                <div className={`rounded-3xl border p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 ${surface}`}>
                  <label className="space-y-1.5 block">
                    <span className={`text-xs font-medium ${muted}`}>Custom exam name</span>
                    <input
                      type="text"
                      value={examNameInput}
                      onChange={(e) => setExamNameInput(e.target.value)}
                      placeholder="e.g. A-Level Physics"
                      className={`w-full rounded-2xl border px-3.5 py-2 text-sm outline-none ${inputCls}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className={`text-xs font-medium ${muted}`}>Level</span>
                    <select
                      value={examLevel}
                      onChange={(e) => setExamLevel(e.target.value as ExamLevel)}
                      className={`w-full rounded-2xl border px-3.5 py-2 text-sm outline-none ${inputCls}`}
                    >
                      <option value="school">School / Board</option>
                      <option value="national">National Competitive</option>
                      <option value="international">International Exam</option>
                      <option value="university">University / Degree</option>
                      <option value="certification">Certification</option>
                    </select>
                  </label>

                  <div className="flex items-end pb-1">
                    <button
                      type="button"
                      onClick={() => setIncludeScholarly((v) => !v)}
                      className={`w-full rounded-2xl border px-3.5 py-2 text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
                        includeScholarly ? primaryBtn : secondaryBtn
                      }`}
                    >
                      <span>Include research papers</span>
                      {includeScholarly && <Check className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </form>

            {researchLoading && (
              <div className={`rounded-3xl border p-8 flex flex-col items-center justify-center gap-3 text-center ${surface}`}>
                <Loader2 className="w-5 h-5 animate-spin opacity-70" />
                <div className="text-sm font-medium">{researchStepLabel || 'Working...'}</div>
                <p className={`text-xs ${muted}`}>
                  Gathering live sources, PDFs, and syllabus concepts
                </p>
              </div>
            )}

            {researchError && (
              <div className={`rounded-2xl border px-4 py-3 text-sm ${surface}`}>
                {researchError}
              </div>
            )}

            {/* Active Research Pack Results */}
            {activePack && !researchLoading && (
              <div className="space-y-8">
                {/* Summary Header */}
                <section className={`rounded-3xl border p-6 sm:p-7 space-y-5 ${surface}`}>
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className={`text-xs tabular-nums ${muted}`}>
                        {[
                          activePack.examName || 'General Exam',
                          `${activePack.stats.totalSources} sources`,
                          `${activePack.stats.pdfCount} PDFs`,
                          activePack.stats.yearRange ? `Years ${activePack.stats.yearRange}` : null,
                          activePack.stats.totalReadMinutes ? `${formatMinutesLabel(activePack.stats.totalReadMinutes)} read` : null,
                          `Audited ${formatAuditDate(activePack.stats.auditedAt || activePack.stats.researchedAt)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      <h3 className="text-xl font-semibold tracking-tight">
                        {activePack.query}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        handleStartMockTest({
                          topic: activePack.query,
                          examName: activePack.examName,
                        })
                      }
                      className={`px-5 h-10 rounded-full text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all ${primaryBtn}`}
                    >
                      <span>Create Mock Test</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className={`text-sm leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {activePack.summary}
                  </p>

                  {activePack.examPattern && (
                    <p className={`text-xs leading-relaxed pt-3 border-t ${borderHair} ${muted}`}>
                      {activePack.examPattern}
                    </p>
                  )}

                  {/* High-Yield Concepts */}
                  {activePack.keyConcepts.length > 0 && (
                    <div className={`pt-4 border-t ${borderHair} space-y-3`}>
                      <h4 className="text-xs font-semibold tracking-tight">Key concepts</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                        {activePack.keyConcepts.map((c, idx) => (
                          <div key={`${c.title}-${idx}`} className="space-y-1">
                            <div className="text-sm font-medium">
                              {c.title}
                              <span className={`ml-2 text-[11px] font-normal ${muted}`}>
                                · {c.weightage}
                              </span>
                            </div>
                            <p className={`text-xs leading-relaxed ${muted}`}>{c.explanation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activePack.studyTips.length > 0 && (
                    <div className={`pt-4 border-t ${borderHair} space-y-2`}>
                      <h4 className="text-xs font-semibold tracking-tight">Exam tips</h4>
                      <ul className={`space-y-1.5 text-xs leading-relaxed ${muted}`}>
                        {activePack.studyTips.map((tip, i) => (
                          <li key={i}>• {tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* Discovered PDFs, Past Papers & Notes */}
                <section className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                    <h3 className="text-base font-semibold tracking-tight">
                      PDFs, papers &amp; notes
                    </h3>
                    <span className={`text-xs tabular-nums ${muted}`}>
                      {selectedResourceIds.length} selected for mock · Audited {formatAuditDate(activePack.stats.auditedAt || activePack.stats.researchedAt)}
                    </span>
                  </div>

                  {activePack.resources.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <div className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-full ${surfaceSubtle}`}>
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'essential', label: 'High value' },
                            { id: 'past_paper', label: 'Past papers' },
                            { id: 'pdf', label: 'PDFs' },
                            { id: 'recent', label: 'Recent' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setResourceFilter(f.id)}
                            className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-all ${
                              resourceFilter === f.id
                                ? isDark
                                  ? 'bg-white text-zinc-950 font-medium'
                                  : 'bg-zinc-900 text-white font-medium'
                                : muted
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <select
                        value={resourceSort}
                        onChange={(e) => setResourceSort(e.target.value as 'useful' | 'newest' | 'shortest')}
                        aria-label="Sort resources"
                        className={`h-8 rounded-full border px-3 text-xs outline-none cursor-pointer ${inputCls}`}
                      >
                        <option value="useful">Sort: Most useful</option>
                        <option value="newest">Sort: Newest year</option>
                        <option value="shortest">Sort: Shortest read</option>
                      </select>
                    </div>
                  )}

                  {activePack.resources.length === 0 ? (
                    <p className={`text-sm px-1 ${muted}`}>
                      No direct web links returned for this query. You can still generate a mock test from the brief above.
                    </p>
                  ) : filteredResources.length === 0 ? (
                    <p className={`text-sm px-1 ${muted}`}>
                      No sources match this filter. Try switching back to All.
                    </p>
                  ) : (
                    <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                      {filteredResources.map((res) => {
                        const safeUrl = safeHttpHref(res.url);
                        const selected = selectedResourceIds.includes(res.id);
                        return (
                          <div
                            key={res.id}
                            className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className={`text-[11px] tabular-nums ${muted}`}>
                                {[
                                  KIND_LABELS[res.kind],
                                  res.yearRange || (res.examYear ? String(res.examYear) : null),
                                  formatMinutesLabel(res.readMinutes),
                                  res.usefulnessLabel || null,
                                  res.status === 'verified' ? 'Verified' : res.domain,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                              <div className="text-sm font-medium leading-snug line-clamp-2">
                                {res.title}
                              </div>
                              {res.usefulnessReason ? (
                                <p className={`text-xs leading-relaxed ${muted}`}>
                                  {res.bestFor ? `${res.bestFor} — ` : ''}
                                  {res.usefulnessReason}
                                  {res.auditedAt ? ` Audited ${formatAuditDate(res.auditedAt)}.` : ''}
                                </p>
                              ) : res.snippet ? (
                                <p className={`text-xs leading-relaxed line-clamp-2 ${muted}`}>
                                  {res.snippet}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleToggleResourceSelection(res.id)}
                                className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                                  selected ? primaryBtn : secondaryBtn
                                }`}
                              >
                                {selected ? 'Included' : 'Include'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenReader(res)}
                                className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${secondaryBtn}`}
                              >
                                <BookOpen className="w-3 h-3" />
                                <span>{res.extracted ? 'Read' : 'Extract'}</span>
                              </button>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`size-8 rounded-full inline-flex items-center justify-center transition-colors ${secondaryBtn}`}
                                  title="Open original link"
                                  aria-label="Open original link"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
            {/* Scanned Notes Section (Vision OCR) */}
            {agentState.scannedDocs.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-base font-semibold tracking-tight">
                    Scanned notes ({agentState.scannedDocs.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => scanInputRef.current?.click()}
                    disabled={scanLoading}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer disabled:opacity-40 ${secondaryBtn}`}
                  >
                    Scan another
                  </button>
                </div>
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.scannedDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 sm:p-5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium truncate">{doc.title}</div>
                        <div className={`text-xs tabular-nums ${muted}`}>
                          {[
                            doc.formulasFound > 0
                              ? `${doc.formulasFound} formula${doc.formulasFound === 1 ? '' : 's'}`
                              : null,
                            formatMinutesLabel(doc.readMinutes),
                            doc.examYear ? String(doc.examYear) : null,
                            `Scanned ${formatAuditDate(doc.createdAt)}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setReaderResource(null);
                            setReaderError(null);
                            setReaderScannedDoc(doc);
                          }}
                          className={`h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${secondaryBtn}`}
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>Read</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => ExamAgentStore.deleteScannedDoc(doc.id)}
                          className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${muted} hover:text-current`}
                          aria-label="Delete scanned note"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 2: MOCK TEST (SETUP → TIMED RUNNER → REVIEW)             */}
        {/* ============================================================ */}
        {tab === 'mock' && (
          <div className="space-y-6">
            {mockLoading && (
              <div className={`rounded-3xl border p-10 flex flex-col items-center justify-center gap-3 text-center ${surface}`}>
                <Loader2 className="w-5 h-5 animate-spin opacity-70" />
                <div className="text-sm font-medium">Building your mock test...</div>
                <p className={`text-xs ${muted}`}>
                  Writing exam-level questions with verified explanations
                </p>
              </div>
            )}

            {/* Setup Screen */}
            {!mockLoading && !activeMock && !reviewAttempt && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                    Mock test
                  </h2>
                  <p className={`text-sm ${muted}`}>
                    Practice timed exam questions grounded in your researched PDFs and weak topics.
                  </p>
                </div>

                {mockError && (
                  <div className={`rounded-2xl border px-4 py-3 text-sm ${surface}`}>
                    {mockError}
                  </div>
                )}

                <div className={`rounded-3xl border p-6 sm:p-7 space-y-6 ${surface}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className={`text-xs font-medium ${muted}`}>Topic</span>
                      <input
                        type="text"
                        value={mockTopic}
                        onChange={(e) => setMockTopic(e.target.value)}
                        placeholder="e.g. Electrostatics, World History..."
                        className={`w-full rounded-2xl border px-4 py-2.5 text-sm outline-none ${inputCls}`}
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className={`text-xs font-medium ${muted}`}>Exam (optional)</span>
                      <input
                        type="text"
                        value={mockExamName}
                        onChange={(e) => setMockExamName(e.target.value)}
                        placeholder="e.g. JEE Main, SAT, USMLE"
                        className={`w-full rounded-2xl border px-4 py-2.5 text-sm outline-none ${inputCls}`}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="space-y-2">
                      <span className={`text-xs font-medium block ${muted}`}>Difficulty</span>
                      <div className={`inline-flex w-full p-1 rounded-full ${surfaceSubtle}`}>
                        {(
                          [
                            { id: 'foundation', label: 'Foundation' },
                            { id: 'exam', label: 'Exam level' },
                            { id: 'hard', label: 'Hard' },
                          ] as const
                        ).map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => setMockDifficulty(d.id)}
                            className={`flex-1 py-2 rounded-full text-xs font-medium cursor-pointer transition-all ${
                              mockDifficulty === d.id
                                ? isDark
                                  ? 'bg-white text-zinc-950'
                                  : 'bg-zinc-900 text-white'
                                : muted
                            }`}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className={`text-xs font-medium block ${muted}`}>Questions</span>
                      <div className={`inline-flex w-full p-1 rounded-full ${surfaceSubtle}`}>
                        {[5, 10, 15, 20].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setMockCount(n)}
                            className={`flex-1 py-2 rounded-full text-xs font-medium tabular-nums cursor-pointer transition-all ${
                              mockCount === n
                                ? isDark
                                  ? 'bg-white text-zinc-950'
                                  : 'bg-zinc-900 text-white'
                                : muted
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className={`pt-4 border-t ${borderHair} flex flex-wrap gap-2.5`}>
                    <button
                      type="button"
                      onClick={() => setMockNegativeMarking((v) => !v)}
                      className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        mockNegativeMarking ? primaryBtn : secondaryBtn
                      }`}
                    >
                      Negative marking (+4 / -1)
                    </button>
                    {activePack && (
                      <button
                        type="button"
                        onClick={() => setMockUsePackContext((v) => !v)}
                        className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                          mockUsePackContext ? primaryBtn : secondaryBtn
                        }`}
                      >
                        Use researched PDFs &amp; notes
                      </button>
                    )}
                    {retention.weakTopics.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setMockFocusWeakOnly((v) => !v)}
                        className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                          mockFocusWeakOnly ? primaryBtn : secondaryBtn
                        }`}
                      >
                        Focus weak topics ({retention.weakTopics.length})
                      </button>
                    )}
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => handleStartMockTest()}
                      disabled={!mockTopic.trim()}
                      className={`w-full sm:w-auto px-8 h-11 rounded-full text-sm font-medium cursor-pointer disabled:opacity-40 transition-all ${primaryBtn}`}
                    >
                      Start Mock Test
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Active Timed Mock Runner */}
            {!mockLoading && activeMock && currentQuestion && (
              <div className="space-y-6">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className={`text-xs ${muted}`}>
                      {activeMock.title} · Question {mockIndex + 1} of {activeMock.questions.length}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-sm font-medium tabular-nums inline-flex items-center gap-1.5`}>
                      <Clock className="w-3.5 h-3.5 opacity-70" />
                      {formatDuration(remainingSec)}
                    </span>
                    <button
                      type="button"
                      onClick={handleSubmitMock}
                      className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
                    >
                      Submit
                    </button>
                  </div>
                </div>

                {/* Hairline Progress */}
                <div className={`w-full h-1.5 rounded-full overflow-hidden ${surfaceSubtle}`}>
                  <div
                    className={`h-full transition-all duration-300 ${isDark ? 'bg-white' : 'bg-zinc-900'}`}
                    style={{
                      width: `${((mockIndex + 1) / activeMock.questions.length) * 100}%`,
                    }}
                  />
                </div>

                {/* Question Card */}
                <div className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${surface}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className={`text-xs ${muted}`}>
                      {currentQuestion.topic} · {currentQuestion.difficulty}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setMockFlagged((prev) => ({
                          ...prev,
                          [currentQuestion.id]: !prev[currentQuestion.id],
                        }))
                      }
                      className={`inline-flex items-center gap-1 text-xs cursor-pointer transition-opacity ${
                        mockFlagged[currentQuestion.id] ? 'opacity-100 font-medium' : `${muted} opacity-75 hover:opacity-100`
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{mockFlagged[currentQuestion.id] ? 'Flagged' : 'Flag'}</span>
                    </button>
                  </div>

                  <p className="text-base sm:text-lg font-medium leading-relaxed">
                    {currentQuestion.question}
                  </p>

                  <div className="space-y-2.5">
                    {currentQuestion.options.map((opt, idx) => {
                      const chosen = mockAnswers[currentQuestion.id] === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            setMockAnswers((prev) => ({ ...prev, [currentQuestion.id]: idx }))
                          }
                          className={`w-full rounded-2xl border px-4 py-3.5 text-left text-sm flex items-start gap-3 transition-all cursor-pointer ${
                            chosen
                              ? isDark
                                ? 'bg-white text-zinc-950 border-white font-medium'
                                : 'bg-zinc-900 text-white border-zinc-900 font-medium'
                              : `${surfaceSubtle} border-transparent hover:border-current/20`
                          }`}
                        >
                          <span className="tabular-nums opacity-60 font-medium shrink-0">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className={`pt-4 border-t ${borderHair} flex items-center justify-between gap-3`}>
                    <button
                      type="button"
                      onClick={() => setMockIndex((i) => Math.max(0, i - 1))}
                      disabled={mockIndex === 0}
                      className={`h-10 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 ${secondaryBtn}`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>

                    <div className="hidden sm:flex items-center gap-1.5 flex-wrap justify-center">
                      {activeMock.questions.map((q, idx) => {
                        const answered = typeof mockAnswers[q.id] === 'number';
                        const isCur = idx === mockIndex;
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => setMockIndex(idx)}
                            className={`size-7 rounded-full text-[11px] tabular-nums cursor-pointer transition-all ${
                              isCur
                                ? primaryBtn
                                : answered
                                ? isDark
                                  ? 'bg-white/20 text-white'
                                  : 'bg-zinc-900/15 text-zinc-900'
                                : `${surfaceSubtle} ${muted}`
                            }`}
                          >
                            {idx + 1}
                          </button>
                        );
                      })}
                    </div>

                    {mockIndex < activeMock.questions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setMockIndex((i) => Math.min(activeMock.questions.length - 1, i + 1))}
                        className={`h-10 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${primaryBtn}`}
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSubmitMock}
                        className={`h-10 px-5 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
                      >
                        Finish &amp; Score
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Review Screen */}
            {!mockLoading && !activeMock && reviewAttempt && (
              <div className="space-y-7">
                <section className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${surface}`}>
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className={`text-xs tabular-nums ${muted}`}>
                        {[
                          reviewAttempt.title,
                          formatDuration(reviewAttempt.timeTakenSec),
                          reviewAttempt.recommendedMinutes ? `Target ${reviewAttempt.recommendedMinutes}m` : null,
                          reviewAttempt.avgSecPerQuestion ? `${reviewAttempt.avgSecPerQuestion}s/q` : null,
                          reviewAttempt.sourceYears && reviewAttempt.sourceYears.length > 0
                            ? `Years ${reviewAttempt.sourceYears[0]}${reviewAttempt.sourceYears.length > 1 ? `–${reviewAttempt.sourceYears[reviewAttempt.sourceYears.length - 1]}` : ''}`
                            : null,
                          `Audited ${formatAuditDate(reviewAttempt.completedAt)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      <div className="text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">
                        {reviewAttempt.accuracyPct}%
                      </div>
                      <div className={`text-xs tabular-nums ${muted}`}>
                        {reviewAttempt.correctCount} correct · {reviewAttempt.wrongCount} wrong · {reviewAttempt.skippedCount} skipped
                        {reviewAttempt.negativeMarking
                          ? ` · Score ${reviewAttempt.rawScore}/${reviewAttempt.maxScore}`
                          : ''}
                      </div>
                      {reviewAttempt.verdictLabel && (
                        <div className={`text-xs pt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          <span className="font-medium">{reviewAttempt.verdictLabel}: </span>
                          <span className={muted}>{reviewAttempt.verdictNote}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveMissedToRecall(reviewAttempt)}
                        className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                      >
                        Save missed to Daily Recall
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const weak = reviewAttempt.topicBreakdown
                            .filter((t) => t.accuracyPct < 75)
                            .map((t) => t.topic);
                          handleStartMockTest({
                            topic: reviewAttempt.topic,
                            examName: reviewAttempt.examName,
                            focusTopics: weak.length > 0 ? weak : undefined,
                          });
                        }}
                        className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${primaryBtn}`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retest weak spots</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviewAttempt(null)}
                        className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                      >
                        New test
                      </button>
                    </div>
                  </div>

                  {/* Topic Breakdown */}
                  {reviewAttempt.topicBreakdown.length > 0 && (
                    <div className={`pt-5 border-t ${borderHair} space-y-3`}>
                      <h3 className="text-xs font-semibold">By sub-topic</h3>
                      <div className="space-y-3">
                        {reviewAttempt.topicBreakdown.map((t) => (
                          <div key={t.topic} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium">{t.topic}</span>
                              <span className={`tabular-nums ${muted}`}>
                                {t.correct}/{t.total} · {t.accuracyPct}%
                              </span>
                            </div>
                            <div className={`h-1.5 w-full rounded-full overflow-hidden ${surfaceSubtle}`}>
                              <div
                                className={`h-full rounded-full ${isDark ? 'bg-white' : 'bg-zinc-900'}`}
                                style={{ width: `${t.accuracyPct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* Detailed Question Explanations */}
                <section className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {reviewAttempt.questions.map((q, idx) => {
                    const userAns = reviewAttempt.answers[q.id];
                    const isRight = userAns === q.correctIndex;
                    return (
                      <div key={q.id} className="p-5 sm:p-6 space-y-2.5">
                        <div className={`text-xs ${muted}`}>
                          Q{idx + 1} · {q.topic} · {typeof userAns !== 'number' ? 'Skipped' : isRight ? 'Correct' : 'Missed'}
                        </div>
                        <p className="text-sm font-medium leading-relaxed">{q.question}</p>
                        <div className="text-xs space-y-1 pt-1">
                          <div>
                            <span className={muted}>Correct answer: </span>
                            <span className="font-medium">{q.options[q.correctIndex]}</span>
                          </div>
                          {typeof userAns === 'number' && !isRight && (
                            <div>
                              <span className={muted}>Your answer: </span>
                              <span>{q.options[userAns]}</span>
                            </div>
                          )}
                        </div>
                        <p className={`text-xs leading-relaxed pt-1 ${muted}`}>{q.explanation}</p>
                      </div>
                    );
                  })}
                </section>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 3: PRACTICE LAB (FEYNMAN · ORAL VIVA · SKILL MAP)        */}
        {/* ============================================================ */}
        {tab === 'practice' && (
          <StudyExamPracticeTab
            isDark={isDark}
            activePack={activePack}
            scannedDocs={agentState.scannedDocs}
            selectedResourceIds={selectedResourceIds}
            defaultTopic={mockTopic || activePack?.query || queryInput}
            defaultExamName={mockExamName || activePack?.examName || examNameInput}
            storeVersion={storeVersion}
            onDrillTopic={(opts) => handleStartMockTest(opts)}
            onNotify={showToast}
          />
        )}

        {/* ============================================================ */}
        {/* TAB 4: RETENTION (FSRS v6 EXAM COUNTDOWN & TOPIC MASTERY)    */}
        {/* ============================================================ */}
        {tab === 'retention' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Knowledge retention
                </h2>
                <p className={`text-sm ${muted}`}>
                  Real FSRS v6 memory decay tuned to your target retention ({Math.round(retention.desiredRetention * 100)}%).
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenFsrsGoal}
                className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 shrink-0 self-start sm:self-auto cursor-pointer ${secondaryBtn}`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>
                  {retention.targetExamDate && retention.daysUntilExam !== null
                    ? `${retention.daysUntilExam}d left`
                    : 'Set exam date'}
                </span>
              </button>
            </div>

            {retention.topics.length === 0 ? (
              <div className={`rounded-3xl border p-10 text-center space-y-4 ${surface}`}>
                <p className={`text-sm ${muted}`}>
                  Take your first mock test to start tracking knowledge retention across topics.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('mock')}
                  className={`px-6 h-10 rounded-full text-xs sm:text-sm font-medium cursor-pointer ${primaryBtn}`}
                >
                  Open Mock Test
                </button>
              </div>
            ) : (
              <>
                {/* Dominant Retention Readout */}
                <section className={`rounded-3xl border p-6 sm:p-8 space-y-6 ${surface}`}>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                    <div>
                      <div className={`text-xs ${muted}`}>Retention</div>
                      <div className="text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums mt-1">
                        {retention.overallRetentionPct}%
                      </div>
                    </div>
                    <div>
                      <div className={`text-xs ${muted}`}>Due now</div>
                      <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums mt-1">
                        {retention.dueNowCount}
                      </div>
                    </div>
                    <div>
                      <div className={`text-xs ${muted}`}>Daily target</div>
                      <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums mt-1">
                        {retention.dailyReviewTarget}
                      </div>
                    </div>
                    <div>
                      <div className={`text-xs ${muted}`}>
                        {retention.daysUntilExam !== null ? 'At exam day' : 'Avg score'}
                      </div>
                      <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums mt-1">
                        {retention.daysUntilExam !== null && retention.projectedRetentionAtExam !== null
                          ? `${retention.projectedRetentionAtExam}%`
                          : `${retention.avgScorePct}%`}
                      </div>
                    </div>
                  </div>

                  <div className={`text-[11px] pt-4 border-t ${borderHair} tabular-nums ${muted}`}>
                    {[
                      `${retention.testsTaken} mock${retention.testsTaken === 1 ? '' : 's'} taken`,
                      `Avg ${retention.avgScorePct}%`,
                      `${retention.weakTopics.length} weak topic${retention.weakTopics.length === 1 ? '' : 's'}`,
                      retention.targetExamDate && retention.daysUntilExam !== null
                        ? `Target exam ${retention.targetExamDate} (${retention.daysUntilExam}d)`
                        : 'Set an exam date to project readiness',
                    ].join(' · ')}
                  </div>

                  {retention.recentTrend.length >= 2 && (
                    <div className={`pt-5 border-t ${borderHair}`}>
                      <div className={`text-xs font-medium mb-3 ${muted}`}>Recent mock accuracy</div>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={retention.recentTrend}>
                            <XAxis
                              dataKey="label"
                              tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#71717a' }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              domain={[0, 100]}
                              tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#71717a' }}
                              axisLine={false}
                              tickLine={false}
                              width={32}
                            />
                            <Tooltip
                              contentStyle={{
                                background: isDark ? '#18181b' : '#ffffff',
                                border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.08)',
                                borderRadius: 14,
                                fontSize: 12,
                              }}
                              formatter={(val: any) => [`${val}%`, 'Score']}
                            />
                            <Bar
                              dataKey="score"
                              fill={isDark ? '#e4e4e7' : '#18181b'}
                              radius={[8, 8, 8, 8]}
                              maxBarSize={36}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </section>

                {/* Per-topic Mastery */}
                <section className="space-y-3">
                  <h3 className="text-base font-semibold tracking-tight px-1">By topic</h3>
                  <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                    {retention.topics.map((t) => (
                      <div
                        key={`${t.examName}-${t.topic}`}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <span className="text-sm font-medium">{t.topic}</span>
                              {t.examName && (
                                <span className={`ml-2 text-xs ${muted}`}>· {t.examName}</span>
                              )}
                            </div>
                            <span className="text-sm font-semibold tabular-nums shrink-0">
                              {t.retentionPct}%
                            </span>
                          </div>
                          <div className={`h-1.5 w-full rounded-full overflow-hidden ${surfaceSubtle}`}>
                            <div
                              className={`h-full rounded-full transition-all ${isDark ? 'bg-white' : 'bg-zinc-900'}`}
                              style={{ width: `${t.retentionPct}%` }}
                            />
                          </div>
                          <div className={`text-[11px] tabular-nums ${muted}`}>
                            {[
                              t.isDueNow ? 'Due today' : `Due in ${t.daysUntilDue}d`,
                              `Stability ${t.stabilityDays.toFixed(1)}d`,
                              typeof t.difficultyScore === 'number' ? `Difficulty ${t.difficultyScore.toFixed(1)}` : null,
                              t.correctCount + t.wrongCount + t.skippedCount > 0
                                ? `${t.correctCount}/${t.correctCount + t.wrongCount + t.skippedCount} correct`
                                : `${t.attempts} review${t.attempts === 1 ? '' : 's'}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            handleStartMockTest({
                              topic: t.topic,
                              examName: t.examName,
                              focusTopics: [t.topic],
                              count: 5,
                            })
                          }
                          className={`h-8 px-4 rounded-full text-xs font-medium shrink-0 cursor-pointer ${secondaryBtn}`}
                        >
                          Practice
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 4: HISTORY (SAVED RESEARCH PACKS + PAST MOCK ATTEMPTS)   */}
        {/* ============================================================ */}
        {tab === 'history' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">History</h2>
              <p className={`text-sm ${muted}`}>
                Every researched PDF pack and mock test attempt is saved locally on your device.
              </p>
            </div>

            {/* Audit Summary Strip */}
            <div className={`rounded-3xl border p-5 sm:p-6 grid grid-cols-2 sm:grid-cols-4 gap-5 ${surface}`}>
              <div>
                <div className={`text-xs ${muted}`}>Mock tests</div>
                <div className="text-2xl font-semibold tracking-tight tabular-nums mt-0.5">
                  {retention.testsTaken}
                </div>
              </div>
              <div>
                <div className={`text-xs ${muted}`}>Questions done</div>
                <div className="text-2xl font-semibold tracking-tight tabular-nums mt-0.5">
                  {retention.totalQuestionsAnswered}
                </div>
              </div>
              <div>
                <div className={`text-xs ${muted}`}>Time practiced</div>
                <div className="text-2xl font-semibold tracking-tight tabular-nums mt-0.5">
                  {formatTotalStudyTime(retention.totalStudyTimeSec)}
                </div>
              </div>
              <div>
                <div className={`text-xs ${muted}`}>Years covered</div>
                <div className="text-2xl font-semibold tracking-tight tabular-nums mt-0.5">
                  {retention.yearRange || '—'}
                </div>
              </div>
              {retention.lastAuditedAt > 0 && (
                <div className={`col-span-2 sm:col-span-4 text-[11px] pt-3 border-t ${borderHair} ${muted}`}>
                  {retention.savedPdfsCount} PDFs &amp; papers · {retention.savedPastPapersCount} past papers · Last audited {formatAuditDate(retention.lastAuditedAt)}
                </div>
              )}
            </div>

            {/* Saved Mock Attempts */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold tracking-tight px-1">
                Mock tests ({agentState.mockAttempts.length})
              </h3>
              {agentState.mockAttempts.length === 0 ? (
                <p className={`text-sm px-1 ${muted}`}>No mock tests taken yet.</p>
              ) : (
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.mockAttempts.map((att) => (
                    <div
                      key={att.id}
                      className="p-4 sm:p-5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium truncate">{att.title}</div>
                        <div className={`text-xs tabular-nums ${muted}`}>
                          {[
                            `${att.accuracyPct}%`,
                            `${att.correctCount}/${att.totalQuestions}`,
                            formatDuration(att.timeTakenSec),
                            att.verdictLabel || null,
                            formatAuditDate(att.completedAt),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewAttempt(att);
                            setActiveMock(null);
                            setTab('mock');
                          }}
                          className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => ExamAgentStore.deleteMockAttempt(att.id)}
                          className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${muted} hover:text-current`}
                          aria-label="Delete attempt"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Saved Research Packs */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold tracking-tight px-1">
                Research packs ({agentState.researchPacks.length})
              </h3>
              {agentState.researchPacks.length === 0 ? (
                <p className={`text-sm px-1 ${muted}`}>No research packs saved yet.</p>
              ) : (
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.researchPacks.map((pack) => (
                    <div
                      key={pack.id}
                      className="p-4 sm:p-5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium truncate">
                          {pack.query}
                          {pack.examName ? ` · ${pack.examName}` : ''}
                        </div>
                        <div className={`text-xs tabular-nums ${muted}`}>
                          {[
                            `${pack.stats.totalSources} sources`,
                            `${pack.stats.pdfCount} PDFs`,
                            pack.stats.yearRange ? `Years ${pack.stats.yearRange}` : null,
                            pack.stats.totalReadMinutes ? `${formatMinutesLabel(pack.stats.totalReadMinutes)}` : null,
                            `Audited ${formatAuditDate(pack.stats.auditedAt || pack.stats.researchedAt)}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setActivePack(pack);
                            setSelectedResourceIds(pack.resources.filter((r) => r.extracted).map((r) => r.id));
                            setMockTopic(pack.query);
                            setMockExamName(pack.examName);
                            setTab('research');
                          }}
                          className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (activePack?.id === pack.id) setActivePack(null);
                            ExamAgentStore.deleteResearchPack(pack.id);
                          }}
                          className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${muted} hover:text-current`}
                          aria-label="Delete research pack"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            {/* Saved Scanned Notes */}
            {agentState.scannedDocs.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-base font-semibold tracking-tight px-1">
                  Scanned notes ({agentState.scannedDocs.length})
                </h3>
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.scannedDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 sm:p-5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium truncate">{doc.title}</div>
                        <div className={`text-xs tabular-nums ${muted}`}>
                          {[
                            doc.formulasFound > 0
                              ? `${doc.formulasFound} formula${doc.formulasFound === 1 ? '' : 's'}`
                              : null,
                            formatMinutesLabel(doc.readMinutes),
                            `Scanned ${formatAuditDate(doc.createdAt)}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setReaderResource(null);
                            setReaderError(null);
                            setReaderScannedDoc(doc);
                          }}
                          className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                        >
                          Read
                        </button>
                        <button
                          type="button"
                          onClick={() => ExamAgentStore.deleteScannedDoc(doc.id)}
                          className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${muted} hover:text-current`}
                          aria-label="Delete scanned note"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Saved Feynman Teach-Back Reviews */}
            {agentState.feynmanHistory.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-base font-semibold tracking-tight px-1">
                  Teach Back reviews ({agentState.feynmanHistory.length})
                </h3>
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.feynmanHistory.slice(0, 12).map((f) => (
                    <div key={f.id} className="p-4 sm:p-5 space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium truncate">
                          {f.topic}
                          {f.examName ? ` · ${f.examName}` : ''}
                        </div>
                        <span className="text-sm font-semibold tabular-nums shrink-0">{f.scorePct}%</span>
                      </div>
                      <div className={`text-xs ${muted}`}>
                        {f.verdict} · {formatAuditDate(f.createdAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Saved Oral Viva Sessions */}
            {agentState.vivaHistory.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-base font-semibold tracking-tight px-1">
                  Oral viva sessions ({agentState.vivaHistory.length})
                </h3>
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {agentState.vivaHistory.slice(0, 12).map((v) => (
                    <div key={v.id} className="p-4 sm:p-5 space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium truncate">
                          {v.topic}
                          {v.examName ? ` · ${v.examName}` : ''}
                        </div>
                        <span className="text-sm font-semibold tabular-nums shrink-0">{v.averageScorePct}%</span>
                      </div>
                      <div className={`text-xs ${muted}`}>
                        {[
                          `${v.turns.filter((t) => t.role === 'student').length} answers`,
                          v.finalFeedback || null,
                          formatAuditDate(v.updatedAt),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Rounded In-App PDF / Notes / Scanned Page Reader Popup */}
      {(readerResource || readerScannedDoc) && (
        <div
          className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => {
            setReaderResource(null);
            setReaderScannedDoc(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-3xl max-h-[86dvh] rounded-t-3xl sm:rounded-3xl border flex flex-col overflow-hidden ${surface}`}
          >
            <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${borderHair}`}>
              <div className="min-w-0">
                {readerScannedDoc ? (
                  <>
                    <div className={`text-[11px] tabular-nums ${muted}`}>
                      {[
                        'Scanned notes',
                        readerScannedDoc.formulasFound > 0
                          ? `${readerScannedDoc.formulasFound} formula${readerScannedDoc.formulasFound === 1 ? '' : 's'}`
                          : null,
                        formatMinutesLabel(readerScannedDoc.readMinutes),
                        `Scanned ${formatAuditDate(readerScannedDoc.createdAt)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <h3 className="text-sm font-semibold truncate">{readerScannedDoc.title}</h3>
                  </>
                ) : readerResource ? (
                  <>
                    <div className={`text-[11px] tabular-nums ${muted}`}>
                      {[
                        KIND_LABELS[readerResource.kind],
                        readerResource.yearRange || (readerResource.examYear ? String(readerResource.examYear) : null),
                        readerResource.extractedPages ? `${readerResource.extractedPages} pages` : null,
                        formatMinutesLabel(readerResource.readMinutes),
                        readerResource.auditedAt ? `Audited ${formatAuditDate(readerResource.auditedAt)}` : readerResource.domain,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <h3 className="text-sm font-semibold truncate">
                      {readerResource.extractedTitle || readerResource.title}
                    </h3>
                  </>
                ) : null}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {readerResource && safeHttpHref(readerResource.url) && (
                  <a
                    href={safeHttpHref(readerResource.url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1 ${secondaryBtn}`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>Original</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setReaderResource(null);
                    setReaderScannedDoc(null);
                  }}
                  className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${secondaryBtn}`}
                  aria-label="Close reader"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5">
              {readerScannedDoc ? (
                <div className="text-sm leading-relaxed">
                  <MathMarkdown content={readerScannedDoc.markdown} isDark={isDark} />
                </div>
              ) : readerLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin opacity-70" />
                  <span className={`text-xs ${muted}`}>Extracting document text...</span>
                </div>
              ) : readerError ? (
                <div className="py-10 text-center space-y-3">
                  <p className={`text-sm ${muted}`}>{readerError}</p>
                  {readerResource && safeHttpHref(readerResource.url) && (
                    <a
                      href={safeHttpHref(readerResource.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs font-medium ${primaryBtn}`}
                    >
                      <span>Open original link</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ) : readerResource?.extractedText ? (
                <div className="text-sm leading-relaxed">
                  <MathMarkdown content={readerResource.extractedText} isDark={isDark} />
                </div>
              ) : (
                <p className={`text-sm ${muted}`}>No readable excerpt available.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Calm Rounded FSRS Exam Countdown Goal Popup */}
      {showFsrsGoalModal && (
        <div
          className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setShowFsrsGoalModal(false)}
        >
          <form
            onSubmit={handleSaveFsrsGoal}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-6 space-y-5 ${surface}`}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold tracking-tight">Exam schedule</h3>
              <button
                type="button"
                onClick={() => setShowFsrsGoalModal(false)}
                className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${secondaryBtn}`}
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="space-y-1.5 block">
              <span className={`text-xs font-medium ${muted}`}>Target exam date (optional)</span>
              <input
                type="date"
                value={goalDateDraft}
                onChange={(e) => setGoalDateDraft(e.target.value)}
                className={`w-full rounded-2xl border px-4 py-2.5 text-sm outline-none ${inputCls}`}
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className={muted}>Desired retention (FSRS target)</span>
                <span className="font-semibold tabular-nums">{goalRetentionDraft}%</span>
              </div>
              <input
                type="range"
                min={80}
                max={97}
                step={1}
                value={goalRetentionDraft}
                onChange={(e) => setGoalRetentionDraft(Number(e.target.value))}
                className="w-full accent-zinc-500 cursor-pointer"
              />
              <p className={`text-[11px] leading-relaxed ${muted}`}>
                Higher retention schedules reviews closer together. 90% is the sweet spot for most national exams.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {goalDateDraft && (
                <button
                  type="button"
                  onClick={() => setGoalDateDraft('')}
                  className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                >
                  Clear date
                </button>
              )}
              <button
                type="submit"
                className={`h-9 px-5 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
              >
                Save goal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
