import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  STT_MODELS,
  TTS_MODELS,
  pickKokoroVoiceId,
  selectBestSttModel,
  selectBestTtsModel,
} from './models.js';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 8787);
const API_KEY = String(process.env.VOICE_RUNTIME_API_KEY || '').trim();
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || '*').trim();
const PRELOAD_MODELS = String(process.env.PRELOAD_MODELS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const sttCache = new Map<string, Promise<any>>();
const ttsCache = new Map<string, Promise<any>>();
const loadedModels = new Set<string>();
let kokoroPromise: Promise<any> | null = null;

function mapWhisperLanguage(language = 'english'): string | undefined {
  const l = language.trim().toLowerCase();
  const map: Record<string, string> = {
    english: 'english',
    hinglish: 'hindi',
    hindi: 'hindi',
    telugu: 'telugu',
    tamil: 'tamil',
    kannada: 'kannada',
    malayalam: 'malayalam',
    bengali: 'bengali',
    marathi: 'marathi',
    gujarati: 'gujarati',
    punjabi: 'punjabi',
    spanish: 'spanish',
    french: 'french',
    german: 'german',
    arabic: 'arabic',
    japanese: 'japanese',
  };
  return map[l];
}

function float32ToWavBuffer(samples: Float32Array, sampleRate = 24000): Buffer {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    buf.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), offset);
    offset += 2;
  }
  return buf;
}

function parseWavTo16kFloat32(wav: Buffer): Float32Array | null {
  if (wav.length < 44 || wav.subarray(0, 4).toString('ascii') !== 'RIFF' || wav.subarray(8, 12).toString('ascii') !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let channels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLen = 0;

  while (offset + 8 <= wav.length) {
    const chunkId = wav.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = wav.readUInt32LE(offset + 4);
    offset += 8;
    if (chunkId === 'fmt ' && offset + 16 <= wav.length) {
      channels = wav.readUInt16LE(offset + 2);
      sampleRate = wav.readUInt32LE(offset + 4);
      bitsPerSample = wav.readUInt16LE(offset + 14);
    } else if (chunkId === 'data') {
      dataStart = offset;
      dataLen = Math.min(chunkSize, wav.length - offset);
      break;
    }
    offset += chunkSize + (chunkSize % 2);
  }
  if (dataStart < 0 || dataLen <= 0 || bitsPerSample !== 16) return null;

  const frameSize = channels * 2;
  const numFrames = Math.floor(dataLen / frameSize);
  const mono = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const s = wav.readInt16LE(dataStart + i * frameSize + c * 2);
      sum += s / 32768;
    }
    mono[i] = sum / channels;
  }

  if (sampleRate === 16000) return mono;
  const ratio = sampleRate / 16000;
  const outLen = Math.max(1, Math.round(mono.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = mono[Math.min(mono.length - 1, Math.floor(i * ratio))];
  }
  return out;
}

async function decodeAudioTo16kFloat32(input: Buffer): Promise<Float32Array> {
  const directWav = parseWavTo16kFloat32(input);
  if (directWav) return directWav;

  const id = crypto.randomBytes(6).toString('hex');
  const tmpIn = path.join(os.tmpdir(), `voice_in_${id}.audio`);
  const tmpOut = path.join(os.tmpdir(), `voice_out_${id}.wav`);
  try {
    await fs.writeFile(tmpIn, input);
    await execFileAsync('ffmpeg', ['-y', '-i', tmpIn, '-ar', '16000', '-ac', '1', '-f', 'wav', tmpOut]);
    const wavBuf = await fs.readFile(tmpOut);
    const decoded = parseWavTo16kFloat32(wavBuf);
    if (!decoded) throw new Error('ffmpeg produced unsupported WAV format');
    return decoded;
  } catch (err: any) {
    throw new Error(`Audio decode failed (send 16kHz PCM WAV or install ffmpeg): ${err?.message || err}`);
  } finally {
    await Promise.allSettled([fs.unlink(tmpIn), fs.unlink(tmpOut)]);
  }
}

async function getSttPipeline(repoId: string, dtype: 'q8' | 'q4' | 'fp32' = 'q8', id = repoId) {
  const key = `${repoId}:${dtype}`;
  if (!sttCache.has(key)) {
    const p = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      const pipe = await pipeline('automatic-speech-recognition', repoId, { dtype } as any);
      loadedModels.add(id);
      return pipe;
    })().catch((err) => {
      sttCache.delete(key);
      throw err;
    });
    sttCache.set(key, p);
  }
  return sttCache.get(key)!;
}

