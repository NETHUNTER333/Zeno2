import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiBase';
import { connectGoogleWorkspace } from '../lib/auth';
import { getAuthHeaders } from '../lib/firebase';
import { hasWorkspaceAccessToken } from '../lib/workspaceToken';
import {
  AutomationsStore,
  initAutomationsCloudSync,
  type AutomationLog,
  type AutomationRule,
} from '../lib/automationsStore';
import { MathMarkdown } from './MathMarkdown';

type HubTab = 'connectors' | 'automations' | 'tools' | 'activity';
type CategoryFilter = 'all' | 'popular' | 'productivity' | 'crm' | 'study' | 'dev' | 'communication';

interface ComposioToolItem {
  slug: string;
  name: string;
  toolkit: string;
  description: string;
  requiresApproval: boolean;
}

interface ConnectorItem {
  slug: string;
  composioToolkit: string;
  name: string;
  category: 'productivity' | 'crm' | 'dev' | 'communication' | 'study';
  description: string;
  authMode: 'composio' | 'google_workspace';
  sampleActions: string[];
  popular?: boolean;
  status: 'connected' | 'pending' | 'disconnected';
  connectedAccountId?: string;
}

interface AutomationTemplate {
  id: string;
  title: string;
  category: 'study' | 'work' | 'crm' | 'daily';
  triggerLabel: string;
  connectors: string[];
  prompt: string;
  requiresApproval: boolean;
}

interface AutomationsPageProps {
  isDark?: boolean;
  onBack: () => void;
  onRunInChat?: (prompt: string) => void;
}

const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  all: 'All',
  popular: 'Popular',
  crm: 'CRM & Sales',
  study: 'Study',
  productivity: 'Workspace',
  dev: 'Dev',
  communication: 'Chat',
};

function formatDateShort(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function safeHttpsHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function safeJson(res: Response): Promise<{ ok: boolean; data: any; error?: string }> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const txt = await res.text();
  if (ct.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(txt)) {
    return { ok: false, data: null, error: 'Server is restarting or busy. Please try again.' };
  }
  try {
    return { ok: true, data: txt ? JSON.parse(txt) : null };
  } catch {
    return { ok: false, data: null, error: 'Could not read response from server.' };
  }
}

