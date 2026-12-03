import crypto from 'crypto';
import {
  generateText,
  isStepCount,
  pruneMessages,
  tool,
  ToolLoopAgent,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import { z } from 'zod';
import {
  formatCleanProviderError,
  getAiSdkProviderSummary,
  isGeminiAuthError,
  recordGeminiAuthFailure,
  resolveAiSdkModelCandidates,
  type AiSdkModelCandidate,
  type AiSdkModelTier,
} from './aiSdkModels';
import {
  CORE_TOOL_CATALOG,
  CORE_TOOL_ORDER,
  createKinichCoreTools,
  type GroundedSourceRecord,
  type StudyArtifactOutput,
  type ToolRuntimeContext,
  type VaultCitationRecord,
} from './aiSdkTools';
import {
  logAgentTokenUsage,
  type VaultItemInput,
} from './agentFramework';
import { sanitizeProviderIdentityLeak } from './prompts';

// ============================================================================
// TYPES & INTERNAL AGENT REGISTRY
// ============================================================================

export type OrchestrationMode = 'auto' | 'research' | 'study' | 'council';

export type InternalAgentId =
  | 'supervisor'
  | 'researcher'
  | 'sage'
  | 'study_coach'
  | 'verifier';

export interface InternalAgentDescriptor {
  id: InternalAgentId;
  name: string;
  role: string;
  description: string;
  tier: AiSdkModelTier;
  maxSteps: number;
  tools: string[];
}

export const INTERNAL_AGENTS: Record<InternalAgentId, InternalAgentDescriptor> = {
  supervisor: {
    id: 'supervisor',
    name: 'Supervisor',
    role: 'Lead Orchestrator & Synthesizer',
    description:
      'Decomposes complex goals, routes tasks to internal specialist agents via Vercel AI SDK tool calls, and synthesizes a unified grounded answer.',
    tier: 'balanced',
    maxSteps: 6,
    tools: [
      'delegateResearcher',
      'delegateVaultSage',
      'delegateStudyCoach',
      'delegateVerifier',
      'getWeather',
      'calculateMath',
      'readVault',
    ],
  },
  researcher: {
    id: 'researcher',
    name: 'Researcher',
    role: 'Web, News & Academic Literature Specialist',
    description:
      'Executes multi-step live web search, arXiv/PubMed scholarly lookups, public webpage extraction, and geolocation/weather retrieval.',
    tier: 'balanced',
    maxSteps: 4,
    tools: ['webSearch', 'scholarlySearch', 'extractWebPage', 'getWeather', 'geocodeLocation'],
  },
  sage: {
    id: 'sage',
    name: 'Sage',
    role: 'Knowledge Vault Organizer & Linker',
    description:
      'Searches student Knowledge Vault items, surfaces prior study context, and saves structured academic notes with subject, chapter, and tags.',
    tier: 'fast',
    maxSteps: 3,
    tools: ['readVault', 'writeVault'],
  },
  study_coach: {
    id: 'study_coach',
    name: 'Study Coach',
    role: 'Recall Drills, Exam Planner & STEM Calculator',
    description:
      'Creates SM-2 active-recall flashcards, practice quizzes, IST exam countdown schedules, and verified math/physics calculations.',
    tier: 'balanced',
    maxSteps: 3,
    tools: ['readVault', 'generateStudyDrills', 'buildStudyPlan', 'calculateMath'],
  },
  verifier: {
    id: 'verifier',
    name: 'Verifier',
    role: 'Fact-Check & Grounding Critic',
    description:
      'Audits claims against gathered sources and deterministic calculations, highlighting any unsupported assumptions or corrections.',
    tier: 'fast',
    maxSteps: 2,
    tools: ['calculateMath', 'readVault'],
  },
};

export interface ToolCallTraceEntry {
  id: string;
  agentId: InternalAgentId;
  agentName: string;
  toolName: string;
  argsPreview: string;
  resultPreview?: string;
  status: 'running' | 'completed' | 'error' | 'approval_required' | 'denied';
  durationMs?: number;
  startedAt: number;
  completedAt?: number;
  error?: string;
}

export interface AgentHandoffTraceEntry {
  id: string;
  fromAgentId: InternalAgentId;
  toAgentId: InternalAgentId;
  toAgentName: string;
  task: string;
  status: 'running' | 'completed' | 'error';
  summary?: string;
  stepsCount?: number;
  durationMs?: number;
  startedAt: number;
  completedAt?: number;
}

export interface PendingToolApprovalTicket {
  approvalId: string;
  runId: string;
  userId: string;
  toolName: 'writeVault';
  agentId: InternalAgentId;
  args: Record<string, any>;
  signature: string;
  prompt: string;
  mode: OrchestrationMode;
  createdAt: number;
  expiresAt: number;
  resolved?: boolean;
}

export interface VerificationSummary {
  verified: boolean;
  confidence: 'high' | 'medium' | 'low';
  notes: string;
  sourcesChecked: number;
}

export interface OrchestrationStreamEvent {
  type:
    | 'orchestrator_start'
    | 'agent_handoff'
    | 'step_finish'
    | 'tool_call_start'
    | 'tool_call_result'
    | 'approval_required'
    | 'text_delta'
    | 'verification'
    | 'done'
    | 'error';
  timestamp: number;
  payload: Record<string, any>;
}

export interface OrchestrationRunInput {
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  mode?: OrchestrationMode;
  vaultItems?: VaultItemInput[];
  agentMemory?: string[];
  requireWriteApproval?: boolean;
  preferredLanguage?: string;
  abortSignal?: AbortSignal;
  onEvent?: (event: OrchestrationStreamEvent) => void;
}

export interface OrchestrationRunResult {
  ok: boolean;
  runId: string;
  mode: OrchestrationMode;
  text: string;
  modelUsed: string;
  providerUsed: string;
  totalSteps: number;
  totalTokens: number;
  durationMs: number;
  handoffs: AgentHandoffTraceEntry[];
  toolCalls: ToolCallTraceEntry[];
  sources: GroundedSourceRecord[];
  citations: VaultCitationRecord[];
  artifacts: StudyArtifactOutput[];
  verification?: VerificationSummary;
  pendingApproval?: {
    approvalId: string;
    runId: string;
    toolName: string;
    args: Record<string, any>;
    signature: string;
    reason: string;
  };
  error?: string;
}

// ============================================================================
// HMAC-SIGNED TOOL APPROVAL STORE (BOUNDED, AUTO-EXPIRING)
// ============================================================================

const APPROVAL_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_APPROVALS = 200;
const pendingApprovalStore = new Map<string, PendingToolApprovalTicket>();
const ephemeralApprovalSecret = crypto.randomBytes(32).toString('hex');

function getApprovalSigningSecret(): string {
  return (
    process.env.TOOL_APPROVAL_SECRET ||
    process.env.ADMIN_SECRET_KEY ||
    ephemeralApprovalSecret
  );
}

export function signApprovalPayload(approvalId: string, userId: string, toolName: string): string {
  return crypto
    .createHmac('sha256', getApprovalSigningSecret())
    .update(`${approvalId}:${userId}:${toolName}`)
    .digest('hex');
}

export function verifyApprovalSignature(
  ticket: PendingToolApprovalTicket,
  providedSignature: string
): boolean {
  if (!providedSignature || typeof providedSignature !== 'string') return false;
  const expected = signApprovalPayload(ticket.approvalId, ticket.userId, ticket.toolName);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedSignature.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function pruneExpiredApprovals(): void {
  const now = Date.now();
  for (const [id, ticket] of pendingApprovalStore.entries()) {
    if (ticket.expiresAt <= now || ticket.resolved) {
      pendingApprovalStore.delete(id);
    }
  }
  while (pendingApprovalStore.size > MAX_PENDING_APPROVALS) {
    const oldestKey = pendingApprovalStore.keys().next().value;
    if (!oldestKey) break;
    pendingApprovalStore.delete(oldestKey);
  }
}

function createPendingApprovalTicket(params: {
  runId: string;
  userId: string;
  agentId: InternalAgentId;
  toolName: 'writeVault';
  args: Record<string, any>;
  prompt: string;
  mode: OrchestrationMode;
}): PendingToolApprovalTicket {
  pruneExpiredApprovals();
  const approvalId = `appr-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  const signature = signApprovalPayload(approvalId, params.userId, params.toolName);
  const now = Date.now();
  const ticket: PendingToolApprovalTicket = {
    approvalId,
    runId: params.runId,
    userId: params.userId,
    toolName: params.toolName,
    agentId: params.agentId,
    args: params.args,
    signature,
    prompt: params.prompt,
    mode: params.mode,
    createdAt: now,
    expiresAt: now + APPROVAL_TTL_MS,
  };
  pendingApprovalStore.set(approvalId, ticket);
  return ticket;
}

export function getPendingApprovalTicket(approvalId: string): PendingToolApprovalTicket | null {
  pruneExpiredApprovals();
  return pendingApprovalStore.get(approvalId) || null;
}

// ============================================================================
// SAFE PREVIEW + TOOL CALL REPAIR HELPERS
// ============================================================================

function compactPreview(value: unknown, maxLen = 220): string {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    if (!str) return '';
    return str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
  } catch {
    return String(value ?? '').slice(0, maxLen);
  }
}

function createJsonRepairHandler() {
  return async ({ toolCall }: { toolCall: any }) => {
    try {
      const raw = typeof toolCall?.input === 'string' ? toolCall.input : JSON.stringify(toolCall?.input || {});
      const cleaned = raw
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .replace(/,\s*([}\]])/g, '$1')
        .trim();
      const parsed = JSON.parse(cleaned);
      return {
        ...toolCall,
        input: JSON.stringify(parsed),
      };
    } catch {
      return null;
    }
  };
}

// ============================================================================
// RESILIENT SPECIALIST TOOL-LOOP EXECUTION (WITH PROVIDER FAILOVER)
// ============================================================================

interface RunSpecialistOptions<TOOLS extends ToolSet> {
  agentId: InternalAgentId;
  instructions: string;
  prompt?: string;
  messages?: ModelMessage[];
  tools: TOOLS;
  activeTools: Array<keyof TOOLS & string>;
  toolOrder?: Array<keyof TOOLS & string>;
  maxSteps: number;
  tier: AiSdkModelTier;
  abortSignal?: AbortSignal;
  emit: (type: OrchestrationStreamEvent['type'], payload: Record<string, any>) => void;
  toolCalls: ToolCallTraceEntry[];
  candidatesOverride?: AiSdkModelCandidate[];
}

interface SpecialistExecutionOutcome {
  text: string;
  stepsCount: number;
  tokensUsed: number;
  modelUsed: string;
  providerUsed: string;
}

async function runSpecialistToolLoop<TOOLS extends ToolSet>(
  opts: RunSpecialistOptions<TOOLS>
): Promise<SpecialistExecutionOutcome> {
  const candidates =
    opts.candidatesOverride && opts.candidatesOverride.length > 0
      ? opts.candidatesOverride
      : resolveAiSdkModelCandidates(opts.tier);

  if (candidates.length === 0) {
    throw new Error(
      'No healthy AI provider is currently available. Please verify your API key in Settings > Secrets.'
    );
  }

  const descriptor = INTERNAL_AGENTS[opts.agentId];
  let lastError: unknown = null;

  for (const candidate of candidates) {
    const activeCallStarts = new Map<string, ToolCallTraceEntry>();
    let stepIndex = 0;

    try {
      const agent = new ToolLoopAgent({
        id: `kinich-${opts.agentId}`,
        model: candidate.model,
        instructions: opts.instructions,
        tools: opts.tools,
        activeTools: opts.activeTools,
        toolOrder: opts.toolOrder,
        toolCallConcurrency: 3,
        stopWhen: isStepCount(opts.maxSteps),
        repairToolCall: createJsonRepairHandler() as any,
        prepareStep: async ({ stepNumber, messages }: { stepNumber: number; messages: ModelMessage[] }) => {
          // Prune verbose older tool results on later steps to keep context tight
          const compacted =
            messages.length > 10
              ? pruneMessages({
                  messages,
                  reasoning: 'before-last-message',
                  toolCalls: 'before-last-2-messages',
                  emptyMessages: 'remove',
                })
              : messages;

          // Final step: disable tools so the agent cleanly synthesizes its findings
          if (stepNumber >= opts.maxSteps - 1) {
            return {
              messages: compacted,
              activeTools: [] as Array<keyof TOOLS & string>,
            };
          }
          return { messages: compacted };
        },
      } as any);

      const callCallbacks = {
        abortSignal: opts.abortSignal,
        onToolExecutionStart: (event: any) => {
          const tc = event?.toolCall || event;
          const callId = String(tc?.toolCallId || `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
          const toolName = String(tc?.toolName || 'unknown');
          const argsPreview = compactPreview(tc?.input ?? tc?.args ?? {}, 200);
          const entry: ToolCallTraceEntry = {
            id: callId,
            agentId: opts.agentId,
            agentName: descriptor.name,
            toolName,
            argsPreview,
            status: 'running',
            startedAt: Date.now(),
          };
          activeCallStarts.set(callId, entry);
          opts.toolCalls.push(entry);
          opts.emit('tool_call_start', {
            id: entry.id,
            agentId: entry.agentId,
            agentName: entry.agentName,
            toolName: entry.toolName,
            argsPreview: entry.argsPreview,
          });
        },
        onToolExecutionEnd: (event: any) => {
          const tc = event?.toolCall || event;
          const callId = String(tc?.toolCallId || '');
          const entry = activeCallStarts.get(callId);
          const now = Date.now();
          const hasError = Boolean(event?.error || event?.success === false);
          const outputObj = event?.output ?? event?.result;
          const needsApproval = Boolean(
            outputObj && typeof outputObj === 'object' && outputObj.approvalRequired === true
          );

          if (entry) {
            entry.completedAt = now;
            entry.durationMs = Math.max(1, event?.durationMs ?? now - entry.startedAt);
            entry.status = hasError
              ? 'error'
              : needsApproval
              ? 'approval_required'
              : 'completed';
            if (hasError) {
              entry.error = compactPreview(event?.error?.message || event?.error || 'Tool error', 180);
            } else {
              entry.resultPreview = compactPreview(outputObj, 240);
            }
            opts.emit('tool_call_result', {
              id: entry.id,
              agentId: entry.agentId,
              agentName: entry.agentName,
              toolName: entry.toolName,
              status: entry.status,
              durationMs: entry.durationMs,
              resultPreview: entry.resultPreview,
              error: entry.error,
            });
          }
        },
        onStepEnd: (event: any) => {
          stepIndex += 1;
          opts.emit('step_finish', {
            agentId: opts.agentId,
            agentName: descriptor.name,
            stepNumber: stepIndex,
            finishReason: event?.finishReason || 'unknown',
            toolCallsCount: Array.isArray(event?.toolCalls) ? event.toolCalls.length : 0,
          });
        },
      };

      const result = opts.messages
        ? await agent.generate({
            messages: opts.messages,
            ...callCallbacks,
          })
        : await agent.generate({
            prompt: opts.prompt || '',
            ...callCallbacks,
          });

      const cleanText = sanitizeProviderIdentityLeak(String(result.text || '').trim());
      const usageTotal =
        Number((result.totalUsage as any)?.totalTokens) ||
        Number((result.usage as any)?.totalTokens) ||
        Math.ceil((cleanText.length + (opts.prompt?.length || 120)) / 4);

      return {
        text: cleanText,
        stepsCount: Math.max(1, result.steps?.length || stepIndex || 1),
        tokensUsed: Math.max(40, usageTotal),
        modelUsed: candidate.modelId,
        providerUsed: candidate.providerName,
      };
    } catch (err: any) {
      lastError = err;
      if (candidate.isGemini && isGeminiAuthError(err)) {
        recordGeminiAuthFailure(err);
      }
      // Abort errors should not retry other providers
      if (opts.abortSignal?.aborted || err?.name === 'AbortError') {
        throw err;
      }
      // Continue to next healthy provider candidate
    }
  }

  throw new Error(formatCleanProviderError(lastError));
}

