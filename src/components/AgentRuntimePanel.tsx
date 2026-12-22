import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { getAuthHeaders } from '../lib/firebase';

interface MemoryItem {
  id: string;
  kind: string;
  summary: string;
  content: string;
  concepts: string[];
  matchType?: string;
  score?: number;
  updatedAt: string;
}

interface MemoryStatus {
  engine: string;
  externalDaemon: { configured: boolean; url?: string; reachable: boolean };
  stats: {
    memories: number;
    concepts: number;
    sessions: number;
    savedTokensEstimate: number;
  };
}

interface SandboxRuntimeInfo {
  selectedRuntime: 'auto' | 'standard' | 'smolvm';
  runtimes: Array<{
    id: 'standard' | 'auto' | 'smolvm';
    name: string;
    available: boolean;
    description: string;
    repository?: string;
  }>;
  smolvm: {
    available: boolean;
    mode: 'daemon' | 'cli' | 'unavailable';
    reason: string;
    configuredServerUrl: string | null;
    serverReachable: boolean;
    cliInstalled: boolean;
    kvmAvailable: boolean;
    hvfSupported: boolean;
    platform: string;
    arch: string;
    mobileBridgeNote: string;
  };
}

export const AgentRuntimePanel: React.FC<{ isDark?: boolean }> = ({ isDark = true }) => {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [newMemory, setNewMemory] = useState('');
  const [memLoading, setMemLoading] = useState(false);
  const [memBusy, setMemBusy] = useState(false);
  const [memNotice, setMemNotice] = useState<string | null>(null);

  const [sandbox, setSandbox] = useState<SandboxRuntimeInfo | null>(null);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxNotice, setSandboxNotice] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const cardCls = isDark
    ? 'bg-white/[0.04] border-white/[0.08]'
    : 'bg-neutral-50 border-neutral-200/80';
  const dividerCls = isDark ? 'divide-white/[0.07]' : 'divide-neutral-200/80';
  const mutedCls = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const inputCls = isDark
    ? 'bg-[#0b0b0d] border-white/[0.12] text-neutral-100 placeholder-neutral-500 focus:border-white/30'
    : 'bg-white border-neutral-300 text-neutral-950 placeholder-neutral-400 focus:border-neutral-900';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const secondaryBtn = isDark
    ? 'border-white/[0.12] text-neutral-200 hover:bg-white/[0.07]'
    : 'border-neutral-300 text-neutral-800 hover:bg-neutral-100';

  const loadAll = useCallback(async () => {
    setMemLoading(true);
    try {
      const headers = await getAuthHeaders();
      const [stRes, listRes, sbRes] = await Promise.all([
        fetch('/api/agentmemory/status', { headers }),
        fetch('/api/agentmemory/memories?limit=20', { headers }),
        fetch('/api/sandbox/runtime', { headers }),
      ]);
      const stJson = await stRes.json().catch(() => null);
      if (stJson?.ok) setStatus(stJson);
      const listJson = await listRes.json().catch(() => null);
      if (listJson?.ok && Array.isArray(listJson.memories)) setMemories(listJson.memories);
      const sbJson = await sbRes.json().catch(() => null);
      if (sbJson?.ok) setSandbox(sbJson);
    } catch {
      // Keep UI calm on transient errors
    } finally {
      setMemLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemBusy(true);
    setMemNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agentmemory/smart-search', {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: query.trim(), limit: 12 }),
      });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setMemories(Array.isArray(json.results) ? json.results : []);
        setMemNotice(
          query.trim()
            ? `${json.count || 0} hybrid match${json.count === 1 ? '' : 'es'} (BM25 + concept graph)`
            : 'Showing top memories'
        );
      }
    } finally {
      setMemBusy(false);
    }
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemory.trim()) return;
    setMemBusy(true);
    setMemNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agentmemory/remember', {
        method: 'POST',
        headers,
        body: JSON.stringify({ content: newMemory.trim(), kind: 'fact', importance: 0.85 }),
      });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setNewMemory('');
        setMemNotice('Saved to AgentMemory.');
        await loadAll();
      } else {
        setMemNotice(json?.error || 'Could not save memory.');
      }
    } finally {
      setMemBusy(false);
    }
  };

  const handleConsolidate = async () => {
    setMemBusy(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agentmemory/consolidate', { method: 'POST', headers });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setMemNotice(`Consolidated: kept ${json.kept}, removed ${json.removed} duplicates.`);
        await loadAll();
      }
    } finally {
      setMemBusy(false);
    }
  };

  const handleForget = async (id: string) => {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/agentmemory/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
    if (res.ok) {
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              stats: { ...prev.stats, memories: Math.max(0, prev.stats.memories - 1) },
            }
          : prev
      );
    }
  };

  const handleSelectRuntime = async (mode: 'auto' | 'standard' | 'smolvm') => {
    setSandboxBusy(true);
    setSandboxNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/sandbox/runtime', {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode }),
      });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setSandbox((prev) =>
          prev ? { ...prev, selectedRuntime: json.selectedRuntime, smolvm: json.smolvm } : prev
        );
        setSandboxNotice(
          mode === 'smolvm' && !json.smolvm?.available
            ? 'Saved preference as SmolVM. Connect a host daemon to activate microVM execution.'
            : `Runtime set to ${mode}.`
        );
      } else {
        setSandboxNotice(json?.error || 'Could not update runtime.');
      }
    } finally {
      setSandboxBusy(false);
    }
  };

  const handleProbeSmolvm = async () => {
    setSandboxBusy(true);
    setSandboxNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/sandbox/smolvm/probe', { method: 'POST', headers });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setSandbox((prev) => (prev ? { ...prev, smolvm: json.smolvm } : prev));
        setSandboxNotice(json.smolvm?.reason || 'Probe complete.');
      }
    } finally {
      setSandboxBusy(false);
    }
  };

  const setupSnippet = 'curl -fsSL https://smolmachines.com/install.sh | sh && smolvm serve';

  return (
    <div className="space-y-5">
      {/* Section 1: AgentMemory */}
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold tracking-tight">AgentMemory</h3>
            <p className={`text-xs mt-0.5 ${mutedCls}`}>
              Persistent hybrid recall (BM25 + concept graph) shared across chats and agents.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleConsolidate()}
            disabled={memBusy}
            className={`h-8 px-3 rounded-lg border text-xs font-medium shrink-0 cursor-pointer transition-colors ${secondaryBtn}`}
          >
            Consolidate
          </button>
        </div>

        <div className={`grid grid-cols-3 gap-2 p-3 rounded-xl border text-center ${cardCls}`}>
          <div>
            <div className="text-base font-semibold tabular-nums">{status?.stats.memories ?? 0}</div>
            <div className={`text-[11px] ${mutedCls}`}>Memories</div>
          </div>
          <div>
            <div className="text-base font-semibold tabular-nums">{status?.stats.concepts ?? 0}</div>
            <div className={`text-[11px] ${mutedCls}`}>Concepts</div>
          </div>
          <div>
            <div className="text-base font-semibold tabular-nums">
              {status?.stats.savedTokensEstimate ?? 0}
            </div>
            <div className={`text-[11px] ${mutedCls}`}>Tokens saved</div>
          </div>
        </div>

        <form onSubmit={handleSaveMemory} className="flex gap-2">
          <input
            type="text"
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            placeholder="Save a fact, preference, or decision…"
            className={`flex-1 h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
          />
          <button
            type="submit"
            disabled={memBusy || !newMemory.trim()}
            className={`h-9 px-3.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0 ${primaryBtn}`}
          >
            Remember
          </button>
        </form>

        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${mutedCls}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memory & linked concepts…"
              className={`w-full h-9 pl-8 pr-3 rounded-lg border text-xs outline-none ${inputCls}`}
            />
          </div>
          <button
            type="submit"
            disabled={memBusy}
            className={`h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer shrink-0 ${secondaryBtn}`}
          >
            Recall
          </button>
        </form>

        {memNotice && <p className={`text-xs ${mutedCls}`}>{memNotice}</p>}

        {memLoading ? (
          <div className={`py-6 flex items-center justify-center gap-2 text-xs ${mutedCls}`}>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Loading memories…</span>
          </div>
        ) : memories.length === 0 ? (
          <div className={`rounded-xl border px-4 py-5 text-xs text-center ${cardCls} ${mutedCls}`}>
            No memories yet. Chats auto-capture preferences, or add one above.
          </div>
        ) : (
          <div className={`rounded-xl border divide-y overflow-hidden ${cardCls} ${dividerCls}`}>
            {memories.slice(0, 12).map((mem) => (
              <div key={mem.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs leading-relaxed break-words">{mem.summary}</p>
                  <div className={`text-[11px] flex flex-wrap items-center gap-x-2 ${mutedCls}`}>
                    <span className="uppercase tracking-wide font-mono text-[10px]">{mem.kind}</span>
                    {mem.matchType === 'graph' && <span>· linked concept</span>}
                    {mem.concepts.slice(0, 3).map((c) => (
                      <span key={c}>#{c}</span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleForget(mem.id)}
                  aria-label="Forget memory"
                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    isDark ? 'text-neutral-500 hover:text-white hover:bg-white/[0.08]' : 'text-neutral-400 hover:text-neutral-950 hover:bg-neutral-200/70'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className={`border-t ${isDark ? 'border-white/[0.08]' : 'border-neutral-200'}`} />

      {/* Section 2: Sandbox Runtime (SmolVM option) */}
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold tracking-tight">Agent Sandbox Runtime</h3>
            <p className={`text-xs mt-0.5 ${mutedCls}`}>
              Choose standard execution or hardware-isolated SmolVM microVMs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleProbeSmolvm()}
            disabled={sandboxBusy}
            className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${secondaryBtn}`}
          >
            {sandboxBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            <span>Check</span>
          </button>
        </div>

        <div className={`rounded-xl border divide-y overflow-hidden ${cardCls} ${dividerCls}`}>
          {(
            sandbox?.runtimes || [
              {
                id: 'standard' as const,
                name: 'Standard Cloud Sandbox',
                available: true,
                description: 'Built-in safe tool execution on web, Android, and iOS.',
              },
              {
                id: 'auto' as const,
                name: 'Auto (SmolVM when ready)',
                available: true,
                description: 'Uses SmolVM microVMs when connected; falls back to Standard.',
              },
              {
                id: 'smolvm' as const,
                name: 'SmolVM MicroVM',
                available: false,
                description: 'Hardware-isolated Linux microVMs via libkrun/KVM/HVF.',
              },
            ]
          ).map((rt) => {
            const active = (sandbox?.selectedRuntime || 'auto') === rt.id;
            return (
              <button
                key={rt.id}
                type="button"
                onClick={() => void handleSelectRuntime(rt.id)}
                className={`w-full text-left px-3.5 py-3 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                  isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-neutral-100'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold">{rt.name}</span>
                    <span className={`text-[10px] font-mono uppercase ${rt.available ? 'text-emerald-500' : mutedCls}`}>
                      {rt.available ? 'Ready' : 'Host needed'}
                    </span>
                  </div>
                  <p className={`text-[11px] mt-0.5 leading-snug ${mutedCls}`}>{rt.description}</p>
                </div>
                {active && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
              </button>
            );
          })}
        </div>

        {(sandboxNotice || sandbox?.smolvm.reason) && (
          <p className={`text-xs leading-relaxed ${mutedCls}`}>
            {sandboxNotice || sandbox?.smolvm.reason}
          </p>
        )}

        <div className={`rounded-xl border p-3.5 space-y-2 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">Run SmolVM host (Desktop, Android &amp; iOS bridge)</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(setupSnippet);
                setCopiedCmd(true);
                setTimeout(() => setCopiedCmd(false), 1800);
              }}
              className={`h-7 px-2.5 rounded-md border text-[11px] inline-flex items-center gap-1 cursor-pointer ${secondaryBtn}`}
            >
              {copiedCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className={`text-[11px] font-mono overflow-x-auto px-2.5 py-2 rounded-lg border ${inputCls}`}>
            {setupSnippet}
          </pre>
          <p className={`text-[11px] leading-relaxed ${mutedCls}`}>
            {sandbox?.smolvm.mobileBridgeNote ||
              'On Android and iOS builds, connect the app to a desktop or cloud host running smolvm via SMOLVM_SERVER_URL.'}
          </p>
        </div>
      </section>
    </div>
  );
};

export default AgentRuntimePanel;
