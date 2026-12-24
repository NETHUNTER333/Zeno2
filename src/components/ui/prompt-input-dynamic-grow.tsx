import * as React from 'react';
import { ArrowUp, Check, ChevronDown, LoaderCircle, Mic, MicOff, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '@/lib/motion-tokens';
import { cn } from '@/lib/utils';

export type ComposerAgentOption = {
  id: string;
  name: string;
  archetype?: string;
  monogram: string;
};

export type ComposerListOption = {
  id: string;
  name: string;
};

export interface PromptInputDynamicGrowProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  isDark: boolean;
  isSending?: boolean;
  agents: ComposerAgentOption[];
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
  lists: ComposerListOption[];
  selectedListId: string;
  onSelectList: (id: string) => void;
  isRecording?: boolean;
  onToggleVoice?: () => void;
  onQuickCreateAgent?: () => void;
}

/**
 * Dynamic-grow monochrome prompt composer inspired by:
 * - https://21st.dev/r/zochory/prompt-input-dynamic-grow (grows smoothly on click/focus, subtle glow, click ripple, shrinks when unfocused)
 * - @tuffui/agent-composer (popovers for agent & list routing, quiet keyboard hint)
 */
export function PromptInputDynamicGrow({
  value,
  onChange,
  onSubmit,
  placeholder = 'Write a note, paste a URL, or @mention an agent…',
  isDark,
  isSending = false,
  agents,
  selectedAgentId,
  onSelectAgent,
  lists,
  selectedListId,
  onSelectList,
  isRecording = false,
  onToggleVoice,
  onQuickCreateAgent,
}: PromptInputDynamicGrowProps) {
  const [focused, setFocused] = React.useState(false);
  const [agentMenuOpen, setAgentMenuOpen] = React.useState(false);
  const [listMenuOpen, setListMenuOpen] = React.useState(false);
  const [ripple, setRipple] = React.useState<{ x: number; y: number; id: number } | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const expanded = focused || value.trim().length > 0 || agentMenuOpen || listMenuOpen;

  // Auto-grow textarea height smoothly within bounds
  React.useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = expanded ? Math.min(Math.max(el.scrollHeight, 56), 176) : 28;
    el.style.height = `${nextH}px`;
  }, [value, expanded]);

  // Close popovers on outside click
  React.useEffect(() => {
    if (!agentMenuOpen && !listMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAgentMenuOpen(false);
        setListMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [agentMenuOpen, listMenuOpen]);

  const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const id = Date.now();
    setRipple({ x: e.clientX - rect.left, y: e.clientY - rect.top, id });
    window.setTimeout(() => {
      setRipple((curr) => (curr?.id === id ? null : curr));
    }, 520);
  };

  const activeAgent = agents.find((a) => a.id === selectedAgentId);
  const activeList = lists.find((l) => l.id === selectedListId);

  const shellClass = isDark
    ? expanded
      ? 'bg-[#111114] border-white/[0.2] shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_12px_36px_-10px_rgba(0,0,0,0.8)]'
      : 'bg-[#0e0e11] border-white/[0.1] hover:border-white/[0.18] shadow-[0_6px_24px_-12px_rgba(0,0,0,0.7)]'
    : expanded
      ? 'bg-white border-black/[0.2] shadow-[0_0_0_1px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.16)]'
      : 'bg-zinc-50/90 border-black/[0.09] hover:border-black/[0.16] shadow-[0_4px_16px_-10px_rgba(0,0,0,0.1)]';

  const popoverClass = isDark
    ? 'bg-[#111114] border-white/[0.12] text-zinc-100 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.9)]'
    : 'bg-white border-black/[0.1] text-zinc-900 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.18)]';

  const controlBtn = isDark
    ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
    : 'text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.05]';

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Popover: Agent picker */}
      <AnimatePresence>
        {agentMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12, ease: EASE_OUT } }}
            className={cn(
              'absolute bottom-full left-0 mb-2 w-64 max-h-72 overflow-y-auto rounded-xl border p-1.5 z-50 backdrop-blur-xl',
              popoverClass
            )}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Route to agent
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectAgent('auto');
                setAgentMenuOpen(false);
              }}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[12.5px] cursor-pointer transition-colors',
                selectedAgentId === 'auto'
                  ? isDark
                    ? 'bg-white/[0.1] text-white'
                    : 'bg-black/[0.06] text-zinc-950'
                  : controlBtn
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'size-5 rounded-md border flex items-center justify-center text-[10px] font-semibold shrink-0',
                    isDark ? 'border-white/[0.14] bg-white/[0.04]' : 'border-black/[0.1] bg-zinc-100'
                  )}
                >
                  A
                </span>
                <span className="truncate font-medium">Auto route</span>
              </span>
              {selectedAgentId === 'auto' && <Check className="size-3.5 shrink-0 opacity-80" />}
            </button>
            <div className={cn('my-1 border-t', isDark ? 'border-white/[0.07]' : 'border-black/[0.06]')} />
            {agents.map((ag) => (
              <button
                key={ag.id}
                type="button"
                onClick={() => {
                  onSelectAgent(ag.id);
                  setAgentMenuOpen(false);
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[12.5px] cursor-pointer transition-colors',
                  selectedAgentId === ag.id
                    ? isDark
                      ? 'bg-white/[0.1] text-white'
                      : 'bg-black/[0.06] text-zinc-950'
                    : controlBtn
                )}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={cn(
                      'size-5 rounded-md border flex items-center justify-center text-[9.5px] font-semibold shrink-0 tracking-tight',
                      isDark
                        ? 'border-white/[0.14] bg-zinc-900 text-zinc-200'
                        : 'border-black/[0.1] bg-zinc-100 text-zinc-800'
                    )}
                  >
                    {ag.monogram}
                  </span>
                  <span className="min-w-0 text-left">
                    <span className="block truncate font-medium leading-tight">{ag.name}</span>
                    {ag.archetype && (
                      <span className="block truncate text-[10.5px] opacity-60 leading-tight mt-0.5">
                        {ag.archetype}
                      </span>
                    )}
                  </span>
                </span>
                {selectedAgentId === ag.id && <Check className="size-3.5 shrink-0 opacity-80" />}
              </button>
            ))}
            {onQuickCreateAgent && (
              <>
                <div className={cn('my-1 border-t', isDark ? 'border-white/[0.07]' : 'border-black/[0.06]')} />
                <button
                  type="button"
                  onClick={() => {
                    setAgentMenuOpen(false);
                    onQuickCreateAgent();
                  }}
                  className={cn(
                    'w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors',
                    controlBtn
                  )}
                >
                  <Plus className="size-3.5" />
                  New agent
                </button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Popover: List picker */}
      <AnimatePresence>
        {listMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12, ease: EASE_OUT } }}
            className={cn(
              'absolute bottom-full left-24 mb-2 w-52 max-h-60 overflow-y-auto rounded-xl border p-1.5 z-50 backdrop-blur-xl',
              popoverClass
            )}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Save to list
            </div>
            {lists.map((list) => (
              <button
                key={list.id}
                type="button"
                onClick={() => {
                  onSelectList(list.id);
                  setListMenuOpen(false);
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] cursor-pointer transition-colors',
                  selectedListId === list.id
                    ? isDark
                      ? 'bg-white/[0.1] text-white font-medium'
                      : 'bg-black/[0.06] text-zinc-950 font-medium'
                    : controlBtn
                )}
              >
                <span className="truncate">{list.name}</span>
                {selectedListId === list.id && <Check className="size-3.5 shrink-0 opacity-80" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dynamic Grow Composer Shell */}
      <motion.div
        layout
        transition={{ duration: 0.22, ease: EASE_OUT }}
        onPointerDown={handleContainerPointerDown}
        onClick={() => textareaRef.current?.focus()}
        className={cn(
          'relative overflow-hidden rounded-2xl border transition-[border-color,box-shadow,background-color] duration-200 cursor-text',
          expanded ? 'p-3' : 'px-3 py-2',
          shellClass
        )}
      >
        {/* Subtle monochrome click ripple */}
        {ripple && (
          <motion.span
            key={ripple.id}
            aria-hidden="true"
            initial={{ opacity: isDark ? 0.16 : 0.08, scale: 0 }}
            animate={{ opacity: 0, scale: 4.5 }}
            transition={{ duration: 0.52, ease: EASE_OUT }}
            style={{ left: ripple.x, top: ripple.y }}
            className={cn(
              'pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 size-24 rounded-full',
              isDark ? 'bg-white' : 'bg-zinc-900'
            )}
          />
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (value.trim() && !isSending) onSubmit();
            }
          }}
          placeholder={placeholder}
          className={cn(
            'relative z-10 w-full bg-transparent outline-none resize-none text-[14px] leading-relaxed transition-[height] duration-150',
            isDark
              ? 'text-zinc-100 placeholder:text-zinc-500'
              : 'text-zinc-900 placeholder:text-zinc-400'
          )}
        />

        {/* Toolbar row */}
        <div
          className={cn(
            'relative z-10 flex items-center justify-between gap-2',
            expanded ? 'mt-2 pt-2 border-t' : 'mt-1',
            isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'
          )}
        >
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setListMenuOpen(false);
                setAgentMenuOpen((v) => !v);
              }}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                controlBtn
              )}
              title="Choose agent"
            >
              <span
                className={cn(
                  'size-4 rounded-[5px] border inline-flex items-center justify-center text-[9px] font-semibold',
                  isDark ? 'border-white/[0.15] bg-zinc-900 text-zinc-200' : 'border-black/[0.12] bg-white text-zinc-800'
                )}
              >
                {activeAgent ? activeAgent.monogram : 'A'}
              </span>
              <span>{activeAgent ? activeAgent.name : 'Auto'}</span>
              <ChevronDown className="size-3 opacity-60" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAgentMenuOpen(false);
                setListMenuOpen((v) => !v);
              }}
              className={cn(
                'inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[12px] whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                controlBtn
              )}
              title="Choose list"
            >
              <span className="truncate max-w-[92px]">{activeList?.name || 'Ideas'}</span>
              <ChevronDown className="size-3 opacity-60" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleVoice && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVoice();
                }}
                className={cn(
                  'size-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer',
                  isRecording
                    ? isDark
                      ? 'bg-white text-black'
                      : 'bg-zinc-900 text-white'
                    : controlBtn
                )}
                title={isRecording ? 'Stop recording' : 'Voice dictation'}
                aria-label={isRecording ? 'Stop recording' : 'Voice dictation'}
              >
                {isRecording ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
              </button>
            )}
            <button
              type="button"
              disabled={!value.trim() || isSending}
              onClick={(e) => {
                e.stopPropagation();
                onSubmit();
              }}
              className={cn(
                'size-7 rounded-lg flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-[0.95] disabled:opacity-30 disabled:cursor-not-allowed',
                isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
              )}
              aria-label="Send to threads"
            >
              {isSending ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <ArrowUp className="size-3.5" strokeWidth={2.2} />
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
