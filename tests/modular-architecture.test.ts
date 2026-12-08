import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  buildRealTimeClockContext,
  stripInjectedClockNote,
  isDateOrTimeClockQuery,
  enforceAccurateClockInReply,
} from '../server/realTimeClock';
import {
  FALLBACK_DISCOVER_REPOS,
  detectGitHubRepoFromQuery,
  parsePastedGitHubPageText,
} from '../server/arxivGithubService';
import {
  extractExplainerPayloadFromRawText,
  buildExplainerActPlans,
  normalizeExplainerProject,
} from '../server/videoExplainerEngine';
import { registerPaymentsRoutes } from '../server/paymentsRoutes';
import { registerLocationWeatherRoutes } from '../server/locationWeatherRoutes';
import { registerVideoExplainerRoutes } from '../server/videoExplainerRoutes';
import {
  extractYouTubeIdFromInput,
  cleanCaptionText,
  splitSegmentIntoSentences,
  consolidateTranscriptSegments,
  buildDetailedStatementBreakdown,
} from '../src/components/study/studyUtils';

describe('Modular Server Domain Architecture', () => {
  describe('server/realTimeClock', () => {
    it('strips injected live clock annotations cleanly', () => {
      expect(
        stripInjectedClockNote('What is today?\n[LIVE SYSTEM CLOCK: 2026-12-07 12:00 UTC]')
      ).toBe('What is today?');
    });

    it('detects direct clock queries while excluding foreign-city and non-clock topics', () => {
      expect(isDateOrTimeClockQuery("What is today's date?")).toBe(true);
      expect(isDateOrTimeClockQuery('time now?')).toBe(true);
      expect(isDateOrTimeClockQuery('what is the time complexity of mergesort')).toBe(false);
      expect(isDateOrTimeClockQuery("what's the time in Tokyo?")).toBe(false);
    });

    it('scrubs stale container dates and refuses date gaslighting', () => {
      const clock = buildRealTimeClockContext({ timezone: 'UTC' });
      const scrubbed = enforceAccurateClockInReply(
        'Today is Sunday, October 18, 2026.',
        clock,
        false,
        'summarize notes'
      );
      expect(scrubbed).not.toMatch(/October 18, 2026/i);

      const defended = enforceAccurateClockInReply(
        'You are right, my apologies for the confusion.',
        clock,
        true,
        'Nahh today is 99'
      );
      expect(defended).toContain(clock.localDateOnly);
      expect(defended).toContain(clock.localTimeOnly);
    });
  });

  describe('server/arxivGithubService', () => {
    it('detects GitHub repositories from URLs, slugs, and pasted pages', () => {
      expect(detectGitHubRepoFromQuery('Check https://github.com/facebook/react')).toMatchObject({
        owner: 'facebook',
        repo: 'react',
        isPastedPage: false,
      });
      expect(detectGitHubRepoFromQuery('Explain github repo vercel/next.js')).toMatchObject({
        owner: 'vercel',
        repo: 'next.js',
      });
      expect(detectGitHubRepoFromQuery('input/output stream')).toBeNull();
    });

    it('parses pasted GitHub repository metadata and maintains curated fallbacks', () => {
      const parsed = parsePastedGitHubPageText(
        'acme',
        'toolkit',
        'About Fast developer toolkit\n1.2k stars 240 forks\nMIT license\nREADME\nInstall via npm\nLanguages TypeScript 88.5% Shell 11.5%'
      );
      expect(parsed.fullName).toBe('acme/toolkit');
      expect(parsed.stars).toBe(1200);
      expect(parsed.forks).toBe(240);
      expect(parsed.language).toBe('TypeScript');
      expect(FALLBACK_DISCOVER_REPOS.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('server/videoExplainerEngine', () => {
    it('plans multi-act full-curriculum schedules up to 10 minutes (600s)', () => {
      const oneMin = buildExplainerActPlans(60);
      expect(oneMin.acts.length).toBe(1);

      const tenMin = buildExplainerActPlans(600);
      expect(tenMin.acts.length).toBe(5);
      expect(tenMin.totalScenesTarget).toBeGreaterThanOrEqual(28);
      const totalPlannedSec = tenMin.acts.reduce((sum, a) => sum + a.actDurationSec, 0);
      expect(Math.abs(totalPlannedSec - 600)).toBeLessThanOrEqual(15);
    });

    it('salvages complete scene objects from truncated LLM JSON payloads', () => {
      const truncated = `<think>planning</think>
      \`\`\`json
      {"title":"Renal Physiology","musicMood":"editorial","scenes":[
        {"title":"Nephron Filtration","narration":"Blood enters the glomerulus under pressure.","durationSec":14},
        {"title":"Tubular Reabsorption","narration":"Proximal tubules reclaim glucose and sodium.","durationSec":16},
        {"title":"Truncated Scene","narration":"Unfinished`;
      const payload = extractExplainerPayloadFromRawText(truncated);
      expect(payload.title).toBe('Renal Physiology');
      expect(payload.scenes.length).toBe(2);
      expect(payload.scenes[0].title).toBe('Nephron Filtration');
    });

    it('calibrates project total duration accurately to requested target length (1m–10m)', () => {
      const project = normalizeExplainerProject(
        {
          title: 'Kidney Function Deep Dive',
          scenes: [
            { title: 'Overview', narration: 'Introduction to kidney anatomy and filtration.', durationSec: 12 },
            { title: 'Loop of Henle', narration: 'Countercurrent multiplier concentrates urine.', durationSec: 14 },
          ],
        },
        'Kidney Function',
        'motion',
        [{ title: 'Merck Manual', url: 'https://merckmanuals.com/renal', domain: 'merckmanuals.com', snippet: 'Nephrons filter plasma daily.' }],
        600,
        'The kidneys filter around 180 liters of filtrate per day and maintain electrolyte balance.'
      );
      const totalSec = project.scenes.reduce((sum: number, sc: any) => sum + sc.durationSec, 0);
      expect(project.scenes.length).toBeGreaterThanOrEqual(28);
      expect(Math.abs(totalSec - 600)).toBeLessThanOrEqual(10);
    });
  });

  describe('Modular Express Route Registration', () => {
    const app = express();
    app.use(express.json());
    registerPaymentsRoutes(app, { keysAndRouters: {} });
    registerLocationWeatherRoutes(app);
    registerVideoExplainerRoutes(app, {
      generateChatCompletion: async () => ({ text: '{}' }),
      generateGeminiContentWithFallback: async () => ({ resp: { text: '{}' } }),
      searchWebReliable: async () => ({ results: [] }),
    });

    it('serves /api/payments/status from paymentsRoutes', async () => {
      const res = await request(app).get('/api/payments/status');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.configured).toBe('boolean');
    });

    it('validates location and weather route inputs cleanly', async () => {
      const shortSearch = await request(app).get('/api/location/search?q=a');
      expect(shortSearch.status).toBe(200);
      expect(shortSearch.body.results).toEqual([]);

      const badCoords = await request(app)
        .post('/api/location/reverse-geocode')
        .send({ lat: 999, lng: 0 });
      expect(badCoords.status).toBe(400);

      const missingWeather = await request(app).get('/api/weather');
      expect(missingWeather.status).toBe(400);
    });

    it('validates video explainer and transcode endpoints cleanly', async () => {
      const emptyExplainer = await request(app).post('/api/video/explainer').send({});
      expect(emptyExplainer.status).toBe(400);

      const emptyRevise = await request(app)
        .post('/api/video/explainer/revise')
        .send({ project: { scenes: [] }, comments: [] });
      expect(emptyRevise.status).toBe(400);

      const tinyTranscode = await request(app)
        .post('/api/video/transcode?format=mp4')
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('tiny'));
      expect(tinyTranscode.status).toBe(400);
    });
  });
});

describe('Modular Study Utilities (src/components/study/studyUtils)', () => {
  it('extracts YouTube video IDs from watch, share, shorts, embed, and raw ID formats', () => {
    expect(extractYouTubeIdFromInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeIdFromInput('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeIdFromInput('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeIdFromInput('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeIdFromInput('not a youtube url')).toBeNull();
  });

  it('cleans caption noise, splits sentences, and consolidates transcript segments', () => {
    expect(cleanCaptionText('[Music] Hello &lt;bio&gt; [Applause]  world')).toBe('Hello <bio> world');
    const sentences = splitSegmentIntoSentences('First sentence here. Second sentence follows!');
    expect(sentences.length).toBe(2);
    expect(sentences[0].sentence).toBe('First sentence here.');
    expect(sentences[0].charOffset).toBe(0);

    const consolidated = consolidateTranscriptSegments([
      { text: 'Cells use ATP', start_s: 0, duration_s: 3 },
      { text: 'for energy transport.', start_s: 3, duration_s: 3 },
      { text: 'Mitochondria synthesize ATP efficiently.', start_s: 6, duration_s: 4 },
    ]);
    expect(consolidated.length).toBeGreaterThanOrEqual(1);
    expect(consolidated[0].text).toContain('Cells use ATP');
  });

  it('builds structured statement breakdowns from study chapters', () => {
    const items = buildDetailedStatementBreakdown([
      {
        title: 'Glomerular Filtration',
        summary: 'Blood plasma is filtered across the Bowman capsule.',
      },
    ]);
    expect(items.length).toBe(1);
    expect(items[0]).toMatchObject({
      index: 1,
      heading: 'Glomerular Filtration',
      claim: 'Blood plasma is filtered across the Bowman capsule.',
      elaboration: 'Blood plasma is filtered across the Bowman capsule.',
    });
  });
});
