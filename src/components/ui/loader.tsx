import * as React from 'react';
import { LoaderCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

const spinnerSizes = { sm: 'size-3.5', md: 'size-4', lg: 'size-5' } as const;

export type SpinnerProps = {
  size?: keyof typeof spinnerSizes;
  label?: string;
  showLabel?: boolean;
  className?: string;
};

/** Monochrome spinning ring adapted from @tuffui/loader. */
export function Spinner({
  size = 'md',
  label = 'Loading',
  showLabel = false,
  className,
}: SpinnerProps) {
  return (
    <span
      role="status"
      className={cn('inline-flex items-center gap-2 text-zinc-500 dark:text-zinc-400', className)}
    >
      <LoaderCircle
        aria-hidden="true"
        strokeWidth={2}
        className={cn('shrink-0 animate-spin [animation-duration:700ms]', spinnerSizes[size])}
      />
      {showLabel ? (
        <span className="text-[12.5px] font-medium">{label}</span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </span>
  );
}

const dotSizes = {
  sm: { dot: 'size-1.5', gap: 'gap-1', text: 'text-[12px]' },
  md: { dot: 'size-1.5', gap: 'gap-1.5', text: 'text-[13px]' },
  lg: { dot: 'size-2', gap: 'gap-1.5', text: 'text-sm' },
} as const;

export type ThinkingProps = {
  size?: keyof typeof dotSizes;
  words?: string[];
  interval?: number;
  label?: string;
  isDark?: boolean;
  className?: string;
};

/** Crisp animated three-dot wave with rolling verb that always remains visible in both light & dark modes. */
export function Thinking({
  size = 'md',
  words = [],
  interval = 1400,
  label = 'Thinking',
  isDark,
  className,
}: ThinkingProps) {
  const [index, setIndex] = useState(0);
  const s = dotSizes[size];
  const word = words.length ? words[index % words.length] : label;

  useEffect(() => {
    if (words.length < 2) return;
    const timer = setInterval(() => setIndex((i) => i + 1), interval);
    return () => clearInterval(timer);
  }, [words.length, interval]);

  const toneClass =
    isDark === undefined
      ? 'text-zinc-600 dark:text-zinc-300'
      : isDark
        ? 'text-zinc-300'
        : 'text-zinc-600';

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn('inline-flex items-center gap-2 font-semibold', toneClass, className)}
    >
      <span aria-hidden="true" className={cn('inline-flex items-center', s.gap)}>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className={cn('rounded-full bg-current block', s.dot)}
            animate={{ opacity: [0.28, 1, 0.28], y: [0, -2.5, 0] }}
            transition={{
              duration: 0.9,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: i * 0.14,
            }}
          />
        ))}
      </span>
      <span className={cn('relative inline-flex h-[1.3em] items-center overflow-hidden', s.text)}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={word}
            initial={{ y: '80%', opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
            exit={{ y: '-80%', opacity: 0, transition: { duration: 0.14, ease: EASE_OUT } }}
            className="whitespace-nowrap"
          >
            {word}…
          </motion.span>
        </AnimatePresence>
      </span>
    </span>
  );
}
