import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

export function Trace({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="trace"
      className={cn('flex w-full min-w-0 flex-col gap-2', className)}
      {...props}
    />
  );
}

export function TraceLine({
  icon,
  title,
  meta,
  status,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  status?: 'running' | 'done' | 'pending' | 'error';
  className?: string;
}) {
  return (
    <div
      data-slot="trace-line"
      data-status={status}
      className={cn(
        'flex w-full min-w-0 items-center justify-between gap-4 py-1.5 text-[13px] font-medium text-zinc-600 dark:text-zinc-300 transition-colors',
        status === 'pending' && 'opacity-55',
        status === 'running' && 'text-zinc-950 dark:text-white',
        className
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {icon && (
          <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center opacity-80">
            {icon}
          </span>
        )}
        <span className="min-w-0 truncate">{title}</span>
      </span>
      {meta && (
        <span className="shrink-0 font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
          {meta}
        </span>
      )}
    </div>
  );
}

export function TraceCollapsible({
  label,
  meta,
  icon,
  defaultOpen = false,
  status,
  children,
  className,
}: {
  label: React.ReactNode;
  meta?: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  status?: 'running' | 'done' | 'pending' | 'error';
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <div className={cn('flex w-full min-w-0 flex-col', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group flex w-full items-center justify-between gap-3 py-1.5 text-[13px] font-semibold text-zinc-900 hover:text-zinc-950 dark:text-zinc-100 dark:hover:text-white transition-colors cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight
            strokeWidth={2.2}
            className={cn(
              'size-4 shrink-0 text-zinc-500 dark:text-zinc-400 transition-transform duration-200',
              open && 'rotate-90'
            )}
          />
          {icon && (
            <span className="flex size-4 shrink-0 items-center justify-center opacity-80">
              {icon}
            </span>
          )}
          <span className={cn('truncate', status === 'running' && 'text-zinc-950 dark:text-white')}>
            {label}
          </span>
        </span>
        {meta && (
          <span className="shrink-0 text-[12px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
            {meta}
          </span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.14, ease: EASE_OUT } }}
            className="mt-1 pl-6 pr-1 flex flex-col divide-y divide-black/[0.05] dark:divide-white/[0.06]"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