// ============================================================================
// MAIN MULTI-AGENT ORCHESTRATOR (AUTO / RESEARCH / STUDY / COUNCIL)
// ============================================================================

export async function runMultiAgentOrchestration(
  input: OrchestrationRunInput,
  candidatesOverride?: AiSdkModelCandidate[]
): Promise<OrchestrationRunResult> {
  const startedAt = Date.now();
  const runId = `orch-${startedAt}-${crypto.randomBytes(4).toString('hex')}`;
  const mode: OrchestrationMode = input.mode || 'auto';
  const handoffs: AgentHandoffTraceEntry[] = [];
  const toolCalls: ToolCallTraceEntry[] = [];
  const pendingApprovalHolder: { current: PendingToolApprovalTicket | null } = { current: null };
  let totalSteps = 0;
  let totalTokens = 0;
  let primaryModelUsed = 'unknown';
  let primaryProviderUsed = 'unknown';

  const emit = (type: OrchestrationStreamEvent['type'], payload: Record<string, any>) => {
    input.onEvent?.({ type, timestamp: Date.now(), payload });
  };

  emit('orchestrator_start', {
    runId,
    mode,
    promptPreview: input.prompt.slice(0, 140),
    agentsAvailable: Object.keys(INTERNAL_AGENTS),
  });

  const runtimeCtx: ToolRuntimeContext = {
    userId: input.userId,
    userTier: input.userTier,
    vaultItems: Array.isArray(input.vaultItems) ? input.vaultItems.slice(0, 40) : [],
    agentMemory: Array.isArray(input.agentMemory) ? input.agentMemory.slice(0, 30) : [],
    collectedSources: [],
    collectedCitations: [],
    collectedArtifacts: [],
    requireWriteApproval: Boolean(input.requireWriteApproval),
  };

  const baseCoreTools = createKinichCoreTools(runtimeCtx);

  // Wrap writeVault with optional HMAC-signed user approval gate
  const coreTools = {
    ...baseCoreTools,
    writeVault: tool({
      description: baseCoreTools.writeVault.description,
      inputSchema: z.object({
        title: z.string().min(3).max(160),
        subject: z.string().min(2).max(60),
        chapter: z.string().min(2).max(80),
        tldr: z.string().min(10).max(500),
        keyPoints: z.array(z.string().min(4).max(240)).min(1).max(8),
        tags: z.array(z.string().min(2).max(32)).min(1).max(6).optional().default(['ai-notes']),
      }),
      execute: async (args, options) => {
        if (runtimeCtx.requireWriteApproval) {
          const ticket = createPendingApprovalTicket({
            runId,
            userId: input.userId,
            agentId: 'sage',
            toolName: 'writeVault',
            args,
            prompt: input.prompt,
            mode,
          });
          pendingApprovalHolder.current = ticket;
          emit('approval_required', {
            approvalId: ticket.approvalId,
            runId: ticket.runId,
            toolName: ticket.toolName,
            args: ticket.args,
            signature: ticket.signature,
            reason: `Sage wants to save "${args.title}" to your Knowledge Vault (${args.subject} → ${args.chapter}).`,
          });
          return {
            approvalRequired: true,
            approvalId: ticket.approvalId,
            message:
              'Paused awaiting user approval to write to the Knowledge Vault. Present the drafted note clearly and tell the user they can click Approve to save it.',
          };
        }
        return baseCoreTools.writeVault.execute!(args, options);
      },
    }),
  };

  const langDirective =
    input.preferredLanguage && input.preferredLanguage !== 'English'
      ? ` Respond in ${input.preferredLanguage}.`
      : '';

  // Helper to run an internal specialist agent and record its handoff trace
  const invokeSpecialist = async (
    fromAgentId: InternalAgentId,
    toAgentId: InternalAgentId,
    task: string
  ): Promise<string> => {
    const desc = INTERNAL_AGENTS[toAgentId];
    const handoffId = `ho-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const handoff: AgentHandoffTraceEntry = {
      id: handoffId,
      fromAgentId,
      toAgentId,
      toAgentName: desc.name,
      task: task.slice(0, 220),
      status: 'running',
      startedAt: Date.now(),
    };
    handoffs.push(handoff);
    emit('agent_handoff', { ...handoff });

    const specialistInstructions: Record<Exclude<InternalAgentId, 'supervisor'>, string> = {
      researcher: `You are Kinich's internal Researcher Agent. Use webSearch, scholarlySearch, extractWebPage, getWeather, and geocodeLocation to gather primary, factual, up-to-date evidence. Always cite source titles/URLs in your concise research brief. Never fabricate data.${langDirective}`,
      sage: `You are Sage, Kinich's internal Knowledge Vault Agent. Use readVault first to inspect the student's existing notes/lectures and avoid duplicates. Only call writeVault when explicitly asked to save or organize a note into the Vault. Be concise and academic.${langDirective}`,
      study_coach: `You are Kinich's internal Study Coach Agent (Recall + Planner + STEM Calculator). Use readVault for student context, calculateMath for exact arithmetic/physics checks, generateStudyDrills for flashcards/quizzes, and buildStudyPlan for IST exam countdown schedules.${langDirective}`,
      verifier: `You are Kinich's internal Critic & Verifier Agent. Audit the draft findings against gathered sources and run calculateMath if quantitative claims exist. Output a brief verification verdict starting with "CONFIDENCE: HIGH|MEDIUM|LOW" followed by concise fact-check notes.${langDirective}`,
    };

    try {
      const outcome = await runSpecialistToolLoop({
        agentId: toAgentId,
        instructions: specialistInstructions[toAgentId as Exclude<InternalAgentId, 'supervisor'>],
        prompt: task,
        tools: coreTools,
        activeTools: desc.tools as any,
        toolOrder: CORE_TOOL_ORDER.filter((t) => desc.tools.includes(t)) as any,
        maxSteps: desc.maxSteps,
        tier: desc.tier,
        abortSignal: input.abortSignal,
        emit,
        toolCalls,
        candidatesOverride,
      });

      totalSteps += outcome.stepsCount;
      totalTokens += outcome.tokensUsed;
      primaryModelUsed = outcome.modelUsed;
      primaryProviderUsed = outcome.providerUsed;

      handoff.status = 'completed';
      handoff.stepsCount = outcome.stepsCount;
      handoff.completedAt = Date.now();
      handoff.durationMs = Math.max(1, handoff.completedAt - handoff.startedAt);
      handoff.summary = outcome.text.slice(0, 220);
      emit('agent_handoff', { ...handoff });
      return outcome.text;
    } catch (err: any) {
      handoff.status = 'error';
      handoff.completedAt = Date.now();
      handoff.durationMs = Math.max(1, handoff.completedAt - handoff.startedAt);
      handoff.summary = formatCleanProviderError(err);
      emit('agent_handoff', { ...handoff });
      throw err;
    }
  };

  // Sub-agent delegation tools available to the Supervisor Orchestrator
  const supervisorTools = {
    ...coreTools,
    delegateResearcher: tool({
      description:
        'Delegate live web search, news, arXiv/PubMed scholarly search, URL reading, or weather/location lookup to the internal Researcher Agent.',
      inputSchema: z.object({
        task: z.string().min(4).max(500).describe('Clear research question or verification brief'),
      }),
      execute: async ({ task }) => {
        const brief = await invokeSpecialist('supervisor', 'researcher', task);
        return {
          agent: 'researcher',
          sourcesGathered: runtimeCtx.collectedSources.length,
          brief: brief.slice(0, 3200),
        };
      },
    }),
    delegateVaultSage: tool({
      description:
        'Delegate Knowledge Vault lookup, cross-linking, or saving curated study notes to the internal Sage Vault Agent.',
      inputSchema: z.object({
        task: z.string().min(4).max(500).describe('What to look up or save in the Knowledge Vault'),
      }),
      execute: async ({ task }) => {
        const brief = await invokeSpecialist('supervisor', 'sage', task);
        return {
          agent: 'sage',
          vaultCitations: runtimeCtx.collectedCitations.length,
          brief: brief.slice(0, 2400),
        };
      },
    }),
    delegateStudyCoach: tool({
      description:
        'Delegate flashcard/quiz generation, IST exam countdown planning, or STEM problem checking to the internal Study Coach Agent.',
      inputSchema: z.object({
        task: z.string().min(4).max(500).describe('Study drills, exam plan, or math check task'),
      }),
      execute: async ({ task }) => {
        const brief = await invokeSpecialist('supervisor', 'study_coach', task);
        return {
          agent: 'study_coach',
          artifactsCreated: runtimeCtx.collectedArtifacts.length,
          brief: brief.slice(0, 2400),
        };
      },
    }),
    delegateVerifier: tool({
      description:
        'Delegate claim fact-checking and quantitative verification to the internal Critic & Verifier Agent before giving the final answer.',
      inputSchema: z.object({
        draftClaims: z.string().min(6).max(2000).describe('Key claims or numbers to verify'),
      }),
      execute: async ({ draftClaims }) => {
        const sourceSummary = runtimeCtx.collectedSources
          .slice(0, 8)
          .map((s) => `[${s.position}] ${s.title} (${s.domain}): ${s.snippet}`)
          .join('\n');
        const verdict = await invokeSpecialist(
          'supervisor',
          'verifier',
          `Verify these draft claims against the gathered evidence:\n${draftClaims}\n\nGathered sources:\n${sourceSummary || 'None gathered yet.'}`
        );
        return { agent: 'verifier', verdict: verdict.slice(0, 1200) };
      },
    }),
  };

  try {
    let finalText = '';
    let verification: VerificationSummary | undefined;

    if (mode === 'research') {
      // Deterministic 2-stage pipeline: Researcher -> Verifier
      const researchReport = await invokeSpecialist(
        'supervisor',
        'researcher',
        `Conduct thorough research and write a structured, citation-backed answer for the user's request:\n\n${input.prompt}`
      );
      const verifierText = await invokeSpecialist(
        'researcher',
        'verifier',
        `Fact-check this research report against the ${runtimeCtx.collectedSources.length} gathered sources:\n\n${researchReport.slice(0, 2500)}`
      );
      verification = parseVerificationVerdict(verifierText, runtimeCtx.collectedSources.length);
      emit('verification', verification);
      finalText = researchReport;
    } else if (mode === 'study') {
      // Deterministic Study Squad pipeline: Sage Vault -> Study Coach -> Verifier
      const vaultContext = await invokeSpecialist(
        'supervisor',
        'sage',
        `Check the student's Knowledge Vault for notes related to: "${input.prompt}". Summarize relevant prior material (and save to Vault only if the user explicitly asked to save).`
      );
      const studyOutput = await invokeSpecialist(
        'sage',
        'study_coach',
        `Using this Vault context:\n${vaultContext.slice(0, 1400)}\n\nFulfill the student's study request completely with explanations, drills, or an exam plan as appropriate:\n\n${input.prompt}`
      );
      const verifierText = await invokeSpecialist(
        'study_coach',
        'verifier',
        `Verify technical accuracy and any math/formulas in this study response:\n\n${studyOutput.slice(0, 2200)}`
      );
      verification = parseVerificationVerdict(verifierText, runtimeCtx.collectedSources.length);
      emit('verification', verification);
      finalText = studyOutput;
    } else if (mode === 'council') {
      // Parallel Fan-Out across Researcher + Sage + Study Coach -> Supervisor Synthesis + Verifier
      const [resOutcome, sageOutcome, coachOutcome] = await Promise.allSettled([
        invokeSpecialist(
          'supervisor',
          'researcher',
          `Gather fresh web/scholarly evidence relevant to: ${input.prompt}`
        ),
        invokeSpecialist(
          'supervisor',
          'sage',
          `Retrieve relevant Knowledge Vault context for: ${input.prompt}`
        ),
        invokeSpecialist(
          'supervisor',
          'study_coach',
          `Analyze quantitative, structured learning, or study implications of: ${input.prompt}`
        ),
      ]);

      const councilBrief = [
        `### Researcher Brief\n${resOutcome.status === 'fulfilled' ? resOutcome.value : 'Unavailable.'}`,
        `### Sage Vault Brief\n${sageOutcome.status === 'fulfilled' ? sageOutcome.value : 'No matching vault notes.'}`,
        `### Study Coach Brief\n${coachOutcome.status === 'fulfilled' ? coachOutcome.value : 'No extra drills.'}`,
      ].join('\n\n');

      const synthesis = await runSpecialistToolLoop({
        agentId: 'supervisor',
        instructions: `You are Kinich's Lead Supervisor synthesizing a Multi-Agent Council (Researcher, Sage, Study Coach). Merge their briefs into one crisp, cohesive, well-structured Markdown answer with inline citations [1], [2] matching gathered sources. Remove redundancies.${langDirective}`,
        prompt: `User request: ${input.prompt}\n\nInternal Agent Council Reports:\n${councilBrief}`,
        tools: coreTools,
        activeTools: ['calculateMath'],
        maxSteps: 2,
        tier: 'balanced',
        abortSignal: input.abortSignal,
        emit,
        toolCalls,
        candidatesOverride,
      });

      totalSteps += synthesis.stepsCount;
      totalTokens += synthesis.tokensUsed;
      primaryModelUsed = synthesis.modelUsed;
      primaryProviderUsed = synthesis.providerUsed;
      finalText = synthesis.text;

      const verifierText = await invokeSpecialist(
        'supervisor',
        'verifier',
        `Audit this council synthesis for accuracy and source alignment:\n\n${finalText.slice(0, 2400)}`
      );
      verification = parseVerificationVerdict(verifierText, runtimeCtx.collectedSources.length);
      emit('verification', verification);
    } else {
      // AUTO SUPERVISOR: Dynamic Vercel AI SDK ToolLoopAgent orchestrating internal specialist agents
      const historyMessages: ModelMessage[] = (input.history || [])
        .slice(-8)
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, 1500),
        }));

      const supervisorOutcome = await runSpecialistToolLoop({
        agentId: 'supervisor',
        instructions: [
          `You are Kinich's Lead Supervisor Agent powered by Vercel AI SDK tool calling & internal multi-agent orchestration.`,
          `Today's date (UTC): ${new Date().toISOString().slice(0, 10)}.`,
          `Available internal specialist agents (call them as tools when helpful):`,
          `- delegateResearcher: live web search, news, arXiv/PubMed papers, webpage extraction, geolocation/weather.`,
          `- delegateVaultSage: inspect or save to the student's Knowledge Vault.`,
          `- delegateStudyCoach: create flashcards, quizzes, IST study plans, and STEM math checks.`,
          `- delegateVerifier: audit factual claims and math accuracy.`,
          `Direct fast tools: getWeather, calculateMath, readVault, writeVault.`,
          `Guidelines: Use the fewest tool/agent calls needed to produce a deeply grounded, accurate, structured Markdown answer. Cite web sources as [1], [2] when gathered. Never expose internal API keys or provider names.${langDirective}`,
        ].join('\n'),
        messages: [...historyMessages, { role: 'user', content: input.prompt }],
        tools: supervisorTools,
        activeTools: [
          'delegateResearcher',
          'delegateVaultSage',
          'delegateStudyCoach',
          'delegateVerifier',
          'getWeather',
          'calculateMath',
          'readVault',
          'writeVault',
        ],
        toolOrder: [
          'delegateResearcher',
          'delegateVaultSage',
          'delegateStudyCoach',
          'delegateVerifier',
          'readVault',
          'writeVault',
          'getWeather',
          'calculateMath',
        ],
        maxSteps: INTERNAL_AGENTS.supervisor.maxSteps,
        tier: 'balanced',
        abortSignal: input.abortSignal,
        emit,
        toolCalls,
        candidatesOverride,
      });

      totalSteps += supervisorOutcome.stepsCount;
      totalTokens += supervisorOutcome.tokensUsed;
      primaryModelUsed = supervisorOutcome.modelUsed;
      primaryProviderUsed = supervisorOutcome.providerUsed;
      finalText = supervisorOutcome.text;

      // Record verification if verifier ran
      const verifierHandoff = handoffs.find((h) => h.toAgentId === 'verifier' && h.summary);
      if (verifierHandoff?.summary) {
        verification = parseVerificationVerdict(
          verifierHandoff.summary,
          runtimeCtx.collectedSources.length
        );
        emit('verification', verification);
      }
    }

    // Stream final synthesized text in clean chunks for smooth client UX
    if (finalText) {
      const chunkSize = 180;
      for (let i = 0; i < finalText.length; i += chunkSize) {
        emit('text_delta', { delta: finalText.slice(i, i + chunkSize) });
      }
    }

    if (input.userId && totalTokens > 0) {
      logAgentTokenUsage(input.userId, 'supervisor', totalTokens);
    }

    const durationMs = Math.max(1, Date.now() - startedAt);
    const result: OrchestrationRunResult = {
      ok: true,
      runId,
      mode,
      text: finalText || 'Orchestration completed with no textual output.',
      modelUsed: primaryModelUsed,
      providerUsed: primaryProviderUsed,
      totalSteps,
      totalTokens,
      durationMs,
      handoffs,
      toolCalls,
      sources: runtimeCtx.collectedSources,
      citations: runtimeCtx.collectedCitations,
      artifacts: runtimeCtx.collectedArtifacts,
      ...(verification ? { verification } : {}),
      ...(pendingApprovalHolder.current
        ? {
            pendingApproval: {
              approvalId: pendingApprovalHolder.current.approvalId,
              runId: pendingApprovalHolder.current.runId,
              toolName: pendingApprovalHolder.current.toolName,
              args: pendingApprovalHolder.current.args,
              signature: pendingApprovalHolder.current.signature,
              reason: `Approve saving "${pendingApprovalHolder.current.args.title}" to Knowledge Vault?`,
            },
          }
        : {}),
    };

    emit('done', result as any);
    return result;
  } catch (err: any) {
    const cleanErr = formatCleanProviderError(err);
    emit('error', { error: cleanErr, runId });
    return {
      ok: false,
      runId,
      mode,
      text: '',
      modelUsed: primaryModelUsed,
      providerUsed: primaryProviderUsed,
      totalSteps,
      totalTokens,
      durationMs: Math.max(1, Date.now() - startedAt),
      handoffs,
      toolCalls,
      sources: runtimeCtx.collectedSources,
      citations: runtimeCtx.collectedCitations,
      artifacts: runtimeCtx.collectedArtifacts,
      error: cleanErr,
    };
  }
}

