import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
    return keys.length > 0 ? `Fields: ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? '...' : ''}` : 'Object returned';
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
      setLoadError(err instanceof Error ? err.message : 'Failed to load tools');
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

  const border = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const divide = isDark ? 'divide-neutral-800' : 'divide-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const inputCls = isDark
    ? 'bg-transparent border-neutral-800 text-neutral-100 placeholder-neutral-500 focus:border-neutral-500'
    : 'bg-transparent border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:border-neutral-700';
  const primaryBtn = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-neutral-300'
    : 'bg-neutral-900 text-white hover:bg-neutral-700';
  const ghostBtn = isDark
    ? 'border border-neutral-700 text-neutral-200 hover:bg-neutral-900'
    : 'border border-neutral-300 text-neutral-800 hover:bg-neutral-100';

  const discoverItems = extractDiscoverItems(discoverData);

  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      <div className={`pb-4 border-b ${border} flex flex-wrap items-baseline justify-between gap-3`}>
        <div>
          <h2 className={compact ? 'text-sm font-medium' : 'text-lg font-medium'}>Free Tools</h2>
          <p className={`text-xs mt-1 ${muted}`}>
            {viewMode === 'saved'
              ? 'Bookmarked posts, videos, and media.'
              : viewMode === 'social'
              ? 'Social post cards and media pulls.'
              : tools.length > 0
              ? `${enabledCount} of ${tools.length} endpoints enabled`
              : 'Allowlisted free endpoints'}
          </p>
        </div>

        <div className={`flex items-center gap-4 border-b ${border}`}>
          {([
            ['tools', 'Endpoints'],
            ['social', 'Social'],
            ['saved', 'Saved'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              className={`pb-1.5 text-xs whitespace-nowrap cursor-pointer border-b-2 -mb-px transition-colors ${
                viewMode === id
                  ? isDark
                    ? 'border-neutral-100 text-neutral-100 font-medium'
                    : 'border-neutral-900 text-neutral-900 font-medium'
                  : `border-transparent ${muted}`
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
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter endpoints"
              className={`w-full sm:w-64 px-3 py-2 border text-xs outline-none transition-colors ${inputCls}`}
            />
          )}

          {!loading && !configured && (
            <div className={`py-2.5 border-y ${border} text-xs ${muted}`}>
              Live calls are not enabled on this server. Set MONID_API_KEY in server environment variables and redeploy.
            </div>
          )}

          {/* Category filter tabs */}
          <div role="tablist" aria-label="Filter tools by platform" className={`flex flex-wrap items-center gap-4 border-b ${border}`}>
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
                  className={`pb-2 text-xs whitespace-nowrap cursor-pointer border-b-2 -mb-px transition-colors tabular-nums ${
                    active
                      ? isDark
                        ? 'border-neutral-100 text-neutral-100 font-medium'
                        : 'border-neutral-900 text-neutral-900 font-medium'
                      : `border-transparent ${muted}`
                  }`}
                >
                  {tab.label}
                  {tools.length > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          {/* Tool list */}
          {loading ? (
            <div className={`py-8 text-xs ${muted}`}>Loading tools...</div>
          ) : loadError ? (
            <div className={`py-4 border-y ${border} text-xs flex items-center justify-between gap-3`}>
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadTools()}
                className="underline underline-offset-4 cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          ) : filteredTools.length === 0 ? (
            <div className={`py-8 text-xs ${muted}`}>No matching tools.</div>
          ) : (
            <div className={`divide-y ${divide} border-y ${border}`}>
              {filteredTools.map((tool) => {
                const expanded = expandedId === tool.id;
                const values = formValues[tool.id] || getToolDefaults(tool);
                const run = runStates[tool.id];
                return (
                  <div key={tool.id}>
                    <div className="py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium">{tool.name}</div>
                        <p className={`text-xs mt-0.5 line-clamp-1 ${muted}`}>
                          {tool.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : tool.id)}
                          className={`text-xs underline underline-offset-4 cursor-pointer ${muted}`}
                        >
                          {expanded ? 'Close' : 'Run'}
                        </button>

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
                                ? 'bg-neutral-100 border-neutral-100'
                                : 'bg-neutral-900 border-neutral-900'
                              : isDark
                              ? 'bg-transparent border-neutral-700'
                              : 'bg-transparent border-neutral-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform ${
                              tool.enabled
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
                    </div>

                    {expanded && (
                      <form onSubmit={(e) => void handleRunTool(tool, e)} className={`pb-4 pt-2 space-y-3 border-t ${border}`}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {tool.fields.map((field) => (
                            <label key={field.key} className="block space-y-1">
                              <span className={`text-xs block ${muted}`}>
                                {field.label}
                                {field.required ? ' *' : ''}
                              </span>
                              {field.type === 'select' && field.options ? (
                                <select
                                  value={values[field.key] ?? ''}
                                  onChange={(e) => handleFieldChange(tool.id, field.key, e.target.value)}
                                  className={`w-full px-3 py-2 border text-xs outline-none ${
                                    isDark ? 'bg-[#09090b] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                                  }`}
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
                                  className={`w-full px-3 py-2 border text-xs outline-none ${inputCls}`}
                                />
                              )}
                            </label>
                          ))}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs ${muted}`}>{tool.endpoint}</span>
                          <button
                            type="submit"
                            disabled={Boolean(run?.running)}
                            className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50 ${primaryBtn}`}
                          >
                            {run?.running ? 'Running...' : 'Execute'}
                          </button>
                        </div>

                        {run && !run.running && (
                          <div className={`border ${border} p-3 space-y-2`}>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span>{run.ok ? summarizeResult(run.data) : run.error}</span>
                              <div className="flex items-center gap-3 shrink-0">
                                {typeof run.durationMs === 'number' && (
                                  <span className={`tabular-nums ${muted}`}>{run.durationMs}ms</span>
                                )}
                                {run.data !== undefined && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyJson(tool.id, run.data)}
                                    className="underline underline-offset-4 cursor-pointer"
                                  >
                                    {copiedId === tool.id ? 'Copied' : 'Copy'}
                                  </button>
                                )}
                              </div>
                            </div>
                            {run.data !== undefined && (
                              <pre className={`text-xs leading-relaxed max-h-56 overflow-auto whitespace-pre-wrap break-words ${muted}`}>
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

          {/* Catalog Discover */}
          <div className="pt-2 space-y-3">
            <div className="text-xs font-medium">Discover Catalog</div>
            <form onSubmit={(e) => void handleDiscover(e)} className="flex gap-2">
              <input
                type="text"
                value={discoverQuery}
                onChange={(e) => setDiscoverQuery(e.target.value)}
                placeholder="Search endpoints"
                className={`flex-1 min-w-0 px-3 py-2 border text-xs outline-none ${inputCls}`}
              />
              <button
                type="submit"
                disabled={discovering || !discoverQuery.trim()}
                className={`px-3.5 py-2 text-xs cursor-pointer disabled:opacity-45 shrink-0 ${ghostBtn}`}
              >
                {discovering ? 'Searching...' : 'Search'}
              </button>
            </form>

            {discoverError && <p className={`text-xs ${muted}`}>{discoverError}</p>}

            {discoverData !== null && !discoverError && (
              <div className={`border-y ${border}`}>
                {discoverItems.length > 0 ? (
                  <div className={`divide-y ${divide}`}>
                    {discoverItems.slice(0, 12).map((item, idx) => (
                      <div key={idx} className="py-2.5 text-xs">
                        <div>
                          {item.provider ? `${item.provider} / ` : ''}
                          {item.endpoint || item.name || 'Endpoint'}
                        </div>
                        {item.description && (
                          <p className={`mt-0.5 line-clamp-1 ${muted}`}>{item.description}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <pre className={`py-3 text-xs max-h-48 overflow-auto whitespace-pre-wrap break-words ${muted}`}>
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
