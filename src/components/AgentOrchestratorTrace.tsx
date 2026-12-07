import React, { useState } from 'react';
import type { AgentOrchestrationTrace } from '../types';
import { getAuthHeaders } from '../lib/firebase';
import { AgentRuns, buildTraceAgentRuns } from './ui/agent-runs';

interface AgentOrchestratorTraceProps {
  trace: AgentOrchestrationTrace;
  isDark?: boolean;
  sourcesCount?: number;
  onApprovalResolved?: (approvalId: string, approved: boolean) => void;
}

function formatApprovalSuccessMessage(toolName: string): string {
  if (toolName === 'createCalendarEvent') return 'Event created in Google Calendar.';
  if (toolName === 'createGmailDraft') return 'Draft saved in Gmail.';
  if (toolName === 'createGoogleTask') return 'Task added to Google Tasks.';
  return 'Saved to Knowledge Vault.';
}

function formatApprovalToolLabel(toolName: string): string {
  if (toolName === 'createCalendarEvent') return 'Google Calendar';
  if (toolName === 'createGmailDraft') return 'Gmail Draft';
  if (toolName === 'createGoogleTask') return 'Google Tasks';
  if (toolName === 'writeVault') return 'Knowledge Vault';
  return toolName.replace(/([a-z])([A-Z])/g, '$1 $2');
}

export const AgentOrchestratorTrace: React.FC<AgentOrchestratorTraceProps> = ({
  trace,
  isDark = true,
  sourcesCount = 0,
  onApprovalResolved,
}) => {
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
        setApprovalFeedback(
          approved
            ? formatApprovalSuccessMessage(trace.pendingApproval.toolName)
            : 'Action cancelled.'
        );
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

  const agentRunItems = buildTraceAgentRuns(trace);
  const rawModelLabel = trace.modelUsed || trace.selectedModelRequested || '';
  const compactModelLabel = rawModelLabel.includes('/')
    ? rawModelLabel.split('/').pop() || rawModelLabel
    : rawModelLabel;
  const effectiveSourcesCount = Math.max(
    sourcesCount,
    trace.verification?.sourcesChecked || 0
  );
  const metaParts = [
    effectiveSourcesCount > 0
      ? `${effectiveSourcesCount} ${effectiveSourcesCount === 1 ? 'source' : 'sources'}`
      : '',
    compactModelLabel,
  ].filter(Boolean);

  return (
    <div data-testid="agent-orchestrator-trace" className="mb-3">
      <AgentRuns
        runs={agentRunItems}
        isDark={isDark}
        meta={
          metaParts.length > 0 ? (
            <span
              className={`text-[11px] font-mono truncate max-w-[175px] sm:max-w-[240px] ${
                isDark ? 'text-neutral-400' : 'text-neutral-500'
              }`}
              title={rawModelLabel}
            >
              {metaParts.join(' · ')}
            </span>
          ) : undefined
        }
        childrenBelowList={
          trace.pendingApproval ? (
            <div
              className={`mt-2.5 pt-2.5 border-t space-y-2 ${
                isDark ? 'border-white/[0.08] text-neutral-200' : 'border-black/[0.08] text-neutral-900'
              }`}
            >
              <div className="text-[11px] font-semibold">
                Confirmation required · {formatApprovalToolLabel(trace.pendingApproval.toolName)}
              </div>
              <div
                className={`text-[11px] leading-relaxed ${
                  isDark ? 'text-neutral-400' : 'text-neutral-600'
                }`}
              >
                {trace.pendingApproval.reason}
              </div>
              {trace.pendingApproval.decision || approvalFeedback ? (
                <div className="text-[11px] font-medium">
                  {approvalFeedback ||
                    (trace.pendingApproval.decision === 'approved'
                      ? formatApprovalSuccessMessage(trace.pendingApproval.toolName)
                      : 'Action cancelled.')}
                </div>
              ) : (
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => handleApprovalDecision(true)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      isDark
                        ? 'bg-white text-black hover:bg-neutral-200'
                        : 'bg-black text-white hover:bg-neutral-800'
                    }`}
                  >
                    Approve &amp; Execute
                  </button>
                  <button
                    type="button"
                    disabled={approvalBusy}
                    onClick={() => handleApprovalDecision(false)}
                    className={`px-3 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      isDark
                        ? 'border-white/15 text-neutral-300 hover:bg-white/[0.06]'
                        : 'border-black/15 text-neutral-700 hover:bg-black/[0.05]'
                    }`}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ) : undefined
        }
      />
    </div>
  );
};
