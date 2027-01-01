import React, { useState } from 'react';
import {
  Atom,
  BookOpenText,
  Bot,
  Brain,
  Check,
  CircuitBoard,
  Cpu,
  Dna,
  FlaskConical,
  GraduationCap,
  Landmark,
  Microscope,
  Newspaper,
  Orbit,
  PenTool,
  Plus,
  Rocket,
  Scale,
  Sigma,
  Stethoscope,
  TestTube2,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { DEFAULT_THREAD_TOPICS } from '@/lib/distillThreadsStore';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

const TOPIC_ICON_MAP: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  ai: Cpu,
  ml: Brain,
  science: FlaskConical,
  tech: Newspaper,
  world: Newspaper,
  articles: BookOpenText,
  medical: Stethoscope,
  biology: Microscope,
  chemistry: TestTube2,
  physics: Atom,
  engineering: Wrench,
  law: Scale,
  economics: Landmark,
  exams: GraduationCap,
  robotics: Bot,
  startups: Rocket,
  hardware: CircuitBoard,
  space: Orbit,
  design: PenTool,
  markets: TrendingUp,
  math: Sigma,
  health: Dna,
};

interface ThreadsOnboardingProps {
  isDark: boolean;
  initialTopics: string[];
  mode?: 'onboarding' | 'manage';
  onSave: (topics: string[]) => void;
  onClose?: () => void;
}

