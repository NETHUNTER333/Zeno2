import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { apiFetch } from '../lib/apiBase';
import {
  ExamAgentStore,
  buildSourceContextFromPack,
  type ExamResearchPack,
  type FeynmanSession,
  type MockDifficulty,
  type ScannedStudyDoc,
  type SkillGraph,
  type VivaSession,
  type VivaTurn,
} from '../lib/examAgentStore';
import { MathMarkdown } from './MathMarkdown';

type PracticeMode = 'feynman' | 'viva' | 'skillmap';

interface StudyExamPracticeTabProps {
  isDark: boolean;
  activePack: ExamResearchPack | null;
  scannedDocs: ScannedStudyDoc[];
  selectedResourceIds: string[];
  defaultTopic: string;
  defaultExamName: string;
  storeVersion: number;
  onDrillTopic: (opts: {
    topic: string;
    examName?: string;
    focusTopics?: string[];
    count?: number;
  }) => void;
  onNotify: (msg: string) => void;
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
          ? 'The server timed out or restarted. Please try again.'
          : 'Received an unexpected page instead of data. Please try again.',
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

function getSpeechRecognitionCtor(): (new () => any) | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

function formatAuditShort(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const StudyExamPracticeTab: React.FC<StudyExamPracticeTabProps> = ({
  isDark,
  activePack,
  scannedDocs,
  selectedResourceIds,
  defaultTopic,
  defaultExamName,
  storeVersion,
  onDrillTopic,
  onNotify,
}) => {
  const [mode, setMode] = useState<PracticeMode>('feynman');

  // Shared topic / exam inputs
  const [topic, setTopic] = useState(defaultTopic || '');
  const [examName, setExamName] = useState(defaultExamName || '');

  // Keep defaults synced softly when user hasn't typed anything yet
  useEffect(() => {
    if (!topic && defaultTopic) setTopic(defaultTopic);
  }, [defaultTopic, topic]);
  useEffect(() => {
    if (!examName && defaultExamName) setExamName(defaultExamName);
  }, [defaultExamName, examName]);

  // Voice dictation state
  const recognitionRef = useRef<any>(null);
  const [listeningTarget, setListeningTarget] = useState<'feynman' | 'viva' | null>(null);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const ttsSupported = useMemo(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
    []
  );

  // Stop speech recognition & TTS on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Feynman state
  const [feynmanText, setFeynmanText] = useState('');
  const [feynmanLoading, setFeynmanLoading] = useState(false);
  const [feynmanError, setFeynmanError] = useState<string | null>(null);
  const [feynmanResult, setFeynmanResult] = useState<FeynmanSession | null>(null);

  // Viva state
  const [vivaDifficulty, setVivaDifficulty] = useState<MockDifficulty>('exam');
  const [vivaReadAloud, setVivaReadAloud] = useState(false);
  const [vivaSession, setVivaSession] = useState<VivaSession | null>(null);
  const [vivaReply, setVivaReply] = useState('');
  const [vivaLoading, setVivaLoading] = useState(false);
  const [vivaError, setVivaError] = useState<string | null>(null);
  const vivaEndRef = useRef<HTMLDivElement | null>(null);

  // Skill Map state
  const [skillGraph, setSkillGraph] = useState<SkillGraph | null>(null);
  const [skillLoading, setSkillLoading] = useState(false);
  const [skillError, setSkillError] = useState<string | null>(null);

  // Store-backed latest skill graph on mount / updates
  const savedState = useMemo(() => ExamAgentStore.getState(), [storeVersion]);
  useEffect(() => {
    if (!skillGraph && savedState.skillGraphs.length > 0) {
      const target = (topic || defaultTopic).trim().toLowerCase();
      const matched = target
        ? savedState.skillGraphs.find((g) => g.topic.toLowerCase() === target)
        : null;
      setSkillGraph(matched || savedState.skillGraphs[0]);
    }
  }, [savedState.skillGraphs, skillGraph, topic, defaultTopic]);

  useEffect(() => {
    if (vivaSession) {
      vivaEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [vivaSession]);

  // Theme tokens matching StudyExamAgentPage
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

  const sourceContext = useMemo(
    () => buildSourceContextFromPack(activePack, selectedResourceIds, scannedDocs),
    [activePack, selectedResourceIds, scannedDocs]
  );

  const speakText = (text: string) => {
    if (!ttsSupported || !vivaReadAloud || !text.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore synthesis failures silently
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListeningTarget(null);
  };

  const toggleDictation = (target: 'feynman' | 'viva') => {
    if (listeningTarget === target) {
      stopListening();
      return;
    }
    stopListening();
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onNotify('Voice dictation is not supported in this browser.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onresult = (event: any) => {
        let added = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i]?.isFinal) {
            added += `${event.results[i][0]?.transcript || ''} `;
          }
        }
        const chunk = added.trim();
        if (!chunk) return;
        if (target === 'feynman') {
          setFeynmanText((prev) => (prev ? `${prev.trim()} ${chunk}` : chunk));
        } else {
          setVivaReply((prev) => (prev ? `${prev.trim()} ${chunk}` : chunk));
        }
      };
      rec.onerror = () => {
        setListeningTarget(null);
        recognitionRef.current = null;
      };
      rec.onend = () => {
        setListeningTarget(null);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setListeningTarget(target);
      rec.start();
    } catch {
      setListeningTarget(null);
      onNotify('Could not start microphone.');
    }
  };

  // --- Feynman Handler ---
  const handleGradeFeynman = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanTopic = topic.trim();
    const cleanText = feynmanText.trim();
    if (cleanTopic.length < 2) {
      setFeynmanError('Enter a topic to teach back.');
      return;
    }
    if (cleanText.length < 10) {
      setFeynmanError('Write at least a sentence explaining the idea in your own words.');
      return;
    }

    stopListening();
    setFeynmanError(null);
    setFeynmanLoading(true);
    try {
      const res = await apiFetch('/api/study/exam-agent/feynman', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          examName: examName.trim(),
          explanation: cleanText,
          sourceContext: sourceContext.slice(0, 4500),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not grade your explanation.');
      }
      const d = parsed.data;
      const saved = ExamAgentStore.recordFeynmanSession({
        topic: d.topic || cleanTopic,
        examName: d.examName || examName.trim(),
        explanation: cleanText,
        scorePct: d.scorePct,
        clarityPct: d.clarityPct,
        accuracyPct: d.accuracyPct,
        completenessPct: d.completenessPct,
        verdict: d.verdict,
        nailed: Array.isArray(d.nailed) ? d.nailed : [],
        gaps: Array.isArray(d.gaps) ? d.gaps : [],
        missingTerms: Array.isArray(d.missingTerms) ? d.missingTerms : [],
        modelAnswer: d.modelAnswer || '',
      });
      setFeynmanResult(saved);
      onNotify(`Saved to memory schedule · ${saved.scorePct}% mastery.`);
    } catch (err: any) {
      setFeynmanError(err?.message || 'Grading failed. Please try again.');
    } finally {
      setFeynmanLoading(false);
    }
  };

  // --- Oral Viva Handlers ---
  const handleStartViva = async () => {
    const cleanTopic = topic.trim();
    if (cleanTopic.length < 2) {
      setVivaError('Enter a topic to start your oral viva.');
      return;
    }
    stopListening();
    setVivaError(null);
    setVivaLoading(true);
    try {
      const res = await apiFetch('/api/study/exam-agent/viva', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          examName: examName.trim(),
          mode: 'start',
          difficulty: vivaDifficulty,
          turns: [],
          sourceContext: sourceContext.slice(0, 3600),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not start the examiner.');
      }
      const firstTurn: VivaTurn = {
        role: 'examiner',
        text: parsed.data.question,
        followUpFocus: parsed.data.followUpFocus,
        timestamp: Date.now(),
      };
      const session: VivaSession = {
        id: `viva_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        topic: cleanTopic,
        examName: examName.trim(),
        turns: [firstTurn],
        averageScorePct: 0,
        completed: false,
        updatedAt: Date.now(),
      };
      setVivaSession(session);
      setVivaReply('');
      speakText(firstTurn.text);
    } catch (err: any) {
      setVivaError(err?.message || 'Could not start viva. Please try again.');
    } finally {
      setVivaLoading(false);
    }
  };

  const handleSendVivaReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!vivaSession || vivaSession.completed || vivaLoading) return;
    const answer = vivaReply.trim();
    if (!answer) return;

    stopListening();
    setVivaError(null);
    setVivaLoading(true);

    const studentTurn: VivaTurn = {
      role: 'student',
      text: answer,
      timestamp: Date.now(),
    };
    const nextTurns = [...vivaSession.turns, studentTurn];

    try {
      const res = await apiFetch('/api/study/exam-agent/viva', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: vivaSession.topic,
          examName: vivaSession.examName,
          mode: 'reply',
          difficulty: vivaDifficulty,
          turns: nextTurns.slice(-16).map((t) => ({ role: t.role, text: t.text })),
          sourceContext: sourceContext.slice(0, 3600),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Examiner could not respond.');
      }

      const gradedStudentTurn: VivaTurn = {
        ...studentTurn,
        scorePct: parsed.data.scorePct,
        feedback: parsed.data.feedback,
      };
      const examinerTurn: VivaTurn = {
        role: 'examiner',
        text: parsed.data.question,
        followUpFocus: parsed.data.followUpFocus,
        timestamp: Date.now(),
      };
      const updatedTurns = [...vivaSession.turns, gradedStudentTurn, examinerTurn];
      const scored = updatedTurns.filter((t) => typeof t.scorePct === 'number');
      const avg =
        scored.length > 0
          ? Math.round(scored.reduce((s, t) => s + (t.scorePct || 0), 0) / scored.length)
          : 0;

      const updated: VivaSession = {
        ...vivaSession,
        turns: updatedTurns,
        averageScorePct: avg,
        updatedAt: Date.now(),
      };
      setVivaSession(updated);
      setVivaReply('');
      speakText(examinerTurn.text);
    } catch (err: any) {
      setVivaError(err?.message || 'Could not evaluate your answer. Please try again.');
    } finally {
      setVivaLoading(false);
    }
  };

  const handleFinishViva = async () => {
    if (!vivaSession || vivaLoading) return;
    stopListening();
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setVivaError(null);
    setVivaLoading(true);
    try {
      const res = await apiFetch('/api/study/exam-agent/viva', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: vivaSession.topic,
          examName: vivaSession.examName,
          mode: 'finish',
          difficulty: vivaDifficulty,
          turns: vivaSession.turns.slice(-16).map((t) => ({ role: t.role, text: t.text })),
          sourceContext: sourceContext.slice(0, 3000),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not finish viva.');
      }

      const scored = vivaSession.turns.filter((t) => typeof t.scorePct === 'number');
      const avg =
        scored.length > 0
          ? Math.round(scored.reduce((s, t) => s + (t.scorePct || 0), 0) / scored.length)
          : typeof parsed.data.overallScorePct === 'number'
          ? parsed.data.overallScorePct
          : 0;

      const finished: VivaSession = {
        ...vivaSession,
        averageScorePct: avg,
        completed: true,
        finalFeedback: parsed.data.finalFeedback,
        updatedAt: Date.now(),
      };
      ExamAgentStore.saveVivaSession(finished);
      setVivaSession(finished);
      onNotify(`Viva scored at ${avg}% and synced to Retention.`);
    } catch (err: any) {
      setVivaError(err?.message || 'Could not finalize viva.');
    } finally {
      setVivaLoading(false);
    }
  };

  // --- Skill Map Handler ---
  const handleBuildSkillMap = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanTopic = topic.trim();
    if (cleanTopic.length < 2) {
      setSkillError('Enter a topic to map its prerequisites.');
      return;
    }
    setSkillError(null);
    setSkillLoading(true);
    try {
      const res = await apiFetch('/api/study/exam-agent/prerequisites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          examName: examName.trim(),
          sourceContext: sourceContext.slice(0, 3500),
        }),
      });
      const parsed = await safeReadJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok || !Array.isArray(parsed.data.nodes)) {
        throw new Error(parsed.error || parsed.data?.error || 'Could not build skill map.');
      }
      const saved = ExamAgentStore.saveSkillGraph({
        topic: parsed.data.topic || cleanTopic,
        examName: parsed.data.examName || examName.trim(),
        nodes: parsed.data.nodes,
      });
      setSkillGraph(saved);
    } catch (err: any) {
      setSkillError(err?.message || 'Skill map generation failed. Please try again.');
    } finally {
      setSkillLoading(false);
    }
  };

  const skillTiers = useMemo(() => {
    if (!skillGraph) return [];
    const nodeMap = new Map(skillGraph.nodes.map((n) => [n.id, n]));
    const tiers: Array<{ key: 'foundation' | 'core' | 'application'; label: string; hint: string }> = [
      { key: 'foundation', label: 'Foundations', hint: 'Master these first' },
      { key: 'core', label: 'Core concepts', hint: 'Builds on foundations' },
      { key: 'application', label: 'Exam applications', hint: 'High-weight exam problems' },
    ];
    return tiers
      .map((tier) => ({
        ...tier,
        nodes: skillGraph.nodes
          .filter((n) => n.tier === tier.key)
          .map((n) => {
            const retentionPct = ExamAgentStore.findTopicRetention(n.title);
            const depNodes = n.dependsOn
              .map((id) => nodeMap.get(id))
              .filter((d): d is NonNullable<typeof d> => Boolean(d));
            const weakDep = depNodes.find((d) => {
              const r = ExamAgentStore.findTopicRetention(d.title);
              return r !== null && r < 70;
            });
            return {
              ...n,
              retentionPct,
              depTitles: depNodes.map((d) => d.title),
              weakDepTitle: weakDep?.title || null,
            };
          }),
      }))
      .filter((t) => t.nodes.length > 0);
  }, [skillGraph, storeVersion]);

  const studentAnswerCount = vivaSession
    ? vivaSession.turns.filter((t) => t.role === 'student').length
    : 0;

  return (
    <div className="space-y-7">
      {/* Header + Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Practice lab</h2>
          <p className={`text-sm ${muted}`}>
            Teach concepts back, defend them in a live viva, or map weak prerequisites.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Practice modes"
          className={`inline-flex items-center p-1 rounded-full self-start sm:self-auto ${surfaceSubtle}`}
        >
          {(
            [
              { id: 'feynman', label: 'Teach Back' },
              { id: 'viva', label: 'Oral Viva' },
              { id: 'skillmap', label: 'Skill Map' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              onClick={() => {
                stopListening();
                setMode(item.id);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all whitespace-nowrap ${
                mode === item.id
                  ? isDark
                    ? 'bg-white text-zinc-950 shadow-sm'
                    : 'bg-zinc-900 text-white shadow-sm'
                  : `${muted} hover:text-current`
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared Calm Topic Inputs (shown when not mid-viva or always editable) */}
      <div className={`rounded-3xl border p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 ${surface}`}>
        <label className="space-y-1.5 block">
          <span className={`text-xs font-medium ${muted}`}>Topic</span>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Second Law of Thermodynamics, Mitosis..."
            className={`w-full rounded-2xl border px-4 py-2.5 text-sm outline-none ${inputCls}`}
          />
        </label>
        <label className="space-y-1.5 block">
          <span className={`text-xs font-medium ${muted}`}>Exam (optional)</span>
          <input
            type="text"
            value={examName}
            onChange={(e) => setExamName(e.target.value)}
            placeholder="e.g. JEE Main, NEET, USMLE"
            className={`w-full rounded-2xl border px-4 py-2.5 text-sm outline-none ${inputCls}`}
          />
        </label>
        {(activePack || scannedDocs.length > 0) && (
          <div className={`sm:col-span-2 text-[11px] ${muted}`}>
            Grounded in{' '}
            {[
              activePack ? `${activePack.query} research notes` : null,
              scannedDocs.length > 0
                ? `${scannedDocs.length} scanned page${scannedDocs.length === 1 ? '' : 's'}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* MODE 1: FEYNMAN TEACH BACK GRADER                            */}
      {/* ============================================================ */}
      {mode === 'feynman' && (
        <div className="space-y-6">
          {feynmanError && (
            <div className={`rounded-2xl border px-4 py-3 text-sm ${surface}`}>{feynmanError}</div>
          )}

          {!feynmanResult ? (
            <form onSubmit={handleGradeFeynman} className={`rounded-3xl border p-6 sm:p-7 space-y-4 ${surface}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">
                  Explain it like you are teaching a beginner
                </span>
                {speechSupported && (
                  <button
                    type="button"
                    onClick={() => toggleDictation('feynman')}
                    className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      listeningTarget === 'feynman' ? primaryBtn : secondaryBtn
                    }`}
                  >
                    {listeningTarget === 'feynman' ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Listening...</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Dictate</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <textarea
                rows={6}
                value={feynmanText}
                onChange={(e) => setFeynmanText(e.target.value)}
                placeholder="Write or dictate the concept from memory — don't worry about jargon, focus on why it works and what happens in edge cases."
                className={`w-full rounded-2xl border px-4 py-3 text-sm leading-relaxed outline-none resize-none ${inputCls}`}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className={`text-xs tabular-nums ${muted}`}>
                  {feynmanText.trim() ? `${feynmanText.trim().split(/\s+/).length} words` : 'No notes peeked · updates your FSRS retention'}
                </span>
                <button
                  type="submit"
                  disabled={feynmanLoading || !topic.trim() || feynmanText.trim().length < 10}
                  className={`px-6 h-10 rounded-full text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-all ${primaryBtn}`}
                >
                  {feynmanLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{feynmanLoading ? 'Grading...' : 'Grade explanation'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className={`rounded-3xl border p-6 sm:p-7 space-y-6 ${surface}`}>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="space-y-1.5">
                  <div className={`text-xs tabular-nums ${muted}`}>
                    {feynmanResult.topic}
                    {feynmanResult.examName ? ` · ${feynmanResult.examName}` : ''} · {formatAuditShort(feynmanResult.createdAt)}
                  </div>
                  <div className="text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">
                    {feynmanResult.scorePct}%
                  </div>
                  <p className={`text-sm leading-relaxed max-w-xl ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {feynmanResult.verdict}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onDrillTopic({
                        topic: feynmanResult.topic,
                        examName: feynmanResult.examName,
                        focusTopics:
                          feynmanResult.missingTerms.length > 0
                            ? feynmanResult.missingTerms.slice(0, 4)
                            : [feynmanResult.topic],
                        count: 5,
                      })
                    }
                    className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
                  >
                    Drill gaps
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeynmanResult(null)}
                    className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${secondaryBtn}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Try again</span>
                  </button>
                </div>
              </div>

              {/* Clean Score Breakdown */}
              <div className={`grid grid-cols-3 gap-4 pt-5 border-t ${borderHair}`}>
                {[
                  { label: 'Clarity', value: feynmanResult.clarityPct },
                  { label: 'Accuracy', value: feynmanResult.accuracyPct },
                  { label: 'Completeness', value: feynmanResult.completenessPct },
                ].map((metric) => (
                  <div key={metric.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={muted}>{metric.label}</span>
                      <span className="font-semibold tabular-nums">{metric.value}%</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${surfaceSubtle}`}>
                      <div
                        className={`h-full rounded-full ${isDark ? 'bg-white' : 'bg-zinc-900'}`}
                        style={{ width: `${metric.value}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 border-t ${borderHair}`}>
                {feynmanResult.nailed.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold tracking-tight">What you nailed</h4>
                    <ul className={`space-y-1.5 text-xs leading-relaxed ${muted}`}>
                      {feynmanResult.nailed.map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {feynmanResult.gaps.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold tracking-tight">Gaps &amp; misconceptions</h4>
                    <ul className={`space-y-1.5 text-xs leading-relaxed ${muted}`}>
                      {feynmanResult.gaps.map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {feynmanResult.missingTerms.length > 0 && (
                <div className={`pt-4 border-t ${borderHair} text-xs`}>
                  <span className="font-semibold">Missing exam terms: </span>
                  <span className={muted}>{feynmanResult.missingTerms.join(' · ')}</span>
                </div>
              )}

              {feynmanResult.modelAnswer && (
                <div className={`pt-4 border-t ${borderHair} space-y-2`}>
                  <h4 className="text-xs font-semibold tracking-tight">Model explanation</h4>
                  <div className={`text-sm leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    <MathMarkdown content={feynmanResult.modelAnswer} isDark={isDark} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* MODE 2: INTERACTIVE ORAL VIVA EXAMINER                       */}
      {/* ============================================================ */}
      {mode === 'viva' && (
        <div className="space-y-5">
          {vivaError && (
            <div className={`rounded-2xl border px-4 py-3 text-sm ${surface}`}>{vivaError}</div>
          )}

          {!vivaSession ? (
            <div className={`rounded-3xl border p-6 sm:p-7 space-y-5 ${surface}`}>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold tracking-tight">Live oral examiner</h3>
                <p className={`text-xs leading-relaxed max-w-xl ${muted}`}>
                  Answers get probed with follow-up &ldquo;why?&rdquo; and edge-case questions like a real viva or interview. Turn on read-aloud for a hands-free session.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className={`inline-flex items-center p-1 rounded-full ${surfaceSubtle}`}>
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
                      onClick={() => setVivaDifficulty(d.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all ${
                        vivaDifficulty === d.id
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

                {ttsSupported && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !vivaReadAloud;
                      setVivaReadAloud(next);
                      if (!next) window.speechSynthesis.cancel();
                    }}
                    className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      vivaReadAloud ? primaryBtn : secondaryBtn
                    }`}
                  >
                    {vivaReadAloud ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    <span>{vivaReadAloud ? 'Read aloud on' : 'Read aloud off'}</span>
                  </button>
                )}
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleStartViva}
                  disabled={vivaLoading || !topic.trim()}
                  className={`px-7 h-10 rounded-full text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-all ${primaryBtn}`}
                >
                  {vivaLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{vivaLoading ? 'Preparing question...' : 'Start viva'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Viva Header */}
              <div className="flex items-center justify-between gap-3 flex-wrap px-1">
                <div className={`text-xs tabular-nums ${muted}`}>
                  {[
                    vivaSession.topic,
                    vivaDifficulty,
                    `${studentAnswerCount} answered`,
                    vivaSession.averageScorePct > 0 ? `Avg ${vivaSession.averageScorePct}%` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>

                <div className="flex items-center gap-2">
                  {ttsSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !vivaReadAloud;
                        setVivaReadAloud(next);
                        if (!next) window.speechSynthesis.cancel();
                      }}
                      className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${secondaryBtn}`}
                      aria-label={vivaReadAloud ? 'Mute examiner' : 'Read questions aloud'}
                      title={vivaReadAloud ? 'Read aloud on' : 'Read aloud off'}
                    >
                      {vivaReadAloud ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>
                  )}

                  {!vivaSession.completed && (
                    <button
                      type="button"
                      onClick={handleFinishViva}
                      disabled={vivaLoading || studentAnswerCount === 0}
                      className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer disabled:opacity-40 ${secondaryBtn}`}
                    >
                      Finish &amp; score
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      stopListening();
                      if (ttsSupported) window.speechSynthesis.cancel();
                      setVivaSession(null);
                      setVivaReply('');
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                  >
                    New viva
                  </button>
                </div>
              </div>

              {/* Conversation Transcript */}
              <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                {vivaSession.turns.map((turn, idx) => (
                  <div key={idx} className="p-5 sm:p-6 space-y-2">
                    <div className={`flex items-center justify-between gap-2 text-[11px] tabular-nums ${muted}`}>
                      <span className="font-medium">
                        {turn.role === 'examiner' ? 'Examiner' : 'You'}
                        {turn.followUpFocus ? ` · ${turn.followUpFocus}` : ''}
                      </span>
                      {typeof turn.scorePct === 'number' && (
                        <span className={`font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                          {turn.scorePct}%
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-sm leading-relaxed ${
                        turn.role === 'examiner'
                          ? 'font-medium'
                          : isDark
                          ? 'text-zinc-300'
                          : 'text-zinc-700'
                      }`}
                    >
                      {turn.text}
                    </p>
                    {turn.feedback && (
                      <p className={`text-xs leading-relaxed pt-1 ${muted}`}>
                        {turn.feedback}
                      </p>
                    )}
                  </div>
                ))}
                <div ref={vivaEndRef} />
              </div>

              {/* Final Summary or Live Reply Input */}
              {vivaSession.completed ? (
                <div className={`rounded-3xl border p-6 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${surface}`}>
                  <div className="space-y-1.5">
                    <div className={`text-xs ${muted}`}>Final viva score</div>
                    <div className="text-4xl font-semibold tracking-tight tabular-nums">
                      {vivaSession.averageScorePct}%
                    </div>
                    {vivaSession.finalFeedback && (
                      <p className={`text-sm leading-relaxed max-w-xl ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {vivaSession.finalFeedback}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onDrillTopic({
                        topic: vivaSession.topic,
                        examName: vivaSession.examName,
                        focusTopics: [vivaSession.topic],
                        count: 5,
                      })
                    }
                    className={`h-10 px-5 rounded-full text-xs sm:text-sm font-medium shrink-0 cursor-pointer ${primaryBtn}`}
                  >
                    Drill weak spot
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSendVivaReply} className={`rounded-3xl border p-2.5 flex items-end gap-2 ${inputCls}`}>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={() => toggleDictation('viva')}
                      className={`size-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors mb-0.5 ${
                        listeningTarget === 'viva' ? primaryBtn : surfaceSubtle
                      }`}
                      aria-label={listeningTarget === 'viva' ? 'Stop dictation' : 'Dictate answer'}
                      title={listeningTarget === 'viva' ? 'Stop listening' : 'Speak answer'}
                    >
                      {listeningTarget === 'viva' ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <textarea
                    rows={2}
                    value={vivaReply}
                    onChange={(e) => setVivaReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendVivaReply();
                      }
                    }}
                    placeholder="Type or dictate your spoken answer..."
                    className="flex-1 min-w-0 bg-transparent outline-none text-sm py-2 px-2 resize-none leading-relaxed"
                  />
                  <button
                    type="submit"
                    disabled={vivaLoading || !vivaReply.trim()}
                    className={`px-5 h-10 rounded-full text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0 mb-0.5 ${primaryBtn}`}
                  >
                    {vivaLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{vivaLoading ? 'Checking...' : 'Reply'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* MODE 3: PREREQUISITE SKILL MAP                               */}
      {/* ============================================================ */}
      {mode === 'skillmap' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className={`text-xs ${muted}`}>
              See which earlier foundation is pulling your score down, then drill it in one click.
            </p>
            <button
              type="button"
              onClick={() => handleBuildSkillMap()}
              disabled={skillLoading || !topic.trim()}
              className={`px-5 h-9 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${primaryBtn}`}
            >
              {skillLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{skillLoading ? 'Mapping...' : skillGraph ? 'Rebuild map' : 'Build map'}</span>
            </button>
          </div>

          {skillError && (
            <div className={`rounded-2xl border px-4 py-3 text-sm ${surface}`}>{skillError}</div>
          )}

          {skillLoading && (
            <div className={`rounded-3xl border p-10 flex flex-col items-center justify-center gap-2 text-center ${surface}`}>
              <Loader2 className="w-5 h-5 animate-spin opacity-70" />
              <span className="text-sm font-medium">Mapping prerequisite dependencies...</span>
            </div>
          )}

          {!skillLoading && !skillGraph && (
            <div className={`rounded-3xl border p-10 text-center space-y-2 ${surface}`}>
              <div className="text-sm font-medium">No skill map yet</div>
              <p className={`text-xs max-w-md mx-auto ${muted}`}>
                Enter any exam topic above and click Build map to generate its Foundation → Core → Application dependency path.
              </p>
            </div>
          )}

          {!skillLoading && skillGraph && skillTiers.length > 0 && (
            <div className="space-y-5">
              <div className={`text-xs px-1 ${muted}`}>
                {skillGraph.topic}
                {skillGraph.examName ? ` · ${skillGraph.examName}` : ''} · {skillGraph.nodes.length} nodes · Updated {formatAuditShort(skillGraph.createdAt)}
              </div>

              <div className="space-y-6">
                {skillTiers.map((tier, tIdx) => (
                  <div key={tier.key} className="space-y-2.5">
                    <div className="flex items-baseline justify-between px-1">
                      <h3 className="text-sm font-semibold tracking-tight">
                        {tIdx + 1}. {tier.label}
                      </h3>
                      <span className={`text-[11px] ${muted}`}>{tier.hint}</span>
                    </div>

                    <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                      {tier.nodes.map((node) => {
                        const isWeak = node.retentionPct !== null && node.retentionPct < 70;
                        return (
                          <div
                            key={node.id}
                            className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                          >
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-center justify-between gap-3">
                                <div className="text-sm font-medium leading-snug">
                                  {node.title}
                                  {isWeak && (
                                    <span className={`ml-2 text-[11px] font-normal ${muted}`}>
                                      · Weak spot
                                    </span>
                                  )}
                                </div>
                                <span className={`text-xs font-semibold tabular-nums shrink-0 ${node.retentionPct === null ? muted : ''}`}>
                                  {node.retentionPct === null ? 'Unrated' : `${node.retentionPct}%`}
                                </span>
                              </div>

                              {node.retentionPct !== null && (
                                <div className={`h-1 w-full rounded-full overflow-hidden ${surfaceSubtle}`}>
                                  <div
                                    className={`h-full rounded-full ${isDark ? 'bg-white' : 'bg-zinc-900'}`}
                                    style={{ width: `${node.retentionPct}%` }}
                                  />
                                </div>
                              )}

                              <p className={`text-xs leading-relaxed ${muted}`}>
                                {node.whyItMatters}
                              </p>

                              {(node.depTitles.length > 0 || node.weakDepTitle) && (
                                <div className={`text-[11px] ${muted}`}>
                                  {node.depTitles.length > 0 ? `Needs: ${node.depTitles.join(', ')}` : ''}
                                  {node.weakDepTitle
                                    ? `${node.depTitles.length > 0 ? ' · ' : ''}Review "${node.weakDepTitle}" first`
                                    : ''}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                onDrillTopic({
                                  topic: node.title,
                                  examName: skillGraph.examName || examName.trim(),
                                  focusTopics: [node.title],
                                  count: 5,
                                })
                              }
                              className={`h-8 px-4 rounded-full text-xs font-medium shrink-0 cursor-pointer ${
                                isWeak ? primaryBtn : secondaryBtn
                              }`}
                            >
                              Drill
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
