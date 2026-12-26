export type HitaishiSttModelId =
  | 'moonshine-tiny'
  | 'whisper-tiny-multilingual'
  | 'whisper-tiny-en'
  | 'moonshine-base';

export type HitaishiTtsModelId =
  | 'kokoro-82m'
  | 'kitten-tts-nano'
  | 'supertonic-tts-2'
  | 'mms-tts-hin'
  | 'mms-tts-tel'
  | 'mms-tts-tam'
  | 'mms-tts-kan'
  | 'mms-tts-eng';

export interface HitaishiSttModelSpec {
  id: HitaishiSttModelId;
  name: string;
  repoId: string;
  params: string;
  approxSizeMB: number;
  dtype: 'q8' | 'q4' | 'fp32';
  languages: string[];
  supportsIndic: boolean;
  browserExecutable: boolean;
  description: string;
}

export interface HitaishiTtsModelSpec {
  id: HitaishiTtsModelId;
  name: string;
  repoId: string;
  engine: 'kokoro' | 'vits-onnx' | 'kittentts-onnx' | 'supertonic-onnx';
  params: string;
  approxSizeMB: number;
  dtype: 'q8' | 'q4f16' | 'fp32';
  languages: string[];
  supportsIndic: boolean;
  browserExecutable: boolean;
  voices?: string[];
  description: string;
}

export const HITAISHI_STT_MODELS: HitaishiSttModelSpec[] = [
  {
    id: 'moonshine-tiny',
    name: 'Moonshine Tiny ONNX',
    repoId: 'onnx-community/moonshine-tiny-ONNX',
    params: '27M',
    approxSizeMB: 50,
    dtype: 'q8',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'Ultra-compact 27M WebGPU/WASM speech recognition (~5x faster than Whisper on short turns).',
  },
  {
    id: 'whisper-tiny-multilingual',
    name: 'Whisper Tiny Multilingual ONNX',
    repoId: 'onnx-community/whisper-tiny',
    params: '39M',
    approxSizeMB: 41,
    dtype: 'q8',
    languages: [
      'english',
      'hindi',
      'hinglish',
      'telugu',
      'tamil',
      'kannada',
      'malayalam',
      'bengali',
      'marathi',
      'gujarati',
      'punjabi',
      'spanish',
      'french',
      'german',
      'arabic',
      'japanese',
    ],
    supportsIndic: true,
    browserExecutable: true,
    description: 'Smallest quantized 99-language STT supporting Hindi, Telugu, Tamil, Kannada & Indic languages.',
  },
  {
    id: 'whisper-tiny-en',
    name: 'Whisper Tiny English ONNX',
    repoId: 'onnx-community/whisper-tiny.en',
    params: '39M',
    approxSizeMB: 41,
    dtype: 'q8',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'Compact English-only Whisper quantized model for reliable noisy mic capture.',
  },
  {
    id: 'moonshine-base',
    name: 'Moonshine Base ONNX',
    repoId: 'onnx-community/moonshine-base-ONNX',
    params: '61M',
    approxSizeMB: 65,
    dtype: 'q8',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'Higher-accuracy 61M variable-window Moonshine ONNX model.',
  },
];

