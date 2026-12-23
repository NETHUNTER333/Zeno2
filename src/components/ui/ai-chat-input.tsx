"use client";

import * as React from "react";
import { useRef, useState, useEffect, useCallback } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentOrchestrationMode } from "@/types";

// ----------------------------------------------------------------------
// Transition Physics
// ----------------------------------------------------------------------
const SPRING_TRANSITION = "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)";
const SMOOTH_HEIGHT_TRANSITION = "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), height 0.15s ease-out";

// ----------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------
interface Attachment {
  id: string;
  file: File;
  url: string;
  name: string;
  width?: number;
  height?: number;
}

export interface PromptInputModelItem {
  id: string;
  name: string;
  icon: string;
  invertDark?: boolean;
}

export interface PromptInputAgentOption {
  id: AgentOrchestrationMode | null;
  label: string;
}

const DEFAULT_AGENT_OPTIONS: PromptInputAgentOption[] = [
  { id: null, label: "Off" },
  { id: "auto", label: "Auto" },
  { id: "research", label: "Research" },
  { id: "study", label: "Study" },
  { id: "council", label: "Council" },
  { id: "anatomy", label: "Anatomy" },
];

function AgentModeIcon({
  mode,
  className,
}: {
  mode: AgentOrchestrationMode | null;
  className?: string;
}) {
  const base = cn("size-3.5 shrink-0", className);
  switch (mode) {
    case "auto":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-[#FC4C01]")} aria-hidden="true">
          <circle cx="12" cy="12" r="9.25" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="1.1" fill="var(--card-color, #fff)" />
        </svg>
      );
    case "research":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-sky-500")} aria-hidden="true">
          <circle cx="12" cy="12" r="9.25" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.9" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9.25" stroke="currentColor" strokeWidth="1.8" />
          <path d="M3.2 9.4h17.6M3.2 14.6h17.6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
    case "study":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-emerald-500")} aria-hidden="true">
          <path
            d="M12 6.6C10.2 5 7.4 4.5 4.2 5.2a1.2 1.2 0 0 0-1 1.18v10.8a1.1 1.1 0 0 0 1.32 1.08c2.9-.58 5.45-.12 7.48 1.54 2.03-1.66 4.58-2.12 7.48-1.54a1.1 1.1 0 0 0 1.32-1.08V6.38a1.2 1.2 0 0 0-1-1.18C16.6 4.5 13.8 5 12 6.6Z"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M12 6.6v13.2" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
        </svg>
      );
    case "council":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-purple-500")} aria-hidden="true">
          <circle cx="9.2" cy="8.4" r="3.3" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M3.2 19.2c0-2.9 2.7-4.8 6-4.8s6 1.9 6 4.8"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="16.8" cy="9.2" r="2.55" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M16.9 14.7c2.2.35 3.9 1.9 3.9 4.2"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </svg>
      );
    case "anatomy":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-indigo-500")} aria-hidden="true">
          <path
            d="M12 3.4 20 7.8 12 12.2 4 7.8Z"
            fill="currentColor"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinejoin="round"
          />
          <path
            d="M4 7.8v8.4l8 4.4v-8.4"
            fill="currentColor"
            fillOpacity="0.12"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 7.8v8.4l-8 4.4"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="7.8" r="1.35" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-neutral-500 dark:text-neutral-400")} aria-hidden="true">
          <path
            d="M4.5 6.8A3.3 3.3 0 0 1 7.8 3.5h8.4a3.3 3.3 0 0 1 3.3 3.3v6.5a3.3 3.3 0 0 1-3.3 3.3H10l-4.2 3.4a.75.75 0 0 1-1.3-.56V6.8Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path d="M8.5 8.8h7M8.5 12h4.4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
  }
}

export function resolveModelIcon(nameOrId: string): { icon: string; invertDark: boolean } {
  const key = nameOrId.toLowerCase();
  if (key.includes("deepseek")) {
    return { icon: "/model-icons/deepseek.svg", invertDark: false };
  }
  if (key.includes("glm")) {
    return { icon: "/model-icons/glm.svg", invertDark: false };
  }
  if (key.includes("mimo")) {
    return { icon: "/model-icons/mimo.svg", invertDark: true };
  }
  if (key.includes("hunyuan") || key.includes("hy4") || key.includes("hy ")) {
    return { icon: "/model-icons/hunyuan.svg", invertDark: false };
  }
  return { icon: "/model-icons/auto.svg", invertDark: true };
}

// ----------------------------------------------------------------------
// Sub-components
// ----------------------------------------------------------------------
function MorphingText({ text, align = "center" }: { text: string; align?: "left" | "center" }) {
  const [width, setWidth] = useState<number | "auto">("auto");
  const spanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (spanRef.current) {
      setWidth(spanRef.current.offsetWidth);
    }
  }, [text]);

  return (
    <span
      className={cn(
        "relative inline-flex max-w-full min-w-0 items-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
        align === "left" ? "justify-start" : "justify-center"
      )}
      style={{ width, maxWidth: "100%" }}
    >
      <span ref={spanRef} className="invisible whitespace-nowrap px-0.5 leading-4">
        {text}
      </span>
      <span
        key={text}
        className={cn(
          "absolute inset-0 block w-full truncate px-0.5 leading-4 animate-in fade-in zoom-in-95 duration-300",
          align === "left" ? "text-left" : "text-center"
        )}
      >
        {text}
      </span>
    </span>
  );
}

