/**
 * TinyASR WebAssembly recognition worker.
 *
 * Runs the INT4 Zipformer language pack entirely off the main thread. The main
 * thread sends the decompressed `.tzf` bytes once per pack, 16 kHz mono Float32
 * PCM in 40 ms chunks, and receives JSON word events from tinyasr's streaming
 * session. No audio leaves the browser.
 */

interface TinyAsrExports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(bytes: number): number;
  tinyasr_dealloc(pointer: number, bytes: number): void;
  tinyasr_load(
    asrPointer: number,
    asrLength: number,
    vadPointer: number,
    vadLength: number,
    errorPointer: number,
    errorLength: number
  ): number;
  tinyasr_free(models: number): void;
  tinyasr_set_para(
    models: number,
    paraPointer: number,
    paraLength: number,
    errorPointer: number,
    errorLength: number
  ): number;
  tinyasr_clock(): number;
  tinyasr_session_new(
    models: number,
    language: number,
    clock: number,
    beam: number,
    lowCpu: number,
    errorPointer: number,
    errorLength: number
  ): number;
  tinyasr_session_push(session: number, pcmPointer: number, samples: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
}

type WorkerScope = {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
};

const workerScope = self as unknown as WorkerScope;

let ex: TinyAsrExports | null = null;
let initPromise: Promise<void> | null = null;
let vadBytes: Uint8Array | null = null;
let paraBytes: Uint8Array | null = null;
const loadedModels = new Map<string, number>();
let sessionPointer = 0;

const textDecoder = new TextDecoder();

function memoryView(): Uint8Array {
  if (!ex) throw new Error('Voice engine is not initialized.');
  return new Uint8Array(ex.memory.buffer);
}

function readCString(pointer: number): string {
  if (!pointer) return '';
  const view = memoryView();
  let end = pointer;
  while (end < view.length && view[end] !== 0) end += 1;
  return textDecoder.decode(view.subarray(pointer, end));
}

function writeBytes(bytes: Uint8Array): [pointer: number, length: number] {
  if (!ex) throw new Error('Voice engine is not initialized.');
  const pointer = ex.tinyasr_alloc(bytes.byteLength);
  if (!pointer) throw new Error('Not enough memory to load the voice model.');
  memoryView().set(bytes, pointer);
  return [pointer, bytes.byteLength];
}

function freeBytes(allocated: [pointer: number, length: number]): void {
  if (!ex) return;
  try {
    ex.tinyasr_dealloc(allocated[0], allocated[1]);
  } catch {}
}

function writeCString(value: string): [pointer: number, length: number] {
  const encoded = new TextEncoder().encode(`${value}\0`);
  return writeBytes(encoded);
}

function withPcm(pcm: Float32Array, callback: (pointer: number) => unknown): unknown {
  if (!ex) throw new Error('Voice engine is not initialized.');
  const pointer = ex.tinyasr_alloc(pcm.length * 4);
  if (!pointer) throw new Error('Not enough memory for audio.');
  new Float32Array(ex.memory.buffer, pointer, pcm.length).set(pcm);
  try {
    return callback(pointer);
  } finally {
    ex.tinyasr_dealloc(pointer, pcm.length * 4);
  }
}

function parseEvents(raw: string | null | undefined): unknown[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function postEvents(raw: string | null | undefined): void {
  const events = parseEvents(raw);
  if (events.length > 0) {
    workerScope.postMessage({ type: 'events', events });
  }
}

function freeSession(): void {
  if (ex && sessionPointer) {
    try {
      ex.tinyasr_session_free(sessionPointer);
    } catch {}
    sessionPointer = 0;
  }
}

function freeAllModels(): void {
  freeSession();
  if (!ex) {
    loadedModels.clear();
    return;
  }
  for (const pointer of loadedModels.values()) {
    try {
      ex.tinyasr_free(pointer);
    } catch {}
  }
  loadedModels.clear();
}

async function resolveWasmBytes(): Promise<ArrayBuffer> {
  const candidates = ['/tinyasr/tinyasr-relaxed.wasm', '/tinyasr/tinyasr.wasm'];
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate);
      if (!response.ok) continue;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > 0 && WebAssembly.validate(bytes)) {
        return bytes;
      }
    } catch {}
  }
  throw new Error('The on-device voice engine could not be loaded.');
}

async function fetchOptionalBytes(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function initEngine(): Promise<void> {
  if (ex) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const [wasmBytes, vad, para] = await Promise.all([
      resolveWasmBytes(),
      fetchOptionalBytes('/tinyasr/silero_vad.onnx'),
      fetchOptionalBytes('/tinyasr/tinypar.tpar'),
    ]);
    if (!vad || vad.byteLength < 1024) {
      throw new Error('The voice activity detector could not be loaded.');
    }

    const module = await WebAssembly.compile(wasmBytes);
    const instance = await WebAssembly.instantiate(module, {
      env: {
        now: () => performance.now() / 1000,
      },
    });
    ex = instance.exports as unknown as TinyAsrExports;
    vadBytes = vad;
    paraBytes = para && para.byteLength > 0 ? para : null;
  })();

  try {
    await initPromise;
  } catch (error) {
    initPromise = null;
    throw error;
  }
}

