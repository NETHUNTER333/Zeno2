import React from 'react';

interface RangeSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  isDark: boolean;
  accent?: 'neutral' | 'brand';
  ticks?: Array<string | number>;
  className?: string;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  isDark,
  ticks,
  className = '',
}) => {
  const safeSpan = Math.max(max - min, 0.0001);
  const clamped = Math.min(max, Math.max(min, value));
  const pct = ((clamped - min) / safeSpan) * 100;

  const trackBg = isDark ? 'bg-white/[0.12]' : 'bg-black/[0.10]';
  const fillBg = isDark ? 'bg-white' : 'bg-neutral-950';
  const thumbBg = isDark
    ? 'bg-white shadow-[0_1px_4px_rgba(0,0,0,0.65)] ring-1 ring-black/20'
    : 'bg-neutral-950 shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-1 ring-white/40';
  const focusRing = isDark
    ? 'peer-focus-visible:ring-2 peer-focus-visible:ring-white/45 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#0E0E10]'
    : 'peer-focus-visible:ring-2 peer-focus-visible:ring-neutral-950/30 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-white';

  return (
    <div className={`w-full select-none ${className}`}>
      <div className="relative flex h-7 w-full items-center group">
        {/* Precision track */}
        <div className={`pointer-events-none relative h-[3px] w-full rounded-full ${trackBg}`}>
          <div
            className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-75 ${fillBg}`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Native accessible range input */}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={clamped}
          aria-label={ariaLabel}
          onChange={(e) => onChange(Number(e.target.value))}
          className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
        />

        {/* Precision thumb */}
        <span
          aria-hidden="true"
          style={{ left: `${pct}%` }}
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-3.5 w-3.5 rounded-full transition-transform duration-150 ease-out group-hover:scale-115 peer-active:scale-125 ${thumbBg} ${focusRing}`}
        />
      </div>

      {ticks && ticks.length > 0 && (
        <div
          className={`flex items-center justify-between text-[10px] font-mono tabular-nums tracking-tight ${
            isDark ? 'text-neutral-500' : 'text-neutral-400'
          }`}
        >
          {ticks.map((tick, idx) => (
            <span key={`${tick}-${idx}`}>{tick}</span>
          ))}
        </div>
      )}
    </div>
  );
};

export default RangeSlider;