function ModelIcon({
  src,
  alt,
  invertDark,
  className,
}: {
  src: string;
  alt: string;
  invertDark?: boolean;
  className?: string;
}) {
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={cn(
        "object-contain rounded-[3px] shrink-0",
        invertDark && "dark:invert",
        className
      )}
    />
  );
}

function ArrowUpIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M7 12V2M7 2L2.5 6.5M7 2L11.5 6.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="5" y="1" width="4" height="7" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.75 6.5V7a4.25 4.25 0 0 0 8.5 0v-.5M7 11.25V13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="currentColor" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M7 2.5V11.5M2.5 7H11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2.5 2.5L11.5 11.5M11.5 2.5L2.5 11.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function AgentGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("size-3.5 shrink-0 text-[#FC4C01]", className)}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.85" />
      <path
        d="M12 3a9 9 0 0 1 8.48 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="3.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.85" />
      <circle cx="20.4" cy="9" r="1.8" fill="currentColor" />
    </svg>
  );
}

function AgentTriggerIcon({
  mode,
  className,
}: {
  mode: AgentOrchestrationMode | null;
  className?: string;
}) {
  if (!mode) {
    return <AgentGlyph className={className} />;
  }
  return <AgentModeIcon mode={mode} className={className} />;
}

// ----------------------------------------------------------------------
// Attachment Thumbnail
// ----------------------------------------------------------------------
function AttachmentThumb({
  attachment,
  index,
  onRemove,
  onOpen,
  registerRef,
}: {
  attachment: Attachment;
  index: number;
  onRemove: (id: string) => void;
  onOpen: (attachment: Attachment, rect: DOMRect) => void;
  registerRef: (id: string, el: HTMLButtonElement | null) => void;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  return (
    <button
      ref={(el) => {
        btnRef.current = el;
        registerRef(attachment.id, el);
      }}
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => {
        e.stopPropagation();
        if (btnRef.current) {
          onOpen(attachment, btnRef.current.getBoundingClientRect());
        }
      }}
      style={{ animationDelay: `${index * 35}ms`, animationFillMode: "backwards" }}
      className={cn(
        "group relative size-12 shrink-0 overflow-hidden rounded-xl border border-border bg-muted outline-none",
        "transition-transform duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:scale-[1.04] active:scale-[0.96]",
        "animate-in fade-in slide-in-from-top-3 zoom-in-90 duration-400"
      )}
      aria-label={`Open preview of ${attachment.name}`}
    >
      <img src={attachment.url} alt={attachment.name} className="size-full object-cover" draggable={false} />
      <span className={cn("absolute inset-0 flex items-start justify-end bg-black/0 transition-colors duration-200", isHovered && "bg-black/25")}>
        <span
          role="button" tabIndex={-1}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => { e.stopPropagation(); onRemove(attachment.id); }}
          className={cn(
            "m-1 flex size-4 items-center justify-center rounded-full bg-background/90 text-foreground/70 shadow-sm transition-all duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:bg-background hover:text-foreground hover:scale-110",
            isHovered ? "opacity-100 scale-100" : "opacity-0 scale-50 pointer-events-none"
          )}
          aria-label={`Remove ${attachment.name}`}
        >
          <CloseIcon />
        </span>
      </span>
    </button>
  );
}

