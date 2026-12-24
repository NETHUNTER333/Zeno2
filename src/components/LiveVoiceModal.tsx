import React, { useCallback, useEffect, useRef, useState } from 'react';
import { buildMemoryPromptBlock } from '../lib/userMemoryStore';
import { getActiveProjectSpace, retrieveProjectContextBlock } from '../lib/projectSpacesStore';
import { callQuickChatAi } from '../lib/quickAiCall';

interface LiveVoiceModalProps {
  open: boolean;
  isDark: boolean;
  onClose: () => void;
}

interface VoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

function stripMarkdownForSpeech(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/[#*_`>~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({ open, isDark, onClose }) => {
  const [state, setState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState<VoiceTurn[]>([]);
  const [liveCaption, setLiveCaption] = useState('');
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1.05);
  const [level, setLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);

  const recRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeRef = useRef(false);
  const historyRef = useRef<VoiceTurn[]>([]);

  historyRef.current = transcript;

  const stopAll = useCallback(() => {
    activeRef.current = false;
    try {
      recRef.current?.stop();
    } catch {}
    recRef.current = null;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLevel(0);
    setState('idle');
  }, []);

  const startWaveform = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!activeRef.current) return;
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setLevel(Math.min(1, avg / 90));
        rafRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {}
  };

  const speakAndResume = useCallback(
    (replyText: string, restartListen: () => void) => {
      if (!activeRef.current) return;
      const clean = stripMarkdownForSpeech(replyText);
      if (!clean || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        restartListen();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean.slice(0, 800));
      utter.rate = rate;
      utter.onstart = () => setState('speaking');
      utter.onend = () => {
        if (activeRef.current) restartListen();
      };
      utter.onerror = () => {
        if (activeRef.current) restartListen();
      };
      setState('speaking');
      window.speechSynthesis.speak(utter);
    },
    [rate]
  );

  const sendVoiceTurn = useCallback(
    async (userText: string, restartListen: () => void) => {
      const clean = userText.trim();
      if (!clean || !activeRef.current) {
        restartListen();
        return;
      }
      setTranscript((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text: clean }]);
      setLiveCaption('');
      setState('thinking');

      try {
        const memBlock = buildMemoryPromptBlock();
        const projBlock = retrieveProjectContextBlock(getActiveProjectSpace(), clean);
        const reply =
          (await callQuickChatAi({
            prompt: clean,
            history: historyRef.current.slice(-6).map((t) => ({ role: t.role, content: t.text })),
            systemPrompt: [
              'You are in a live two-way voice conversation. Reply concisely in 1-3 natural spoken sentences without markdown formatting, code fences, or bullet lists.',
              memBlock,
              projBlock,
            ]
              .filter(Boolean)
              .join('\n\n'),
          })) || 'Sorry, I did not catch that.';
        setTranscript((prev) => [...prev, { id: `a_${Date.now()}`, role: 'assistant', text: reply }]);
        speakAndResume(reply, restartListen);
      } catch {
        setErrorMsg('Connection interrupted. Tap Start to retry.');
        restartListen();
      }
    },
    [speakAndResume]
  );

  const startListeningLoop = useCallback(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Speech recognition is supported in Chrome, Edge, and Safari.');
      return;
    }
    if (muted || !activeRef.current) return;
    try {
      recRef.current?.stop();
    } catch {}
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    recRef.current = rec;

    let finalText = '';
    rec.onstart = () => {
      if (activeRef.current) setState('listening');
    };
    rec.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalText += piece + ' ';
        else interim += piece;
      }
      setLiveCaption((finalText + interim).trim());
    };
    rec.onerror = (ev: any) => {
      if (ev?.error === 'not-allowed') {
        setErrorMsg('Enable microphone access in your browser settings.');
        stopAll();
      }
    };
    rec.onend = () => {
      if (!activeRef.current) return;
      if (finalText.trim()) {
        sendVoiceTurn(finalText.trim(), startListeningLoop);
      } else {
        setTimeout(() => {
          if (activeRef.current && !muted) startListeningLoop();
        }, 220);
      }
    };
    try {
      rec.start();
    } catch {}
  }, [muted, sendVoiceTurn, stopAll]);

  const startSession = async () => {
    setErrorMsg(null);
    activeRef.current = true;
    await startWaveform();
    startListeningLoop();
  };

  useEffect(() => {
    if (!open) stopAll();
    return () => stopAll();
  }, [open, stopAll]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else {
          stopAll();
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, settingsOpen, onClose, stopAll]);

  if (!open) return null;

  const coreScale = state === 'listening' ? 1 + level * 0.28 : state === 'speaking' ? 1.08 : 1;
  const ringScale = state === 'listening' ? 1 + level * 0.5 : state === 'speaking' ? 1.2 : 1;
  const stateLabel =
    state === 'listening'
      ? 'Listening'
      : state === 'thinking'
      ? 'Thinking'
      : state === 'speaking'
      ? 'Speaking'
      : 'Ready';

  const pageBg = isDark ? 'bg-[#09090b] text-neutral-100' : 'bg-white text-neutral-950';
  const softSurface = isDark ? 'bg-[#141417]' : 'bg-[#f4f4f5]';
  const mutedCls = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const popoverBg = isDark
    ? 'bg-[#16161a] border border-white/[0.12] text-neutral-100'
    : 'bg-white border border-black/[0.08] text-neutral-900';
  const primaryPill = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const pillBtn = `h-8 px-3.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
    isDark
      ? 'bg-white/[0.07] hover:bg-white/[0.12] text-neutral-200'
      : 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-neutral-800'
  }`;

  return (
    <div className={`fixed inset-0 z-[120] flex flex-col w-full h-[100dvh] ${pageBg}`}>
      {/* Minimal rounded header */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              stopAll();
              onClose();
            }}
            className={pillBtn}
          >
            Back
          </button>

          <span className="text-[14px] font-semibold">Voice</span>

          <button type="button" onClick={() => setSettingsOpen(true)} className={pillBtn}>
            More
          </button>
        </div>
      </header>

      {/* Serene center orb */}
      <main className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 gap-7 overflow-y-auto">
        <div className="relative w-48 h-48 flex items-center justify-center">
          <div
            style={{ transform: `scale(${ringScale.toFixed(3)})` }}
            className={`absolute inset-0 rounded-full transition-transform duration-150 ${
              isDark ? 'bg-white/[0.05]' : 'bg-black/[0.04]'
            }`}
          />
          <div
            style={{ transform: `scale(${coreScale.toFixed(3)})` }}
            className={`w-32 h-32 rounded-full transition-transform duration-150 ${
              state === 'idle'
                ? isDark
                  ? 'bg-white/[0.12]'
                  : 'bg-[#e4e4e7]'
                : isDark
                ? 'bg-neutral-100'
                : 'bg-neutral-950'
            }`}
          />
        </div>

        <div className="max-w-sm text-center flex flex-col gap-2">
          <div className="text-[16px] font-medium tracking-[-0.01em]">{stateLabel}</div>
          {liveCaption && <p className={`text-[14px] leading-relaxed ${mutedCls}`}>{liveCaption}</p>}
          {errorMsg && <p className={`text-[13px] ${mutedCls}`}>{errorMsg}</p>}
        </div>

        {showTranscript && transcript.length > 0 && (
          <div className="w-full max-w-md max-h-44 overflow-y-auto flex flex-col gap-2">
            {transcript.slice(-6).map((t) => (
              <div key={t.id} className={`px-4 py-2.5 rounded-2xl text-[13px] leading-relaxed ${softSurface}`}>
                <span className={`font-medium mr-2 ${t.role === 'user' ? '' : mutedCls}`}>
                  {t.role === 'user' ? 'You' : 'Zeno'}
                </span>
                <span className={t.role === 'user' ? '' : mutedCls}>{t.text}</span>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Rounded pill controls */}
      <footer className="shrink-0 px-4 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-center gap-2.5">
          {state === 'idle' ? (
            <button
              type="button"
              onClick={startSession}
              className={`h-12 px-9 rounded-full text-[14px] font-medium cursor-pointer shadow-sm ${primaryPill}`}
            >
              Start
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (nextMuted) {
                    try {
                      recRef.current?.stop();
                    } catch {}
                  } else {
                    startListeningLoop();
                  }
                }}
                className={`h-11 px-5 rounded-full text-[13.5px] font-medium cursor-pointer ${
                  muted ? primaryPill : softSurface
                }`}
              >
                {muted ? 'Unmute' : 'Mute'}
              </button>
              {state === 'speaking' && (
                <button
                  type="button"
                  onClick={() => {
                    window.speechSynthesis?.cancel();
                    startListeningLoop();
                  }}
                  className={`h-11 px-5 rounded-full text-[13.5px] font-medium cursor-pointer ${softSurface}`}
                >
                  Interrupt
                </button>
              )}
              <button
                type="button"
                onClick={stopAll}
                className={`h-11 px-5 rounded-full text-[13.5px] font-medium cursor-pointer ${softSurface}`}
              >
                End
              </button>
            </>
          )}
        </div>
      </footer>

      {/* Soft rounded settings popup */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <h2 className="text-[16px] font-semibold">Voice settings</h2>

            <label className={`p-4 rounded-2xl flex items-center justify-between gap-4 ${softSurface}`}>
              <span className="text-[13.5px] font-medium">Speed</span>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="0.8"
                  max="1.5"
                  step="0.05"
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-28 accent-neutral-900 dark:accent-neutral-100"
                />
                <span className={`text-[12.5px] tabular-nums w-10 text-right ${mutedCls}`}>
                  {rate.toFixed(2)}×
                </span>
              </div>
            </label>

            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className={`h-12 px-4 rounded-2xl flex items-center justify-between text-[13.5px] font-medium cursor-pointer ${softSurface}`}
            >
              <span>Show transcript</span>
              <span className={`text-[12px] ${mutedCls}`}>{showTranscript ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className={`h-10 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