export const ThreadsOnboarding: React.FC<ThreadsOnboardingProps> = ({
  isDark,
  initialTopics,
  mode = 'onboarding',
  onSave,
  onClose,
}) => {
  const [selected, setSelected] = useState<string[]>(() =>
    initialTopics.length > 0 ? initialTopics : ['ai', 'ml', 'science', 'tech', 'robotics', 'startups']
  );
  const [customDraft, setCustomDraft] = useState('');

  const customTopics = selected.filter(
    (id) => !DEFAULT_THREAD_TOPICS.some((t) => t.id === id)
  );

  const toggleTopic = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const addCustomTopic = () => {
    const clean = customDraft.trim().slice(0, 32);
    if (!clean) return;
    if (!selected.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSelected((prev) => [...prev, clean]);
    }
    setCustomDraft('');
  };

  const shellBg = isDark
    ? 'bg-[#09090b] border-white/[0.1] text-zinc-100'
    : 'bg-white border-black/[0.08] text-zinc-950 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.18)]';

  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const primaryBtn = isDark
    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
    : 'bg-zinc-950 text-white hover:bg-zinc-800';

  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }}
      exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14 } }}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'w-full max-w-xl rounded-[32px] border p-5 sm:p-7 flex flex-col max-h-[88dvh]',
        shellBg
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] sm:text-[25px] font-bold tracking-[-0.03em] leading-tight">
            {mode === 'onboarding' ? 'Pick what fills your feed' : 'Your feed topics'}
          </h2>
          <p className={cn('text-[13.5px] mt-1.5 leading-snug', muted)}>
            We pull fresh news, in-depth articles, and discussions across medical, science, engineering, law, exams, and more.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={cn(
              'size-8.5 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors',
              isDark
                ? 'border-white/[0.1] text-zinc-300 hover:bg-white/[0.08]'
                : 'border-black/[0.08] text-zinc-600 hover:bg-zinc-100'
            )}
          >
            <X className="size-4" strokeWidth={2.1} />
          </button>
        )}
      </div>

      {/* Cute squarish rounded topic tiles */}
      <div className="mt-5 overflow-y-auto pr-0.5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {DEFAULT_THREAD_TOPICS.map((topic) => {
            const Icon = TOPIC_ICON_MAP[topic.id] || Cpu;
            const active = selected.includes(topic.id);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => toggleTopic(topic.id)}
                className={cn(
                  'group relative flex flex-col items-start justify-between text-left min-h-[104px] rounded-[24px] border p-3.5 transition-all duration-150 cursor-pointer active:scale-[0.97]',
                  active
                    ? isDark
                      ? 'bg-white text-zinc-950 border-white shadow-[0_6px_18px_-8px_rgba(255,255,255,0.28)]'
                      : 'bg-zinc-950 text-white border-zinc-950 shadow-[0_8px_20px_-10px_rgba(0,0,0,0.35)]'
                    : isDark
                      ? 'bg-[#121215] text-zinc-100 border-white/[0.09] hover:border-white/[0.2]'
                      : 'bg-zinc-50/80 text-zinc-900 border-black/[0.07] hover:bg-zinc-100/90 hover:border-black/[0.14]'
                )}
              >
                <div className="w-full flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'size-8 rounded-full flex items-center justify-center shrink-0 transition-colors',
                      active
                        ? isDark
                          ? 'bg-zinc-950/10 text-zinc-950'
                          : 'bg-white/15 text-white'
                        : isDark
                          ? 'bg-white/[0.07] text-zinc-200'
                          : 'bg-white text-zinc-800 border border-black/[0.06]'
                    )}
                  >
                    <Icon className="size-4" strokeWidth={2.05} />
                  </span>
                  {active && (
                    <span
                      className={cn(
                        'size-5 rounded-full flex items-center justify-center shrink-0',
                        isDark ? 'bg-zinc-950 text-white' : 'bg-white text-zinc-950'
                      )}
                    >
                      <Check className="size-3" strokeWidth={2.8} />
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <div className="text-[13.5px] font-bold leading-tight tracking-[-0.015em]">
                    {topic.label}
                  </div>
                  <div
                    className={cn(
                      'text-[11px] leading-snug mt-0.5 line-clamp-1',
                      active
                        ? isDark
                          ? 'text-zinc-600'
                          : 'text-zinc-300'
                        : muted
                    )}
                  >
                    {topic.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom topic chips */}
        {customTopics.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {customTopics.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => toggleTopic(topic)}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8 pl-3 pr-2 rounded-full text-[12px] font-semibold cursor-pointer',
                  primaryBtn
                )}
              >
                <span>{topic}</span>
                <X className="size-3.5 opacity-75" strokeWidth={2.3} />
              </button>
            ))}
          </div>
        )}

        {/* Add any custom interest */}
        <div
          className={cn(
            'flex items-center gap-2 rounded-full border pl-4 pr-1.5 h-11',
            isDark
              ? 'bg-[#121215] border-white/[0.1]'
              : 'bg-zinc-50 border-black/[0.08]'
          )}
        >
          <input
            type="text"
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomTopic();
              }
            }}
            placeholder="Add any custom topic (e.g. Quantum, F1, Rust)…"
            className="flex-1 min-w-0 bg-transparent outline-none text-[13px] font-medium placeholder:text-zinc-400"
          />
          <button
            type="button"
            onClick={addCustomTopic}
            disabled={!customDraft.trim()}
            className={cn(
              'h-8 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 transition-opacity',
              primaryBtn
            )}
          >
            <Plus className="size-3.5" strokeWidth={2.4} />
            Add
          </button>
        </div>
      </div>

      {/* Footer actions */}
      <div className="mt-5 pt-4 border-t flex items-center justify-between gap-3 border-black/[0.06] dark:border-white/[0.08]">
        <span className={cn('text-[12.5px] font-semibold tabular-nums', muted)}>
          {selected.length} selected
        </span>
        <div className="flex items-center gap-2">
          {mode === 'onboarding' && (
            <button
              type="button"
              onClick={() => onSave(['ai', 'ml', 'science', 'tech', 'robotics', 'startups'])}
              className={cn(
                'h-10 px-4 rounded-full text-[13px] font-semibold cursor-pointer transition-colors',
                isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-950'
              )}
            >
              Skip
            </button>
          )}
          <button
            type="button"
            onClick={() => onSave(selected.length > 0 ? selected : ['ai', 'science', 'tech'])}
            className={cn(
              'h-10 px-6 rounded-full text-[13.5px] font-bold cursor-pointer transition-all active:scale-[0.97]',
              primaryBtn
            )}
          >
            {mode === 'onboarding' ? 'Build my feed' : 'Save topics'}
          </button>
        </div>
      </div>
    </motion.div>
  );

  if (mode === 'manage') {
    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[3px]"
        onClick={onClose}
      >
        {inner}
      </div>
    );
  }

  return (
    <div className="w-full flex items-center justify-center py-2 sm:py-6">
      {inner}
    </div>
  );
};
