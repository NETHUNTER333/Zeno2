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
  { id: 'quick', label: 'Quick', hint: '1 · 3 searches' },
  { id: 'balanced', label: 'Balanced', hint: '2 · 8 searches' },
  { id: 'deep', label: 'Deep', hint: '4 · 16 searches' },
  { id: 'max', label: 'Max Swarm', hint: '8 · 30 searches' },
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
    ? 'bg-[#222228] text-white shadow-xs ring-1 ring-white/10'
    : 'bg-white text-neutral-950 shadow-xs ring-1 ring-neutral-950/5';
  const valueChip = isDark
    ? 'bg-white/[0.06] border-white/10 text-white'
    : 'bg-neutral-100 border-neutral-200 text-neutral-900';
  const inputBg = isDark
    ? 'bg-[#09090b] border-white/[0.12] text-white hover:border-white/25'
    : 'bg-white border-neutral-300 text-neutral-950 hover:border-neutral-400';

  const renderToggle = (
    label: string,
    hint: string,
    checked: boolean,
    onToggle: () => void
  ) => (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <div className="min-w-0 pr-1">
        <div className="text-xs font-medium leading-snug">{label}</div>
        <div className={`text-[11px] mt-0.5 leading-relaxed ${muted}`}>{hint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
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
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight">
            Agent Effort &amp; Research Swarm
          </h3>
          <p className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>
            {config.agentCount} {config.agentCount === 1 ? 'agent' : 'agents'} · {config.maxSearches} searches · {config.maxFetches} fetches
            {syncing ? ' · Saving…' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => commit(DEFAULT_AGENT_SWARM_CONFIG, 'Swarm controls reset')}
          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            isDark
              ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
              : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
          }`}
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Effort Preset Segmented Bar */}
      <div
        className={`grid ${
          compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
        } gap-1 p-1 rounded-xl border ${track}`}
      >
        {EFFORT_TABS.map((preset) => {
          const active = config.effort === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`py-2 px-2 rounded-lg text-center transition-all cursor-pointer min-w-0 ${
                active
                  ? activeTab
                  : `${muted} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-950'}`
              }`}
            >
              <div className="text-xs font-medium truncate">{preset.label}</div>
              <div className="text-[10px] opacity-65 tabular-nums truncate">{preset.hint}</div>
            </button>
          );
        })}
      </div>

      {/* Numeric Budget Sliders */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-4' : 'sm:grid-cols-3 gap-5'} pt-0.5`}>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">Parallel Agents</span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md border ${valueChip}`}
            >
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
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">Max Searches</span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md border ${valueChip}`}
            >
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
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">Max Page Fetches</span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md border ${valueChip}`}
            >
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

      {/* Citation Strictness & Recency */}
      <div
        className={`grid grid-cols-1 ${
          compact ? 'gap-3.5' : 'sm:grid-cols-2 gap-4'
        } pt-3.5 border-t ${divider}`}
      >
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
                  className={`py-1.5 px-1.5 rounded-md text-xs font-medium whitespace-nowrap truncate cursor-pointer transition-all ${
                    active
                      ? activeTab
                      : `${muted} ${isDark ? 'hover:text-neutral-200' : 'hover:text-neutral-950'}`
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
          <div className="relative">
            <select
              value={config.timeWindow}
              onChange={(e) => commit({ timeWindow: e.target.value as ResearchTimeWindow })}
              aria-label="Source Recency Window"
              className={`w-full h-9 pl-3 pr-8 rounded-lg border text-xs outline-none appearance-none cursor-pointer transition-colors ${inputBg}`}
            >
              {TIME_WINDOWS.map((tw) => (
                <option key={tw.id} value={tw.id}>
                  {tw.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${muted}`}
            />
          </div>
        </label>
      </div>

      {/* Coordination Switches */}
      <div className={`space-y-2 pt-3 border-t ${divider}`}>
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
