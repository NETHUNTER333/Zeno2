import * as React from 'react';
import { MotionConfig, motion } from 'motion/react';
import { useId, useRef, useState } from 'react';
import { spring } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

export type SegmentedOption<T extends string = string> = {
  value: T;
  label: React.ReactNode;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
};

export type SegmentedProps<T extends string = string> = {
  options: SegmentedOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  label: string;
  size?: 'xs' | 'sm' | 'md';
  isDark?: boolean;
  className?: string;
  itemClassName?: string;
};

/**
 * Monochrome sliding segmented control adapted from @tuffui/segmented-control.
 * Pointer changes glide smoothly via spring layoutId; keyboard arrows jump instantly.
 */
export function Segmented<T extends string = string>({
  options,
  value: valueProp,
  defaultValue,
  onValueChange,
  label,
  size = 'sm',
  isDark,
  className,
  itemClassName,
}: SegmentedProps<T>) {
  const [inner, setInner] = useState<T>(defaultValue ?? options[0]?.value);
  const value = valueProp ?? inner;
  const [instant, setInstant] = useState(false);
  const pillId = useId();
  const ref = useRef<HTMLDivElement>(null);

  const select = (next: T, fromKeyboard: boolean) => {
    setInstant(fromKeyboard);
    if (valueProp === undefined) setInner(next);
    onValueChange?.(next);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rtl = !!ref.current && getComputedStyle(ref.current).direction === 'rtl';
    const side = rtl ? -1 : 1;
    const step = { ArrowRight: side, ArrowDown: 1, ArrowLeft: -side, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const enabled = options.filter((o) => !o.disabled);
    const at = enabled.findIndex((o) => o.value === value);
    const next = enabled[(at + step + enabled.length) % enabled.length];
    if (!next) return;
    select(next.value, true);
    ref.current?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  };

  const trackClass =
    isDark === undefined
      ? 'bg-zinc-100 dark:bg-[#121215] border-zinc-200/80 dark:border-white/[0.1]'
      : isDark
        ? 'bg-[#09090b] border-white/[0.12]'
        : 'bg-zinc-100/90 border-black/[0.09]';

  const thumbClass =
    isDark === undefined
      ? 'bg-white dark:bg-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.5)] border-black/[0.06] dark:border-white/[0.1]'
      : isDark
        ? 'bg-white text-black shadow-[0_1px_4px_rgba(0,0,0,0.45)] border-white/20'
        : 'bg-white text-zinc-950 shadow-[0_1px_3px_rgba(0,0,0,0.1)] border-black/[0.08]';

  const activeText =
    isDark === undefined
      ? 'text-zinc-950 dark:text-white'
      : isDark
        ? 'text-black'
        : 'text-zinc-950';

  const idleText =
    isDark === undefined
      ? 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
      : isDark
        ? 'text-zinc-400 hover:text-zinc-100'
        : 'text-zinc-500 hover:text-zinc-900';

  const heightClass = size === 'xs' ? 'h-7' : size === 'sm' ? 'h-8' : 'h-9';
  const padClass = size === 'xs' ? 'px-2 text-[11.5px]' : size === 'sm' ? 'px-3 text-[12.5px]' : 'px-3.5 text-[13px]';

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={ref}
        role="radiogroup"
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn(
          'inline-flex items-center rounded-lg border p-0.5 select-none',
          heightClass,
          trackClass,
          className
        )}
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={option.ariaLabel}
              title={option.title}
              data-value={option.value}
              tabIndex={active ? 0 : -1}
              disabled={option.disabled}
              onClick={(e) => select(option.value, e.detail === 0)}
              className={cn(
                'relative h-full inline-flex items-center justify-center rounded-[6px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 active:scale-[0.97] disabled:opacity-40 cursor-pointer outline-none',
                padClass,
                active ? activeText : idleText,
                itemClassName
              )}
            >
              {active && (
                <motion.span
                  layoutId={pillId}
                  transition={instant ? { duration: 0 } : spring}
                  className={cn('absolute inset-0 rounded-[6px] border', thumbClass)}
                />
              )}
              <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
                {option.label}
              </span>
            </button>
          );
        })}
      </div>
    </MotionConfig>
  );
}
