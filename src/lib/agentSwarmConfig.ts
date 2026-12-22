export type AgentEffortPreset = 'quick' | 'balanced' | 'deep' | 'max';
export type CitationStrictness = 'standard' | 'strict' | 'academic';
export type ResearchTimeWindow = 'any' | 'day' | 'week' | 'month' | 'year';

export interface AgentSwarmConfig {
  effort: AgentEffortPreset;
  agentCount: number; // 1 - 8 parallel specialist agents
  maxSearches: number; // 1 - 30 web searches per run
  maxFetches: number; // 0 - 40 full page fetches per run
  citationStrictness: CitationStrictness;
  sourceDiversity: boolean;
  parallelSwarm: boolean;
  autoCrossVerify: boolean;
  timeWindow: ResearchTimeWindow;
}

export const AGENT_SWARM_PRESETS: Record<AgentEffortPreset, Omit<AgentSwarmConfig, 'effort'>> = {
  quick: {
    agentCount: 1,
    maxSearches: 3,
    maxFetches: 4,
    citationStrictness: 'standard',
    sourceDiversity: false,
    parallelSwarm: false,
    autoCrossVerify: false,
    timeWindow: 'any',
  },
  balanced: {
    agentCount: 2,
    maxSearches: 8,
    maxFetches: 10,
    citationStrictness: 'strict',
    sourceDiversity: true,
    parallelSwarm: true,
    autoCrossVerify: false,
    timeWindow: 'any',
  },
  deep: {
    agentCount: 4,
    maxSearches: 16,
    maxFetches: 20,
    citationStrictness: 'strict',
    sourceDiversity: true,
    parallelSwarm: true,
    autoCrossVerify: true,
    timeWindow: 'year',
  },
  max: {
    agentCount: 8,
    maxSearches: 30,
    maxFetches: 40,
    citationStrictness: 'academic',
    sourceDiversity: true,
    parallelSwarm: true,
    autoCrossVerify: true,
    timeWindow: 'any',
  },
};

export const DEFAULT_AGENT_SWARM_CONFIG: AgentSwarmConfig = {
  effort: 'balanced',
  ...AGENT_SWARM_PRESETS.balanced,
};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeAgentSwarmConfig(raw?: Partial<AgentSwarmConfig> | null): AgentSwarmConfig {
  const input = raw && typeof raw === 'object' ? raw : {};
  const effort: AgentEffortPreset =
    input.effort === 'quick' || input.effort === 'balanced' || input.effort === 'deep' || input.effort === 'max'
      ? input.effort
      : DEFAULT_AGENT_SWARM_CONFIG.effort;
  const base = AGENT_SWARM_PRESETS[effort];

  const citationStrictness: CitationStrictness =
    input.citationStrictness === 'standard' ||
    input.citationStrictness === 'strict' ||
    input.citationStrictness === 'academic'
      ? input.citationStrictness
      : base.citationStrictness;

  const timeWindow: ResearchTimeWindow =
    input.timeWindow === 'any' ||
    input.timeWindow === 'day' ||
    input.timeWindow === 'week' ||
    input.timeWindow === 'month' ||
    input.timeWindow === 'year'
      ? input.timeWindow
      : base.timeWindow;

  return {
    effort,
    agentCount: clampInt(input.agentCount, 1, 8, base.agentCount),
    maxSearches: clampInt(input.maxSearches, 1, 30, base.maxSearches),
    maxFetches: clampInt(input.maxFetches, 0, 40, base.maxFetches),
    citationStrictness,
    sourceDiversity: typeof input.sourceDiversity === 'boolean' ? input.sourceDiversity : base.sourceDiversity,
    parallelSwarm: typeof input.parallelSwarm === 'boolean' ? input.parallelSwarm : base.parallelSwarm,
    autoCrossVerify: typeof input.autoCrossVerify === 'boolean' ? input.autoCrossVerify : base.autoCrossVerify,
    timeWindow,
  };
}

export function mapSwarmEffortToReasoning(effort: AgentEffortPreset): 'low' | 'medium' | 'high' {
  if (effort === 'quick') return 'low';
  if (effort === 'balanced') return 'medium';
  return 'high';
}

export function buildSwarmResearchDirective(config: AgentSwarmConfig): string {
  const safe = normalizeAgentSwarmConfig(config);
  const lines = [
    `[RESEARCH SWARM BUDGET]:`,
    `- Effort Profile: ${safe.effort.toUpperCase()} (${safe.agentCount} parallel ${safe.agentCount === 1 ? 'agent' : 'agents'})`,
    `- Search & Fetch Limits: up to ${safe.maxSearches} web searches, up to ${safe.maxFetches} page fetches`,
    `- Citation Policy: ${safe.citationStrictness} (cite primary sources directly; never invent URLs or claims)`,
  ];
  if (safe.parallelSwarm && safe.agentCount > 1) {
    lines.push(
      `- Coordination: Decompose the task into ${safe.agentCount} orthogonal sub-questions and synthesize verified findings without duplicating coverage.`
    );
  }
  if (safe.sourceDiversity) {
    lines.push('- Source Diversity: Prefer independent domains and primary documentation over repeating a single outlet.');
  }
  if (safe.autoCrossVerify) {
    lines.push('- Cross-Verification: Double-check quantitative claims, dates, and quotes across at least two independent sources before finalizing.');
  }
  if (safe.timeWindow !== 'any') {
    lines.push(`- Recency Window: Prioritize sources published within the past ${safe.timeWindow}.`);
  }
  return lines.join('\n');
}
