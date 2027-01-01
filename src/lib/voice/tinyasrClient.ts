import { getVoicePackArrayBuffer } from './voiceModelStore';
import type { TinyAsrEvent } from './tinyasrTranscript';
import type { TinyAsrPackId } from './indicVoiceCatalog';

interface PendingRequest {
  resolve: (message: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface TinyAsrClientHandlers {
  onEvents?: (events: TinyAsrEvent[]) => void;
  onError?: (message: string) => void;
}

export const TINYASR_CANCELLED = 'TINYASR_CANCELLED';

function cancelledError(): Error {
  const error = new Error('Voice input was cancelled.');
  error.name = TINYASR_CANCELLED;
  return error;
}

export function isTinyAsrCancellation(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === TINYASR_CANCELLED || error.message === TINYASR_CANCELLED)
  );
}

function friendlyEngineError(raw: unknown): string {
  const message = typeof raw === 'string' ? raw : '';
  if (message.includes(TINYASR_CANCELLED)) {
    return 'Voice input was cancelled.';
  }
  if (message.includes('Not enough memory')) {
    return "This device doesn't have enough memory to load the voice model. Close other tabs and try again.";
  }
  if (
    message.includes('voice model') ||
    message.includes('voice engine') ||
    message.includes('could not be loaded') ||
    message.includes('Could not load')
  ) {
    return 'Could not load the voice model on this device. Please try again.';
  }
  if (
    message.includes('language') ||
    message.includes('start voice input') ||
    message.includes('Missing language') ||
    message.includes('not ready')
  ) {
    return 'Could not start voice input for this language. Please try again.';
  }
  return message || 'Voice input stopped unexpectedly. Please try again.';
}

class TinyAsrWorkerClient {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private requestId = 0;
  private pending = new Map<number, PendingRequest>();
  private loadedPackId: TinyAsrPackId | null = null;
  private modelPromise: { packId: TinyAsrPackId; promise: Promise<void> } | null = null;
  private sessionToken = 0;
  private sessionActive = false;
  private handlers: TinyAsrClientHandlers = {};

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      throw new Error('Voice input is not supported in this browser.');
    }
    const worker = new Worker(new URL('../../workers/tinyasr.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent) => {
      this.handleMessage(event.data as Record<string, unknown>);
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.();
      this.failWorker(new Error('The on-device voice engine stopped unexpectedly. Please try again.'));
    };
    worker.onmessageerror = () => {
      this.failWorker(new Error('The on-device voice engine sent an unreadable message.'));
    };
    this.worker = worker;
    this.loadedPackId = null;
    return worker;
  }

  private failWorker(error: Error): void {
    const notify = this.handlers.onError;
    const pending = Array.from(this.pending.values());
    this.pending.clear();
    for (const request of pending) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    try {
      this.worker?.terminate();
    } catch {}
    this.worker = null;
    this.initPromise = null;
    this.loadedPackId = null;
    this.modelPromise = null;
    this.sessionToken += 1;
    this.sessionActive = false;
    this.handlers = {};
    notify?.(error.message);
  }

  private handleMessage(message: Record<string, unknown>): void {
    if (!message || typeof message !== 'object') return;

    if (message.type === 'events') {
      const events = Array.isArray(message.events) ? (message.events as TinyAsrEvent[]) : [];
      this.handlers.onEvents?.(events);
      return;
    }

    const id = typeof message.id === 'number' ? message.id : null;
    if (id !== null) {
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (message.type === 'error') {
        pending.reject(new Error(friendlyEngineError(message.error)));
      } else {
        pending.resolve(message);
      }
      return;
    }

    if (message.type === 'error') {
      this.sessionActive = false;
      this.handlers.onError?.(friendlyEngineError(message.error));
    }
  }

  private sendRequest<T>(
    payload: Record<string, unknown>,
    timeoutMs = 30000,
    transfer: Transferable[] = []
  ): Promise<T> {
    let worker: Worker;
    try {
      worker = this.ensureWorker();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('Voice engine unavailable.'));
    }
    const id = ++this.requestId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('The voice engine took too long to respond. Please try again.'));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (message) => resolve(message as T),
        reject,
        timer,
      });
      try {
        worker.postMessage({ ...payload, id }, transfer);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error('Could not reach the voice engine.'));
      }
    });
  }

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.sendRequest({ type: 'init' }, 30000)
        .then(() => undefined)
        .catch((error) => {
          this.initPromise = null;
          throw error;
        });
    }
    return this.initPromise;
  }

  async ensureModel(packId: TinyAsrPackId): Promise<void> {
    await this.init();
    if (this.loadedPackId === packId) return;
    if (this.modelPromise && this.modelPromise.packId === packId) {
      return this.modelPromise.promise;
    }

    // Serialize model loads so concurrent requests cannot interleave model buffers
    // inside the worker (each new model frees the previous one).
    const previous = this.modelPromise?.promise.catch(() => {});
    const promise = (async () => {
      if (previous) await previous;
      if (this.loadedPackId === packId) return;
      const buffer = await getVoicePackArrayBuffer(packId);
      await this.sendRequest({ type: 'load', file: packId, buffer }, 90000, [buffer]);
      this.loadedPackId = packId;
    })();
    const entry = { packId, promise };
    this.modelPromise = entry;
    try {
      await promise;
    } finally {
      if (this.modelPromise === entry) this.modelPromise = null;
    }
  }

  async startSession(
    packId: TinyAsrPackId,
    modelLang: string,
    handlers: TinyAsrClientHandlers
  ): Promise<void> {
    const token = ++this.sessionToken;
    this.sessionActive = false;
    this.handlers = handlers;
    await this.ensureModel(packId);
    if (token !== this.sessionToken) {
      throw cancelledError();
    }
    await this.sendRequest({ type: 'start', file: packId, lang: modelLang }, 15000);
    if (token !== this.sessionToken) {
      // A newer stop/start superseded this request. The worker has already
      // processed (or will process) the later stop in message order.
      throw cancelledError();
    }
    this.sessionActive = true;
  }

  sendAudio(pcm: Float32Array): void {
    if (!this.sessionActive || !this.worker) return;
    const copy = pcm.slice();
    try {
      this.worker.postMessage({ type: 'audio', pcm: copy }, [copy.buffer]);
    } catch {}
  }

  async stopSession(): Promise<void> {
    this.sessionToken += 1;
    this.sessionActive = false;
    if (!this.worker) return;
    try {
      await this.sendRequest({ type: 'stop' }, 15000);
    } catch {}
  }

  clearHandlers(): void {
    this.handlers = {};
  }

  isSessionActive(): boolean {
    return this.sessionActive;
  }
}

export const tinyAsrClient = new TinyAsrWorkerClient();
