import * as React from 'react';
import { ArrowUpRight, Check, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

export type AgentQuestionOption = {
  id: string;
  label: string;
  description?: string;
  committed?: boolean;
};

export interface AgentQuestionProps {
  title: string;
  subtitle?: string;
  options: AgentQuestionOption[];
  onSelect: (option: AgentQuestionOption) => void;
  actionIcon?: 'plus' | 'arrow';
  isDark?: boolean;
  className?: string;
}

/**
 * Monochrome HITL question / action suggestion card adapted from @tuffui/agent-question.
 */
export function AgentQuestion({
  title,
  subtitle,
  options,
  onSelect,
  actionIcon = 'plus',
  isDark,
  className,
}: AgentQuestionProps) {
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  const cardSurface = isDark
    ? 'bg-[#121215] border-white/[0.09] text-zinc-100'
    : 'bg-zinc-50 border-black/[0.08] text-zinc-900';

  const rowSurface = isDark
    ? 'border-white/[0.07] hover:bg-white/[0.05] text-zinc-200'
    : 'border-black/[0.07] hover:bg-black/[0.03] text-zinc-800';

  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
      className={cn('rounded-xl border overflow-hidden', cardSurface, className)}
    >
      <div className="px-4 py-3.5">
        <div className="text-[13.5px] font-semibold tracking-[-0.015em]">{title}</div>
        {subtitle && <div className={cn('text-[12px] font-medium mt-0.5', muted)}>{subtitle}</div>}
      </div>
      <div className={cn('divide-y border-t', isDark ? 'divide-white/[0.07] border-white/[0.08]' : 'divide-black/[0.06] border-black/[0.08]')}>
        {options.map((opt) => {
          const done = opt.committed || selectedIds.has(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                if (!done && actionIcon === 'plus') {
                  setSelectedIds((prev) => new Set(prev).add(opt.id));
                }
                onSelect(opt);
              }}
              className={cn(
                'w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 cursor-pointer active:scale-[0.995]',
                rowSurface
              )}
            >
              <div className="min-w-0 flex-1">
                <div className={cn('text-[13px] font-semibold leading-snug', done && 'opacity-55 line-through')}>
                  {opt.label}
                </div>
                {opt.description && (
                  <div className={cn('text-[11.5px] font-medium mt-0.5 truncate', muted)}>{opt.description}</div>
                )}
              </div>
              <span
                className={cn(
                  'size-7 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                  done
                    ? isDark
                      ? 'bg-white text-black'
                      : 'bg-zinc-950 text-white'
                    : isDark
                      ? 'bg-white/[0.08] text-zinc-200'
                      : 'bg-black/[0.06] text-zinc-800'
                )}
              >
                {done ? (
                  <Check className="size-3.5" strokeWidth={2.4} />
                ) : actionIcon === 'arrow' ? (
                  <ArrowUpRight className="size-3.5" strokeWidth={2.1} />
                ) : (
                  <Plus className="size-3.5" strokeWidth={2.2} />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
