import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Music,
  Subtitles,
  MessageSquarePlus,
  Send,
  Loader2,
  Check,
  Trash2,
  Globe,
  ExternalLink,
  AlertCircle,
  Link2,
  Clock,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../../lib/apiBase';
import { getAuthHeaders } from '../../lib/firebase';
import { speakTextWithSmallestAi, stopSmallestSpeech } from '../../lib/smallestAi';
import { ExplainerCanvas } from './ExplainerCanvas';
import {
  ExplainerExportMixer,
  ExplainerMusicEngine,
  createCanvasVideoRecorder,
  downloadBlob,
} from './explainerAudio';
import {
  STARTER_EXPLAINER_PROJECT,
  type ExplainerProject,
  type ExplainerScene,
  type ExplainerStyle,
  type ReviewComment,
} from './types';

export type ExportFormat = 'both' | 'mp4' | 'mp3';

interface VideoExplainerStudioProps {
  isDark?: boolean;
  initialPrompt?: string;
  initialSourceText?: string;
  exportRequest?: { seq: number; format: ExportFormat };
  onExportStateChange?: (exporting: boolean) => void;
}

const STORAGE_PROJECTS_KEY = 'kinich_explainer_projects_v2';

const STYLES: ReadonlyArray<{ id: ExplainerStyle; label: string }> = [
  { id: 'motion', label: 'Motion' },
  { id: 'illustrated', label: 'Illustrated' },
  { id: '3d', label: '3D Stage' },
];

const DURATION_PRESETS: ReadonlyArray<{ sec: number; label: string; chapters: string }> = [
  { sec: 60, label: '1m', chapters: '~6 ch' },
  { sec: 180, label: '3m', chapters: '~12 ch' },
  { sec: 300, label: '5m', chapters: '~19 ch' },
  { sec: 480, label: '8m', chapters: '~27 ch' },
  { sec: 600, label: '10m', chapters: '~34 ch' },
];

