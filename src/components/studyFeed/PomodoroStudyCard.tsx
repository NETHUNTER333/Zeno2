import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AmbientStreamItem {
  id: string;
  title: string;
  sourceLabel: string;
  videoId?: string;
  embedUrl?: string;
  thumbnailUrl?: string;
  url: string;
}

interface PomodoroStudyCardProps {
  streams: AmbientStreamItem[];
  sessionsToday: number;
  isDark: boolean;
  onCompleteSession: () => void;
}

type TimerPreset = { id: 'focus25' | 'deep50' | 'break5'; label: string; minutes: number };

const TIMER_PRESETS: TimerPreset[] = [
  { id: 'focus25', label: '25 / 5 Focus', minutes: 25 },
  { id: 'deep50', label: '50 / 10 Deep', minutes: 50 },
  { id: 'break5', label: '5m Break', minutes: 5 },
];

const DEFAULT_LOFI_STREAMS: AmbientStreamItem[] = [
  {
    id: 'fallback-lofi-1',
    title: 'Lofi Girl · Beats to Relax / Study To',
    sourceLabel: 'Lofi Girl',
    videoId: 'jfKfPfyJRdk',
    embedUrl: 'https://www.youtube-nocookie.com/embed/jfKfPfyJRdk?rel=0&modestbranding=1&iv_load_policy=3',
    thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
];

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.95);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1100);
  } catch {
    // Ignore autoplay-blocked audio chime
  }
}

