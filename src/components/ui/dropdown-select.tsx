import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface DropdownSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

interface DropdownSelectProps<T extends string = string> {
  value: T;
  options: Array<DropdownSelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  isDark?: boolean;
  icon?: React.ReactNode;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
}

export function DropdownSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  isDark = false,
  icon,
  className,
  buttonClassName,
  menuClassName,
  placeholder = 'Select option',
  size = 'md',
}: DropdownSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'top' | 'bottom';
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const selected = options.find((opt) => opt.value === value) || null;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const margin = 12;
    const estimatedHeight = Math.min(options.length * 36 + 10, 260);
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const shouldFlipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const desiredWidth = Math.max(rect.width, 176);
    const maxLeft = Math.max(margin, window.innerWidth - desiredWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);

    if (shouldFlipUp) {
      setCoords({
        bottom: window.innerHeight - rect.top + gap,
        left,
        width: desiredWidth,
        maxHeight: Math.min(260, Math.max(120, spaceAbove - gap)),
        placement: 'top',
      });
    } else {
      setCoords({
        top: rect.bottom + gap,
        left,
        width: desiredWidth,
        maxHeight: Math.min(260, Math.max(120, spaceBelow - gap)),
        placement: 'bottom',
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      setHoveredIdx(null);
      return;
    }

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const currentIdx = options.findIndex((o) => o.value === value);
        let nextIdx = hoveredIdx !== null ? hoveredIdx + dir : currentIdx + dir;
        if (nextIdx < 0) nextIdx = options.length - 1;
        if (nextIdx >= options.length) nextIdx = 0;
        setHoveredIdx(nextIdx);
      } else if (e.key === 'Enter' && hoveredIdx !== null) {
        const opt = options[hoveredIdx];
        if (opt && !opt.disabled) {
          e.preventDefault();
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, options, value, hoveredIdx, onChange, updatePosition]);

  const triggerTone = isDark
    ? cn(
        'bg-white/[0.045] text-neutral-100 border-white/[0.09] hover:bg-white/[0.08] hover:border-white/[0.16]',
        open && 'bg-white/[0.08] border-white/[0.22]'
      )
    : cn(
        'bg-black/[0.035] text-neutral-900 border-black/[0.08] hover:bg-black/[0.055] hover:border-black/[0.14]',
        open && 'bg-white border-black/[0.18] shadow-sm'
      );

  const menuTone = isDark
    ? 'bg-[#17171b]/95 border-white/[0.12] text-neutral-100 shadow-[0_18px_42px_rgba(0,0,0,0.65)]'
    : 'bg-white/95 border-black/[0.09] text-neutral-900 shadow-[0_16px_38px_rgba(0,0,0,0.14)]';

  const rowHoverBg = isDark ? 'bg-white/[0.07]' : 'bg-black/[0.045]';

  return (
    <div className={cn('relative w-full', className)}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-xl border text-left font-medium transition-all duration-150 cursor-pointer outline-none focus-visible:outline-none focus-visible:ring-2',
          isDark ? 'focus-visible:ring-white/25' : 'focus-visible:ring-black/15',
          size === 'sm' ? 'h-9 px-3 text-xs' : 'h-10 px-3.5 text-[13px]',
          triggerTone,
          buttonClassName
        )}
      >
        <span className="flex items-center gap-2 min-w-0">
          {(selected?.icon || icon) && (
            <span className="shrink-0 opacity-80">{selected?.icon || icon}</span>
          )}
          <span className="truncate">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 opacity-55 transition-transform duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]',
            open && 'rotate-180 opacity-90'
          )}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            onMouseLeave={() => setHoveredIdx(null)}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              transformOrigin: coords.placement === 'top' ? 'bottom center' : 'top center',
            }}
            className={cn(
              'z-[120] overflow-y-auto rounded-2xl border p-1 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150',
              coords.placement === 'top' ? 'slide-in-from-bottom-1.5' : 'slide-in-from-top-1.5',
              menuTone,
              menuClassName
            )}
          >
            <div className="relative flex flex-col gap-0.5">
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHovered = hoveredIdx === idx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={cn(
                      'group relative flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition-colors duration-150 outline-none focus-visible:outline-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                      isSelected
                        ? isDark
                          ? 'font-semibold text-white'
                          : 'font-semibold text-neutral-950'
                        : isDark
                        ? 'font-medium text-neutral-300 hover:text-white'
                        : 'font-medium text-neutral-600 hover:text-neutral-950',
                      (isHovered || isSelected) && (isSelected ? (isDark ? 'bg-white/[0.06]' : 'bg-black/[0.035]') : rowHoverBg)
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.icon && <span className="shrink-0 opacity-80">{opt.icon}</span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{opt.label}</span>
                        {opt.hint && (
                          <span
                            className={cn(
                              'block text-[10px] font-normal truncate',
                              isDark ? 'text-neutral-400' : 'text-neutral-500'
                            )}
                          >
                            {opt.hint}
                          </span>
                        )}
                      </span>
                    </span>
                    {isSelected && (
                      <span
                        className="size-1.5 rounded-full bg-[#FC4C01] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default DropdownSelect;
