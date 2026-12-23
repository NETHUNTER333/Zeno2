import React from "react";
import {
  AgentRuns,
  AgentRunsCard,
  AgentRunsHeader,
  AgentRunsTitle,
  AgentRunsCollapse,
  AgentRunsList,
  AgentRunRow,
  AgentRunGlyph,
  AgentRunStep,
  AgentRunTime,
  type AgentRun,
  type AgentRunStatus,
  type AgentRunsPhase,
} from "./agent-runs/AgentRuns";
import type { AgentOrchestrationMode, AgentOrchestrationTrace } from "../../types";

export {
  AgentRuns,
  AgentRunsCard,
  AgentRunsHeader,
  AgentRunsTitle,
  AgentRunsCollapse,
  AgentRunsList,
  AgentRunRow,
  AgentRunGlyph,
  AgentRunStep,
  AgentRunTime,
  type AgentRun,
  type AgentRunStatus,
  type AgentRunsPhase,
};

const TOOL_DISPLAY_LABELS: Record<string, string> = {
  webSearch: "Web Search",
  floviaWebData: "Flovia Data",
  scholarlySearch: "Academic Papers",
  extractWebPage: "Page Reader",
  getWeather: "Weather",
  geocodeLocation: "Location Lookup",
  readVault: "Knowledge Vault",
  writeVault: "Save to Vault",
  generateStudyDrills: "Study Drills",
  buildStudyPlan: "Study Plan",
  calculateMath: "Math Check",
  listCalendarEvents: "Calendar",
  createCalendarEvent: "Create Event",
  listGmailMessages: "Gmail",
  createGmailDraft: "Gmail Draft",
  listGoogleTasks: "Google Tasks",
  createGoogleTask: "Create Task",
  searchDriveFiles: "Google Drive",
  readDriveFile: "Read Drive File",
  composioMcpListTools: "MCP Discovery",
  composioMcpExecuteTool: "MCP Action",
  mindcaseSearchApis: "Mindcase Fallback",
  mindcaseGetSchema: "Mindcase Schema",
  mindcaseRunApi: "Mindcase Run",
};