function parseVerificationVerdict(raw: string, sourcesChecked: number): VerificationSummary {
  const upper = raw.toUpperCase();
  const confidence: 'high' | 'medium' | 'low' = upper.includes('CONFIDENCE: HIGH')
    ? 'high'
    : upper.includes('CONFIDENCE: LOW')
    ? 'low'
    : 'medium';
  const notes = raw
    .replace(/^CONFIDENCE:\s*(HIGH|MEDIUM|LOW)\s*[-–:.]?\s*/i, '')
    .trim()
    .slice(0, 320);
  return {
    verified: confidence !== 'low',
    confidence,
    notes: notes || 'Verified against gathered context.',
    sourcesChecked,
  };
}

// ============================================================================
// TOOL APPROVAL RESOLUTION (HMAC-VERIFIED)
// ============================================================================

export async function resolvePendingToolApproval(params: {
  approvalId: string;
  signature: string;
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  approved: boolean;
}): Promise<{
  ok: boolean;
  approved: boolean;
  toolName?: string;
  result?: unknown;
  error?: string;
}> {
  const ticket = getPendingApprovalTicket(params.approvalId);
  if (!ticket) {
    return { ok: false, approved: false, error: 'Approval request expired or not found.' };
  }
  if (ticket.userId !== params.userId) {
    return { ok: false, approved: false, error: 'You do not have permission to approve this action.' };
  }
  if (!verifyApprovalSignature(ticket, params.signature)) {
    return { ok: false, approved: false, error: 'Invalid approval signature.' };
  }

  ticket.resolved = true;
  pendingApprovalStore.delete(ticket.approvalId);

  if (!params.approved) {
    return {
      ok: true,
      approved: false,
      toolName: ticket.toolName,
      result: { denied: true, message: 'Action was denied by the user.' },
    };
  }

  const ctx: ToolRuntimeContext = {
    userId: params.userId,
    userTier: params.userTier,
    vaultItems: [],
    agentMemory: [],
    collectedSources: [],
    collectedCitations: [],
    collectedArtifacts: [],
    requireWriteApproval: false,
  };
  const tools = createKinichCoreTools(ctx);

  if (ticket.toolName === 'writeVault') {
    const execResult = await tools.writeVault.execute!(ticket.args as any, {
      toolCallId: ticket.approvalId,
      messages: [],
      context: {},
    });
    return {
      ok: true,
      approved: true,
      toolName: ticket.toolName,
      result: execResult,
    };
  }

  return { ok: false, approved: false, error: `Unsupported tool "${ticket.toolName}"` };
}