// ----------------------------------------------------------------------
// Shared-Element Gallery Modal
// ----------------------------------------------------------------------
function AttachmentGalleryModal({
  attachment,
  originRect,
  onClose,
}: {
  attachment: Attachment;
  originRect: DOMRect;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const [targetRect, setTargetRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
    radius: number;
  } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const maxW = Math.min(window.innerWidth * 0.86, 560);
    const maxH = Math.min(window.innerHeight * 0.78, 720);

    const naturalW = attachment.width || 800;
    const naturalH = attachment.height || 600;
    const scale = Math.min(maxW / naturalW, maxH / naturalH, 1.6);

    const width = naturalW * scale;
    const height = naturalH * scale;

    setTargetRect({
      top: (window.innerHeight - height) / 2,
      left: (window.innerWidth - width) / 2,
      width,
      height,
      radius: 20,
    });

    const raf = requestAnimationFrame(() => setPhase("open"));
    return () => cancelAnimationFrame(raf);
  }, [attachment]);

  const handleClose = useCallback(() => setPhase("closing"), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") handleClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [handleClose]);

  const isOpen = phase === "open";
  const isClosing = phase === "closing";

  const geometry = isOpen && targetRect
    ? targetRect
    : { top: originRect.top, left: originRect.left, width: originRect.width, height: originRect.height, radius: 12 };

  const animEasing = isClosing ? "ease-out" : "cubic-bezier(0.175, 0.885, 0.32, 1.275)";
  const animDur = isClosing ? "0.3s" : "0.45s";
  const flipTransition = `top ${animDur} ${animEasing}, left ${animDur} ${animEasing}, width ${animDur} ${animEasing}, height ${animDur} ${animEasing}, border-radius ${animDur} ${animEasing}`;

  return (
    <div className="fixed inset-0 z-[100]" onClick={handleClose} role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-background/70 backdrop-blur-md transition-opacity duration-400" style={{ opacity: isOpen ? 1 : 0 }} />
      <div
        style={{
          position: "fixed",
          top: geometry.top, left: geometry.left, width: geometry.width, height: geometry.height,
          borderRadius: geometry.radius, transition: flipTransition, overflow: "hidden",
          boxShadow: isOpen ? "0 24px 60px -12px rgb(0 0 0 / 0.35)" : "0 0px 0px 0px rgb(0 0 0 / 0)",
        }}
        className="bg-muted"
        onTransitionEnd={() => { if (phase === "closing") onClose(); }}
        onClick={(e) => e.stopPropagation()}
      >
        <img ref={imgRef} src={attachment.url} alt={attachment.name} className="size-full object-cover" draggable={false} />
      </div>

      <button
        type="button" onClick={handleClose}
        style={{ opacity: isOpen ? 1 : 0, transform: isOpen ? "scale(1)" : "scale(0.7)" }}
        className={cn(
          "fixed right-4 top-4 flex size-9 items-center justify-center rounded-full bg-card/90 text-foreground/70 shadow-md backdrop-blur-sm",
          "transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:bg-card hover:text-foreground",
          !isOpen && "pointer-events-none"
        )}
      >
        <span className="scale-150"><CloseIcon /></span>
      </button>
    </div>
  );
}

// ----------------------------------------------------------------------
// Main Component
// ----------------------------------------------------------------------

export interface PromptInputProps {
  onSubmit?: (
    value: string,
    meta: { model: string; agent: AgentOrchestrationMode | null; attachments: File[] }
  ) => void;
  placeholder?: string;
  className?: string;
  models?: PromptInputModelItem[];
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
  agentMode?: AgentOrchestrationMode | null;
  onSelectAgentMode?: (mode: AgentOrchestrationMode | null) => void;
  agentOptions?: PromptInputAgentOption[];
  onOpenSkillsConnectors?: () => void;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  maxAttachments?: number;
}

