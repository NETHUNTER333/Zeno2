import { sanitizeErrorMessage } from './config';

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface ProviderCircuitSnapshot {
  provider: string;
  state: CircuitState;
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  avgLatencyMs: number;
  lastError: string | null;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  cooldownRemainingMs: number;
}

interface ProviderCircuitEntry {
  state: CircuitState;
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  totalLatencyMs: number;
  openedAt: number | null;
  cooldownMs: number;
  lastError: string | null;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
}

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_BASE_COOLDOWN_MS = 45_000;
const MAX_COOLDOWN_MS = 180_000;

export class ProviderCircuitBreakerRegistry {
  private readonly entries = new Map<string, ProviderCircuitEntry>();
  private readonly failureThreshold: number;
  private readonly baseCooldownMs: number;

  constructor(options?: { failureThreshold?: number; baseCooldownMs?: number }) {
    this.failureThreshold = Math.max(1, options?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
    this.baseCooldownMs = Math.max(100, options?.baseCooldownMs ?? DEFAULT_BASE_COOLDOWN_MS);
  }

  private normalizeName(provider: string): string {
    return String(provider || 'unknown').trim().toLowerCase() || 'unknown';
  }

  private getOrCreate(provider: string): ProviderCircuitEntry {
    const key = this.normalizeName(provider);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        state: 'closed',
        consecutiveFailures: 0,
        successCount: 0,
        failureCount: 0,
        totalLatencyMs: 0,
        openedAt: null,
        cooldownMs: this.baseCooldownMs,
        lastError: null,
        lastSuccessAt: null,
        lastFailureAt: null,
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  isAvailable(provider: string, nowMs = Date.now()): boolean {
    const key = this.normalizeName(provider);
    const entry = this.entries.get(key);
    if (!entry || entry.state === 'closed') {
      return true;
    }
    if (entry.state === 'half-open') {
      return true;
    }
    const openedAt = entry.openedAt ?? nowMs;
    if (nowMs - openedAt >= entry.cooldownMs) {
      entry.state = 'half-open';
      return true;
    }
    return false;
  }

  recordSuccess(provider: string, latencyMs = 0, nowMs = Date.now()): void {
    const entry = this.getOrCreate(provider);
    entry.state = 'closed';
    entry.consecutiveFailures = 0;
    entry.openedAt = null;
    entry.cooldownMs = this.baseCooldownMs;
    entry.successCount += 1;
    entry.totalLatencyMs += Math.max(0, Math.round(latencyMs));
    entry.lastSuccessAt = nowMs;
    entry.lastError = null;
  }

  recordFailure(provider: string, error?: unknown, nowMs = Date.now()): void {
    const entry = this.getOrCreate(provider);
    entry.failureCount += 1;
    entry.consecutiveFailures += 1;
    entry.lastFailureAt = nowMs;
    entry.lastError = error ? sanitizeErrorMessage(error).slice(0, 180) : 'Upstream request failed';

    if (entry.state === 'half-open') {
      entry.state = 'open';
      entry.openedAt = nowMs;
      entry.cooldownMs = Math.min(MAX_COOLDOWN_MS, Math.round(entry.cooldownMs * 2));
      return;
    }

    if (entry.consecutiveFailures >= this.failureThreshold) {
      entry.state = 'open';
      entry.openedAt = nowMs;
      const exponent = Math.min(3, Math.max(0, entry.consecutiveFailures - this.failureThreshold));
      entry.cooldownMs = Math.min(MAX_COOLDOWN_MS, this.baseCooldownMs * Math.pow(2, exponent));
    }
  }

  async execute<T>(provider: string, fn: () => Promise<T>): Promise<T> {
    const startedAt = Date.now();
    try {
      const result = await fn();
      this.recordSuccess(provider, Date.now() - startedAt);
      return result;
    } catch (err) {
      this.recordFailure(provider, err);
      throw err;
    }
  }

  getSnapshot(provider: string, nowMs = Date.now()): ProviderCircuitSnapshot {
    const key = this.normalizeName(provider);
    const entry = this.getOrCreate(key);
    let effectiveState = entry.state;
    let cooldownRemainingMs = 0;
    if (entry.state === 'open' && entry.openedAt !== null) {
      const remaining = entry.cooldownMs - (nowMs - entry.openedAt);
      if (remaining <= 0) {
        effectiveState = 'half-open';
        cooldownRemainingMs = 0;
      } else {
        cooldownRemainingMs = remaining;
      }
    }
    return {
      provider: key,
      state: effectiveState,
      consecutiveFailures: entry.consecutiveFailures,
      successCount: entry.successCount,
      failureCount: entry.failureCount,
      avgLatencyMs:
        entry.successCount > 0 ? Math.round(entry.totalLatencyMs / entry.successCount) : 0,
      lastError: entry.lastError,
      lastSuccessAt: entry.lastSuccessAt,
      lastFailureAt: entry.lastFailureAt,
      cooldownRemainingMs,
    };
  }

  getSummary(nowMs = Date.now()): {
    totalTracked: number;
    healthyCount: number;
    degradedCount: number;
    openCircuits: string[];
    providers: ProviderCircuitSnapshot[];
  } {
    const providers = Array.from(this.entries.keys())
      .sort()
      .map((name) => this.getSnapshot(name, nowMs));
    const openCircuits = providers.filter((p) => p.state === 'open').map((p) => p.provider);
    const degradedCount = providers.filter((p) => p.state !== 'closed').length;
    return {
      totalTracked: providers.length,
      healthyCount: providers.length - degradedCount,
      degradedCount,
      openCircuits,
      providers,
    };
  }

  reset(): void {
    this.entries.clear();
  }
}

export const providerCircuitRegistry = new ProviderCircuitBreakerRegistry();

export function isProviderAvailable(provider: string): boolean {
  return providerCircuitRegistry.isAvailable(provider);
}

export function recordProviderSuccess(provider: string, latencyMs = 0): void {
  providerCircuitRegistry.recordSuccess(provider, latencyMs);
}

export function recordProviderFailure(provider: string, error?: unknown): void {
  providerCircuitRegistry.recordFailure(provider, error);
}

export function runWithProviderCircuit<T>(provider: string, fn: () => Promise<T>): Promise<T> {
  return providerCircuitRegistry.execute(provider, fn);
}

export function getProviderHealthSummary() {
  return providerCircuitRegistry.getSummary();
}

export function resetProviderHealthForTests(): void {
  providerCircuitRegistry.reset();
}