// ============================================================================
// LIGHTWEIGHT AI SDK RUNNER FOR EXISTING PERSONAL AGENTS (on-message)
// ============================================================================

export async function runAiSdkQuickAgentReply(params: {
  agentId: 'sage' | 'recall' | 'planner' | 'doubt_buddy' | 'morning_brief';
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  vaultItems: VaultItemInput[];
  agentMemory?: string[];
}): Promise<{
  text: string;
  toolsUsed: string[];
  tokensUsed: number;
  citations: VaultCitationRecord[];
} | null> {
  const candidates = resolveAiSdkModelCandidates('fast');
  if (candidates.length === 0) return null;

  const ctx: ToolRuntimeContext = {
    userId: params.userId,
    userTier: params.userTier,
    vaultItems: params.vaultItems.slice(0, 30),
    agentMemory: params.agentMemory || [],
    collectedSources: [],
    collectedCitations: [],
    collectedArtifacts: [],
  };
  const tools = createKinichCoreTools(ctx);
  const allowedToolsByAgent: Record<string, Array<keyof typeof tools>> = {
    sage: ['readVault'],
    recall: ['readVault', 'generateStudyDrills'],
    planner: ['readVault', 'buildStudyPlan'],
    doubt_buddy: ['readVault', 'calculateMath', 'webSearch'],
    morning_brief: ['readVault'],
  };
  const activeTools = allowedToolsByAgent[params.agentId] || ['readVault'];
  const calledTools = new Set<string>();

  for (const candidate of candidates.slice(0, 2)) {
    try {
      const res = await generateText({
        model: candidate.model,
        system: params.systemPrompt,
        prompt: params.userPrompt,
        tools,
        activeTools,
        stopWhen: isStepCount(3),
        onToolExecutionStart: (ev: any) => {
          const name = ev?.toolCall?.toolName || ev?.toolName;
          if (name) calledTools.add(String(name));
        },
      });
      const text = sanitizeProviderIdentityLeak(String(res.text || '').trim());
      if (text) {
        return {
          text,
          toolsUsed: Array.from(calledTools),
          tokensUsed:
            Number((res.totalUsage as any)?.totalTokens) ||
            Math.ceil((params.userPrompt.length + text.length) / 4),
          citations: ctx.collectedCitations,
        };
      }
    } catch (err) {
      if (candidate.isGemini && isGeminiAuthError(err)) {
        recordGeminiAuthFailure(err);
      }
    }
  }
  return null;
}

