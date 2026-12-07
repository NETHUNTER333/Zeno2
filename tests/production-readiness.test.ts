import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../server';
import { validateSafePublicUrl } from '../server/config';
import {
  ProviderCircuitBreakerRegistry,
  getProviderHealthSummary,
  recordProviderFailure,
  recordProviderSuccess,
  resetProviderHealthForTests,
} from '../server/providerHealth';
import { classifyRouteTier, resetAllRateLimiters } from '../server/rateLimiter';
import {
  InMemoryServerFirestoreAdapter,
  SERVER_COLLECTIONS,
  setFirestoreAdapterForTests,
} from '../server/firestorePersistence';
import {
  createPendingApprovalTicket,
  persistPendingApprovalTicket,
  resetPendingApprovalsMemoryForTests,
  resolvePendingToolApproval,
} from '../server/aiSdkOrchestrator';
import { callComposioMcpTool, listComposioMcpTools } from '../server/agentSkillsAndMcp';

describe('Production Readiness: Circuit Breaker, URL Hardening, Route Limits, Headers & Shared Persistence', () => {
  const savedEnv = { ...process.env };
  let sharedFirestore: InMemoryServerFirestoreAdapter;

  beforeEach(async () => {
    process.env = { ...savedEnv };
    process.env.TOOL_APPROVAL_SECRET = 'test-shared-hmac-secret-for-prod-readiness';
    sharedFirestore = new InMemoryServerFirestoreAdapter();
    setFirestoreAdapterForTests(sharedFirestore);
    resetProviderHealthForTests();
    resetPendingApprovalsMemoryForTests();
    await resetAllRateLimiters();
  });

  afterEach(async () => {
    setFirestoreAdapterForTests(null);
    resetProviderHealthForTests();
    resetPendingApprovalsMemoryForTests();
    await resetAllRateLimiters();
    process.env = { ...savedEnv };
  });

  describe('1. Upstream Provider Circuit Breaker & Health Diagnostics', () => {
    it('transitions closed -> open -> half-open -> closed and scrubs secrets from error text', () => {
      const registry = new ProviderCircuitBreakerRegistry({
        failureThreshold: 3,
        baseCooldownMs: 1_000,
      });

      const t0 = 10_000;
      expect(registry.isAvailable('zromoonmath', t0)).toBe(true);

      registry.recordFailure('zromoonmath', new Error('HTTP 429 Bearer sk_live_secret_token_123456789'), t0);
      registry.recordFailure('zromoonmath', new Error('HTTP 503'), t0 + 10);
      expect(registry.isAvailable('zromoonmath', t0 + 20)).toBe(true);

      // Third consecutive failure trips the circuit open
      registry.recordFailure('zromoonmath', new Error('Timeout'), t0 + 30);
      expect(registry.isAvailable('zromoonmath', t0 + 100)).toBe(false);
      const openSnap = registry.getSnapshot('zromoonmath', t0 + 100);
      expect(openSnap.state).toBe('open');
      expect(openSnap.cooldownRemainingMs).toBeGreaterThan(0);

      // After cooldown expires, circuit moves to half-open to allow a single recovery probe
      expect(registry.isAvailable('zromoonmath', t0 + 1_100)).toBe(true);
      expect(registry.getSnapshot('zromoonmath', t0 + 1_100).state).toBe('half-open');

      // Successful probe closes the circuit and records latency
      registry.recordSuccess('zromoonmath', 240, t0 + 1_200);
      const recovered = registry.getSnapshot('zromoonmath', t0 + 1_200);
      expect(recovered.state).toBe('closed');
      expect(recovered.consecutiveFailures).toBe(0);
      expect(recovered.avgLatencyMs).toBe(240);
      expect(recovered.lastError).toBeNull();
    });

    it('exposes sanitized /api/health/ready with X-Request-Id and security headers without leaking secrets', async () => {
      recordProviderSuccess('radox', 180);
      recordProviderFailure('anyrouter', new Error('Bearer secret_abc_1234567890 failed'));
      recordProviderFailure('anyrouter', new Error('HTTP 502'));
      recordProviderFailure('anyrouter', new Error('HTTP 503'));

      const summary = getProviderHealthSummary();
      expect(summary.openCircuits).toContain('anyrouter');
      expect(summary.healthyCount).toBe(1);

      const res = await request(app)
        .get('/api/health/ready')
        .set('X-Request-Id', 'trace-prod-ready-001');

      expect(res.status).toBe(200);
      expect(res.headers['x-request-id']).toBe('trace-prod-ready-001');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.body.status).toBe('ready');
      expect(typeof res.body.uptimeSec).toBe('number');
      expect(res.body.providers.openCircuits).toContain('anyrouter');
      expect(JSON.stringify(res.body)).not.toContain('secret_abc_1234567890');
    });
  });

  describe('2. External URL Validation & Agent/Phone Route Hardening', () => {
    it('blocks loopback, RFC1918 private networks, cloud metadata, IPv4-mapped IPv6, and embedded credentials', () => {
      const blockedUrls = [
        'http://127.0.0.1:8080/admin',
        'http://localhost:3000/api/health',
        'http://169.254.169.254/latest/meta-data/',
        'http://metadata.google.internal/computeMetadata/v1/',
        'http://10.0.0.5/internal',
        'http://172.16.4.12/internal',
        'http://192.168.1.1/router',
        'http://[::1]:3000/',
        'http://[::ffff:127.0.0.1]/',
        'https://user:pass@example.com/mcp',
        'file:///etc/passwd',
        'javascript:alert(1)',
      ];
      for (const bad of blockedUrls) {
        expect(validateSafePublicUrl(bad).valid).toBe(false);
      }

      expect(validateSafePublicUrl('https://connect.composio.dev/mcp').valid).toBe(true);
      expect(validateSafePublicUrl('https://mcp.flovia.dev/mcp').valid).toBe(true);
    });

    it('rejects private/internal URLs on agent MCP test, agent orchestration, MCP helpers, and phone tunnel registration', async () => {
      const composioRes = await request(app)
        .post('/api/agents/connectors/composio/test')
        .send({ mcpUrl: 'http://169.254.169.254/latest/meta-data/' });
      expect(composioRes.status).toBe(400);
      expect(composioRes.body.code).toBe('agents/unsafe-mcp-url');

      const orchestrateRes = await request(app)
        .post('/api/agents/orchestrate')
        .send({
          prompt: 'Search web',
          stream: false,
          composioMcpUrl: 'http://127.0.0.1:9000/mcp',
        });
      expect(orchestrateRes.status).toBe(400);
      expect(orchestrateRes.body.code).toBe('agents/unsafe-mcp-url');

      const phoneRes = await request(app)
        .post('/api/phone/register')
        .send({ url: 'http://10.0.0.1:8080' });
      expect(phoneRes.status).toBe(400);
      expect(phoneRes.body.code).toBe('phone/unsafe-tunnel-url');

      const helperList = await listComposioMcpTools({ mcpUrl: 'http://127.0.0.1:8080/mcp' });
      expect(helperList.connected).toBe(false);
      expect(helperList.tools).toEqual([]);

      const helperCall = await callComposioMcpTool('TEST_TOOL', {}, { mcpUrl: 'http://169.254.169.254/mcp' });
      expect(helperCall.ok).toBe(false);
    });
  });

  describe('3. Agent Route Rate-Limit Classification', () => {
    it('classifies agent orchestration under ai_generation and connector/skill endpoints under search_and_extract', () => {
      expect(classifyRouteTier('/agents/orchestrate')).toBe('ai_generation');
      expect(classifyRouteTier('/agents/orchestrate/approve')).toBe('ai_generation');
      expect(classifyRouteTier('/agents/on-message')).toBe('ai_generation');
      expect(classifyRouteTier('/agents/on-save')).toBe('ai_generation');
      expect(classifyRouteTier('/agents/connectors/composio/test')).toBe('search_and_extract');
      expect(classifyRouteTier('/agents/connectors/mindcase/search')).toBe('search_and_extract');
      expect(classifyRouteTier('/agents/skills/install')).toBe('search_and_extract');
    });
  });

  describe('4. Cross-Instance Shared Firestore Persistence (Approvals & Study Jobs)', () => {
    it('resolves an HMAC-signed agent tool approval across simulated server restart via shared Firestore', async () => {
      const ticket = createPendingApprovalTicket({
        runId: 'run-prod-1',
        userId: 'uid_multi_instance_student',
        agentId: 'sage',
        toolName: 'writeVault',
        args: {
          title: 'Thermodynamics Revision Sheet',
          subject: 'Physics',
          chapter: 'Laws of Thermodynamics',
          tldr: 'First and second laws summary',
          keyPoints: ['Conservation of energy', 'Entropy never decreases in isolated systems'],
        },
        prompt: 'Save this note to vault',
        mode: 'study',
      });
      await persistPendingApprovalTicket(ticket);

      // Simulate cold start on a different container instance (empty in-memory map)
      resetPendingApprovalsMemoryForTests();

      const deniedForWrongUser = await resolvePendingToolApproval({
        approvalId: ticket.approvalId,
        signature: ticket.signature,
        userId: 'uid_attacker',
        userTier: 'free',
        approved: true,
      });
      expect(deniedForWrongUser.ok).toBe(false);

      const resolved = await resolvePendingToolApproval({
        approvalId: ticket.approvalId,
        signature: ticket.signature,
        userId: 'uid_multi_instance_student',
        userTier: 'fire',
        approved: false,
      });
      expect(resolved.ok).toBe(true);
      expect(resolved.approved).toBe(false);
      expect(resolved.toolName).toBe('writeVault');

      // Replaying the same approval after resolution must fail cleanly
      resetPendingApprovalsMemoryForTests();
      const replay = await resolvePendingToolApproval({
        approvalId: ticket.approvalId,
        signature: ticket.signature,
        userId: 'uid_multi_instance_student',
        userTier: 'fire',
        approved: true,
      });
      expect(replay.ok).toBe(false);
    });

    it('hydrates completed YouTube study jobs from shared Firestore when local memory cache is cold', async () => {
      const videoId = 'dQw4w9WgXcQ';
      await sharedFirestore.setDoc(SERVER_COLLECTIONS.STUDY_JOBS, videoId, {
        jobId: videoId,
        videoId,
        status: 'completed',
        partial: false,
        completedStages: ['chapters', 'flashcards', 'quiz'],
        study: {
          title: 'Distributed Systems Lecture',
          summary: 'Overview of consensus protocols and fault tolerance.',
          chapters: [{ title: 'Intro', startSec: 0, summary: 'Basics' }],
          flashcards: Array.from({ length: 5 }, (_, i) => ({
            id: `fc_${i}`,
            front: `Concept ${i + 1}`,
            back: `Explanation ${i + 1}`,
          })),
          quiz: Array.from({ length: 5 }, (_, i) => ({
            id: `q_${i}`,
            question: `Question ${i + 1}`,
            options: ['A', 'B', 'C', 'D'],
            correctIndex: 0,
            explanation: 'Verified explanation',
          })),
        },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      const statusRes = await request(app).get(`/api/youtube/study/status?videoId=${videoId}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.success).toBe(true);
      expect(statusRes.body.status).toBe('completed');
      expect(statusRes.body.study.quiz.length).toBe(5);
    });
  });
});