async function getKokoro() {
  if (!kokoroPromise) {
    kokoroPromise = (async () => {
      const { KokoroTTS } = await import('kokoro-js');
      const inst = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8',
        device: 'cpu',
      });
      loadedModels.add('kokoro-82m');
      return inst;
    })().catch((err) => {
      kokoroPromise = null;
      throw err;
    });
  }
  return kokoroPromise;
}

async function getTtsPipeline(repoId: string, dtype: 'q8' | 'q4f16' | 'fp32' = 'fp32', id = repoId) {
  const key = `${repoId}:${dtype}`;
  if (!ttsCache.has(key)) {
    const p = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      const pipe = await pipeline('text-to-speech', repoId, { dtype } as any);
      loadedModels.add(id);
      return pipe;
    })().catch((err) => {
      ttsCache.delete(key);
      throw err;
    });
    ttsCache.set(key, p);
  }
  return ttsCache.get(key)!;
}

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(
  cors({
    origin: ALLOWED_ORIGINS === '*' ? true : ALLOWED_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
  })
);

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!API_KEY) return next();
  const auth = String(req.headers.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const xKey = String(req.headers['x-api-key'] || '').trim();
  if (bearer === API_KEY || xKey === API_KEY) return next();
  return res.status(401).json({ ok: false, error: 'Invalid or missing VOICE_RUNTIME_API_KEY' });
}

app.get('/health', (_req, res) => {
  const mem = process.memoryUsage();
  return res.json({
    ok: true,
    service: 'hitaishi-voice-runtime',
    uptimeSec: Math.round(process.uptime()),
    memoryMB: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
    authRequired: Boolean(API_KEY),
    loadedModels: Array.from(loadedModels),
  });
});

app.get('/v1/models', (_req, res) => {
  return res.json({
    ok: true,
    recommendedBrowserStt: STT_MODELS[0],
    recommendedIndicStt: STT_MODELS[1],
    recommendedEnglishTts: TTS_MODELS[0],
    sttModels: STT_MODELS,
    ttsModels: TTS_MODELS,
    supportedIndicLanguages: [
      { id: 'hindi', label: 'Hindi (हिन्दी)', recommendedTts: 'mms-tts-hin', fallbackTts: 'kokoro-82m', stt: 'whisper-tiny-multilingual' },
      { id: 'telugu', label: 'Telugu (తెలుగు)', recommendedTts: 'mms-tts-tel', stt: 'whisper-tiny-multilingual' },
      { id: 'tamil', label: 'Tamil (தமிழ்)', recommendedTts: 'mms-tts-tam', stt: 'whisper-tiny-multilingual' },
      { id: 'kannada', label: 'Kannada (ಕನ್ನಡ)', recommendedTts: 'mms-tts-kan', stt: 'whisper-tiny-multilingual' },
      { id: 'hinglish', label: 'Hinglish', recommendedTts: 'kokoro-82m', stt: 'whisper-tiny-multilingual' },
    ],
  });
});

app.post('/v1/models/preload', requireAuth, async (req, res) => {
  const modelId = String(req.body?.modelId || '').trim();
  const stt = STT_MODELS.find((m) => m.id === modelId);
  if (stt) {
    void getSttPipeline(stt.repoId, stt.dtype, stt.id).catch((e) => console.error('[preload stt]', e));
    return res.json({ ok: true, status: 'warming', type: 'stt', modelId: stt.id, repoId: stt.repoId });
  }
  const tts = TTS_MODELS.find((m) => m.id === modelId);
  if (tts) {
    if (tts.engine === 'kokoro') {
      void getKokoro().catch((e) => console.error('[preload kokoro]', e));
    } else {
      const repo = tts.engine === 'kittentts-onnx' ? 'Xenova/mms-tts-eng' : tts.repoId;
      const dtype = tts.engine === 'kittentts-onnx' ? 'fp32' : tts.dtype;
      void getTtsPipeline(repo, dtype, tts.id).catch((e) => console.error('[preload tts]', e));
    }
    return res.json({ ok: true, status: 'warming', type: 'tts', modelId: tts.id, repoId: tts.repoId });
  }
  return res.status(404).json({ ok: false, error: `Unknown modelId: ${modelId}` });
});

