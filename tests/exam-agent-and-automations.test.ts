import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  CONNECTOR_CATALOG,
  isAllowedConnectorSlug,
  isWriteActionPrompt,
  registerAutomationsRoutes,
} from '../server/automationsRoutes';
import { isValidComposioToolSlug, isWriteToolSlug } from '../server/composioClient';
import { ExamAgentStore } from '../src/lib/examAgentStore';

describe('Backend Automations & Connectors routes', () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  let app: express.Express;

  beforeEach(() => {
    delete process.env.COMPOSIO_API_KEY;
    app = express();
    app.use(express.json());
    registerAutomationsRoutes(app);
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
  });

  it('exposes curated connectors including Salesforce, Google Workspace, Notion, Slack, GitHub, and Linear', () => {
    expect(isAllowedConnectorSlug('salesforce')).toBe(true);
    expect(isAllowedConnectorSlug('hubspot')).toBe(true);
    expect(isAllowedConnectorSlug('jira')).toBe(true);
    expect(isAllowedConnectorSlug('gmail')).toBe(true);
    expect(isAllowedConnectorSlug('notion')).toBe(true);
    expect(isAllowedConnectorSlug('malicious-slug')).toBe(false);
    expect(CONNECTOR_CATALOG.length).toBeGreaterThanOrEqual(15);
  });

  it('detects write/mutating automation prompts that require confirmation', () => {
    expect(isWriteActionPrompt('Send a Slack reminder to my team')).toBe(true);
    expect(isWriteActionPrompt('Create a Salesforce task for Acme')).toBe(true);
    expect(isWriteActionPrompt('Summarize my open GitHub pull requests')).toBe(false);
  });

  it('returns apps catalog safely without leaking secrets when COMPOSIO_API_KEY is unset', async () => {
    const res = await request(app).get('/api/automations/apps');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.configured).toBe(false);
    expect(Array.isArray(res.body.apps)).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('COMPOSIO_API_KEY=');
  });

  it('rejects unsupported connector slugs with 400', async () => {
    const res = await request(app).post('/api/automations/apps/../../etc/passwd/connect').send({});
    expect([400, 404]).toContain(res.status);
    const bad = await request(app).post('/api/automations/apps/unknown_app/connect').send({});
    expect(bad.status).toBe(400);
  });

  it('requires secret configuration on connect when COMPOSIO_API_KEY is unset', async () => {
    const res = await request(app).post('/api/automations/apps/salesforce/connect').send({});
    expect(res.status).toBe(503);
    expect(res.body.requiresSecret).toBe(true);
  });

  it('blocks unapproved write-action automations with 409 confirmation gate', async () => {
    const res = await request(app).post('/api/automations/run').send({
      title: 'Send weekly email',
      prompt: 'Send a summary email to my study group',
      connectors: ['gmail'],
      approved: false,
    });
    expect(res.status).toBe(409);
    expect(res.body.requiresApproval).toBe(true);
  });

  it('validates Composio tool slugs and blocks unapproved write tool calls with 409', async () => {
    expect(isValidComposioToolSlug('HACKERNEWS_GET_FRONTPAGE')).toBe(true);
    expect(isValidComposioToolSlug('bad-slug!')).toBe(false);
    expect(isWriteToolSlug('HACKERNEWS_GET_FRONTPAGE')).toBe(false);
    expect(isWriteToolSlug('GMAIL_FETCH_EMAILS')).toBe(false);
    expect(isWriteToolSlug('GMAIL_SEND_EMAIL')).toBe(true);
    expect(isWriteToolSlug('GITHUB_CREATE_AN_ISSUE')).toBe(true);

    const bad = await request(app).post('/api/automations/tools/execute').send({
      toolSlug: 'bad slug!',
      arguments: {},
    });
    expect(bad.status).toBe(400);

    const writeBlocked = await request(app).post('/api/automations/tools/execute').send({
      toolSlug: 'GMAIL_SEND_EMAIL',
      arguments: { to: 'test@example.com' },
      approved: false,
    });
    expect(writeBlocked.status).toBe(409);
    expect(writeBlocked.body.requiresApproval).toBe(true);

    const readNoKey = await request(app).post('/api/automations/tools/execute').send({
      toolSlug: 'HACKERNEWS_GET_FRONTPAGE',
      arguments: {},
    });
    expect(readNoKey.status).toBe(503);
    expect(readNoKey.body.requiresSecret).toBe(true);
  });
});

describe('Exam Agent real ts-fsrs v6 scheduling math', () => {
  const mem = new Map<string, string>();
  const origLS = (globalThis as any).localStorage;
  const origWin = (globalThis as any).window;

  beforeEach(() => {
    mem.clear();
    (globalThis as any).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, v),
      removeItem: (k: string) => mem.delete(k),
    };
    (globalThis as any).window = {
      dispatchEvent: () => true,
    };
  });

  afterEach(() => {
    (globalThis as any).localStorage = origLS;
    (globalThis as any).window = origWin;
  });

  it('assigns higher stability to Easy recall than Again and decays naturally over time', () => {
    const now = Date.now();
    const day = 86_400_000;
    ExamAgentStore.updateFsrsSettings({
      desiredRetention: 0.92,
      targetExamDate: new Date(now + 14 * day).toISOString().slice(0, 10),
    });

    ExamAgentStore.recordFeynmanSession({
      topic: 'Thermodynamics',
      examName: 'JEE Main',
      explanation: 'Energy is conserved and entropy increases in isolated systems.',
      scorePct: 92,
      clarityPct: 92,
      accuracyPct: 94,
      completenessPct: 90,
      verdict: 'Strong',
      nailed: ['Energy conservation'],
      gaps: [],
      missingTerms: [],
      modelAnswer: 'Clear',
    });

    ExamAgentStore.recordFeynmanSession({
      topic: 'Electrostatics',
      examName: 'JEE Main',
      explanation: 'Charges push or pull.',
      scorePct: 35,
      clarityPct: 35,
      accuracyPct: 35,
      completenessPct: 35,
      verdict: 'Needs work',
      nailed: [],
      gaps: ['Coulomb inverse square law'],
      missingTerms: ['Permittivity'],
      modelAnswer: 'Clear',
    });

    const ovNow = ExamAgentStore.getRetentionOverview(now);
    const ov14 = ExamAgentStore.getRetentionOverview(now + 14 * day);

    const thermo = ovNow.topics.find((t) => t.topic === 'Thermodynamics')!;
    const elec = ovNow.topics.find((t) => t.topic === 'Electrostatics')!;
    expect(thermo.stabilityDays).toBeGreaterThan(elec.stabilityDays);
    expect(elec.isDueNow).toBe(true);
    expect(ovNow.daysUntilExam).not.toBeNull();
    expect(ovNow.projectedRetentionAtExam).toBeGreaterThan(0);

    const thermo14 = ov14.topics.find((t) => t.topic === 'Thermodynamics')!;
    const elec14 = ov14.topics.find((t) => t.topic === 'Electrostatics')!;
    expect(thermo14.retentionPct).toBeGreaterThan(elec14.retentionPct);
    expect(ExamAgentStore.findTopicRetention('thermo', now)).toBe(thermo.retentionPct);
  });
});
