import { afterEach, describe, expect, it, vi } from 'vitest';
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
import {
  DEFAULT_COMPOSIO_MCP_URL,
  installAgentSkill,
  loadInstalledAgentSkills,
  matchSkillsForPrompt,
  setAgentSkillEnabled,
} from '../server/agentSkillsAndMcp';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  hasWorkspaceAccessToken,
  setWorkspaceAccessToken,
  WORKSPACE_SCOPES,
} from '../src/lib/workspaceToken';

const MOCK_USAGE = {
  inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 25, text: 25, reasoning: 0 },
};

describe('Vercel AI SDK Tool Calling, Open-Standard Agent Skills, Composio MCP & Google Workspace Connectors', () => {
  afterEach(() => {
    resetGeminiAuthCircuitBreaker();
    clearWorkspaceAccessToken();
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

  it('loads open-standard SKILL.md packages from .agents/skills/, installs npx skills specs, and auto-matches prompts', () => {
    const installed = loadInstalledAgentSkills();
    const skillIds = installed.map((s) => s.id);
    expect(skillIds).toEqual(
      expect.arrayContaining([
        'anatomy',
        'academic-deep-research',
        'workspace-calendar-gmail',
        'composio-mcp-integrations',
        'stem-exam-mastery',
        'socratic-feynman-tutor',
        'mindcase',
      ])
    );

    const anatomyMatch = matchSkillsForPrompt('Create an isometric cutaway diagram of a token bucket');
    expect(anatomyMatch.matchedSkills.some((s) => s.id === 'anatomy')).toBe(true);
    expect(anatomyMatch.combinedInstructions).toContain('svg-render');

    // Enable optional backend catalog skill: claim-fact-verifier
    const newlyInstalled = installAgentSkill({
      commandOrRepo: 'kinich://skills/claim-fact-verifier',
      skillName: 'claim-fact-verifier',
    });
    expect(newlyInstalled.id).toBe('claim-fact-verifier');
    expect(newlyInstalled.repository).toBe('kinich-ai/backend-skills');

    // Match skills for a prompt mentioning calendar & gmail
    const match = matchSkillsForPrompt('Check my google calendar and gmail inbox for tomorrow exam');
    expect(match.matchedSkills.some((s) => s.id === 'workspace-calendar-gmail')).toBe(true);
    expect(match.combinedInstructions).toContain('workspace-calendar-gmail');

    // Toggle skill off and back on
    const disabled = setAgentSkillEnabled('claim-fact-verifier', false);
    expect(disabled?.enabled).toBe(false);
    const reEnabled = setAgentSkillEnabled('claim-fact-verifier', true);
    expect(reEnabled?.enabled).toBe(true);
  });

  it('manages Google Workspace OAuth access token strictly in memory with all 5 provisioned scopes', () => {
    expect(WORKSPACE_SCOPES).toEqual([
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/tasks',
      'https://www.googleapis.com/auth/drive.readonly',
    ]);
    expect(hasWorkspaceAccessToken()).toBe(false);
    setWorkspaceAccessToken('ya29.in-memory-test-token');
    expect(hasWorkspaceAccessToken()).toBe(true);
    expect(getWorkspaceAccessToken()).toBe('ya29.in-memory-test-token');
    clearWorkspaceAccessToken();
    expect(hasWorkspaceAccessToken()).toBe(false);
    expect(getWorkspaceAccessToken()).toBeNull();
  });

  it('executes multi-step Vercel AI SDK tool calls, honors selectedModel, and emits full lifecycle callbacks', async () => {
    let callIdx = 0;
    const mockModel = new MockLanguageModelV3({
      doGenerate: async () => {
        callIdx += 1;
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
    const callbackNames: string[] = [];
    const result = await runMultiAgentOrchestration(
      {
        userId: 'test-student-1',
        userTier: 'fire',
        mode: 'auto',
        selectedModel: 'zro/deepseek-v4.1-flash',
        prompt: 'Solve this physics derivation: what is the impact velocity from 45m?',
        onEvent: (ev) => events.push(ev.type),
        callbacks: {
          onStart: () => callbackNames.push('onStart'),
          onSkillActivated: () => callbackNames.push('onSkillActivated'),
          onStepStart: () => callbackNames.push('onStepStart'),
          onToolCallStart: () => callbackNames.push('onToolCallStart'),
          onToolCallFinish: () => callbackNames.push('onToolCallFinish'),
          onStepFinish: () => callbackNames.push('onStepFinish'),
          onFinish: () => callbackNames.push('onFinish'),
        },
      },
      [
        {
          id: 'selected:zromoonmath:zro/deepseek-v4.1-flash',
          providerName: 'zromoonmath',
          modelId: 'zro/deepseek-v4.1-flash',
          tier: 'balanced',
          isGemini: false,
          model: mockModel,
        },
      ]
    );

    expect(result.ok).toBe(true);
    expect(result.selectedModelRequested).toBe('zro/deepseek-v4.1-flash');
    expect(result.modelUsed).toBe('zro/deepseek-v4.1-flash');
    expect(result.text).toContain('29.71');
    expect(result.activatedSkills.some((s) => s.id === 'stem-exam-mastery')).toBe(true);
    expect(result.callbacksTrace.length).toBeGreaterThanOrEqual(5);
    expect(callbackNames).toEqual(
      expect.arrayContaining([
        'onStart',
        'onSkillActivated',
        'onStepStart',
        'onToolCallStart',
        'onToolCallFinish',
        'onStepFinish',
        'onFinish',
      ])
    );
    expect(events).toContain('orchestrator_start');
    expect(events).toContain('skill_activated');
    expect(events).toContain('step_start');
    expect(events).toContain('agent_handoff');
    expect(events).toContain('tool_call_start');
    expect(events).toContain('tool_call_result');
    expect(events).toContain('done');
  });

  it('always requires explicit user approval for mutating Google Workspace tools (createCalendarEvent)', async () => {
    let step = 0;
    const mockModel = new MockLanguageModelV3({
      doGenerate: async () => {
        step += 1;
        if (step === 1) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-cal-1',
                toolName: 'createCalendarEvent',
                input: JSON.stringify({
                  summary: 'Organic Chemistry Revision Block',
                  startIso: '2026-12-05T14:00:00Z',
                  endIso: '2026-12-05T16:00:00Z',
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
              text: 'I have prepared your Organic Chemistry Revision Block event. Please click Approve & Execute to add it to Google Calendar.',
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
        userId: 'student-cal-1',
        userTier: 'spark',
        mode: 'auto',
        prompt: 'Schedule an Organic Chemistry Revision Block on my Google Calendar tomorrow',
        requireWriteApproval: false, // Even when false, Google Workspace mutations MUST require approval
      },
      [
        {
          id: 'mock:cal',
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
    expect(result.pendingApproval?.toolName).toBe('createCalendarEvent');
    expect(result.pendingApproval?.reason).toContain('Organic Chemistry Revision Block');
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

    const badSig = await resolvePendingToolApproval({
      approvalId: pending.approvalId,
      signature: '0'.repeat(64),
      userId: 'user-owner-1',
      userTier: 'spark',
      approved: true,
    });
    expect(badSig.ok).toBe(false);

    const wrongUser = await resolvePendingToolApproval({
      approvalId: pending.approvalId,
      signature: pending.signature,
      userId: 'attacker-uid',
      userTier: 'spark',
      approved: true,
    });
    expect(wrongUser.ok).toBe(false);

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

  it('exposes /api/agents/sdk/registry, /api/agents/skills, and /api/agents/connectors/status endpoints', async () => {
    const app = express();
    app.use(express.json());
    registerAiSdkAgentRoutes(app);

    const regRes = await request(app).get('/api/agents/sdk/registry');
    expect(regRes.status).toBe(200);
    expect(regRes.body.ok).toBe(true);
    expect(regRes.body.composioMcp.defaultEndpoint).toBe(DEFAULT_COMPOSIO_MCP_URL);
    expect(regRes.body.agents.map((a: any) => a.id)).toEqual(
      expect.arrayContaining([
        'supervisor',
        'researcher',
        'sage',
        'study_coach',
        'workspace_connector',
        'verifier',
      ])
    );
    expect(regRes.body.tools.map((t: any) => t.name)).toEqual(
      expect.arrayContaining([
        'webSearch',
        'scholarlySearch',
        'calculateMath',
        'listCalendarEvents',
        'createCalendarEvent',
        'listGmailMessages',
        'createGmailDraft',
        'listGoogleTasks',
        'createGoogleTask',
        'searchDriveFiles',
        'composioMcpListTools',
        'composioMcpExecuteTool',
        'delegateWorkspaceConnector',
      ])
    );

    expect(regRes.body.modes.map((m: any) => m.id)).toEqual(
      expect.arrayContaining(['auto', 'research', 'study', 'council', 'anatomy'])
    );

    const skillsRes = await request(app).get('/api/agents/skills');
    expect(skillsRes.status).toBe(200);
    expect(skillsRes.body.ok).toBe(true);
    expect(skillsRes.body.installed.length).toBeGreaterThanOrEqual(5);

    const installRes = await request(app)
      .post('/api/agents/skills/install')
      .send({ commandOrRepo: 'kinich://skills/study-note-synthesizer', skillName: 'study-note-synthesizer' });
    expect(installRes.status).toBe(200);
    expect(installRes.body.ok).toBe(true);
    expect(installRes.body.skill.id).toBe('study-note-synthesizer');

    const statusRes = await request(app)
      .get('/api/agents/connectors/status')
      .set('X-Workspace-Access-Token', 'ya29.test');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.googleWorkspace.connected).toBe(true);
    expect(statusRes.body.composioMcp.endpoint).toBe('https://connect.composio.dev/mcp');

    const snapshot = getAiSdkOrchestratorRegistry();
    expect(snapshot.modes.length).toBe(5);

    const explicitAnatomy = matchSkillsForPrompt('Explain how a turbojet engine works', ['anatomy']);
    expect(explicitAnatomy.matchedSkills.some((s) => s.id === 'anatomy')).toBe(true);
    expect(regRes.body.tools.map((t: any) => t.name)).toContain('readDriveFile');
  });

  it('downloads real JSON and exported Google Doc contents from Drive (never metadata stubs)', async () => {
    const app = express();
    app.use(express.json());
    registerAiSdkAgentRoutes(app);

    // 1. Missing token returns 401
    const unauthRes = await request(app)
      .post('/api/agents/connectors/workspace/drive/file')
      .send({ fileId: 'file_123' });
    expect(unauthRes.status).toBe(401);

    // 2. Real JSON file download returns full textContent
    const sampleJson = JSON.stringify([{ prompt: 'Explain ATP', completion: 'Energy currency of the cell' }]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('files/file_json') && url.includes('alt=media')) {
        return new Response(sampleJson, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('files/file_json') && url.includes('fields=')) {
        return new Response(
          JSON.stringify({
            id: 'file_json',
            name: 'mixed_training_data.json',
            mimeType: 'application/json',
            size: String(sampleJson.length),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('files/file_gdoc?fields=')) {
        return new Response(
          JSON.stringify({
            id: 'file_gdoc',
            name: 'Physics Notes',
            mimeType: 'application/vnd.google-apps.document',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('files/file_gdoc/export')) {
        return new Response('Newton second law: F = ma', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const jsonRes = await request(app)
        .post('/api/agents/connectors/workspace/drive/file')
        .set('X-Workspace-Access-Token', 'ya29.valid')
        .send({ fileId: 'file_json' });
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.body.ok).toBe(true);
      expect(jsonRes.body.fileName).toBe('mixed_training_data.json');
      expect(jsonRes.body.isText).toBe(true);
      expect(jsonRes.body.textContent).toBe(sampleJson);

      const gdocRes = await request(app)
        .post('/api/agents/connectors/workspace/drive/file')
        .set('X-Workspace-Access-Token', 'ya29.valid')
        .send({ fileId: 'file_gdoc' });
      expect(gdocRes.status).toBe(200);
      expect(gdocRes.body.fileName).toBe('Physics Notes.txt');
      expect(gdocRes.body.textContent).toContain('Newton second law');

      const expiredRes = await request(app)
        .post('/api/agents/connectors/workspace/drive/file')
        .set('X-Workspace-Access-Token', 'ya29.expired')
        .send({ fileId: 'file_expired' });
      expect(expiredRes.status).toBe(401);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