export const HITAISHI_TTS_MODELS: HitaishiTtsModelSpec[] = [
  {
    id: 'kokoro-82m',
    name: 'Kokoro-82M v1.0 ONNX',
    repoId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    engine: 'kokoro',
    params: '82M',
    approxSizeMB: 92,
    dtype: 'q8',
    languages: ['english', 'hindi', 'hinglish', 'japanese', 'spanish', 'french'],
    supportsIndic: true,
    browserExecutable: true,
    voices: ['af_heart', 'af_bella', 'af_sky', 'bf_emma', 'am_adam', 'am_michael', 'bm_george', 'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi'],
    description: 'Natural WebGPU/WASM neural voice synthesis for English and Hindi.',
  },
  {
    id: 'mms-tts-hin',
    name: 'MMS-TTS Hindi ONNX',
    repoId: 'Xenova/mms-tts-hin',
    engine: 'vits-onnx',
    params: '36M',
    approxSizeMB: 30,
    dtype: 'fp32',
    languages: ['hindi', 'hinglish', 'marathi'],
    supportsIndic: true,
    browserExecutable: true,
    description: 'Lightweight VITS ONNX Hindi & Devanagari speech synthesizer.',
  },
  {
    id: 'mms-tts-tel',
    name: 'MMS-TTS Telugu q8 ONNX',
    repoId: 'bernettorlando/mms-tts-tel-ONNX-q8',
    engine: 'vits-onnx',
    params: '36M',
    approxSizeMB: 28,
    dtype: 'q8',
    languages: ['telugu'],
    supportsIndic: true,
    browserExecutable: true,
    description: 'Quantized int8 VITS Telugu ONNX synthesizer (~28 MB).',
  },
  {
    id: 'mms-tts-tam',
    name: 'MMS-TTS Tamil ONNX',
    repoId: 'AshmithaRaja/mms-tts-tam-onnx',
    engine: 'vits-onnx',
    params: '36M',
    approxSizeMB: 30,
    dtype: 'fp32',
    languages: ['tamil'],
    supportsIndic: true,
    browserExecutable: true,
    description: 'VITS Tamil ONNX browser & server speech model.',
  },
  {
    id: 'mms-tts-kan',
    name: 'MMS-TTS Kannada ONNX',
    repoId: 'onnx-community/mms-tts-kan-ONNX',
    engine: 'vits-onnx',
    params: '36M',
    approxSizeMB: 30,
    dtype: 'fp32',
    languages: ['kannada'],
    supportsIndic: true,
    browserExecutable: true,
    description: 'Official ONNX-community Kannada VITS neural TTS.',
  },
  {
    id: 'mms-tts-eng',
    name: 'MMS-TTS English ONNX',
    repoId: 'Xenova/mms-tts-eng',
    engine: 'vits-onnx',
    params: '36M',
    approxSizeMB: 30,
    dtype: 'fp32',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'Ultra-fast small English VITS ONNX fallback.',
  },
  {
    id: 'kitten-tts-nano',
    name: 'KittenTTS Nano 0.1 ONNX',
    repoId: 'onnx-community/kitten-tts-nano-0.1-ONNX',
    engine: 'kittentts-onnx',
    params: '15M',
    approxSizeMB: 24,
    dtype: 'q8',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'Sub-25 MB ultra-compact English expressive TTS.',
  },
  {
    id: 'supertonic-tts-2',
    name: 'Supertonic TTS 2 ONNX',
    repoId: 'onnx-community/Supertonic-TTS-2-ONNX',
    engine: 'supertonic-onnx',
    params: '66M',
    approxSizeMB: 66,
    dtype: 'q8',
    languages: ['english'],
    supportsIndic: false,
    browserExecutable: true,
    description: 'High-speed 44.1 kHz browser-ready ONNX speech model.',
  },
];

export function selectBestSttModelForLanguage(language = 'english'): HitaishiSttModelSpec {
  const lang = language.trim().toLowerCase();
  if (lang === 'english' || lang === 'en' || !lang) {
    return HITAISHI_STT_MODELS[0]; // moonshine-tiny (27M)
  }
  return HITAISHI_STT_MODELS[1]; // whisper-tiny-multilingual (39M, Indic + 99 langs)
}

export function selectBestTtsModelForLanguage(
  language = 'english',
  requestedModelId?: HitaishiTtsModelId | string
): HitaishiTtsModelSpec {
  if (requestedModelId) {
    const found = HITAISHI_TTS_MODELS.find(
      (m) => m.id === requestedModelId || m.repoId === requestedModelId
    );
    if (found) return found;
  }

  const lang = language.trim().toLowerCase();
  if (lang === 'telugu') return HITAISHI_TTS_MODELS.find((m) => m.id === 'mms-tts-tel')!;
  if (lang === 'tamil') return HITAISHI_TTS_MODELS.find((m) => m.id === 'mms-tts-tam')!;
  if (lang === 'kannada') return HITAISHI_TTS_MODELS.find((m) => m.id === 'mms-tts-kan')!;
  if (lang === 'hindi') return HITAISHI_TTS_MODELS.find((m) => m.id === 'mms-tts-hin')!;
  return HITAISHI_TTS_MODELS[0]; // kokoro-82m
}

export function pickKokoroVoiceId(
  language = 'english',
  gender: 'female' | 'male' = 'female',
  explicitVoiceId?: string
): string {
  if (explicitVoiceId && explicitVoiceId.trim()) return explicitVoiceId.trim();
  const lang = language.trim().toLowerCase();
  if (lang === 'hindi' || lang === 'hinglish') {
    return gender === 'male' ? 'hm_omega' : 'hf_alpha';
  }
  return gender === 'male' ? 'am_michael' : 'af_heart';
}