export const PomodoroStudyCard: React.FC<PomodoroStudyCardProps> = ({
  streams,
  sessionsToday,
  isDark,
  onCompleteSession,
}) => {
  const usableStreams = useMemo(() => {
    const valid = streams.filter((s) => Boolean(s.embedUrl && s.videoId));
    return valid.length > 0 ? valid.slice(0, 4) : DEFAULT_LOFI_STREAMS;
  }, [streams]);

  const [preset, setPreset] = useState<TimerPreset>(TIMER_PRESETS[0]);
  const [secondsLeft, setSecondsLeft] = useState(TIMER_PRESETS[0].minutes * 60);
  const [running, setRunning] = useState(false);
  const [selectedStreamId, setSelectedStreamId] = useState<string>(usableStreams[0]?.id || 'fallback-lofi-1');
  const [playerLoaded, setPlayerLoaded] = useState(false);
  const [completedBanner, setCompletedBanner] = useState(false);
  const completedRef = useRef(onCompleteSession);
  completedRef.current = onCompleteSession;

  const activeStream = useMemo(
    () => usableStreams.find((s) => s.id === selectedStreamId) || usableStreams[0],
    [usableStreams, selectedStreamId]
  );

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          setCompletedBanner(true);
          playGentleChime();
          if (preset.id !== 'break5') {
            completedRef.current();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, preset.id]);

  const handleSelectPreset = (next: TimerPreset) => {
    setRunning(false);
    setCompletedBanner(false);
    setPreset(next);
    setSecondsLeft(next.minutes * 60);
  };

  const handleReset = () => {
    setRunning(false);
    setCompletedBanner(false);
    setSecondsLeft(preset.minutes * 60);
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const totalSec = preset.minutes * 60;
  const pct = totalSec > 0 ? Math.min(100, Math.round(((totalSec - secondsLeft) / totalSec) * 100)) : 0;

  const surface = isDark ? 'bg-[#111114] border-white/[0.09]' : 'bg-white border-black/[0.08]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  return (
    <section className={cn('rounded-[24px] border p-5 sm:p-6 space-y-5', surface)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
            <span>Study-With-Me</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{sessionsToday} completed today</span>
          </div>
          <h2 className="text-[19px] font-bold tracking-[-0.02em]">Focus Timer &amp; Ambient Session</h2>
        </div>

        <div
          className={cn(
            'flex items-center gap-1 p-1 rounded-lg',
            isDark ? 'bg-white/[0.06]' : 'bg-zinc-100'
          )}
          role="group"
          aria-label="Timer duration presets"
        >
          {TIMER_PRESETS.map((p) => {
            const active = preset.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p)}
                className={cn(
                  'px-2.5 py-1.5 rounded-md text-[12px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                  active
                    ? isDark
                      ? 'bg-zinc-950 text-white'
                      : 'bg-white text-zinc-950 shadow-sm'
                    : muted
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        {/* Pomodoro timer column */}
        <div
          className={cn(
            'md:col-span-5 rounded-2xl border p-5 flex flex-col justify-between gap-4',
            isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-zinc-50 border-black/[0.06]'
          )}
        >
          <div className="space-y-2">
            <div className={cn('text-[12px] font-medium', muted)}>
              {completedBanner
                ? 'Session complete — stretch and take a sip of water.'
                : running
                  ? 'Stay on one task until the timer finishes.'
                  : `${preset.label} · Ready when you are`}
            </div>
            <div className="text-[48px] font-semibold tracking-[-0.04em] leading-none font-mono tabular-nums">
              {mm}:{ss}
            </div>
          </div>

          <div className="space-y-3">
            <div className={cn('h-1.5 rounded-full overflow-hidden', isDark ? 'bg-white/[0.08]' : 'bg-zinc-200')}>
              <div
                className={cn(
                  'h-full rounded-full transition-transform duration-300 origin-left',
                  isDark ? 'bg-white' : 'bg-zinc-950'
                )}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})` }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCompletedBanner(false);
                  if (secondsLeft === 0) setSecondsLeft(preset.minutes * 60);
                  setRunning((v) => !v);
                }}
                className={cn(
                  'flex-1 h-10 px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap',
                  isDark
                    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                    : 'bg-zinc-950 text-white hover:bg-zinc-800'
                )}
              >
                {running ? <Pause className="size-4" /> : <Play className="size-4 fill-current" />}
                {running ? 'Pause' : secondsLeft === 0 ? 'Start Again' : 'Start Focus'}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset timer"
                title="Reset timer"
                className={cn(
                  'size-10 rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors shrink-0',
                  isDark
                    ? 'border-white/[0.12] text-zinc-300 hover:bg-white/[0.08]'
                    : 'border-black/[0.1] text-zinc-700 hover:bg-zinc-200/70'
                )}
              >
                <RotateCcw className="size-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Embedded distraction-free ambient study stream */}
        <div className="md:col-span-7 flex flex-col gap-3">
          <div className="relative aspect-video rounded-2xl overflow-hidden bg-zinc-950 border border-black/10 dark:border-white/[0.08]">
            {playerLoaded && activeStream.embedUrl ? (
              <iframe
                title={activeStream.title}
                src={`${activeStream.embedUrl}&autoplay=1`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0"
              />
            ) : (
              <button
                type="button"
                onClick={() => setPlayerLoaded(true)}
                className="group relative w-full h-full flex items-center justify-center cursor-pointer text-left"
                aria-label={`Play ambient study stream: ${activeStream.title}`}
              >
                {activeStream.thumbnailUrl && (
                  <img
                    src={activeStream.thumbnailUrl}
                    alt={activeStream.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-95 transition-opacity"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15" />
                <div className="relative z-10 flex flex-col items-center gap-2.5 text-white px-4 text-center">
                  <span className="size-12 rounded-full bg-white text-zinc-950 inline-flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105">
                    <Headphones className="size-5" />
                  </span>
                  <div className="text-[13.5px] font-semibold line-clamp-1 max-w-md">{activeStream.title}</div>
                  <div className="text-[12px] text-white/80 inline-flex items-center gap-1.5">
                    <Volume2 className="size-3.5" />
                    Load distraction-free stream
                  </div>
                </div>
              </button>
            )}
          </div>

          {usableStreams.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {usableStreams.map((stream, i) => {
                const active = stream.id === activeStream.id;
                return (
                  <button
                    key={stream.id}
                    type="button"
                    onClick={() => {
                      setSelectedStreamId(stream.id);
                      setPlayerLoaded(true);
                    }}
                    className={cn(
                      'shrink-0 px-3 py-1.5 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors whitespace-nowrap max-w-[200px] truncate',
                      active
                        ? isDark
                          ? 'bg-white text-zinc-950 border-white'
                          : 'bg-zinc-950 text-white border-zinc-950'
                        : isDark
                          ? 'border-white/[0.1] text-zinc-300 hover:bg-white/[0.06]'
                          : 'border-black/[0.08] text-zinc-700 hover:bg-zinc-100'
                    )}
                    title={stream.title}
                  >
                    Stream {i + 1}: {stream.title.slice(0, 22)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
