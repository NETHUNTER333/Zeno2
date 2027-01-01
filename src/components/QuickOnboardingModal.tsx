import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronLeft,
  CircleAlert,
  Download,
  Loader2,
  Mic,
  ShieldCheck,
  X,
} from 'lucide-react';
import { UserAccountStore } from '../lib/userAccountStore';
import {
  INDIC_VOICE_LANGUAGES,
  type IndicVoiceLanguage,
} from '../lib/voice/indicVoiceCatalog';
import {
  retryVoicePack,
  selectVoiceLanguage,
  useVoiceLanguage,
} from '../lib/voice/voiceModelStore';
import { cn } from '@/lib/utils';

interface QuickOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark: boolean;
  onComplete?: () => void;
}

function formatMB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

export const QuickOnboardingModal: React.FC<QuickOnboardingModalProps> = ({
  isOpen,
  onClose,
  isDark,
  onComplete,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const {
    selectedLanguage,
    selectedPack,
    selectedPackState,
    selectedLanguageCode,
    packs,
  } = useVoiceLanguage();

  const statusRef = useRef<HTMLDivElement | null>(null);
  const completeAndCloseRef = useRef<() => void>(() => {});
  completeAndCloseRef.current = () => {
    UserAccountStore.setOnboardingDone();
    if (onComplete) onComplete();
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        completeAndCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const status = selectedPackState?.status ?? 'idle';
  const progressPct =
    status === 'downloading'
      ? Math.min(99, Math.max(0, Math.floor((selectedPackState?.progress ?? 0) * 100)))
      : 0;
  const loadedMB = formatMB(selectedPackState?.loadedBytes ?? 0);
  const totalMB = formatMB(
    selectedPackState?.totalBytes || selectedPack?.sizeBytes || 0
  );

  useEffect(() => {
    if (isOpen && step === 2 && status !== 'ready') {
      setStep(1);
    }
  }, [isOpen, step, status]);

  // When a language is picked, bring its download/ready/error status card into view.
  useEffect(() => {
    if (!isOpen || step !== 1 || !selectedLanguageCode) return;
    const node = statusRef.current;
    if (!node) return;
    const timer = window.setTimeout(() => {
      try {
        node.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {}
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, step, selectedLanguageCode]);

  if (!isOpen) return null;

  const finish = () => completeAndCloseRef.current();

  let ctaLabel = 'Choose a language';
  let ctaDisabled = true;
  let ctaSpinner = false;
  let ctaAction: () => void = () => {};
  if (selectedLanguage && selectedPack) {
    if (status === 'ready') {
      ctaLabel = 'Continue';
      ctaDisabled = false;
      ctaAction = () => setStep(2);
    } else if (status === 'downloading') {
      ctaLabel = `Downloading ${progressPct}%`;
      ctaDisabled = true;
      ctaSpinner = true;
    } else if (status === 'checking') {
      ctaLabel = 'Preparing…';
      ctaDisabled = true;
      ctaSpinner = true;
    } else if (status === 'error') {
      ctaLabel = 'Try again';
      ctaDisabled = false;
      ctaAction = () => retryVoicePack(selectedPack.id);
    } else {
      ctaLabel = `Download ${selectedLanguage.englishName} voice`;
      ctaDisabled = false;
      ctaAction = () => selectVoiceLanguage(selectedLanguage.code);
    }
  }

  const language: IndicVoiceLanguage | null = selectedLanguage;

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-onboarding-title"
      data-testid="voice-onboarding"
    >
      <div
        aria-hidden="true"
        className={cn(
          'absolute inset-0 backdrop-blur-xl animate-in fade-in duration-300',
          isDark ? 'bg-black/65' : 'bg-black/35'
        )}
      />

      <div
        className={cn(
          'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[32px] border shadow-2xl animate-in fade-in slide-in-from-bottom-6 zoom-in-95 duration-300 ease-out sm:max-h-[min(88dvh,780px)] sm:max-w-[432px] sm:rounded-[32px]',
          isDark
            ? 'border-white/[0.08] bg-[#101013] text-zinc-50 shadow-black/60'
            : 'border-black/[0.06] bg-[#fbfbfd] text-zinc-950 shadow-black/20'
        )}
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div
            aria-hidden="true"
            className={cn('h-1 w-9 rounded-full', isDark ? 'bg-white/15' : 'bg-black/15')}
          />
        </div>

        {/* Header: step indicator + close */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-2 pb-1 sm:pt-5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span
              className={cn(
                'h-1.5 rounded-full transition-all duration-300',
                step === 1 ? 'w-5 bg-foreground' : 'w-1.5 bg-foreground/20'
              )}
            />
            <span
              className={cn(
                'h-1.5 rounded-full transition-all duration-300',
                step === 2 ? 'w-5 bg-foreground' : 'w-1.5 bg-foreground/20'
              )}
            />
          </div>
          <button
            type="button"
            data-testid="voice-onboarding-close"
            onClick={finish}
            aria-label="Close voice setup"
            className={cn(
              'flex size-8 items-center justify-center rounded-full transition-colors cursor-pointer',
              isDark
                ? 'bg-white/[0.06] text-zinc-400 hover:bg-white/[0.1] hover:text-zinc-100'
                : 'bg-black/[0.05] text-zinc-500 hover:bg-black/[0.08] hover:text-zinc-900'
            )}
          >
            <X className="size-4" />
          </button>
        </div>

        {step === 1 ? (
          <>
            <div
              key="voice-step-1"
              className="slim-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-4 animate-in fade-in duration-200"
            >
              <div
                className={cn(
                  'mx-auto flex size-12 items-center justify-center rounded-[18px] border',
                  isDark
                    ? 'border-white/[0.08] bg-white/[0.045] text-zinc-100'
                    : 'border-black/[0.06] bg-white text-zinc-900 shadow-sm'
                )}
              >
                <AudioLines className="size-5" strokeWidth={2} />
              </div>
              <div className="mt-3.5 text-center text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                On-device voice
              </div>
              <h2
                id="voice-onboarding-title"
                className="mt-1 text-center text-[26px] font-semibold leading-[1.12] tracking-[-0.025em]"
              >
                Speak in your language.
              </h2>
              <p className="mx-auto mt-2 max-w-[35ch] text-center text-[13px] leading-relaxed text-muted-foreground">
                Pick a language for voice input. The model downloads once, then works
                privately on this device.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2" role="group" aria-label="Voice language">
                {INDIC_VOICE_LANGUAGES.map((item) => {
                  const isSelected = item.code === selectedLanguageCode;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      data-testid={`voice-language-option-${item.code}`}
                      aria-pressed={isSelected}
                      onClick={() => selectVoiceLanguage(item.code)}
                      className={cn(
                        'group relative flex min-h-[58px] items-center gap-2.5 rounded-[18px] border px-2.5 py-2.5 text-left transition-all duration-200 active:scale-[0.98] cursor-pointer',
                        isSelected
                          ? 'border-[#FC4C01]/70 bg-[#FC4C01]/[0.07] shadow-[0_0_0_1px_rgba(252,76,1,0.1)]'
                          : isDark
                            ? 'border-white/[0.075] bg-white/[0.028] hover:bg-white/[0.055]'
                            : 'border-black/[0.07] bg-white hover:bg-black/[0.02]'
                      )}
                    >
                      <span
                        lang={item.bcp47}
                        aria-hidden="true"
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-xl text-[15px] font-semibold leading-none transition-colors',
                          isSelected
                            ? 'bg-[#FC4C01] text-white'
                            : isDark
                              ? 'bg-white/[0.06] text-zinc-100'
                              : 'bg-black/[0.04] text-zinc-900'
                        )}
                      >
                        {item.glyph}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          lang={item.bcp47}
                          className="block truncate text-[14px] font-semibold leading-tight"
                        >
                          {item.nativeName}
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] font-medium text-muted-foreground">
                          {item.englishName}
                        </span>
                      </span>
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute right-2 top-2 flex size-4 items-center justify-center rounded-full bg-[#FC4C01] text-white"
                        >
                          <Check className="size-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                ref={statusRef}
                className={cn(
                  'mt-4 scroll-mb-2 rounded-2xl border px-3.5 py-3',
                  isDark
                    ? 'border-white/[0.07] bg-white/[0.028]'
                    : 'border-black/[0.06] bg-white'
                )}
              >
                {!language || !selectedPack ? (
                  <div className="flex items-center gap-2.5 text-[12px] leading-snug text-muted-foreground">
                    <ShieldCheck className="size-4 shrink-0 text-emerald-500" />
                    <span>Audio is processed on this device and never uploaded.</span>
                  </div>
                ) : status === 'ready' ? (
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-500">
                      <Check className="size-3.5" strokeWidth={2.6} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold leading-tight">
                        {language.nativeName} voice is ready
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                        {selectedPack.sizeLabel} · stored on this device
                      </div>
                    </div>
                  </div>
                ) : status === 'error' ? (
                  <div className="flex items-start gap-2.5">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-red-500/12 text-red-500">
                      <CircleAlert className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold leading-tight">
                        Couldn’t download {language.nativeName}
                      </div>
                      <div className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                        {selectedPackState?.error ||
                          'Check your connection and try again.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => retryVoicePack(selectedPack.id)}
                      className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#FC4C01] transition-colors hover:bg-[#FC4C01]/10 cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : status === 'idle' ? (
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full',
                        isDark ? 'bg-white/[0.06] text-zinc-300' : 'bg-black/[0.04] text-zinc-600'
                      )}
                    >
                      <Download className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold leading-tight">
                        Download {language.englishName} voice
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                        {selectedPack.sizeLabel} · one-time download
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center gap-2.5">
                      <Loader2 className="size-4 shrink-0 animate-spin text-[#FC4C01]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[12.5px] font-semibold leading-tight">
                            {status === 'downloading'
                              ? `Downloading ${language.englishName} voice`
                              : `Preparing ${language.englishName} voice`}
                          </span>
                          {status === 'downloading' && (
                            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground">
                              {progressPct}%
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                          {status === 'downloading'
                            ? `${loadedMB} of ${totalMB} MB · one-time download`
                            : selectedPack.label}
                        </div>
                      </div>
                    </div>
                    {status === 'downloading' && (
                      <div
                        className={cn(
                          'mt-2.5 h-1.5 overflow-hidden rounded-full',
                          isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]'
                        )}
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progressPct}
                        aria-label={`Downloading ${language.englishName} voice model`}
                      >
                        <div
                          className="h-full rounded-full bg-[#FC4C01] transition-[width] duration-200 ease-out"
                          style={{ width: `${Math.max(3, progressPct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div
              className={cn(
                'shrink-0 border-t px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5',
                isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'
              )}
            >
              <button
                type="button"
                data-testid="voice-onboarding-continue"
                disabled={ctaDisabled}
                onClick={ctaAction}
                className={cn(
                  'flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-all duration-200 active:scale-[0.99] cursor-pointer disabled:cursor-default disabled:opacity-45 disabled:active:scale-100',
                  isDark
                    ? 'bg-zinc-50 text-zinc-950 hover:bg-white'
                    : 'bg-zinc-950 text-white hover:bg-zinc-800'
                )}
              >
                {ctaSpinner && <Loader2 className="size-4 animate-spin" />}
                <span>{ctaLabel}</span>
              </button>
              <button
                type="button"
                data-testid="voice-onboarding-skip"
                onClick={finish}
                className="mt-1 flex h-10 w-full items-center justify-center rounded-2xl text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              >
                Skip for now
              </button>
            </div>
          </>
        ) : (
          language &&
          selectedPack && (
            <>
              <div
                key="voice-step-2"
                className="slim-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-4 animate-in fade-in slide-in-from-right-3 duration-300"
              >
                <div
                  className={cn(
                    'mx-auto flex size-20 items-center justify-center rounded-[28px] border text-[30px] font-semibold leading-none',
                    isDark
                      ? 'border-white/[0.08] bg-white/[0.045] text-zinc-50'
                      : 'border-black/[0.06] bg-white text-zinc-950 shadow-sm'
                  )}
                  lang={language.bcp47}
                  aria-hidden="true"
                >
                  {language.glyph}
                </div>
                <div className="mt-4 text-center text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {language.englishName} · On-device voice
                </div>
                <h2
                  id="voice-onboarding-title"
                  lang={language.bcp47}
                  dir={language.dir}
                  className="mx-auto mt-1.5 max-w-[22ch] text-center text-[25px] font-semibold leading-[1.2] tracking-[-0.02em]"
                >
                  {language.greeting}
                </h2>
                <p className={cn('mx-auto mt-2.5 max-w-[34ch] text-center text-[13px] leading-relaxed text-muted-foreground', language.dir === 'rtl' && 'text-right')} dir={language.dir}>
                  Your voice model is ready. Tap the mic in the prompt bar and speak
                  naturally — everything stays on this device.
                </p>

                <div
                  className={cn(
                    'mt-5 rounded-2xl border p-3.5 text-left',
                    isDark
                      ? 'border-white/[0.07] bg-white/[0.028]'
                      : 'border-black/[0.06] bg-white'
                  )}
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
                    <AudioLines className="size-3.5" />
                    Try saying
                  </div>
                  <p
                    lang={language.bcp47}
                    dir={language.dir}
                    className="mt-2 text-[15px] font-medium leading-relaxed"
                  >
                    {language.samplePrompt}
                  </p>
                  <p
                    dir={language.dir}
                    className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground"
                  >
                    “{language.sampleTranslation}”
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-center gap-2 text-center text-[11.5px] leading-snug text-muted-foreground">
                  <Mic className="size-3.5 shrink-0" />
                  <span>Tap the language chip next to the mic to switch anytime.</span>
                </div>
              </div>

              <div
                className={cn(
                  'shrink-0 border-t px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5',
                  isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'
                )}
              >
                <button
                  type="button"
                  data-testid="voice-onboarding-start"
                  onClick={finish}
                  className={cn(
                    'flex h-12 w-full items-center justify-center rounded-2xl text-[14px] font-semibold transition-all duration-200 active:scale-[0.99] cursor-pointer',
                    isDark
                      ? 'bg-zinc-50 text-zinc-950 hover:bg-white'
                      : 'bg-zinc-950 text-white hover:bg-zinc-800'
                  )}
                >
                  Start chatting
                </button>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="mt-1 flex h-10 w-full items-center justify-center gap-1 rounded-2xl text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  <ChevronLeft className="size-3.5" />
                  Change language
                </button>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
};
