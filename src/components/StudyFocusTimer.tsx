import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pause, Play, RotateCcw, Timer, Volume2, VolumeX } from 'lucide-react';

interface StudyFocusTimerProps {
  isDark: boolean;
}

type FocusPresetId = 'focus_25' | 'deep_50' | 'sprint_15' | 'break_5';

interface FocusPreset {
  id: FocusPresetId;
  label: string;
  minutes: number;
  isBreak?: boolean;
}

const FOCUS_PRESETS: FocusPreset[] = [
  { id: 'focus_25', label: '25m Focus', minutes: 25 },
  { id: 'deep_50', label: '50m Deep Work', minutes: 50 },
  { id: 'sprint_15', label: '15m Sprint', minutes: 15 },
  { id: 'break_5', label: '5m Break', minutes: 5, isBreak: true },
];

const STORAGE_KEY = 'kinich_study_focus_stats_v1';

interface DailyFocusStats {
  dateKey: string;
  minutes: number;
  sessions: number;
}

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function loadDailyStats(): DailyFocusStats {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dateKey === today) {
        return {
          dateKey: today,
          minutes: Number(parsed.minutes) || 0,
          sessions: Number(parsed.sessions) || 0,
        };
      }
    }
  } catch {}
  return { dateKey: today, minutes: 0, sessions: 0 };
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 soft triad
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.14 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.8);
    });
  } catch {}
}

export const StudyFocusTimer: React.FC<StudyFocusTimerProps> = ({ isDark }) => {
  const [open, setOpen] = useState(false);
  const [presetId, setPresetId] = useState<FocusPresetId>('focus_25');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [stats, setStats] = useState<DailyFocusStats>(() => loadDailyStats());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);

  const activePreset = FOCUS_PRESETS.find((p) => p.id === presetId) || FOCUS_PRESETS[0];

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const popoverW = 288;
      const clampedLeft = Math.max(
        10,
        Math.min(window.innerWidth - popoverW - 10, rect.right - popoverW)
      );
      setPopoverPos({
        top: Math.min(window.innerHeight - 280, rect.bottom + 8),
        left: clampedLeft,
      });
    };
    updatePosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (soundEnabled) playGentleChime();
          if (!activePreset.isBreak) {
            setStats((curr) => {
              const today = getTodayKey();
              const base = curr.dateKey === today ? curr : { dateKey: today, minutes: 0, sessions: 0 };
              const next: DailyFocusStats = {
                dateKey: today,
                minutes: base.minutes + activePreset.minutes,
                sessions: base.sessions + 1,
              };
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
              } catch {}
              return next;
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, soundEnabled, activePreset]);

  const selectPreset = (next: FocusPreset) => {
    setRunning(false);
    setPresetId(next.id);
    setSecondsLeft(next.minutes * 60);
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const totalSec = activePreset.minutes * 60;
  const pct = Math.min(100, Math.max(0, Math.round(((totalSec - secondsLeft) / Math.max(1, totalSec)) * 100)));

  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const primaryBtn = isDark
    ? 'bg-white text-[#09090b] hover:bg-neutral-200 shadow-[0_2px_10px_rgba(255,255,255,0.12)] active:scale-[0.98]'
    : 'bg-[#111113] text-white hover:bg-[#27272a] shadow-[0_2px_8px_rgba(0,0,0,0.16)] active:scale-[0.98]';
  const surfaceBtn = isDark
    ? 'bg-[#18181d] hover:bg-[#222229] border border-white/[0.08] text-neutral-100 shadow-[0_1px_2px_rgba(0,0,0,0.3)] active:scale-[0.98]'
    : 'bg-white hover:bg-neutral-50 border border-black/[0.07] text-neutral-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)] active:scale-[0.98]';
  const subtleBtn = isDark
    ? 'bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200'
    : 'bg-[#f4f4f6] hover:bg-[#eaeaee] text-neutral-800';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
          running
            ? `${primaryBtn} font-semibold`
            : isDark
            ? 'text-neutral-300 hover:text-white hover:bg-white/[0.07]'
            : 'text-neutral-700 hover:text-black hover:bg-black/[0.06]'
        }`}
        title="Study Focus Timer"
        aria-label="Study Focus Timer"
      >
        <Timer className="w-3 h-3 shrink-0" />
        <span className={running ? 'font-mono tabular-nums' : ''}>
          {running || secondsLeft !== totalSec ? formatted : 'Focus'}
        </span>
      </button>

      {open &&
        popoverPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: popoverPos.top, left: popoverPos.left }}
            className={`fixed w-76 rounded-[24px] border p-5 z-[90] space-y-4 ${
              isDark
                ? 'bg-[#141418] border-white/[0.1] text-neutral-100 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)]'
                : 'bg-white border-black/[0.08] text-[#111113] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.16)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold tracking-tight">Focus Session</div>
                <div className={`text-xs mt-0.5 tabular-nums ${muted}`}>
                  Today: {stats.minutes}m · {stats.sessions} {stats.sessions === 1 ? 'session' : 'sessions'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                aria-label={soundEnabled ? 'Mute completion chime' : 'Enable completion chime'}
                className={`size-9 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer ${subtleBtn}`}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Preset Selector */}
            <div
              className={`grid grid-cols-2 gap-1.5 p-1 rounded-2xl ${
                isDark ? 'bg-white/[0.04]' : 'bg-[#f4f4f6]'
              }`}
            >
              {FOCUS_PRESETS.map((p) => {
                const active = p.id === presetId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectPreset(p)}
                    className={`h-9 px-3 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-[#222229] text-white font-semibold shadow-xs'
                          : 'bg-white text-[#111113] font-semibold shadow-xs'
                        : isDark
                        ? 'text-neutral-400 hover:text-neutral-100'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Large Tabular Countdown Display */}
            <div
              className={`py-5 px-4 rounded-2xl text-center space-y-3 ${
                isDark ? 'bg-white/[0.04]' : 'bg-[#f4f4f6]'
              }`}
            >
              <div className="text-4xl font-mono font-semibold tracking-tight tabular-nums">
                {formatted}
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-black/10'}`}>
                <div
                  className="h-full rounded-full transition-[width] duration-300 bg-[#FC4C01]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (secondsLeft === 0) {
                    setSecondsLeft(activePreset.minutes * 60);
                    setRunning(true);
                  } else {
                    setRunning((r) => !r);
                  }
                }}
                className={`flex-1 h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${primaryBtn}`}
              >
                {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{running ? 'Pause' : secondsLeft === 0 ? 'Restart' : 'Start Focus'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setSecondsLeft(activePreset.minutes * 60);
                }}
                aria-label="Reset timer"
                className={`size-10 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer ${subtleBtn}`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