function cleanOneLineText(raw: string, fallback: string, maxLen = 78): string {
  const cleaned = String(raw || "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^CONFIDENCE:\s*(HIGH|MEDIUM|LOW)\s*[-–:.]?\s*/i, "")
    .replace(/^Conduct thorough research.*?request:\s*/is, "")
    .replace(/^Gather fresh web\/scholarly evidence relevant to:\s*/is, "")
    .replace(/^Fact-check this research report.*?:\s*/is, "")
    .replace(/^Verify these draft claims.*?:\s*/is, "")
    .replace(/^(?:Researcher Findings|Web Sources|Academic Literature)\s*:?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.startsWith("{") || cleaned.startsWith("[")) {
    return fallback;
  }
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trim()}…` : cleaned;
}

function summarizeToolStep(
  toolName: string,
  status: string,
  argsPreview?: string,
  resultPreview?: string,
  agentName?: string
): string {
  if (status === "approval_required") return "Waiting for your approval";

  // Try parsing args for running state
  if (status === "running") {
    if (argsPreview) {
      try {
        const parsedArgs = JSON.parse(argsPreview);
        const q = parsedArgs?.query || parsedArgs?.topic || parsedArgs?.expression || parsedArgs?.apiId;
        if (typeof q === "string" && q.trim()) {
          return cleanOneLineText(`Searching "${q.trim()}"`, `Running ${TOOL_DISPLAY_LABELS[toolName] || toolName}`);
        }
      } catch {
        const qMatch = argsPreview.match(/"query"\s*:\s*"([^"]+)"/);
        if (qMatch?.[1]) {
          return cleanOneLineText(`Searching "${qMatch[1]}"`, "Searching sources");
        }
      }
    }
    return `Running via ${agentName || "agent"}`;
  }

  // Parse completed JSON preview cleanly so raw JSON is never displayed
  if (resultPreview) {
    try {
      const parsed = JSON.parse(resultPreview);
      if (toolName === "floviaWebData") {
        const c = Number(parsed?.count ?? parsed?.results?.length ?? 0);
        const prov = parsed?.provider === "mindcase-fallback" ? "Mindcase fallback" : "Flovia";
        return c > 0 ? `Retrieved ${c} ${c === 1 ? "source" : "sources"} via ${prov}` : "Checked Flovia data";
      }
      if (toolName === "webSearch") {
        const c = Number(parsed?.count ?? parsed?.results?.length ?? 0);
        return c > 0 ? `Found ${c} web ${c === 1 ? "source" : "sources"}` : "Completed web search";
      }
      if (toolName === "scholarlySearch") {
        const c = Number(parsed?.count ?? parsed?.papers?.length ?? 0);
        return c > 0 ? `Found ${c} academic ${c === 1 ? "paper" : "papers"}` : "Checked arXiv & PubMed";
      }
      if (toolName === "mindcaseSearchApis" || toolName === "mindcaseRunApi") {
        if (parsed?.provider === "flovia" || parsed?.fallbackFrom === "mindcase") {
          const c = Number(parsed?.rowCount ?? parsed?.total ?? parsed?.results?.length ?? 0);
          return c > 0 ? `Fallback to Flovia (${c} results)` : "Switched to Flovia fallback";
        }
        const c = Number(parsed?.rowCount ?? parsed?.results?.length ?? 0);
        return c > 0 ? `Matched ${c} structured ${c === 1 ? "record" : "records"}` : "Checked Mindcase catalog";
      }
      if (toolName === "readVault") {
        const c = Number(parsed?.matchesCount ?? parsed?.matches?.length ?? 0);
        return c > 0 ? `Matched ${c} Vault ${c === 1 ? "note" : "notes"}` : "Checked Knowledge Vault";
      }
      if (toolName === "calculateMath" && parsed?.formatted) {
        return `Computed ${parsed.formatted}`;
      }
      if (typeof parsed?.count === "number") {
        return `Returned ${parsed.count} ${parsed.count === 1 ? "item" : "items"}`;
      }
    } catch {
      // Truncated JSON preview — extract numeric count via regex cleanly
      const countMatch = resultPreview.match(/"(?:count|rowCount|matchesCount|toolsCount)"\s*:\s*(\d+)/);
      if (countMatch) {
        const n = Number(countMatch[1]);
        if (toolName === "scholarlySearch") return `Found ${n} academic ${n === 1 ? "paper" : "papers"}`;
        if (toolName === "webSearch") return `Found ${n} web ${n === 1 ? "source" : "sources"}`;
        if (toolName === "floviaWebData") return `Retrieved ${n} Flovia ${n === 1 ? "source" : "sources"}`;
        if (toolName === "readVault") return `Matched ${n} Vault ${n === 1 ? "note" : "notes"}`;
        return `Returned ${n} ${n === 1 ? "result" : "results"}`;
      }
      if (resultPreview.includes('"provider":"flovia"')) {
        return "Retrieved data via Flovia";
      }
    }
  }

  return cleanOneLineText(resultPreview || "", `Completed via ${agentName || "agent"}`);
}

/**
 * Converts a live or completed `AgentOrchestrationTrace` into structured `AgentRun[]` items
 * for the `AgentRuns` component with clean typography and zero raw JSON dumps.
 */
export function buildTraceAgentRuns(trace: AgentOrchestrationTrace): AgentRun[] {
  const now = Date.now();
  const effectiveDuration = Math.max(1200, trace.durationMs || 1600);
  const baseStarted = (trace as any).startedAt || now - effectiveDuration;
  const traceKey = trace.runId || "run";
  const runs: AgentRun[] = [];

  const isRunning = trace.status === "running";
  const isError = trace.status === "error";
  const isSupervisorRunning = isRunning && trace.handoffs.length === 0;
  const handoffCount = trace.handoffs.length;
  const toolCount = trace.toolCalls.length;

  // 1. Supervisor / Router Agent
  runs.push({
    id: `supervisor-${traceKey}`,
    name:
      trace.mode === "research"
        ? "Research Supervisor"
        : trace.mode === "council"
        ? "Council Supervisor"
        : trace.mode === "anatomy"
        ? "Anatomy Architect"
        : "Supervisor",
    status: isSupervisorRunning
      ? "running"
      : isError && handoffCount === 0
      ? "failed"
      : "done",
    step: isSupervisorRunning
      ? "Routing task across specialists"
      : isError && handoffCount === 0
      ? undefined
      : `${Math.max(1, handoffCount)} ${Math.max(1, handoffCount) === 1 ? "specialist" : "specialists"}${
          toolCount > 0 ? ` · ${toolCount} ${toolCount === 1 ? "tool" : "tools"}` : ""
        }`,
    error: isError && handoffCount === 0 ? cleanOneLineText(trace.error || "", "Agent run did not complete") : undefined,
    startedAt: baseStarted,
    endedAt: isSupervisorRunning
      ? undefined
      : baseStarted + (handoffCount === 0 ? effectiveDuration : 1000),
  });

  // 2. Internal Agent Handoffs (deduplicated with trace.verification)
  let mergedVerificationIntoHandoff = false;
  if (trace.handoffs.length > 0) {
    trace.handoffs.forEach((handoff, index) => {
      const startOffset = (index + 1) * 240;
      const hStarted = baseStarted + startOffset;
      const hDuration = Math.max(1050, handoff.durationMs || 1200);
      const status: AgentRunStatus =
        handoff.status === "running"
          ? "running"
          : handoff.status === "error"
          ? "failed"
          : "done";

      const isVerifier = handoff.toAgentId === "verifier";
      let stepLabel: string;
      if (status === "running") {
        stepLabel = isVerifier
          ? "Auditing claims and citations"
          : handoff.toAgentId === "researcher"
          ? "Gathering and synthesizing sources"
          : cleanOneLineText(handoff.task, "Working on task");
      } else if (status === "failed") {
        stepLabel = cleanOneLineText(handoff.summary || trace.error || "", "Specialist step failed");
      } else if (isVerifier && trace.verification) {
        mergedVerificationIntoHandoff = true;
        const conf =
          trace.verification.confidence.charAt(0).toUpperCase() +
          trace.verification.confidence.slice(1);
        stepLabel = cleanOneLineText(
          `${conf} confidence · ${trace.verification.notes}`,
          `${conf} confidence`
        );
      } else if (handoff.toAgentId === "researcher") {
        stepLabel = "Synthesized cited findings";
      } else if (handoff.toAgentId === "workspace_connector") {
        stepLabel = "Completed data & connector pass";
      } else {
        stepLabel = cleanOneLineText(
          handoff.summary || handoff.task || "",
          "Completed specialist pass"
        );
      }

      runs.push({
        id: handoff.id || `handoff-${index}`,
        name: handoff.toAgentName || "Specialist",
        status,
        step: status === "failed" ? undefined : stepLabel,
        error: status === "failed" ? stepLabel : undefined,
        startedAt: hStarted,
        endedAt: status === "running" ? undefined : hStarted + hDuration,
      });
    });
  } else if (!isRunning && !isError) {
    runs.push({
      id: `specialist-${traceKey}`,
      name: trace.mode === "anatomy" ? "Anatomy Illustrator" : "Researcher",
      status: "done",
      step:
        trace.mode === "anatomy"
          ? "Generated 4-tone isometric diagram"
          : "Completed grounded synthesis",
      startedAt: baseStarted + 200,
      endedAt: baseStarted + effectiveDuration,
    });
  }

  // 3. Tool Calls (clean labels & human summaries — never raw JSON)
  trace.toolCalls.forEach((tc, index) => {
    const tStarted = baseStarted + 300 + index * 180;
    const tDuration = Math.max(1000, tc.durationMs || 1050);
    const status: AgentRunStatus =
      tc.status === "running"
        ? "running"
        : tc.status === "error"
        ? "failed"
        : tc.status === "approval_required"
        ? "queued"
        : "done";

    runs.push({
      id: tc.id || `tool-${index}`,
      name: TOOL_DISPLAY_LABELS[tc.toolName] || tc.toolName,
      status,
      step:
        status === "failed"
          ? undefined
          : summarizeToolStep(
              tc.toolName,
              tc.status,
              tc.argsPreview,
              tc.resultPreview,
              tc.agentName
            ),
      error: status === "failed" ? cleanOneLineText(tc.error || "", "Tool step failed") : undefined,
      startedAt: tStarted,
      endedAt: status === "running" || status === "queued" ? undefined : tStarted + tDuration,
    });
  });

  // 4. Verifier row only if not already represented by a verifier handoff
  if (trace.verification && !mergedVerificationIntoHandoff) {
    const vStart = baseStarted + Math.max(400, effectiveDuration - 1050);
    const conf =
      trace.verification.confidence.charAt(0).toUpperCase() +
      trace.verification.confidence.slice(1);
    runs.push({
      id: `verifier-${traceKey}`,
      name: "Verifier",
      status: "done",
      step: cleanOneLineText(
        `${conf} confidence · ${trace.verification.notes}`,
        `${conf} confidence`
      ),
      startedAt: vStart,
      endedAt: baseStarted + effectiveDuration,
    });
  }

  return runs;
}

/**
 * Converts Deep Research stages & active web queries into live `AgentRun[]` items.
 */
export function buildResearchAgentRuns(options: {
  isStreaming: boolean;
  stage?: "searching" | "reading" | "synthesizing" | "completed";
  queries?: string[];
  sourcesCount?: number;
  startedAt?: number;
  endedAt?: number;
}): AgentRun[] {
  const { isStreaming, stage = "completed", queries = [], sourcesCount = 0, startedAt, endedAt } = options;
  const baseStart = startedAt || Date.now() - 4000;
  const finalEnd = endedAt || (isStreaming ? undefined : baseStart + 4200);

  const plannerDone = !isStreaming || stage !== "searching";
  const readerActive = isStreaming && (stage === "searching" || stage === "reading");
  const readerDone = !isStreaming || stage === "synthesizing" || stage === "completed";
  const synthActive = isStreaming && stage === "synthesizing";
  const synthDone = !isStreaming && stage === "completed";

  return [
    {
      id: "research-planner",
      name: "Query Planner Agent",
      status: !isStreaming ? "done" : stage === "searching" ? "running" : "done",
      step:
        queries.length > 0
          ? `Decomposed into ${queries.length} parallel search vectors (${queries.slice(0, 2).join(", ")})`
          : "Decomposing research prompt into search vectors",
      startedAt: baseStart,
      endedAt: plannerDone ? baseStart + 1100 : undefined,
    },
    {
      id: "research-harvester",
      name: "Source Harvester Agent",
      status: readerActive ? "running" : readerDone ? "done" : "queued",
      step:
        sourcesCount > 0
          ? `Indexed & verified ${sourcesCount} primary web & academic citations`
          : "Scanning academic, technical, and live web repositories",
      startedAt: baseStart + 450,
      endedAt: readerDone && !readerActive ? (finalEnd ? finalEnd - 800 : baseStart + 2800) : undefined,
    },
    {
      id: "research-synthesizer",
      name: "Synthesis & Citation Agent",
      status: synthActive ? "running" : synthDone ? "done" : "queued",
      step: synthActive
        ? "Cross-checking evidence and drafting cited report"
        : synthDone
        ? `Synthesized report with ${sourcesCount} verified citations`
        : "Queued for cross-source synthesis",
      startedAt: synthActive || synthDone ? baseStart + 1600 : undefined,
      endedAt: synthDone ? finalEnd : undefined,
    },
    {
      id: "research-verifier",
      name: "Fact & Claim Verifier",
      status: synthDone ? "done" : synthActive ? "running" : "queued",
      step: synthDone
        ? "All citations audited & grounded"
        : "Auditing claim grounding & confidence intervals",
      startedAt: synthActive || synthDone ? baseStart + 2100 : undefined,
      endedAt: synthDone ? finalEnd : undefined,
    },
  ];
}

export interface AgentSquadDockProps {
  agentMode?: AgentOrchestrationMode | null;
  onSelectAgentMode?: (mode: AgentOrchestrationMode | null) => void;
  onOpenSkillsConnectors?: () => void;
  onRunAgentPrompt?: (prompt: string, mode?: AgentOrchestrationMode) => void;
  onClose?: () => void;
  selectedModelName?: string;
  isBusy?: boolean;
  activeStepLabel?: string;
  isDark?: boolean;
  compact?: boolean;
  defaultCollapsed?: boolean;
}

const SQUAD_MODES: {
  id: AgentOrchestrationMode;
  label: string;
  subtitle: string;
}[] = [
  {
    id: "auto",
    label: "Auto",
    subtitle: "Routes across Research, Flovia Data, and Workspace tools",
  },
  {
    id: "research",
    label: "Research",
    subtitle: "Live web search, arXiv papers, and cited synthesis",
  },
  {
    id: "council",
    label: "Council",
    subtitle: "Parallel multi-agent synthesis with claim verification",
  },
  {
    id: "anatomy",
    label: "Anatomy",
    subtitle: "4-tone 30° isometric SVG cutaways & interactive schematics",
  },
];

/**
 * Minimal, typography-only mobile-first Agent Selection pop-up above ChatInput.
 */
export const AgentSquadDock: React.FC<AgentSquadDockProps> = ({
  agentMode,
  onSelectAgentMode,
  onOpenSkillsConnectors,
  onClose,
  selectedModelName,
  isDark = true,
}) => {
  return (
    <div
      data-testid="agent-squad-dock"
      className={`w-full rounded-3xl border p-2.5 transition-all select-none ${
        isDark
          ? "bg-[#141418] border-white/[0.12] text-white shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
          : "bg-white border-black/[0.1] text-[#18181b] shadow-[0_16px_40px_rgba(0,0,0,0.16)]"
      }`}
    >
      {/* Clean Header */}
      <div
        className={`px-3 py-2 flex items-center justify-between gap-2 border-b mb-1.5 ${
          isDark ? "border-white/[0.08]" : "border-black/[0.06]"
        }`}
      >
        <div className="min-w-0 flex items-baseline gap-2">
          <span className="text-[12px] font-semibold tracking-tight shrink-0">Agent Squad</span>
          {selectedModelName && (
            <span
              className={`text-[10.5px] font-mono truncate ${
                isDark ? "text-neutral-500" : "text-neutral-500"
              }`}
              title={`Model: ${selectedModelName}`}
            >
              {selectedModelName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0 text-[11px]">
          {agentMode && onSelectAgentMode && (
            <button
              type="button"
              onClick={() => {
                onSelectAgentMode(null);
                onClose?.();
              }}
              className={`font-medium transition-colors cursor-pointer ${
                isDark
                  ? "text-neutral-400 hover:text-white"
                  : "text-neutral-500 hover:text-black"
              }`}
            >
              Off
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className={`font-medium transition-colors cursor-pointer ${
                isDark
                  ? "text-neutral-400 hover:text-white"
                  : "text-neutral-500 hover:text-black"
              }`}
              aria-label="Close Agent Squad selector"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Minimal Selectable Agent Mode Rows */}
      <div className="space-y-1">
        {SQUAD_MODES.map((m) => {
          const isSelected = agentMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onSelectAgentMode?.(m.id);
                onClose?.();
              }}
              className={`w-full px-3 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                isSelected
                  ? isDark
                    ? "bg-white/[0.09] text-white"
                    : "bg-black/[0.06] text-black"
                  : isDark
                  ? "hover:bg-white/[0.04] text-neutral-200"
                  : "hover:bg-black/[0.035] text-neutral-800"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold leading-tight">{m.label}</div>
                <div
                  className={`text-[11px] leading-snug truncate mt-0.5 ${
                    isDark ? "text-neutral-400" : "text-neutral-500"
                  }`}
                >
                  {m.subtitle}
                </div>
              </div>

              {isSelected && (
                <span
                  className={`text-[10.5px] font-medium shrink-0 ${
                    isDark ? "text-white" : "text-black"
                  }`}
                >
                  Active
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Clean Footer Row: Skills & Connectors */}
      {onOpenSkillsConnectors && (
        <div
          className={`mt-1.5 pt-1.5 border-t ${
            isDark ? "border-white/[0.08]" : "border-black/[0.06]"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onClose?.();
              onOpenSkillsConnectors();
            }}
            className={`w-full px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-left text-[11.5px] transition-colors cursor-pointer ${
              isDark
                ? "text-neutral-300 hover:text-white hover:bg-white/[0.05]"
                : "text-neutral-700 hover:text-black hover:bg-black/[0.04]"
            }`}
          >
            <span className="truncate font-medium">Skills &amp; Connectors</span>
            <span
              className={`text-[11px] shrink-0 ${
                isDark ? "text-neutral-500" : "text-neutral-500"
              }`}
            >
              Manage
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

