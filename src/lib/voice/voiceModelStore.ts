import { useSyncExternalStore } from 'react';
import {
  TINYASR_PACKS,
  getTinyAsrPack,
  getVoiceLanguage,
  type TinyAsrPack,
  type TinyAsrPackId,
} from './indicVoiceCatalog';

export type VoicePackStatus = 'checking' | 'idle' | 'downloading' | 'ready' | 'error';

export interface VoicePackState {
  status: VoicePackStatus;
  progress: number;
  loadedBytes: number;
  totalBytes: number;
  error: string | null;
}

export interface VoiceModelStoreState {
  selectedLanguageCode: string | null;
  packs: Record<string, VoicePackState>;
}

const SELECTED_LANGUAGE_KEY = 'kinich_voice_language_v1';
const MODEL_CACHE_NAME = 'zeno-tinyasr-models-v1';
const MODEL_CACHE_PATH = '/__zeno_tinyasr_models__';

const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<void>>();
const controllers = new Map<string, AbortController>();
const memoryPackBuffers = new Map<string, ArrayBuffer>();

function readStoredLanguage(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SELECTED_LANGUAGE_KEY);
    return getVoiceLanguage(raw) ? raw : null;
  } catch {
    return null;
  }
}

function makeInitialState(): VoiceModelStoreState {
  const packs: Record<string, VoicePackState> = {};
  for (const pack of TINYASR_PACKS) {
    packs[pack.id] = {
      status: 'checking',
      progress: 0,
      loadedBytes: 0,
      totalBytes: pack.sizeBytes,
      error: null,
    };
  }
  return { selectedLanguageCode: readStoredLanguage(), packs };
}

let state: VoiceModelStoreState = makeInitialState();

function emit(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {}
  }
}

function updatePack(
  packId: string,
  patch: Partial<VoicePackState> | ((previous: VoicePackState) => VoicePackState)
): void {
  const previous = state.packs[packId];
  if (!previous) return;
  const next = typeof patch === 'function' ? patch(previous) : { ...previous, ...patch };
  if (next === previous) return;
  state = {
    ...state,
    packs: {
      ...state.packs,
      [packId]: next,
    },
  };
  emit();
}

