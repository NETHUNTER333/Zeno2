import {
  HITAISHI_STT_MODELS,
  HITAISHI_TTS_MODELS,
  selectBestSttModelForLanguage,
  selectBestTtsModelForLanguage,
  type HitaishiSttModelId,
  type HitaishiTtsModelId,
} from '../shared/hitaishiVoiceModels';

export function getHitaishiVoiceRuntimeConfig() {
  const baseUrl = String(process.env.HITAISHI_VOICE_RUNTIME_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.HITAISHI_VOICE_RUNTIME_KEY || '').trim();
  return {
    baseUrl,
    apiKey,
    configured: Boolean(baseUrl),
  };
}

function buildRuntimeHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export function getHitaishiVoiceModelsCatalog() {
  const { configured, baseUrl } = getHitaishiVoiceRuntimeConfig();
  return {
    ok: true,
    rateLimitRemoved: true,
    runtimeMode: configured ? 'external' : 'browser-or-unconfigured',
    runtimeConfigured: configured,
    runtimeEndpoint: configured ? baseUrl : null,
    recommendedBrowserStt: HITAISHI_STT_MODELS[0],
    recommendedIndicStt: HITAISHI_STT_MODELS[1],
    recommendedEnglishTts: HITAISHI_TTS_MODELS[0],
    sttModels: HITAISHI_STT_MODELS,
    ttsModels: HITAISHI_TTS_MODELS,
    supportedIndicLanguages: [
      { id: 'hindi', label: 'Hindi (हिन्दी)', recommendedTts: 'mms-tts-hin', fallbackTts: 'kokoro-82m', stt: 'whisper-tiny-multilingual' },
      { id: 'telugu', label: 'Telugu (తెలుగు)', recommendedTts: 'mms-tts-tel', stt: 'whisper-tiny-multilingual' },
      { id: 'tamil', label: 'Tamil (தமிழ்)', recommendedTts: 'mms-tts-tam', stt: 'whisper-tiny-multilingual' },
      { id: 'kannada', label: 'Kannada (ಕನ್ನಡ)', recommendedTts: 'mms-tts-kan', stt: 'whisper-tiny-multilingual' },
      { id: 'hinglish', label: 'Hinglish', recommendedTts: 'kokoro-82m', stt: 'whisper-tiny-multilingual' },
    ],
  };
}

export async function transcribeHitaishiAudio(
  audioInput: Buffer | Float32Array,
  options: { language?: string; modelId?: HitaishiSttModelId | string } = {}
): Promise<{ text: string; modelUsed: string; repoId: string; durationSec: number }> {
  const { baseUrl, apiKey, configured } = getHitaishiVoiceRuntimeConfig();
  const language = String(options.language || 'english').toLowerCase().trim();
  const spec = options.modelId
    ? HITAISHI_STT_MODELS.find((m) => m.id === options.modelId || m.repoId === options.modelId) ||
      selectBestSttModelForLanguage(language)
    : selectBestSttModelForLanguage(language);

  if (!configured) {
    throw new Error(
      'External voice runtime is not configured. Deploy /voice-runtime and set HITAISHI_VOICE_RUNTIME_URL (or use Browser ONNX mode in Voice settings).'
    );
  }

  const audioBuffer =
    audioInput instanceof Buffer
      ? audioInput
      : Buffer.from(audioInput.buffer, audioInput.byteOffset, audioInput.byteLength);

  const response = await fetch(`${baseUrl}/v1/stt`, {
    method: 'POST',
    headers: buildRuntimeHeaders(apiKey),
    body: JSON.stringify({
      audioBase64: audioBuffer.toString('base64'),
      language,
      modelId: spec.id,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Voice runtime STT error (${response.status}): ${errText.slice(0, 240)}`);
  }

  const data: any = await response.json();
  return {
    text: String(data?.text || '').trim(),
    modelUsed: String(data?.modelUsed || spec.id),
    repoId: String(data?.repoId || spec.repoId),
    durationSec: Number(data?.durationSec || 0),
  };
}

export async function synthesizeHitaishiSpeech(options: {
  text: string;
  language?: string;
  gender?: 'female' | 'male';
  modelId?: HitaishiTtsModelId | string;
  voiceId?: string;
  speed?: number;
}): Promise<{ wavBuffer: Buffer; modelUsed: string; repoId: string; voiceId?: string; sampleRate: number }> {
  const { baseUrl, apiKey, configured } = getHitaishiVoiceRuntimeConfig();
  const language = String(options.language || 'english').toLowerCase().trim();
  const gender: 'female' | 'male' = options.gender === 'male' ? 'male' : 'female';
  const spec = selectBestTtsModelForLanguage(language, options.modelId);

  if (!configured) {
    throw new Error(
      'External voice runtime is not configured. Deploy /voice-runtime and set HITAISHI_VOICE_RUNTIME_URL (or use Browser ONNX mode in Voice settings).'
    );
  }

  const response = await fetch(`${baseUrl}/v1/tts`, {
    method: 'POST',
    headers: buildRuntimeHeaders(apiKey),
    body: JSON.stringify({
      text: options.text,
      language,
      gender,
      modelId: spec.id,
      voiceId: options.voiceId,
      speed: Number(options.speed) || 1.0,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Voice runtime TTS error (${response.status}): ${errText.slice(0, 240)}`);
  }

  const wavBuffer = Buffer.from(await response.arrayBuffer());
  if (wavBuffer.length < 100) {
    throw new Error('Voice runtime returned empty audio');
  }

  return {
    wavBuffer,
    modelUsed: response.headers.get('x-voice-model') || spec.id,
    repoId: response.headers.get('x-voice-repo') || spec.repoId,
    voiceId: response.headers.get('x-voice-id') || options.voiceId,
    sampleRate: spec.engine === 'kokoro' ? 24000 : 16000,
  };
}
