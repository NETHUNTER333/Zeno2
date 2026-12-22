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
  accent = 'neutral',
  ticks,
  className = '',
}) => {
  const safeSpan = Math.max(max - min, 0.0001);
  const clamped = Math.min(max, Math.max(min, value));
  const pct = ((clamped - min) / safeSpan) * 100;

  const trackBg = isDark ? 'bg-white/[0.12]' : 'bg-neutral-200';
  const fillBg =
    accent === 'brand'
      ? 'bg-[#FC4C01]'
      : isDark
      ? 'bg-white'
      : 'bg-neutral-900';

  const thumbClasses =
    accent === 'brand'
      ? 'bg-white border-2 border-[#FC4C01] shadow-[0_1px_4px_rgba(252,76,1,0.35)]'
      : isDark
      ? 'bg-white border border-neutral-950/20 shadow-[0_1px_4px_rgba(0,0,0,0.45)]'
      : 'bg-white border-2 border-neutral-900 shadow-[0_1px_3px_rgba(0,0,0,0.18)]';

  const focusRing =
    accent === 'brand'
      ? 'peer-focus-visible:ring-2 peer-focus-visible:ring-[#FC4C01]/45'
      : isDark
      ? 'peer-focus-visible:ring-2 peer-focus-visible:ring-white/40'
      : 'peer-focus-visible:ring-2 peer-focus-visible:ring-neutral-900/25';

  return (
    <div className={`w-full select-none ${className}`}>
      <div className="relative flex h-6 w-full items-center group">
        {/* Track base */}
        <div
          className={`pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full ${trackBg}`}
        >
          {/* Progress fill */}
          <div
            className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-75 ${fillBg}`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Native accessible range overlay */}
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

        {/* Custom thumb */}
        <span
          aria-hidden="true"
          style={{ left: `calc(${pct}% - 8px)` }}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 h-4 w-4 rounded-full transition-[transform,box-shadow] duration-100 group-hover:scale-110 peer-active:scale-115 ${thumbClasses} ${focusRing}`}
        />
      </div>

      {ticks && ticks.length > 0 && (
        <div
          className={`mt-0.5 flex items-center justify-between text-[10px] font-mono tabular-nums ${
            isDark ? 'text-neutral-500' : 'text-neutral-500'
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
