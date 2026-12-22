import React, { useState, useMemo } from 'react';
import {
  ChevronDown,
  RotateCcw,
  Save,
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

  const surfaceClass = isDark
    ? 'bg-[#0E0E10] border-white/[0.08] text-neutral-100'
    : 'bg-white border-black/[0.08] text-neutral-950';
  const trackClass = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.04]';
  const activeSegClass = isDark
    ? 'bg-[#1F1F24] text-white'
    : 'bg-white text-neutral-950 shadow-[0_1px_2px_rgba(0,0,0,0.08)]';
  const fieldClass = isDark
    ? 'bg-white/[0.04] border-white/[0.08] text-neutral-100 placeholder-neutral-500 focus:border-white/30'
    : 'bg-black/[0.03] border-black/[0.08] text-neutral-950 placeholder-neutral-400 focus:border-black/30';
  const mutedText = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const dividerClass = isDark ? 'border-white/[0.07]' : 'border-black/[0.07]';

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

  const renderSwitch = (checked: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
        isDark ? 'focus-visible:outline-white/40' : 'focus-visible:outline-black/40'
      } ${
        checked
          ? isDark
            ? 'bg-white'
            : 'bg-neutral-950'
          : isDark
          ? 'bg-white/[0.14]'
          : 'bg-black/[0.14]'
      }`}
    >
      <span
        className={`pointer-events-none block h-4 w-4 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          checked
            ? isDark
              ? 'translate-x-[21px] bg-neutral-950'
              : 'translate-x-[21px] bg-white'
            : isDark
            ? 'translate-x-[3px] bg-neutral-400'
            : 'translate-x-[3px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.18)]'
        }`}
      />
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em]">
            Model &amp; Swarm Settings
          </h2>
          <p className={`text-xs sm:text-sm mt-1 ${mutedText}`}>
            Tune research swarm budgets, reasoning depth, temperature, and your system prompt.
          </p>
        </div>
        <div className={`text-xs tabular-nums ${mutedText}`}>
          {currentPlan.charAt(0).toUpperCase() + currentPlan.slice(1)} · {selectedModel.name}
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
      <div className={`p-6 sm:p-7 rounded-2xl border space-y-6 ${surfaceClass}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold tracking-[-0.015em]">
              Inference &amp; Behavior
            </h3>
            <p className={`text-xs mt-1 ${mutedText}`}>
              Control response creativity, reasoning depth, and default grounding behavior.
            </p>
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
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isDark
                ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                : 'text-neutral-500 hover:text-neutral-950 hover:bg-black/[0.05]'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>

        {/* Temperature */}
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium">Temperature</div>
              <div className={`text-xs mt-0.5 ${mutedText}`}>
                Lower values favor deterministic output; higher values broaden phrasing.
              </div>
            </div>
            <span className="font-mono text-sm font-semibold tabular-nums">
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
            ticks={['0.0', '0.6', '1.2']}
            onChange={(nextVal) => persistUpdate({ temperature: nextVal })}
          />
          <div className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl ${trackClass}`}>
            {[
              { label: 'Exact', meta: '0.2', value: 0.2 },
              { label: 'Balanced', meta: '0.5', value: 0.5 },
              { label: 'Expressive', meta: '0.8', value: 0.8 },
              { label: 'Unfiltered', meta: '1.0', value: 1.0 },
            ].map((preset) => {
              const active = Math.abs(temperatureVal - preset.value) < 0.04;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    persistUpdate(
                      { temperature: preset.value },
                      `Temperature set to ${preset.value.toFixed(2)}`
                    )
                  }
                  className={`py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer flex items-center justify-center gap-1.5 ${
                    active
                      ? activeSegClass
                      : `${mutedText} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
                  }`}
                >
                  <span>{preset.label}</span>
                  <span className="font-mono text-[10px] opacity-60 tabular-nums">
                    {preset.meta}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Reasoning Depth & Response Length */}
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 border-t ${dividerClass}`}>
          <div className="space-y-2">
            <span className="block text-[13px] font-medium">Reasoning Depth</span>
            <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${trackClass}`}>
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
                    aria-pressed={active}
                    onClick={() =>
                      persistUpdate(
                        { reasoningEffort: opt.id },
                        `Reasoning depth set to ${opt.label}`
                      )
                    }
                    className={`h-8 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                      active
                        ? activeSegClass
                        : `${mutedText} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-[13px] font-medium">Response Length</span>
            <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${trackClass}`}>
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
                    aria-pressed={active}
                    onClick={() =>
                      persistUpdate(
                        { responseLength: opt.id },
                        `Response length set to ${opt.label}`
                      )
                    }
                    className={`h-8 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                      active
                        ? activeSegClass
                        : `${mutedText} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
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
        <div className={`space-y-2 pt-5 border-t ${dividerClass}`}>
          <span className="block text-[13px] font-medium">Response Tone</span>
          <div className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl ${trackClass}`}>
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
                  aria-pressed={active}
                  onClick={() =>
                    persistUpdate({ responseStyle: opt.id }, `Response tone set to ${opt.label}`)
                  }
                  className={`h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                    active
                      ? activeSegClass
                      : `${mutedText} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Identity & Search Guardrails */}
        <div
          className={`divide-y pt-5 border-t ${dividerClass} ${
            isDark ? 'divide-white/[0.07]' : 'divide-black/[0.07]'
          }`}
        >
          <div className="flex items-center justify-between gap-4 pb-3">
            <div>
              <div className="text-[13px] font-medium">Strict Kinich Identity Lock</div>
              <div className={`text-xs mt-0.5 ${mutedText}`}>
                Prevents upstream gateways from exposing third-party model vendor names.
              </div>
            </div>
            {renderSwitch(maskIdentityVal, 'Strict Kinich Identity Lock', () =>
              persistUpdate(
                { maskProviderIdentity: !maskIdentityVal },
                !maskIdentityVal ? 'Kinich identity lock enabled' : 'Kinich identity lock disabled'
              )
            )}
          </div>

          <div className="flex items-center justify-between gap-4 pt-3">
            <div>
              <div className="text-[13px] font-medium">Default Web Search Grounding</div>
              <div className={`text-xs mt-0.5 ${mutedText}`}>
                Automatically ground regular chat turns with live citations and sources.
              </div>
            </div>
            {renderSwitch(webSearchDefault, 'Default Web Search Grounding', () =>
              onToggleWebSearchDefault(!webSearchDefault)
            )}
          </div>
        </div>
      </div>

      {/* Section 2: System Prompt */}
      <div className={`p-6 sm:p-7 rounded-2xl border space-y-4 ${surfaceClass}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold tracking-[-0.015em]">System Prompt</h3>
            <p className={`text-xs mt-1 ${mutedText}`}>
              Applies across reasoning, coding, search, vision, and study models.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRegularPromptDraft(DEFAULT_REGULAR_MODEL_PROMPT);
              persistUpdate({ regularSystemPrompt: '' }, 'System prompt reset to Kinich default');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              isDark
                ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                : 'text-neutral-500 hover:text-neutral-950 hover:bg-black/[0.05]'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Default</span>
          </button>
        </div>
        <textarea
          rows={5}
          value={regularPromptDraft}
          onChange={(e) => setRegularPromptDraft(e.target.value)}
          aria-label="System Prompt"
          className={`w-full p-3.5 rounded-xl border text-xs leading-relaxed outline-none resize-y transition-colors ${fieldClass}`}
        />
        <div className="flex items-center justify-between pt-0.5">
          <span className={`text-xs font-mono tabular-nums ${mutedText}`}>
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
            className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDark
                ? 'bg-white text-black hover:bg-neutral-200'
                : 'bg-neutral-950 text-white hover:bg-neutral-800'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Prompt</span>
          </button>
        </div>
      </div>

      {/* Section 3: Default Vision Model */}
      <div className={`p-6 sm:p-7 rounded-2xl border ${surfaceClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold tracking-[-0.015em]">
              Default Vision Routing
            </h3>
            <p className={`text-xs mt-1 ${mutedText}`}>
              Used when attaching images or diagrams while a text-only model is active.
            </p>
          </div>
          <div className="relative min-w-[220px]">
            <select
              value={personalization.defaultVisionModelId || 'zro-deepseek-v4.1-flash'}
              onChange={(e) => handleSelectDefaultVisionModel(e.target.value)}
              aria-label="Default Vision Model"
              className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-xs font-medium outline-none appearance-none cursor-pointer transition-colors ${fieldClass}`}
            >
              {visionModels.map((vm) => {
                const tier = getModelRequiredTier(vm);
                const unlocked = UserAccountStore.canUseModel(tier);
                return (
                  <option key={vm.id} value={vm.id}>
                    {vm.name} ({vm.contextLength || '1M'})
                    {!unlocked ? ' — Upgrade required' : ''}
                  </option>
                );
              })}
            </select>
            <ChevronDown
              className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${mutedText}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
