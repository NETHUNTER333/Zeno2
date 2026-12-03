import { afterEach, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { MockLanguageModelV3 } from 'ai/test';
import {
  formatCleanProviderError,
  isGeminiAuthBlocked,
  isGeminiAuthError,
  recordGeminiAuthFailure,
  resetGeminiAuthCircuitBreaker,
} from '../server/aiSdkModels';
import { evaluateSafeMathExpression } from '../server/aiSdkTools';
import {
  getAiSdkOrchestratorRegistry,
  resolvePendingToolApproval,
  runMultiAgentOrchestration,
} from '../server/aiSdkOrchestrator';
import { registerAiSdkAgentRoutes } from '../server/aiSdkRoutes';
import { sanitizeErrorMessage } from '../server/config';

const MOCK_USAGE = {
  inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 25, text: 25, reasoning: 0 },
};

describe('Vercel AI SDK Tool Calling & Internal Multi-Agent Orchestration', () => {
  afterEach(() => {
    resetGeminiAuthCircuitBreaker();
  });

  it('evaluates deterministic STEM math expressions safely without eval', () => {
    expect(evaluateSafeMathExpression('2 + 3 * 4').value).toBe(14);
    expect(evaluateSafeMathExpression('sqrt(144) + 2^5').value).toBe(44);
    expect(evaluateSafeMathExpression('sin(pi / 2)').value).toBeCloseTo(1, 10);
    expect(() => evaluateSafeMathExpression('10 / 0')).toThrow(/Division by zero/i);
    expect(() => evaluateSafeMathExpression('process.exit(1)')).toThrow();
  });

  it('trips shared Gemini auth circuit breaker and sanitizes 401 ACCOUNT_STATE_INVALID errors', () => {
    const rawGoogleRpcErr = new Error(
      '{"error":{"code":401,"message":"The bound service account is deleted or disabled.","status":"UNAUTHENTICATED","details":[{"reason":"ACCOUNT_STATE_INVALID"}]}}'
    );

    expect(isGeminiAuthBlocked()).toBe(false);
    expect(isGeminiAuthError(rawGoogleRpcErr)).toBe(true);
    expect(recordGeminiAuthFailure(rawGoogleRpcErr)).toBe(true);
    expect(isGeminiAuthBlocked()).toBe(true);

    const clean = formatCleanProviderError(rawGoogleRpcErr);
    expect(clean).toContain('Settings > Secrets');
    expect(clean).not.toContain('ACCOUNT_STATE_INVALID');

    const sanitized = sanitizeErrorMessage(rawGoogleRpcErr);
    expect(sanitized).toContain('Settings > Secrets');
    expect(sanitized).not.toContain('ACCOUNT_STATE_INVALID');
  });

  it('executes multi-step Vercel AI SDK tool calls and internal sub-agent delegation', async () => {
    let callIdx = 0;
    const mockModel = new MockLanguageModelV3({
      doGenerate: async () => {
        callIdx += 1;
        // Call 1: Supervisor delegates to Study Coach
        if (callIdx === 1) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-del-1',
                toolName: 'delegateStudyCoach',
                input: JSON.stringify({
                  task: 'Calculate sqrt(2 * 9.81 * 45) for free-fall velocity from 45m.',
                }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage: MOCK_USAGE,
            warnings: [],
          };
        }
        // Call 2: Study Coach invokes calculateMath tool
        if (callIdx === 2) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-math-1',
                toolName: 'calculateMath',
                input: JSON.stringify({
                  expression: 'sqrt(2 * 9.81 * 45)',
                  unit: 'm/s',
                }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage: MOCK_USAGE,
            warnings: [],
          };
        }
        // Call 3: Study Coach summarizes verified math result
        if (callIdx === 3) {
          return {
            content: [
              {
                type: 'text',
                text: 'Verified impact speed is 29.7136 m/s using v = sqrt(2gh).',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: MOCK_USAGE,
            warnings: [],
          };
        }
        // Call 4: Supervisor synthesizes final answer
        return {
          content: [
            {
              type: 'text',
              text: 'Using $v = \\sqrt{2gh}$, an object dropped from 45 m reaches **29.71 m/s**.',
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: MOCK_USAGE,
          warnings: [],
        };
      },
    });

    const events: string[] = [];
    const result = await runMultiAgentOrchestration(
      {
        userId: 'test-student-1',
        userTier: 'fire',
        mode: 'auto',
        prompt: 'What is the impact velocity from 45m?',
        onEvent: (ev) => events.push(ev.type),
      },
      [
        {
          id: 'mock:test',
          providerName: 'mock',
          modelId: 'mock-v3',
          tier: 'balanced',
          isGemini: false,
          model: mockModel,
        },
      ]
    );

    expect(result.ok).toBe(true);
    expect(result.text).toContain('29.71');
    expect(result.handoffs.length).toBe(1);
    expect(result.handoffs[0].toAgentId).toBe('study_coach');
    expect(result.handoffs[0].status).toBe('completed');
    expect(result.toolCalls.some((t) => t.toolName === 'delegateStudyCoach')).toBe(true);
    expect(result.toolCalls.some((t) => t.toolName === 'calculateMath' && t.status === 'completed')).toBe(
      true
    );
    expect(events).toContain('orchestrator_start');
    expect(events).toContain('agent_handoff');
    expect(events).toContain('tool_call_start');
    expect(events).toContain('tool_call_result');
    expect(events).toContain('done');
  });

  it('enforces HMAC-signed approval gate on writeVault when requireWriteApproval is true', async () => {
    let step = 0;
    const mockModel = new MockLanguageModelV3({
      doGenerate: async () => {
        step += 1;
        if (step === 1) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-write-1',
                toolName: 'writeVault',
                input: JSON.stringify({
                  title: 'Kinematics Summary',
                  subject: 'Physics',
                  chapter: 'Free Fall',
                  tldr: 'Free fall obeys v = sqrt(2gh) in vacuum.',
                  keyPoints: ['Acceleration g = 9.81 m/s^2'],
                  tags: ['physics', 'kinematics'],
                }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage: MOCK_USAGE,
            warnings: [],
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: 'Prepared your Kinematics Summary note. Click Approve to save it into your Vault.',
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: MOCK_USAGE,
          warnings: [],
        };
      },
    });

    const result = await runMultiAgentOrchestration(
      {
        userId: 'user-owner-1',
        userTier: 'spark',
        mode: 'auto',
        prompt: 'Save a physics note on Free Fall into my Vault',
        requireWriteApproval: true,
      },
      [
        {
          id: 'mock:approval',
          providerName: 'mock',
          modelId: 'mock-v3',
          tier: 'balanced',
          isGemini: false,
          model: mockModel,
        },
      ]
    );

    expect(result.ok).toBe(true);
    expect(result.pendingApproval).toBeDefined();
    const pending = result.pendingApproval!;

    // Reject forged signature
    const badSig = await resolvePendingToolApproval({
      approvalId: pending.approvalId,
      signature: '0'.repeat(64),
      userId: 'user-owner-1',
      userTier: 'spark',
      approved: true,
    });
    expect(badSig.ok).toBe(false);

    // Reject wrong user
    const wrongUser = await resolvePendingToolApproval({
      approvalId: pending.approvalId,
      signature: pending.signature,
      userId: 'attacker-uid',
      userTier: 'spark',
      approved: true,
    });
    expect(wrongUser.ok).toBe(false);

    // Succeed with valid HMAC signature and owner UID
    const approved = await resolvePendingToolApproval({
      approvalId: pending.approvalId,
      signature: pending.signature,
      userId: 'user-owner-1',
      userTier: 'spark',
      approved: true,
    });
    expect(approved.ok).toBe(true);
    expect(approved.approved).toBe(true);
    expect((approved.result as any)?.saved).toBe(true);
  });

  it('exposes /api/agents/sdk/registry and validates orchestrate/approve endpoints', async () => {
    const app = express();
    app.use(express.json());
    registerAiSdkAgentRoutes(app);

    const regRes = await request(app).get('/api/agents/sdk/registry');
    expect(regRes.status).toBe(200);
    expect(regRes.body.ok).toBe(true);
    expect(regRes.body.agents.map((a: any) => a.id)).toEqual(
      expect.arrayContaining(['supervisor', 'researcher', 'sage', 'study_coach', 'verifier'])
    );
    expect(regRes.body.tools.map((t: any) => t.name)).toEqual(
      expect.arrayContaining(['webSearch', 'scholarlySearch', 'calculateMath', 'delegateResearcher'])
    );

    const badReq = await request(app).post('/api/agents/orchestrate').send({ prompt: '' });
    expect(badReq.status).toBe(400);

    const badApproval = await request(app)
      .post('/api/agents/orchestrate/approve')
      .send({ approvalId: 'nonexistent', signature: 'a'.repeat(32), approved: true });
    expect(badApproval.status).toBe(403);

    const snapshot = getAiSdkOrchestratorRegistry();
    expect(snapshot.modes.length).toBe(4);
  });
});
