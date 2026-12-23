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
import sharp from 'sharp';
import { isServerUnlimitedModel } from '../server/rateLimiter';
import {
  extractLocalOcrText,
  inspectImageWithSharp,
} from '../server/localVisionOcr';
import {
  GROK_MODELS,
  getBestModelForAttachments,
  getDefaultVisionModel,
} from '../src/components/GrokModelPicker';

const EXPECTED_ACTIVE_PROVIDERS = [
  'Zero MoonMath',
  'BeatAPI',
  'Open Free Gateway',
  'Intern InkStone',
  'IteraCompute',
  'Token Harbor',
  'FLM',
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
  it('exposes real vision models from already-integrated providers in GROK_MODELS', () => {
    expect(GROK_MODELS.length).toBeGreaterThanOrEqual(15);
    const providers = new Set(GROK_MODELS.map((m) => m.provider));
    for (const expected of EXPECTED_ACTIVE_PROVIDERS) {
      expect(providers.has(expected), `Missing provider "${expected}" in GROK_MODELS`).toBe(true);
    }
    expect(providers.has('Gemini')).toBe(false);
    expect(providers.has('Multimodal Vision')).toBe(false);
    expect(GROK_MODELS[0]?.id).toBe('zro-deepseek-v4.1-flash');
    expect(GROK_MODELS.some((m) => m.id === 'beat-gemini-3.8-flash-free' && m.supportsVision)).toBe(true);
    expect(GROK_MODELS.some((m) => m.id === 'fgw-nemotron-3.5-super-vl-free' && m.supportsVision)).toBe(true);
    expect(GROK_MODELS.some((m) => m.id === 'intern-deepseek-v4-flash-vision' && m.supportsVision)).toBe(true);
    expect(GROK_MODELS.some((m) => m.id === 'itera-qwen3.8-27b' && m.supportsVision)).toBe(true);
    expect(getDefaultVisionModel().id).toBe('beat-gemini-3.8-flash-free');
    expect(getDefaultVisionModel().supportsVision).toBe(true);
  });

  it('auto-selects the best AI model for uploaded images, documents, Drive files, and code', () => {
    const imgChoice = getBestModelForAttachments([{ name: 'screenshot.jpg', type: 'image/jpeg', size: 12000 }]);
    expect(imgChoice.reason).toBe('vision');
    expect(imgChoice.model.id).toBe('beat-gemini-3.8-flash-free');

    const pdfChoice = getBestModelForAttachments([{ name: 'paper.pdf', type: 'application/pdf', size: 400000 }]);
    expect(pdfChoice.reason).toBe('vision');
    expect(pdfChoice.model.id).toBe('beat-gemini-3.8-flash-free');

    const docChoice = getBestModelForAttachments([{ name: 'notes.drive.txt', type: 'text/plain', size: 4000 }]);
    expect(docChoice.reason).toBe('long_context');
    expect(docChoice.model.contextLength).toBe('1M');

    const codeChoice = getBestModelForAttachments([{ name: 'app.tsx', type: 'text/plain', size: 2000 }]);
    expect(codeChoice.reason).toBe('code');
    expect(codeChoice.model.id).toBe('zro-deepseek-v4.1-flash');
  });

  it('treats active provider vision models, defaults, and keyless FLM Auto as unlimited on the server', () => {
    expect(isServerUnlimitedModel('beat-gemini-3.8-flash-free')).toBe(true);
    expect(isServerUnlimitedModel('gemini-3.8-flash-free')).toBe(true);
    expect(isServerUnlimitedModel('fgw-nemotron-3.5-super-vl-free')).toBe(true);
    expect(isServerUnlimitedModel('intern-deepseek-v4-flash-vision')).toBe(true);
    expect(isServerUnlimitedModel('itera-qwen3.8-27b')).toBe(true);
    expect(isServerUnlimitedModel('kinich-vision')).toBe(true);
    expect(isServerUnlimitedModel('kinich-omni')).toBe(true);
    expect(isServerUnlimitedModel('kinich-swift')).toBe(true);
    expect(isServerUnlimitedModel('gemini-helium')).toBe(true);
    expect(isServerUnlimitedModel('gemini-4-hydrogen')).toBe(true);
    expect(isServerUnlimitedModel('gemini-3.5-flash-lite')).toBe(true);
    expect(isServerUnlimitedModel('flm/auto')).toBe(true);
  });
});

describe('Local vision OCR & visual inspection fallback', () => {
  it('extracts text and sharp visual metadata from an uploaded PNG image', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="240">
      <rect width="900" height="240" fill="#ffffff"/>
      <text x="40" y="95" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" font-weight="bold" fill="#111111">Schematic of bulb</text>
      <text x="40" y="165" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" fill="#111111">100W tungsten filament</text>
    </svg>`;
    const pngBuf = await sharp(Buffer.from(svg)).png().toBuffer();
    const dataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;

    const [visual, ocr] = await Promise.all([
      inspectImageWithSharp(dataUrl),
      extractLocalOcrText(dataUrl),
    ]);

    expect(visual).not.toBeNull();
    expect(visual?.width).toBe(900);
    expect(visual?.height).toBe(240);
    expect(visual?.isDark).toBe(false);
    expect(ocr.text.toLowerCase()).toContain('bulb');
    expect(ocr.text.toLowerCase()).toContain('tungsten');
  }, 20000);
});