app.post('/v1/stt', requireAuth, async (req, res) => {
  try {
    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    const language = String(req.body?.language || 'english').trim().toLowerCase();
    const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : undefined;
    if (!audioBase64) return res.status(400).json({ ok: false, error: 'audioBase64 is required' });

    const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
    const audioBuf = Buffer.from(cleanB64, 'base64');
    if (audioBuf.length < 100 || audioBuf.length > 15_000_000) {
      return res.status(400).json({ ok: false, error: 'Invalid or oversized audio payload' });
    }

    const spec = selectBestSttModel(language, modelId);
    const samples = await decodeAudioTo16kFloat32(audioBuf);
    const durationSec = Number((samples.length / 16000).toFixed(2));
    if (samples.length < 400) {
      return res.json({ ok: true, text: '', modelUsed: spec.id, repoId: spec.repoId, durationSec: 0 });
    }

    const pipe = await getSttPipeline(spec.repoId, spec.dtype, spec.id);
    const opts: Record<string, any> = {};
    if (spec.id.startsWith('whisper')) {
      const lang = mapWhisperLanguage(language);
      if (lang) opts.language = lang;
      opts.task = 'transcribe';
      opts.chunk_length_s = 25;
    }

    const output: any = await pipe(samples, opts);
    return res.json({
      ok: true,
      text: String(output?.text || '').trim(),
      modelUsed: spec.id,
      repoId: spec.repoId,
      durationSec,
    });
  } catch (err: any) {
    console.error('[STT]', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Speech recognition failed' });
  }
});

app.post('/v1/tts', requireAuth, async (req, res) => {
  try {
    const rawText = String(req.body?.text || '').trim();
    const cleanText = rawText
      .replace(/\[(?:EXPR|ACT|CLIP):[^\]]*\]/gi, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[#*_~>|`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 700);
    if (!cleanText) return res.status(400).json({ ok: false, error: 'text is required' });

    const language = String(req.body?.language || 'english').trim().toLowerCase();
    const gender: 'female' | 'male' = req.body?.gender === 'male' ? 'male' : 'female';
    const speed = Math.max(0.7, Math.min(1.5, Number(req.body?.speed) || 1.0));
    const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : undefined;
    const voiceId = typeof req.body?.voiceId === 'string' ? req.body.voiceId.trim() : undefined;
    const spec = selectBestTtsModel(language, modelId);

    if (spec.engine === 'kokoro') {
      const tts = await getKokoro();
      const resolvedVoice = pickKokoroVoiceId(language, gender, voiceId);
      const audio = await tts.generate(cleanText, { voice: resolvedVoice as any, speed });
      const wavBuffer =
        typeof audio?.toWav === 'function'
          ? Buffer.from(await audio.toWav())
          : float32ToWavBuffer(
              audio?.audio instanceof Float32Array ? audio.audio : new Float32Array(audio?.data || []),
              Number(audio?.sampling_rate || 24000)
            );
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-Voice-Model', spec.id);
      res.setHeader('X-Voice-Repo', spec.repoId);
      res.setHeader('X-Voice-Id', resolvedVoice);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(wavBuffer);
    }

    const repoToUse = spec.engine === 'kittentts-onnx' ? 'Xenova/mms-tts-eng' : spec.repoId;
    const dtypeToUse = spec.engine === 'kittentts-onnx' ? 'fp32' : spec.dtype;
    const pipe = await getTtsPipeline(repoToUse, dtypeToUse, spec.id);
    const out: any = await pipe(cleanText);
    const samples: Float32Array =
      out?.audio instanceof Float32Array ? out.audio : new Float32Array(out?.audio || []);
    const wavBuffer = float32ToWavBuffer(samples, Number(out?.sampling_rate || 16000));

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('X-Voice-Model', spec.id);
    res.setHeader('X-Voice-Repo', repoToUse);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(wavBuffer);
  } catch (err: any) {
    console.error('[TTS]', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Speech synthesis failed' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[hitaishi-voice-runtime] Listening on http://0.0.0.0:${PORT}`);
  if (PRELOAD_MODELS.length > 0) {
    for (const id of PRELOAD_MODELS) {
      const stt = STT_MODELS.find((m) => m.id === id);
      if (stt) void getSttPipeline(stt.repoId, stt.dtype, stt.id).catch(() => {});
      const tts = TTS_MODELS.find((m) => m.id === id);
      if (tts?.engine === 'kokoro') void getKokoro().catch(() => {});
      else if (tts) void getTtsPipeline(tts.repoId, tts.dtype, tts.id).catch(() => {});
    }
  }
});
