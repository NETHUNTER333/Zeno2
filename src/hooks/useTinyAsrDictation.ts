import { useCallback, useEffect, useRef, useState } from 'react';
import { startMicCapture, type MicCapture } from '../lib/voice/micCapture';
import { TinyAsrTranscript, appendVoiceTranscript } from '../lib/voice/tinyasrTranscript';
import {
  isTinyAsrCancellation,
  tinyAsrClient,
} from '../lib/voice/tinyasrClient';
import { useVoiceLanguage } from '../lib/voice/voiceModelStore';

export type DictationPhase = 'idle' | 'preparing' | 'listening' | 'finishing';

export interface UseTinyAsrDictationOptions {
  getValue: () => string;
  onChange: (value: string) => void;
  onLevels?: (levels: number[]) => void;
}

export interface TinyAsrDictation {
  phase: DictationPhase;
  error: string | null;
  isActive: boolean;
  start: () => Promise<boolean>;
  stop: () => Promise<void>;
  clearError: () => void;
}

const SILENT_LEVELS = [0, 0, 0, 0, 0];
// Roughly 60 seconds of audio buffered while the model downloads/loads.
const MAX_PENDING_CHUNKS = 1500;

function levelsFromChunk(chunk: Float32Array): number[] {
  const bands = 5;
  const segment = Math.max(1, Math.floor(chunk.length / bands));
  const levels: number[] = [];
  for (let band = 0; band < bands; band += 1) {
    const start = band * segment;
    const end = band === bands - 1 ? chunk.length : start + segment;
    let sum = 0;
    for (let i = start; i < end; i += 1) {
      const sample = chunk[i] ?? 0;
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    levels.push(Math.min(1, Math.max(0.05, (rms - 0.003) * 16)));
  }
  return levels;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Voice input could not be started. Please try again.';
}

export function useTinyAsrDictation({
  getValue,
  onChange,
  onLevels,
}: UseTinyAsrDictationOptions): TinyAsrDictation {
  const { selectedLanguage } = useVoiceLanguage();
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [error, setError] = useState<string | null>(null);

  const phaseRef = useRef<DictationPhase>('idle');
  const runIdRef = useRef(0);
  const captureRef = useRef<MicCapture | null>(null);
  const transcriptRef = useRef(new TinyAsrTranscript());
  const baselineRef = useRef('');
  const pendingChunksRef = useRef<Float32Array[]>([]);
  const sessionReadyRef = useRef(false);

  const selectedRef = useRef(selectedLanguage);
  selectedRef.current = selectedLanguage;
  const getValueRef = useRef(getValue);
  getValueRef.current = getValue;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onLevelsRef = useRef(onLevels);
  onLevelsRef.current = onLevels;

  const updatePhase = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const emitTranscript = useCallback(() => {
    const transcript = transcriptRef.current.text;
    onChangeRef.current(appendVoiceTranscript(baselineRef.current, transcript));
  }, []);

  const releaseCapture = useCallback(() => {
    try {
      captureRef.current?.stop();
    } catch {}
    captureRef.current = null;
    sessionReadyRef.current = false;
    pendingChunksRef.current = [];
    onLevelsRef.current?.(SILENT_LEVELS);
  }, []);

  const failActive = useCallback(
    (runId: number, message: string) => {
      if (runIdRef.current !== runId) return;
      runIdRef.current = 0;
      releaseCapture();
      setError(message);
      updatePhase('idle');
      void tinyAsrClient.stopSession().catch(() => {});
    },
    [releaseCapture, updatePhase]
  );

  const start = useCallback(async (): Promise<boolean> => {
    const language = selectedRef.current;
    if (!language) {
      setError('Choose a voice language first.');
      return false;
    }
    if (phaseRef.current !== 'idle') return false;

    const runId = ++runIdRef.current;
    setError(null);
    transcriptRef.current.reset();
    baselineRef.current = getValueRef.current();
    sessionReadyRef.current = false;
    pendingChunksRef.current = [];
    updatePhase('preparing');

    let capture: MicCapture | null = null;
    try {
      capture = await startMicCapture((chunk) => {
        if (runIdRef.current !== runId) return;
        onLevelsRef.current?.(levelsFromChunk(chunk));
        if (sessionReadyRef.current) {
          tinyAsrClient.sendAudio(chunk);
        } else if (pendingChunksRef.current.length < MAX_PENDING_CHUNKS) {
          pendingChunksRef.current.push(chunk.slice());
        }
      });
      if (runIdRef.current !== runId) {
        capture.stop();
        return false;
      }
      captureRef.current = capture;

      await tinyAsrClient.startSession(language.packId, language.modelLang, {
        onEvents: (events) => {
          if (runIdRef.current !== runId) return;
          if (phaseRef.current === 'idle') return;
          transcriptRef.current.apply(events);
          emitTranscript();
        },
        onError: (message) => {
          failActive(runId, message);
        },
      });

      if (runIdRef.current !== runId) return false;

      sessionReadyRef.current = true;
      const buffered = pendingChunksRef.current;
      pendingChunksRef.current = [];
      for (const chunk of buffered) {
        if (runIdRef.current !== runId) return false;
        tinyAsrClient.sendAudio(chunk);
      }
      updatePhase('listening');
      return true;
    } catch (caught) {
      const stillCurrent = runIdRef.current === runId;
      if (captureRef.current) {
        try {
          captureRef.current.stop();
        } catch {}
        captureRef.current = null;
      } else if (capture) {
        try {
          capture.stop();
        } catch {}
      }
      if (!stillCurrent) return false;

      runIdRef.current = 0;
      releaseCapture();
      if (isTinyAsrCancellation(caught)) {
        updatePhase('idle');
        return false;
      }
      setError(describeError(caught));
      updatePhase('idle');
      void tinyAsrClient.stopSession().catch(() => {});
      return false;
    }
  }, [emitTranscript, failActive, releaseCapture, updatePhase]);

  const stop = useCallback(async (): Promise<void> => {
    const currentPhase = phaseRef.current;
    if (currentPhase === 'idle' || currentPhase === 'finishing') return;

    if (currentPhase === 'preparing') {
      // Cancel the pending start immediately; the client token prevents the
      // worker session from starting once any in-flight download finishes.
      runIdRef.current = 0;
      releaseCapture();
      updatePhase('idle');
      void tinyAsrClient.stopSession().catch(() => {});
      return;
    }

    const runId = runIdRef.current;
    updatePhase('finishing');
    try {
      captureRef.current?.stop();
    } catch {}
    captureRef.current = null;
    await tinyAsrClient.stopSession().catch(() => {});
    if (runIdRef.current !== runId) return;
    emitTranscript();
    runIdRef.current = 0;
    releaseCapture();
    updatePhase('idle');
  }, [emitTranscript, releaseCapture, updatePhase]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    return () => {
      runIdRef.current = 0;
      try {
        captureRef.current?.stop();
      } catch {}
      captureRef.current = null;
      onLevelsRef.current?.(SILENT_LEVELS);
      tinyAsrClient.clearHandlers();
      void tinyAsrClient.stopSession().catch(() => {});
    };
  }, []);

  return {
    phase,
    error,
    isActive: phase !== 'idle',
    start,
    stop,
    clearError,
  };
}
