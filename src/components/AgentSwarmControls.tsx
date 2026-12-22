import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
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

interface AgentSwarmControlsProps {
  isDark: boolean;
  compact?: boolean;
  value?: AgentSwarmConfig;
  onChange?: (next: AgentSwarmConfig) => void;
  onSaved?: (message: string) => void;
}

const EFFORT_TABS: Array<{ id: AgentEffortPreset; label: string; hint: string }> = [
  { id: 'quick', label: 'Quick', hint: '1 agent · 3 searches' },
  { id: 'balanced', label: 'Balanced', hint: '2 agents · 8 searches' },
  { id: 'deep', label: 'Deep', hint: '4 agents · 16 searches' },
  { id: 'max', label: 'Max Swarm', hint: '8 agents · 30 searches' },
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

  // Hydrate server-stored swarm config once if uncontrolled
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
    ? 'bg-[#121215] border-white/10 text-[#f4f4f5]'
    : 'bg-white border-neutral-200 text-neutral-950';
  const track = isDark
    ? 'bg-[#09090b] border-white/10'
    : 'bg-neutral-100 border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const divider = isDark ? 'border-white/[0.08]' : 'border-neutral-200';
  const activeTab = isDark
    ? 'bg-neutral-800 text-white shadow-xs'
    : 'bg-white text-neutral-950 shadow-xs';
  const inputBg = isDark
    ? 'bg-[#09090b] border-white/[0.12] text-white'
    : 'bg-white border-neutral-300 text-neutral-950';

  const renderToggle = (
    label: string,
    hint: string,
    checked: boolean,
    onToggle: () => void
  ) => (
    <div className="flex items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <div className="text-xs font-medium">{label}</div>
        <div className={`text-[11px] mt-0.5 ${muted}`}>{hint}</div>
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
              ? 'bg-white border-white'
              : 'bg-neutral-950 border-neutral-950'
            : isDark
            ? 'bg-white/[0.08] border-white/[0.16]'
            : 'bg-neutral-200 border-neutral-300'
        }`}
      >
        <span
          className={`pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform ${
            checked
              ? isDark
                ? 'translate-x-[18px] bg-neutral-950'
                : 'translate-x-[18px] bg-white'
              : isDark
              ? 'translate-x-[2px] bg-neutral-400'
              : 'translate-x-[2px] bg-white shadow-xs'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className={`${compact ? 'space-y-4' : `p-5 rounded-2xl border space-y-5 ${surface}`}`}>
      {/* Header row */}
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h3 className={compact ? 'text-sm font-semibold tracking-tight' : 'text-sm font-semibold tracking-tight'}>
            Agent Effort &amp; Research Swarm
          </h3>
          <p className={`text-[11px] mt-0.5 ${muted}`}>
            {config.agentCount} {config.agentCount === 1 ? 'agent' : 'agents'} · up to {config.maxSearches} searches · {config.maxFetches} fetches
            {syncing ? ' · Saving…' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => commit(DEFAULT_AGENT_SWARM_CONFIG, 'Swarm controls reset')}
          className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap shrink-0 hover:opacity-100 opacity-80 cursor-pointer ${muted}`}
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Effort Preset Segmented Bar */}
      <div className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl border ${track}`}>
        {EFFORT_TABS.map((preset) => {
          const active = config.effort === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`py-2 px-2 rounded-lg text-center transition-colors cursor-pointer ${
                active ? activeTab : muted
              }`}
            >
              <div className="text-xs font-medium whitespace-nowrap">{preset.label}</div>
              <div className="text-[10px] opacity-65 tabular-nums whitespace-nowrap">{preset.hint}</div>
            </button>
          );
        })}
      </div>

      {/* Numeric Budget Sliders */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-3.5' : 'sm:grid-cols-3 gap-4'} pt-1`}>
        <label className="block space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Parallel Agents</span>
            <span className="font-mono text-xs tabular-nums">{config.agentCount}</span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            step={1}
            value={config.agentCount}
            aria-label="Parallel Agents"
            onChange={(e) => commit({ agentCount: Number(e.target.value) })}
            className="w-full accent-neutral-900 dark:accent-white cursor-pointer"
          />
          <div className={`flex justify-between text-[10px] font-mono ${muted}`}>
            <span>1</span>
            <span>4</span>
            <span>8</span>
          </div>
        </label>

        <label className="block space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Max Searches</span>
            <span className="font-mono text-xs tabular-nums">{config.maxSearches}</span>
          </div>
          <input
            type="range"
            min={1}
            max={30}
            step={1}
            value={config.maxSearches}
            aria-label="Max Searches"
            onChange={(e) => commit({ maxSearches: Number(e.target.value) })}
            className="w-full accent-neutral-900 dark:accent-white cursor-pointer"
          />
          <div className={`flex justify-between text-[10px] font-mono ${muted}`}>
            <span>1</span>
            <span>15</span>
            <span>30</span>
          </div>
        </label>

        <label className="block space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Max Page Fetches</span>
            <span className="font-mono text-xs tabular-nums">{config.maxFetches}</span>
          </div>
          <input
            type="range"
            min={0}
            max={40}
            step={2}
            value={config.maxFetches}
            aria-label="Max Page Fetches"
            onChange={(e) => commit({ maxFetches: Number(e.target.value) })}
            className="w-full accent-neutral-900 dark:accent-white cursor-pointer"
          />
          <div className={`flex justify-between text-[10px] font-mono ${muted}`}>
            <span>0</span>
            <span>20</span>
            <span>40</span>
          </div>
        </label>
      </div>

      {/* Citation Strictness & Recency */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t ${divider}`}>
        <div className="space-y-1.5">
          <span className="block text-xs font-medium">Citation Policy</span>
          <div className={`grid grid-cols-3 gap-0.5 p-1 rounded-lg border ${track}`}>
            {CITATION_OPTIONS.map((opt) => {
              const active = config.citationStrictness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => commit({ citationStrictness: opt.id })}
                  className={`py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active ? activeTab : muted
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="block text-xs font-medium">Source Recency Window</span>
          <select
            value={config.timeWindow}
            onChange={(e) => commit({ timeWindow: e.target.value as ResearchTimeWindow })}
            aria-label="Source Recency Window"
            className={`w-full h-9 px-3 rounded-lg border text-xs outline-none cursor-pointer ${inputBg}`}
          >
            {TIME_WINDOWS.map((tw) => (
              <option key={tw.id} value={tw.id}>
                {tw.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Coordination Switches */}
      <div className={`space-y-2.5 pt-3 border-t ${divider}`}>
        {renderToggle(
          'Parallel Swarm Fan-Out',
          'Split complex questions into independent sub-tasks across active agents.',
          config.parallelSwarm,
          () => commit({ parallelSwarm: !config.parallelSwarm })
        )}
        {renderToggle(
          'Cross-Source Verification',
          'Double-check numbers, dates, and claims against at least two sources.',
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