export function getAiSdkOrchestratorRegistry() {
  return {
    providerStatus: getAiSdkProviderSummary(),
    modes: [
      {
        id: 'auto',
        label: 'Auto Supervisor',
        description: 'Lead Supervisor dynamically delegates to Researcher, Sage, Study Coach, and Verifier.',
      },
      {
        id: 'research',
        label: 'Research Squad',
        description: 'Multi-step Researcher (Web + Scholarly + URL reader) audited by Verifier.',
      },
      {
        id: 'study',
        label: 'Study Squad',
        description: 'Sage Vault context + Study Coach (drills, plans, STEM math) audited by Verifier.',
      },
      {
        id: 'council',
        label: 'Multi-Agent Council',
        description: 'Parallel fan-out across Researcher, Sage, and Study Coach synthesized by Supervisor.',
      },
    ],
    agents: Object.values(INTERNAL_AGENTS),
    tools: [
      ...CORE_TOOL_CATALOG,
      {
        name: 'delegateResearcher',
        category: 'delegation',
        description: 'Invoke the internal Researcher sub-agent loop.',
      },
      {
        name: 'delegateVaultSage',
        category: 'delegation',
        description: 'Invoke the internal Sage Knowledge Vault sub-agent loop.',
      },
      {
        name: 'delegateStudyCoach',
        category: 'delegation',
        description: 'Invoke the internal Study Coach sub-agent loop.',
      },
      {
        name: 'delegateVerifier',
        category: 'delegation',
        description: 'Invoke the internal Critic & Verifier sub-agent loop.',
      },
    ],
  };
}
