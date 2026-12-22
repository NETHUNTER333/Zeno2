import React, { useEffect, useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import {
  AGENT_SWARM_PRESETS,
  DEFAULT_AGENT_SWARM_CONFIG,
  normalizeAgentSwarmConfig,
  type AgentEffortPreset,
  type AgentSwarmConfig,
  type CitationStrictness,
  type ResearchTimeWindow,
} from '../lib/agentSwarmConfig';
import { apiFetch } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { RangeSlider } from './ui/RangeSlider';

interface AgentSwarmControlsProps {
  isDark: boolean;
  compact?: boolean;
  value?: AgentSwarmConfig;
  onChange?: (next: AgentSwarmConfig) => void;
  onSaved?: (message: string) => void;
}

const EFFORT_TABS: Array<{ id: AgentEffortPreset; label: string; hint: string }> = [
  { id: 'quick', label: 'Quick', hint: '1 · 3' },
  { id: 'balanced', label: 'Balanced', hint: '2 · 8' },
  { id: 'deep', label: 'Deep', hint: '4 · 16' },
  { id: 'max', label: 'Max Swarm', hint: '8 · 30' },
];

const CITATION_OPTIONS: Array<{ id: CitationStrictness; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'strict', label: 'Strict' },
  { id: 'academic', label: 'Academic' },
];

const TIME_WINDOWS: Array<{ id: ResearchTimeWindow; label: string }> = [
  { id: 'any', label: 'Any time' },
  { id: 'day', label: 'Past 24h' },
  { id: 'week', label: 'Past week' },
  { id: 'month', label: 'Past month' },
  { id: 'year', label: 'Past year' },
];

