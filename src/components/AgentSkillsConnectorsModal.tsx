import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { connectGoogleWorkspace } from '../lib/auth';
import { getAuthHeaders } from '../lib/firebase';
import {
  getComposioSessionConfig,
  hasWorkspaceAccessToken,
  setComposioSessionConfig,
  subscribeConnectorState,
} from '../lib/workspaceToken';
import { MonidFreeToolsPanel } from './MonidFreeToolsPanel';
import { AgentSwarmControls } from './AgentSwarmControls';
import { AnatomyStudioPanel } from './AnatomyStudioPanel';
import { AgentRuntimePanel } from './AgentRuntimePanel';

export interface AgentSkillItem {
  id: string;
  name: string;
  description: string;
  version: string;
  repository: string;
  triggers: string[];
  recommendedTools: string[];
  instructions: string;
  source: 'disk' | 'installed' | 'catalog';
  enabled: boolean;
  filePath?: string;
  installCommand: string;
}

interface AgentSkillsConnectorsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
  selectedModelName?: string;
  onRunAgentPrompt?: (prompt: string) => void;
}

type ModalTab = 'skills' | 'anatomy' | 'tools' | 'runtime' | 'workspace' | 'mcp';
type DataProvider = 'flovia' | 'mindcase' | 'composio';
type WorkspaceService = 'calendar' | 'gmail' | 'tasks' | 'drive';

const SKILL_TITLE_MAP: Record<string, string> = {
  anatomy: 'Anatomy Isometric Studio',
  'academic-deep-research': 'Academic Research',
  mindcase: 'Web Data (Flovia + Mindcase)',
  'workspace-calendar-gmail': 'Google Workspace',
  'composio-mcp-integrations': 'Composio Automation',
  'stem-exam-mastery': 'STEM & Math Verification',
  'anti-ui-slop-audit': 'Interface Polish Audit',
  'frontend-design': 'Frontend Design',
  'anti-ui-slop': 'UI Cleanliness Audit',
  'elastic-rag-search': 'Hybrid Search & RAG',
  'composio-workspace-automation': 'Workflow Automation',
  'socratic-feynman-tutor': 'Socratic Explainer',
};

const QUICK_PRESETS = [
  { label: 'Frontend Design', cmd: 'npx skills add anthropics/skills --skill frontend-design' },
  { label: 'Hybrid Search', cmd: 'npx skills add elastic/agent-skills --skill elastic-rag-search' },
  { label: 'Mindcase Web Data', cmd: 'https://mindcase.co/skills.md' },
  { label: 'Workflow Automation', cmd: 'npx skills add composiohq/agent-skills --skill composio-workspace-automation' },
];

const WORKSPACE_SERVICES: Array<{
  id: WorkspaceService;
  name: string;
  subtitle: string;
  prompt: string;
}> = [
  {
    id: 'calendar',
    name: 'Calendar',
    subtitle: 'Upcoming events and schedule blocks',
    prompt: 'Check my upcoming Google Calendar events and help me plan my day.',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    subtitle: 'Recent inbox threads and draft replies',
    prompt: 'Check my recent Gmail messages for important updates.',
  },
  {
    id: 'tasks',
    name: 'Tasks',
    subtitle: 'Current to-dos organized by priority',
    prompt: 'List my current Google Tasks and organize them by priority.',
  },
  {
    id: 'drive',
    name: 'Drive',
    subtitle: 'Recent documents, notes, and PDFs',
    prompt: 'Search my Google Drive for recent notes and documents.',
  },
];

function formatSkillTitle(skill: AgentSkillItem): string {
  if (SKILL_TITLE_MAP[skill.id]) return SKILL_TITLE_MAP[skill.id];
  return skill.name
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function cleanModelLabel(raw?: string): string {
  if (!raw) return 'Default Model';
  return raw.replace(/\s*\([^)]+\)\s*$/, '').trim() || raw;
}