const GENERATION_PHASES = [
  'Mapping full curriculum acts…',
  'Writing deep chapter scripts & visual cues…',
  'Calibrating chapter runtimes & pacing…',
  'Finalizing HD storyboard & citations…',
];

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const VideoExplainerStudio: React.FC<VideoExplainerStudioProps> = ({
  isDark = true,
  initialPrompt = '',
  initialSourceText = '',
  exportRequest,
  onExportStateChange,
}) => {
  const [topic, setTopic] = useState(initialPrompt || '');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceText, setSourceText] = useState(initialSourceText || '');
  const [showSourcesDrawer, setShowSourcesDrawer] = useState(Boolean(initialSourceText));
  const [style, setStyle] = useState<ExplainerStyle>('motion');
  const [targetDurationSec, setTargetDurationSec] = useState<number>(300);
  const [webGrounded, setWebGrounded] = useState(true);
  const [railTab, setRailTab] = useState<'scenes' | 'notes'>('scenes');

  const [project, setProject] = useState<ExplainerProject>(() => {
    try {
      localStorage.removeItem('kinich_explainer_projects_v1');
      const saved = JSON.parse(localStorage.getItem(STORAGE_PROJECTS_KEY) || 'null');
      if (saved?.scenes?.length >= 5) return saved;
    } catch {}
    return STARTER_EXPLAINER_PROJECT;
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [genPhaseIdx, setGenPhaseIdx] = useState(0);
  const [isRevising, setIsRevising] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Playback & synced audio state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [activeWordIndex, setActiveWordIndex] = useState<number>(-1);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);

  // Frame-pinned review comments
  const [pinMode, setPinMode] = useState(false);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [pendingPin, setPendingPin] = useState<{
    sceneId: string;
    sceneTitle: string;
    timeSec: number;
    xPct: number;
    yPct: number;
  } | null>(null);
  const [draftCommentText, setDraftCommentText] = useState('');
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const musicRef = useRef<ExplainerMusicEngine | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobCacheRef = useRef<Map<string, string>>(new Map());
  const ttsInflightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const voicePlayingSceneRef = useRef<string | null>(null);
  const voiceDoneSceneRef = useRef<string | null>(null);
  const voiceBusyRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const lastExportSeqRef = useRef<number>(exportRequest?.seq ?? 0);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    onExportStateChange?.(isExporting);
  }, [isExporting, onExportStateChange]);

  useEffect(() => {
    if (!isGenerating) {
      setGenPhaseIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setGenPhaseIdx((prev) => Math.min(GENERATION_PHASES.length - 1, prev + 1));
    }, 3600);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  const totalDuration = useMemo(
    () => Math.max(1, project.scenes.reduce((acc, s) => acc + Math.max(1, s.durationSec), 0)),
    [project.scenes]
  );

  const sceneOffsets = useMemo(() => {
    let acc = 0;
    return project.scenes.map((s) => {
      const start = acc;
      const dur = Math.max(1, s.durationSec);
      acc += dur;
      return { scene: s, start, end: acc, duration: dur };
    });
  }, [project.scenes]);

  const activeSceneEntry = useMemo(
    () => sceneOffsets.find((o) => currentTime < o.end) || sceneOffsets[sceneOffsets.length - 1],
    [sceneOffsets, currentTime]
  );

  const activeSceneIndex = useMemo(() => {
    if (!activeSceneEntry) return 0;
    return Math.max(0, sceneOffsets.findIndex((o) => o.scene.id === activeSceneEntry.scene.id));
  }, [sceneOffsets, activeSceneEntry]);

  const uniqueSources = useMemo(() => {
    const seen = new Set<string>();
    return (project.sources || [])
      .filter((s) => {
        if (!s?.domain || seen.has(s.domain)) return false;
        seen.add(s.domain);
        return true;
      })
      .slice(0, 4);
  }, [project.sources]);

  useEffect(() => {
    if (initialPrompt) setTopic(initialPrompt);
  }, [initialPrompt]);

  useEffect(() => {
    if (initialSourceText) {
      setSourceText(initialSourceText);
      setShowSourcesDrawer(true);
    }
  }, [initialSourceText]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(project));
    } catch {}
  }, [project]);

  const prefetchSceneAudio = useCallback(async (scene: ExplainerScene): Promise<string | null> => {
    const text = String(scene.narration || '').trim();
    if (!text) return null;
    const cacheKey = `${scene.id}:${text}`;
    const existing = ttsBlobCacheRef.current.get(cacheKey);
    if (existing) return existing;
    const pending = ttsInflightRef.current.get(cacheKey);
    if (pending) return pending;

    const job = (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers,
          body: JSON.stringify({ text, language: 'english', gender: 'female', speed: 1 }),
        });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (!blob || blob.size < 200) return null;
        const url = URL.createObjectURL(blob);
        ttsBlobCacheRef.current.set(cacheKey, url);
        return url;
      } catch {
        return null;
      } finally {
        ttsInflightRef.current.delete(cacheKey);
      }
    })();

    ttsInflightRef.current.set(cacheKey, job);
    return job;
  }, []);

  const stopAllAudio = useCallback(() => {
    voiceBusyRef.current = false;
    voicePlayingSceneRef.current = null;
    voiceDoneSceneRef.current = null;
    setActiveWordIndex(-1);
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.onended = null;
        ttsAudioRef.current.onerror = null;
        ttsAudioRef.current.ontimeupdate = null;
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      } catch {}
    }
    stopSmallestSpeech();
    musicRef.current?.stop();
  }, []);

  useEffect(() => {
    if (project.scenes[0]) void prefetchSceneAudio(project.scenes[0]);
    if (project.scenes[1]) void prefetchSceneAudio(project.scenes[1]);
  }, [project, prefetchSceneAudio]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopAllAudio();
      ttsBlobCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      ttsBlobCacheRef.current.clear();
    };
  }, [stopAllAudio]);

  const playSceneVoiceover = useCallback(
    async (scene: ExplainerScene, nextScene?: ExplainerScene) => {
      const text = String(scene.narration || '').trim();
      if (!text || !voiceEnabled || !isPlayingRef.current) return;

      voicePlayingSceneRef.current = scene.id;
      voiceDoneSceneRef.current = null;
      voiceBusyRef.current = true;
      setActiveWordIndex(0);

      if (nextScene) void prefetchSceneAudio(nextScene);

      const words = text.split(/\s+/).filter(Boolean);
      const audioUrl = await prefetchSceneAudio(scene);

      if (!isPlayingRef.current || voicePlayingSceneRef.current !== scene.id) {
        voiceBusyRef.current = false;
        return;
      }

      if (audioUrl) {
        try {
          if (!ttsAudioRef.current) ttsAudioRef.current = new Audio();
          const audio = ttsAudioRef.current;
          audio.pause();
          audio.src = audioUrl;
          audio.currentTime = 0;
          audio.ontimeupdate = () => {
            if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
            const ratio = Math.min(0.999, audio.currentTime / audio.duration);
            setActiveWordIndex(Math.floor(ratio * words.length));
          };
          audio.onended = () => {
            voiceBusyRef.current = false;
            voiceDoneSceneRef.current = scene.id;
          };
          audio.onerror = () => {
            voiceBusyRef.current = false;
            voiceDoneSceneRef.current = scene.id;
          };
          await audio.play();
          return;
        } catch {
          // Fall through cleanly
        }
      }

      if (!isPlayingRef.current || voicePlayingSceneRef.current !== scene.id) {
        voiceBusyRef.current = false;
        return;
      }

      void speakTextWithSmallestAi(
        text,
        'english',
        () => {
          voiceBusyRef.current = true;
        },
        () => {
          voiceBusyRef.current = false;
          voiceDoneSceneRef.current = scene.id;
        },
        () => {
          voiceBusyRef.current = false;
          voiceDoneSceneRef.current = scene.id;
        },
        'female',
        undefined,
        1,
        (prog) => setActiveWordIndex(prog.wordIndex)
      );
    },
    [prefetchSceneAudio, voiceEnabled]
  );

  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      stopAllAudio();
      return;
    }

    if (musicEnabled) {
      if (!musicRef.current) musicRef.current = new ExplainerMusicEngine();
      musicRef.current.start(project.musicMood || 'editorial', voiceEnabled ? 0.09 : 0.2);
    }

    lastTickRef.current = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;

      setCurrentTime((prev) => {
        const entry = sceneOffsets.find((o) => prev < o.end) || sceneOffsets[sceneOffsets.length - 1];
        if (!entry) return prev;
        const next = prev + dt;

        if (voiceEnabled && voiceBusyRef.current && voicePlayingSceneRef.current === entry.scene.id) {
          const holdPoint = entry.end - 0.06;
          if (next >= holdPoint) return holdPoint;
          return next;
        }

        // Gentle end-of-scene transition only once 88%+ of the chapter has elapsed
        if (
          voiceEnabled &&
          voiceDoneSceneRef.current === entry.scene.id &&
          prev - entry.start >= entry.duration * 0.88 &&
          next < entry.end
        ) {
          const smoothNext = prev + dt * 1.45;
          if (smoothNext >= totalDuration) {
            setIsPlaying(false);
            return totalDuration;
          }
          return smoothNext;
        }

        if (next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [isPlaying, musicEnabled, voiceEnabled, project.musicMood, sceneOffsets, totalDuration, stopAllAudio]);

  useEffect(() => {
    if (!isPlaying || !activeSceneEntry) return;
    const sid = activeSceneEntry.scene.id;
    if (voicePlayingSceneRef.current === sid) return;

    if (musicEnabled) musicRef.current?.playTransitionChime();
    if (voiceEnabled) {
      const idx = sceneOffsets.findIndex((o) => o.scene.id === sid);
      const nextScene = idx >= 0 ? sceneOffsets[idx + 1]?.scene : undefined;
      void playSceneVoiceover(activeSceneEntry.scene, nextScene);
    } else {
      voicePlayingSceneRef.current = sid;
      setActiveWordIndex(-1);
    }
  }, [isPlaying, activeSceneEntry, voiceEnabled, musicEnabled, sceneOffsets, playSceneVoiceover]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    try {
      if (!ttsAudioRef.current) ttsAudioRef.current = new Audio();
      ttsAudioRef.current.muted = false;
      ttsAudioRef.current.play().catch(() => {});
      ttsAudioRef.current.pause();
    } catch {}

    setPinMode(false);
    setPendingPin(null);
    if (currentTime >= totalDuration - 0.15) {
      setCurrentTime(0);
    }
    setIsPlaying(true);
  }, [isPlaying, currentTime, totalDuration]);

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanTopic = topic.trim();
    if (!cleanTopic && !sourceUrl.trim() && !sourceText.trim()) return;

    setIsPlaying(false);
    setIsGenerating(true);
    setError(null);
    setStatusNotice(null);

    const payload = JSON.stringify({
      topic: cleanTopic,
      sourceUrl: sourceUrl.trim(),
      sourceText: sourceText.trim(),
      style,
      webGrounded,
      targetDurationSec,
    });

    try {
      const resp = await apiFetch('/api/video/explainer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success || !data?.project?.scenes?.length) {
        throw new Error(data?.error || `Could not create video (${resp.status})`);
      }
      ttsBlobCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      ttsBlobCacheRef.current.clear();
      setProject(data.project);
      setStyle(data.project.style);
      setComments([]);
      setPendingPin(null);
      setCurrentTime(0);
      const durSum = data.project.scenes.reduce((a: number, s: ExplainerScene) => a + (s.durationSec || 12), 0);
      setStatusNotice(`Ready · ${data.project.scenes.length} chapters · ${formatTime(durSum)}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to generate study video right now.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPinnedComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPin || !draftCommentText.trim()) return;
    const item: ReviewComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ...pendingPin,
      text: draftCommentText.trim(),
      resolved: false,
      createdAt: Date.now(),
    };
    setComments((prev) => [...prev, item]);
    setSelectedCommentId(item.id);
    setPendingPin(null);
    setDraftCommentText('');
    setPinMode(false);
    setRailTab('notes');
  };

  const handleApplyRevisions = async () => {
    const open = comments.filter((c) => !c.resolved);
    if (open.length === 0 || isRevising) return;
    setIsPlaying(false);
    setIsRevising(true);
    setError(null);
    setStatusNotice(null);

    try {
      const resp = await apiFetch('/api/video/explainer/revise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, comments: open }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success || !data?.project?.scenes?.length) {
        throw new Error(data?.error || `Revision failed (${resp.status})`);
      }
      ttsBlobCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      ttsBlobCacheRef.current.clear();
      setProject(data.project);
      setComments((prev) => prev.map((c) => ({ ...c, resolved: true })));
      setStatusNotice(`Applied ${open.length} ${open.length === 1 ? 'note' : 'notes'}`);
    } catch (err: any) {
      setError(err?.message || 'Could not apply review comments right now.');
    } finally {
      setIsRevising(false);
    }
  };

  const handleExportVideo = useCallback(
    async (format: ExportFormat = 'both') => {
      if (!canvasRef.current || isExporting) return;
      setIsPlaying(false);
      stopAllAudio();
      setIsExporting(true);
      setError(null);
      setStatusNotice('Preparing voiceover audio…');

      const mixer = new ExplainerExportMixer();
      try {
        const decodedBuffers = new Map<string, AudioBuffer>();
        if (voiceEnabled) {
          for (let i = 0; i < project.scenes.length; i++) {
            const sc = project.scenes[i];
            setStatusNotice(`Preparing audio (${i + 1}/${project.scenes.length})…`);
            const url = await prefetchSceneAudio(sc);
            if (url) {
              const buf = await mixer.decodeAudioUrl(url);
              if (buf) decodedBuffers.set(sc.id, buf);
            }
          }
        }

        if (musicEnabled) {
          mixer.startMusic(project.musicMood || 'editorial', voiceEnabled ? 0.1 : 0.22);
        }

        const recorder = createCanvasVideoRecorder(canvasRef.current, mixer.getStream());
        setCurrentTime(0);
        setActiveWordIndex(-1);
        recorder.start();

        for (let i = 0; i < sceneOffsets.length; i++) {
          const entry = sceneOffsets[i];
          const voiceBuf = decodedBuffers.get(entry.scene.id);
          const renderDuration = voiceBuf
            ? Math.max(entry.duration, voiceBuf.duration + 0.35)
            : entry.duration;
          const words = String(entry.scene.narration || '')
            .trim()
            .split(/\s+/)
            .filter(Boolean);

          setStatusNotice(`Recording chapter ${i + 1}/${sceneOffsets.length}…`);
          if (voiceBuf) mixer.playVoiceBuffer(voiceBuf);

          const sceneStartMs = performance.now();
          await new Promise<void>((resolve) => {
            const step = (now: number) => {
              const localSec = (now - sceneStartMs) / 1000;
              if (localSec >= renderDuration) {
                setCurrentTime(entry.end - 0.01);
                resolve();
                return;
              }
              const clampedProgress = Math.min(0.995, localSec / renderDuration);
              setCurrentTime(entry.start + clampedProgress * entry.duration);
              if (voiceBuf && words.length > 0) {
                const wRatio = Math.min(0.999, localSec / Math.max(0.2, voiceBuf.duration));
                setActiveWordIndex(Math.floor(wRatio * words.length));
              }
              requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });
        }

        setCurrentTime(totalDuration);
        setActiveWordIndex(-1);
        const recordedWebm = await recorder.stopAndGetBlob();
        mixer.close();

        const safeName =
          project.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'study-video';

        const transcodeAndDownload = async (target: 'mp4' | 'mp3') => {
          setStatusNotice(`Encoding ${target.toUpperCase()}…`);
          const res = await fetch(`/api/video/transcode?format=${target}`, {
            method: 'POST',
            headers: { 'Content-Type': recordedWebm.type || 'video/webm' },
            body: recordedWebm,
          });
          if (!res.ok) throw new Error(`Transcode to ${target.toUpperCase()} failed`);
          const outBlob = await res.blob();
          downloadBlob(outBlob, `${safeName}.${target}`);
        };

        const exportedList: string[] = [];
        try {
          if (format === 'mp4' || format === 'both') {
            await transcodeAndDownload('mp4');
            exportedList.push('.mp4');
          }
          if (format === 'mp3' || format === 'both') {
            await transcodeAndDownload('mp3');
            exportedList.push('.mp3');
          }
          setStatusNotice(`Exported ${safeName} (${exportedList.join(' + ')})`);
        } catch {
          downloadBlob(recordedWebm, `${safeName}.webm`);
          setStatusNotice(`Exported ${safeName}.webm (combined video + audio)`);
        }
      } catch (err: any) {
        mixer.close();
        setError(err?.message || 'Video export is not supported in this browser.');
      } finally {
        setIsExporting(false);
      }
    },
    [
      isExporting,
      musicEnabled,
      prefetchSceneAudio,
      project.musicMood,
      project.scenes,
      project.title,
      sceneOffsets,
      stopAllAudio,
      totalDuration,
      voiceEnabled,
    ]
  );

  useEffect(() => {
    const reqSeq = exportRequest?.seq ?? 0;
    if (reqSeq !== lastExportSeqRef.current) {
      lastExportSeqRef.current = reqSeq;
      void handleExportVideo(exportRequest?.format || 'both');
    }
  }, [exportRequest, handleExportVideo]);

  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const bdr = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const surfaceCard = isDark
    ? 'bg-[#121216] border border-white/[0.08] shadow-lg shadow-black/25'
    : 'bg-white border border-black/[0.07] shadow-sm';
  const segTrack = isDark
    ? 'bg-white/[0.04] border border-white/[0.08] p-1 rounded-xl'
    : 'bg-black/[0.04] border border-black/[0.06] p-1 rounded-xl';
  const segIdle = isDark
    ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
    : 'text-neutral-600 hover:text-neutral-950 hover:bg-black/[0.05]';
  const segActive = isDark
    ? 'bg-white text-black font-semibold shadow-xs'
    : 'bg-neutral-950 text-white font-semibold shadow-xs';
  const ctrlIdle = isDark
    ? 'border border-white/[0.1] bg-white/[0.04] text-neutral-300 hover:text-white hover:bg-white/[0.09]'
    : 'border border-black/[0.09] bg-black/[0.025] text-neutral-700 hover:text-black hover:bg-black/[0.06]';
  const ctrlActive = isDark
    ? 'border border-white/20 bg-white text-black font-semibold'
    : 'border border-black/20 bg-neutral-950 text-white font-semibold';
  const brandBtn =
    'bg-[#FC4C01] hover:bg-[#e34300] text-white font-semibold shadow-sm shadow-[#FC4C01]/25';

  const openCommentsCount = comments.filter((c) => !c.resolved).length;
  const activePreset = DURATION_PRESETS.find((d) => d.sec === targetDurationSec) || DURATION_PRESETS[2];
  const progressPct = Math.min(100, Math.max(0, (currentTime / totalDuration) * 100));

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
      {/* Main Stage & Director Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:overflow-y-auto slim-scrollbar">
        <div className="w-full max-w-[980px] mx-auto px-4 sm:px-6 py-4 sm:py-6 flex flex-col gap-4 sm:gap-5">
          {/* Elevated Stage + Transport + Scrubber Card */}
          <section className={`rounded-[24px] p-3 sm:p-4 space-y-3.5 ${surfaceCard}`}>
            {/* Active Lesson Header Bar */}
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold tracking-tight truncate">
                  {project.title}
                </h1>
                <p className={`text-[11.5px] truncate ${muted}`}>
                  Chapter {String(activeSceneIndex + 1).padStart(2, '0')} of {project.scenes.length}
                  {activeSceneEntry ? ` · ${activeSceneEntry.scene.title}` : ''}
                </p>
              </div>
              <div className={`text-xs font-mono tabular-nums shrink-0 ${muted}`}>
                {formatTime(currentTime)} / {formatTime(totalDuration)}
              </div>
            </div>

            {/* 16:9 HD Stage */}
            <ExplainerCanvas
              project={project}
              currentTime={currentTime}
              isPlaying={isPlaying || isExporting}
              showCaptions={showCaptions}
              activeWordIndex={voiceEnabled && (isPlaying || isExporting) ? activeWordIndex : undefined}
              comments={comments}
              pinMode={pinMode}
              selectedCommentId={selectedCommentId}
              canvasRef={canvasRef}
              onTogglePlay={handleTogglePlay}
              onCanvasPin={(pin) => {
                setIsPlaying(false);
                setPendingPin(pin);
                setRailTab('notes');
              }}
              onSelectComment={(id) => {
                setSelectedCommentId(id);
                setRailTab('notes');
                const found = comments.find((c) => c.id === id);
                if (found) setCurrentTime(found.timeSec);
              }}
            />

            {/* Continuous Progress Scrubber */}
            <div className="px-1 space-y-2">
              <div
                role="slider"
                tabIndex={0}
                aria-label="Video timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(totalDuration)}
                aria-valuenow={Math.round(currentTime)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  voicePlayingSceneRef.current = null;
                  setCurrentTime(ratio * totalDuration);
                }}
                className={`relative h-2 w-full rounded-full overflow-hidden cursor-pointer ${
                  isDark ? 'bg-white/[0.1]' : 'bg-black/[0.09]'
                }`}
              >
                <div
                  className="h-full rounded-full bg-[#FC4C01] transition-[width] duration-75"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Scrollable Chapter Jump Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 study-slim-x-scroll">
                {sceneOffsets.map((o, idx) => {
                  const isCurrent = activeSceneEntry?.scene.id === o.scene.id;
                  const pinCount = comments.filter((c) => c.sceneId === o.scene.id).length;
                  return (
                    <button
                      key={o.scene.id}
                      type="button"
                      onClick={() => {
                        voicePlayingSceneRef.current = null;
                        setCurrentTime(o.start);
                      }}
                      title={`${o.scene.title} (${o.duration}s)`}
                      className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                        isCurrent
                          ? isDark
                            ? 'border-[#FC4C01]/60 bg-[#FC4C01]/15 text-white font-semibold'
                            : 'border-[#FC4C01]/50 bg-[#FC4C01]/10 text-[#c93b00] font-semibold'
                          : isDark
                          ? 'border-white/[0.08] bg-white/[0.03] text-neutral-400 hover:text-white hover:bg-white/[0.07]'
                          : 'border-black/[0.08] bg-black/[0.025] text-neutral-600 hover:text-black hover:bg-black/[0.06]'
                      }`}
                    >
                      <span>{String(idx + 1).padStart(2, '0')}</span>
                      <span className="max-w-[92px] truncate font-sans text-[11px] hidden sm:inline">
                        {o.scene.title}
                      </span>
                      {pinCount > 0 && <span className="text-amber-400 font-bold">·{pinCount}</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clean Single-Row Transport & Media Controls */}
            <div className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={isExporting}
                  className={`h-9 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-45 ${brandBtn}`}
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentTime(0);
                  }}
                  aria-label="Restart video"
                  title="Restart"
                  className={`size-9 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer ${ctrlIdle}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setVoiceEnabled((v) => !v)}
                  aria-label="Toggle voiceover"
                  title={voiceEnabled ? 'Voiceover on' : 'Voiceover muted'}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    voiceEnabled ? ctrlActive : ctrlIdle
                  }`}
                >
                  {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMusicEnabled((v) => !v)}
                  aria-label="Toggle background score"
                  title={musicEnabled ? 'Score on' : 'Score off'}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    musicEnabled ? ctrlActive : ctrlIdle
                  }`}
                >
                  <Music className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Score</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCaptions((v) => !v)}
                  aria-label="Toggle captions"
                  title={showCaptions ? 'Captions on' : 'Captions off'}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    showCaptions ? ctrlActive : ctrlIdle
                  }`}
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Captions</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPinMode((v) => !v);
                  }}
                  aria-label="Pin frame comment"
                  title="Pin a review comment on this frame"
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    pinMode
                      ? 'bg-sky-500 text-white font-semibold border border-sky-400'
                      : ctrlIdle
                  }`}
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>{pinMode ? 'Cancel' : 'Pin'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Elevated Director Composer Card */}
          <form onSubmit={(e) => void handleGenerate(e)} className={`rounded-[24px] p-4 sm:p-5 space-y-4 ${surfaceCard}`}>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Enter any topic, chapter, or paper to direct a full study video…"
                className={`flex-1 h-11 rounded-xl border px-3.5 text-sm outline-none transition-colors ${
                  isDark
                    ? 'bg-[#0b0b0f] border-white/[0.12] text-white placeholder:text-neutral-500 focus:border-[#FC4C01]/70'
                    : 'bg-[#f8f8fa] border-black/[0.1] text-neutral-950 placeholder:text-neutral-400 focus:border-[#FC4C01]/70'
                }`}
              />
              <button
                type="submit"
                disabled={isGenerating || isExporting || (!topic.trim() && !sourceUrl.trim() && !sourceText.trim())}
                className={`h-11 px-5 rounded-xl text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 transition-colors ${brandBtn}`}
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Directing {activePreset.label}…</span>
                  </>
                ) : (
                  <span>Generate {activePreset.label} Video</span>
                )}
              </button>
            </div>

            {isGenerating && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                  isDark
                    ? 'bg-[#FC4C01]/10 border-[#FC4C01]/25 text-orange-200'
                    : 'bg-orange-50 border-orange-200 text-orange-900'
                }`}
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FC4C01]" />
                  {GENERATION_PHASES[genPhaseIdx]}
                </span>
                <span className="font-mono tabular-nums text-[11px] opacity-80">
                  Target {activePreset.label} ({activePreset.chapters})
                </span>
              </div>
            )}

            {/* Structured Controls Row: Visual Style + Runtime Selector + Sources */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Style Segmented Track */}
              <div className={`inline-flex items-center gap-0.5 ${segTrack}`}>
                {STYLES.map((st) => {
                  const active = style === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setStyle(st.id);
                        setProject((p) => ({ ...p, style: st.id }));
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active ? segActive : segIdle
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>

              {/* Duration Segmented Track (1m to 10m Max) */}
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${muted}`}>
                  <Clock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Length</span>
                </span>
                <div className={`inline-flex items-center gap-0.5 ${segTrack}`}>
                  {DURATION_PRESETS.map((d) => {
                    const active = targetDurationSec === d.sec;
                    return (
                      <button
                        key={d.sec}
                        type="button"
                        onClick={() => setTargetDurationSec(d.sec)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-mono tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          active ? segActive : segIdle
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grounding & Notes Toggles */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWebGrounded((v) => !v)}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    webGrounded
                      ? isDark
                        ? 'border border-sky-400/35 text-sky-300 bg-sky-500/15'
                        : 'border border-sky-500/35 text-sky-700 bg-sky-500/10'
                      : ctrlIdle
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Web Facts</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSourcesDrawer((v) => !v)}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    showSourcesDrawer || sourceText.trim() || sourceUrl.trim() ? ctrlActive : ctrlIdle
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Notes / URL</span>
                </button>
              </div>
            </div>

            {showSourcesDrawer && (
              <div className={`pt-3 border-t grid grid-cols-1 gap-2.5 ${bdr}`}>
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="Optional reference URL (article, textbook page, paper)…"
                  className={`h-10 rounded-xl border px-3.5 text-xs outline-none ${
                    isDark
                      ? 'bg-[#0b0b0f] border-white/[0.1] text-white placeholder:text-neutral-500'
                      : 'bg-[#f8f8fa] border-black/[0.1] text-black placeholder:text-neutral-400'
                  }`}
                />
                <textarea
                  rows={3}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder="Paste full study notes, syllabus chapters, or textbook text to cover thoroughly…"
                  className={`rounded-xl border px-3.5 py-2.5 text-xs outline-none resize-y ${
                    isDark
                      ? 'bg-[#0b0b0f] border-white/[0.1] text-white placeholder:text-neutral-500'
                      : 'bg-[#f8f8fa] border-black/[0.1] text-black placeholder:text-neutral-400'
                  }`}
                />
              </div>
            )}

            {(statusNotice || uniqueSources.length > 0) && !error && (
              <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${bdr} ${muted}`}>
                <span className="font-mono tabular-nums">
                  {statusNotice || `${project.scenes.length} chapters · ${formatTime(totalDuration)}`}
                </span>
                {uniqueSources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {uniqueSources.map((src) => (
                      <a
                        key={src.domain}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        <span>{src.domain}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>

          {error && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>

      {/* Right Full-Height Chapter & Review Rail */}
      <aside
        className={`w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col min-h-0 ${bdr} ${
          isDark ? 'bg-[#0d0d11]' : 'bg-white'
        }`}
      >
        <div className={`px-4 h-14 border-b flex items-center justify-between gap-2 shrink-0 ${bdr}`}>
          <div className={`inline-flex items-center gap-0.5 ${segTrack}`}>
            {([
              ['scenes', `Chapters (${project.scenes.length})`],
              ['notes', `Notes (${openCommentsCount})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRailTab(id)}
                className={`h-7 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  railTab === id ? segActive : segIdle
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className={`text-xs font-mono tabular-nums ${muted}`}>{formatTime(totalDuration)}</span>
        </div>

        <div className="flex-1 overflow-y-auto slim-scrollbar p-4 space-y-2.5">
          {pendingPin && (
            <form
              onSubmit={handleAddPinnedComment}
              className={`p-3.5 rounded-2xl border space-y-2.5 ${
                isDark ? 'bg-sky-500/10 border-sky-400/35' : 'bg-sky-50 border-sky-300'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="font-semibold truncate">{pendingPin.sceneTitle}</span>
                <span>@{formatTime(pendingPin.timeSec)}</span>
              </div>
              <textarea
                rows={2}
                autoFocus
                value={draftCommentText}
                onChange={(e) => setDraftCommentText(e.target.value)}
                placeholder="What should change on this chapter frame?"
                className={`w-full rounded-xl border px-3 py-2 text-xs outline-none resize-none ${
                  isDark ? 'bg-[#09090b] border-white/15 text-white' : 'bg-white border-black/15 text-black'
                }`}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPendingPin(null);
                    setDraftCommentText('');
                  }}
                  className={`h-8 px-3 rounded-lg text-xs cursor-pointer ${ctrlIdle}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!draftCommentText.trim()}
                  className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${brandBtn}`}
                >
                  <Send className="w-3 h-3" />
                  <span>Pin Note</span>
                </button>
              </div>
            </form>
          )}

          {railTab === 'scenes' ? (
            <div className="space-y-2">
              {sceneOffsets.map((o, idx) => {
                const isCurrent = activeSceneEntry?.scene.id === o.scene.id;
                return (
                  <button
                    key={o.scene.id}
                    type="button"
                    onClick={() => {
                      voicePlayingSceneRef.current = null;
                      setCurrentTime(o.start);
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                      isCurrent
                        ? isDark
                          ? 'bg-white/[0.06] border-white/20 shadow-xs'
                          : 'bg-[#f6f6f8] border-black/15 shadow-xs'
                        : isDark
                        ? 'bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.045] hover:border-white/[0.12]'
                        : 'bg-white border-black/[0.06] hover:bg-neutral-50 hover:border-black/[0.12]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                      <span
                        style={{ color: isCurrent ? o.scene.accentColor : undefined }}
                        className="font-semibold"
                      >
                        {String(idx + 1).padStart(2, '0')} · {formatTime(o.start)}
                      </span>
                      <span className={muted}>{o.duration}s</span>
                    </div>
                    <div className="text-xs font-semibold leading-snug">{o.scene.title}</div>
                    <p className={`text-[11.5px] leading-relaxed mt-1 ${muted}`}>{o.scene.narration}</p>
                  </button>
                );
              })}
            </div>
          ) : comments.length > 0 ? (
            <div className="space-y-2.5">
              {comments.map((c, idx) => (
                <div
                  key={c.id}
                  onClick={() => {
                    setSelectedCommentId(c.id);
                    setCurrentTime(c.timeSec);
                  }}
                  className={`p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                    c.id === selectedCommentId
                      ? isDark
                        ? 'bg-white/[0.08] border-white/25'
                        : 'bg-black/[0.05] border-black/20'
                      : isDark
                      ? 'bg-white/[0.02] border-white/[0.08] hover:bg-white/[0.05]'
                      : 'bg-white border-black/[0.08] hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                    <span className="font-semibold">
                      #{idx + 1} · {formatTime(c.timeSec)} · {c.resolved ? 'Applied' : 'Open'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setComments((prev) => prev.filter((item) => item.id !== c.id));
                      }}
                      aria-label="Delete note"
                      className={`${muted} hover:text-red-400 cursor-pointer`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs mt-1.5 leading-snug">{c.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className={`py-10 px-4 text-center space-y-2 ${muted}`}>
              <BookOpen className="w-5 h-5 mx-auto opacity-50" />
              <p className="text-xs leading-relaxed">
                Tap <strong>Pin</strong> below the player to leave frame-specific revision notes.
              </p>
            </div>
          )}
        </div>

        {comments.length > 0 && (
          <div className={`p-3.5 border-t shrink-0 ${bdr}`}>
            <button
              type="button"
              disabled={openCommentsCount === 0 || isRevising}
              onClick={() => void handleApplyRevisions()}
              className={`w-full h-10 rounded-xl text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 transition-colors ${brandBtn}`}
            >
              {isRevising ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Applying edits…</span>
                </>
              ) : openCommentsCount === 0 ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>All notes applied</span>
                </>
              ) : (
                <span>
                  Apply {openCommentsCount} {openCommentsCount === 1 ? 'Note' : 'Notes'}
                </span>
              )}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
