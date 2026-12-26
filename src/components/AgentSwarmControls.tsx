import React, { useEffect, useState } from 'react';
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
  { id: 'quick', label: 'Quick', hint: '1 / 3' },
  { id: 'balanced', label: 'Balanced', hint: '2 / 8' },
  { id: 'deep', label: 'Deep', hint: '4 / 16' },
  { id: 'max', label: 'Max', hint: '8 / 30' },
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

  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const border = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const activeTab = isDark
    ? 'bg-neutral-100 text-neutral-950 font-medium'
    : 'bg-neutral-900 text-white font-medium';
  const idleTab = isDark
    ? 'text-neutral-400 hover:text-neutral-100'
    : 'text-neutral-500 hover:text-neutral-900';

  const renderToggle = (
    label: string,
    hint: string,
    checked: boolean,
    onToggle: () => void
  ) => (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="text-xs font-medium">{label}</div>
        <div className={`text-xs mt-0.5 ${muted}`}>{hint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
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
    </div>
  );

  return (
    <section className={compact ? 'space-y-5' : 'space-y-6'}>
      <div className="flex items-baseline justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Research Swarm</h3>
          <p className={`text-xs mt-0.5 tabular-nums ${muted}`}>
            {config.agentCount} {config.agentCount === 1 ? 'agent' : 'agents'}, {config.maxSearches} searches, {config.maxFetches} fetches
            {syncing ? ' (saving...)' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => commit(DEFAULT_AGENT_SWARM_CONFIG, 'Swarm controls reset')}
          className={`text-xs underline underline-offset-4 cursor-pointer shrink-0 ${idleTab}`}
        >
          Reset
        </button>
      </div>

      {/* Effort Preset Bar */}
      <div
        role="group"
        aria-label="Agent Effort Preset"
        className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'} border ${border}`}
      >
        {EFFORT_TABS.map((preset) => {
          const active = config.effort === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => applyPreset(preset.id)}
              className={`py-2 px-3 text-xs transition-colors cursor-pointer ${
                active ? activeTab : idleTab
              }`}
            >
              {preset.label} ({preset.hint})
            </button>
          );
        })}
      </div>

      {/* Sliders */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-4' : 'sm:grid-cols-3 gap-6'}`}>
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium">Parallel Agents</span>
            <span className={`text-xs tabular-nums ${muted}`}>{config.agentCount}</span>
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
            <span className="text-xs font-medium">Max Searches</span>
            <span className={`text-xs tabular-nums ${muted}`}>{config.maxSearches}</span>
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
            <span className="text-xs font-medium">Max Page Fetches</span>
            <span className={`text-xs tabular-nums ${muted}`}>{config.maxFetches}</span>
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

      {/* Citation & Recency */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-4' : 'sm:grid-cols-2 gap-6'}`}>
        <div className="space-y-2">
          <span className="block text-xs font-medium">Citation Policy</span>
          <div className={`grid grid-cols-3 border ${border}`}>
            {CITATION_OPTIONS.map((opt) => {
              const active = config.citationStrictness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => commit({ citationStrictness: opt.id })}
                  className={`py-2 text-xs transition-colors cursor-pointer ${
                    active ? activeTab : idleTab
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium">Source Recency</span>
          <select
            value={config.timeWindow}
            onChange={(e) => commit({ timeWindow: e.target.value as ResearchTimeWindow })}
            aria-label="Source Recency Window"
            className={`w-full px-3 py-2 border text-xs outline-none ${
              isDark ? 'bg-[#09090b] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
            }`}
          >
            {TIME_WINDOWS.map((tw) => (
              <option key={tw.id} value={tw.id}>
                {tw.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Coordination Switches */}
      <div className={`divide-y ${isDark ? 'divide-neutral-800' : 'divide-neutral-200'}`}>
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
    </section>
  );
};

export default AgentSwarmControls;
