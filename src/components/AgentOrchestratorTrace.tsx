import React, { useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  GitBranch,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { AgentOrchestrationMode, AgentOrchestrationTrace } from '../types';
import { getAuthHeaders } from '../lib/firebase';

interface AgentOrchestratorTraceProps {
  trace: AgentOrchestrationTrace;
  isDark?: boolean;
  onApprovalResolved?: (approvalId: string, approved: boolean) => void;
}

const MODE_LABELS: Record<AgentOrchestrationMode, string> = {
  auto: 'Auto Supervisor',
  research: 'Research Squad',
  study: 'Study Squad',
  council: 'Multi-Agent Council',
};

export const AgentOrchestratorTrace: React.FC<AgentOrchestratorTraceProps> = ({
  trace,
  isDark = true,
  onApprovalResolved,
}) => {
  const [expanded, setExpanded] = useState<boolean>(trace.status === 'running' || Boolean(trace.pendingApproval));
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<string | null>(null);

  const handleApprovalDecision = async (approved: boolean) => {
    if (!trace.pendingApproval || approvalBusy) return;
    setApprovalBusy(true);
    setApprovalFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/agents/orchestrate/approve', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          approvalId: trace.pendingApproval.approvalId,
          signature: trace.pendingApproval.signature,
          approved,
        }),
      });
      const data = await res.json();
      if (data?.ok) {
        setApprovalFeedback(approved ? 'Saved to Knowledge Vault.' : 'Write action denied.');
        onApprovalResolved?.(trace.pendingApproval.approvalId, approved);
      } else {
        setApprovalFeedback(data?.error || 'Could not process approval.');
      }
    } catch {
      setApprovalFeedback('Network error while resolving approval.');
    } finally {
      setApprovalBusy(false);
    }
  };

  const completedTools = trace.toolCalls.filter((t) => t.status === 'completed').length;
  const activeAgentName =
    [...trace.handoffs].reverse().find((h) => h.status === 'running')?.toAgentName ||
    [...trace.toolCalls].reverse().find((t) => t.status === 'running')?.agentName ||
    'Supervisor';

  return (
    <div
      data-testid="agent-orchestrator-trace"
      className={`mb-3 rounded-xl border transition-colors ${
        isDark
          ? 'bg-[#111114] border-white/[0.11] text-neutral-200'
          : 'bg-neutral-50 border-black/[0.1] text-neutral-800'
      }`}
    >
      {/* Header Row */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {trace.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-amber-500" />
          ) : trace.status === 'error' ? (
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-red-400" />
          ) : (
            <Cpu className="w-3.5 h-3.5 shrink-0 opacity-80" />
          )}
          <span className="text-xs font-semibold truncate">
            {MODE_LABELS[trace.mode] || 'Agent Orchestrator'}
          </span>
          <span
            className={`text-[11px] truncate ${
              isDark ? 'text-neutral-400' : 'text-neutral-500'
            }`}
          >
            {trace.status === 'running'
              ? `· ${activeAgentName} active`
              : `· ${trace.handoffs.length} handoffs · ${completedTools}/${trace.toolCalls.length} tools`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {typeof trace.durationMs === 'number' && trace.status !== 'running' && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-mono ${
                isDark ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              <Clock className="w-2.5 h-2.5" />
              {(trace.durationMs / 1000).toFixed(1)}s
            </span>
          )}
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 opacity-60" />
          )}
        </div>
      </button>

      {/* Expandable Body: Handoffs + Tool Calls + Verification + Approval */}
      {expanded && (
        <div
          className={`px-3.5 pb-3 pt-2 border-t space-y-2.5 ${
            isDark ? 'border-white/[0.08]' : 'border-black/[0.08]'
          }`}
        >
          {/* Internal Agent Handoffs */}
          {trace.handoffs.length > 0 && (
            <div className="space-y-1.5">
              <div
                className={`flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                  isDark ? 'text-neutral-400' : 'text-neutral-500'
                }`}
              >
                <GitBranch className="w-3 h-3" />
                Internal Agent Handoffs
              </div>
              <div className="space-y-1">
                {trace.handoffs.map((h) => (
                  <div
                    key={h.id}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-start justify-between gap-2 ${
                      isDark
                        ? 'bg-white/[0.025] border-white/[0.07]'
                        : 'bg-white border-black/[0.07]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium">
                        <Bot className="w-3 h-3 opacity-75 shrink-0" />
                        <span>{h.toAgentName}</span>
                        {h.status === 'running' && (
                          <span className="text-[10px] text-amber-500">running</span>
                        )}
                        {h.status === 'completed' && (
                          <span className="text-[10px] text-emerald-500">done</span>
                        )}
                        {h.status === 'error' && (
                          <span className="text-[10px] text-red-400">failed</span>
                        )}
                      </div>
                      <p
                        className={`mt-0.5 text-[10.5px] line-clamp-2 ${
                          isDark ? 'text-neutral-400' : 'text-neutral-600'
                        }`}
                      >
                        {h.task}
                      </p>
                    </div>
                    {typeof h.durationMs === 'number' && (
                      <span className="text-[10px] font-mono opacity-55 shrink-0">
                        {h.durationMs}ms
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Vercel AI SDK Tool Calls */}
          {trace.toolCalls.length > 0 && (
            <div className="space-y-1.5">
              <div
                className={`flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                  isDark ? 'text-neutral-400' : 'text-neutral-500'
                }`}
              >
                <Wrench className="w-3 h-3" />
                Tool Calls ({trace.toolCalls.length})
              </div>
              <div className="space-y-1">
                {trace.toolCalls.map((tc) => (
                  <div
                    key={tc.id}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                      isDark
                        ? 'bg-white/[0.02] border-white/[0.07]'
                        : 'bg-white border-black/[0.07]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-semibold truncate">{tc.toolName}</span>
                        <span className="text-[10px] opacity-55 truncate">by {tc.agentName}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {tc.status === 'running' ? (
                          <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                        ) : tc.status === 'error' ? (
                          <span className="text-[10px] text-red-400">error</span>
                        ) : tc.status === 'approval_required' ? (
                          <span className="text-[10px] text-amber-500">approval</span>
                        ) : (
                          <Check className="w-3 h-3 text-emerald-500" />
                        )}
                        {typeof tc.durationMs === 'number' && (
                          <span className="text-[10px] font-mono opacity-55">
                            {tc.durationMs}ms
                          </span>
                        )}
                      </div>
                    </div>
                    {tc.argsPreview && (
                      <div
                        className={`mt-1 text-[10px] font-mono truncate ${
                          isDark ? 'text-neutral-400' : 'text-neutral-500'
                        }`}
                      >
                        in: {tc.argsPreview}
                      </div>
                    )}
                    {tc.resultPreview && (
                      <div
                        className={`mt-0.5 text-[10px] font-mono truncate ${
                          isDark ? 'text-neutral-500' : 'text-neutral-600'
                        }`}
                      >
                        out: {tc.resultPreview}
                      </div>
                    )}
                    {tc.error && (
                      <div className="mt-0.5 text-[10px] text-red-400 truncate">{tc.error}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pending Tool Approval Gate */}
          {trace.pendingApproval && (
            <div
              className={`p-2.5 rounded-lg border space-y-2 ${
                isDark
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="text-[11px] font-medium">{trace.pendingApproval.reason}</div>
              {trace.pendingApproval.decision || approvalFeedback ? (
                <div className="text-[11px] opacity-85">
                  {approvalFeedback ||
                    (trace.pendingApproval.decision === 'approved'
                      ? 'Approved and saved.'
                      : 'Denied by user.')}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => handleApprovalDecision(true)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                      isDark
                        ? 'bg-white text-black hover:bg-neutral-200'
                        : 'bg-black text-white hover:bg-neutral-800'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => handleApprovalDecision(false)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                      isDark
                        ? 'border-white/20 text-neutral-200 hover:bg-white/10'
                        : 'border-black/20 text-neutral-800 hover:bg-black/5'
                    }`}
                  >
                    <X className="w-3 h-3" />
                    Deny
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Verifier Confidence Footer */}
          {trace.verification && (
            <div
              className={`pt-2 border-t flex items-start gap-2 text-[11px] ${
                isDark ? 'border-white/[0.07] text-neutral-300' : 'border-black/[0.07] text-neutral-700'
              }`}
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                  trace.verification.confidence === 'high'
                    ? 'text-emerald-500'
                    : trace.verification.confidence === 'low'
                    ? 'text-amber-500'
                    : 'text-sky-400'
                }`}
              />
              <div className="min-w-0">
                <span className="font-semibold capitalize">
                  Verifier ({trace.verification.confidence} confidence):{' '}
                </span>
                <span className="opacity-80">{trace.verification.notes}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