function loadModel(file: string, buffer: ArrayBuffer): void {
  if (!ex || !vadBytes) throw new Error('Voice engine is not initialized.');
  if (loadedModels.has(file)) return;

  freeAllModels();

  const asr = writeBytes(new Uint8Array(buffer));
  const vad = writeBytes(vadBytes);
  const errorPointer = ex.tinyasr_alloc(512);
  if (!errorPointer) {
    freeBytes(asr);
    freeBytes(vad);
    throw new Error('Not enough memory to load the voice model.');
  }
  memoryView()[errorPointer] = 0;

  let models = 0;
  try {
    models = ex.tinyasr_load(
      asr[0],
      asr[1],
      vad[0],
      vad[1],
      errorPointer,
      512
    );
    if (!models) {
      const reason = readCString(errorPointer);
      throw new Error(reason || 'Could not load the voice model.');
    }
  } finally {
    freeBytes(asr);
    freeBytes(vad);
    try {
      ex.tinyasr_dealloc(errorPointer, 512);
    } catch {}
  }

  if (paraBytes) {
    const para = writeBytes(paraBytes);
    const paraError = ex.tinyasr_alloc(256);
    if (paraError) {
      memoryView()[paraError] = 0;
      try {
        ex.tinyasr_set_para(models, para[0], para[1], paraError, 256);
      } catch {
        // Paragraph formatting is optional; recognition still works without it.
      } finally {
        try {
          ex.tinyasr_dealloc(paraError, 256);
        } catch {}
      }
    }
    freeBytes(para);
  }

  loadedModels.set(file, models);
}

function createSession(file: string, language: string): void {
  if (!ex) throw new Error('Voice engine is not initialized.');
  const models = loadedModels.get(file);
  if (!models) {
    throw new Error('The voice model is not ready yet.');
  }

  freeSession();

  const [langPointer, langLength] = writeCString(language);
  const errorPointer = ex.tinyasr_alloc(512);
  if (!errorPointer) {
    freeBytes([langPointer, langLength]);
    throw new Error('Not enough memory to start voice input.');
  }
  memoryView()[errorPointer] = 0;

  try {
    sessionPointer = ex.tinyasr_session_new(
      models,
      langPointer,
      ex.tinyasr_clock(),
      1,
      0,
      errorPointer,
      512
    );
    if (!sessionPointer) {
      const reason = readCString(errorPointer);
      throw new Error(reason || 'Could not start voice input for this language.');
    }
  } finally {
    freeBytes([langPointer, langLength]);
    try {
      ex.tinyasr_dealloc(errorPointer, 512);
    } catch {}
  }
}

function pushAudio(pcm: Float32Array): void {
  if (!ex || !sessionPointer) return;
  const raw = withPcm(pcm, (pointer) =>
    readCStringPointer(ex!.tinyasr_session_push(sessionPointer, pointer, pcm.length))
  ) as string | null;
  postEvents(raw);
}

function readCStringPointer(pointer: number): string | null {
  if (!pointer) return null;
  return readCString(pointer);
}

function finishSession(): void {
  if (!ex || !sessionPointer) return;
  try {
    const finished = ex.tinyasr_session_finish(sessionPointer);
    postEvents(readCStringPointer(finished));
  } finally {
    freeSession();
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

workerScope.onmessage = (event: MessageEvent) => {
  const message = event.data as Record<string, unknown> | null;
  if (!message || typeof message !== 'object') return;
  const id = message.id;
  const type = message.type;

  const respondError = (error: unknown) => {
    console.error('[tinyasr-worker]', error);
    if (id !== undefined) {
      workerScope.postMessage({
        type: 'error',
        id,
        error: errorMessage(error),
      });
    } else {
      workerScope.postMessage({
        type: 'error',
        error: 'Voice input stopped unexpectedly. Please try again.',
      });
    }
  };

  if (type === 'init') {
    (async () => {
      try {
        await initEngine();
        workerScope.postMessage({ type: 'ready', id });
      } catch (error) {
        respondError(error);
      }
    })();
    return;
  }

  if (type === 'load') {
    (async () => {
      try {
        await initEngine();
        const file = String(message.file || '');
        const buffer = message.buffer as ArrayBuffer;
        if (!file || !(buffer instanceof ArrayBuffer)) {
          throw new Error('Invalid voice model payload.');
        }
        loadModel(file, buffer);
        workerScope.postMessage({ type: 'loaded', id, file });
      } catch (error) {
        respondError(error);
      }
    })();
    return;
  }

  if (type === 'start') {
    try {
      const file = String(message.file || '');
      const lang = String(message.lang || '');
      if (!file || !lang) throw new Error('Missing language for voice input.');
      createSession(file, lang);
      workerScope.postMessage({ type: 'started', id, file, lang });
    } catch (error) {
      respondError(error);
    }
    return;
  }

  if (type === 'audio') {
    try {
      const pcm = message.pcm;
      if (!(pcm instanceof Float32Array)) return;
      pushAudio(pcm);
    } catch (error) {
      console.error('[tinyasr-worker] audio', error);
      freeSession();
      workerScope.postMessage({
        type: 'error',
        error: 'Voice input stopped unexpectedly. Please try again.',
      });
    }
    return;
  }

  if (type === 'stop') {
    try {
      finishSession();
      workerScope.postMessage({ type: 'stopped', id });
    } catch (error) {
      respondError(error);
    }
    return;
  }

  if (type === 'reset') {
    freeAllModels();
    workerScope.postMessage({ type: 'reset', id });
  }
};

export {};
