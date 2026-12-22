import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Lock } from 'lucide-react';
import { UserAccountStore } from '../lib/userAccountStore';

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  description: string;
  geminiModel: string;
  supportsVision: boolean;
  contextLength?: string;
  requiredTier?: 'free' | 'spark' | 'fire';
  unlimited?: boolean;
}

// Tuple: [id, displayName, provider, description, backendModelId, vision(1|0), ctx, tier('free'|'spark'|'fire'), unlimited?]
type ModelTuple = [string, string, string, string, string, 0 | 1, string, 'free' | 'spark' | 'fire', 1?];

const MODEL_SPECS: ModelTuple[] = [
  // Zero MoonMath (verified live HTTP 200 via allapikeys.json)
  ['zro-deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'Zero MoonMath', 'Fastest Live Free Reasoning', 'zro/deepseek-v4.1-flash', 0, '128K', 'free', 1],
  ['zro-auto', 'Adaptive Auto', 'Zero MoonMath', 'Adaptive Free Router', 'zro/auto', 0, '128K', 'free', 1],
  ['zro-deepseek-v4-flash-0731', 'DeepSeek V4 Flash 0731', 'Zero MoonMath', 'Fast Technical Replies', 'zro/deepseek-v4-flash-0731', 0, '128K', 'free', 1],

  // Token Harbor (all 4 verified live HTTP 200 via allapikeys.json)
  ['thk-deepseek-v4.1-flash-free', 'DeepSeek V4.1 Flash', 'Token Harbor', '1M Fast Free Reasoning', 'thk/deepseek-v4.1-flash:free', 0, '1M', 'free', 1],
  ['thk-mimo-v2.6-flash-free', 'MiMo V2.6 Flash', 'Token Harbor', '1M Fast Free Chat', 'thk/mimo-v2.6-flash:free', 0, '1M', 'free', 1],
  ['thk-mimo-v2.5-free', 'MiMo V2.5', 'Token Harbor', '1M Balanced Free Model', 'thk/mimo-v2.5:free', 0, '1M', 'free', 1],
  ['thk-deepseek-v4-flash-free', 'DeepSeek V4 Flash', 'Token Harbor', '1M Quick Free Route', 'thk/deepseek-v4-flash:free', 0, '1M', 'free', 1],

  // BeatAPI (live catalog verified via allapikeys.json; free tier 1 req/min)
  ['beat-glm-5.3-flash-free', 'GLM 5.3 Flash', 'BeatAPI', 'Free Flash (1 req/min)', 'glm-5.3-flash-free', 0, '128K', 'free', 1],
  ['beat-deepseek-v4.1-flash-free', 'DeepSeek V4.1 Flash', 'BeatAPI', 'Free Reasoning (1 req/min)', 'deepseek-v4.1-flash-free', 0, '128K', 'free', 1],
  ['beat-hy4-flash-free', 'HY4 Flash', 'BeatAPI', 'New Free Flash (1 req/min)', 'hy4-flash-free', 0, '128K', 'free', 1],

  // FLM (keyless live verified HTTP 200)
  ['flm-auto', 'FLM Auto', 'FLM', 'Keyless Live Free Router', 'flm/auto', 0, '128K', 'free', 1],
];

export const GROK_MODELS: ModelOption[] = MODEL_SPECS.map(
  ([id, name, provider, description, geminiModel, vision, contextLength, requiredTier, unlimited]) => ({
    id,
    name,
    provider,
    description,
    geminiModel,
    supportsVision: Boolean(vision),
    contextLength,
    requiredTier,
    ...(unlimited ? { unlimited: true } : {}),
  })
);

export const FREE_MODEL_IDS = new Set(
  GROK_MODELS.filter((m) => m.requiredTier === 'free').map((m) => m.id)
);

export const getModelRequiredTier = (model: ModelOption): 'free' | 'spark' | 'fire' =>
  model.unlimited ? 'free' : model.requiredTier || 'spark';

export function getPreferredDefaultModel(): ModelOption {
  const prefId = UserAccountStore.getPersonalization().defaultModelId;
  const found = prefId ? GROK_MODELS.find((m) => m.id === prefId) : undefined;
  return found && (found.unlimited || UserAccountStore.canUseModel(getModelRequiredTier(found)))
    ? found
    : GROK_MODELS[0];
}

export function getDefaultVisionModel(): ModelOption {
  const prefId = UserAccountStore.getPersonalization().defaultVisionModelId;
  const pref = prefId ? GROK_MODELS.find((m) => m.id === prefId && m.supportsVision) : undefined;
  if (pref && (pref.unlimited || UserAccountStore.canUseModel(getModelRequiredTier(pref)))) return pref;
  return (
    GROK_MODELS.find((m) => m.supportsVision && (m.unlimited || UserAccountStore.canUseModel(getModelRequiredTier(m)))) ||
    GROK_MODELS.find((m) => m.supportsVision) ||
    GROK_MODELS[0]
  );
}

interface GrokModelPickerProps {
  selectedModelId: string;
  onSelectModel: (model: ModelOption) => void;
  onOpenPricing?: (highlightPlan?: 'spark' | 'fire', reason?: string) => void;
  isEmpty?: boolean;
  isDark?: boolean;
  dropdownDirection?: 'down' | 'up';
  variant?: 'header' | 'pill';
}

export const GrokModelPicker: React.FC<GrokModelPickerProps> = ({
  selectedModelId,
  onSelectModel,
  onOpenPricing,
  isDark = true,
  dropdownDirection = 'down',
  variant = 'header',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [, setPlanTick] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const current = GROK_MODELS.find((m) => m.id === selectedModelId) || GROK_MODELS[0];

  useEffect(() => {
    const sync = () => setPlanTick((n) => n + 1);
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('kinich-account-updated', sync);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('kinich-account-updated', sync);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const openUpgrade = (tier: 'spark' | 'fire', modelName: string) => {
    const reason = `${modelName} requires the ${tier === 'spark' ? 'Spark ($3/mo)' : 'Fire ($9/mo Unlimited)'} plan. Upgrade now to unlock it.`;
    if (onOpenPricing) onOpenPricing(tier, reason);
    else window.dispatchEvent(new CustomEvent('kinich-open-pricing', { detail: { highlightPlan: tier, reason } }));
  };

  const triggerCls =
    variant === 'header'
      ? `flex items-center gap-1 h-7 sm:h-8 px-2.5 sm:px-3 rounded-full border transition-all cursor-pointer font-light text-[11px] sm:text-xs select-none ${
          isDark
            ? 'bg-[#141416]/95 hover:bg-white/[0.08] border-white/[0.12] text-white'
            : 'bg-white/95 hover:bg-black/[0.03] border-black/[0.08] text-[#111111] shadow-[0_1px_4px_rgba(0,0,0,0.05)]'
        }`
      : `flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-light transition-colors cursor-pointer ${
          isDark ? 'text-white/85 hover:text-white' : 'text-black/80 hover:text-black'
        }`;

  const posCls =
    dropdownDirection === 'down'
      ? 'top-full left-1/2 -translate-x-1/2 mt-2'
      : 'bottom-full right-0 mb-2';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className={`${triggerCls} max-w-[175px] sm:max-w-[230px]`}
        title={current.name}
      >
        <span className="tracking-[-0.01em] truncate">{current.name}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform duration-150 opacity-65 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          className={`absolute ${posCls} w-[290px] sm:w-[336px] max-w-[calc(100vw-1.5rem)] rounded-[22px] border overflow-hidden z-50 backdrop-blur-2xl backdrop-saturate-150 animate-in fade-in zoom-in-95 duration-150 ${
            isDark
              ? 'bg-[#151517]/94 border-white/[0.1] text-white shadow-[0_20px_50px_rgba(0,0,0,0.78)]'
              : 'bg-white/95 border-black/[0.07] text-[#111111] shadow-[0_16px_42px_rgba(0,0,0,0.12)]'
          }`}
        >
          <div className="max-h-[min(420px,62dvh)] overflow-y-auto ultra-slim-scrollbar p-1.5 pr-1 flex flex-col gap-0.5">
            {GROK_MODELS.map((m) => {
              const isSelected = m.id === current.id;
              const reqTier = getModelRequiredTier(m);
              const isLocked = !m.unlimited && !UserAccountStore.canUseModel(reqTier);
              const showCtx = m.contextLength && m.contextLength !== 'Auto' && !m.description.includes(m.contextLength);
              const subtitle = showCtx ? `${m.description} (${m.contextLength})` : m.description;

              return (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setIsOpen(false);
                    if (isLocked && reqTier !== 'free') {
                      openUpgrade(reqTier, m.name);
                      return;
                    }
                    UserAccountStore.recordModelExplored(m.id);
                    onSelectModel(m);
                  }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-[14px] text-left transition-colors cursor-pointer ${
                      isSelected
                        ? isDark
                          ? 'bg-white/[0.08]'
                          : 'bg-black/[0.045]'
                        : isDark
                        ? 'hover:bg-white/[0.05]'
                        : 'hover:bg-black/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[12px] sm:text-[12.5px] font-light leading-tight tracking-[-0.01em] truncate ${
                            isLocked
                              ? isDark
                                ? 'text-white/60'
                                : 'text-[#111111]/60'
                              : isDark
                              ? 'text-white'
                              : 'text-[#111111]'
                          }`}
                        >
                          {m.name}
                        </span>
                      </div>
                      <div
                        className={`text-[10px] sm:text-[10.5px] leading-snug truncate mt-0.5 ${
                          isDark ? 'text-white/50' : 'text-[#6e6e73]'
                        }`}
                      >
                        {subtitle}
                      </div>
                    </div>
                    {isSelected ? (
                      <Check className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-white/85' : 'text-[#111111]'}`} />
                    ) : isLocked ? (
                      <Lock className={`w-3 h-3 shrink-0 ${isDark ? 'text-white/30' : 'text-black/30'}`} />
                    ) : null}
              </button>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
};
