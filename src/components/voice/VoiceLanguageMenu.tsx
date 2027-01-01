import React from 'react';
import { AudioLines, Check, Loader2, Mic, RotateCcw, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  TINYASR_PACKS,
  getLanguagesForPack,
  type IndicVoiceLanguage,
  type TinyAsrPack,
} from '@/lib/voice/indicVoiceCatalog';
import {
  clearVoiceLanguage,
  retryVoicePack,
  selectVoiceLanguage,
  useVoiceLanguage,
  type VoicePackState,
} from '@/lib/voice/voiceModelStore';

export function VoiceLanguageGlyph({
  language,
  active = false,
  size = 'sm',
  className,
}: {
  language: IndicVoiceLanguage;
  active?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <span
      lang={language.bcp47}
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center font-semibold leading-none',
        size === 'md' ? 'size-9 rounded-xl text-[15px]' : 'size-7 rounded-[10px] text-[13px]',
        active
          ? 'bg-[#FC4C01] text-white'
          : 'bg-foreground/[0.055] text-foreground',
        className
      )}
    >
      {language.glyph}
    </span>
  );
}

export function VoiceLanguageChip({
  isOpen,
  onClick,
  variant = 'toolbar',
  disabled = false,
  className,
}: {
  isOpen: boolean;
  onClick: () => void;
  variant?: 'floating' | 'toolbar';
  disabled?: boolean;
  className?: string;
}) {
  const { selectedLanguage, selectedPackState } = useVoiceLanguage();
  const status = selectedPackState?.status;
  const downloading = Boolean(selectedLanguage) && status === 'downloading';
  const label = selectedLanguage ? selectedLanguage.nativeName : 'Voice';
  const description = selectedLanguage
    ? `Voice language: ${selectedLanguage.englishName}. Change voice language`
    : 'Choose voice language';

  return (
    <button
      type="button"
      data-testid="voice-language-trigger"
      aria-label={description}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      title={selectedLanguage ? `Voice: ${selectedLanguage.englishName}` : 'Choose voice language'}
      disabled={disabled}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'group flex items-center gap-1.5 whitespace-nowrap font-semibold transition-all duration-200 outline-none focus-visible:outline-none disabled:opacity-40 cursor-pointer',
        variant === 'floating'
          ? 'h-8 rounded-full border border-border/70 bg-card/90 px-2.5 text-[11.5px] text-foreground/80 shadow-[0_1px_2px_rgba(0,0,0,0.04)] backdrop-blur hover:border-border hover:bg-accent/70 hover:text-foreground'
          : 'h-7 rounded-full px-2 text-[11.5px] text-foreground/75 hover:bg-accent/70 hover:text-foreground',
        isOpen &&
          (variant === 'floating'
            ? 'border-border bg-accent/80 text-foreground'
            : 'bg-accent/70 text-foreground'),
        className
      )}
    >
      {variant === 'toolbar' &&
        (downloading ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-[#FC4C01]" aria-hidden="true" />
        ) : (
          <AudioLines className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
        ))}
      <span
        lang={selectedLanguage?.bcp47}
        className={cn(
          'truncate',
          variant === 'floating' ? 'max-w-[52px]' : 'max-w-[74px]'
        )}
      >
        {label}
      </span>
      {downloading && variant === 'floating' ? (
        <Loader2 className="size-3 shrink-0 animate-spin text-[#FC4C01]" aria-hidden="true" />
      ) : (
        selectedLanguage &&
        !downloading && (
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              status === 'ready'
                ? 'bg-emerald-500'
                : status === 'error'
                  ? 'bg-red-500'
                  : 'bg-muted-foreground/40'
            )}
          />
        )
      )}
    </button>
  );
}

