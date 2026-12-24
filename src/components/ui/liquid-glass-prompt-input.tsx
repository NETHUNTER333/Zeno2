import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  LoaderCircle,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { GROK_MODELS, type ModelOption } from '@/components/GrokModelPicker';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { cn } from '@/lib/utils';

export type PromptMenuMode = 'Auto' | 'Max' | 'Search' | 'Plan';

export interface PromptAgentOption {
  id: string;
  name: string;
  archetype?: string;
  monogram: string;
}

export interface PromptListOption {
  id: string;
  name: string;
}

export interface ComposerAttachmentItem {
  id: string;
  file: File;
  previewUrl?: string;
  isImage: boolean;
  ext: string;
}

type PlusMenuView = 'main' | 'agents' | 'lists' | 'modes';

interface RippleWave {
  id: number;
  x: number;
  y: number;
  size: number;
}

interface LiquidGlassPromptInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string, modes: PromptMenuMode[], attachments?: ComposerAttachmentItem[]) => void;
  placeholder?: string;
  disabled?: boolean;
  isSending?: boolean;
  isDark: boolean;
  menuOptions?: PromptMenuMode[];
  agents: PromptAgentOption[];
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
  lists: PromptListOption[];
  selectedListId: string;
  onSelectList: (id: string) => void;
  selectedModel?: ModelOption;
  onSelectModel?: (model: ModelOption) => void;
  isRecording?: boolean;
  onToggleVoice?: () => void;
  onQuickCreateAgent?: () => void;
  onOpenTopics?: () => void;
}

const SPRING_GROW = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.72 };
const POPUP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Dynamic-grow floating prompt bar inspired by 21st.dev/r/zochory/prompt-input-dynamic-grow.
 * Compact pill when idle, smoothly expands with click ripple + subtle glow on focus/typing,
 * and uses animated floating popups for all Threads actions.
 */
