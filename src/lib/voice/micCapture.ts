export interface MicCapture {
  stream: MediaStream;
  stop: () => void;
}

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 640; // 40 ms at 16 kHz, matching TinyASR's streaming cadence

const WORKLET_PROCESSOR = `
class ZenoVoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.offset = 0;
    this.previousRaw = 0;
    this.previousFiltered = 0;
    this.output = [];
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    const ratio = this.ratio;
    const length = channel.length;
    const filtered = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const before = i > 0 ? channel[i - 1] : this.previousRaw;
      const current = channel[i];
      const after = i + 1 < length ? channel[i + 1] : channel[i];
      filtered[i] = ratio >= 2 ? (before + current + after) / 3 : current;
    }
    let position = this.offset;
    while (position < length - 1) {
      const index = Math.floor(position);
      const fraction = position - index;
      const previous = index < 0 ? this.previousFiltered : filtered[index];
      this.output.push(previous + (filtered[index + 1] - previous) * fraction);
      position += ratio;
    }
    this.offset = position - length;
    this.previousRaw = channel[length - 1];
    this.previousFiltered = filtered[length - 1];
    if (this.output.length >= ${CHUNK_SAMPLES}) {
      const chunk = Float32Array.from(this.output);
      this.output = [];
      this.port.postMessage(chunk, [chunk.buffer]);
    }
    return true;
  }
}
registerProcessor('zeno-voice-16k', ZenoVoiceProcessor);
`;

function describeMicError(error: unknown): Error {
  const name = (error as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return new Error(
      'Microphone access is blocked. Allow microphone access in your browser settings and try again.'
    );
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new Error('No microphone was found on this device.');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return new Error(
      'The microphone is busy or unavailable. Close other apps using it and try again.'
    );
  }
  if (error instanceof Error && error.message) {
    return new Error(error.message);
  }
  return new Error('The microphone could not be started. Please try again.');
}

function createResampler(sampleRate: number, emit: (chunk: Float32Array) => void) {
  const ratio = sampleRate / TARGET_SAMPLE_RATE;
  let offset = 0;
  let previousRaw = 0;
  let previousFiltered = 0;
  const output: number[] = [];

  return (input: Float32Array) => {
    const length = input.length;
    if (!length) return;
    const filtered = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const before = i > 0 ? input[i - 1] : previousRaw;
      const current = input[i];
      const after = i + 1 < length ? input[i + 1] : input[i];
      filtered[i] = ratio >= 2 ? (before + current + after) / 3 : current;
    }
    let position = offset;
    while (position < length - 1) {
      const index = Math.floor(position);
      const fraction = position - index;
      const previous = index < 0 ? previousFiltered : filtered[index];
      output.push(previous + (filtered[index + 1] - previous) * fraction);
      position += ratio;
    }
    offset = position - length;
    previousRaw = input[length - 1];
    previousFiltered = filtered[length - 1];
    while (output.length >= CHUNK_SAMPLES) {
      const chunk = Float32Array.from(output.splice(0, CHUNK_SAMPLES));
      emit(chunk);
    }
  };
}

export async function startMicCapture(onChunk: (pcm: Float32Array) => void): Promise<MicCapture> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available in this browser.');
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
  } catch (firstError) {
    const name = (firstError as { name?: string } | null)?.name || '';
    if (
      name === 'NotAllowedError' ||
      name === 'PermissionDeniedError' ||
      name === 'SecurityError' ||
      name === 'NotFoundError' ||
      name === 'DevicesNotFoundError'
    ) {
      throw describeMicError(firstError);
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (secondError) {
      throw describeMicError(secondError);
    }
  }

  const AudioContextCtor =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioContextCtor) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Audio capture is not supported in this browser.');
  }

  let ctx: AudioContext;
  try {
    ctx = new AudioContextCtor();
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Audio capture could not be started in this browser.');
  }

  let stopped = false;
  let disconnect: () => void = () => {};

  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      disconnect();
    } catch {}
    try {
      stream.getTracks().forEach((track) => track.stop());
    } catch {}
    try {
      void ctx.close().catch(() => {});
    } catch {}
  };

  try {
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {}
    }

    const source = ctx.createMediaStreamSource(stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    mute.connect(ctx.destination);

    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        const blob = new Blob([WORKLET_PROCESSOR], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        const node = new AudioWorkletNode(ctx, 'zeno-voice-16k', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          channelCountMode: 'explicit',
        });
        node.port.onmessage = (event: MessageEvent) => {
          if (stopped) return;
          const data = event.data;
          if (data instanceof Float32Array && data.length > 0) {
            onChunk(data);
          }
        };
        source.connect(node);
        node.connect(mute);
        disconnect = () => {
          try {
            node.port.onmessage = null;
          } catch {}
          try {
            source.disconnect();
          } catch {}
          try {
            node.disconnect();
          } catch {}
          try {
            mute.disconnect();
          } catch {}
        };
        return { stream, stop };
      } catch (workletError) {
        console.warn('[voice] AudioWorklet unavailable; falling back to ScriptProcessor.', workletError);
      }
    }

    const createScriptProcessor = (
      ctx as AudioContext & {
        createScriptProcessor?: (
          bufferSize: number,
          inputChannels: number,
          outputChannels: number
        ) => ScriptProcessorNode;
      }
    ).createScriptProcessor;
    if (typeof createScriptProcessor !== 'function') {
      throw new Error('Voice input is not supported in this browser.');
    }

    const processor = createScriptProcessor.call(ctx, 4096, 1, 1);
    const resample = createResampler(ctx.sampleRate, (chunk) => {
      if (!stopped) onChunk(chunk);
    });
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (stopped) return;
      const input = event.inputBuffer.getChannelData(0);
      if (input && input.length) resample(input);
    };
    source.connect(processor);
    processor.connect(mute);
    disconnect = () => {
      try {
        processor.onaudioprocess = null;
      } catch {}
      try {
        source.disconnect();
      } catch {}
      try {
        processor.disconnect();
      } catch {}
      try {
        mute.disconnect();
      } catch {}
    };
    return { stream, stop };
  } catch (error) {
    stop();
    throw error instanceof Error ? error : describeMicError(error);
  }
}