export const PromptInput = React.forwardRef<HTMLDivElement, PromptInputProps>(
  (
    {
      onSubmit,
      placeholder = "Ask anything",
      className,
      models = [],
      selectedModelId,
      onSelectModelId,
      agentMode: controlledAgentMode,
      onSelectAgentMode,
      agentOptions = DEFAULT_AGENT_OPTIONS,
      onOpenSkillsConnectors,
      defaultValue = "",
      value: controlledValue,
      onChange,
      maxAttachments = 6,
    },
    ref
  ) => {
    const [expanded, setExpanded] = useState(false);
    const [isSmoothResize, setIsSmoothResize] = useState(false);
    const [localValue, setLocalValue] = useState(defaultValue);
    const [internalModelId, setInternalModelId] = useState(models[0]?.id ?? "");
    const [internalAgentMode, setInternalAgentMode] = useState<AgentOrchestrationMode | null>(null);
    const [isModelSelectOpen, setIsModelSelectOpen] = useState(false);
    const [isAgentSelectOpen, setIsAgentSelectOpen] = useState(false);

    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [activeAttachment, setActiveAttachment] = useState<{ attachment: Attachment; rect: DOMRect } | null>(null);

    // Audio/Voice recording states
    const [isRecording, setIsRecording] = useState(false);
    const [audioData, setAudioData] = useState<number[]>(new Array(5).fill(0));
    const valueRef = useRef(controlledValue !== undefined ? controlledValue : localValue);

    // Refs for Web Audio & Speech Recognition cleanup
    const streamRef = useRef<MediaStream | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const rafRef = useRef<number | null>(null);
    const recognitionRef = useRef<any>(null);
    const demoIntervalRef = useRef<number | null>(null);
    const demoTextIntervalRef = useRef<number | null>(null);

    const [hoverStyle, setHoverStyle] = useState({ opacity: 0, transform: "translateY(0px) scale(0.95)", transition: "none" });
    const [agentHoverStyle, setAgentHoverStyle] = useState({ opacity: 0, transform: "translateY(0px) scale(0.95)", transition: "none" });
    const [containerHeight, setContainerHeight] = useState(116);
    const [textareaHeight, setTextareaHeight] = useState(68);
    const [isScrolling, setIsScrolling] = useState(false);

    const isControlled = controlledValue !== undefined;
    const value = isControlled ? controlledValue : localValue;
    const hasValue = value.trim() !== "" || attachments.length > 0;
    const hasAttachments = attachments.length > 0;

    const activeModelId = selectedModelId ?? internalModelId;
    const activeModel =
      models.find((m) => m.id === activeModelId) ||
      models[0] || {
        id: "default",
        name: "Auto",
        ...resolveModelIcon("auto"),
      };

    const activeAgentMode =
      controlledAgentMode !== undefined ? controlledAgentMode : internalAgentMode;
    const activeAgentOption =
      agentOptions.find((a) => a.id === activeAgentMode) || agentOptions[0];
    const agentTriggerLabel = activeAgentMode ? activeAgentOption.label : "Agent";
    const effectivePlaceholder =
      activeAgentMode === "anatomy"
        ? "Ask for an isometric cutaway, schematic, or interactive diagram..."
        : placeholder;

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const internalContainerRef = useRef<HTMLDivElement>(null);
    const topFadeRef = useRef<HTMLDivElement>(null);
    const bottomFadeRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const thumbRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

    // Sync value ref for audio callback closure
    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    const updateFades = () => {
      const el = textareaRef.current;
      if (!el) return;
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (topFadeRef.current) {
        topFadeRef.current.style.opacity = Math.min(scrollTop / 20, 1).toString();
      }
      if (bottomFadeRef.current) {
        const bottomScroll = scrollHeight - clientHeight - scrollTop;
        bottomFadeRef.current.style.opacity = Math.min(Math.max(bottomScroll - 16, 0) / 10, 1).toString();
      }
    };

    const handleValueChange = useCallback((val: string) => {
      setIsSmoothResize(true);
      if (!isControlled) setLocalValue(val);
      onChange?.(val);
    }, [isControlled, onChange]);

    const expand = () => {
      setIsSmoothResize(false);
      setExpanded(true);
    };

    // --- Voice Recording Logic ---
    const stopRecording = useCallback(() => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      if (demoIntervalRef.current) {
        window.clearInterval(demoIntervalRef.current);
        demoIntervalRef.current = null;
      }
      if (demoTextIntervalRef.current) {
        window.clearInterval(demoTextIntervalRef.current);
        demoTextIntervalRef.current = null;
      }
      setIsRecording(false);
      setAudioData(new Array(5).fill(0));
    }, []);

    const startRecording = useCallback(async () => {
      setIsSmoothResize(false);
      setExpanded(true);

      let stream: MediaStream | null = null;
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
      } catch {
        console.warn("Microphone access denied or unavailable. Falling back to simulated voice mode.");
      }

      setIsRecording(true);

      function simulateText() {
        const fakeText = "Can you explain this topic step by step with examples?";
        const words = fakeText.split(" ");
        let i = 0;
        let currentBase = valueRef.current;
        demoTextIntervalRef.current = window.setInterval(() => {
          if (i < words.length) {
            currentBase = (currentBase ? currentBase + " " : "") + words[i];
            handleValueChange(currentBase);
            i++;
          } else {
            stopRecording();
          }
        }, 300);
      }

      if (stream) {
        streamRef.current = stream;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateVisualizer = () => {
          analyser.getByteFrequencyData(dataArray);
          const bands = new Array(5).fill(0);
          const step = Math.floor(dataArray.length / 5);
          for (let i = 0; i < 5; i++) {
            let sum = 0;
            for (let j = 0; j < step; j++) {
              sum += dataArray[i * step + j];
            }
            bands[i] = sum / step / 255;
          }
          setAudioData(bands);
          rafRef.current = requestAnimationFrame(updateVisualizer);
        };
        updateVisualizer();

        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (SpeechRecognition) {
          const recognition = new SpeechRecognition();
          recognition.continuous = true;
          recognition.interimResults = true;

          let baseline = valueRef.current;

          recognition.onresult = (event: any) => {
            let interimTranscript = "";
            let finalTranscript = "";

            for (let i = event.resultIndex; i < event.results.length; ++i) {
              if (event.results[i].isFinal) {
                finalTranscript += event.results[i][0].transcript;
              } else {
                interimTranscript += event.results[i][0].transcript;
              }
            }

            if (finalTranscript) {
              baseline += (baseline ? " " : "") + finalTranscript;
            }

            handleValueChange((baseline + (interimTranscript ? " " + interimTranscript : "")).trim());
          };

          recognition.onerror = (e: any) => {
            console.error("Speech recognition error", e);
            stopRecording();
          };

          recognition.onend = () => {
            stopRecording();
          };

          recognitionRef.current = recognition;
          recognition.start();
        } else {
          simulateText();
        }
      } else {
        demoIntervalRef.current = window.setInterval(() => {
          setAudioData(Array.from({ length: 5 }, () => Math.random() * 0.8 + 0.1));
        }, 100);
        simulateText();
      }
    }, [handleValueChange, stopRecording]);

    useEffect(() => {
      if (isRecording && textareaRef.current) {
        textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
      }
    }, [value, isRecording]);

    useEffect(() => {
      return () => {
        stopRecording();
        attachments.forEach((a) => URL.revokeObjectURL(a.url));
      };
    }, [stopRecording, attachments]);

    useEffect(() => {
      if ((value.trim() !== "" || hasAttachments) && !expanded) {
        setIsSmoothResize(false);
        setExpanded(true);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, expanded, hasAttachments]);

    useEffect(() => {
      if (expanded && !isRecording) {
        const timer = setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.focus();
            const length = textareaRef.current.value.length;
            textareaRef.current.setSelectionRange(length, length);
          }
        }, 50);
        return () => clearTimeout(timer);
      }
    }, [expanded, isRecording]);

    useEffect(() => {
      if (!textareaRef.current) return;
      const el = textareaRef.current;

      const currentHeight = el.style.height;
      el.style.transition = "none";
      el.style.height = "0px";
      const scrollHeight = el.scrollHeight;
      el.style.height = currentHeight;
      void el.offsetHeight;
      el.style.transition = "";

      const newHeight = Math.max(68, Math.min(scrollHeight, 160));
      el.style.height = `${newHeight}px`;

      setTextareaHeight(newHeight);
      setIsScrolling(scrollHeight > 160);

      setTimeout(updateFades, 0);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, expanded]);

    useEffect(() => {
      setContainerHeight(Math.max(116, textareaHeight + 48));
      setTimeout(updateFades, 0);
    }, [textareaHeight]);

    useEffect(() => {
      if (!isModelSelectOpen && !isAgentSelectOpen) return;
      const handleOutsideClick = (e: MouseEvent) => {
        if (internalContainerRef.current && !internalContainerRef.current.contains(e.target as Node)) {
          setIsModelSelectOpen(false);
          setIsAgentSelectOpen(false);
        }
      };
      const handleEsc = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setIsModelSelectOpen(false);
          setIsAgentSelectOpen(false);
        }
      };
      document.addEventListener("mousedown", handleOutsideClick);
      document.addEventListener("keydown", handleEsc);
      return () => {
        document.removeEventListener("mousedown", handleOutsideClick);
        document.removeEventListener("keydown", handleEsc);
      };
    }, [isModelSelectOpen, isAgentSelectOpen]);

    const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
      if (internalContainerRef.current && internalContainerRef.current.contains(e.relatedTarget as Node)) return;
      if (value.trim() === "" && !hasAttachments && !isRecording) {
        setIsSmoothResize(false);
        setExpanded(false);
        setIsModelSelectOpen(false);
        setIsAgentSelectOpen(false);
      }
    };

    const handleSubmit = () => {
      if (value.trim() === "" && !hasAttachments) return;
      setIsSmoothResize(false);
      onSubmit?.(value, {
        model: activeModel.id,
        agent: activeAgentMode,
        attachments: attachments.map((a) => a.file),
      });
      handleValueChange("");
      attachments.forEach((a) => URL.revokeObjectURL(a.url));
      setAttachments([]);
      setExpanded(false);
      setIsModelSelectOpen(false);
      setIsAgentSelectOpen(false);
    };

    const handlePickModel = (modelId: string) => {
      if (selectedModelId === undefined) setInternalModelId(modelId);
      onSelectModelId?.(modelId);
      setIsModelSelectOpen(false);
    };

    const handlePickAgent = (mode: AgentOrchestrationMode | null) => {
      if (controlledAgentMode === undefined) setInternalAgentMode(mode);
      onSelectAgentMode?.(mode);
      setIsAgentSelectOpen(false);
    };

    const openFileChooser = (e: React.MouseEvent) => {
      e.stopPropagation();
      fileInputRef.current?.click();
    };

    const handleFilesChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/"));
      e.target.value = "";

      if (files.length === 0) return;
      const room = Math.max(0, maxAttachments - attachments.length);
      const accepted = files.slice(0, room);

      if (!expanded) {
        setIsSmoothResize(false);
        setExpanded(true);
      } else {
        setIsSmoothResize(true);
      }

      for (const file of accepted) {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => addAttachment(file, url, img.naturalWidth, img.naturalHeight);
        img.onerror = () => addAttachment(file, url, 800, 600);
        img.src = url;
      }
    };

    const addAttachment = (file: File, url: string, width: number, height: number) => {
      const id = `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
      setAttachments((prev) => [...prev, { id, file, url, name: file.name, width, height }]);
    };

    const removeAttachment = (id: string) => {
      setIsSmoothResize(true);
      setAttachments((prev) => {
        const target = prev.find((a) => a.id === id);
        if (target) URL.revokeObjectURL(target.url);
        return prev.filter((a) => a.id !== id);
      });
      thumbRefs.current.delete(id);
    };

    const showArrow = hasValue && !isRecording;
    const showStop = isRecording;
    const showMic = !hasValue && !isRecording;

    const onActionButtonClick = (e: React.MouseEvent) => {
      e.preventDefault();
      if (isRecording) {
        stopRecording();
      } else if (hasValue) {
        handleSubmit();
      } else {
        startRecording();
      }
    };

    return (
      <>
        {/* Outer Wrapper for positioning and max-width scaling */}
        <div
          ref={(node) => {
            if (typeof ref === "function") ref(node);
            else if (ref) ref.current = node;
            // @ts-ignore
            internalContainerRef.current = node;
          }}
          onBlur={handleBlur}
          className={cn("relative flex flex-col w-full", className)}
          style={{
            maxWidth: expanded ? 500 : 320,
            transition: isSmoothResize
              ? "max-width 0.15s ease-out"
              : "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesChosen}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />

          {/* Independent Attachment Tab (Slides up from behind the prompt input) */}
          <div
            aria-hidden={!hasAttachments}
            style={{
              height: hasAttachments && expanded ? 68 : 0,
              transition: isSmoothResize
                ? "height 0.15s ease-out"
                : "height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
            }}
            className="w-full relative z-0 overflow-hidden"
          >
            <div
              style={{
                position: "absolute",
                bottom: -8,
                left: 20,
                right: 20,
                height: 68,
                transform: hasAttachments && expanded ? "translateY(0)" : "translateY(100%)",
                opacity: hasAttachments && expanded ? 1 : 0,
                transition: isSmoothResize
                  ? "transform 0.15s ease-out, opacity 0.15s ease-out"
                  : "transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease-out",
              }}
              className="border border-border border-b-0 bg-muted rounded-t-2xl px-2 pt-2 pb-1 flex items-start gap-2 overflow-x-auto prompt-scrollbar"
            >
              {attachments.map((attachment, index) => (
                <AttachmentThumb
                  key={attachment.id}
                  attachment={attachment}
                  index={index}
                  onRemove={removeAttachment}
                  onOpen={(a, rect) => setActiveAttachment({ attachment: a, rect })}
                  registerRef={(id, el) => thumbRefs.current.set(id, el)}
                />
              ))}
            </div>
          </div>

          {/* Main Input Card */}
          <div
            onMouseDown={(e) => {
              const isTextarea = e.target === textareaRef.current;
              if (expanded && !isTextarea && !isRecording) {
                e.preventDefault();
                textareaRef.current?.focus();
              }
            }}
            style={{
              borderRadius: 24,
              height: expanded ? containerHeight : 48,
              transition: isSmoothResize ? SMOOTH_HEIGHT_TRANSITION : SPRING_TRANSITION,
              overflow: expanded ? "visible" : "hidden",
            }}
            className={cn(
              "relative w-full border border-border bg-card shadow-sm focus-within:border-ring/40 focus-within:ring-1 focus-within:ring-ring/20 hover:border-border/80 z-10",
              expanded ? "cursor-text" : "cursor-default"
            )}
          >
            <style dangerouslySetInnerHTML={{ __html: `
              .prompt-scrollbar::-webkit-scrollbar { width: 4px; height: 4px; background: transparent; }
              .prompt-scrollbar::-webkit-scrollbar-track { background: transparent; }
              .prompt-scrollbar::-webkit-scrollbar-thumb { background: transparent; border-radius: 4px; }
              .prompt-scrollbar:hover::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg-color) 35%, transparent); }
            `}} />

            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => handleValueChange(e.target.value)}
              onScroll={updateFades}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
                if (e.key === "Escape" && value.trim() === "" && !hasAttachments) {
                  setIsSmoothResize(false);
                  setExpanded(false);
                  setIsModelSelectOpen(false);
                  setIsAgentSelectOpen(false);
                }
              }}
              placeholder={effectivePlaceholder}
              aria-label="Prompt"
              disabled={isRecording}
              style={{
                transition: isSmoothResize
                  ? "height 0.15s ease-out"
                  : "opacity 0.3s ease-out, transform 0.3s ease-out, height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
              }}
              className={cn(
                "prompt-scrollbar absolute top-0 inset-x-0 z-[1] w-full resize-none bg-transparent pl-4 pr-12 py-3.5 text-sm leading-[22px] text-foreground outline-none focus-visible:outline-none placeholder:font-medium placeholder:text-muted-foreground/80 cursor-text",
                expanded ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 -translate-y-1 pointer-events-none",
                isScrolling ? "overflow-y-auto" : "overflow-y-hidden",
                isRecording && "pointer-events-none"
              )}
            />

            <div
              ref={topFadeRef}
              className="absolute left-4 right-12 top-0 z-[2] h-8 bg-gradient-to-b from-card via-card/90 to-transparent pointer-events-none"
            />
            <div
              ref={bottomFadeRef}
              className="absolute left-4 right-12 z-[2] h-8 bg-gradient-to-t from-card via-card/90 to-transparent pointer-events-none"
              style={{
                opacity: 0,
                top: `${textareaHeight - 32}px`,
                transition: isSmoothResize ? "top 0.15s ease-out" : "top 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
              }}
            />

            <button
              type="button"
              onClick={expand}
              style={{ transition: isSmoothResize ? "none" : "all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)" }}
              className={cn(
                "absolute inset-x-0 top-0 z-[1] cursor-text pl-4 pr-12 py-[15px] text-left text-sm font-medium leading-[17px] text-muted-foreground/80 outline-none focus-visible:outline-none",
                !expanded ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-105 translate-y-1 pointer-events-none"
              )}
              aria-label="Open prompt input"
            >
              {effectivePlaceholder}
            </button>

            {/* Bottom Actions Wrapper */}
            <div
              className={cn(
                "absolute bottom-2 left-2.5 right-12 z-[10] flex items-center gap-0.5 transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                expanded && !isRecording
                  ? "opacity-100 blur-0 translate-y-0 pointer-events-auto"
                  : "opacity-0 blur-sm translate-y-2 pointer-events-none"
              )}
            >
              {/* Model Selector (uses downloaded official model company SVGs, zero provider names, zero search bar) */}
              {models.length > 0 && (
                <div className="relative min-w-0">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsAgentSelectOpen(false);
                      setIsModelSelectOpen((prev) => !prev);
                    }}
                    className={cn(
                      "group flex h-7 items-center gap-1.5 rounded-full px-1.5 sm:px-2 text-foreground/75 transition-all duration-200 outline-none focus-visible:outline-none hover:bg-accent/70 hover:text-foreground cursor-pointer max-w-[158px] sm:max-w-[215px]",
                      isModelSelectOpen && "bg-accent/70 text-foreground"
                    )}
                    aria-label={`Select model. Current: ${activeModel.name}`}
                    aria-expanded={isModelSelectOpen}
                  >
                    <ModelIcon
                      src={activeModel.icon}
                      alt={activeModel.name}
                      invertDark={activeModel.invertDark}
                      className="size-3.5 opacity-90 group-hover:opacity-100 transition-opacity"
                    />
                    <span className="min-w-0 flex-1 text-xs font-semibold select-none">
                      <MorphingText text={activeModel.name} align="left" />
                    </span>
                  </button>

                  <div
                    style={{ transformOrigin: "bottom left" }}
                    onMouseLeave={() => {
                      setHoverStyle((prev) => ({
                        ...prev,
                        opacity: 0,
                        transform: prev.transform.replace("scale(1)", "scale(0.95)"),
                        transition: "opacity 0.2s ease-in, transform 0.2s ease-out",
                      }));
                    }}
                    className={cn(
                      "absolute bottom-full left-0 mb-2.5 z-50 w-56 rounded-2xl border border-border bg-card/95 p-1 shadow-xl backdrop-blur-xl transition-all duration-300 cursor-default",
                      isModelSelectOpen
                        ? "opacity-100 scale-100 translate-y-0 pointer-events-auto ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                        : "opacity-0 scale-95 translate-y-3 pointer-events-none ease-[cubic-bezier(0.175,0.885,0.32,1.275)]"
                    )}
                  >
                    <div className="max-h-[248px] overflow-y-auto prompt-scrollbar">
                      <div className="relative flex flex-col gap-0.5">
                        <div
                          style={hoverStyle}
                          className="absolute left-0 right-0 top-0 h-8 -z-0 rounded-xl bg-accent pointer-events-none"
                        />
                        {models.map((model, idx) => {
                          const isSelected = model.id === activeModel.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => {
                                setHoverStyle((prev) => ({
                                  opacity: 1,
                                  transform: `translateY(${idx * 34}px) scale(1)`,
                                  transition:
                                    prev.opacity === 0
                                      ? "opacity 0.15s ease-out"
                                      : "transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.15s ease",
                                }));
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePickModel(model.id);
                              }}
                              className={cn(
                                "group relative z-10 flex h-8 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors",
                                isSelected
                                  ? "font-semibold text-foreground"
                                  : "font-medium text-foreground/75 hover:text-foreground"
                              )}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <ModelIcon
                                  src={model.icon}
                                  alt={model.name}
                                  invertDark={model.invertDark}
                                  className="size-3.5 opacity-90 group-hover:opacity-100 transition-opacity"
                                />
                                <span className="truncate">{model.name}</span>
                              </span>
                              {isSelected && (
                                <span className="size-1.5 rounded-full bg-[#FC4C01] shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Agent Selector (icon + name only, compact right-aligned popup matching model selector) */}
              <div className="sm:relative shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsModelSelectOpen(false);
                    setIsAgentSelectOpen((prev) => !prev);
                  }}
                  className={cn(
                    "group flex h-7 items-center gap-1.5 rounded-full px-1.5 sm:px-2 text-foreground/75 transition-all duration-200 hover:bg-accent/70 hover:text-foreground outline-none focus-visible:outline-none cursor-pointer",
                    isAgentSelectOpen && "bg-accent/70 text-foreground"
                  )}
                  aria-label={`Select agent mode. Current: ${agentTriggerLabel}`}
                  aria-expanded={isAgentSelectOpen}
                >
                  <AgentTriggerIcon mode={activeAgentMode} />
                  <span
                    key={agentTriggerLabel}
                    className="whitespace-nowrap text-xs font-semibold leading-4 select-none animate-in fade-in duration-200"
                  >
                    {agentTriggerLabel}
                  </span>
                </button>

                <div
                  style={{ transformOrigin: "bottom right" }}
                  onMouseLeave={() => {
                    setAgentHoverStyle((prev) => ({
                      ...prev,
                      opacity: 0,
                      transform: prev.transform.replace("scale(1)", "scale(0.95)"),
                      transition: "opacity 0.2s ease-in, transform 0.2s ease-out",
                    }));
                  }}
                  className={cn(
                    "absolute bottom-full right-0 mb-2.5 z-50 w-36 sm:w-40 rounded-2xl border border-border bg-card/95 p-1 shadow-xl backdrop-blur-xl transition-all duration-300 cursor-default",
                    isAgentSelectOpen
                      ? "opacity-100 scale-100 translate-y-0 pointer-events-auto ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                      : "opacity-0 scale-95 translate-y-3 pointer-events-none ease-[cubic-bezier(0.175,0.885,0.32,1.275)]"
                  )}
                >
                  <div className="relative flex flex-col gap-0.5">
                    <div
                      style={agentHoverStyle}
                      className="absolute left-0 right-0 top-0 h-8 -z-0 rounded-xl bg-accent pointer-events-none"
                    />
                    {agentOptions.map((opt, idx) => {
                      const isSelected = opt.id === activeAgentMode;
                      return (
                        <button
                          key={opt.id ?? "off"}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => {
                            setAgentHoverStyle((prev) => ({
                              opacity: 1,
                              transform: `translateY(${idx * 34}px) scale(1)`,
                              transition:
                                prev.opacity === 0
                                  ? "opacity 0.15s ease-out"
                                  : "transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.15s ease",
                            }));
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePickAgent(opt.id);
                          }}
                          className={cn(
                            "group relative z-10 flex h-8 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors",
                            isSelected
                              ? "font-semibold text-foreground"
                              : "font-medium text-foreground/75 hover:text-foreground"
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <AgentModeIcon mode={opt.id} />
                            <span className="truncate">{opt.label}</span>
                          </span>
                          {isSelected && (
                            <span className="size-1.5 rounded-full bg-[#FC4C01] shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {onOpenSkillsConnectors && (
                    <>
                      <div className="my-1 mx-1.5 border-t border-border/60" />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsModelSelectOpen(false);
                          setIsAgentSelectOpen(false);
                          onOpenSkillsConnectors();
                        }}
                        className="group flex h-8 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-foreground/75 hover:bg-accent hover:text-foreground outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors"
                        aria-label="Manage agents, swarm, skills and connectors"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-amber-500"
                          >
                            <path d="M4 6.5h6M16 6.5h4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                            <circle cx="13" cy="6.5" r="2.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.85" />
                            <path d="M4 12h3M13 12h7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                            <circle cx="10" cy="12" r="2.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.85" />
                            <path d="M4 17.5h8.5M18.5 17.5H20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                            <circle cx="15.5" cy="17.5" r="2.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.85" />
                          </svg>
                          <span className="truncate">Manage</span>
                        </span>
                        <ChevronRight className="size-3.5 text-foreground/40 group-hover:text-foreground/75 transition-colors shrink-0" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Right Utility Icon: Image Attach */}
              <div className="ml-auto flex items-center shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={openFileChooser}
                  disabled={attachments.length >= maxAttachments}
                  className="flex size-7 items-center justify-center rounded-full text-foreground/55 transition-all duration-200 hover:bg-accent/70 hover:text-foreground outline-none focus-visible:outline-none cursor-pointer disabled:opacity-40 disabled:pointer-events-none shrink-0"
                  aria-label="Attach image"
                  title="Attach image"
                >
                  <PlusIcon />
                </button>
              </div>
            </div>

            {/* Audio Wave Visualizer Overlay positioned precisely to the left of the mic button */}
            <div
              className={cn(
                "absolute right-12 bottom-2 z-[10] flex h-8 items-center justify-end gap-[3px] transition-all duration-400 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                isRecording ? "w-16 opacity-100 translate-x-0" : "w-0 opacity-0 translate-x-4 pointer-events-none"
              )}
            >
              {audioData.map((val, i) => (
                <div
                  key={i}
                  className="w-1 rounded-full bg-primary transition-[height] duration-75 ease-out"
                  style={{ height: `${Math.max(4, val * 24)}px` }}
                />
              ))}
            </div>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={onActionButtonClick}
              aria-label={showArrow ? "Send prompt" : showStop ? "Stop recording" : "Use voice input"}
              style={{ borderRadius: 9999 }}
              className="absolute right-2 bottom-2 z-[10] flex h-8 w-8 items-center justify-center bg-primary text-primary-foreground transition-all duration-300 hover:opacity-90 outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <span className="relative flex h-full w-full items-center justify-center">
                <span className={cn("absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]", showArrow ? "opacity-100 scale-100 rotate-0 blur-none" : "opacity-0 scale-50 rotate-45 blur-[1px] pointer-events-none")}>
                  <ArrowUpIcon />
                </span>
                <span className={cn("absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]", showMic ? "opacity-100 scale-100 rotate-0 blur-none" : "opacity-0 scale-50 -rotate-45 blur-[1px] pointer-events-none")}>
                  <MicIcon />
                </span>
                <span className={cn("absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]", showStop ? "opacity-100 scale-100 rotate-0 blur-none" : "opacity-0 scale-50 rotate-45 blur-[1px] pointer-events-none")}>
                  <StopIcon />
                </span>
              </span>
            </button>
          </div>
        </div>

        {activeAttachment && (
          <AttachmentGalleryModal
            attachment={activeAttachment.attachment}
            originRect={activeAttachment.rect}
            onClose={() => setActiveAttachment(null)}
          />
        )}
      </>
    );
  }
);

PromptInput.displayName = "PromptInput";