function PackStatusHint({
  pack,
  state,
}: {
  pack: TinyAsrPack;
  state?: VoicePackState;
}) {
  const status = state?.status ?? 'idle';
  if (status === 'downloading') {
    const pct = Math.min(99, Math.max(1, Math.floor((state?.progress ?? 0) * 100)));
    return (
      <span className="inline-flex items-center gap-1 font-medium normal-case tracking-normal text-foreground/70 tabular-nums">
        <Loader2 className="size-2.5 animate-spin" />
        {pct}%
      </span>
    );
  }
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1 font-medium normal-case tracking-normal text-emerald-600 dark:text-emerald-400">
        <Check className="size-2.5" strokeWidth={3} />
        Ready
      </span>
    );
  }
  if (status === 'error') {
    return (
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          retryVoicePack(pack.id);
        }}
        className="inline-flex items-center gap-1 font-semibold normal-case tracking-normal text-red-500 hover:underline cursor-pointer"
      >
        <RotateCcw className="size-2.5" />
        Retry
      </button>
    );
  }
  if (status === 'checking') {
    return (
      <span className="inline-flex items-center gap-1 font-medium normal-case tracking-normal text-muted-foreground">
        <Loader2 className="size-2.5 animate-spin" />
        Checking
      </span>
    );
  }
  return (
    <span className="font-medium normal-case tracking-normal text-muted-foreground/80 tabular-nums">
      {pack.sizeLabel}
    </span>
  );
}

export function VoiceLanguagePanel({
  onClose,
  className,
}: {
  onClose?: () => void;
  className?: string;
}) {
  const { selectedLanguageCode, packs } = useVoiceLanguage();
  const usingDeviceVoice = !selectedLanguageCode;

  const pick = (code: string | null) => {
    if (code) {
      selectVoiceLanguage(code);
    } else {
      clearVoiceLanguage();
    }
    onClose?.();
  };

  return (
    <div
      role="dialog"
      aria-label="Voice language"
      data-testid="voice-language-panel"
      className={cn(
        'pointer-events-auto w-[min(22.5rem,calc(100vw-2rem))] overflow-hidden rounded-[26px] border border-border bg-card/95 text-foreground shadow-[0_24px_70px_rgba(0,0,0,0.35)] backdrop-blur-2xl',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2.5">
        <div>
          <div className="text-[13.5px] font-semibold tracking-[-0.01em]">Voice language</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">On-device speech recognition</div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/50 px-2 py-1 text-[10px] font-medium text-muted-foreground">
          <ShieldCheck className="size-3 text-emerald-500" />
          Private
        </span>
      </div>

      <div className="max-h-[min(58vh,390px)] overflow-y-auto overscroll-contain slim-scrollbar px-1.5 pb-2">
        <button
          type="button"
          data-testid="voice-option-device"
          onClick={() => pick(null)}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer hover:bg-accent/70 active:scale-[0.99]',
            usingDeviceVoice && 'bg-accent/55'
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-[10px] bg-foreground/[0.055] text-foreground/80">
            <Mic className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-tight">Device voice</span>
            <span className="block truncate text-[10.5px] text-muted-foreground">
              Browser speech · may use the network
            </span>
          </span>
          {usingDeviceVoice && (
            <Check className="size-3.5 shrink-0 text-[#FC4C01]" strokeWidth={2.5} />
          )}
        </button>

        {TINYASR_PACKS.map((pack) => {
          const languages = getLanguagesForPack(pack.id);
          return (
            <div key={pack.id} className="mt-1">
              <div className="flex items-center justify-between gap-2 px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/85">
                <span>{languages.length === 1 ? '1 language' : `${languages.length} languages`}</span>
                <PackStatusHint pack={pack} state={packs[pack.id]} />
              </div>
              <div className="flex flex-col gap-0.5">
                {languages.map((language) => {
                  const isSelected = language.code === selectedLanguageCode;
                  return (
                    <button
                      key={language.code}
                      type="button"
                      data-testid={`voice-option-${language.code}`}
                      aria-pressed={isSelected}
                      onClick={() => pick(language.code)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer hover:bg-accent/70 active:scale-[0.99]',
                        isSelected && 'bg-accent/55'
                      )}
                    >
                      <VoiceLanguageGlyph language={language} active={isSelected} />
                      <span className="min-w-0 flex-1">
                        <span
                          className="block truncate text-[13px] font-semibold leading-tight"
                          lang={language.bcp47}
                        >
                          {language.nativeName}
                        </span>
                        <span className="block truncate text-[10.5px] text-muted-foreground">
                          {language.englishName}
                        </span>
                      </span>
                      {isSelected && (
                        <Check className="size-3.5 shrink-0 text-[#FC4C01]" strokeWidth={2.5} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 border-t border-border/60 px-4 py-2.5 text-[10.5px] leading-snug text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-emerald-500" />
        <span>Language packs download once. Audio is processed on this device and never uploaded.</span>
      </div>
    </div>
  );
}
