import {
  pickKokoroVoiceId,
  selectBestSttModelForLanguage,
  selectBestTtsModelForLanguage,
  type HitaishiSttModelId,
  type HitaishiTtsModelId,
} from '../../shared/hitaishiVoiceModels';

export type BrowserVoiceLoadProgress = {
  modelId: string;
  stage: 'downloading' | 'ready' | 'error';
  progressPct?: number;
  message?: string;
};

const TRANSFORMERS_BROWSER_ESM_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2/+esm';
const KOKORO_BROWSER_ESM_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';

async function loadBrowserTransformers(): Promise<any> {
  return import(/* @vite-ignore */ TRANSFORMERS_BROWSER_ESM_URL);
}

async function loadBrowserKokoro(): Promise<any> {
  return import(/* @vite-ignore */ KOKORO_BROWSER_ESM_URL);
}

const sttLoaders = new Map<string, Promise<any>>();
const ttsLoaders = new Map<string, Promise<any>>();
let kokoroBrowserPromise: Promise<any> | null = null;

async function hasWebGpuSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  try {
    const navAny = navigator as any;
    if (!navAny.gpu) return false;
    const adapter = await navAny.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export function float32ToWavBlob(samples: Float32Array, sampleRate = 24000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([view], { type: 'audio/wav' });
}

export async function decodeAudioBlobTo16kFloat32(blob: Blob): Promise<Float32Array> {
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new AudioCtx({ sampleRate: 16000 });
  try {
    const arrBuf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrBuf);
    const channelData = decoded.getChannelData(0);
    if (decoded.sampleRate === 16000) {
      return new Float32Array(channelData);
    }
    const ratio = decoded.sampleRate / 16000;
    const outLen = Math.max(1, Math.round(channelData.length / ratio));
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(channelData.length - 1, Math.floor(i * ratio));
      resampled[i] = channelData[idx];
    }
    return resampled;
  } finally {
    try {
      await ctx.close();
    } catch {}
  }
}

export async function getOrLoadBrowserStt(
  options: {
    language?: string;
    modelId?: HitaishiSttModelId;
    onProgress?: (p: BrowserVoiceLoadProgress) => void;
  } = {}
) {
  const spec = options.modelId
    ? selectBestSttModelForLanguage(options.modelId === 'whisper-tiny-multilingual' ? 'hindi' : 'english')
    : selectBestSttModelForLanguage(options.language || 'english');
  const effectiveSpec =
    options.modelId === 'moonshine-base'
      ? { id: 'moonshine-base', repoId: 'onnx-community/moonshine-base-ONNX', dtype: 'q8' as const }
      : options.modelId === 'whisper-tiny-en'
        ? { id: 'whisper-tiny-en', repoId: 'onnx-community/whisper-tiny.en', dtype: 'q8' as const }
        : spec;

  const key = `${effectiveSpec.repoId}:${effectiveSpec.dtype}`;
  if (!sttLoaders.has(key)) {
    const loader = (async () => {
      options.onProgress?.({
        modelId: effectiveSpec.id,
        stage: 'downloading',
        progressPct: 0,
        message: `Loading ${effectiveSpec.id} (${effectiveSpec.repoId})…`,
      });
      const [{ pipeline, env }, useGpu] = await Promise.all([
        loadBrowserTransformers(),
        hasWebGpuSupport(),
      ]);
      env.useBrowserCache = true;
      env.allowLocalModels = false;
      const transcriber = await pipeline('automatic-speech-recognition', effectiveSpec.repoId, {
        dtype: effectiveSpec.dtype,
        device: useGpu ? 'webgpu' : 'wasm',
        progress_callback: (ev: any) => {
          if (typeof ev?.progress === 'number') {
            options.onProgress?.({
              modelId: effectiveSpec.id,
              stage: 'downloading',
              progressPct: Math.round(ev.progress),
            });
          }
        },
      } as any);
      options.onProgress?.({
        modelId: effectiveSpec.id,
        stage: 'ready',
        progressPct: 100,
        message: `${effectiveSpec.id} ready (${useGpu ? 'WebGPU' : 'WASM'})`,
      });
      return transcriber;
    })().catch((err) => {
      sttLoaders.delete(key);
      options.onProgress?.({
        modelId: effectiveSpec.id,
        stage: 'error',
        message: err?.message || 'Failed to load browser STT model',
      });
      throw err;
    });
    sttLoaders.set(key, loader);
  }
  return sttLoaders.get(key)!;
}

