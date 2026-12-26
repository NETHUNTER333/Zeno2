import React, { useState, useMemo } from 'react';
import { UserAccountStore } from '../lib/userAccountStore';
import {
  DEFAULT_MODEL_TEMPERATURE,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REGULAR_MODEL_PROMPT,
  type ReasoningEffortLevel,
} from '../lib/modelPromptDefaults';
import {
  GROK_MODELS,
  getDefaultVisionModel,
  getModelRequiredTier,
  type ModelOption,
} from './GrokModelPicker';
import { AgentSwarmControls } from './AgentSwarmControls';
import { RangeSlider } from './ui/RangeSlider';
import { mapSwarmEffortToReasoning } from '../lib/agentSwarmConfig';
import type { ResponseLength, ResponseStyle, UserPersonalization } from '../types';

const LEGACY_DEFAULT_PROMPT_PREFIX = 'You are Kinich, a sharp, natural, and reliable AI assistant.';

function resolveDisplayedSystemPrompt(saved?: string): string {
  const trimmed = (saved || '').trim();
  if (!trimmed || trimmed.startsWith(LEGACY_DEFAULT_PROMPT_PREFIX)) {
    return DEFAULT_REGULAR_MODEL_PROMPT;
  }
  return trimmed;
}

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
  const [regularPromptDraft, setRegularPromptDraft] = useState<string>(() =>
    resolveDisplayedSystemPrompt(UserAccountStore.getPersonalization().regularSystemPrompt)
  );

  const currentPlan = UserAccountStore.getNormalizedPlan();
  const visionModels = useMemo(() => GROK_MODELS.filter((m) => m.supportsVision), []);

  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const border = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const inputCls = isDark
    ? 'bg-transparent border-neutral-800 text-neutral-100 placeholder-neutral-500 focus:border-neutral-500'
    : 'bg-transparent border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:border-neutral-700';
  const activeSeg = isDark
    ? 'bg-neutral-100 text-neutral-950 font-medium'
    : 'bg-neutral-900 text-white font-medium';
  const idleSeg = isDark
    ? 'text-neutral-400 hover:text-neutral-100'
    : 'text-neutral-500 hover:text-neutral-900';
  const primaryBtn = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-neutral-300'
    : 'bg-neutral-900 text-white hover:bg-neutral-700';
  const textBtn = isDark
    ? 'text-neutral-400 hover:text-neutral-100'
    : 'text-neutral-500 hover:text-neutral-900';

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
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
        checked
          ? isDark
            ? 'bg-neutral-100 border-neutral-100'
            : 'bg-neutral-900 border-neutral-900'
          : isDark
          ? 'bg-transparent border-neutral-700'
          : 'bg-transparent border-neutral-300'
      }`}
    >
      <span
        className={`pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform ${
          checked
            ? isDark
              ? 'translate-x-[18px] bg-neutral-950'
              : 'translate-x-[18px] bg-white'
            : isDark
            ? 'translate-x-[2px] bg-neutral-500'
            : 'translate-x-[2px] bg-neutral-400'
        }`}
      />
    </button>
  );

  return (
    <div className="space-y-8">
      <div className={`pb-4 border-b ${border} flex flex-wrap items-baseline justify-between gap-2`}>
        <div>
          <h2 className="text-lg font-medium">Models</h2>
          <p className={`text-xs mt-1 ${muted}`}>
            Research swarm limits, inference parameters, and system prompt.
          </p>
        </div>
        <div className={`text-xs ${muted}`}>
          {currentPlan.charAt(0).toUpperCase() + currentPlan.slice(1)} / {selectedModel.name}
        </div>
      </div>

      {/* Agent Effort & Research Swarm */}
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

      {/* Inference Parameters */}
      <section className={`pt-6 border-t ${border} space-y-6`}>
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium">Inference</h3>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Creativity, reasoning depth, length, and tone.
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
                'Inference parameters reset'
              )
            }
            className={`text-xs underline underline-offset-4 cursor-pointer shrink-0 ${textBtn}`}
          >
            Reset
          </button>
        </div>

        {/* Temperature */}
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-xs font-medium">Temperature</span>
            <span className={`text-xs tabular-nums ${muted}`}>{temperatureVal.toFixed(2)}</span>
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
          <div className={`grid grid-cols-2 sm:grid-cols-4 border ${border}`}>
            {[
              { label: 'Exact 0.2', value: 0.2 },
              { label: 'Balanced 0.5', value: 0.5 },
              { label: 'Expressive 0.8', value: 0.8 },
              { label: 'Unfiltered 1.0', value: 1.0 },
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
                  className={`py-2 px-2 text-xs transition-colors cursor-pointer ${
                    active ? activeSeg : idleSeg
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reasoning Depth & Response Length */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <span className="block text-xs font-medium">Reasoning Depth</span>
            <div className={`grid grid-cols-3 border ${border}`}>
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
                    className={`py-2 text-xs transition-colors cursor-pointer ${
                      active ? activeSeg : idleSeg
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium">Response Length</span>
            <div className={`grid grid-cols-3 border ${border}`}>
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
                    className={`py-2 text-xs transition-colors cursor-pointer ${
                      active ? activeSeg : idleSeg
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
        <div className="space-y-2">
          <span className="block text-xs font-medium">Response Tone</span>
          <div className={`grid grid-cols-2 sm:grid-cols-4 border ${border}`}>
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
                  className={`py-2 px-2 text-xs transition-colors cursor-pointer ${
                    active ? activeSeg : idleSeg
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Guardrails */}
        <div className={`divide-y ${isDark ? 'divide-neutral-800' : 'divide-neutral-200'}`}>
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <div className="text-xs font-medium">Strict Kinich Identity Lock</div>
              <div className={`text-xs mt-0.5 ${muted}`}>
                Prevents upstream gateways from exposing third-party model vendor names.
              </div>
            </div>
            {renderSwitch(maskIdentityVal, 'Strict Kinich Identity Lock', () =>
              persistUpdate(
                { maskProviderIdentity: !maskIdentityVal },
                !maskIdentityVal ? 'Identity lock enabled' : 'Identity lock disabled'
              )
            )}
          </div>

          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <div className="text-xs font-medium">Default Web Search Grounding</div>
              <div className={`text-xs mt-0.5 ${muted}`}>
                Ground regular chat turns with live citations and sources.
              </div>
            </div>
            {renderSwitch(webSearchDefault, 'Default Web Search Grounding', () =>
              onToggleWebSearchDefault(!webSearchDefault)
            )}
          </div>
        </div>
      </section>

      {/* System Prompt */}
      <section className={`pt-6 border-t ${border} space-y-3`}>
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium">System Prompt</h3>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Applies to every model: reasoning, coding, search, vision, and study.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRegularPromptDraft(DEFAULT_REGULAR_MODEL_PROMPT);
              persistUpdate({ regularSystemPrompt: '' }, 'System prompt reset to default');
            }}
            className={`text-xs underline underline-offset-4 cursor-pointer shrink-0 ${textBtn}`}
          >
            Default
          </button>
        </div>
        <textarea
          rows={10}
          value={regularPromptDraft}
          onChange={(e) => setRegularPromptDraft(e.target.value)}
          aria-label="System Prompt"
          className={`w-full p-3 border text-xs leading-relaxed outline-none resize-y transition-colors ${inputCls}`}
        />
        <div className="flex items-center justify-between pt-1">
          <span className={`text-xs tabular-nums ${muted}`}>
            {regularPromptDraft.length} characters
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
            className={`px-4 py-2 text-xs font-medium cursor-pointer transition-colors ${primaryBtn}`}
          >
            Save Prompt
          </button>
        </div>
      </section>

      {/* Default Vision Model */}
      <section className={`pt-6 border-t ${border} flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <h3 className="text-sm font-medium">Default Vision Model</h3>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Used when attaching images while a text-only model is active.
          </p>
        </div>
        <select
          value={personalization.defaultVisionModelId || getDefaultVisionModel().id}
          onChange={(e) => handleSelectDefaultVisionModel(e.target.value)}
          aria-label="Default Vision Model"
          className={`px-3 py-2 border text-xs outline-none min-w-[220px] w-full sm:w-auto ${
            isDark ? 'bg-[#09090b] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
          }`}
        >
          {visionModels.map((vm) => {
            const tier = getModelRequiredTier(vm);
            const unlocked = UserAccountStore.canUseModel(tier);
            return (
              <option key={vm.id} value={vm.id}>
                {vm.name} ({vm.contextLength || '1M'}{!unlocked ? ' - upgrade required' : ''})
              </option>
            );
          })}
        </select>
      </section>
    </div>
  );
};
