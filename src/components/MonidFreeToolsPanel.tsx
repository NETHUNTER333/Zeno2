import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Loader2, Play, Search } from 'lucide-react';
import { apiFetch } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { SocialAndMediaPullPanel } from './SocialAndMediaCards';
import { SavedItemsLibrary } from './SavedItemsLibrary';

export type MonidToolCategory = 'youtube' | 'reddit' | 'tiktok' | 'linkedin';

export interface MonidToolInputField {
  key: string;
  label: string;
  type: 'text' | 'url' | 'number' | 'select';
  required: boolean;
  placeholder: string;
  defaultValue?: string | number;
  options?: Array<{ label: string; value: string }>;
}

export interface MonidFreeTool {
  id: string;
  name: string;
  category: MonidToolCategory;
  provider: 'sft';
  endpoint: string;
  costLabel: string;
  description: string;
  defaultEnabled: boolean;
  enabled: boolean;
  fields: MonidToolInputField[];
}

interface RunState {
  running: boolean;
  durationMs?: number;
  statusCode?: number;
  ok?: boolean;
  error?: string;
  data?: unknown;
}

interface DiscoverResultItem {
  provider?: string;
  endpoint?: string;
  name?: string;
  description?: string;
  price?: unknown;
  [key: string]: unknown;
}

interface MonidFreeToolsPanelProps {
  isDark?: boolean;
  compact?: boolean;
}

const CATEGORY_TABS: Array<{ id: 'all' | MonidToolCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'linkedin', label: 'LinkedIn' },
];

function summarizeResult(data: unknown): string {
  if (data === null || data === undefined) return 'Empty response';
  if (typeof data === 'string') return data.slice(0, 180);
  if (Array.isArray(data)) return `${data.length} ${data.length === 1 ? 'item' : 'items'} returned`;
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of ['results', 'items', 'videos', 'posts', 'comments', 'segments', 'transcript', 'data']) {
      const val = obj[key];
      if (Array.isArray(val)) return `${val.length} ${key} returned`;
    }
    const keys = Object.keys(obj);
    return keys.length > 0 ? `Fields: ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? '…' : ''}` : 'Object returned';
  }
  return String(data);
}

function getToolDefaults(tool: MonidFreeTool): Record<string, string> {
  const init: Record<string, string> = {};
  for (const field of tool.fields) {
    init[field.key] = field.defaultValue !== undefined ? String(field.defaultValue) : '';
  }
  return init;
}

function extractDiscoverItems(raw: unknown): DiscoverResultItem[] {
  if (Array.isArray(raw)) return raw.filter((x): x is DiscoverResultItem => Boolean(x && typeof x === 'object'));
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const key of ['results', 'endpoints', 'tools', 'items', 'data']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter(
          (x): x is DiscoverResultItem => Boolean(x && typeof x === 'object')
        );
      }
    }
  }
  return [];
}