export const AutomationsPage: React.FC<AutomationsPageProps> = ({
  isDark = true,
  onBack,
  onRunInChat,
}) => {
  const [tab, setTab] = useState<HubTab>('connectors');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Backend connector state
  const [loadingApps, setLoadingApps] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [apps, setApps] = useState<ConnectorItem[]>([]);
  const [templates, setTemplates] = useState<AutomationTemplate[]>([]);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingOAuth, setPendingOAuth] = useState<{ name: string; url: string } | null>(null);

  // Store-backed rules & logs
  const [storeVersion, setStoreVersion] = useState(0);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [activeOutput, setActiveOutput] = useState<AutomationLog | null>(null);
  const [approvalPrompt, setApprovalPrompt] = useState<{
    ruleId?: string;
    title: string;
    prompt: string;
    connectors: string[];
  } | null>(null);

  // Custom automation composer modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTrigger, setDraftTrigger] = useState('On demand');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftConnectors, setDraftConnectors] = useState<string[]>(['gmail']);
  const [draftApproval, setDraftApproval] = useState(true);

  // Live Composio v3 Tools runner
  const [toolSearch, setToolSearch] = useState('');
  const [toolToolkit, setToolToolkit] = useState('hackernews');
  const [loadingTools, setLoadingTools] = useState(false);
  const [composioTools, setComposioTools] = useState<ComposioToolItem[]>([]);
  const [selectedToolSlug, setSelectedToolSlug] = useState('HACKERNEWS_GET_UPDATES');
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [runningTool, setRunningTool] = useState(false);
  const [toolOutput, setToolOutput] = useState<{
    ok: boolean;
    toolSlug: string;
    latencyMs?: number;
    data?: unknown;
    error?: string;
  } | null>(null);
  const [pendingToolApproval, setPendingToolApproval] = useState<{
    toolSlug: string;
    args: Record<string, unknown>;
  } | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 4200);
  };

  useEffect(() => {
    initAutomationsCloudSync();
    const onUpdate = () => setStoreVersion((v) => v + 1);
    window.addEventListener('kinich-automations-updated', onUpdate);
    return () => window.removeEventListener('kinich-automations-updated', onUpdate);
  }, []);

  const rules = useMemo<AutomationRule[]>(() => AutomationsStore.getRules(), [storeVersion]);
  const logs = useMemo<AutomationLog[]>(() => AutomationsStore.getLogs(), [storeVersion]);

  const loadApps = async () => {
    setLoadingApps(true);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/automations/apps', { headers });
      const parsed = await safeJson(res);
      if (parsed.ok && parsed.data?.ok) {
        setConfigured(Boolean(parsed.data.configured));
        setApps(Array.isArray(parsed.data.apps) ? parsed.data.apps : []);
        setTemplates(Array.isArray(parsed.data.templates) ? parsed.data.templates : []);
      } else {
        showNotice(parsed.error || parsed.data?.error || 'Could not load connectors.');
      }
    } catch {
      showNotice('Could not reach backend connectors service.');
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    void loadApps();
  }, []);

  const loadTools = async (toolkitOverride?: string, queryOverride?: string) => {
    setLoadingTools(true);
    try {
      const headers = await getAuthHeaders();
      const params = new URLSearchParams();
      const tk = (toolkitOverride ?? toolToolkit).trim();
      const q = (queryOverride ?? toolSearch).trim();
      if (tk && tk !== 'all') params.set('toolkit', tk);
      if (q) params.set('q', q);
      params.set('limit', '18');
      const res = await apiFetch(`/api/automations/tools?${params.toString()}`, { headers });
      const parsed = await safeJson(res);
      if (parsed.ok && parsed.data?.ok) {
        setComposioTools(Array.isArray(parsed.data.tools) ? parsed.data.tools : []);
        if (parsed.data.message && !parsed.data.configured) {
          showNotice(parsed.data.message);
        }
      } else {
        showNotice(parsed.error || parsed.data?.error || 'Could not load Composio tools.');
      }
    } catch {
      showNotice('Could not reach backend Composio tools endpoint.');
    } finally {
      setLoadingTools(false);
    }
  };

  useEffect(() => {
    if (tab === 'tools' && composioTools.length === 0) {
      void loadTools('hackernews', '');
    }
  }, [tab]);

  const executeComposioTool = async (
    slugOverride?: string,
    argsOverride?: Record<string, unknown>,
    approved = false
  ) => {
    const slug = (slugOverride ?? selectedToolSlug).trim().toUpperCase();
    if (!slug) return;
    let parsedArgs: Record<string, unknown> = {};
    if (argsOverride) {
      parsedArgs = argsOverride;
    } else {
      try {
        const raw = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          showNotice('Arguments must be a JSON object (e.g. {}).');
          return;
        }
        parsedArgs = raw as Record<string, unknown>;
      } catch {
        showNotice('Invalid JSON in arguments box.');
        return;
      }
    }

    setRunningTool(true);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/automations/tools/execute', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolSlug: slug, arguments: parsedArgs, approved }),
      });
      const parsed = await safeJson(res);
      if (res.status === 409 && parsed.data?.requiresApproval) {
        setPendingToolApproval({ toolSlug: slug, args: parsedArgs });
        return;
      }
      setPendingToolApproval(null);
      if (parsed.ok && parsed.data) {
        setToolOutput({
          ok: Boolean(parsed.data.ok),
          toolSlug: slug,
          latencyMs: parsed.data.latencyMs,
          data: parsed.data.data,
          error: parsed.data.error,
        });
        AutomationsStore.recordLog({
          title: `Tool: ${slug}`,
          connectors: [toolToolkit || 'composio'],
          status: parsed.data.ok ? 'completed' : 'failed',
          summary: parsed.data.ok
            ? `Executed \`${slug}\` in ${parsed.data.latencyMs ?? 0}ms.`
            : parsed.data.error || `Execution failed for ${slug}.`,
          ranAt: Date.now(),
        });
      } else {
        setToolOutput({
          ok: false,
          toolSlug: slug,
          error: parsed.error || parsed.data?.error || `Could not execute ${slug}.`,
        });
      }
    } catch {
      setToolOutput({
        ok: false,
        toolSlug: slug,
        error: 'Could not reach backend tool runner.',
      });
    } finally {
      setRunningTool(false);
    }
  };

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apps.filter((a) => {
      if (category === 'popular' && !a.popular) return false;
      if (category !== 'all' && category !== 'popular' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [apps, category, searchQuery]);

  const connectedCount = useMemo(
    () => apps.filter((a) => a.status === 'connected').length,
    [apps]
  );

  const handleConnectApp = async (item: ConnectorItem) => {
    setBusySlug(item.slug);
    setPendingOAuth(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/automations/apps/${encodeURIComponent(item.slug)}/connect`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callbackUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
        }),
      });
      const parsed = await safeJson(res);
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        if (parsed.data?.requiresSecret) {
          showNotice('Set COMPOSIO_API_KEY in Settings → Secrets on the server to enable OAuth links.');
        } else {
          showNotice(parsed.error || parsed.data?.error || `Could not start ${item.name} connection.`);
        }
        return;
      }

      const safeUrl = safeHttpsHref(parsed.data.redirectUrl);
      if (safeUrl) {
        setPendingOAuth({ name: item.name, url: safeUrl });
        showNotice(`Authorization link ready for ${item.name}. Tap "Open login" below to finish connecting.`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (parsed.data?.status === 'connected') {
        showNotice(parsed.data?.message || `${item.name} is already connected.`);
      } else if (parsed.data?.message) {
        showNotice(parsed.data.message);
      }
      void loadApps();
    } catch {
      showNotice(`Failed to connect ${item.name}.`);
    } finally {
      setBusySlug(null);
    }
  };

  const handleDisconnectApp = async (item: ConnectorItem) => {
    setBusySlug(item.slug);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/automations/apps/${encodeURIComponent(item.slug)}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await safeJson(res);
      if (parsed.ok && res.ok && parsed.data?.ok) {
        showNotice(`Disconnected ${item.name}.`);
        void loadApps();
      } else {
        showNotice(parsed.error || parsed.data?.error || `Could not disconnect ${item.name}.`);
      }
    } catch {
      showNotice(`Could not disconnect ${item.name}.`);
    } finally {
      setBusySlug(null);
    }
  };

  const handleConnectGoogleWorkspace = async () => {
    setBusySlug('google-workspace');
    try {
      const result = await connectGoogleWorkspace({ forceConsent: true });
      if (result.connected && result.accessToken) {
        showNotice('Google Workspace connected for Calendar, Gmail, Tasks & Drive.');
      } else {
        showNotice(result.error || 'Google Workspace sign-in did not complete.');
      }
    } catch (err: any) {
      showNotice(err?.message || 'Could not connect Google Workspace.');
    } finally {
      setBusySlug(null);
    }
  };

  const executeAutomation = async (
    payload: { ruleId?: string; title: string; prompt: string; connectors: string[] },
    approved = false
  ) => {
    const key = payload.ruleId || payload.title;
    setRunningId(key);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/automations/run', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, approved }),
      });
      const parsed = await safeJson(res);
      if (res.status === 409 && parsed.data?.requiresApproval) {
        setApprovalPrompt(payload);
        return;
      }
      if (!parsed.ok || !res.ok || !parsed.data?.ok) {
        const failLog = AutomationsStore.recordLog({
          ruleId: payload.ruleId,
          title: payload.title,
          connectors: payload.connectors,
          status: 'failed',
          summary: parsed.error || parsed.data?.error || 'Execution failed.',
          ranAt: Date.now(),
        });
        setActiveOutput(failLog);
        showNotice(failLog.summary);
        return;
      }

      if (payload.ruleId) AutomationsStore.markRuleRan(payload.ruleId);
      const savedLog = AutomationsStore.recordLog({
        ruleId: payload.ruleId,
        title: payload.title,
        connectors: payload.connectors,
        status: parsed.data.status === 'completed' ? 'completed' : 'needs_connection',
        summary: parsed.data.summary || 'Finished.',
        ranAt: parsed.data.ranAt || Date.now(),
      });
      setActiveOutput(savedLog);
      setApprovalPrompt(null);
    } catch {
      showNotice('Could not run automation right now.');
    } finally {
      setRunningId(null);
    }
  };

  const handleSaveCustomRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftTitle.trim().length < 2 || draftPrompt.trim().length < 4) return;
    AutomationsStore.saveRule({
      title: draftTitle.trim(),
      triggerLabel: draftTrigger.trim() || 'On demand',
      connectors: draftConnectors,
      prompt: draftPrompt.trim(),
      requiresApproval: draftApproval,
    });
    setDraftTitle('');
    setDraftPrompt('');
    setDraftTrigger('On demand');
    setShowCreateModal(false);
    setTab('automations');
    showNotice('Automation saved and synced.');
  };

  const handleAddTemplate = (tpl: AutomationTemplate) => {
    AutomationsStore.saveRule({
      id: tpl.id,
      title: tpl.title,
      triggerLabel: tpl.triggerLabel,
      connectors: tpl.connectors,
      prompt: tpl.prompt,
      requiresApproval: tpl.requiresApproval,
    });
    showNotice(`Added "${tpl.title}" to your automations.`);
  };

  // Theme tokens matching Exam Agent (strict monochrome, calm, rounded)
  const bgPage = isDark ? 'bg-[#09090b] text-zinc-100' : 'bg-[#fafafa] text-zinc-900';
  const surface = isDark ? 'bg-[#121215] border-white/[0.08]' : 'bg-white border-black/[0.07]';
  const surfaceSubtle = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.035]';
  const borderHair = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const primaryBtn = isDark
    ? 'bg-white text-zinc-950 hover:bg-zinc-200'
    : 'bg-zinc-900 text-white hover:bg-zinc-800';
  const secondaryBtn = isDark
    ? 'bg-white/[0.06] text-zinc-100 hover:bg-white/[0.11] border border-white/[0.08]'
    : 'bg-white text-zinc-900 hover:bg-zinc-100 border border-black/[0.09]';
  const inputCls = isDark
    ? 'bg-[#121215] border-white/[0.1] text-zinc-100 placeholder:text-zinc-500 focus:border-white/30'
    : 'bg-white border-black/[0.1] text-zinc-900 placeholder:text-zinc-400 focus:border-black/30';

  const workspaceConnected = hasWorkspaceAccessToken();

  return (
    <div className={`min-h-dvh w-full flex flex-col ${bgPage}`}>
      {/* Sticky Minimal Header */}
      <header
        className={`sticky top-0 z-20 border-b ${
          isDark ? 'bg-[#09090b]/90 border-white/[0.07]' : 'bg-[#fafafa]/90 border-black/[0.07]'
        }`}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-2.5 sm:py-0 sm:h-14 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark ? 'hover:bg-white/[0.08] text-zinc-200' : 'hover:bg-black/[0.06] text-zinc-800'
              }`}
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
            </button>
            <h1 className="text-[15px] font-semibold tracking-tight whitespace-nowrap">
              Automations
            </h1>
          </div>

          <nav
            aria-label="Automations views"
            className={`inline-flex items-center p-1 rounded-full overflow-x-auto w-full sm:w-auto max-w-full ${surfaceSubtle}`}
          >
            {(
              [
                { id: 'connectors', label: 'Connectors' },
                { id: 'automations', label: 'Automations' },
                { id: 'tools', label: 'Tools' },
                { id: 'activity', label: 'Activity' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex-1 sm:flex-none px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? isDark
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'bg-zinc-900 text-white shadow-sm'
                    : `${muted} hover:text-current`
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-9 space-y-8 pb-20">
        {notice && (
          <div className={`rounded-2xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-2 ${surface}`}>
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className={`cursor-pointer ${muted}`} aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {pendingOAuth && (
          <div className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${surface}`}>
            <div className="space-y-0.5">
              <div className="text-sm font-medium">Finish connecting {pendingOAuth.name}</div>
              <p className={`text-xs ${muted}`}>
                Authorize securely through Composio, then tap Refresh once done.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={pendingOAuth.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 ${primaryBtn}`}
              >
                <span>Open login</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setPendingOAuth(null);
                  void loadApps();
                }}
                className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
              >
                Refresh
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 1: CONNECTORS & ADD-ONS                                  */}
        {/* ============================================================ */}
        {tab === 'connectors' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Connectors &amp; add-ons
                </h2>
                <p className={`text-sm ${muted}`}>
                  All app connections and tokens are managed on the backend. Connect once and run workflows across chat and study tools.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadApps()}
                disabled={loadingApps}
                className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer ${secondaryBtn}`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingApps ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Quiet Backend Summary Strip */}
            <div className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${surface}`}>
              <div className={`text-xs tabular-nums ${muted}`}>
                {[
                  `${apps.length} connectors`,
                  `${connectedCount} connected via Composio`,
                  workspaceConnected ? 'Google Workspace active' : 'Google Workspace ready',
                  configured ? 'Server key active' : 'Set COMPOSIO_API_KEY in Secrets to enable OAuth',
                ].join(' · ')}
              </div>
              <button
                type="button"
                onClick={() => void handleConnectGoogleWorkspace()}
                disabled={busySlug === 'google-workspace'}
                className={`h-9 px-4 rounded-full text-xs font-medium shrink-0 cursor-pointer ${
                  workspaceConnected ? secondaryBtn : primaryBtn
                }`}
              >
                {busySlug === 'google-workspace'
                  ? 'Connecting...'
                  : workspaceConnected
                  ? 'Reconnect Google Workspace'
                  : 'Connect Google Workspace'}
              </button>
            </div>

            {/* Search & Category Filter */}
            <div className="space-y-3">
              <div className={`rounded-full border px-4 h-11 flex items-center gap-2.5 ${inputCls}`}>
                <Search className={`w-4 h-4 shrink-0 ${muted}`} strokeWidth={1.6} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Gmail, Salesforce, Notion, GitHub, Slack..."
                  className="flex-1 min-w-0 bg-transparent outline-none text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(CATEGORY_LABELS) as CategoryFilter[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategory(key)}
                    className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                      category === key
                        ? isDark
                          ? 'bg-white text-zinc-950 font-medium'
                          : 'bg-zinc-900 text-white font-medium'
                        : `${surfaceSubtle} ${muted} hover:text-current`
                    }`}
                  >
                    {CATEGORY_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>

            {loadingApps && apps.length === 0 ? (
              <div className={`rounded-3xl border p-10 flex items-center justify-center gap-2 text-sm ${surface} ${muted}`}>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading connectors...</span>
              </div>
            ) : filteredApps.length === 0 ? (
              <p className={`text-sm px-1 ${muted}`}>No connectors match this filter.</p>
            ) : (
              <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                {filteredApps.map((item) => {
                  const isConnected = item.status === 'connected';
                  const isBusy = busySlug === item.slug;
                  return (
                    <div
                      key={item.slug}
                      className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="text-sm font-medium">
                          {item.name}
                          <span className={`ml-2 text-[11px] font-normal ${muted}`}>
                            · {CATEGORY_LABELS[item.category]}
                            {isConnected ? ' · Connected' : item.status === 'pending' ? ' · Pending login' : ''}
                          </span>
                        </div>
                        <p className={`text-xs leading-relaxed ${muted}`}>{item.description}</p>
                        <div className={`text-[11px] ${muted}`}>
                          {item.sampleActions.join(' · ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isConnected ? (
                          <button
                            type="button"
                            onClick={() => void handleDisconnectApp(item)}
                            disabled={isBusy}
                            className={`h-8 px-4 rounded-full text-xs font-medium cursor-pointer disabled:opacity-40 ${secondaryBtn}`}
                          >
                            {isBusy ? 'Removing...' : 'Disconnect'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleConnectApp(item)}
                            disabled={isBusy}
                            className={`h-8 px-4 rounded-full text-xs font-medium cursor-pointer disabled:opacity-40 ${primaryBtn}`}
                          >
                            {isBusy ? 'Starting...' : 'Connect'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 2: AUTOMATIONS & STUDY/CRM ADD-ONS                       */}
        {/* ============================================================ */}
        {tab === 'automations' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Automations</h2>
                <p className={`text-sm ${muted}`}>
                  One-tap workflows across your connected apps. Actions that send, post, or create records always ask first.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className={`h-9 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer ${primaryBtn}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New automation</span>
              </button>
            </div>

            {/* Active Output Preview */}
            {activeOutput && (
              <section className={`rounded-3xl border p-6 space-y-3 ${surface}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`text-[11px] tabular-nums ${muted}`}>
                      {activeOutput.status === 'completed' ? 'Completed' : activeOutput.status === 'needs_connection' ? 'Needs connector login' : 'Failed'} · {formatDateShort(activeOutput.ranAt)}
                    </div>
                    <h3 className="text-sm font-semibold truncate">{activeOutput.title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveOutput(null)}
                    className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${secondaryBtn}`}
                    aria-label="Close result"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className={`text-sm leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                  <MathMarkdown content={activeOutput.summary} isDark={isDark} />
                </div>
              </section>
            )}

            {/* Saved Automations */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold tracking-tight px-1">
                Your automations ({rules.length})
              </h3>
              {rules.length === 0 ? (
                <div className={`rounded-3xl border p-8 text-center text-sm ${surface} ${muted}`}>
                  Add a recipe below or create a custom automation.
                </div>
              ) : (
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {rules.map((rule) => {
                    const isRunning = runningId === rule.id;
                    return (
                      <div key={rule.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1 flex-1">
                          <div className="text-sm font-medium">
                            {rule.title}
                            <span className={`ml-2 text-[11px] font-normal ${muted}`}>
                              · {rule.triggerLabel}
                              {rule.lastRunAt ? ` · Last run ${formatDateShort(rule.lastRunAt)}` : ''}
                            </span>
                          </div>
                          <p className={`text-xs leading-relaxed ${muted}`}>{rule.prompt}</p>
                          <div className={`text-[11px] ${muted}`}>
                            Uses: {rule.connectors.join(', ') || 'Assistant'}
                            {rule.requiresApproval ? ' · Asks before write actions' : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void executeAutomation({
                                ruleId: rule.id,
                                title: rule.title,
                                prompt: rule.prompt,
                                connectors: rule.connectors,
                              })
                            }
                            disabled={isRunning}
                            className={`h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${primaryBtn}`}
                          >
                            {isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                            <span>{isRunning ? 'Running...' : 'Run'}</span>
                          </button>
                          {onRunInChat && (
                            <button
                              type="button"
                              onClick={() => onRunInChat(rule.prompt)}
                              className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                            >
                              Chat
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => AutomationsStore.deleteRule(rule.id)}
                            className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${muted} hover:text-current`}
                            aria-label="Delete automation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Ready-made Recipes */}
            {templates.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-base font-semibold tracking-tight px-1">Starter add-ons</h3>
                <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                  {templates.map((tpl) => {
                    const added = rules.some((r) => r.id === tpl.id);
                    return (
                      <div key={tpl.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1 flex-1">
                          <div className="text-sm font-medium">
                            {tpl.title}
                            <span className={`ml-2 text-[11px] font-normal ${muted}`}>
                              · {tpl.triggerLabel}
                            </span>
                          </div>
                          <p className={`text-xs leading-relaxed ${muted}`}>{tpl.prompt}</p>
                          <div className={`text-[11px] ${muted}`}>
                            Apps: {tpl.connectors.join(', ')}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void executeAutomation({
                                title: tpl.title,
                                prompt: tpl.prompt,
                                connectors: tpl.connectors,
                              })
                            }
                            disabled={runningId === tpl.title}
                            className={`h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
                          >
                            {runningId === tpl.title ? 'Running...' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddTemplate(tpl)}
                            disabled={added}
                            className={`h-8 px-4 rounded-full text-xs font-medium cursor-pointer disabled:opacity-45 ${
                              added ? secondaryBtn : primaryBtn
                            }`}
                          >
                            {added ? 'Added' : 'Add'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 3: LIVE COMPOSIO V3 TOOL RUNNER                          */}
        {/* ============================================================ */}
        {tab === 'tools' && (
          <div className="space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Tools</h2>
              <p className={`text-sm ${muted}`}>
                Browse real Composio v3 tools and execute your first verified tool call directly from the backend.
              </p>
            </div>

            <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${surface}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Run a tool call</h3>
                  <p className={`text-xs ${muted}`}>
                    Start with <span className="font-mono">HACKERNEWS_GET_UPDATES</span> (no OAuth login needed) or pick any tool below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedToolSlug('HACKERNEWS_GET_UPDATES');
                    setToolArgsJson('{}');
                    void executeComposioTool('HACKERNEWS_GET_UPDATES', {});
                  }}
                  disabled={runningTool}
                  className={`h-8 px-3.5 rounded-full text-xs font-medium self-start sm:self-auto shrink-0 cursor-pointer disabled:opacity-40 ${secondaryBtn}`}
                >
                  Quick test: HN
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 space-y-1 block">
                  <span className={`text-xs font-medium ${muted}`}>Tool slug</span>
                  <input
                    type="text"
                    value={selectedToolSlug}
                    onChange={(e) => setSelectedToolSlug(e.target.value.toUpperCase())}
                    placeholder="HACKERNEWS_GET_UPDATES"
                    className={`w-full rounded-2xl border px-3.5 h-10 text-xs font-mono outline-none ${inputCls}`}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={runningTool || !selectedToolSlug.trim()}
                    onClick={() => void executeComposioTool()}
                    className={`w-full h-10 px-4 rounded-2xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${primaryBtn}`}
                  >
                    {runningTool ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{runningTool ? 'Calling...' : 'Run tool'}</span>
                  </button>
                </div>
              </div>

              <label className="space-y-1 block">
                <span className={`text-xs font-medium ${muted}`}>Arguments (JSON)</span>
                <textarea
                  rows={2}
                  value={toolArgsJson}
                  onChange={(e) => setToolArgsJson(e.target.value)}
                  placeholder="{}"
                  className={`w-full rounded-2xl border px-3.5 py-2 text-xs font-mono outline-none resize-y ${inputCls}`}
                />
              </label>

              {toolOutput && (
                <div className={`rounded-2xl border p-4 space-y-2 ${surfaceSubtle} ${borderHair}`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium truncate">
                      {toolOutput.toolSlug} · {toolOutput.ok ? 'Success' : 'Failed'}
                    </span>
                    {typeof toolOutput.latencyMs === 'number' && (
                      <span className={`tabular-nums shrink-0 ${muted}`}>{toolOutput.latencyMs}ms</span>
                    )}
                  </div>
                  {toolOutput.error ? (
                    <p className={`text-xs leading-relaxed ${muted}`}>{toolOutput.error}</p>
                  ) : (
                    <pre className="text-[11px] font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-words opacity-90">
                      {JSON.stringify(toolOutput.data, null, 2)?.slice(0, 3500)}
                    </pre>
                  )}
                </div>
              )}
            </section>

            <div className="space-y-3">
              <div className="flex gap-2">
                <div className={`flex-1 rounded-full border px-4 h-10 flex items-center gap-2.5 ${inputCls}`}>
                  <Search className={`w-4 h-4 shrink-0 ${muted}`} strokeWidth={1.6} />
                  <input
                    type="text"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadTools();
                    }}
                    placeholder="Search tools (e.g. frontpage, issue, email, lead)"
                    className="flex-1 min-w-0 bg-transparent outline-none text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadTools()}
                  disabled={loadingTools}
                  className={`h-10 px-4 rounded-full text-xs font-medium shrink-0 cursor-pointer disabled:opacity-45 ${primaryBtn}`}
                >
                  {loadingTools ? 'Loading...' : 'Search'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'hackernews', label: 'Hacker News' },
                  { id: 'github', label: 'GitHub' },
                  { id: 'gmail', label: 'Gmail' },
                  { id: 'googlecalendar', label: 'Calendar' },
                  { id: 'slack', label: 'Slack' },
                  { id: 'salesforce', label: 'Salesforce' },
                  { id: 'notion', label: 'Notion' },
                ].map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => {
                      setToolToolkit(tk.id);
                      void loadTools(tk.id, toolSearch);
                    }}
                    className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                      toolToolkit === tk.id ? primaryBtn : `${surfaceSubtle} ${muted} hover:text-current`
                    }`}
                  >
                    {tk.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingTools ? (
              <div className={`rounded-3xl border p-8 flex items-center justify-center gap-2 text-xs ${surface} ${muted}`}>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Fetching tools from Composio...</span>
              </div>
            ) : composioTools.length === 0 ? (
              <div className={`rounded-3xl border p-8 text-center text-xs ${surface} ${muted}`}>
                {configured
                  ? 'No tools found for this filter. Try another toolkit or search term.'
                  : 'Add a project COMPOSIO_API_KEY (ak_...) in Settings → Secrets to browse and run live Composio tools.'}
              </div>
            ) : (
              <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                {composioTools.map((t) => (
                  <div key={t.slug} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5 flex-1">
                      <div className="text-xs font-mono font-semibold truncate">
                        {t.slug}
                        {t.requiresApproval && (
                          <span className={`ml-2 font-sans font-normal text-[11px] ${muted}`}>· asks first</span>
                        )}
                      </div>
                      <p className={`text-xs leading-relaxed ${muted}`}>{t.description || t.name}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedToolSlug(t.slug);
                        setToolArgsJson('{}');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`h-8 px-3.5 rounded-full text-xs font-medium shrink-0 self-start sm:self-auto cursor-pointer ${secondaryBtn}`}
                    >
                      Select
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 4: ACTIVITY LOG                                          */}
        {/* ============================================================ */}
        {tab === 'activity' && (
          <div className="space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Activity</h2>
              <p className={`text-sm ${muted}`}>
                Recent automation runs synced to your account.
              </p>
            </div>

            {logs.length === 0 ? (
              <div className={`rounded-3xl border p-10 text-center text-sm ${surface} ${muted}`}>
                No automation runs yet.
              </div>
            ) : (
              <div className={`rounded-3xl border divide-y ${surface} ${borderHair}`}>
                {logs.map((entry) => (
                  <div key={entry.id} className="p-4 sm:p-5 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-medium truncate">{entry.title}</div>
                      <span className={`text-[11px] tabular-nums shrink-0 ${muted}`}>
                        {entry.status === 'completed'
                          ? 'Completed'
                          : entry.status === 'needs_connection'
                          ? 'Needs login'
                          : 'Failed'}{' '}
                        · {formatDateShort(entry.ranAt)}
                      </span>
                    </div>
                    <div className={`text-xs leading-relaxed ${muted}`}>
                      <MathMarkdown content={entry.summary} isDark={isDark} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Write-Action Approval Popup */}
      {approvalPrompt && (
        <div
          className="fixed inset-0 z-[140] bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setApprovalPrompt(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-6 space-y-4 ${surface}`}
          >
            <h3 className="text-base font-semibold tracking-tight">Confirm external action</h3>
            <p className={`text-xs leading-relaxed ${muted}`}>
              <strong>{approvalPrompt.title}</strong> may write or send updates via{' '}
              {approvalPrompt.connectors.join(', ') || 'your connected apps'}. Continue?
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setApprovalPrompt(null)}
                className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeAutomation(approvalPrompt, true)}
                className={`h-9 px-5 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
              >
                Run now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Write-Tool Execution Approval Popup */}
      {pendingToolApproval && (
        <div
          className="fixed inset-0 z-[140] bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setPendingToolApproval(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-6 space-y-4 ${surface}`}
          >
            <h3 className="text-base font-semibold tracking-tight">Confirm tool execution</h3>
            <p className={`text-xs leading-relaxed ${muted}`}>
              <span className="font-mono">{pendingToolApproval.toolSlug}</span> may write, send, or modify external records. Run it now?
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingToolApproval(null)}
                className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  void executeComposioTool(
                    pendingToolApproval.toolSlug,
                    pendingToolApproval.args,
                    true
                  )
                }
                className={`h-9 px-5 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
              >
                Execute now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Automation Composer Popup */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[140] bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleSaveCustomRule}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border p-6 space-y-4 ${surface}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold tracking-tight">New automation</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className={`size-8 rounded-full inline-flex items-center justify-center cursor-pointer ${secondaryBtn}`}
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className={`text-xs font-medium ${muted}`}>Name</span>
                <input
                  required
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="e.g. Daily CRM digest"
                  className={`w-full rounded-2xl border px-3.5 py-2 text-sm outline-none ${inputCls}`}
                />
              </label>
              <label className="space-y-1 block">
                <span className={`text-xs font-medium ${muted}`}>Schedule label</span>
                <input
                  type="text"
                  value={draftTrigger}
                  onChange={(e) => setDraftTrigger(e.target.value)}
                  placeholder="On demand, Daily, Weekly"
                  className={`w-full rounded-2xl border px-3.5 py-2 text-sm outline-none ${inputCls}`}
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className={`text-xs font-medium block ${muted}`}>Connectors</span>
              <div className="flex flex-wrap gap-1.5">
                {apps.slice(0, 12).map((a) => {
                  const active = draftConnectors.includes(a.slug);
                  return (
                    <button
                      key={a.slug}
                      type="button"
                      onClick={() =>
                        setDraftConnectors((prev) =>
                          prev.includes(a.slug) ? prev.filter((x) => x !== a.slug) : [...prev, a.slug].slice(0, 6)
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                        active ? primaryBtn : `${surfaceSubtle} ${muted}`
                      }`}
                    >
                      {a.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="space-y-1 block">
              <span className={`text-xs font-medium ${muted}`}>What should it do?</span>
              <textarea
                required
                rows={4}
                value={draftPrompt}
                onChange={(e) => setDraftPrompt(e.target.value)}
                placeholder="e.g. Pull my open Salesforce opportunities and draft a crisp Slack summary."
                className={`w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none ${inputCls}`}
              />
            </label>

            <label className={`flex items-center gap-2 text-xs cursor-pointer ${muted}`}>
              <input
                type="checkbox"
                checked={draftApproval}
                onChange={(e) => setDraftApproval(e.target.checked)}
                className="accent-zinc-500"
              />
              <span>Ask before sending, posting, or modifying external records</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className={`h-9 px-4 rounded-full text-xs font-medium cursor-pointer ${secondaryBtn}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`h-9 px-5 rounded-full text-xs font-medium cursor-pointer ${primaryBtn}`}
              >
                Save automation
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