export const AgentSwarmControls: React.FC<AgentSwarmControlsProps> = ({
  isDark,
  compact = false,
  value,
  onChange,
  onSaved,
}) => {
  const [internal, setInternal] = useState<AgentSwarmConfig>(() =>
    normalizeAgentSwarmConfig(value)
  );
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (value) {
      setInternal(normalizeAgentSwarmConfig(value));
    }
  }, [value]);

  useEffect(() => {
    if (value) return;
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/agent/swarm-config', { headers });
        const json = await res.json();
        if (active && res.ok && json?.ok && json?.config) {
          setInternal(normalizeAgentSwarmConfig(json.config));
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [value]);

  const config = value ? normalizeAgentSwarmConfig(value) : internal;

  const commit = (patch: Partial<AgentSwarmConfig>, notice?: string) => {
    const next = normalizeAgentSwarmConfig({ ...config, ...patch });
    if (!value) setInternal(next);
    onChange?.(next);
    setSyncing(true);
    (async () => {
      try {
        const headers = await getAuthHeaders();
        await apiFetch('/api/agent/swarm-config', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: next }),
        });
        if (notice) onSaved?.(notice);
      } catch {} finally {
        setSyncing(false);
      }
    })();
  };

  const applyPreset = (effort: AgentEffortPreset) => {
    commit({ effort, ...AGENT_SWARM_PRESETS[effort] }, `Swarm preset set to ${effort}`);
  };

  const surface = isDark
    ? 'bg-[#0E0E10] border-white/[0.08] text-neutral-100'
    : 'bg-white border-black/[0.08] text-neutral-950';
  const track = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.04]';
  const activeTab = isDark
    ? 'bg-[#1F1F24] text-white'
    : 'bg-white text-neutral-950 shadow-[0_1px_2px_rgba(0,0,0,0.08)]';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const subtleText = isDark ? 'text-neutral-500' : 'text-neutral-400';
  const divider = isDark ? 'border-white/[0.07]' : 'border-black/[0.07]';
  const selectTone = isDark
    ? 'bg-white/[0.04] text-neutral-100 border-transparent hover:bg-white/[0.07] focus:border-white/25'
    : 'bg-black/[0.04] text-neutral-950 border-transparent hover:bg-black/[0.06] focus:border-black/25';

  const renderToggle = (
    label: string,
    hint: string,
    checked: boolean,
    onToggle: () => void
  ) => (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="text-[13px] font-medium leading-snug">{label}</div>
        <div className={`text-xs mt-0.5 leading-relaxed ${muted}`}>{hint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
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
    </div>
  );

  return (
    <div
      className={
        compact
          ? 'space-y-5'
          : `p-6 sm:p-7 rounded-2xl border space-y-6 ${surface}`
      }
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-[-0.015em]">
            Agent Effort &amp; Research Swarm
          </h3>
          <p className={`text-xs mt-1 tabular-nums ${muted}`}>
            {config.agentCount} {config.agentCount === 1 ? 'agent' : 'agents'} · {config.maxSearches} searches · {config.maxFetches} fetches
            {syncing ? ' · Saving…' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => commit(DEFAULT_AGENT_SWARM_CONFIG, 'Swarm controls reset')}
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

      {/* Effort Preset Segmented Bar */}
      <div
        role="group"
        aria-label="Agent Effort Preset"
        className={`grid ${
          compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
        } gap-1 p-1 rounded-xl ${track}`}
      >
        {EFFORT_TABS.map((preset) => {
          const active = config.effort === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => applyPreset(preset.id)}
              className={`py-2.5 px-3 rounded-lg text-center transition-all duration-150 cursor-pointer min-w-0 ${
                active
                  ? activeTab
                  : `${muted} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
              }`}
            >
              <div className="text-xs font-medium whitespace-nowrap truncate">
                {preset.label}
              </div>
              <div
                className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                  active ? (isDark ? 'text-neutral-400' : 'text-neutral-500') : subtleText
                }`}
              >
                {preset.hint}
              </div>
            </button>
          );
        })}
      </div>

      {/* Precision Budget Sliders */}
      <div
        className={`grid grid-cols-1 ${
          compact ? 'gap-4' : 'sm:grid-cols-3 gap-7'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">Parallel Agents</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums">
              {config.agentCount}
            </span>
          </div>
          <RangeSlider
            value={config.agentCount}
            min={1}
            max={8}
            step={1}
            ariaLabel="Parallel Agents"
            isDark={isDark}
            ticks={[1, 4, 8]}
            onChange={(nextVal) => commit({ agentCount: nextVal })}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">Max Searches</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums">
              {config.maxSearches}
            </span>
          </div>
          <RangeSlider
            value={config.maxSearches}
            min={1}
            max={30}
            step={1}
            ariaLabel="Max Searches"
            isDark={isDark}
            ticks={[1, 15, 30]}
            onChange={(nextVal) => commit({ maxSearches: nextVal })}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">Max Page Fetches</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums">
              {config.maxFetches}
            </span>
          </div>
          <RangeSlider
            value={config.maxFetches}
            min={0}
            max={40}
            step={2}
            ariaLabel="Max Page Fetches"
            isDark={isDark}
            ticks={[0, 20, 40]}
            onChange={(nextVal) => commit({ maxFetches: nextVal })}
          />
        </div>
      </div>

      {/* Citation Strictness & Recency Window */}
      <div
        className={`grid grid-cols-1 ${
          compact ? 'gap-4' : 'sm:grid-cols-2 gap-6'
        } pt-5 border-t ${divider}`}
      >
        <div className="space-y-2">
          <span className="block text-[13px] font-medium">Citation Policy</span>
          <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${track}`}>
            {CITATION_OPTIONS.map((opt) => {
              const active = config.citationStrictness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => commit({ citationStrictness: opt.id })}
                  className={`h-8 px-2 rounded-lg text-xs font-medium whitespace-nowrap truncate cursor-pointer transition-all duration-150 ${
                    active
                      ? activeTab
                      : `${muted} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-900'}`
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-2">
          <span className="block text-[13px] font-medium">Source Recency</span>
          <div className="relative">
            <select
              value={config.timeWindow}
              onChange={(e) => commit({ timeWindow: e.target.value as ResearchTimeWindow })}
              aria-label="Source Recency Window"
              className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-xs font-medium outline-none appearance-none cursor-pointer transition-colors ${selectTone}`}
            >
              {TIME_WINDOWS.map((tw) => (
                <option key={tw.id} value={tw.id}>
                  {tw.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${muted}`}
            />
          </div>
        </label>
      </div>

      {/* Coordination Switches */}
      <div
        className={`divide-y pt-5 border-t ${divider} ${
          isDark ? 'divide-white/[0.07]' : 'divide-black/[0.07]'
        }`}
      >
        {renderToggle(
          'Parallel Swarm Fan-Out',
          'Split complex questions into independent sub-tasks across active agents.',
          config.parallelSwarm,
          () => commit({ parallelSwarm: !config.parallelSwarm })
        )}
        {renderToggle(
          'Cross-Source Verification',
          'Verify numbers, dates, and claims against at least two sources.',
          config.autoCrossVerify,
          () => commit({ autoCrossVerify: !config.autoCrossVerify })
        )}
        {renderToggle(
          'Domain Diversity',
          'Prioritize primary documentation and independent publishers.',
          config.sourceDiversity,
          () => commit({ sourceDiversity: !config.sourceDiversity })
        )}
      </div>
    </div>
  );
};

export default AgentSwarmControls;