export const MonidFreeToolsPanel: React.FC<MonidFreeToolsPanelProps> = ({
  isDark = true,
  compact = false,
}) => {
  const [viewMode, setViewMode] = useState<'tools' | 'social' | 'saved'>('tools');
  const [tools, setTools] = useState<MonidFreeTool[]>([]);
  const [configured, setConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<'all' | MonidToolCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, Record<string, string>>>({});
  const [runStates, setRunStates] = useState<Record<string, RunState>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Discover catalog lookup
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverData, setDiscoverData] = useState<unknown>(null);

  const loadTools = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/monid/tools', { headers });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Could not load tools');
      }
      const list = Array.isArray(data.tools) ? (data.tools as MonidFreeTool[]) : [];
      setTools(list);
      setConfigured(Boolean(data.configured));
      setFormValues((prev) => {
        const next = { ...prev };
        for (const t of list) {
          if (!next[t.id]) next[t.id] = getToolDefaults(t);
        }
        return next;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Monid tools');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTools();
  }, [loadTools]);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tools.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.endpoint.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [tools, category, searchQuery]);

  const enabledCount = useMemo(() => tools.filter((t) => t.enabled).length, [tools]);

  const categoryCount = (cat: 'all' | MonidToolCategory) =>
    cat === 'all' ? tools.length : tools.filter((t) => t.category === cat).length;

  const handleToggle = async (tool: MonidFreeTool) => {
    const nextEnabled = !tool.enabled;
    setTogglingId(tool.id);
    setTools((prev) => prev.map((t) => (t.id === tool.id ? { ...t, enabled: nextEnabled } : t)));
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/monid/enabled', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: tool.id, enabled: nextEnabled }),
      });
      if (!res.ok) throw new Error('Failed to save');
    } catch {
      // Revert on failure
      setTools((prev) => prev.map((t) => (t.id === tool.id ? { ...t, enabled: !nextEnabled } : t)));
    } finally {
      setTogglingId(null);
    }
  };

  const handleFieldChange = (toolId: string, key: string, value: string) => {
    setFormValues((prev) => ({
      ...prev,
      [toolId]: { ...(prev[toolId] || {}), [key]: value },
    }));
  };

  const handleRunTool = async (tool: MonidFreeTool, e: React.FormEvent) => {
    e.preventDefault();
    const rawValues = formValues[tool.id] || getToolDefaults(tool);
    const input: Record<string, unknown> = {};
    for (const field of tool.fields) {
      const val = (rawValues[field.key] ?? '').trim();
      if (!val) continue;
      if (field.type === 'number') {
        const num = Number(val);
        if (Number.isFinite(num)) input[field.key] = num;
      } else {
        input[field.key] = val;
      }
    }

    setRunStates((prev) => ({ ...prev, [tool.id]: { running: true } }));
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/monid/run', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: tool.id, input }),
      });
      const json = await res.json();
      setRunStates((prev) => ({
        ...prev,
        [tool.id]: {
          running: false,
          ok: Boolean(json?.ok),
          statusCode: json?.statusCode ?? res.status,
          durationMs: json?.durationMs,
          data: json?.data,
          error: json?.ok ? undefined : json?.error || `Request failed (${res.status})`,
        },
      }));
    } catch (err) {
      setRunStates((prev) => ({
        ...prev,
        [tool.id]: {
          running: false,
          ok: false,
          error: err instanceof Error ? err.message : 'Network error',
        },
      }));
    }
  };

  const handleCopyJson = (id: string, payload: unknown) => {
    try {
      void navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {}
  };

  const handleDiscover = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = discoverQuery.trim();
    if (!q) return;
    setDiscovering(true);
    setDiscoverError(null);
    setDiscoverData(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/monid/discover', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setDiscoverError(json?.error || `Discovery failed (${res.status})`);
      } else {
        setDiscoverData(json.data);
      }
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setDiscovering(false);
    }
  };

  // Surface tokens — clean neutral shadcn-style palette
  const borderColor = isDark ? 'border-white/[0.09]' : 'border-neutral-200';
  const divideColor = isDark ? 'divide-white/[0.07]' : 'divide-neutral-200/80';
  const mutedText = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const subtleBg = isDark ? 'bg-white/[0.03]' : 'bg-neutral-50';
  const panelBg = isDark ? 'bg-[#0e0e11]' : 'bg-white';
  const inputBg = isDark
    ? 'bg-[#0a0a0c] border-white/[0.12] text-white placeholder:text-neutral-500 focus:border-white/35'
    : 'bg-white border-neutral-300 text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-600';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const ghostBtn = isDark
    ? 'border-white/[0.12] text-neutral-200 hover:bg-white/[0.06]'
    : 'border-neutral-200 text-neutral-800 hover:bg-neutral-100';

  const discoverItems = extractDiscoverItems(discoverData);

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Quiet heading row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className={compact ? 'text-sm font-semibold tracking-tight' : 'text-xl font-semibold tracking-tight'}>
            Free Tools &amp; Social Pull
          </h2>
          <p className={`text-xs mt-0.5 ${mutedText}`}>
            {viewMode === 'saved'
              ? 'Cross-device bookmarked posts, videos, and media available to AI agents'
              : viewMode === 'social'
              ? 'Native X & Reddit post cards and direct MP4/MP3 pulls'
              : tools.length > 0
              ? `${enabledCount} of ${tools.length} Monid endpoints enabled · $0.00/call`
              : 'Allowlisted free endpoints ($0.00/call)'}
          </p>
        </div>

        <div className={`inline-flex p-0.5 rounded-lg border ${isDark ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-neutral-100 border-neutral-200'}`}>
          {([
            ['tools', 'Endpoints'],
            ['social', 'Social & Media'],
            ['saved', 'Saved'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              className={`h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                viewMode === id
                  ? isDark
                    ? 'bg-neutral-800 text-white shadow-xs'
                    : 'bg-white text-neutral-950 shadow-xs'
                  : mutedText
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {viewMode === 'saved' ? (
        <SavedItemsLibrary isDark={isDark} />
      ) : viewMode === 'social' ? (
        <SocialAndMediaPullPanel isDark={isDark} />
      ) : (
        <>
          {!compact && (
            <div className="relative w-full sm:w-64">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter endpoints"
                className={`w-full h-9 pl-8 pr-3 rounded-lg border text-xs outline-none transition-colors ${inputBg}`}
              />
            </div>
          )}

      {/* Config notice when MONID_API_KEY is missing */}
      {!loading && !configured && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed ${
            isDark
              ? 'border-amber-400/25 bg-amber-400/[0.06] text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          Live calls are not enabled on this server yet. Set <code className="font-mono text-[11px]">MONID_API_KEY</code> as a server environment variable on your host deployment (there is no in-app Secrets page) and redeploy.
        </div>
      )}

      {/* Segmented category filter */}
      <div
        role="tablist"
        aria-label="Filter Monid tools by platform"
        className={`inline-flex flex-wrap items-center gap-0.5 p-1 rounded-lg border ${
          isDark ? 'bg-white/[0.04] border-white/[0.07]' : 'bg-neutral-100 border-neutral-200/80'
        }`}
      >
        {CATEGORY_TABS.map((tab) => {
          const active = category === tab.id;
          const count = categoryCount(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(tab.id)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                active
                  ? isDark
                    ? 'bg-neutral-800 text-white shadow-xs'
                    : 'bg-white text-neutral-950 shadow-xs'
                  : isDark
                  ? 'text-neutral-400 hover:text-neutral-200'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              {tab.label}
              {tools.length > 0 && <span className="ml-1 opacity-60">{count}</span>}
            </button>
          );
        })}
      </div>

      {/* Tool list */}
      {loading ? (
        <div className={`py-10 flex items-center justify-center gap-2 text-xs ${mutedText}`}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading tools…</span>
        </div>
      ) : loadError ? (
        <div className={`p-4 rounded-lg border text-xs flex items-center justify-between gap-3 ${borderColor} ${subtleBg}`}>
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadTools()}
            className={`h-8 px-3 rounded-md border text-xs font-medium cursor-pointer shrink-0 ${ghostBtn}`}
          >
            Retry
          </button>
        </div>
      ) : filteredTools.length === 0 ? (
        <div className={`py-8 text-center text-xs ${mutedText}`}>No matching tools.</div>
      ) : (
        <div className={`rounded-xl border divide-y overflow-hidden ${panelBg} ${borderColor} ${divideColor}`}>
          {filteredTools.map((tool) => {
            const expanded = expandedId === tool.id;
            const values = formValues[tool.id] || getToolDefaults(tool);
            const run = runStates[tool.id];
            return (
              <div key={tool.id}>
                <div className={`px-4 py-3 flex items-center justify-between gap-3 ${expanded ? subtleBg : ''}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[13px] font-medium leading-snug">{tool.name}</span>
                      <code className={`font-mono text-[11px] truncate ${mutedText}`}>{tool.endpoint}</code>
                    </div>
                    <p className={`text-xs mt-0.5 line-clamp-1 ${mutedText}`}>{tool.description}</p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {/* Run/Test expand toggle */}
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : tool.id)}
                      className={`h-7 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        expanded ? (isDark ? 'bg-white/[0.1] border-white/25 text-white' : 'bg-neutral-200 border-neutral-300 text-neutral-950') : ghostBtn
                      }`}
                    >
                      <span>Run</span>
                      {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    {/* Accessible shadcn-style toggle switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tool.enabled}
                      aria-label={`Enable ${tool.name}`}
                      disabled={togglingId === tool.id}
                      onClick={() => void handleToggle(tool)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
                        tool.enabled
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
                          tool.enabled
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
                </div>

                {/* Expandable inline runner */}
                {expanded && (
                  <form
                    onSubmit={(e) => void handleRunTool(tool, e)}
                    className={`px-4 py-3.5 border-t space-y-3 ${borderColor} ${subtleBg}`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {tool.fields.map((field) => (
                        <label key={field.key} className="block space-y-1">
                          <span className={`text-[11px] font-medium block ${mutedText}`}>
                            {field.label}
                            {field.required && <span className="ml-0.5 opacity-70">*</span>}
                          </span>
                          {field.type === 'select' && field.options ? (
                            <select
                              value={values[field.key] ?? ''}
                              onChange={(e) => handleFieldChange(tool.id, field.key, e.target.value)}
                              className={`w-full h-9 px-2.5 rounded-lg border text-xs outline-none ${inputBg}`}
                            >
                              {field.options.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.type === 'number' ? 'number' : field.type === 'url' ? 'url' : 'text'}
                              required={field.required}
                              value={values[field.key] ?? ''}
                              onChange={(e) => handleFieldChange(tool.id, field.key, e.target.value)}
                              placeholder={field.placeholder}
                              className={`w-full h-9 px-3 rounded-lg border text-xs outline-none transition-colors ${inputBg}`}
                            />
                          )}
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-[11px] ${mutedText}`}>
                        POST /v1/run · provider: sft
                      </span>
                      <button
                        type="submit"
                        disabled={Boolean(run?.running)}
                        className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${primaryBtn}`}
                      >
                        {run?.running ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        <span>{run?.running ? 'Running…' : 'Execute'}</span>
                      </button>
                    </div>

                    {run && !run.running && (
                      <div className={`rounded-lg border overflow-hidden ${panelBg} ${borderColor}`}>
                        <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-[11px] ${borderColor}`}>
                          <span className={run.ok ? (isDark ? 'text-emerald-400' : 'text-emerald-700') : (isDark ? 'text-red-400' : 'text-red-700')}>
                            {run.ok ? summarizeResult(run.data) : run.error}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            {typeof run.durationMs === 'number' && (
                              <span className={`font-mono tabular-nums ${mutedText}`}>{run.durationMs}ms</span>
                            )}
                            {run.data !== undefined && (
                              <button
                                type="button"
                                onClick={() => handleCopyJson(tool.id, run.data)}
                                className={`h-6 px-2 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${ghostBtn}`}
                              >
                                {copiedId === tool.id ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                                <span>{copiedId === tool.id ? 'Copied' : 'JSON'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {run.data !== undefined && (
                          <pre className={`p-3 font-mono text-[11px] leading-relaxed max-h-56 overflow-auto whitespace-pre-wrap break-words ${mutedText}`}>
                            {JSON.stringify(run.data, null, 2).slice(0, 6000)}
                          </pre>
                        )}
                      </div>
                    )}
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Compact free Monid Catalog Discover row */}
      <div className={`pt-3 border-t space-y-2.5 ${borderColor}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium">Discover Catalog</span>
          <span className={`font-mono text-[11px] ${mutedText}`}>POST /v1/discover · free</span>
        </div>
        <form onSubmit={(e) => void handleDiscover(e)} className="flex gap-2">
          <input
            type="text"
            value={discoverQuery}
            onChange={(e) => setDiscoverQuery(e.target.value)}
            placeholder="Search Monid endpoints (e.g. youtube transcript, reddit)"
            className={`flex-1 min-w-0 h-9 px-3 rounded-lg border text-xs outline-none transition-colors ${inputBg}`}
          />
          <button
            type="submit"
            disabled={discovering || !discoverQuery.trim()}
            className={`h-9 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${ghostBtn}`}
          >
            {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>Search</span>
          </button>
        </form>

        {discoverError && (
          <p className={`text-xs ${isDark ? 'text-red-400' : 'text-red-700'}`}>{discoverError}</p>
        )}

        {discoverData !== null && !discoverError && (
          <div className={`rounded-lg border overflow-hidden ${panelBg} ${borderColor}`}>
            {discoverItems.length > 0 ? (
              <div className={`divide-y ${divideColor}`}>
                {discoverItems.slice(0, 12).map((item, idx) => (
                  <div key={idx} className="px-3 py-2.5 flex items-baseline justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] truncate">
                        {item.provider ? `${item.provider} · ` : ''}
                        {item.endpoint || item.name || 'Endpoint'}
                      </div>
                      {item.description && (
                        <p className={`text-[11px] line-clamp-1 mt-0.5 ${mutedText}`}>{item.description}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <pre className={`p-3 font-mono text-[11px] max-h-48 overflow-auto whitespace-pre-wrap break-words ${mutedText}`}>
                {JSON.stringify(discoverData, null, 2).slice(0, 4000)}
              </pre>
            )}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};

export default MonidFreeToolsPanel;
