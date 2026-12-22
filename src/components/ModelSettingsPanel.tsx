import React, { useState, useMemo } from 'react';
import {
  Eye,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { UserAccountStore } from '../lib/userAccountStore';
import {
  DEFAULT_MODEL_TEMPERATURE,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REGULAR_MODEL_PROMPT,
  type ReasoningEffortLevel,
} from '../lib/modelPromptDefaults';
import {
  GROK_MODELS,
  getModelRequiredTier,
  type ModelOption,
} from './GrokModelPicker';
import { AgentSwarmControls } from './AgentSwarmControls';
import { RangeSlider } from './ui/RangeSlider';
import { mapSwarmEffortToReasoning } from '../lib/agentSwarmConfig';
import type { ResponseLength, ResponseStyle, UserPersonalization } from '../types';

interface ModelSettingsPanelProps {
  isDark: boolean;
  selectedModel: ModelOption;
  onSelectModel: (model: ModelOption) => void;
  webSearchDefault: boolean;
  onToggleWebSearchDefault: (enabled: boolean) => void;
  onOpenPricing?: (highlightPlan?: 'spark' | 'fire', reason?: string) => void;
  onSaved?: (message: string) => void;
}

export const ModelSettingsPanel: React.FC<ModelSettingsPanelProps> = ({
  isDark,
  selectedModel,
  webSearchDefault,
  onToggleWebSearchDefault,
  onOpenPricing,
  onSaved,
}) => {
  const [personalization, setPersonalization] = useState<UserPersonalization>(() =>
    UserAccountStore.getPersonalization()
  );
  const [regularPromptDraft, setRegularPromptDraft] = useState<string>(
    () => UserAccountStore.getPersonalization().regularSystemPrompt?.trim() || DEFAULT_REGULAR_MODEL_PROMPT
  );

  const currentPlan = UserAccountStore.getNormalizedPlan();
  const visionModels = useMemo(() => GROK_MODELS.filter((m) => m.supportsVision), []);

  const cardClass = isDark
    ? 'bg-[#121215] border-white/10 text-[#f4f4f5]'
    : 'bg-white border-black/10 text-[#09090b] shadow-xs';
  const inputClass = isDark
    ? 'bg-[#09090b] border-white/12 text-white placeholder-neutral-500 focus:border-[#FC4C01]'
    : 'bg-[#f8f8f9] border-black/12 text-black placeholder-neutral-400 focus:border-[#FC4C01]';
  const mutedText = isDark ? 'text-neutral-400' : 'text-neutral-500';

  const persistUpdate = (patch: Partial<UserPersonalization>, alertMessage?: string) => {
    const next: UserPersonalization = {
      ...personalization,
      ...patch,
    };
    setPersonalization(next);
    UserAccountStore.savePersonalization(next);
    UserAccountStore.syncProfileAndSettingsWithBackend({
      preferences: {
        selectedModelId: next.defaultModelId,
        defaultVisionModelId: next.defaultVisionModelId,
        temperature: next.temperature,
        reasoningEffort: next.reasoningEffort,
        responseStyle: next.responseStyle,
        responseLength: next.responseLength,
        maskProviderIdentity: next.maskProviderIdentity !== false,
        webSearchDefault,
      },
    }).catch(() => {});
    if (alertMessage) onSaved?.(alertMessage);
  };

  const temperatureVal =
    typeof personalization.temperature === 'number'
      ? personalization.temperature
      : DEFAULT_MODEL_TEMPERATURE;
  const reasoningEffortVal: ReasoningEffortLevel =
    personalization.reasoningEffort || DEFAULT_REASONING_EFFORT;
  const maskIdentityVal = personalization.maskProviderIdentity !== false;

  const handleSelectDefaultVisionModel = (modelId: string) => {
    const found = visionModels.find((m) => m.id === modelId);
    if (!found) return;
    const reqTier = getModelRequiredTier(found);
    if (!found.unlimited && !UserAccountStore.canUseModel(reqTier)) {
      onOpenPricing?.(
        reqTier === 'fire' ? 'fire' : 'spark',
        `${found.name} requires the ${reqTier === 'fire' ? 'Fire' : 'Spark'} plan.`
      );
      return;
    }
    persistUpdate({ defaultVisionModelId: found.id }, `Default vision model set to ${found.name}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Model &amp; Swarm Settings</h2>
          <p className={`text-xs sm:text-sm mt-1 ${mutedText}`}>
            Tune reasoning depth, research swarm budgets, temperature, and your system prompt.
          </p>
        </div>
        <div className={`text-xs font-mono tabular-nums ${mutedText}`}>
          Plan: {currentPlan.toUpperCase()} · Active: {selectedModel.name}
        </div>
      </div>

      {/* Section 0: Agent Effort & Research Swarm Controls */}
      <AgentSwarmControls
        isDark={isDark}
        value={personalization.agentSwarm}
        onChange={(nextSwarm) =>
          persistUpdate({
            agentSwarm: nextSwarm,
            reasoningEffort: mapSwarmEffortToReasoning(nextSwarm.effort),
          })
        }
        onSaved={onSaved}
      />

      {/* Section 1: Inference Parameters */}
      <div className={`p-5 rounded-2xl border space-y-5 ${cardClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#FC4C01]" />
            <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Inference &amp; Behavior
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              persistUpdate(
                {
                  temperature: DEFAULT_MODEL_TEMPERATURE,
                  reasoningEffort: DEFAULT_REASONING_EFFORT,
                  responseLength: 'balanced',
                  responseStyle: 'technical',
                },
                'Inference parameters reset to balanced defaults'
              )
            }
            className={`inline-flex items-center gap-1 text-xs font-medium hover:text-[#FC4C01] transition-colors cursor-pointer ${mutedText}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset tuning</span>
          </button>
        </div>

        {/* Temperature */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <div>
              <div className="font-semibold">Temperature (Creativity vs. Precision)</div>
              <div className={`text-[11px] ${mutedText}`}>
                Lower values favor deterministic code &amp; facts; higher values enrich creative prose.
              </div>
            </div>
            <span className="font-mono font-semibold text-sm tabular-nums text-[#FC4C01]">
              {temperatureVal.toFixed(2)}
            </span>
          </div>
          <RangeSlider
            value={temperatureVal}
            min={0}
            max={1.2}
            step={0.05}
            ariaLabel="Model Temperature"
            isDark={isDark}
            accent="brand"
            ticks={['0.0', '0.6', '1.2']}
            onChange={(nextVal) => persistUpdate({ temperature: nextVal })}
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {[
              { label: 'Exact · 0.2', value: 0.2 },
              { label: 'Balanced · 0.5', value: 0.5 },
              { label: 'Expressive · 0.8', value: 0.8 },
              { label: 'Unfiltered · 1.0', value: 1.0 },
            ].map((preset) => {
              const active = Math.abs(temperatureVal - preset.value) < 0.04;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    persistUpdate({ temperature: preset.value }, `Temperature set to ${preset.value.toFixed(2)}`)
                  }
                  className={`flex-1 py-1.5 px-2 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-white text-black border-white font-semibold'
                        : 'bg-black text-white border-black font-semibold'
                      : isDark
                      ? 'border-white/10 text-neutral-400 hover:text-white'
                      : 'border-black/10 text-neutral-600 hover:text-black'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reasoning Depth & Response Length */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-neutral-500/10">
          <div className="space-y-2">
            <label className="block text-xs font-semibold">Reasoning Depth</label>
            <div
              className={`grid grid-cols-3 p-1 rounded-xl border ${
                isDark ? 'bg-[#09090b] border-white/10' : 'bg-neutral-100 border-black/10'
              }`}
            >
              {(
                [
                  { id: 'low', label: 'Fast' },
                  { id: 'medium', label: 'Balanced' },
                  { id: 'high', label: 'Deep' },
                ] as { id: ReasoningEffortLevel; label: string }[]
              ).map((opt) => {
                const active = reasoningEffortVal === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      persistUpdate(
                        { reasoningEffort: opt.id },
                        `Reasoning depth set to ${opt.label}`
                      )
                    }
                    className={`py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-white text-black font-semibold'
                          : 'bg-black text-white font-semibold'
                        : mutedText
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold">Response Length</label>
            <div
              className={`grid grid-cols-3 p-1 rounded-xl border ${
                isDark ? 'bg-[#09090b] border-white/10' : 'bg-neutral-100 border-black/10'
              }`}
            >
              {(
                [
                  { id: 'concise', label: 'Concise' },
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'detailed', label: 'Detailed' },
                ] as { id: ResponseLength; label: string }[]
              ).map((opt) => {
                const active = personalization.responseLength === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      persistUpdate(
                        { responseLength: opt.id },
                        `Response length set to ${opt.label}`
                      )
                    }
                    className={`py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-white text-black font-semibold'
                          : 'bg-black text-white font-semibold'
                        : mutedText
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Tone / Style */}
        <div className="space-y-2 pt-2 border-t border-neutral-500/10">
          <label className="block text-xs font-semibold">Response Tone</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'technical', label: 'Technical' },
                { id: 'professional', label: 'Professional' },
                { id: 'casual', label: 'Conversational' },
                { id: 'creative', label: 'Creative' },
              ] as { id: ResponseStyle; label: string }[]
            ).map((opt) => {
              const active = personalization.responseStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    persistUpdate({ responseStyle: opt.id }, `Response tone set to ${opt.label}`)
                  }
                  className={`py-2 px-3 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'border-[#FC4C01] bg-[#FC4C01]/10 text-[#FC4C01] font-semibold'
                      : isDark
                      ? 'border-white/10 text-neutral-300 hover:border-white/25'
                      : 'border-black/10 text-neutral-700 hover:border-black/25'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Identity & Search Guardrails */}
        <div className="space-y-3 pt-2 border-t border-neutral-500/10">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#FC4C01]" />
                <span>Strict Kinich Identity Lock</span>
              </div>
              <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                Prevents upstream model gateways from leaking third-party vendor names (e.g. Sapiens AI, Mistral, DeepSeek).
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={maskIdentityVal}
              aria-label="Strict Kinich Identity Lock"
              onClick={() =>
                persistUpdate(
                  { maskProviderIdentity: !maskIdentityVal },
                  !maskIdentityVal ? 'Kinich identity lock enabled' : 'Kinich identity lock disabled'
                )
              }
              className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                maskIdentityVal
                  ? isDark
                    ? 'bg-white'
                    : 'bg-black'
                  : isDark
                  ? 'bg-neutral-700'
                  : 'bg-neutral-300'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform ${
                  maskIdentityVal
                    ? isDark
                      ? 'translate-x-5 bg-black'
                      : 'translate-x-5 bg-white'
                    : 'bg-white'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold">Default Web Search Grounding</div>
              <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                Automatically ground regular chat turns with live citations and real-time sources.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={webSearchDefault}
              aria-label="Default Web Search Grounding"
              onClick={() => onToggleWebSearchDefault(!webSearchDefault)}
              className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                webSearchDefault
                  ? isDark
                    ? 'bg-white'
                    : 'bg-black'
                  : isDark
                  ? 'bg-neutral-700'
                  : 'bg-neutral-300'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform ${
                  webSearchDefault
                    ? isDark
                      ? 'translate-x-5 bg-black'
                      : 'translate-x-5 bg-white'
                    : 'bg-white'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Section 2: System Prompt */}
      <div className={`p-5 rounded-2xl border flex flex-col justify-between gap-3 ${cardClass}`}>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                System Prompt
              </div>
              <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                Applies across reasoning, coding, search, vision, and study models.
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setRegularPromptDraft(DEFAULT_REGULAR_MODEL_PROMPT);
                persistUpdate({ regularSystemPrompt: '' }, 'System prompt reset to Kinich default');
              }}
              className={`inline-flex items-center gap-1 text-[11px] font-medium hover:text-[#FC4C01] cursor-pointer ${mutedText}`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Default</span>
            </button>
          </div>
          <textarea
            rows={5}
            value={regularPromptDraft}
            onChange={(e) => setRegularPromptDraft(e.target.value)}
            aria-label="System Prompt"
            className={`w-full p-3 rounded-xl border text-xs leading-relaxed outline-none resize-y ${inputClass}`}
          />
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
            {regularPromptDraft.length} chars
          </span>
          <button
            type="button"
            onClick={() =>
              persistUpdate(
                {
                  regularSystemPrompt:
                    regularPromptDraft.trim() === DEFAULT_REGULAR_MODEL_PROMPT
                      ? ''
                      : regularPromptDraft.trim(),
                },
                'System prompt saved'
              )
            }
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDark
                ? 'bg-white text-black hover:bg-neutral-200'
                : 'bg-black text-white hover:bg-neutral-800'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Prompt</span>
          </button>
        </div>
      </div>

      {/* Section 3: Default Vision & Chat Models */}
      <div className={`p-5 rounded-2xl border space-y-4 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-[#FC4C01]" />
            <div>
              <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                Default Vision Routing Model
              </div>
              <div className={`text-[11px] ${mutedText}`}>
                Used automatically when you attach screenshots or diagrams while a text-only model is active.
              </div>
            </div>
          </div>
          <select
            value={personalization.defaultVisionModelId || 'zro-deepseek-v4.1-flash'}
            onChange={(e) => handleSelectDefaultVisionModel(e.target.value)}
            aria-label="Default Vision Model"
            className={`px-3 py-2 rounded-xl border text-xs font-medium outline-none cursor-pointer ${inputClass}`}
          >
            {visionModels.map((vm) => {
              const tier = getModelRequiredTier(vm);
              const unlocked = UserAccountStore.canUseModel(tier);
              return (
                <option key={vm.id} value={vm.id}>
                  {vm.name} ({vm.contextLength || '1M'} · {tier.toUpperCase()})
                  {!unlocked ? ' — Upgrade required' : ''}
                </option>
              );
            })}
          </select>
        </div>
      </div>
    </div>
  );
};
