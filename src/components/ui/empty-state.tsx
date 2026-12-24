import * as React from 'react';
import { AlertCircle, RotateCw, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type EmptyStateAction = {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
};

export type EmptyStateProps = {
  icon?: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  tone?: 'neutral' | 'error';
  onRetry?: () => void;
  compact?: boolean;
  isDark?: boolean;
  className?: string;
};

/** Monochrome empty state with crisp bold typography and generous padding. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  tone = 'neutral',
  onRetry,
  compact = false,
  isDark,
  className,
}: EmptyStateProps) {
  const isError = tone === 'error';
  const IconComp = icon ?? (isError ? AlertCircle : undefined);
  const primary =
    action ?? (isError && onRetry ? { label: 'Retry', onClick: onRetry, icon: RotateCw } : undefined);

  const iconBoxClass =
    isDark === undefined
      ? 'bg-zinc-100 dark:bg-white/[0.08] text-zinc-900 dark:text-zinc-100 border border-black/[0.08] dark:border-white/[0.12]'
      : isDark
        ? 'bg-white/[0.07] text-zinc-100 border border-white/[0.12]'
        : 'bg-zinc-100 text-zinc-900 border border-black/[0.09]';

  const primaryBtnClass =
    isDark === undefined
      ? 'bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200'
      : isDark
        ? 'bg-white text-black hover:bg-zinc-200'
        : 'bg-zinc-950 text-white hover:bg-zinc-800';

  const secondaryBtnClass =
    isDark === undefined
      ? 'border border-zinc-300 text-zinc-800 hover:bg-zinc-100 dark:border-white/[0.14] dark:text-zinc-200 dark:hover:bg-white/[0.07]'
      : isDark
        ? 'border border-white/[0.14] text-zinc-200 hover:bg-white/[0.07]'
        : 'border border-black/[0.12] text-zinc-800 hover:bg-black/[0.05]';

  return (
    <div
      role={isError ? 'alert' : undefined}
      className={cn(
        'flex',
        compact
          ? 'items-center gap-3.5 px-4 py-4 text-left'
          : 'flex-col items-center px-6 py-16 text-center',
        className
      )}
    >
      {IconComp && (
        <div
          aria-hidden="true"
          className={cn(
            'flex shrink-0 items-center justify-center shadow-sm',
            compact ? 'size-10 rounded-xl' : 'mb-5 size-13 rounded-2xl',
            iconBoxClass
          )}
        >
          <IconComp className={compact ? 'size-4' : 'size-5'} strokeWidth={2.15} />
        </div>
      )}
      <div className={cn('min-w-0', compact && 'flex-1')}>
        <p className={cn('font-bold tracking-[-0.025em]', compact ? 'text-[14px]' : 'text-[20px]')}>
          {title}
        </p>
        {description && (
          <p
            className={cn(
              'text-[13.5px] font-medium leading-relaxed',
              isDark === undefined
                ? 'text-zinc-500 dark:text-zinc-400'
                : isDark
                  ? 'text-zinc-400'
                  : 'text-zinc-600',
              compact ? 'mt-0.5' : 'mx-auto mt-2.5 max-w-sm'
            )}
          >
            {description}
          </p>
        )}
      </div>
      {(primary || secondaryAction) && (
        <div className={cn('flex shrink-0 items-center gap-2.5', compact ? 'ml-auto' : 'mt-6')}>
          {primary && (
            <button
              type="button"
              onClick={primary.onClick}
              className={cn(
                'inline-flex items-center gap-2 h-10 px-5 rounded-xl text-[13.5px] font-semibold transition-all cursor-pointer active:scale-[0.96] shadow-sm',
                primaryBtnClass
              )}
            >
              {primary.icon && <primary.icon className="size-4" strokeWidth={2.2} />}
              {primary.label}
            </button>
          )}
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className={cn(
                'inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold transition-all cursor-pointer active:scale-[0.96]',
                secondaryBtnClass
              )}
            >
              {secondaryAction.icon && <secondaryAction.icon className="size-4" strokeWidth={2.2} />}
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
