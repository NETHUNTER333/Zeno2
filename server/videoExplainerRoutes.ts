import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { validateSafePublicUrl } from './config';
import {
  SYSTEM_EXPLAINER_DIRECTOR_PROMPT,
  buildExplainerActPlans,
  buildExplainerActPrompt,
  extractExplainerPayloadFromRawText,
  normalizeExplainerProject,
  type ExplainerWebSource,
} from './videoExplainerEngine';

export interface VideoExplainerRoutesDeps {
  generateChatCompletion: (
    messages: Array<{ role: string; content: any }>,
    model: string,
    isResearchModeParam?: boolean,
    requestedLanguageParam?: string | null,
    tuningOptions?: any
  ) => Promise<{ text?: string } | any>;
  generateGeminiContentWithFallback: (
    prompt: string,
    preferJson?: boolean
  ) => Promise<{ resp?: { text?: string } } | any>;
  searchWebReliable: (
    query: string,
    mode?: any
  ) => Promise<{ results?: Array<{ title?: string; url?: string; snippet?: string }> } | null>;
}

export function registerVideoExplainerRoutes(
  app: express.Express,
  deps: VideoExplainerRoutesDeps
): void {
  const runExplainerDirectorBatch = async (systemPrompt: string, userPrompt: string): Promise<string> => {
    const candidates: Array<Promise<string>> = [];

    candidates.push(
      (async () => {
        const res = await Promise.race([
          deps.generateChatCompletion(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            'zro/deepseek-v4.1-flash',
            false,
            null,
            { temperature: 0.52, reasoningEffort: 'low' }
          ),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Explainer chat completion timeout')), 35000)
          ),
        ]);
        const text = String(res?.text || '').trim();
        if (!text || (!text.includes('{') && !text.includes('['))) {
          throw new Error('Non-JSON response from chat completion');
        }
        return text;
      })()
    );

    candidates.push(
      (async () => {
        const { resp } = await Promise.race([
          deps.generateGeminiContentWithFallback(`${systemPrompt}\n\n${userPrompt}`, true),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Explainer fallback timeout')), 35000)
          ),
        ]);
        const text = String(resp?.text || '').trim();
        if (!text || (!text.includes('{') && !text.includes('['))) {
          throw new Error('Non-JSON response from fallback engine');
        }
        return text;
      })()
    );

    try {
      return await Promise.any(candidates);
    } catch {
      return '';
    }
  };

  app.post('/api/video/generate', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        return res.status(400).json({ success: false, error: 'Prompt is required' });
      }

      const resolution = String(req.body?.resolution || '720p').trim();
      const duration = Math.min(30, Math.max(5, Number(req.body?.duration) || 10));

      const monidKey = process.env.MONID_API_KEY || '';
      if (!monidKey) {
        const zenoApiOrigin =
          process.env.ZENO_API_ORIGIN ||
          'https://prod-main-zeno-api-c257d4-00gfx3c9932.compute.instacloud-edge.com';
        const upstreamRes = await fetch(`${zenoApiOrigin.replace(/\/$/, '')}/api/video/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ prompt, resolution, duration }),
          signal: AbortSignal.timeout(125000),
        });
        const upstreamData = await upstreamRes.json().catch(() => null);
        const upstreamUrl =
          upstreamData?.videoUrl || upstreamData?.video_url || upstreamData?.output?.video_url || upstreamData?.url;
        if (!upstreamRes.ok || !upstreamUrl) {
          return res.status(upstreamRes.ok ? 502 : upstreamRes.status).json({
            success: false,
            error: upstreamData?.error || upstreamData?.message || 'Video generation failed',
          });
        }
        return res.json({ success: true, videoUrl: String(upstreamUrl), runId: upstreamData?.runId });
      }

      const startRes = await fetch('https://api.monid.ai/v1/run', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${monidKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'heygen',
          endpoint: '/promo/v1/video/heygen-video-1-t2v',
          input: {
            body: {
              prompt,
              resolution: resolution === '720p' ? '768p' : resolution,
              duration,
            },
          },
        }),
      });

      if (!startRes.ok) {
        const errText = await startRes.text();
        return res.status(502).json({ success: false, error: `Video generation failed: ${errText.slice(0, 200)}` });
      }

      const startData = await startRes.json();
      const runId = startData.runId || startData.run_id;
      if (!runId) {
        return res.status(502).json({ success: false, error: 'No run ID returned' });
      }

      let videoUrl = '';
      let status = 'RUNNING';
      const maxWait = 120000;
      const start = Date.now();
      while (status === 'RUNNING' && Date.now() - start < maxWait) {
        await new Promise((r) => setTimeout(r, 5000));
        const pollRes = await fetch(`https://api.monid.ai/v1/runs/${runId}`, {
          headers: { 'Authorization': `Bearer ${monidKey}` },
        });
        if (pollRes.ok) {
          const pollData = await pollRes.json();
          status = pollData.status || 'RUNNING';
          if (status === 'COMPLETED' && pollData.output?.video_url) {
            videoUrl = pollData.output.video_url;
          }
          if (status === 'FAILED') {
            return res.status(502).json({ success: false, error: pollData.error || 'Video generation failed' });
          }
        }
      }

      if (!videoUrl) {
        return res.status(504).json({ success: false, error: 'Video generation timed out' });
      }

      return res.json({ success: true, videoUrl, runId });
    } catch (err: any) {
      console.error('Video generation error:', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed to generate video' });
    }
  });

  app.post('/api/video/explainer', async (req, res) => {
    try {
      const topic = String(req.body?.topic || '').trim();
      const sourceText = String(req.body?.sourceText || '').trim().slice(0, 12000);
      const sourceUrl = String(req.body?.sourceUrl || '').trim();
      const rawStyle = String(req.body?.style || 'cel-story').toLowerCase();
      const style: 'cel-story' | 'map-collage' | 'stickman' | 'motion' | 'illustrated' | '3d' =
        rawStyle === 'cel-story' ||
        rawStyle === 'map-collage' ||
        rawStyle === 'stickman' ||
        rawStyle === 'illustrated' ||
        rawStyle === '3d'
          ? rawStyle
          : 'motion';
      const targetDurationSec = Math.min(600, Math.max(30, Math.round(Number(req.body?.targetDurationSec) || 60)));
      const webGrounded = req.body?.webGrounded !== false;

      if (!topic && !sourceText && !sourceUrl) {
        return res.status(400).json({ success: false, error: 'Please provide a topic, URL, or source notes.' });
      }

      const effectiveTopic = topic || sourceUrl || sourceText.slice(0, 90);
      const webSources: ExplainerWebSource[] = [];
      let urlExtractedContext = '';

      if (sourceUrl) {
        try {
          const safeCheck = validateSafePublicUrl(sourceUrl);
          if (safeCheck.valid && safeCheck.url) {
            const resolvedUrl = safeCheck.url.toString();
            const urlRes = await fetch(resolvedUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KinichExplainer/1.0)' },
              signal: AbortSignal.timeout(6000),
            });
            if (urlRes.ok) {
              const html = await urlRes.text();
              urlExtractedContext = html
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 5000);
              const domain = safeCheck.url.hostname.replace(/^www\./, '');
              webSources.push({
                title: domain,
                url: resolvedUrl,
                domain,
                snippet: urlExtractedContext.slice(0, 240),
              });
            }
          }
        } catch {}
      }

      if (webGrounded) {
        try {
          const searchOutcome = await Promise.race([
            deps.searchWebReliable(effectiveTopic, 'organic'),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
          ]);
          if (searchOutcome && Array.isArray(searchOutcome.results)) {
            const seenDomains = new Set(webSources.map((s) => s.domain));
            for (const r of searchOutcome.results.slice(0, 10)) {
              if (!r?.url) continue;
              let domain = 'web';
              try {
                domain = new URL(r.url).hostname.replace(/^www\./, '');
              } catch {}
              if (seenDomains.has(domain) && webSources.length >= 3) continue;
              seenDomains.add(domain);
              webSources.push({
                title: String(r.title || domain).slice(0, 90),
                url: String(r.url),
                domain,
                snippet: String(r.snippet || '').slice(0, 260),
              });
              if (webSources.length >= 6) break;
            }
          }
        } catch {}
      }

      const groundingBlock = [
        sourceText ? `USER STUDY NOTES / SOURCE MATERIAL:\n${sourceText}` : '',
        urlExtractedContext ? `EXTRACTED PAGE CONTENT (${sourceUrl}):\n${urlExtractedContext}` : '',
        webSources.length > 0
          ? `VERIFIED WEB GROUNDING SOURCES:\n${webSources
              .map((s, i) => `[${i + 1}] ${s.title} (${s.domain}): ${s.snippet}`)
              .join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const { totalScenesTarget, avgSceneSec, acts } = buildExplainerActPlans(targetDurationSec);

      const settledActs = await Promise.allSettled(
        acts.map((act) =>
          runExplainerDirectorBatch(
            SYSTEM_EXPLAINER_DIRECTOR_PROMPT,
            buildExplainerActPrompt(act, effectiveTopic, style, targetDurationSec, avgSceneSec, groundingBlock)
          )
        )
      );

      let mergedTitle: string | undefined;
      let mergedSummary: string | undefined;
      let mergedMood: string | undefined;
      const mergedScenes: any[] = [];
      const seenTitles = new Set<string>();

      settledActs.forEach((resItem, idx) => {
        if (resItem.status !== 'fulfilled' || !resItem.value) return;
        const extracted = extractExplainerPayloadFromRawText(resItem.value);
        if (idx === 0 || !mergedTitle) {
          if (extracted.title) mergedTitle = extracted.title;
          if (extracted.summary) mergedSummary = extracted.summary;
          if (extracted.musicMood) mergedMood = extracted.musicMood;
        }
        for (const sc of extracted.scenes) {
          const normTitle = String(sc?.title || '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
          if (normTitle && seenTitles.has(normTitle)) continue;
          if (normTitle) seenTitles.add(normTitle);
          mergedScenes.push(sc);
        }
      });

      if (mergedScenes.length > 0 && mergedScenes.length < Math.floor(totalScenesTarget * 0.78)) {
        const missingCount = Math.min(10, totalScenesTarget - mergedScenes.length);
        const existingTitles = mergedScenes.map((s) => String(s?.title || '')).filter(Boolean).join(', ');
        const continuationPrompt = [
          `Continue this full ${Math.round((targetDurationSec / 60) * 10) / 10}-minute educational study video on "${effectiveTopic}" (${style} style).`,
          `ALREADY COVERED CHAPTERS (do NOT repeat): ${existingTitles}`,
          `Generate EXACTLY ${missingCount} NEW deeper chapters teaching untouched subtopics, mechanisms, real data comparisons, edge cases, and practical applications totaling ~${missingCount * avgSceneSec} seconds.`,
          `Each scene MUST have durationSec around ${avgSceneSec}s and ${Math.max(28, Math.round(avgSceneSec * 2.2))}-${Math.max(46, Math.round(avgSceneSec * 2.9))} words of substantive spoken narration.`,
          `Return ONLY valid JSON: { "scenes": [ ... ] }`,
        ].join('\n');
        const extraRaw = await runExplainerDirectorBatch(SYSTEM_EXPLAINER_DIRECTOR_PROMPT, continuationPrompt);
        if (extraRaw) {
          const extraExtracted = extractExplainerPayloadFromRawText(extraRaw);
          for (const sc of extraExtracted.scenes) {
            const normTitle = String(sc?.title || '')
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
            if (normTitle && seenTitles.has(normTitle)) continue;
            if (normTitle) seenTitles.add(normTitle);
            mergedScenes.push(sc);
          }
        }
      }

      const project = normalizeExplainerProject(
        {
          title: mergedTitle,
          summary: mergedSummary,
          musicMood: mergedMood,
          scenes: mergedScenes,
        },
        effectiveTopic,
        style,
        webSources,
        targetDurationSec,
        sourceText
      );
      return res.json({ success: true, project });
    } catch (err: any) {
      console.error('Video explainer error:', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed to direct explainer video' });
    }
  });

  app.post('/api/video/explainer/revise', async (req, res) => {
    try {
      const project = req.body?.project;
      const comments = Array.isArray(req.body?.comments) ? req.body.comments : [];
      if (!project || !Array.isArray(project.scenes)) {
        return res.status(400).json({ success: false, error: 'Valid explainer project is required' });
      }
      const openComments = comments.filter((c: any) => !c?.resolved && String(c?.text || '').trim());
      if (openComments.length === 0) {
        return res.status(400).json({ success: false, error: 'Add at least one pinned review comment first' });
      }

      const existingTotalSec = project.scenes.reduce(
        (sum: number, s: any) => sum + (Number(s?.durationSec) || 10),
        0
      );

      const revisionPrompt = [
        `You are the Video Explainer AI Director applying human-in-the-loop frame-accurate review comments.`,
        `CURRENT PROJECT JSON:\n${JSON.stringify({
          title: project.title,
          summary: project.summary,
          style: project.style,
          musicMood: project.musicMood,
          scenes: project.scenes,
        })}`,
        `\nPINNED REVIEW COMMENTS TO APPLY:\n${openComments
          .map(
            (c: any, i: number) =>
              `${i + 1}. [Scene ${c.sceneId} @ ${Number(c.timeSec || 0).toFixed(1)}s, frame position (${Math.round(
                Number(c.xPct || 50)
              )}%, ${Math.round(Number(c.yPct || 50))}%)] ${String(c.text).trim()}`
          )
          .join('\n')}`,
        `\nUpdate ONLY the requested scenes/fields accurately while preserving ALL ${project.scenes.length} scenes and the full ~${existingTotalSec}s runtime.`,
        `Return ONLY the complete updated JSON object matching the exact project schema (no markdown fences).`,
      ].join('\n');

      const revisedRaw = await runExplainerDirectorBatch(
        'You are an elite video explainer director. Return ONLY valid JSON with all scenes preserved.',
        revisionPrompt
      );
      const parsedRev = extractExplainerPayloadFromRawText(revisedRaw);
      const revisedById = new Map<string, any>();
      for (const sc of parsedRev.scenes) {
        if (sc?.id) revisedById.set(String(sc.id), sc);
      }
      const mergedRevisedScenes =
        parsedRev.scenes.length >= project.scenes.length
          ? parsedRev.scenes
          : project.scenes.map((orig: any) => revisedById.get(String(orig.id)) || orig);

      const updated = normalizeExplainerProject(
        {
          title: parsedRev.title || project.title,
          summary: parsedRev.summary || project.summary,
          musicMood: parsedRev.musicMood || project.musicMood,
          scenes: mergedRevisedScenes,
        },
        String(project.topic || project.title || 'Explainer'),
        project.style === 'cel-story' ||
          project.style === 'map-collage' ||
          project.style === 'stickman' ||
          project.style === 'illustrated' ||
          project.style === '3d'
          ? project.style
          : 'motion',
        Array.isArray(project.sources) ? project.sources : [],
        existingTotalSec
      );
      updated.id = project.id || updated.id;
      return res.json({ success: true, project: updated, appliedCount: openComments.length });
    } catch (err: any) {
      console.error('Video explainer revision error:', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed to apply review comments' });
    }
  });

  app.post(
    '/api/video/transcode',
    express.raw({ type: ['video/*', 'audio/*', 'application/octet-stream'], limit: '250mb' }),
    async (req, res) => {
      const rawFormat = String(req.query?.format || 'mp4').toLowerCase();
      const format: 'mp4' | 'mp3' = rawFormat === 'mp3' ? 'mp3' : 'mp4';
      const inputBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (inputBuf.length < 128) {
        return res.status(400).json({ success: false, error: 'Recorded media payload is empty' });
      }

      const osMod = await import('os');
      const cpMod = await import('child_process');
      const tmpDir = await fs.promises.mkdtemp(path.join(osMod.tmpdir(), 'kinich-vid-'));
      const inputPath = path.join(tmpDir, 'input.webm');
      const outputPath = path.join(tmpDir, format === 'mp3' ? 'output.mp3' : 'output.mp4');

      try {
        await fs.promises.writeFile(inputPath, inputBuf);
        const args =
          format === 'mp3'
            ? ['-y', '-i', inputPath, '-vn', '-acodec', 'libmp3lame', '-b:a', '192k', outputPath]
            : [
                '-y',
                '-i',
                inputPath,
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '22',
                '-pix_fmt',
                'yuv420p',
                '-c:a',
                'aac',
                '-b:a',
                '192k',
                '-movflags',
                '+faststart',
                outputPath,
              ];

        await new Promise<void>((resolve, reject) => {
          cpMod.execFile('ffmpeg', args, { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 }, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });

        const outBuf = await fs.promises.readFile(outputPath);
        res.setHeader('Content-Type', format === 'mp3' ? 'audio/mpeg' : 'video/mp4');
        res.setHeader('Content-Length', String(outBuf.length));
        return res.send(outBuf);
      } catch (err: any) {
        console.error('[VideoTranscode] ffmpeg error:', err?.message || err);
        return res.status(500).json({ success: false, error: 'Media transcode failed' });
      } finally {
        await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  // POST /api/video/generate-frame — Real keyframe image generation for Video Studio scenes
  app.post('/api/video/generate-frame', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        return res.status(400).json({ success: false, error: 'Scene visual prompt is required.' });
      }
      const styleLock = String(req.body?.styleLock || '').trim();
      const aspectRatioRaw = String(req.body?.aspectRatio || '16:9').trim();
      const aspectRatio: '16:9' | '9:16' = aspectRatioRaw === '9:16' ? '9:16' : '16:9';

      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return res.status(503).json({
          success: false,
          error: 'GEMINI_API_KEY is not configured. Set it as a server environment variable on your deployment host to generate scene frames.',
        });
      }

      const fullPrompt = [
        styleLock ? `Style lock: ${styleLock}` : '',
        `Scene composition (${aspectRatio}): ${prompt}`,
        'No watermarks, no UI overlays, no text logos, cinematic framing.',
      ]
        .filter(Boolean)
        .join('\n');

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: fullPrompt,
        config: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      });

      const parts = response?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p: any) => p?.inlineData?.data && p?.inlineData?.mimeType);
      if (!imgPart?.inlineData?.data) {
        return res.status(502).json({
          success: false,
          error: 'Image model returned no visual data for this frame. Try adjusting the prompt.',
        });
      }

      const mimeType = String(imgPart.inlineData.mimeType || 'image/png');
      const imageUrl = `data:${mimeType};base64,${imgPart.inlineData.data}`;
      return res.json({ success: true, imageUrl, mimeType, aspectRatio });
    } catch (err: any) {
      console.error('[VideoGenerateFrame] Error:', err?.message || err);
      return res.status(502).json({
        success: false,
        error: err?.message || 'Failed to generate scene frame image.',
      });
    }
  });
}