export function subscribeVoiceModels(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVoiceModelSnapshot(): VoiceModelStoreState {
  return state;
}

function cacheStorageAvailable(): boolean {
  try {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
  } catch {
    return false;
  }
}

function cacheRequestUrl(packId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://kinich.app';
  return `${origin}${MODEL_CACHE_PATH}/${packId}.tzf`;
}

async function readCacheStorageBuffer(packId: string): Promise<ArrayBuffer | null> {
  if (!cacheStorageAvailable()) return null;
  try {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const response = await cache.match(cacheRequestUrl(packId));
    if (!response) return null;
    const buffer = await response.arrayBuffer();
    return buffer.byteLength > 1024 * 1024 ? buffer : null;
  } catch {
    return null;
  }
}

async function refreshVoiceModelCache(): Promise<void> {
  if (typeof window === 'undefined') return;
  for (const pack of TINYASR_PACKS) {
    const current = state.packs[pack.id];
    if (!current || current.status === 'downloading' || inflight.has(pack.id)) continue;
    const cached =
      memoryPackBuffers.has(pack.id) || (await readCacheStorageBuffer(pack.id)) !== null;
    if (state.packs[pack.id]?.status === 'downloading' || inflight.has(pack.id)) continue;
    if (cached) {
      if (state.packs[pack.id]?.status !== 'ready') {
        updatePack(pack.id, {
          status: 'ready',
          progress: 1,
          loadedBytes: pack.sizeBytes,
          totalBytes: pack.sizeBytes,
          error: null,
        });
      }
    } else if (current.status === 'checking' || current.status === 'ready') {
      updatePack(pack.id, {
        status: 'idle',
        progress: 0,
        loadedBytes: 0,
        totalBytes: pack.sizeBytes,
        error: current.error,
      });
    }
  }
}

export function refreshVoiceModelCacheStatus(): void {
  void refreshVoiceModelCache();
}

if (typeof window !== 'undefined') {
  void refreshVoiceModelCache();
}

function createAbortError(): Error {
  const error = new Error('Voice model download was cancelled.');
  error.name = 'AbortError';
  return error;
}

function friendlyDownloadError(error: unknown): string {
  const raw = error instanceof Error ? error.message : '';
  if (
    raw === 'Failed to fetch' ||
    raw.includes('NetworkError') ||
    raw.includes('Load failed') ||
    raw.includes('network error')
  ) {
    return "Couldn't reach the voice model server. Check your connection and try again.";
  }
  return raw || 'Could not download the voice model. Please try again.';
}

function startDownload(pack: TinyAsrPack): Promise<void> {
  const existing = inflight.get(pack.id);
  if (existing) return existing;

  const controller = new AbortController();
  controllers.set(pack.id, controller);

  const promise = new Promise<void>((resolve, reject) => {
    void (async () => {
      const knownTotal = pack.sizeBytes;
      updatePack(pack.id, {
        status: 'downloading',
        progress: 0,
        loadedBytes: 0,
        totalBytes: knownTotal,
        error: null,
      });

      try {
        const response = await fetch(pack.url, {
          mode: 'cors',
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Model download failed (HTTP ${response.status}).`);
        }

        const headerTotal = Number(response.headers.get('content-length')) || 0;
        const totalBytes = headerTotal > 0 ? headerTotal : knownTotal;
        if (totalBytes !== knownTotal) {
          updatePack(pack.id, (previous) => ({ ...previous, totalBytes }));
        }

        let compressed: Uint8Array;
        const reader = response.body?.getReader();
        if (reader) {
          const chunks: Uint8Array[] = [];
          let loaded = 0;
          let lastPct = -1;
          let lastEmit = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (controller.signal.aborted) {
              try {
                await reader.cancel();
              } catch {}
              throw createAbortError();
            }
            if (!value || value.byteLength === 0) continue;
            chunks.push(value);
            loaded += value.byteLength;
            const progress = Math.min(1, loaded / totalBytes);
            const pct = Math.min(99, Math.floor(progress * 100));
            const now = Date.now();
            if (pct !== lastPct && (pct === 0 || pct >= 99 || now - lastEmit > 80)) {
              lastPct = pct;
              lastEmit = now;
              updatePack(pack.id, { progress, loadedBytes: loaded, totalBytes });
            }
          }
          const merged = new Uint8Array(loaded);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
          }
          compressed = merged;
          updatePack(pack.id, { progress: 0.99, loadedBytes: totalBytes, totalBytes });
        } else {
          compressed = new Uint8Array(await response.arrayBuffer());
        }

        if (controller.signal.aborted) throw createAbortError();

        let decompressed: ArrayBuffer;
        if (
          compressed.byteLength > 2 &&
          compressed[0] === 0x1f &&
          compressed[1] === 0x8b
        ) {
          if (typeof DecompressionStream === 'undefined') {
            throw new Error(
              'This browser cannot unpack the voice model. Please update your browser and try again.'
            );
          }
          try {
            const compressedBuffer = compressed.buffer.slice(
              compressed.byteOffset,
              compressed.byteOffset + compressed.byteLength
            ) as ArrayBuffer;
            const stream = new Blob([compressedBuffer])
              .stream()
              .pipeThrough(new DecompressionStream('gzip'));
            decompressed = await new Response(stream).arrayBuffer();
          } catch {
            throw new Error('The downloaded voice model was incomplete. Please try again.');
          }
        } else {
          decompressed = compressed.buffer.slice(
            compressed.byteOffset,
            compressed.byteOffset + compressed.byteLength
          ) as ArrayBuffer;
        }

        const header = new Uint8Array(decompressed, 0, Math.min(3, decompressed.byteLength));
        if (
          header.length < 3 ||
          header[0] !== 0x54 ||
          header[1] !== 0x5a ||
          header[2] !== 0x46
        ) {
          throw new Error('The downloaded voice model was incomplete. Please try again.');
        }

        if (controller.signal.aborted) throw createAbortError();

        let stored = false;
        if (cacheStorageAvailable()) {
          try {
            const cache = await caches.open(MODEL_CACHE_NAME);
            await cache.put(
              cacheRequestUrl(pack.id),
              new Response(decompressed, {
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'X-Voice-Pack': pack.id,
                },
              })
            );
            stored = true;
            try {
              const persist = navigator.storage?.persist?.();
              if (persist) void persist.catch(() => {});
            } catch {}
          } catch {
            stored = false;
          }
        }
        if (!stored) {
          memoryPackBuffers.set(pack.id, decompressed);
        }

        updatePack(pack.id, {
          status: 'ready',
          progress: 1,
          loadedBytes: totalBytes,
          totalBytes,
          error: null,
        });
        resolve();
      } catch (error) {
        if (controller.signal.aborted || (error as { name?: string })?.name === 'AbortError') {
          if (state.packs[pack.id]?.status === 'downloading') {
            updatePack(pack.id, {
              status: 'idle',
              progress: 0,
              loadedBytes: 0,
              totalBytes: knownTotal,
              error: null,
            });
          }
          reject(new Error('Voice model download was cancelled.'));
          return;
        }
        const message = friendlyDownloadError(error);
        updatePack(pack.id, (previous) => ({
          ...previous,
          status: 'error',
          progress: 0,
          loadedBytes: 0,
          error: message,
        }));
        reject(new Error(message));
      } finally {
        if (controllers.get(pack.id) === controller) controllers.delete(pack.id);
        if (inflight.get(pack.id) === promise) inflight.delete(pack.id);
      }
    })();
  });

  inflight.set(pack.id, promise);
  return promise;
}

export async function ensureVoicePackReady(packId: TinyAsrPackId): Promise<void> {
  const pack = getTinyAsrPack(packId);
  if (!pack) throw new Error('Unknown voice model.');

  const existing = inflight.get(pack.id);
  if (existing) return existing;

  const cached =
    memoryPackBuffers.has(pack.id) || (await readCacheStorageBuffer(pack.id)) !== null;
  if (cached) {
    const current = state.packs[pack.id];
    if (current && (current.status !== 'ready' || current.progress < 1)) {
      updatePack(pack.id, {
        status: 'ready',
        progress: 1,
        loadedBytes: current.totalBytes || pack.sizeBytes,
        totalBytes: current.totalBytes || pack.sizeBytes,
        error: null,
      });
    }
    return;
  }

  return startDownload(pack);
}

export function selectVoiceLanguage(
  code: string,
  options: { download?: boolean } = {}
): void {
  const language = getVoiceLanguage(code);
  if (!language) return;
  const packId = language.packId;

  state = { ...state, selectedLanguageCode: language.code };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SELECTED_LANGUAGE_KEY, language.code);
    }
  } catch {}
  emit();

  if (options.download === false) return;

  for (const [otherPackId, controller] of controllers) {
    if (otherPackId !== packId && state.packs[otherPackId]?.status === 'downloading') {
      controller.abort();
    }
  }
  void ensureVoicePackReady(packId).catch(() => {});
}

export function retryVoicePack(packId: TinyAsrPackId): void {
  const pack = getTinyAsrPack(packId);
  if (!pack) return;
  void ensureVoicePackReady(pack.id).catch(() => {});
}

export function clearVoiceLanguage(): void {
  if (state.selectedLanguageCode === null) return;
  state = { ...state, selectedLanguageCode: null };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SELECTED_LANGUAGE_KEY);
    }
  } catch {}
  emit();
}

export function dismissVoicePackError(packId: string): void {
  const current = state.packs[packId];
  if (!current || current.status !== 'error') return;
  updatePack(packId, { status: 'idle', error: null });
}

/**
 * Returns a fresh ArrayBuffer that is safe to transfer to the TinyASR worker.
 * Cached decompressed packs are read from Cache Storage; non-persistent
 * fallbacks are copied from memory so the in-memory copy is never detached.
 */
export async function getVoicePackArrayBuffer(packId: TinyAsrPackId): Promise<ArrayBuffer> {
  const pack = getTinyAsrPack(packId);
  if (!pack) throw new Error('Unknown voice model.');

  const memory = memoryPackBuffers.get(pack.id);
  if (memory) return memory.slice(0);

  let cached = await readCacheStorageBuffer(pack.id);
  if (cached) return cached;

  await ensureVoicePackReady(pack.id);

  const downloadedMemory = memoryPackBuffers.get(pack.id);
  if (downloadedMemory) return downloadedMemory.slice(0);

  cached = await readCacheStorageBuffer(pack.id);
  if (cached) return cached;
  throw new Error('Voice model is not available on this device yet.');
}

export function useVoiceLanguage() {
  const snapshot = useSyncExternalStore(
    subscribeVoiceModels,
    getVoiceModelSnapshot,
    getVoiceModelSnapshot
  );
  const selectedLanguage = getVoiceLanguage(snapshot.selectedLanguageCode);
  const selectedPack = selectedLanguage ? getTinyAsrPack(selectedLanguage.packId) : null;
  const selectedPackState = selectedPack ? snapshot.packs[selectedPack.id] : null;
  return {
    ...snapshot,
    selectedLanguage,
    selectedPack,
    selectedPackState,
  };
}
