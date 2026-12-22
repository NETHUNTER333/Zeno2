import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Lock } from 'lucide-react';
import { UserAccountStore } from '../lib/userAccountStore';

export interface ModelOption {
  id: string;
  name: string;
  description: string;
  geminiModel: string;
  supportsVision: boolean;
  contextLength?: string;
  requiredTier?: 'free' | 'spark' | 'fire';
  unlimited?: boolean;
}

// Ponytail compact model table: [id, name, description, geminiModel, vision(1|0), ctx, tier('free'|'spark'|'fire'), unlimited?]
type ModelTuple = [string, string, string, string, 0 | 1, string, 'free' | 'spark' | 'fire', 1?];

// Verified active & live free model catalog (default model names, no provider/company names in UI labels)
// Tuple: [id, displayName, description, backendModelId, vision(1|0), ctx, tier('free'|'spark'|'fire'), unlimited?]
const MODEL_SPECS: ModelTuple[] = [
  ['kinich-omni', 'Gemini 4 Hydrogen', 'Fast Multimodal · Unlimited', 'gemini-4-hydrogen', 1, '1M', 'free', 1],
  ['kinich-swift', 'Gemini 3.1 Flash Lite', 'Low-Latency Everyday Chat', 'gemini-3.1-flash-lite', 1, '1M', 'free', 1],
  ['kinich-vision-1m', 'Nemotron 3.5 Super VL', 'Multimodal Image & Video', 'nvidia/nemotron-3.5-super-vl:free', 1, '1M', 'free'],
  ['kinich-core-1m', 'GLM 5.3', 'Long-Context Reasoning', 'z-ai/glm-5.3:free', 0, '1M', 'free'],
  ['kinich-reasoner-550b', 'Nemotron 3 Ultra 550B', 'Deep Analytical Synthesis', 'nvidia/nemotron-3-ultra-550b-a55b:free', 0, '1M', 'free'],
  ['kinich-intellect-1m', 'Intellect 4', 'Research & Logic Engine', 'prime-intellect/intellect-4:free', 0, '1M', 'free'],
  ['kinich-lightning', 'Nemotron 3.5 Lightning', 'High-Throughput Reasoning', 'nvidia/nemotron-3.5-lightning:free', 0, '1M', 'free'],
  ['kinich-omni-30b', 'Nemotron 3 Nano Omni 30B', 'Text, Image, Audio & Video', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 1, '256K', 'free'],
  ['kinich-multimodal-31b', 'Gemma 4 31B', 'Vision & Video Understanding', 'google/gemma-4-31b-it:free', 1, '262K', 'free'],
  ['kinich-compact-26b', 'Gemma 4 26B', 'Compact Multimodal MoE', 'google/gemma-4-26b-a4b-it:free', 1, '262K', 'free'],
  ['kinich-logic-11', 'Flint v1.1', 'Structured Code & Math', 'recursive/flint-v1.1:free', 0, '262K', 'free'],
  ['kinich-toolcall', 'Toolcall 1M', 'Agentic Tool Execution', 'scaledown/toolcall:free', 0, '1M', 'free'],
  ['kinich-toolcall-fast', 'Toolcall Fast', 'Rapid Function Calling', 'scaledown/toolcall-fast:free', 0, '100K', 'free'],
  ['kinich-edge', 'LFM 3 1.7B', 'Ultra-Light Fast Reply', 'liquid/lfm-3-1.7b:free', 0, '262K', 'free'],
  ['kinich-auto-free', 'Auto Router', 'Adaptive Free Router', 'openrouter/free', 1, '200K', 'free'],
];

export const GROK_MODELS: ModelOption[] = MODEL_SPECS.map(
  ([id, name, description, geminiModel, vision, contextLength, requiredTier, unlimited]) => ({
    id,
    name,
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
        className={`${triggerCls} max-w-[155px] sm:max-w-[205px]`}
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
          className={`absolute ${posCls} w-[268px] sm:w-[304px] max-w-[calc(100vw-1.5rem)] rounded-[22px] border overflow-hidden z-50 backdrop-blur-2xl backdrop-saturate-150 animate-in fade-in zoom-in-95 duration-150 ${
            isDark
              ? 'bg-[#151517]/94 border-white/[0.1] text-white shadow-[0_20px_50px_rgba(0,0,0,0.78)]'
              : 'bg-white/95 border-black/[0.07] text-[#111111] shadow-[0_16px_42px_rgba(0,0,0,0.12)]'
          }`}
        >
          <div className="max-h-[min(440px,66dvh)] overflow-y-auto ultra-slim-scrollbar p-1.5 pr-1 flex flex-col gap-0.5">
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
                    <div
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