export const LiquidGlassPromptInput: React.FC<LiquidGlassPromptInputProps> = ({
  value,
  onChange,
  onSubmit,
  placeholder = 'Ask anything, search X/Reddit, or @agent…',
  disabled = false,
  isSending = false,
  isDark,
  menuOptions = ['Auto', 'Search', 'Plan', 'Max'],
  agents,
  selectedAgentId,
  onSelectAgent,
  lists,
  selectedListId,
  onSelectList,
  selectedModel,
  onSelectModel,
  isRecording = false,
  onToggleVoice,
  onQuickCreateAgent,
  onOpenTopics,
}) => {
  const [selectedOptions, setSelectedOptions] = useState<PromptMenuMode[]>([]);
  const [attachments, setAttachments] = useState<ComposerAttachmentItem[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [plusView, setPlusView] = useState<PlusMenuView>('main');
  const [modelOpen, setModelOpen] = useState(false);
  const [ripples, setRipples] = useState<RippleWave[]>([]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rippleIdRef = useRef(0);

  const activeModel = selectedModel || GROK_MODELS[0];
  const activeAgent = agents.find((a) => a.id === selectedAgentId);
  const activeList = lists.find((l) => l.id === selectedListId);

  const hasContent = Boolean(value.trim()) || attachments.length > 0;
  const hasMetaStrip =
    attachments.length > 0 || Boolean(activeAgent) || selectedOptions.length > 0;
  const isExpanded =
    isFocused || hasContent || hasMetaStrip || plusOpen || modelOpen || isRecording || isSending;

  // Dynamic textarea height matching content while expanded
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!isExpanded) {
      el.style.height = '24px';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 32), 140);
    el.style.height = `${nextHeight}px`;
  }, [value, isExpanded]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      attachments.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close menus & collapse when clicking outside
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
        setPlusView('main');
        setModelOpen(false);
        setIsFocused(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (plusOpen && plusView !== 'main') {
          setPlusView('main');
        } else if (plusOpen || modelOpen) {
          setPlusOpen(false);
          setPlusView('main');
          setModelOpen(false);
        } else {
          textareaRef.current?.blur();
          setIsFocused(false);
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [plusOpen, plusView, modelOpen]);

  const spawnRipple = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = surfaceRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.15;
    const id = ++rippleIdRef.current;
    setRipples((prev) => [
      ...prev.slice(-2),
      { id, x: e.clientX - rect.left, y: e.clientY - rect.top, size },
    ]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 560);
  }, []);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const room = Math.max(0, 6 - attachments.length);
    const next: ComposerAttachmentItem[] = files.slice(0, room).map((file) => {
      const isImage =
        file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif|svg)$/i.test(file.name);
      return {
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: isImage ? URL.createObjectURL(file) : undefined,
        isImage,
        ext: (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 5),
      };
    });
    setAttachments((prev) => [...prev, ...next]);
    setIsFocused(true);
    setPlusOpen(false);
    setPlusView('main');
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  };

  const toggleOption = useCallback((opt: PromptMenuMode) => {
    setSelectedOptions((prev) =>
      prev.includes(opt) ? prev.filter((o) => o !== opt) : [...prev, opt]
    );
  }, []);

  const canSend = (Boolean(value.trim()) || attachments.length > 0) && !disabled && !isSending;

  const fireSubmit = useCallback(() => {
    if (!canSend) return;
    onSubmit(value.trim(), selectedOptions, attachments);
    setAttachments([]);
    setPlusOpen(false);
    setPlusView('main');
    setModelOpen(false);
  }, [canSend, onSubmit, value, selectedOptions, attachments]);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      fireSubmit();
    },
    [fireSubmit]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        fireSubmit();
      }
    },
    [fireSubmit]
  );

  const shortModelName = activeModel.name
    .replace(/\s+(Flash|Free|Pro|Max|VL)$/i, '')
    .trim();

  const popupSurface = cn(
    'rounded-[22px] border p-1.5 overflow-hidden',
    isDark
      ? 'bg-[#121216]/95 border-white/[0.12] text-zinc-100 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.85)]'
      : 'bg-white/95 border-black/[0.09] text-zinc-950 shadow-[0_18px_44px_-14px_rgba(0,0,0,0.2)]'
  );

  const rowBtn = cn(
    'w-full flex items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-[13px] font-medium text-left transition-colors cursor-pointer',
    isDark ? 'hover:bg-white/[0.08] text-zinc-100' : 'hover:bg-zinc-100 text-zinc-900'
  );

  return (
    <div ref={rootRef} className="relative z-40 w-full flex justify-center pointer-events-none">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,.txt,.md,.csv,.json"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />

      {/* Dynamically growing floating prompt pill */}
      <motion.form
        onSubmit={handleSubmit}
        initial={false}
        animate={{
          maxWidth: isExpanded ? 580 : 312,
        }}
        transition={SPRING_GROW}
        className="relative w-full pointer-events-auto"
      >
        {/* Subtle animated glow halo on focus/expand */}
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{
            opacity: isExpanded ? (isDark ? 0.5 : 0.45) : 0,
            scale: isExpanded ? 1 : 0.94,
          }}
          transition={{ duration: 0.28, ease: POPUP_EASE }}
          className={cn(
            'pointer-events-none absolute -inset-[2px] -z-10 blur-md',
            isExpanded ? 'rounded-[30px]' : 'rounded-full',
            isDark
              ? 'bg-gradient-to-r from-white/15 via-white/30 to-white/15'
              : 'bg-gradient-to-r from-black/10 via-black/20 to-black/10'
          )}
        />

        {/* Animated + Popup Menu */}
        <AnimatePresence>
          {plusOpen && (
            <motion.div
              key="plus-popover"
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              transition={{ duration: 0.18, ease: POPUP_EASE }}
              style={{ transformOrigin: 'bottom left', backdropFilter: 'blur(18px)' }}
              className={cn(popupSurface, 'absolute left-0 bottom-[calc(100%+10px)] w-[244px] z-50')}
            >
              <AnimatePresence mode="wait" initial={false}>
                {plusView === 'main' && (
                  <motion.div
                    key="view-main"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.14, ease: POPUP_EASE }}
                    className="space-y-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={rowBtn}
                    >
                      <Paperclip className="size-4 opacity-75 shrink-0" strokeWidth={2} />
                      <span>Attach file or photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleOption('Search')}
                      className={cn(rowBtn, 'justify-between')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Globe className="size-4 opacity-75 shrink-0" strokeWidth={2} />
                        <span className="truncate">Search X &amp; web</span>
                      </span>
                      {selectedOptions.includes('Search') && (
                        <Check className="size-3.5 shrink-0" strokeWidth={2.5} />
                      )}
                    </button>

                    <div className={cn('my-1 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />

                    <button
                      type="button"
                      onClick={() => setPlusView('agents')}
                      className={cn(rowBtn, 'justify-between')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={cn(
                            'size-5 rounded-full border inline-flex items-center justify-center text-[9.5px] font-bold shrink-0',
                            isDark ? 'border-white/20 bg-zinc-900' : 'border-black/15 bg-zinc-50'
                          )}
                        >
                          {activeAgent ? activeAgent.monogram : 'A'}
                        </span>
                        <span className="truncate">Agent: {activeAgent ? activeAgent.name : 'Auto'}</span>
                      </span>
                      <ChevronRight className="size-3.5 opacity-55 shrink-0" strokeWidth={2.2} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlusView('lists')}
                      className={cn(rowBtn, 'justify-between')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <FileText className="size-4 opacity-75 shrink-0" strokeWidth={2} />
                        <span className="truncate">List: {activeList?.name || 'Ideas'}</span>
                      </span>
                      <ChevronRight className="size-3.5 opacity-55 shrink-0" strokeWidth={2.2} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlusView('modes')}
                      className={cn(rowBtn, 'justify-between')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <SlidersHorizontal className="size-4 opacity-75 shrink-0" strokeWidth={2} />
                        <span className="truncate">Modes</span>
                      </span>
                      <ChevronRight className="size-3.5 opacity-55 shrink-0" strokeWidth={2.2} />
                    </button>

                    {onOpenTopics && (
                      <>
                        <div className={cn('my-1 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />
                        <button
                          type="button"
                          onClick={() => {
                            setPlusOpen(false);
                            setPlusView('main');
                            onOpenTopics();
                          }}
                          className={rowBtn}
                        >
                          <SlidersHorizontal className="size-4 opacity-75 shrink-0" strokeWidth={2} />
                          <span>Customize feed topics</span>
                        </button>
                      </>
                    )}
                  </motion.div>
                )}

                {plusView === 'agents' && (
                  <motion.div
                    key="view-agents"
                    initial={{ opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    transition={{ duration: 0.14, ease: POPUP_EASE }}
                    className="space-y-0.5 max-h-64 overflow-y-auto"
                  >
                    <button
                      type="button"
                      onClick={() => setPlusView('main')}
                      className={cn(rowBtn, 'py-1.5 text-[12px] font-bold opacity-75')}
                    >
                      <ArrowLeft className="size-3.5" strokeWidth={2.3} />
                      <span>Agent</span>
                    </button>
                    <div className={cn('my-0.5 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />
                    <button
                      type="button"
                      onClick={() => {
                        onSelectAgent('auto');
                        setPlusView('main');
                        setPlusOpen(false);
                      }}
                      className={cn(rowBtn, 'justify-between')}
                    >
                      <span>Auto route</span>
                      {selectedAgentId === 'auto' && <Check className="size-3.5" strokeWidth={2.5} />}
                    </button>
                    {agents.map((ag) => (
                      <button
                        key={ag.id}
                        type="button"
                        onClick={() => {
                          onSelectAgent(ag.id);
                          setPlusView('main');
                          setPlusOpen(false);
                        }}
                        className={cn(rowBtn, 'justify-between')}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={cn(
                              'size-5 rounded-full border inline-flex items-center justify-center text-[9px] font-bold shrink-0',
                              isDark ? 'border-white/20 bg-zinc-900' : 'border-black/15 bg-white'
                            )}
                          >
                            {ag.monogram}
                          </span>
                          <span className="truncate">{ag.name}</span>
                        </span>
                        {selectedAgentId === ag.id && (
                          <Check className="size-3.5 shrink-0" strokeWidth={2.5} />
                        )}
                      </button>
                    ))}
                    {onQuickCreateAgent && (
                      <>
                        <div className={cn('my-1 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />
                        <button
                          type="button"
                          onClick={() => {
                            setPlusOpen(false);
                            setPlusView('main');
                            onQuickCreateAgent();
                          }}
                          className={rowBtn}
                        >
                          <Plus className="size-3.5" strokeWidth={2.3} />
                          <span>New agent</span>
                        </button>
                      </>
                    )}
                  </motion.div>
                )}

                {plusView === 'lists' && (
                  <motion.div
                    key="view-lists"
                    initial={{ opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    transition={{ duration: 0.14, ease: POPUP_EASE }}
                    className="space-y-0.5 max-h-64 overflow-y-auto"
                  >
                    <button
                      type="button"
                      onClick={() => setPlusView('main')}
                      className={cn(rowBtn, 'py-1.5 text-[12px] font-bold opacity-75')}
                    >
                      <ArrowLeft className="size-3.5" strokeWidth={2.3} />
                      <span>List</span>
                    </button>
                    <div className={cn('my-0.5 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />
                    {lists.map((list) => (
                      <button
                        key={list.id}
                        type="button"
                        onClick={() => {
                          onSelectList(list.id);
                          setPlusView('main');
                          setPlusOpen(false);
                        }}
                        className={cn(rowBtn, 'justify-between')}
                      >
                        <span className="truncate">{list.name}</span>
                        {selectedListId === list.id && (
                          <Check className="size-3.5 shrink-0" strokeWidth={2.5} />
                        )}
                      </button>
                    ))}
                  </motion.div>
                )}

                {plusView === 'modes' && (
                  <motion.div
                    key="view-modes"
                    initial={{ opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    transition={{ duration: 0.14, ease: POPUP_EASE }}
                    className="space-y-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setPlusView('main')}
                      className={cn(rowBtn, 'py-1.5 text-[12px] font-bold opacity-75')}
                    >
                      <ArrowLeft className="size-3.5" strokeWidth={2.3} />
                      <span>Modes</span>
                    </button>
                    <div className={cn('my-0.5 h-px mx-2', isDark ? 'bg-white/[0.08]' : 'bg-black/[0.07]')} />
                    {menuOptions.map((opt) => {
                      const active = selectedOptions.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => toggleOption(opt)}
                          className={cn(rowBtn, 'justify-between')}
                        >
                          <span>{opt}</span>
                          {active && <Check className="size-3.5 shrink-0" strokeWidth={2.5} />}
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Animated AI Model Selector Popover */}
        <AnimatePresence>
          {modelOpen && (
            <motion.div
              key="model-popover"
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              transition={{ duration: 0.18, ease: POPUP_EASE }}
              style={{ transformOrigin: 'bottom right', backdropFilter: 'blur(18px)' }}
              className={cn(
                popupSurface,
                'absolute right-0 bottom-[calc(100%+10px)] w-[276px] max-w-[calc(100vw-2rem)] max-h-[320px] overflow-y-auto z-50'
              )}
            >
              <div className={cn('px-2.5 py-1.5 text-[11px] font-bold', isDark ? 'text-zinc-400' : 'text-zinc-500')}>
                AI Model
              </div>
              <div className="space-y-0.5">
                {GROK_MODELS.map((m) => {
                  const isSelected = m.id === activeModel.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onSelectModel?.(m);
                        setModelOpen(false);
                      }}
                      className={cn(
                        rowBtn,
                        'justify-between gap-2 py-2',
                        isSelected && (isDark ? 'bg-white/[0.09] text-white' : 'bg-zinc-100 text-zinc-950')
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold truncate leading-tight">{m.name}</div>
                        <div className={cn('text-[10.5px] truncate mt-0.5', isDark ? 'text-zinc-400' : 'text-zinc-500')}>
                          {m.provider} · {m.description.replace(/^Vision\s*·\s*/i, '')}
                        </div>
                      </div>
                      {isSelected && <Check className="size-3.5 shrink-0" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Floating Dynamic Surface */}
        <motion.div
          ref={surfaceRef}
          layout
          onPointerDown={(e) => {
            spawnRipple(e);
            if (!isExpanded) {
              setIsFocused(true);
              window.setTimeout(() => textareaRef.current?.focus(), 40);
            }
          }}
          transition={SPRING_GROW}
          style={{
            borderRadius: isExpanded ? 26 : 999,
            backdropFilter: 'blur(20px)',
          }}
          className={cn(
            'relative overflow-hidden border transition-[border-color,box-shadow,background-color] duration-200',
            isDark
              ? isExpanded
                ? 'bg-[#121215]/95 border-white/[0.2] text-zinc-100 shadow-[0_18px_46px_-14px_rgba(0,0,0,0.9)]'
                : 'bg-[#121215]/88 border-white/[0.13] text-zinc-100 shadow-[0_10px_28px_-10px_rgba(0,0,0,0.8)] hover:border-white/[0.22]'
              : isExpanded
                ? 'bg-white/95 border-black/[0.16] text-zinc-950 shadow-[0_18px_44px_-16px_rgba(0,0,0,0.24)]'
                : 'bg-white/90 border-black/[0.1] text-zinc-950 shadow-[0_10px_28px_-12px_rgba(0,0,0,0.18)] hover:border-black/[0.18]'
          )}
        >
          {/* On-click expanding ripple waves */}
          {ripples.map((r) => (
            <motion.span
              key={r.id}
              aria-hidden="true"
              initial={{ scale: 0, opacity: isDark ? 0.16 : 0.08 }}
              animate={{ scale: 1.4, opacity: 0 }}
              transition={{ duration: 0.55, ease: POPUP_EASE }}
              style={{
                left: r.x - r.size / 2,
                top: r.y - r.size / 2,
                width: r.size,
                height: r.size,
              }}
              className={cn(
                'pointer-events-none absolute rounded-full',
                isDark ? 'bg-white' : 'bg-zinc-950'
              )}
            />
          ))}

          {/* Top animated attachments & active pill strip */}
          <AnimatePresence initial={false}>
            {hasMetaStrip && (
              <motion.div
                key="meta-strip"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: POPUP_EASE }}
                className="overflow-hidden px-3 pt-2.5"
              >
                {attachments.length > 0 && (
                  <AttachmentGroup className="gap-2 py-0 mb-2">
                    {attachments.map((att) => (
                      <Attachment
                        key={att.id}
                        size="sm"
                        className={cn(
                          'rounded-2xl border pr-1.5',
                          isDark
                            ? 'bg-white/[0.06] border-white/[0.1] text-zinc-100'
                            : 'bg-zinc-100/90 border-black/[0.07] text-zinc-900'
                        )}
                      >
                        <AttachmentMedia
                          variant={att.isImage ? 'image' : 'icon'}
                          className="rounded-xl size-8"
                        >
                          {att.isImage && att.previewUrl ? (
                            <img src={att.previewUrl} alt={att.file.name} />
                          ) : (
                            <FileText className="size-3.5" strokeWidth={2} />
                          )}
                        </AttachmentMedia>
                        <AttachmentContent className="max-w-[120px]">
                          <AttachmentTitle className="text-[11.5px] font-semibold">
                            {att.file.name}
                          </AttachmentTitle>
                          <AttachmentDescription className="text-[10px]">
                            {att.ext}
                          </AttachmentDescription>
                        </AttachmentContent>
                        <AttachmentActions>
                          <AttachmentAction
                            aria-label={`Remove ${att.file.name}`}
                            onClick={() => removeAttachment(att.id)}
                            className="rounded-full size-5 hover:bg-black/10 dark:hover:bg-white/10"
                          >
                            <X className="size-3" strokeWidth={2.3} />
                          </AttachmentAction>
                        </AttachmentActions>
                      </Attachment>
                    ))}
                  </AttachmentGroup>
                )}

                {(activeAgent || selectedOptions.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 pb-1">
                    {activeAgent && (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 h-6 pl-2.5 pr-1.5 rounded-full text-[11px] font-bold border',
                          isDark
                            ? 'bg-white/[0.08] border-white/[0.12] text-white'
                            : 'bg-zinc-100 border-black/[0.07] text-zinc-900'
                        )}
                      >
                        <span>{activeAgent.name}</span>
                        <button
                          type="button"
                          onClick={() => onSelectAgent('auto')}
                          className="opacity-65 hover:opacity-100 cursor-pointer"
                          aria-label="Reset agent"
                        >
                          <X className="size-3" strokeWidth={2.4} />
                        </button>
                      </span>
                    )}
                    {selectedOptions.map((opt) => (
                      <span
                        key={opt}
                        className={cn(
                          'inline-flex items-center gap-1 h-6 pl-2.5 pr-1.5 rounded-full text-[11px] font-bold',
                          isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                        )}
                      >
                        <span>{opt}</span>
                        <button
                          type="button"
                          onClick={() => toggleOption(opt)}
                          className="opacity-70 hover:opacity-100 cursor-pointer"
                          aria-label={`Remove ${opt}`}
                        >
                          <X className="size-3" strokeWidth={2.4} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Compact single row when idle, dynamically splits into textarea + toolbar when expanded */}
          <div
            className={cn(
              'relative z-10 flex items-center gap-1.5 transition-[padding] duration-200',
              isExpanded ? 'flex-col items-stretch px-2 pt-2 pb-1.5' : 'px-1.5 py-1.5 h-[48px]'
            )}
          >
            {/* Leading + button (shown on left in compact idle state) */}
            {!isExpanded && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setModelOpen(false);
                  setPlusView('main');
                  setPlusOpen((v) => !v);
                  setIsFocused(true);
                }}
                aria-label="Add attachment, agent, or mode"
                className={cn(
                  'size-8.5 shrink-0 rounded-full flex items-center justify-center transition-colors cursor-pointer active:scale-95',
                  isDark
                    ? 'text-zinc-300 hover:bg-white/[0.1] hover:text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                )}
              >
                <Plus className="size-[17px]" strokeWidth={2.1} />
              </button>
            )}

            {/* Dynamic textarea */}
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onFocus={() => setIsFocused(true)}
              onKeyDown={handleKeyDown}
              placeholder={isExpanded ? placeholder : 'Ask or @agent…'}
              aria-label="Message input"
              rows={1}
              disabled={disabled}
              className={cn(
                'resize-none bg-transparent outline-none border-0 shadow-none ring-0 focus:ring-0 focus:outline-none text-[13.5px] font-medium leading-[1.45] tracking-[-0.01em] placeholder:font-medium',
                isExpanded
                  ? 'w-full min-h-[34px] max-h-[140px] px-2.5 pt-0.5 pb-1'
                  : 'flex-1 min-w-0 h-[24px] overflow-hidden whitespace-nowrap text-ellipsis px-1 py-0.5',
                isDark
                  ? 'text-white placeholder:text-zinc-500'
                  : 'text-zinc-950 placeholder:text-zinc-400'
              )}
            />

            {/* Trailing Send button in compact idle state */}
            {!isExpanded && (
              <button
                type="submit"
                aria-label="Send"
                disabled={!canSend}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!canSend) {
                    setIsFocused(true);
                    window.setTimeout(() => textareaRef.current?.focus(), 40);
                  }
                }}
                className={cn(
                  'size-8.5 shrink-0 flex items-center justify-center rounded-full transition-all duration-150 active:scale-[0.93]',
                  !canSend
                    ? isDark
                      ? 'bg-white/[0.1] text-zinc-500 cursor-pointer'
                      : 'bg-zinc-200/90 text-zinc-400 cursor-pointer'
                    : isDark
                      ? 'bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer'
                      : 'bg-zinc-950 text-white hover:bg-zinc-800 cursor-pointer'
                )}
              >
                <ArrowUp className="size-4" strokeWidth={2.4} />
              </button>
            )}

            {/* Expanded bottom toolbar row */}
            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  key="expanded-toolbar"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.16, ease: POPUP_EASE }}
                  className="w-full flex items-center justify-between gap-2 px-0.5 pt-0.5"
                >
                  <div className="flex items-center gap-1">
                    <motion.button
                      type="button"
                      animate={{ rotate: plusOpen ? 45 : 0 }}
                      transition={{ duration: 0.16, ease: POPUP_EASE }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setModelOpen(false);
                        setPlusView('main');
                        setPlusOpen((v) => !v);
                      }}
                      aria-label="Add attachment, agent, or mode"
                      title="More options"
                      className={cn(
                        'size-8.5 rounded-full flex items-center justify-center cursor-pointer transition-colors active:scale-95',
                        plusOpen
                          ? isDark
                            ? 'bg-white text-zinc-950'
                            : 'bg-zinc-950 text-white'
                          : isDark
                            ? 'text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                      )}
                    >
                      <Plus className="size-[18px]" strokeWidth={2.1} />
                    </motion.button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlusOpen(false);
                        setPlusView('main');
                        setModelOpen((v) => !v);
                      }}
                      aria-label="Choose AI model"
                      title={activeModel.name}
                      className={cn(
                        'h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer transition-colors max-w-[138px]',
                        modelOpen
                          ? isDark
                            ? 'bg-white/[0.12] text-white'
                            : 'bg-zinc-200/90 text-zinc-950'
                          : isDark
                            ? 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                            : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950'
                      )}
                    >
                      <span className="truncate">{shortModelName}</span>
                      <ChevronDown
                        className={cn('size-3.5 opacity-60 shrink-0 transition-transform duration-150', modelOpen && 'rotate-180')}
                        strokeWidth={2.2}
                      />
                    </button>

                    {onToggleVoice && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleVoice();
                        }}
                        aria-label={isRecording ? 'Stop recording' : 'Voice input'}
                        title={isRecording ? 'Stop recording' : 'Voice input'}
                        className={cn(
                          'size-8.5 rounded-full flex items-center justify-center cursor-pointer transition-colors active:scale-95',
                          isRecording
                            ? isDark
                              ? 'bg-white text-zinc-950'
                              : 'bg-zinc-950 text-white'
                            : isDark
                              ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                              : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950'
                        )}
                      >
                        {isRecording ? (
                          <MicOff className="size-[15px]" strokeWidth={2.1} />
                        ) : (
                          <Mic className="size-[15px]" strokeWidth={2.1} />
                        )}
                      </button>
                    )}

                    <button
                      type="submit"
                      aria-label="Send"
                      disabled={!canSend}
                      className={cn(
                        'size-8.5 shrink-0 flex items-center justify-center rounded-full transition-all duration-150 active:scale-[0.93]',
                        !canSend
                          ? isDark
                            ? 'bg-white/[0.1] text-zinc-500 cursor-not-allowed'
                            : 'bg-zinc-200/90 text-zinc-400 cursor-not-allowed'
                          : isDark
                            ? 'bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer'
                            : 'bg-zinc-950 text-white hover:bg-zinc-800 cursor-pointer'
                      )}
                    >
                      {isSending ? (
                        <LoaderCircle className="size-4 animate-spin" strokeWidth={2.3} />
                      ) : (
                        <ArrowUp className="size-4" strokeWidth={2.4} />
                      )}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.form>
    </div>
  );
};