function summarizePreview(data: any): { error?: string; lines: string[] } {
  if (!data) return { lines: [] };
  if (data.ok === false || data.error) {
    return { error: String(data.error || 'Connect Google Workspace first to preview live data.'), lines: [] };
  }
  const items = data.events || data.messages || data.tasks || data.files || data.items || [];
  if (Array.isArray(items) && items.length > 0) {
    return {
      lines: items.slice(0, 5).map((item: any) => {
        const primary = item.summary || item.subject || item.title || item.name || 'Untitled item';
        const secondary = item.start?.dateTime || item.start || item.from || item.due || item.mimeType || '';
        return secondary ? `${primary} · ${String(secondary).slice(0, 42)}` : String(primary);
      }),
    };
  }
  return { lines: ['No recent items found.'] };
}

export const AgentSkillsConnectorsModal: React.FC<AgentSkillsConnectorsModalProps> = ({
  isOpen,
  onClose,
  isDark = true,
  selectedModelName,
  onRunAgentPrompt,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('skills');
  const [activeProvider, setActiveProvider] = useState<DataProvider>('flovia');

  // Skills state
  const [installedSkills, setInstalledSkills] = useState<AgentSkillItem[]>([]);
  const [catalogSkills, setCatalogSkills] = useState<AgentSkillItem[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [cliInput, setCliInput] = useState('');
  const [showPresets, setShowPresets] = useState(false);
  const [installingSkill, setInstallingSkill] = useState(false);
  const [skillNotice, setSkillNotice] = useState<string | null>(null);

  // Google Workspace state
  const [workspaceConnected, setWorkspaceConnected] = useState<boolean>(() =>
    hasWorkspaceAccessToken()
  );
  const [connectingWorkspace, setConnectingWorkspace] = useState(false);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [previewService, setPreviewService] = useState<WorkspaceService | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);

  // Data & MCP state
  const initialComposio = getComposioSessionConfig();
  const [composioUrl, setComposioUrl] = useState<string>(
    initialComposio.mcpUrl || 'https://connect.composio.dev/mcp'
  );
  const [testingMcp, setTestingMcp] = useState(false);
  const [mcpResult, setMcpResult] = useState<{
    connected: boolean;
    statusMessage: string;
    tools: Array<{ name: string; description: string }>;
    latencyMs?: number;
  } | null>(null);

  // Mindcase search state
  const [mindcaseQuery, setMindcaseQuery] = useState('');
  const [mindcaseSearching, setMindcaseSearching] = useState(false);
  const [mindcaseResults, setMindcaseResults] = useState<
    Array<{ id: string; name: string; description: string }>
  >([]);
  const [mindcaseNotice, setMindcaseNotice] = useState<string | null>(null);

  // Connector health status
  const [floviaConfigured, setFloviaConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    return subscribeConnectorState(() => {
      setWorkspaceConnected(hasWorkspaceAccessToken());
    });
  }, []);

  const fetchModalData = async () => {
    setSkillsLoading(true);
    try {
      const headers = await getAuthHeaders();
      const [skillsRes, statusRes] = await Promise.all([
        fetch('/api/agents/skills', { headers }),
        fetch('/api/agents/connectors/status', { headers }),
      ]);
      const skillsJson = await skillsRes.json().catch(() => null);
      if (skillsJson?.ok) {
        setInstalledSkills(Array.isArray(skillsJson.installed) ? skillsJson.installed : []);
        setCatalogSkills(Array.isArray(skillsJson.catalog) ? skillsJson.catalog : []);
      }
      const statusJson = await statusRes.json().catch(() => null);
      if (statusJson?.ok) {
        setFloviaConfigured(Boolean(statusJson.flovia?.configured));
      }
    } catch {
      // Keep current state cleanly
    } finally {
      setSkillsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void fetchModalData();
      setWorkspaceConnected(hasWorkspaceAccessToken());
    }
  }, [isOpen]);

  const uninstalledCatalog = useMemo(() => {
    const installedIds = new Set(installedSkills.map((s) => s.id));
    return catalogSkills.filter((item) => !installedIds.has(item.id));
  }, [installedSkills, catalogSkills]);

  if (!isOpen) return null;

  const enabledCount = installedSkills.filter((s) => s.enabled).length;

  const handleInstallSkill = async (commandOrRepo: string, skillName?: string) => {
    const trimmed = commandOrRepo.trim();
    if (!trimmed && !skillName) return;
    setInstallingSkill(true);
    setSkillNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agents/skills/install', {
        method: 'POST',
        headers,
        body: JSON.stringify({ commandOrRepo: trimmed, skillName }),
      });
      const data = await res.json();
      if (data?.ok) {
        setInstalledSkills(Array.isArray(data.installed) ? data.installed : []);
        setCliInput('');
        setShowPresets(false);
        setSkillNotice(`Added ${data.skill ? formatSkillTitle(data.skill) : 'skill'}.`);
      } else {
        setSkillNotice(data?.error || 'Could not add skill.');
      }
    } catch {
      setSkillNotice('Network error while adding skill.');
    } finally {
      setInstallingSkill(false);
    }
  };

  const handleToggleSkill = async (skillId: string, enabled: boolean) => {
    setInstalledSkills((prev) =>
      prev.map((item) => (item.id === skillId ? { ...item, enabled } : item))
    );
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agents/skills/toggle', {
        method: 'POST',
        headers,
        body: JSON.stringify({ skillId, enabled }),
      });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.installed)) {
        setInstalledSkills(data.installed);
      }
    } catch {
      // Revert on failure
      void fetchModalData();
    }
  };

  const handleConnectWorkspace = async () => {
    setConnectingWorkspace(true);
    setWorkspaceNotice(null);
    try {
      const outcome = await connectGoogleWorkspace();
      setWorkspaceConnected(outcome.connected);
      if (outcome.connected) {
        setWorkspaceNotice(
          outcome.userEmail ? `Connected as ${outcome.userEmail}.` : 'Google Workspace connected.'
        );
      } else if (outcome.error) {
        setWorkspaceNotice(outcome.error);
      }
    } finally {
      setConnectingWorkspace(false);
    }
  };

  const handlePreviewWorkspace = async (service: WorkspaceService) => {
    setPreviewService(service);
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agents/connectors/workspace/preview', {
        method: 'POST',
        headers,
        body: JSON.stringify({ service, maxResults: 5 }),
      });
      setPreviewData(await res.json());
    } catch {
      setPreviewData({ ok: false, error: 'Could not load preview.' });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleTestMcpEndpoint = async (overrideUrl?: string) => {
    const endpoint = (overrideUrl || composioUrl).trim() || 'https://connect.composio.dev/mcp';
    setTestingMcp(true);
    setMcpResult(null);
    if (!overrideUrl) {
      setComposioSessionConfig({ apiKey: null, mcpUrl: endpoint });
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agents/connectors/composio/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mcpUrl: endpoint,
        }),
      });
      setMcpResult(await res.json());
    } catch {
      setMcpResult({
        connected: false,
        statusMessage: 'Could not reach MCP endpoint.',
        tools: [],
      });
    } finally {
      setTestingMcp(false);
    }
  };

  const handleSearchMindcase = async () => {
    const q = mindcaseQuery.trim();
    if (!q) return;
    setMindcaseSearching(true);
    setMindcaseNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/agents/connectors/mindcase/search?q=${encodeURIComponent(q)}&limit=6`, {
        headers,
      });
      const data = await res.json();
      const rawItems = data?.apis || data?.results || [];
      if (Array.isArray(rawItems) && rawItems.length > 0) {
        setMindcaseResults(
          rawItems.map((item: any, i: number) => ({
            id: String(item.id || item.slug || `api-${i}`),
            name: String(item.name || item.title || item.id || 'API'),
            description: String(item.description || item.summary || 'Structured web data endpoint'),
          }))
        );
      } else {
        setMindcaseResults([]);
        setMindcaseNotice(
          data?.provider === 'flovia'
            ? 'Switched automatically to Flovia for this query.'
            : 'No matching APIs found.'
        );
      }
    } catch {
      setMindcaseNotice('Search unavailable right now. Flovia remains active as default.');
    } finally {
      setMindcaseSearching(false);
    }
  };

  const previewSummary = summarizePreview(previewData);

  // Palette helpers (60-30-10 neutral discipline, full dark/light parity)
  const shellSurface = isDark
    ? 'bg-[#121215] border-white/[0.1] text-neutral-100'
    : 'bg-white border-neutral-200 text-neutral-950';
  const subtleSurface = isDark
    ? 'bg-white/[0.04] border-white/[0.08]'
    : 'bg-neutral-50 border-neutral-200/80';
  const dividerClass = isDark ? 'divide-white/[0.07] border-white/[0.08]' : 'divide-neutral-200/75 border-neutral-200/80';
  const mutedText = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const inputClass = isDark
    ? 'bg-[#0b0b0d] border-white/[0.12] text-neutral-100 placeholder-neutral-500 focus:border-white/30'
    : 'bg-white border-neutral-300 text-neutral-950 placeholder-neutral-400 focus:border-neutral-900';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const secondaryBtn = isDark
    ? 'border-white/[0.12] text-neutral-200 hover:bg-white/[0.07]'
    : 'border-neutral-300 text-neutral-800 hover:bg-neutral-100';

  return (
    <div
      data-testid="agent-skills-connectors-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Skills and Connectors"
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-xl max-h-[88dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden shadow-2xl ${shellSurface}`}
      >
        {/* Mobile sheet handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className={`w-9 h-1 rounded-full ${isDark ? 'bg-white/20' : 'bg-neutral-300'}`} />
        </div>

        {/* Clean Single-Row Header */}
        <div className="px-5 pt-3 sm:pt-4 pb-3 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight truncate">
              Skills &amp; Connectors
            </h2>
            <p className={`text-xs truncate mt-0.5 ${mutedText}`}>
              Model · {cleanModelLabel(selectedModelName)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Skills and Connectors"
            className={`w-10 h-10 -mr-1.5 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isDark ? 'text-neutral-400 hover:bg-white/[0.08] hover:text-white' : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Equal-Width Segmented Tab Switcher (Zero overflow / Zero scrollbars) */}
        <div className="px-5 pb-3.5 shrink-0">
          <div
            role="tablist"
            className={`grid grid-cols-6 gap-1 p-1 rounded-xl ${
              isDark ? 'bg-white/[0.06]' : 'bg-neutral-100'
            }`}
          >
            {(
              [
                { id: 'skills' as const, label: installedSkills.length > 0 ? `Skills·${enabledCount}` : 'Skills' },
                { id: 'anatomy' as const, label: 'Anatomy' },
                { id: 'tools' as const, label: 'Tools' },
                { id: 'runtime' as const, label: 'Memory' },
                { id: 'workspace' as const, label: 'Drive' },
                { id: 'mcp' as const, label: 'MCP' },
              ]
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-medium whitespace-nowrap truncate transition-all cursor-pointer tabular-nums ${
                    active
                      ? isDark
                        ? 'bg-[#222228] text-white shadow-sm'
                        : 'bg-white text-neutral-950 shadow-sm'
                      : isDark
                      ? 'text-neutral-400 hover:text-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          className={`px-4 sm:px-5 pb-6 pt-3.5 border-t overflow-y-auto ultra-slim-scrollbar flex-1 space-y-5 ${
            isDark ? 'border-white/[0.08]' : 'border-neutral-200/80'
          }`}
        >
          {/* TAB 1: SKILLS */}
          {activeTab === 'skills' && (
            <>
              <div className={`p-4 rounded-2xl border ${subtleSurface}`}>
                <AgentSwarmControls isDark={isDark} compact />
              </div>

              {/* Compact Add Skill Bar */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cliInput}
                    onChange={(e) => setCliInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleInstallSkill(cliInput);
                    }}
                    placeholder="Add skill repo, CLI command, or URL"
                    className={`flex-1 min-w-0 h-11 px-3.5 rounded-xl border text-xs outline-none transition-colors ${inputClass}`}
                  />
                  <button
                    type="button"
                    disabled={installingSkill || !cliInput.trim()}
                    onClick={() => handleInstallSkill(cliInput)}
                    className={`h-11 px-4 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default ${primaryBtn}`}
                  >
                    {installingSkill ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Add</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPresets((v) => !v)}
                    className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors ${mutedText} hover:opacity-100`}
                  >
                    <span>Quick presets</span>
                    {showPresets ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {skillNotice && (
                    <span className="text-xs font-medium text-emerald-500 truncate">{skillNotice}</span>
                  )}
                </div>

                {showPresets && (
                  <div className={`rounded-xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                    {QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.cmd}
                        type="button"
                        onClick={() => void handleInstallSkill(preset.cmd)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.05]' : 'hover:bg-neutral-100/80'
                        }`}
                      >
                        <span className="font-medium truncate">{preset.label}</span>
                        <span className={`shrink-0 ${mutedText}`}>Install</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Installed Skills List */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className={`text-xs font-medium ${mutedText}`}>
                    Installed · {enabledCount} of {installedSkills.length} active
                  </h3>
                  {skillsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin opacity-60" />}
                </div>

                {installedSkills.length === 0 && !skillsLoading ? (
                  <div className={`p-4 rounded-xl border text-xs text-center ${subtleSurface} ${mutedText}`}>
                    No skills installed yet. Add one above or pick from the catalog below.
                  </div>
                ) : (
                  <div className={`rounded-2xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                    {installedSkills.map((skill) => (
                      <div key={skill.id} className="px-4 py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium leading-snug truncate">
                            {formatSkillTitle(skill)}
                          </div>
                          <p className={`text-xs leading-relaxed mt-0.5 line-clamp-2 ${mutedText}`}>
                            {skill.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                          {onRunAgentPrompt && (
                            <button
                              type="button"
                              onClick={() => {
                                onRunAgentPrompt(
                                  `/skill:${skill.id} Use ${formatSkillTitle(skill)} to help me with: `
                                );
                                onClose();
                              }}
                              className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${secondaryBtn}`}
                            >
                              Use
                            </button>
                          )}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={skill.enabled}
                            aria-label={`Toggle ${formatSkillTitle(skill)}`}
                            onClick={() => void handleToggleSkill(skill.id, !skill.enabled)}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                              skill.enabled
                                ? isDark
                                  ? 'bg-emerald-500'
                                  : 'bg-neutral-900'
                                : isDark
                                ? 'bg-white/15'
                                : 'bg-neutral-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                                skill.enabled ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Catalog (Uninstalled Only) */}
              {uninstalledCatalog.length > 0 && (
                <section className="space-y-2">
                  <h3 className={`text-xs font-medium ${mutedText}`}>Available to add</h3>
                  <div className={`rounded-2xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                    {uninstalledCatalog.map((item) => (
                      <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{formatSkillTitle(item)}</div>
                          <p className={`text-xs truncate mt-0.5 ${mutedText}`}>{item.description}</p>
                        </div>
                        <button
                          type="button"
                          disabled={installingSkill}
                          onClick={() => void handleInstallSkill(item.installCommand, item.id)}
                          className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${secondaryBtn}`}
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* TAB 2: GOOGLE WORKSPACE */}
          {activeTab === 'workspace' && (
            <>
              {/* Clean Connection Header */}
              <div className={`p-4 rounded-2xl border space-y-3 ${subtleSurface}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Google Workspace</div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${mutedText}`}>
                      {workspaceConnected
                        ? 'Connected for this session. Agents can read your calendar, inbox, tasks, and files.'
                        : 'Connect once to let agents check your schedule, inbox, tasks, and Drive files.'}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 pt-0.5 ${
                      workspaceConnected ? 'text-emerald-500' : mutedText
                    }`}
                  >
                    {workspaceConnected ? 'Connected' : 'Not connected'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={connectingWorkspace}
                  onClick={handleConnectWorkspace}
                  className={`w-full h-11 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${primaryBtn}`}
                >
                  {connectingWorkspace && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{workspaceConnected ? 'Reconnect Google Account' : 'Connect Google Workspace'}</span>
                </button>

                {workspaceNotice && (
                  <p className="text-xs font-medium text-emerald-500">{workspaceNotice}</p>
                )}
              </div>

              {/* Clean Service Rows */}
              <div className={`rounded-2xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                {WORKSPACE_SERVICES.map((svc) => (
                  <div key={svc.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{svc.name}</div>
                      <div className={`text-xs truncate mt-0.5 ${mutedText}`}>{svc.subtitle}</div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePreviewWorkspace(svc.id)}
                        className={`h-9 px-3 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${secondaryBtn}`}
                      >
                        Preview
                      </button>
                      {onRunAgentPrompt && (
                        <button
                          type="button"
                          onClick={() => {
                            onRunAgentPrompt(svc.prompt);
                            onClose();
                          }}
                          className={`h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${primaryBtn}`}
                        >
                          Ask
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Live Preview Box */}
              {previewService && (previewLoading || previewData) && (
                <div className={`p-4 rounded-2xl border space-y-2 ${subtleSurface}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold capitalize">{previewService} preview</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewService(null);
                        setPreviewData(null);
                      }}
                      className={`text-xs cursor-pointer ${mutedText} hover:opacity-100`}
                    >
                      Dismiss
                    </button>
                  </div>
                  {previewLoading ? (
                    <div className={`flex items-center gap-2 text-xs py-1 ${mutedText}`}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading live items...</span>
                    </div>
                  ) : previewSummary.error ? (
                    <p className={`text-xs ${mutedText}`}>{previewSummary.error}</p>
                  ) : (
                    <ul className="space-y-1.5 text-xs">
                      {previewSummary.lines.map((line, idx) => (
                        <li key={idx} className="truncate">
                          {line}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Quiet Privacy Note */}
              <p className={`text-xs leading-relaxed px-1 ${mutedText}`}>
                Access tokens stay in memory only and clear on sign-out. Creating calendar events,
                Gmail drafts, or tasks always asks for your confirmation first.
              </p>
            </>
          )}

          {/* TAB 3: DATA & MCP */}
          {activeTab === 'mcp' && (
            <>
              {/* Clean 3-Provider Segmented Switcher */}
              <div
                className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${
                  isDark ? 'bg-white/[0.06]' : 'bg-neutral-100'
                }`}
              >
                {(
                  [
                    { id: 'flovia' as const, label: 'Flovia' },
                    { id: 'mindcase' as const, label: 'Mindcase' },
                    { id: 'composio' as const, label: 'Composio' },
                  ]
                ).map((prov) => {
                  const active = activeProvider === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() => {
                        setActiveProvider(prov.id);
                        setMcpResult(null);
                      }}
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                        active
                          ? isDark
                            ? 'bg-[#222228] text-white shadow-sm'
                            : 'bg-white text-neutral-950 shadow-sm'
                          : isDark
                          ? 'text-neutral-400 hover:text-neutral-200'
                          : 'text-neutral-600 hover:text-neutral-950'
                      }`}
                    >
                      {prov.label}
                    </button>
                  );
                })}
              </div>

              {/* FLOVIA (DEFAULT) */}
              {activeProvider === 'flovia' && (
                <div className={`p-4 rounded-2xl border space-y-3.5 ${subtleSurface}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">Flovia Web Data</div>
                      <p className={`text-xs mt-0.5 leading-relaxed ${mutedText}`}>
                        Active default engine for live web search, page reading, and X signals.
                        Automatically takes over if Mindcase is unavailable.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-emerald-500 whitespace-nowrap shrink-0">
                      {floviaConfigured === false ? 'Fallback ready' : 'Default'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={testingMcp}
                      onClick={() => void handleTestMcpEndpoint('https://api.flovia.dev/mcp')}
                      className={`flex-1 h-10 px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${primaryBtn}`}
                    >
                      {testingMcp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Test Flovia</span>
                    </button>
                    {onRunAgentPrompt && (
                      <button
                        type="button"
                        onClick={() => {
                          onRunAgentPrompt(
                            'Use Flovia web data to gather the latest verified updates on AI agents.'
                          );
                          onClose();
                        }}
                        className={`flex-1 h-10 px-4 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${secondaryBtn}`}
                      >
                        Run with Agent
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* MINDCASE (FALLBACK) */}
              {activeProvider === 'mindcase' && (
                <div className="space-y-3.5">
                  <div className={`p-4 rounded-2xl border space-y-3 ${subtleSurface}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">Mindcase Structured APIs</div>
                        <p className={`text-xs mt-0.5 leading-relaxed ${mutedText}`}>
                          Secondary fallback across 260+ structured web data endpoints. Falls back
                          to Flovia automatically if a quota or 402/404 response occurs.
                        </p>
                      </div>
                      <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${mutedText}`}>
                        Fallback
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={mindcaseQuery}
                        onChange={(e) => setMindcaseQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSearchMindcase();
                        }}
                        placeholder="Search APIs (e.g. linkedin, maps, amazon)"
                        className={`flex-1 min-w-0 h-10 px-3 rounded-xl border text-xs outline-none transition-colors ${inputClass}`}
                      />
                      <button
                        type="button"
                        disabled={mindcaseSearching || !mindcaseQuery.trim()}
                        onClick={() => void handleSearchMindcase()}
                        className={`h-10 px-3.5 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-45 ${primaryBtn}`}
                      >
                        {mindcaseSearching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        <span>Search</span>
                      </button>
                    </div>

                    {mindcaseNotice && <p className={`text-xs ${mutedText}`}>{mindcaseNotice}</p>}
                  </div>

                  {mindcaseResults.length > 0 && (
                    <div className={`rounded-2xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                      {mindcaseResults.map((api) => (
                        <div key={api.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{api.name}</div>
                            <p className={`text-xs truncate mt-0.5 ${mutedText}`}>{api.description}</p>
                          </div>
                          {onRunAgentPrompt && (
                            <button
                              type="button"
                              onClick={() => {
                                onRunAgentPrompt(
                                  `Fetch structured data using ${api.id} (use Flovia if unavailable).`
                                );
                                onClose();
                              }}
                              className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${secondaryBtn}`}
                            >
                              Use
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* COMPOSIO MCP */}
              {activeProvider === 'composio' && (
                <div className={`p-4 rounded-2xl border space-y-3.5 ${subtleSurface}`}>
                  <div>
                    <div className="text-sm font-semibold">Composio MCP</div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${mutedText}`}>
                      Connect a remote MCP server to run external app actions from Agent Squad.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className={`block text-xs font-medium mb-1 ${mutedText}`}>
                        Endpoint URL
                      </label>
                      <input
                        type="url"
                        value={composioUrl}
                        onChange={(e) => setComposioUrl(e.target.value)}
                        placeholder="https://connect.composio.dev/mcp"
                        className={`w-full h-10 px-3 rounded-xl border text-xs outline-none transition-colors ${inputClass}`}
                      />
                      <p className={`text-[11px] mt-1.5 ${mutedText}`}>
                        Authentication tokens are managed server-side via environment secrets.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={testingMcp}
                      onClick={() => void handleTestMcpEndpoint()}
                      className={`flex-1 h-10 px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${primaryBtn}`}
                    >
                      {testingMcp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Test tools</span>
                    </button>
                    {onRunAgentPrompt && (
                      <button
                        type="button"
                        onClick={() => {
                          setComposioSessionConfig({
                            apiKey: null,
                            mcpUrl: composioUrl,
                          });
                          onRunAgentPrompt(
                            'Inspect my available Composio MCP tools and suggest useful automations.'
                          );
                          onClose();
                        }}
                        className={`flex-1 h-10 px-4 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${secondaryBtn}`}
                      >
                        Discover with Agent
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Shared MCP Probe Result */}
              {mcpResult && (
                <div className="space-y-2.5">
                  <div className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${subtleSurface}`}>
                    <span className={mcpResult.connected ? 'text-emerald-500 font-medium' : ''}>
                      {mcpResult.statusMessage}
                    </span>
                    {typeof mcpResult.latencyMs === 'number' && (
                      <span className={`font-mono tabular-nums shrink-0 ${mutedText}`}>
                        {mcpResult.latencyMs}ms
                      </span>
                    )}
                  </div>

                  {mcpResult.tools && mcpResult.tools.length > 0 && (
                    <div className={`rounded-2xl border divide-y overflow-hidden ${subtleSurface} ${dividerClass}`}>
                      {mcpResult.tools.map((toolItem) => (
                        <div key={toolItem.name} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium truncate">{toolItem.name}</div>
                            <p className={`text-xs truncate mt-0.5 ${mutedText}`}>
                              {toolItem.description}
                            </p>
                          </div>
                          {onRunAgentPrompt && (
                            <button
                              type="button"
                              onClick={() => {
                                onRunAgentPrompt(`Use MCP tool ${toolItem.name} to help me.`);
                                onClose();
                              }}
                              className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${secondaryBtn}`}
                            >
                              Use
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {/* TAB: ANATOMY ISOMETRIC STUDIO */}
          {activeTab === 'anatomy' && <AnatomyStudioPanel isDark={isDark} />}
          {/* TAB: MONID FREE TOOLS */}
          {activeTab === 'tools' && <MonidFreeToolsPanel isDark={isDark} compact />}
          {/* TAB: AGENTMEMORY & SMOLVM RUNTIME */}
          {activeTab === 'runtime' && <AgentRuntimePanel isDark={isDark} />}
        </div>
      </div>
    </div>
  );
};

export default AgentSkillsConnectorsModal;