export async function transcribeAudioInBrowser(
  blob: Blob,
  options: {
    language?: string;
    modelId?: HitaishiSttModelId;
    onProgress?: (p: BrowserVoiceLoadProgress) => void;
  } = {}
): Promise<string> {
  const [pipe, audio] = await Promise.all([
    getOrLoadBrowserStt(options),
    decodeAudioBlobTo16kFloat32(blob),
  ]);
  if (audio.length < 400) return '';
  const lang = (options.language || 'english').trim().toLowerCase();
  const isWhisper = options.modelId?.startsWith('whisper') || lang !== 'english';
  const res: any = await pipe(
    audio,
    isWhisper && lang !== 'english' ? { language: lang === 'hinglish' ? 'hindi' : lang, task: 'transcribe' } : undefined
  );
  return String(res?.text || '').trim();
}

export async function synthesizeSpeechInBrowser(options: {
  text: string;
  language?: string;
  gender?: 'female' | 'male';
  modelId?: HitaishiTtsModelId;
  voiceId?: string;
  speed?: number;
  onProgress?: (p: BrowserVoiceLoadProgress) => void;
}): Promise<Blob> {
  const cleanText = String(options.text || '')
    .replace(/\[(?:EXPR|ACT|CLIP):[^\]]*\]/gi, ' ')
    .replace(/[#*_~>|`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
  if (!cleanText) throw new Error('Empty text');

  const spec = selectBestTtsModelForLanguage(options.language || 'english', options.modelId);

  if (spec.engine === 'kokoro') {
    if (!kokoroBrowserPromise) {
      kokoroBrowserPromise = (async () => {
        options.onProgress?.({
          modelId: spec.id,
          stage: 'downloading',
          progressPct: 10,
          message: 'Loading Kokoro-82M ONNX voice in browser…',
        });
        const [{ KokoroTTS }, useGpu] = await Promise.all([loadBrowserKokoro(), hasWebGpuSupport()]);
        const instance = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
          dtype: 'q8',
          device: useGpu ? 'webgpu' : 'wasm',
        });
        options.onProgress?.({
          modelId: spec.id,
          stage: 'ready',
          progressPct: 100,
          message: `Kokoro-82M ready (${useGpu ? 'WebGPU' : 'WASM'})`,
        });
        return instance;
      })().catch((err) => {
        kokoroBrowserPromise = null;
        options.onProgress?.({
          modelId: spec.id,
          stage: 'error',
          message: err?.message || 'Failed to initialize Kokoro-82M',
        });
        throw err;
      });
    }
    const tts = await kokoroBrowserPromise;
    const voice = pickKokoroVoiceId(options.language, options.gender || 'female', options.voiceId);
    const audio = await tts.generate(cleanText, {
      voice: voice as any,
      speed: Math.max(0.7, Math.min(1.5, Number(options.speed) || 1.0)),
    });
    if (typeof audio?.toBlob === 'function') {
      return audio.toBlob();
    }
    const samples: Float32Array = audio?.audio instanceof Float32Array ? audio.audio : new Float32Array(audio?.data || []);
    return float32ToWavBlob(samples, Number(audio?.sampling_rate || 24000));
  }

  const repoId = spec.engine === 'kittentts-onnx' ? 'Xenova/mms-tts-eng' : spec.repoId;
  const cacheKey = `${repoId}:browser`;
  if (!ttsLoaders.has(cacheKey)) {
    const loader = (async () => {
      options.onProgress?.({
        modelId: spec.id,
        stage: 'downloading',
        progressPct: 0,
        message: `Loading ${spec.name} (${repoId})…`,
      });
      const { pipeline, env } = await loadBrowserTransformers();
      env.useBrowserCache = true;
      env.allowLocalModels = false;
      const pipe = await pipeline('text-to-speech', repoId, {
        dtype: spec.dtype,
        device: 'wasm',
        progress_callback: (ev: any) => {
          if (typeof ev?.progress === 'number') {
            options.onProgress?.({
              modelId: spec.id,
              stage: 'downloading',
              progressPct: Math.round(ev.progress),
            });
          }
        },
      } as any);
      options.onProgress?.({
        modelId: spec.id,
        stage: 'ready',
        progressPct: 100,
        message: `${spec.name} ready (WASM)`,
      });
      return pipe;
    })().catch((err) => {
      ttsLoaders.delete(cacheKey);
      options.onProgress?.({
        modelId: spec.id,
        stage: 'error',
        message: err?.message || `Failed to load ${spec.name}`,
      });
      throw err;
    });
    ttsLoaders.set(cacheKey, loader);
  }

  const pipe = await ttsLoaders.get(cacheKey)!;
  const out: any = await pipe(cleanText);
  const samples: Float32Array =
    out?.audio instanceof Float32Array ? out.audio : new Float32Array(out?.audio || []);
  return float32ToWavBlob(samples, Number(out?.sampling_rate || 16000));
}
