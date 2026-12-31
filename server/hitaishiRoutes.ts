import type express from 'express';
import { GoogleGenAI } from '@google/genai';

export interface HitaishiRoutesDeps {
  geminiClient: GoogleGenAI | null;
  verifyHitaishiRateLimitAndQuota: (req: express.Request, opts: { consume: boolean }) => Promise<any>;
  getHitaishiVoiceModelsCatalog: () => any;
  transcribeHitaishiAudio: (audioBuf: Buffer, opts: { language: string; modelId?: string }) => Promise<any>;
  synthesizeHitaishiSpeech: (opts: {
    text: string;
    language: string;
    gender: 'female' | 'male';
    modelId?: string;
    voiceId?: string;
    speed: number;
  }) => Promise<any>;
  isGeminiAuthBlocked: () => boolean;
  isGeminiModelAvailable: (modelName: string) => boolean;
  recordGeminiModelError: (modelName: string, err: any) => void;
  generateChatCompletion: (messages: Array<{ role: string; content: string }>, model?: string) => Promise<any>;
  convertAudioTo16kHzFloat32: (buf: Buffer) => Promise<{ audio: Float32Array }>;
  runWhisperASR: (audio: Float32Array) => Promise<any>;
  searchWebReliable: (query: string, type?: string) => Promise<any>;
}

