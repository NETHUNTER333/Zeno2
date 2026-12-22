import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { CURATED_SKILL_CATALOG } from '../server/agentSkillsAndMcp';
import {
  HITAISHI_COLLAB_MAX_MEMBERS,
  HITAISHI_COLLAB_ROOM_VERSION,
  HITAISHI_PLAYER_VERSION,
  HITAISHI_UPSTREAM_COMMIT,
  createHitaishiCollabRouter,
  isValidCollabSignal,
  sanitizeCollabPersonName,
} from '../server/hitaishiCollabRoutes';
import { isServerUnlimitedModel } from '../server/rateLimiter';
import { GROK_MODELS } from '../src/components/GrokModelPicker';

const FORBIDDEN_COMPANY_PROVIDER_TERMS = [
  'google',
  'openai',
  'anthropic',
  'meta ',
  'nvidia',
  'openrouter',
  'z-ai',
  'prime-intellect',
  'recursive',
  'scaledown',
  'liquid/',
  'alibaba',
  'bytedance',
  'xai',
];

describe('Anatomy skill integration', () => {
  it('registers wheresryan22/anatomy in CURATED_SKILL_CATALOG and installs SKILL.md', () => {
    const entry = CURATED_SKILL_CATALOG.find((item) => item.id === 'anatomy');
    expect(entry).toBeDefined();
    expect(fs.existsSync(path.resolve(process.cwd(), '.agents/skills/anatomy/SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.resolve(process.cwd(), '.agents/skills/anatomy/kit/iso-kit.mjs'))).toBe(true);
  });
});

describe('Hitaishi upstream collab validation & metadata', () => {
  it('sanitizes control characters and truncates display names to 24 chars', () => {
    expect(sanitizeCollabPersonName('  Nana\u0000\u001f  ')).toBe('Nana');
    expect(sanitizeCollabPersonName('A'.repeat(40)).length).toBe(24);
    expect(sanitizeCollabPersonName(123)).toBe('');
  });

  it('validates WebRTC offers, answers, and ICE candidates strictly', () => {
    expect(isValidCollabSignal({ description: { type: 'offer', sdp: 'v=0' } })).toBe(true);
    expect(isValidCollabSignal({ description: { type: 'answer', sdp: 'v=0' } })).toBe(true);
    expect(isValidCollabSignal({ description: { type: 'invalid', sdp: 'v=0' } })).toBe(false);
    expect(isValidCollabSignal({ description: { type: 'offer', sdp: 'x'.repeat(60_001) } })).toBe(false);
    expect(
      isValidCollabSignal({ candidate: { candidate: 'candidate:1 1 UDP 2130706431', sdpMid: '0', sdpMLineIndex: 0 } })
    ).toBe(true);
    expect(isValidCollabSignal({ candidate: { candidate: 'bad', sdpMLineIndex: 99 } })).toBe(false);
    expect(isValidCollabSignal(null)).toBe(false);
  });

  it('serves collab info and validates signals via Express router', async () => {
    const app = express();
    app.use(express.json());
    app.use(createHitaishiCollabRouter());
    const server = app.listen(0);
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      const infoRes = await fetch(`http://127.0.0.1:${port}/api/hitaishi/collab/info`);
      const info = await infoRes.json();
      expect(infoRes.status).toBe(200);
      expect(info.ok).toBe(true);
      expect(info.commit).toBe(HITAISHI_UPSTREAM_COMMIT);
      expect(info.playerVersion).toBe(HITAISHI_PLAYER_VERSION);
      expect(info.roomVersion).toBe(HITAISHI_COLLAB_ROOM_VERSION);
      expect(info.maxMembers).toBe(HITAISHI_COLLAB_MAX_MEMBERS);

      const valRes = await fetch(`http://127.0.0.1:${port}/api/hitaishi/collab/validate-signal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Hitaishi\u0000',
          signal: { description: { type: 'offer', sdp: 'v=0' } },
        }),
      });
      const val = await valRes.json();
      expect(valRes.status).toBe(200);
      expect(val.name).toBe('Hitaishi');
      expect(val.validSignal).toBe(true);
    } finally {
      server.close();
    }
  });
});

describe('Model selector hygiene & free tier defaults', () => {
  it('uses default model names without exposing provider/company names', () => {
    expect(GROK_MODELS.length).toBeGreaterThanOrEqual(10);
    for (const model of GROK_MODELS) {
      const text = `${model.name} ${model.description}`.toLowerCase();
      for (const term of FORBIDDEN_COMPANY_PROVIDER_TERMS) {
        expect(text.includes(term), `Model "${model.id}" leaks provider term "${term}" in "${text}"`).toBe(false);
      }
      expect(model.name).not.toMatch(/^kinich\s/i);
      expect(model.requiredTier).toBe('free');
    }
    expect(GROK_MODELS.find((m) => m.id === 'kinich-omni')?.name).toBe('Gemini 4 Hydrogen');
  });

  it('treats active Kinich defaults as unlimited on the server', () => {
    expect(isServerUnlimitedModel('kinich-omni')).toBe(true);
    expect(isServerUnlimitedModel('kinich-swift')).toBe(true);
    expect(isServerUnlimitedModel('gemini-4-hydrogen')).toBe(true);
    expect(isServerUnlimitedModel('gemini-3.1-flash-lite')).toBe(true);
  });
});
