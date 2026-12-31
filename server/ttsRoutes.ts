import type express from 'express';
import { GoogleGenAI } from '@google/genai';

export interface TtsRoutesDeps {
  rumikApiKey: string;
  rumikTtsUrl: string;
  isGeminiAuthBlocked: () => boolean;
  isGeminiModelAvailable: (modelName: string) => boolean;
  recordGeminiModelError: (modelName: string, err: any) => void;
  generateChatCompletion: (messages: Array<{ role: string; content: string }>, model?: string) => Promise<any>;
  synthesizeHitaishiSpeech: (opts: {
    text: string;
    language: string;
    gender: 'female' | 'male';
    modelId?: string;
    speed: number;
  }) => Promise<any>;
}

export function registerTtsRoutes(app: express.Express, deps: TtsRoutesDeps): void {
  const {
    rumikApiKey,
    rumikTtsUrl,
    isGeminiAuthBlocked,
    isGeminiModelAvailable,
    recordGeminiModelError,
    generateChatCompletion,
    synthesizeHitaishiSpeech,
  } = deps;

  // Rumik AI Silk TTS Endpoint with Preferred Language Translation & Multi-Tier Neural Audio Fallback
  app.post('/api/tts', async (req, res) => {
    try {
      const rawText = String(req.body?.text || '').trim();
      const language = String(req.body?.language || 'english').toLowerCase().trim();
      const gender = String(req.body?.gender || 'female').toLowerCase().trim() === 'male' ? 'male' : 'female';

      if (!rawText) {
        return res.status(400).json({ error: 'text is required' });
      }

      let textToSpeak = rawText
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[\d+\]/g, '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/[#*_~>|]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 900);

      if (!textToSpeak) {
        return res.status(400).json({ error: 'No speakable text' });
      }

      const googleIsoMap: Record<string, string> = {
        english: 'en',
        hinglish: 'en-IN',
        hindi: 'hi',
        telugu: 'te',
        tamil: 'ta',
        kannada: 'kn',
        malayalam: 'ml',
        bengali: 'bn',
        marathi: 'mr',
        gujarati: 'gu',
        punjabi: 'pa',
        spanish: 'es',
        french: 'fr',
        german: 'de',
        arabic: 'ar',
        japanese: 'ja',
      };

      const languageLabels: Record<string, string> = {
        english: 'English',
        hinglish: 'Hinglish (conversational Hindi-English mix written in Roman script)',
        hindi: 'Hindi (Devanagari script)',
        telugu: 'Telugu (Telugu script)',
        tamil: 'Tamil (Tamil script)',
        kannada: 'Kannada (Kannada script)',
        malayalam: 'Malayalam (Malayalam script)',
        bengali: 'Bengali (Bengali script)',
        marathi: 'Marathi (Devanagari script)',
        gujarati: 'Gujarati (Gujarati script)',
        punjabi: 'Punjabi (Gurmukhi script)',
        spanish: 'Spanish',
        french: 'French',
        german: 'German',
        arabic: 'Arabic',
        japanese: 'Japanese',
      };

      const targetLanguageLabel = languageLabels[language] || 'English';
      const targetIso = googleIsoMap[language] || 'en';

      // Translate into the user's preferred language before speaking
      const isAlreadyAsciiEnglish =
        language === 'english' && /^[\x00-\x7F\u2000-\u206F\uD800-\uDFFF]+$/.test(textToSpeak);

      if (!isAlreadyAsciiEnglish) {
        let translatedText = '';

        // 1. For standard languages, use fast Google Translate GTX endpoint first (no LLM quota needed)
        if (language !== 'hinglish') {
          try {
            const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
              targetIso
            )}&dt=t&q=${encodeURIComponent(textToSpeak)}`;
            const gtxRes = await fetch(gtxUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
              signal: AbortSignal.timeout(4000),
            });
            if (gtxRes.ok) {
              const gtxJson: any = await gtxRes.json();
              if (Array.isArray(gtxJson?.[0])) {
                translatedText = gtxJson[0]
                  .map((seg: any) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
                  .join(' ')
                  .replace(/\s+/g, ' ')
                  .trim();
              }
            }
          } catch {
            // Proceed to LLM fallback if GTX fails
          }
        }

        // 2. For Hinglish or if GTX didn't return text, use multi-provider generateChatCompletion
        if (!translatedText) {
          try {
            const completion = await generateChatCompletion(
              [
                {
                  role: 'system',
                  content:
                    'You are a translator for text-to-speech. Output ONLY the translated spoken text with no quotes, markdown, or extra commentary.',
                },
                {
                  role: 'user',
                  content: `Convert/translate the following message into natural, fluent spoken ${targetLanguageLabel} suitable for reading out loud (${gender} speaker):\n\n${textToSpeak}`,
                },
              ],
              'gemini-3.8-flash-free'
            );
            if (completion?.text?.trim()) {
              translatedText = completion.text.trim();
            }
          } catch {
            // Keep original textToSpeak if translation providers are unreachable
          }
        }

        if (translatedText) {
          textToSpeak = translatedText.slice(0, 900);
        }
      }

      const isIndianLang = [
        'hinglish',
        'hindi',
        'telugu',
        'tamil',
        'kannada',
        'malayalam',
        'bengali',
        'marathi',
        'gujarati',
        'punjabi',
      ].includes(language);

      const voiceDescription =
        gender === 'male'
          ? isIndianLang
            ? 'a male 30s indian voice, low pitch, warm smooth timbre, conversational pacing, steady and natural'
            : 'a male 30s american voice, low pitch, smooth timbre, conversational pacing, calm and natural'
          : isIndianLang
          ? 'a female 30s indian voice, normal pitch, warm timbre, conversational pacing, calm and natural'
          : 'a female 30s american voice, normal pitch, warm timbre, conversational pacing, calm and natural';

      const payload: Record<string, any> = {
        model: 'mulberry',
        text: textToSpeak,
        voice_description: voiceDescription,
      };

      if (language === 'english') {
        payload.language = 'english';
        payload.voice_id = gender === 'male' ? 'Lucas' : 'Emma';
      } else if (language === 'hinglish') {
        payload.language = 'hinglish';
      } else if (language === 'hindi') {
        payload.language = 'hindi';
      }

      // Helper to wrap raw 16-bit mono PCM (e.g. from Gemini TTS audio/L16) in a standard 44-byte RIFF WAV header
      const wrapPcmInWavHeader = (pcmData: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer => {
        if (pcmData.length >= 4 && pcmData.subarray(0, 4).toString('ascii') === 'RIFF') {
          return pcmData;
        }
        const header = Buffer.alloc(44);
        const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
        const blockAlign = (numChannels * bitsPerSample) / 8;
        header.write('RIFF', 0);
        header.writeUInt32LE(36 + pcmData.length, 4);
        header.write('WAVE', 8);
        header.write('fmt ', 12);
        header.writeUInt32LE(16, 16);
        header.writeUInt16LE(1, 20);
        header.writeUInt16LE(numChannels, 22);
        header.writeUInt32LE(sampleRate, 24);
        header.writeUInt32LE(byteRate, 28);
        header.writeUInt16LE(blockAlign, 32);
        header.writeUInt16LE(bitsPerSample, 34);
        header.write('data', 36);
        header.writeUInt32LE(pcmData.length, 40);
        return Buffer.concat([header, pcmData]);
      };

      // Tier 1: Try Rumik AI Silk TTS first (if RUMIK_API_KEY is configured)
      if (rumikApiKey) {
        try {
          const ttsRes = await fetch(rumikTtsUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${rumikApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(6000),
          });

          if (ttsRes.ok) {
            const arrayBuffer = await ttsRes.arrayBuffer();
            if (arrayBuffer.byteLength > 100) {
              res.setHeader('Content-Type', ttsRes.headers.get('content-type') || 'audio/wav');
              res.setHeader('X-Zeno-Voice-Gender', gender);
              res.setHeader('Cache-Control', 'no-store');
              return res.send(Buffer.from(arrayBuffer));
            }
          }
        } catch {
          // Fall through to neural TTS fallback
        }
      }

      // Tier 1.3: HuggingFace Prahaladha/hima-tts-nano-te TTS for Indic & Multilingual Speech Synthesis
      if (isIndianLang || ['telugu', 'hindi', 'tamil', 'kannada', 'malayalam', 'bengali'].includes(language)) {
        try {
          const hfRes = await fetch('https://api-inference.huggingface.co/models/Prahaladha/hima-tts-nano-te', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(process.env.HUGGINGFACE_API_KEY ? { Authorization: `Bearer ${process.env.HUGGINGFACE_API_KEY}` } : {}),
            },
            body: JSON.stringify({ inputs: textToSpeak }),
            signal: AbortSignal.timeout(6500),
          });
          if (hfRes.ok) {
            const arrayBuffer = await hfRes.arrayBuffer();
            if (arrayBuffer.byteLength > 100) {
              res.setHeader('Content-Type', hfRes.headers.get('content-type') || 'audio/wav');
              res.setHeader('X-Zeno-Voice-Engine', 'hima-tts-nano-te');
              res.setHeader('Cache-Control', 'no-store');
              return res.send(Buffer.from(arrayBuffer));
            }
          }
        } catch {
          // Fall through to Gemini TTS
        }
      }

      // Tier 1.5: Google Gemini Native Neural TTS (distinct Male 'Charon' vs Female 'Kore' voice across all languages)
      const ttsGeminiClient =
        !isGeminiAuthBlocked() && process.env.GEMINI_API_KEY
          ? new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              apiVersion: 'v1beta',
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            })
          : null;

      if (ttsGeminiClient) {
        const geminiTtsVoice = gender === 'male' ? 'Charon' : 'Kore';
        for (const ttsModel of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'].filter(isGeminiModelAvailable)) {
          try {
            const gemRes = await Promise.race([
              ttsGeminiClient.models.generateContent({
                model: ttsModel,
                contents: [{ parts: [{ text: textToSpeak }] }],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: geminiTtsVoice,
                      },
                    },
                  },
                },
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Gemini TTS timeout')), 6500)
              ),
            ]);

            const inlineAudio = gemRes?.candidates?.[0]?.content?.parts?.find(
              (p: any) => p?.inlineData?.data
            )?.inlineData;

            if (inlineAudio?.data) {
              const rawAudioBuf = Buffer.from(inlineAudio.data, 'base64');
              if (rawAudioBuf.length > 200) {
                const mime = String(inlineAudio.mimeType || '').toLowerCase();
                const rateMatch = mime.match(/rate=(\d+)/);
                const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
                const isRawPcm =
                  mime.includes('l16') ||
                  mime.includes('pcm') ||
                  rawAudioBuf.subarray(0, 4).toString('ascii') !== 'RIFF';
                const finalWav = isRawPcm
                  ? wrapPcmInWavHeader(rawAudioBuf, sampleRate, 1, 16)
                  : rawAudioBuf;
                res.setHeader('Content-Type', 'audio/wav');
                res.setHeader('X-Zeno-Voice-Gender', gender);
                res.setHeader('X-Zeno-Voice-Engine', 'gemini-tts');
                res.setHeader('Cache-Control', 'no-store');
                return res.send(finalWav);
              }
            }
          } catch (ttsErr: any) {
            recordGeminiModelError(ttsModel, ttsErr);
          }
        }
      }

      // Tier 1.6: Hitaishi Open-Source ONNX Neural TTS (Kokoro-82M for English/Hindi & MMS-TTS for Indic languages)
      try {
        const requestedModel = typeof req.body?.modelId === 'string' ? req.body.modelId : undefined;
        const onnxOut = await Promise.race([
          synthesizeHitaishiSpeech({
            text: textToSpeak,
            language,
            gender,
            modelId: requestedModel,
            speed: Number(req.body?.speed) || 1.0,
          }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Hitaishi ONNX TTS timeout')), 9500)),
        ]);
        if (onnxOut?.wavBuffer && onnxOut.wavBuffer.length > 200) {
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('X-Zeno-Voice-Gender', gender);
          res.setHeader('X-Zeno-Voice-Engine', onnxOut.modelUsed);
          res.setHeader('X-Hitaishi-Voice-Repo', onnxOut.repoId);
          res.setHeader('Cache-Control', 'no-store');
          return res.send(onnxOut.wavBuffer);
        }
      } catch {
        // Proceed to StreamElements / Google TTS fallback
      }

      // Helper to split text into sentence-friendly chunks under maxLen characters
      const splitIntoTtsChunks = (input: string, maxLen: number): string[] => {
        const sentences = input.split(/(?<=[.!?।|])\s+|\n+/);
        const chunks: string[] = [];
        let current = '';
        for (const s of sentences) {
          const trimmed = s.trim();
          if (!trimmed) continue;
          if ((current + ' ' + trimmed).trim().length <= maxLen) {
            current = (current + ' ' + trimmed).trim();
          } else {
            if (current) chunks.push(current);
            if (trimmed.length <= maxLen) {
              current = trimmed;
            } else {
              const words = trimmed.split(/\s+/);
              let sub = '';
              for (const w of words) {
                if ((sub + ' ' + w).trim().length <= maxLen) {
                  sub = (sub + ' ' + w).trim();
                } else {
                  if (sub) chunks.push(sub);
                  sub = w.slice(0, maxLen);
                }
              }
              current = sub;
            }
          }
        }
        if (current) chunks.push(current);
        return chunks.length > 0 ? chunks.slice(0, 6) : [input.slice(0, maxLen)];
      };

      // Tier 2A: Amazon Polly Neural Male/Female TTS via StreamElements
      const pollyVoiceMap: Record<string, { male: string; female: string }> = {
        english: { male: 'Matthew', female: 'Joanna' },
        hinglish: { male: 'Brian', female: 'Aditi' },
        spanish: { male: 'Miguel', female: 'Penelope' },
        french: { male: 'Mathieu', female: 'Celine' },
        german: { male: 'Hans', female: 'Marlene' },
        japanese: { male: 'Takumi', female: 'Mizuki' },
      };

      const matchedPollyVoice = pollyVoiceMap[language]?.[gender];
      if (matchedPollyVoice) {
        try {
          const chunks = splitIntoTtsChunks(textToSpeak, 220);
          const buffers: Buffer[] = [];
          for (const chunk of chunks) {
            const pUrl = `https://api.streamelements.com/kappa/v2/speech?voice=${encodeURIComponent(
              matchedPollyVoice
            )}&text=${encodeURIComponent(chunk)}`;
            const pRes = await fetch(pUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
              signal: AbortSignal.timeout(4500),
            });
            if (!pRes.ok) break;
            const ab = await pRes.arrayBuffer();
            if (ab.byteLength > 200) {
              buffers.push(Buffer.from(ab));
            } else {
              break;
            }
          }
          if (buffers.length === chunks.length && buffers.length > 0) {
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('X-Zeno-Voice-Gender', gender);
            res.setHeader('X-Zeno-Voice-Engine', 'polly-neural');
            res.setHeader('Cache-Control', 'no-store');
            return res.send(Buffer.concat(buffers));
          }
        } catch {
          // Proceed to Tier 2B
        }
      }

      // Tier 2B: Neural Male/Female Voice Synthesis for languages supported by Weilnet TikTok Neural TTS
      const neuralVoiceMap: Record<string, { male: string; female: string }> = {
        english: { male: 'en_us_006', female: 'en_us_001' },
        hinglish: { male: 'en_uk_001', female: 'en_us_002' },
        spanish: { male: 'es_002', female: 'es_mx_002' },
        french: { male: 'fr_001', female: 'fr_002' },
        german: { male: 'de_002', female: 'de_001' },
        japanese: { male: 'jp_006', female: 'jp_001' },
      };

      const matchedNeuralVoice = neuralVoiceMap[language]?.[gender];
      if (matchedNeuralVoice) {
        try {
          const chunks = splitIntoTtsChunks(textToSpeak, 200);
          const buffers: Buffer[] = [];
          for (const chunk of chunks) {
            const nRes = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: chunk, voice: matchedNeuralVoice }),
              signal: AbortSignal.timeout(4500),
            });
            if (!nRes.ok) break;
            const nJson: any = await nRes.json();
            if (nJson?.success && typeof nJson?.data === 'string' && nJson.data.length > 50) {
              buffers.push(Buffer.from(nJson.data, 'base64'));
            } else {
              break;
            }
          }
          if (buffers.length === chunks.length && buffers.length > 0) {
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('X-Zeno-Voice-Gender', gender);
            res.setHeader('X-Zeno-Voice-Engine', 'tiktok-neural');
            res.setHeader('Cache-Control', 'no-store');
            return res.send(Buffer.concat(buffers));
          }
        } catch {
          // Proceed to Tier 3 multi-language TTS fallback
        }
      }

      // Tier 3: Universal Multi-Language Speech Synthesis (supports all Indic & global scripts)
      const tlVoiceCode =
        language === 'english'
          ? gender === 'male'
            ? 'en-GB'
            : 'en-US'
          : targetIso;
      const gChunks = splitIntoTtsChunks(textToSpeak, 160);
      const gBuffers = await Promise.all(
        gChunks.map(async (chunk) => {
          const gUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
            tlVoiceCode
          )}&q=${encodeURIComponent(chunk)}`;
          const gRes = await fetch(gUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(5000),
          });
          if (!gRes.ok) {
            throw new Error(`TTS chunk HTTP ${gRes.status}`);
          }
          const ab = await gRes.arrayBuffer();
          return Buffer.from(ab);
        })
      );

      const combinedMp3 = Buffer.concat(gBuffers);

      if (gender === 'male') {
        try {
          const { spawn } = await import('child_process');
          const maleShiftedMp3 = await new Promise<Buffer>((resolve, reject) => {
            const ff = spawn('ffmpeg', [
              '-hide_banner',
              '-loglevel',
              'error',
              '-i',
              'pipe:0',
              '-af',
              'asetrate=24000*0.79,aresample=24000,atempo=1.24,bass=g=4:f=140',
              '-f',
              'mp3',
              'pipe:1',
            ]);
            const out: Buffer[] = [];
            ff.stdout.on('data', (d) => out.push(d));
            ff.on('error', reject);
            ff.on('close', (code) => {
              const buf = Buffer.concat(out);
              if (code === 0 && buf.length > 200) resolve(buf);
              else reject(new Error(`ffmpeg exited ${code}`));
            });
            ff.stdin.write(combinedMp3);
            ff.stdin.end();
          });

          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('X-Zeno-Voice-Gender', 'male');
          res.setHeader('X-Zeno-Voice-Engine', 'ffmpeg-male-shifted');
          res.setHeader('Cache-Control', 'no-store');
          return res.send(maleShiftedMp3);
        } catch {
          res.setHeader('X-Zeno-Tts-Pitch-Shift', 'male');
          res.setHeader('Access-Control-Expose-Headers', 'X-Zeno-Tts-Pitch-Shift, X-Zeno-Voice-Gender');
        }
      }

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-Zeno-Voice-Gender', gender);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(combinedMp3);
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'TTS generation failed' });
    }
  });
}