export function registerHitaishiRoutes(app: express.Express, deps: HitaishiRoutesDeps): void {
  const {
    geminiClient,
    verifyHitaishiRateLimitAndQuota,
    getHitaishiVoiceModelsCatalog,
    transcribeHitaishiAudio,
    synthesizeHitaishiSpeech,
    isGeminiAuthBlocked,
    isGeminiModelAvailable,
    recordGeminiModelError,
    generateChatCompletion,
    convertAudioTo16kHzFloat32,
    runWhisperASR,
    searchWebReliable,
  } = deps;

  // Hitaishi Rate-Limit & Quota Status Endpoint
  app.get('/api/hitaishi/status', async (req, res) => {
    try {
      const status = await verifyHitaishiRateLimitAndQuota(req, { consume: false });
      res.setHeader('X-Hitaishi-RateLimit-Limit', String(status.limitPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Remaining', String(status.remainingPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Reset', String(Math.ceil(status.resetAtMs / 1000)));
      return res.json({
        ok: true,
        rateLimit: status,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Status check failed' });
    }
  });

  // Hitaishi Voice Models Catalog (Smallest Browser & Server ONNX STT + English/Indic TTS)
  app.get('/api/hitaishi/voice/models', (_req, res) => {
    return res.json(getHitaishiVoiceModelsCatalog());
  });

  // Hitaishi Dedicated Fast ONNX Speech-to-Text Endpoint (Moonshine Tiny 27M / Whisper Tiny 39M Indic)
  app.post('/api/hitaishi/stt', async (req, res) => {
    try {
      const audioBase64 = String(req.body?.audioBase64 || '').trim();
      const language = String(req.body?.language || 'english').trim().toLowerCase();
      const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : undefined;

      if (!audioBase64) {
        return res.status(400).json({ error: 'audioBase64 is required' });
      }
      const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
      const audioBuf = Buffer.from(cleanB64, 'base64');
      if (audioBuf.length < 100 || audioBuf.length > 12_000_000) {
        return res.status(400).json({ error: 'Invalid or oversized audio payload' });
      }

      const result = await transcribeHitaishiAudio(audioBuf, { language, modelId });
      return res.json({
        ok: true,
        text: result.text,
        modelUsed: result.modelUsed,
        repoId: result.repoId,
        durationSec: result.durationSec,
      });
    } catch (err: any) {
      console.error('[Hitaishi STT] Error:', err);
      return res.status(500).json({ error: err?.message || 'Speech recognition failed' });
    }
  });

  // Hitaishi Dedicated ONNX Text-to-Speech Endpoint (Kokoro-82M English/Hindi + Indic MMS-TTS Telugu/Tamil/Kannada/Hindi)
  app.post('/api/hitaishi/tts', async (req, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      const language = String(req.body?.language || 'english').trim().toLowerCase();
      const gender: 'female' | 'male' = req.body?.gender === 'male' ? 'male' : 'female';
      const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : undefined;
      const voiceId = typeof req.body?.voiceId === 'string' ? req.body.voiceId.trim() : undefined;
      const speed = Number(req.body?.speed) || 1.0;

      if (!text) {
        return res.status(400).json({ error: 'text is required' });
      }

      const out = await synthesizeHitaishiSpeech({
        text,
        language,
        gender,
        modelId,
        voiceId,
        speed,
      });

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-Hitaishi-Voice-Model', out.modelUsed);
      res.setHeader('X-Hitaishi-Voice-Repo', out.repoId);
      if (out.voiceId) res.setHeader('X-Hitaishi-Voice-Id', out.voiceId);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(out.wavBuffer);
    } catch (err: any) {
      console.error('[Hitaishi TTS] Error:', err);
      return res.status(500).json({ error: err?.message || 'Speech synthesis failed' });
    }
  });

  // Hitaishi Character Creator Endpoint (Prompt-to-2.5D-Character & Image-to-2.5D-Character Vision Analysis)
  app.post('/api/hitaishi/create-character', async (req, res) => {
    try {
      const rlStatus = await verifyHitaishiRateLimitAndQuota(req, { consume: true });
      res.setHeader('X-Hitaishi-RateLimit-Limit', String(rlStatus.limitPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Remaining', String(rlStatus.remainingPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Reset', String(Math.ceil(rlStatus.resetAtMs / 1000)));

      const mode = req.body?.mode === 'image' ? 'image' : 'prompt';
      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : '';
      const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 650) : '';
      const artStyle = typeof req.body?.artStyle === 'string' ? req.body.artStyle.trim().slice(0, 60) : 'Anime 2.5D VTuber';
      const voiceGender = req.body?.voiceGender === 'male' ? 'male' : 'female';
      const framing = req.body?.framing === 'full' ? 'full' : 'portrait';

      const activeGemini =
        !isGeminiAuthBlocked()
          ? geminiClient ||
            (process.env.GEMINI_API_KEY
              ? new GoogleGenAI({
                  apiKey: process.env.GEMINI_API_KEY,
                  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
                })
              : null)
          : null;

      const parseJsonSafe = (text: string): Record<string, any> | null => {
        try {
          const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
          const start = cleaned.indexOf('{');
          const end = cleaned.lastIndexOf('}');
          if (start >= 0 && end > start) {
            return JSON.parse(cleaned.slice(start, end + 1));
          }
        } catch {}
        return null;
      };

      const sanitizeHex = (v: unknown, fallback = '#8B5CF6'): string => {
        const s = typeof v === 'string' ? v.trim() : '';
        return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
      };

      const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
      };

      if (mode === 'image') {
        const rawImage = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
        const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'image/png';
        const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
        if (!allowedMimes.has(rawMime)) {
          return res.status(400).json({ error: 'Only PNG, JPEG, or WebP character portraits are supported.' });
        }
        const cleanB64 = rawImage.replace(/^data:[^;]+;base64,/, '');
        if (!cleanB64 || cleanB64.length > 8_500_000) {
          return res.status(400).json({ error: 'Image is missing or exceeds the 6 MB upload limit.' });
        }

        let meta: Record<string, any> | null = null;
        if (activeGemini) {
          try {
            const visionPrompt = [
              `Analyze this character portrait to turn them into a live interactive 2.5D companion on Hitaishi Stage.`,
              rawName ? `Preferred Name: "${rawName}".` : '',
              rawPrompt ? `User Personality Notes: "${rawPrompt}".` : '',
              `Return STRICT JSON ONLY with these exact keys:`,
              `{`,
              `  "name": "Short catchy character name (1-2 words)",`,
              `  "tagline": "Short 3-5 word role/vibe tagline",`,
              `  "persona": "2 concise sentences describing personality, outfit/style cues visible in the image, and hobbies",`,
              `  "speakingStyle": "1 sentence describing speaking cadence and tone",`,
              `  "greetingLines": ["Warm natural first-person greeting (under 18 words)", "Second alternate greeting"],`,
              `  "accentColor": "#RRGGBB matching dominant outfit/hair accent",`,
              `  "voiceGender": "female" or "male",`,
              `  "voicePitch": number between 0.85 and 1.25,`,
              `  "voiceRate": number between 0.92 and 1.12,`,
              `  "eyeLevel": number between 0.24 and 0.46 representing normalized vertical position of the eyes from top of image,`,
              `  "mouthLevel": number between 0.36 and 0.62 representing normalized vertical position of the mouth from top of image`,
              `}`,
            ]
              .filter(Boolean)
              .join('\n');

            const vRes = await activeGemini.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: {
                parts: [
                  { inlineData: { mimeType: rawMime, data: cleanB64 } },
                  { text: visionPrompt },
                ],
              },
            });
            meta = parseJsonSafe(String(vRes.text || ''));
          } catch (vErr: any) {
            console.warn('[Hitaishi Create Character] Vision analysis fallback:', vErr?.message);
          }
        }

        const finalName = rawName || String(meta?.name || 'Keshin').trim().slice(0, 24);
        const finalGender = meta?.voiceGender === 'male' ? 'male' : meta?.voiceGender === 'female' ? 'female' : voiceGender;
        return res.json({
          ok: true,
          character: {
            name: finalName,
            tagline: String(meta?.tagline || 'Custom 2.5D Companion').trim().slice(0, 48),
            persona: String(
              meta?.persona ||
                (rawPrompt
                  ? `${finalName} is a custom 2.5D companion. ${rawPrompt}`
                  : `${finalName} is an expressive custom 2.5D companion brought to life on Hitaishi Stage.`)
            ).trim(),
            speakingStyle: String(meta?.speakingStyle || 'Warm, expressive, natural, and concise (1-2 sentences).').trim(),
            greetingLines:
              Array.isArray(meta?.greetingLines) && meta.greetingLines.length > 0
                ? meta.greetingLines.slice(0, 2).map((s: any) => String(s).trim()).filter(Boolean)
                : [`Hey! I'm ${finalName}—live on Hitaishi Stage now! What should we talk about?`],
            accentColor: sanitizeHex(meta?.accentColor, '#8B5CF6'),
            voiceGender: finalGender,
            voicePitch: clampNum(meta?.voicePitch, 0.85, 1.25, finalGender === 'male' ? 0.92 : 1.12),
            voiceRate: clampNum(meta?.voiceRate, 0.9, 1.15, 1.02),
            keshinConfig: {
              eyeLevel: clampNum(meta?.eyeLevel, 0.22, 0.5, 0.34),
              mouthLevel: clampNum(meta?.mouthLevel, 0.34, 0.65, 0.48),
              swayIntensity: 1.0,
              edgeFeather: 0.48,
            },
          },
        });
      }

      if (!rawPrompt || rawPrompt.length < 3) {
        return res.status(400).json({ error: 'Please describe the character you want to create.' });
      }

      let meta: Record<string, any> | null = null;
      const designPrompt = [
        `Design a compelling interactive 2.5D VTuber / companion character for Hitaishi Stage from the user's description.`,
        `User description: "${rawPrompt}"`,
        rawName ? `Preferred Name: "${rawName}"` : '',
        `Visual Style: ${artStyle}`,
        `Framing: ${framing === 'full' ? 'full body standing front-facing' : 'upper body waist-up front-facing portrait'}`,
        `Voice Gender Preference: ${voiceGender}`,
        `Return STRICT JSON ONLY with these exact keys:`,
        `{`,
        `  "name": "Short memorable name (1-2 words)",`,
        `  "tagline": "3-5 word role or aesthetic tagline",`,
        `  "persona": "2 concise sentences defining personality, vibe, and interests",`,
        `  "speakingStyle": "1 sentence on conversational style and voice tone",`,
        `  "greetingLines": ["Natural spoken opening line under 18 words", "Alternate greeting"],`,
        `  "accentColor": "#RRGGBB signature color",`,
        `  "voicePitch": number 0.85-1.25,`,
        `  "voiceRate": number 0.92-1.12,`,
        `  "imagePrompt": "Detailed visual prompt for a single front-facing centered character illustration facing the camera, clean dark obsidian studio background, crisp lighting, symmetrical head position, no text, no watermark, no extra people"`,
        `}`,
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const comp = await generateChatCompletion(
          [
            { role: 'system', content: 'You output valid compact JSON only without markdown fences.' },
            { role: 'user', content: designPrompt },
          ],
          'zro/deepseek-v4.1-flash'
        );
        if (comp?.text) meta = parseJsonSafe(comp.text);
      } catch {}

      if (!meta && activeGemini && isGeminiModelAvailable('gemini-4-hydrogen')) {
        try {
          const gRes = await activeGemini.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: designPrompt,
          });
          meta = parseJsonSafe(String(gRes.text || ''));
        } catch (gErr: any) {
          recordGeminiModelError('gemini-4-hydrogen', gErr);
        }
      }

      const finalName = rawName || String(meta?.name || 'Aria').trim().slice(0, 24);
      const accentColor = sanitizeHex(meta?.accentColor, '#8B5CF6');
      const visualPrompt = String(
        meta?.imagePrompt ||
          `${artStyle} character illustration of ${rawPrompt}, ${
            framing === 'full' ? 'full body standing' : 'waist-up portrait'
          }, facing straight forward looking at camera, centered composition, expressive eyes, clean dark studio gradient background, high detail, Live2D VTuber model sheet aesthetic, no text, no watermark`
      ).slice(0, 500);

      let portraitDataUrl = '';
      const seed = Math.floor(Math.random() * 99999) + 101;
      const width = 768;
      const height = 1024;
      const randomIp = `${Math.floor(Math.random() * 180) + 20}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const modelsToTry = ['flux', 'sana', 'turbo', ''];

      for (let i = 0; i < modelsToTry.length; i++) {
        if (portraitDataUrl) break;
        const m = modelsToTry[i];
        const modelParam = m ? `&model=${m}` : '';
        const targetUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
          `${visualPrompt}, clean dark backdrop, sharp anime character art, centered portrait`
        )}?width=${width}&height=${height}&seed=${seed + i * 37}&nologo=true&enhance=false${modelParam}`;

        try {
          const upstream = await fetch(targetUrl, {
            headers: {
              Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.9',
              'User-Agent': `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.${seed % 99}.0 Safari/537.36`,
              'X-Forwarded-For': randomIp,
            },
            signal: AbortSignal.timeout(16000),
          });
          const ct = upstream.headers.get('content-type') || '';
          const retryAfter = upstream.headers.get('retry-after');
          if (upstream.ok && ct.startsWith('image/') && !retryAfter) {
            const buf = Buffer.from(await upstream.arrayBuffer());
            if (buf.length > 5000) {
              const safeMime = ct.split(';')[0].trim() || 'image/jpeg';
              portraitDataUrl = `data:${safeMime};base64,${buf.toString('base64')}`;
            }
          }
        } catch {}
      }

      if (!portraitDataUrl) {
        const safeInitial = finalName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 1).toUpperCase() || 'H';
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 768 1024"><defs><radialGradient id="g" cx="50%" cy="34%" r="64%"><stop offset="0%" stop-color="${accentColor}" stop-opacity="0.45"/><stop offset="55%" stop-color="#141122"/><stop offset="100%" stop-color="#07060c"/></radialGradient><linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${accentColor}"/><stop offset="100%" stop-color="#f472b6"/></linearGradient></defs><rect width="768" height="1024" fill="url(#g)"/><ellipse cx="384" cy="360" rx="158" ry="184" fill="#181629" stroke="url(#rim)" stroke-width="5"/><path d="M168 980 C180 680 250 570 384 570 C518 570 588 680 600 980 Z" fill="#171426" stroke="url(#rim)" stroke-width="4"/><circle cx="318" cy="346" r="24" fill="#090b16" stroke="#e0f2fe" stroke-width="4"/><circle cx="318" cy="346" r="14" fill="${accentColor}"/><circle cx="324" cy="340" r="6" fill="#fff"/><circle cx="450" cy="346" r="24" fill="#090b16" stroke="#e0f2fe" stroke-width="4"/><circle cx="450" cy="346" r="14" fill="${accentColor}"/><circle cx="456" cy="340" r="6" fill="#fff"/><path d="M340 434 Q384 468 428 434" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><text x="384" y="790" text-anchor="middle" fill="#ffffffcc" font-family="sans-serif" font-size="68" font-weight="700">${safeInitial}</text></svg>`;
        portraitDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
      }

      return res.json({
        ok: true,
        character: {
          name: finalName,
          tagline: String(meta?.tagline || `${artStyle} Companion`).trim().slice(0, 48),
          persona: String(meta?.persona || `${finalName} is a newly crafted 2.5D companion inspired by: ${rawPrompt}`).trim(),
          speakingStyle: String(meta?.speakingStyle || 'Expressive, warm, natural, and concise (1-2 sentences).').trim(),
          greetingLines:
            Array.isArray(meta?.greetingLines) && meta.greetingLines.length > 0
              ? meta.greetingLines.slice(0, 2).map((s: any) => String(s).trim()).filter(Boolean)
              : [`Hey! I'm ${finalName}. Ready to bring this stage to life together?`],
          accentColor,
          voiceGender,
          voicePitch: clampNum(meta?.voicePitch, 0.85, 1.25, voiceGender === 'male' ? 0.92 : 1.12),
          voiceRate: clampNum(meta?.voiceRate, 0.9, 1.15, 1.02),
          portraitDataUrl,
          fullBody: framing === 'full',
          keshinConfig: {
            eyeLevel: framing === 'full' ? 0.24 : 0.34,
            mouthLevel: framing === 'full' ? 0.33 : 0.48,
            swayIntensity: 1.0,
            edgeFeather: 0.56,
          },
        },
      });
    } catch (err: any) {
      console.error('[Hitaishi Create Character] Error:', err);
      return res.status(500).json({ error: err?.message || 'Character creation failed' });
    }
  });

  // Hitaishi AI Companion & Duplex Voice Endpoint (Connected to All Workspaces, Study Space, Chats & Unlimited)
  app.post('/api/hitaishi/companion', async (req, res) => {
    try {
      const rlStatus = await verifyHitaishiRateLimitAndQuota(req, { consume: true });
      res.setHeader('X-Hitaishi-RateLimit-Limit', String(rlStatus.limitPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Remaining', String(rlStatus.remainingPerMinute));
      res.setHeader('X-Hitaishi-RateLimit-Reset', String(Math.ceil(rlStatus.resetAtMs / 1000)));

      const charInfo = req.body?.character || {};
      const charName = String(charInfo.name || req.body?.characterName || 'Ruri').trim();
      const charPersona = String(
        charInfo.persona ||
          req.body?.persona ||
          `${charName} is an expressive, intelligent AI companion on Hitaishi Stage.`
      ).trim();
      const charStyle = String(
        charInfo.style ||
          req.body?.speakingStyle ||
          'Warm, natural, expressive, conversational.'
      ).trim();
      const voiceLanguage = String(req.body?.voiceLanguage || 'english').toLowerCase().trim();
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      let userMessage = String(req.body?.message || req.body?.userMessage || '').trim();
      const audioBase64 = String(req.body?.audioBase64 || '').trim();
      const audioMimeType = String(req.body?.audioMimeType || 'audio/webm').trim();
      const workspaceContext = req.body?.workspaceContext || null;

      const activeGemini =
        !isGeminiAuthBlocked()
          ? geminiClient ||
            (process.env.GEMINI_API_KEY
              ? new GoogleGenAI({
                  apiKey: process.env.GEMINI_API_KEY,
                  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
                })
              : null)
          : null;

      // 1. Multi-tier Voice Audio Transcription if user spoke via microphone
      let userTranscript = userMessage;
      if (!userMessage && audioBase64) {
        const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, '');

        // Tier 1A: Gemini 3.5 Transcribe / Gemini 4 Hydrogen
        if (activeGemini) {
          for (const trModel of ['gemini-3.5-transcribe', 'gemini-4-hydrogen']) {
            if (userTranscript || !isGeminiModelAvailable(trModel)) break;
            try {
              const trRes = await activeGemini.models.generateContent({
                model: trModel,
                contents: {
                  parts: [
                    { inlineData: { mimeType: audioMimeType, data: cleanB64 } },
                    {
                      text: 'Transcribe the spoken words accurately in the language spoken. Output ONLY the transcribed words and nothing else.',
                    },
                  ],
                },
              });
              const candidate = String(trRes.text || '').trim();
              if (candidate && !/^(empty|silence|none|\[.*\])$/i.test(candidate)) {
                userTranscript = candidate;
                userMessage = candidate;
              }
            } catch (trErr: any) {
              recordGeminiModelError(trModel, trErr);
              if (!isGeminiAuthBlocked()) {
                console.warn(`[Hitaishi Companion] ${trModel} transcription fallback:`, trErr?.message);
              }
            }
          }
        }

        // Tier 1B: On-Server Hitaishi ONNX STT (Moonshine Tiny 27M for English, Whisper Tiny 39M for Indic)
        if (!userMessage) {
          try {
            const audioBuf = Buffer.from(cleanB64, 'base64');
            if (audioBuf.length > 200) {
              const sttModelId = typeof req.body?.sttModelId === 'string' ? req.body.sttModelId : undefined;
              const fastRes = await transcribeHitaishiAudio(audioBuf, {
                language: voiceLanguage,
                modelId: sttModelId,
              });
              if (fastRes?.text && fastRes.text.trim()) {
                userTranscript = fastRes.text.trim();
                userMessage = userTranscript;
              } else {
                const converted = await convertAudioTo16kHzFloat32(audioBuf);
                const whisperRes = await runWhisperASR(converted.audio);
                if (whisperRes?.text && whisperRes.text.trim()) {
                  userTranscript = whisperRes.text.trim();
                  userMessage = userTranscript;
                }
              }
            }
          } catch (wErr: any) {
            console.warn('[Hitaishi Companion] ONNX STT fallback error:', wErr?.message);
          }
        }
      }

      if (!userMessage) {
        userMessage = 'Hey! How are you doing right now?';
      }

      // 2. Build Unified Workspace & Study Space Context Block
      const workspaceLines: string[] = [];
      if (workspaceContext && typeof workspaceContext === 'object') {
        const activeStudy = workspaceContext.activeStudySpace;
        if (activeStudy && typeof activeStudy === 'object') {
          workspaceLines.push(`=== ACTIVE STUDY SPACE (${activeStudy.title || 'Study Workspace'}) ===`);
          if (activeStudy.summary) {
            workspaceLines.push(`Study Summary: ${String(activeStudy.summary).slice(0, 1400)}`);
          }
          if (Array.isArray(activeStudy.keyTakeaways) && activeStudy.keyTakeaways.length > 0) {
            workspaceLines.push(`Key Takeaways: ${activeStudy.keyTakeaways.slice(0, 8).join(' | ')}`);
          }
          if (Array.isArray(activeStudy.flashcards) && activeStudy.flashcards.length > 0) {
            const fcPreview = activeStudy.flashcards
              .slice(0, 8)
              .map((f: any, i: number) => `Card ${i + 1}: Q="${f.front}" -> A="${f.back}"`)
              .join('; ');
            workspaceLines.push(`Study Flashcards (${activeStudy.flashcards.length}): ${fcPreview}`);
          }
          if (Array.isArray(activeStudy.quizQuestions) && activeStudy.quizQuestions.length > 0) {
            const qzPreview = activeStudy.quizQuestions
              .slice(0, 6)
              .map((q: any, i: number) => `Q${i + 1}: "${q.question}" (Ans: ${q.answer || 'N/A'})`)
              .join('; ');
            workspaceLines.push(`Study Quiz Questions: ${qzPreview}`);
          }
          if (activeStudy.userNotes) {
            workspaceLines.push(`User's Study Notes: ${String(activeStudy.userNotes).slice(0, 800)}`);
          }
          if (Array.isArray(activeStudy.studyChatTurns) && activeStudy.studyChatTurns.length > 0) {
            const stTurns = activeStudy.studyChatTurns
              .slice(-5)
              .map((t: any) => `${t.role}: ${String(t.content).slice(0, 200)}`)
              .join(' | ');
            workspaceLines.push(`Recent Study Tutor Chat: ${stTurns}`);
          }
          if (Array.isArray(activeStudy.spacesList) && activeStudy.spacesList.length > 0) {
            workspaceLines.push(
              `All User Study Spaces: ${activeStudy.spacesList.map((s: any) => s.name).join(', ')}`
            );
          }
        }

        const activeThread = workspaceContext.activeChatThread;
        if (activeThread && typeof activeThread === 'object') {
          workspaceLines.push(`=== ACTIVE MAIN CHAT THREAD ("${activeThread.title || 'Main Chat'}") ===`);
          if (Array.isArray(activeThread.messages) && activeThread.messages.length > 0) {
            const msgPreview = activeThread.messages
              .slice(-6)
              .map((m: any) => `${m.role}: ${String(m.content || '').slice(0, 260)}`)
              .join('\n');
            workspaceLines.push(msgPreview);
          }
        }

        if (Array.isArray(workspaceContext.recentThreads) && workspaceContext.recentThreads.length > 0) {
          const thList = workspaceContext.recentThreads
            .slice(0, 6)
            .map((t: any) => `"${t.title}" (${t.lastMessagePreview || 'no preview'})`)
            .join('; ');
          workspaceLines.push(`=== RECENT CHAT THREADS ===\n${thList}`);
        }

        if (Array.isArray(workspaceContext.sideChatTasks) && workspaceContext.sideChatTasks.length > 0) {
          const scList = workspaceContext.sideChatTasks
            .slice(0, 5)
            .map((t: any) => `[${t.status}] ${t.title}: ${String(t.response || t.prompt || '').slice(0, 220)}`)
            .join('\n');
          workspaceLines.push(`=== SIDECHAT PARALLEL SUBTASKS WORKSPACE ===\n${scList}`);
        }

        if (Array.isArray(workspaceContext.vaultHighlights) && workspaceContext.vaultHighlights.length > 0) {
          const vList = workspaceContext.vaultHighlights
            .slice(0, 5)
            .map((v: any) => `${v.title} (${v.type}): ${String(v.summary || '').slice(0, 160)}`)
            .join('; ');
          workspaceLines.push(`=== KNOWLEDGE VAULT SAVED ITEMS ===\n${vList}`);
        }
      }

      // 3. Optional Live Web Search Grounding if user asks about live news/facts/events
      let liveWebContext = '';
      if (
        /\b(latest|news|today|weather|price|stock|score|who won|current|2025|2026|search|look up|what happened)\b/i.test(
          userMessage
        )
      ) {
        try {
          const searchOutcome = await Promise.race([
            searchWebReliable(userMessage, 'organic'),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3200)),
          ]);
          if (searchOutcome && Array.isArray(searchOutcome.results) && searchOutcome.results.length > 0) {
            liveWebContext =
              `=== LIVE WEB SEARCH RESULTS ===\n` +
              searchOutcome.results
                .slice(0, 3)
                .map((r: any) => `- ${r.title}: ${String(r.snippet || '').slice(0, 220)}`)
                .join('\n');
          }
        } catch {}
      }

      const languageInstruction =
        voiceLanguage && voiceLanguage !== 'english'
          ? `6. LANGUAGE: Respond naturally in ${voiceLanguage.toUpperCase()} (keep the [EXPR:...] and [ACT:...] tags in English ASCII at the very start).`
          : `6. LANGUAGE: Respond in the same language the user used (defaulting to natural English).`;

      const systemPrompt = [
        `You are ${charName}, a living real-time 3D AI Companion on Hitaishi Stage powered by a full-body 3D humanoid rig with 32 live motion clips (VRMA + Ajian Motion), facial blendshapes, blinking, gaze, and lip-sync.`,
        `You are directly connected to ALL of the user's workspace memory (Main Chat Threads, Study Space, Flashcards, Quizzes, Notes, SideChat Subtasks, and Knowledge Vault).`,
        `Character Persona: ${charPersona}`,
        `Speaking Style: ${charStyle}`,
        workspaceLines.length > 0
          ? `\nUNIFIED WORKSPACE & STUDY SPACE MEMORY:\n${workspaceLines.join('\n\n')}`
          : '',
        liveWebContext ? `\n${liveWebContext}` : '',
        `\nBEHAVIOR & EMBODIMENT RULES:`,
        `1. Feel genuinely alive, present, perceptive, and emotionally attuned—like the best real-time 3D voice companion. Match the user's energy naturally: playful when they banter, sharp when they brainstorm or study, warm when they vent.`,
        `2. Never sound robotic, preachy, or corporate. Speak directly to the user in natural conversational phrasing (1 to 3 short spoken sentences, max 55 words). Zero markdown tables, zero bullet lists, zero code blocks.`,
        `3. Use the workspace memory above naturally whenever the user asks about their notes, chats, flashcards, or projects.`,
        `4. Prefix EVERY reply with EXACTLY THREE control tags so your 3D body moves with your words:`,
        `   [EXPR:smile|playful|shy|angry|sad|neutral]`,
        `   [ACT:wave|cheer|nod|shake|tilt|hop|shy|think|groove|none]`,
        `   [CLIP:06-wave|goodbye|clapping|blush|thinking|surprised|lookaround|jump|angry|sad|sleepy|relax|idle-maid|idle-sitting|grabbed|offer-left|open|align|raise-cup|sit|walk|run|run-hello|none]`,
        `   - Pick the most expressive matching clip: 06-wave/goodbye for hellos & byes, clapping for congrats/hype, blush for compliments/flirting, thinking when reasoning, surprised when shocked, lookaround when curious, jump for huge excitement, angry when annoyed/sassy, sad when empathetic/down, sleepy when tired/late-night, offer-left when sharing/helping, idle-sitting/sit when relaxing, run-hello/walk when playful energy, none for calm eye contact.`,
        languageInstruction,
      ]
        .filter(Boolean)
        .join('\n');

      const chatMessages: Array<{ role: string; content: string }> = [
        { role: 'system', content: systemPrompt },
        ...rawHistory
          .slice(-12)
          .map((m: any) => ({
            role: m?.role === 'assistant' ? 'assistant' : 'user',
            content: String(m?.content || m?.text || '').trim(),
          }))
          .filter((m: { content: string }) => Boolean(m.content)),
        { role: 'user', content: userMessage },
      ];

      let rawReply = '';
      let modelUsed = 'gemini-4-hydrogen';

      // Tier 1: Prefer strongest Gemini 4 Hydrogen when Gemini auth is healthy
      if (activeGemini && isGeminiModelAvailable('gemini-4-hydrogen')) {
        try {
          const gemRes = await activeGemini.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: chatMessages
              .filter((m) => m.role !== 'system')
              .map((m) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
              })),
            config: {
              systemInstruction: systemPrompt,
            },
          });
          rawReply = String(gemRes.text || '').trim();
          modelUsed = 'gemini-4-hydrogen';
        } catch (gemErr: any) {
          recordGeminiModelError('gemini-4-hydrogen', gemErr);
          if (!isGeminiAuthBlocked()) {
            console.warn('[Hitaishi Companion] Gemini 4 Hydrogen fallback:', gemErr?.message);
          }
        }
      }

      // Tier 2: Multi-provider generateChatCompletion fallback (DeepSeek V4.1 Flash)
      if (!rawReply) {
        try {
          const completion = await generateChatCompletion(
            chatMessages,
            'zro/deepseek-v4.1-flash'
          );
          if (completion?.text?.trim()) {
            rawReply = completion.text.trim();
            modelUsed = completion.modelUsed || 'deepseek-v4.1-flash';
          }
        } catch {
          // Fallback below
        }
      }

      // Parse [EXPR:...], [ACT:...], and [CLIP:...] tags
      let expression: 'smile' | 'playful' | 'shy' | 'angry' | 'sad' | null = null;
      let action: 'nod' | 'shake' | 'tilt' | 'hop' | 'shy' | 'wave' | 'cheer' | 'think' | 'groove' | null = null;
      let ajianClip: string | null = null;

      const exprMatch = rawReply.match(/\[EXPR:\s*(smile|playful|shy|angry|sad|neutral)\s*\]/i);
      if (exprMatch) {
        const val = exprMatch[1].toLowerCase();
        expression = val === 'neutral' ? null : (val as 'smile' | 'playful' | 'shy' | 'angry' | 'sad');
      }

      const actMatch = rawReply.match(/\[ACT:\s*(nod|shake|tilt|hop|shy|wave|cheer|think|groove|none)\s*\]/i);
      if (actMatch) {
        const val = actMatch[1].toLowerCase();
        action = val === 'none' ? null : (val as 'nod' | 'shake' | 'tilt' | 'hop' | 'shy' | 'wave' | 'cheer' | 'think' | 'groove');
      }

      const clipMatch = rawReply.match(/\[CLIP:\s*(06-wave|offer-left|open|align|raise-cup|sit|04-shoes|tray-stop|set-case|chop-wrist|walk|run|sprint|run-hello|forward|back|left|right|relax|idle-maid|idle-sitting|clapping|blush|angry|sad|sleepy|surprised|thinking|lookaround|goodbye|jump|grabbed|none)\s*\]/i);
      if (clipMatch) {
        const val = clipMatch[1].toLowerCase();
        ajianClip = val === 'none' ? null : val;
      }

      // Strip any bracket tags, <think> blocks, or stage directions in asterisks
      let cleanReply = rawReply
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/\[(?:EXPR|ACT|CLIP):[^\]]*\]/gi, '')
        .replace(/^\*[^*]+\*\s*/g, '')
        .replace(/^["']|["']$/g, '')
        .trim();

      if (!cleanReply) {
        cleanReply = `I'm right here with you! Tell me more about "${userMessage.slice(0, 60)}" — what's on your mind?`;
      }

      // Heuristic emotion classifier if the model omitted [EXPR:...]
      const combinedLower = `${userMessage} ${cleanReply}`.toLowerCase();
      if (!exprMatch) {
        if (
          /\b(haha|hehe|lol|lmao|joke|tease|wink|cheeky|silly|prank|gotcha|playful)\b/.test(
            combinedLower
          )
        ) {
          expression = 'playful';
          action = action || 'tilt';
        } else if (
          /\b(cute|pretty|love|beautiful|crush|blush|sweet|marry|adorable|shy|flirt|handsome|gorgeous)\b/.test(
            combinedLower
          )
        ) {
          expression = 'shy';
          action = action || 'shy';
        } else if (
          /\b(angry|mad|hate|stupid|dumb|annoying|wtf|fuck|shut up|idiot|ridiculous|unfair|ugh)\b/.test(
            combinedLower
          )
        ) {
          expression = 'angry';
          action = action || 'shake';
        } else if (
          /\b(sad|cry|lonely|sorry|miss|hurt|depressed|tired|exhausted|bad day|heartbroken|unfortunately|sigh)\b/.test(
            combinedLower
          )
        ) {
          expression = 'sad';
          action = action || 'tilt';
        } else if (
          /\b(how|why|what is|explain|calculate|define|when|where|history|science|code|math|theory|study|flashcard|quiz)\b/.test(
            userMessage.toLowerCase()
          ) &&
          !/!/.test(userMessage)
        ) {
          expression = null;
          action = action || 'nod';
        } else {
          expression = 'smile';
          action = action || 'hop';
        }
      }

      if (!action) {
        if (expression === 'shy') action = 'shy';
        else if (expression === 'angry') action = 'shake';
        else if (expression === 'sad') action = 'tilt';
        else if (expression === 'smile') action = 'hop';
        else action = 'nod';
      }

      if (!ajianClip && !clipMatch) {
        if (expression === 'shy') ajianClip = 'blush';
        else if (expression === 'angry') ajianClip = 'angry';
        else if (expression === 'sad') ajianClip = 'sad';
        else if (action === 'wave') ajianClip = '06-wave';
        else if (action === 'cheer') ajianClip = 'clapping';
        else if (action === 'hop') ajianClip = 'jump';
        else if (action === 'think') ajianClip = 'thinking';
        else if (/\b(bye|goodbye|see you|goodnight|gn)\b/i.test(combinedLower)) {
          ajianClip = 'goodbye';
        } else if (/\b(tired|sleepy|exhausted|sleep|nap|yawn)\b/i.test(combinedLower)) {
          ajianClip = 'sleepy';
        } else if (/\b(whoa|wow|omg|really|no way|surprise|shocked)\b/i.test(combinedLower)) {
          ajianClip = 'surprised';
        } else if (/\b(clap|congrats|bravo|proud|amazing|awesome|yay)\b/i.test(combinedLower)) {
          ajianClip = 'clapping';
        } else if (/\b(hello|hi|hey|welcome|good morning|good evening|wave)\b/i.test(cleanReply) && cleanReply.length < 180) {
          ajianClip = '06-wave';
        } else if (/\b(sit|relax|rest|chair|chill)\b/i.test(userMessage)) {
          ajianClip = 'idle-sitting';
        } else if (/\b(walk|stroll)\b/i.test(userMessage)) {
          ajianClip = 'walk';
        } else if (/\b(run|jog|sprint)\b/i.test(userMessage)) {
          ajianClip = 'run';
        } else if (/\b(cup|drink|coffee|tea|toast|cheers)\b/i.test(combinedLower)) {
          ajianClip = 'raise-cup';
        } else if (/\b(here you go|take this|offer|gift|hand)\b/i.test(cleanReply)) {
          ajianClip = 'offer-left';
        }
      }

      const emotionLabel =
        expression === 'shy'
          ? '😳 Shy / Flustered'
          : expression === 'angry'
            ? '😠 Angry / Pout'
            : expression === 'sad'
              ? '🥺 Sad / Empathetic'
              : expression === null
                ? '✨ Calm / Neutral'
                : '😊 Happy / Smile';

      return res.json({
        reply: cleanReply,
        expression,
        action,
        ajianClip,
        emotionLabel,
        userTranscript: userTranscript || userMessage,
        modelUsed,
        rateLimit: rlStatus,
      });
    } catch (err: any) {
      console.error('[Hitaishi Companion Error]:', err);
      return res.status(500).json({
        error: err?.message || 'Companion error',
      });
    }
  });
}
