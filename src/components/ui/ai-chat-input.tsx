"use client";

import * as React from "react";
import { useRef, useState, useEffect, useCallback } from "react";
import {
  ArrowLeft,
  BookOpen,
  Camera,
  ChevronRight,
  CircleAlert,
  FileText,
  FileUp,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ScanLine,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentOrchestrationMode } from "@/types";
import { connectGoogleWorkspace } from "@/lib/auth";
import { auth, getAuthHeaders } from "@/lib/firebase";
import {
  clearWorkspaceAccessToken,
  hasWorkspaceAccessToken,
  subscribeConnectorState,
  wasWorkspaceAuthorizedBefore,
} from "@/lib/workspaceToken";
import { useTinyAsrDictation } from "@/hooks/useTinyAsrDictation";
import {
  VoiceLanguageChip,
  VoiceLanguagePanel,
} from "@/components/voice/VoiceLanguageMenu";
import {
  dismissVoicePackError,
  retryVoicePack,
  useVoiceLanguage,
} from "@/lib/voice/voiceModelStore";
import { appendVoiceTranscript } from "@/lib/voice/tinyasrTranscript";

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
  isImage: boolean;
  ext: string;
  width?: number;
  height?: number;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export interface PromptInputModelItem {
  id: string;
  name: string;
  icon: string;
  invertDark?: boolean;
  supportsVision?: boolean;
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
  const base = cn("size-3 shrink-0 text-foreground/65", className);
  switch (mode) {
    case "auto":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M15.6 8.4 13.6 13.6 8.4 15.6 10.4 10.4Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "research":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
          <ellipse cx="12" cy="12" rx="4" ry="9" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3.2 9.4h17.6M3.2 14.6h17.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "study":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path
            d="M12 6.6C10.2 5 7.4 4.5 4.2 5.2a1.2 1.2 0 0 0-1 1.18v10.8a1.1 1.1 0 0 0 1.32 1.08c2.9-.58 5.45-.12 7.48 1.54 2.03-1.66 4.58-2.12 7.48-1.54a1.1 1.1 0 0 0 1.32-1.08V6.38a1.2 1.2 0 0 0-1-1.18C16.6 4.5 13.8 5 12 6.6Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M12 6.6v13.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "council":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="9.2" cy="8.4" r="3.2" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M3.4 19c0-2.8 2.6-4.6 5.8-4.6s5.8 1.8 5.8 4.6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="16.8" cy="9.2" r="2.4" stroke="currentColor" strokeWidth="1.5" />
          <path d="M16.9 14.7c2.1.35 3.7 1.8 3.7 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "anatomy":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path
            d="M12 3.4 20 7.8 12 12.2 4 7.8Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M4 7.8v8.4l8 4.4v-8.4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 7.8v8.4l-8 4.4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cn(base, "text-foreground/50")} aria-hidden="true">
          <path
            d="M4.5 6.8A3.3 3.3 0 0 1 7.8 3.5h8.4a3.3 3.3 0 0 1 3.3 3.3v6.5a3.3 3.3 0 0 1-3.3 3.3H10l-4.2 3.4a.75.75 0 0 1-1.3-.56V6.8Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function resolveModelIcon(nameOrId: string): { icon: string; invertDark: boolean } {
  const key = nameOrId.toLowerCase();
  if (key.includes("blitz") || key.includes("nipux")) {
    return { icon: "/model-icons/blitz.svg", invertDark: false };
  }
  if (key.includes("vision")) {
    return { icon: "/model-icons/vision.svg", invertDark: true };
  }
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
      className={cn("size-3 shrink-0 text-foreground/65", className)}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="2.75" stroke="currentColor" strokeWidth="1.5" />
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

function DriveLogoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 87.3 78" className={cn("size-4 shrink-0", className)} aria-hidden="true">
      <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" fill="#00ac47" />
      <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335" />
      <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}

// ----------------------------------------------------------------------
// Attachment Thumbnail (Images + Docs/PDFs/Drive Files)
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

  if (!attachment.isImage) {
    return (
      <div
        style={{ animationDelay: `${index * 35}ms`, animationFillMode: "backwards" }}
        className={cn(
          "group relative h-12 min-w-[116px] max-w-[164px] shrink-0 overflow-hidden rounded-xl border border-border bg-card px-2.5 pr-7 flex items-center gap-2 outline-none",
          "animate-in fade-in slide-in-from-top-3 zoom-in-90 duration-400"
        )}
      >
        <div className="size-7 rounded-lg bg-[#FC4C01]/12 text-[#FC4C01] flex items-center justify-center shrink-0">
          <FileText className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium text-foreground truncate">{attachment.name}</div>
          <div className="text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            {attachment.ext || "FILE"}
          </div>
        </div>
        <button
          type="button"
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => { e.stopPropagation(); onRemove(attachment.id); }}
          className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-muted text-foreground/75 hover:bg-accent hover:text-foreground cursor-pointer transition-colors"
          aria-label={`Remove ${attachment.name}`}
        >
          <CloseIcon />
        </button>
      </div>
    );
  }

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
            "m-1 flex size-4 items-center justify-center rounded-full bg-background/90 text-foreground/80 shadow-sm transition-all duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:bg-background hover:text-foreground hover:scale-110",
            isHovered ? "opacity-100 scale-100" : "opacity-90 sm:opacity-0 sm:scale-50 sm:group-hover:opacity-100 sm:group-hover:scale-100"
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
  onOpenSnapSolve?: () => void;
  onOpenStudySpace?: () => void;
  onOpenUrlReader?: () => void;
  onFilesAdded?: (files: File[]) => void;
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
      onOpenSnapSolve,
      onOpenStudySpace,
      onOpenUrlReader,
      onFilesAdded,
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
    const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
    const [plusMenuView, setPlusMenuView] = useState<"menu" | "drive">("menu");
    const [driveConnected, setDriveConnected] = useState(() => hasWorkspaceAccessToken());
    const [driveConnecting, setDriveConnecting] = useState(false);
    const [driveLoading, setDriveLoading] = useState(false);
    const [attachingDriveFileId, setAttachingDriveFileId] = useState<string | null>(null);
    const [driveQuery, setDriveQuery] = useState("");
    const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
    const [driveError, setDriveError] = useState<string | null>(null);

    useEffect(() => {
      return subscribeConnectorState(() => {
        setDriveConnected(hasWorkspaceAccessToken());
      });
    }, []);

    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [activeAttachment, setActiveAttachment] = useState<{ attachment: Attachment; rect: DOMRect } | null>(null);

    // Audio/Voice recording states
    const [isBrowserRecording, setIsBrowserRecording] = useState(false);
    const [audioData, setAudioData] = useState<number[]>(new Array(5).fill(0));
    const [isVoiceMenuOpen, setIsVoiceMenuOpen] = useState(false);
    const [dismissedVoiceNoticeKey, setDismissedVoiceNoticeKey] = useState<string | null>(null);
    const [voiceError, setVoiceError] = useState<{
      message: string;
      action?: "choose-language";
    } | null>(null);
    const valueRef = useRef(controlledValue !== undefined ? controlledValue : localValue);

    // Refs for Web Audio & Speech Recognition cleanup
    const streamRef = useRef<MediaStream | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const rafRef = useRef<number | null>(null);
    const recognitionRef = useRef<any>(null);

    const handleValueChange = useCallback((val: string) => {
      setIsSmoothResize(true);
      if (controlledValue === undefined) setLocalValue(val);
      onChange?.(val);
    }, [controlledValue, onChange]);

    const { selectedLanguage, selectedPack, selectedPackState } = useVoiceLanguage();
    const dictation = useTinyAsrDictation({
      getValue: () => valueRef.current,
      onChange: (next) => handleValueChange(next),
      onLevels: (levels) => setAudioData(levels),
    });
    const isDictating = dictation.isActive;
    const isRecording = isBrowserRecording || isDictating;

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
    const bottomFadeRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const docInputRef = useRef<HTMLInputElement>(null);
    const thumbRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

    // Sync value ref for audio callback closure
    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    const updateFades = () => {
      const el = textareaRef.current;
      if (!el) return;
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (bottomFadeRef.current) {
        const bottomScroll = scrollHeight - clientHeight - scrollTop;
        bottomFadeRef.current.style.opacity = Math.min(Math.max(bottomScroll - 16, 0) / 10, 1).toString();
      }
    };

    const expand = () => {
      setIsSmoothResize(false);
      setExpanded(true);
    };

    // --- Browser voice fallback (used when no on-device Indic language is selected) ---
    const stopBrowserRecording = useCallback(() => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        try {
          recognition.onresult = null;
          recognition.onerror = null;
          recognition.onend = null;
          recognition.stop();
        } catch {}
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
        void audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      setIsBrowserRecording(false);
      setAudioData(new Array(5).fill(0));
    }, []);

    const startBrowserRecording = useCallback(async () => {
      const SpeechRecognitionCtor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognitionCtor) {
        setVoiceError({
          message:
            "Voice input isn’t available in this browser. Pick an Indic language for private on-device voice.",
          action: "choose-language",
        });
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError({ message: "Microphone access isn’t available in this browser." });
        return;
      }

      setVoiceError(null);
      setIsSmoothResize(false);
      setExpanded(true);
      const baseline = valueRef.current;
      let finalText = "";

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        const name = (error as { name?: string } | null)?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
          setVoiceError({
            message:
              "Microphone access is blocked. Allow microphone access in your browser settings and try again.",
          });
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setVoiceError({ message: "No microphone was found on this device." });
        } else {
          setVoiceError({ message: "The microphone could not be started. Please try again." });
        }
        return;
      }
      streamRef.current = stream;

      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          audioContextRef.current = audioCtx;
          if (audioCtx.state === "suspended") {
            void audioCtx.resume().catch(() => {});
          }
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          const source = audioCtx.createMediaStreamSource(stream);
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const updateVisualizer = () => {
            analyser.getByteFrequencyData(dataArray);
            const bands = new Array(5).fill(0);
            const step = Math.max(1, Math.floor(dataArray.length / 5));
            for (let i = 0; i < 5; i++) {
              let sum = 0;
              for (let j = 0; j < step; j++) {
                sum += dataArray[i * step + j] || 0;
              }
              bands[i] = sum / step / 255;
            }
            setAudioData(bands);
            rafRef.current = requestAnimationFrame(updateVisualizer);
          };
          updateVisualizer();
        }
      } catch {
        // The visualizer is optional; browser speech recognition can still run.
      }

      try {
        const recognition = new SpeechRecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = navigator.language || "en-US";
        recognition.onresult = (event: any) => {
          let interim = "";
          let finals = "";
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            const transcript = result?.[0]?.transcript || "";
            if (result?.isFinal) {
              finals += transcript;
            } else {
              interim += transcript;
            }
          }
          if (finals) {
            finalText = appendVoiceTranscript(finalText, finals.trim());
          }
          handleValueChange(
            appendVoiceTranscript(baseline, appendVoiceTranscript(finalText, interim.trim()))
          );
        };
        recognition.onerror = (event: any) => {
          const code = event?.error || "";
          if (code === "aborted") return;
          if (code === "not-allowed" || code === "service-not-allowed") {
            setVoiceError({
              message:
                "Microphone access is blocked. Allow microphone access in your browser settings and try again.",
            });
          } else if (code === "no-speech") {
            setVoiceError({ message: "No speech was detected. Please try again." });
          } else if (code === "network") {
            setVoiceError({
              message:
                "Browser speech needs a network connection. Pick an Indic language for private on-device voice.",
              action: "choose-language",
            });
          } else if (code === "language-not-supported") {
            setVoiceError({
              message:
                "Browser speech doesn’t support your device language. Pick an Indic language for on-device voice.",
              action: "choose-language",
            });
          } else {
            setVoiceError({ message: "Voice input stopped unexpectedly. Please try again." });
          }
          stopBrowserRecording();
        };
        recognition.onend = () => {
          stopBrowserRecording();
        };
        recognitionRef.current = recognition;
        setIsBrowserRecording(true);
        recognition.start();
      } catch {
        setVoiceError({ message: "Voice input could not be started. Please try again." });
        stopBrowserRecording();
      }
    }, [handleValueChange, stopBrowserRecording]);

    useEffect(() => {
      if (isRecording && textareaRef.current) {
        textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
      }
    }, [value, isRecording]);

    useEffect(() => {
      return () => {
        stopBrowserRecording();
        attachments.forEach((a) => URL.revokeObjectURL(a.url));
      };
    }, [stopBrowserRecording, attachments]);

    // Clear stale voice errors whenever the selected voice language changes.
    const selectedLanguageCode = selectedLanguage?.code ?? null;
    useEffect(() => {
      dictation.clearError();
      setVoiceError(null);
      setDismissedVoiceNoticeKey(null);
    }, [selectedLanguageCode, dictation.clearError]);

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
      if (!isModelSelectOpen && !isAgentSelectOpen && !isPlusMenuOpen && !isVoiceMenuOpen) return;
      const handleOutsideClick = (e: MouseEvent) => {
        if (internalContainerRef.current && !internalContainerRef.current.contains(e.target as Node)) {
          setIsModelSelectOpen(false);
          setIsAgentSelectOpen(false);
          setIsPlusMenuOpen(false);
          setIsVoiceMenuOpen(false);
        }
      };
      const handleEsc = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setIsModelSelectOpen(false);
          setIsAgentSelectOpen(false);
          setIsPlusMenuOpen(false);
          setIsVoiceMenuOpen(false);
        }
      };
      document.addEventListener("mousedown", handleOutsideClick);
      document.addEventListener("keydown", handleEsc);
      return () => {
        document.removeEventListener("mousedown", handleOutsideClick);
        document.removeEventListener("keydown", handleEsc);
      };
    }, [isModelSelectOpen, isAgentSelectOpen, isPlusMenuOpen, isVoiceMenuOpen]);

    const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
      if (internalContainerRef.current && internalContainerRef.current.contains(e.relatedTarget as Node)) return;
      if (value.trim() === "" && !hasAttachments && !isRecording && !isPlusMenuOpen && !isVoiceMenuOpen) {
        setIsSmoothResize(false);
        setExpanded(false);
        setIsModelSelectOpen(false);
        setIsAgentSelectOpen(false);
        setIsPlusMenuOpen(false);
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
      attachments.forEach((a) => {
        if (a.url) URL.revokeObjectURL(a.url);
      });
      setAttachments([]);
      setExpanded(false);
      setIsModelSelectOpen(false);
      setIsAgentSelectOpen(false);
      setIsPlusMenuOpen(false);
      setIsVoiceMenuOpen(false);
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

    const loadDriveFiles = useCallback(async (searchQuery?: string) => {
      if (!hasWorkspaceAccessToken()) {
        setDriveConnected(false);
        return;
      }
      setDriveConnected(true);
      setDriveLoading(true);
      setDriveError(null);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/agents/connectors/workspace/preview", {
          method: "POST",
          headers,
          body: JSON.stringify({
            service: "drive",
            query: (searchQuery ?? driveQuery).trim() || undefined,
            maxResults: 10,
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.status === 401) {
          clearWorkspaceAccessToken();
          setDriveConnected(false);
          setDriveFiles([]);
          setDriveError("Google Drive session expired. Tap Refresh to reload your files.");
          return;
        }
        if (!res.ok || data?.ok === false) {
          setDriveError(data?.error || "Could not load Google Drive files.");
          setDriveFiles([]);
        } else {
          setDriveFiles(Array.isArray(data?.files) ? data.files : []);
        }
      } catch {
        setDriveError("Network error loading Google Drive files.");
      } finally {
        setDriveLoading(false);
      }
    }, [driveQuery]);

    const handleConnectDriveFromPopup = async () => {
      setDriveConnecting(true);
      setDriveError(null);
      try {
        const outcome = await connectGoogleWorkspace();
        setDriveConnected(outcome.connected);
        if (outcome.connected) {
          await loadDriveFiles("");
        } else if (outcome.error) {
          setDriveError(outcome.error);
        }
      } catch {
        setDriveError("Could not connect Google Drive.");
      } finally {
        setDriveConnecting(false);
      }
    };

    const handleAttachDriveFile = async (item: DriveFileItem) => {
      const room = Math.max(0, maxAttachments - attachments.length);
      if (room <= 0) {
        setIsPlusMenuOpen(false);
        return;
      }
      if (!hasWorkspaceAccessToken()) {
        setDriveConnected(false);
        setDriveError("Google Drive session expired. Tap Refresh to reconnect.");
        return;
      }

      setAttachingDriveFileId(item.id);
      setDriveError(null);

      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/agents/connectors/workspace/drive/file", {
          method: "POST",
          headers,
          body: JSON.stringify({
            fileId: item.id,
            fileName: item.name,
            mimeType: item.mimeType,
          }),
        });
        const data = await res.json().catch(() => null);

        if (res.status === 401) {
          clearWorkspaceAccessToken();
          setDriveConnected(false);
          setDriveError(data?.error || "Google Drive session expired. Tap Refresh to reconnect.");
          return;
        }
        if (!res.ok || !data?.ok) {
          setDriveError(data?.error || `Could not download "${item.name}" from Google Drive.`);
          return;
        }

        const finalName = String(data.fileName || item.name || "drive-file").replace(/[\\/:*?"<>|]/g, "_");
        const resolvedMime = String(data.mimeType || item.mimeType || "application/octet-stream");
        let realFile: File;

        if (data.isText && typeof data.textContent === "string") {
          realFile = new File([data.textContent], finalName, { type: resolvedMime || "text/plain" });
        } else if (typeof data.base64Data === "string" && data.base64Data.length > 0) {
          const binaryStr = atob(data.base64Data);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          realFile = new File([bytes], finalName, { type: resolvedMime });
        } else {
          setDriveError(`"${item.name}" returned empty content from Google Drive.`);
          return;
        }

        if (!expanded) {
          setIsSmoothResize(false);
          setExpanded(true);
        } else {
          setIsSmoothResize(true);
        }

        const isImg =
          resolvedMime.startsWith("image/") ||
          /\.(png|jpg|jpeg|webp|gif|svg|bmp|ico|tiff)$/i.test(finalName);
        const ext = (finalName.split(".").pop() || "DRIVE").toUpperCase().slice(0, 5);

        if (isImg) {
          const url = URL.createObjectURL(realFile);
          const img = new Image();
          img.onload = () => addAttachment(realFile, url, true, ext, img.naturalWidth, img.naturalHeight);
          img.onerror = () => addAttachment(realFile, url, true, ext, 800, 600);
          img.src = url;
        } else {
          addAttachment(realFile, "", false, ext);
        }

        onFilesAdded?.([realFile]);
        setIsPlusMenuOpen(false);
        setPlusMenuView("menu");
      } catch {
        setDriveError(`Network error downloading "${item.name}".`);
      } finally {
        setAttachingDriveFileId(null);
      }
    };

    const togglePlusMenu = (e: React.MouseEvent) => {
      e.stopPropagation();
      setIsModelSelectOpen(false);
      setIsAgentSelectOpen(false);
      setIsVoiceMenuOpen(false);
      setPlusMenuView("menu");
      setDriveConnected(hasWorkspaceAccessToken());
      setIsPlusMenuOpen((prev) => !prev);
    };

    const handleFilesChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = "";

      if (files.length === 0) return;
      const room = Math.max(0, maxAttachments - attachments.length);
      const accepted = files.slice(0, room);
      if (accepted.length === 0) return;

      if (!expanded) {
        setIsSmoothResize(false);
        setExpanded(true);
      } else {
        setIsSmoothResize(true);
      }

      onFilesAdded?.(accepted);

      for (const file of accepted) {
        const isImg =
          file.type.startsWith("image/") ||
          /\.(png|jpg|jpeg|webp|gif|svg|bmp|ico|tiff)$/i.test(file.name);
        const ext = (file.name.split(".").pop() || "FILE").toUpperCase().slice(0, 5);
        if (isImg) {
          const url = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => addAttachment(file, url, true, ext, img.naturalWidth, img.naturalHeight);
          img.onerror = () => addAttachment(file, url, true, ext, 800, 600);
          img.src = url;
        } else {
          addAttachment(file, "", false, ext);
        }
      }
    };

    const addAttachment = (
      file: File,
      url: string,
      isImage: boolean,
      ext: string,
      width?: number,
      height?: number
    ) => {
      const id = `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
      setAttachments((prev) => [...prev, { id, file, url, name: file.name, isImage, ext, width, height }]);
    };

    const removeAttachment = (id: string) => {
      setIsSmoothResize(true);
      setAttachments((prev) => {
        const target = prev.find((a) => a.id === id);
        if (target?.url) URL.revokeObjectURL(target.url);
        return prev.filter((a) => a.id !== id);
      });
      thumbRefs.current.delete(id);
    };

    const toggleVoiceMenu = () => {
      setIsModelSelectOpen(false);
      setIsAgentSelectOpen(false);
      setIsPlusMenuOpen(false);
      setIsVoiceMenuOpen((prev) => !prev);
    };

    const startVoiceInput = () => {
      setIsVoiceMenuOpen(false);
      setIsSmoothResize(false);
      setExpanded(true);
      setDismissedVoiceNoticeKey(null);
      setVoiceError(null);
      dictation.clearError();
      if (selectedLanguage) {
        void dictation.start();
      } else {
        void startBrowserRecording();
      }
    };

    const showArrow = hasValue && !isRecording;
    const showStop = isRecording;
    const showMic = !hasValue && !isRecording;

    const onActionButtonClick = (e: React.MouseEvent) => {
      e.preventDefault();
      if (isRecording) {
        if (isBrowserRecording) {
          stopBrowserRecording();
        } else {
          void dictation.stop();
        }
      } else if (hasValue) {
        handleSubmit();
      } else {
        startVoiceInput();
      }
    };

    const packError =
      selectedPack && selectedPackState?.status === "error"
        ? selectedPackState.error || "Could not download the voice model."
        : null;
    const voiceNotice: {
      key: string;
      message: string;
      action?: "retry-pack" | "choose-language";
    } | null = voiceError
      ? {
          key: `browser:${voiceError.message}`,
          message: voiceError.message,
          action: voiceError.action,
        }
      : packError && selectedPack
        ? {
            key: `pack:${selectedPack.id}:${packError}`,
            message: packError,
            action: "retry-pack",
          }
        : dictation.error
          ? {
              key: `dictation:${dictation.error}`,
              message: dictation.error,
            }
          : null;
    const visibleVoiceNotice =
      voiceNotice &&
      !isVoiceMenuOpen &&
      !isRecording &&
      dismissedVoiceNoticeKey !== voiceNotice.key
        ? voiceNotice
        : null;

    const handleVoiceNoticeAction = () => {
      if (!visibleVoiceNotice) return;
      if (visibleVoiceNotice.action === "retry-pack") {
        dictation.clearError();
        setVoiceError(null);
        setDismissedVoiceNoticeKey(null);
        if (selectedPack) retryVoicePack(selectedPack.id);
      } else if (visibleVoiceNotice.action === "choose-language") {
        setVoiceError(null);
        setDismissedVoiceNoticeKey(null);
        setIsVoiceMenuOpen(true);
      }
    };

    const dismissVoiceNotice = () => {
      if (!visibleVoiceNotice) return;
      setDismissedVoiceNoticeKey(visibleVoiceNotice.key);
      if (visibleVoiceNotice.key.startsWith("browser:")) {
        setVoiceError(null);
      } else if (visibleVoiceNotice.key.startsWith("pack:")) {
        if (selectedPack) dismissVoicePackError(selectedPack.id);
        dictation.clearError();
      } else {
        dictation.clearError();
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
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFilesChosen}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.txt,.md,.markdown,.csv,.tsv,.json,.doc,.docx,.py,.ts,.tsx,.js,.jsx,.html,.css,.sql,.yaml,.yml,.xml,.mp3,.wav,.m4a,.mp4,.webm,image/*"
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
              setIsVoiceMenuOpen(false);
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
                  setIsVoiceMenuOpen(false);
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
              ref={bottomFadeRef}
              className="absolute left-4 right-12 z-[2] h-8 bg-gradient-to-t from-card via-card/90 to-transparent pointer-events-none"
              style={{
                opacity: 0,
                top: `${textareaHeight - 32}px`,
                transition: isSmoothResize ? "top 0.15s ease-out" : "top 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
              }}
            />

            {/* Collapsed prompt row: placeholder flexes around the voice-language chip so it never overlaps */}
            {!expanded && !isRecording && (
              <div className="absolute inset-0 z-[10] flex items-center gap-1 pl-4 pr-11">
                <button
                  type="button"
                  onClick={expand}
                  className="min-w-0 flex-1 cursor-text truncate py-[15px] text-left text-sm font-medium leading-[17px] text-muted-foreground/80 outline-none focus-visible:outline-none"
                  aria-label="Open prompt input"
                >
                  {effectivePlaceholder}
                </button>
                <VoiceLanguageChip
                  isOpen={isVoiceMenuOpen}
                  onClick={toggleVoiceMenu}
                  variant="floating"
                />
              </div>
            )}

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
                      setIsVoiceMenuOpen(false);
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
                              <span className="flex items-center gap-1.5 shrink-0">
                                {model.supportsVision && (
                                  <span className="text-[9.5px] font-semibold uppercase tracking-wide text-sky-500">
                                    Vision
                                  </span>
                                )}
                                {isSelected && (
                                  <span className="size-1.5 rounded-full bg-[#FC4C01] shrink-0" aria-hidden="true" />
                                )}
                              </span>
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
                    setIsVoiceMenuOpen(false);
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
                    "absolute bottom-full right-0 mb-2.5 z-50 w-44 max-h-[min(70vh,460px)] overflow-y-auto prompt-scrollbar rounded-xl border border-border bg-card p-1 shadow-xl transition-all duration-200 cursor-default",
                    isAgentSelectOpen
                      ? "opacity-100 scale-100 translate-y-0 pointer-events-auto ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                      : "opacity-0 scale-95 translate-y-3 pointer-events-none ease-[cubic-bezier(0.175,0.885,0.32,1.275)]"
                  )}
                >
                  <div className="relative flex flex-col gap-0.5">
                    <div
                      style={agentHoverStyle}
                      className="absolute left-0 right-0 top-0 h-8 -z-0 rounded-lg bg-accent pointer-events-none"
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
                            "group relative z-10 flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors",
                            isSelected
                              ? "font-semibold text-foreground"
                              : "font-medium text-foreground/70 hover:text-foreground"
                          )}
                        >
                          <span className="truncate">{opt.label}</span>
                          {isSelected && (
                            <span className="size-1 rounded-full bg-foreground shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Workspace tool placed directly beneath Anatomy (strict monochrome, no decorative icons) */}
                  <div className="my-1 mx-1.5 border-t border-border/60" />
                  <div className="flex flex-col gap-0.5">
                    {[{ label: "Project Spaces", event: "kinich-open-spaces" }].map((tool) => (
                      <button
                        key={tool.event}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsModelSelectOpen(false);
                          setIsAgentSelectOpen(false);
                          window.dispatchEvent(new CustomEvent(tool.event));
                        }}
                        className="flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-foreground/70 hover:bg-accent hover:text-foreground outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors"
                      >
                        <span className="truncate">{tool.label}</span>
                        <ChevronRight className="size-3 text-foreground/30 shrink-0" />
                      </button>
                    ))}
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
                        className="flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-foreground/70 hover:bg-accent hover:text-foreground outline-none focus-visible:outline-none active:scale-[0.98] cursor-pointer transition-colors"
                        aria-label="Manage agents, swarm, skills and connectors"
                      >
                        <span className="truncate">Manage</span>
                        <ChevronRight className="size-3 text-foreground/30 shrink-0" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Right Utility Icons: Voice language picker + Add / Attach popup (+ button) */}
              <div className="relative ml-auto flex items-center gap-0.5 shrink-0">
                {expanded && !isRecording && (
                  <VoiceLanguageChip
                    isOpen={isVoiceMenuOpen}
                    onClick={toggleVoiceMenu}
                    variant="toolbar"
                  />
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={togglePlusMenu}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full text-foreground/65 transition-all duration-200 hover:bg-accent/70 hover:text-foreground outline-none focus-visible:outline-none cursor-pointer shrink-0",
                    isPlusMenuOpen && "bg-accent text-foreground rotate-45"
                  )}
                  aria-label="Open tools and attachments menu"
                  aria-expanded={isPlusMenuOpen}
                  title="Snap & Solve, Gallery, Files & Drive"
                >
                  <PlusIcon />
                </button>

                {/* Upward Popup Menu for Snap & Solve, Gallery, Camera, Files & Google Drive */}
                <div
                  style={{ transformOrigin: "bottom right" }}
                  className={cn(
                    "absolute bottom-full right-0 mb-2.5 z-50 w-60 sm:w-64 rounded-2xl border border-border bg-card p-1.5 shadow-2xl transition-all duration-200 cursor-default",
                    isPlusMenuOpen
                      ? "opacity-100 scale-100 translate-y-0 pointer-events-auto ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                      : "opacity-0 scale-95 translate-y-2 pointer-events-none"
                  )}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {plusMenuView === "menu" ? (
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlusMenuOpen(false);
                          if (onOpenSnapSolve) {
                            onOpenSnapSolve();
                          } else {
                            cameraInputRef.current?.click();
                          }
                        }}
                        className="flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-foreground hover:bg-accent transition-colors cursor-pointer active:scale-[0.98]"
                      >
                        <span className="size-7 rounded-lg bg-[#FC4C01]/14 text-[#FC4C01] flex items-center justify-center shrink-0">
                          <ScanLine className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block leading-tight">Snap &amp; Solve</span>
                          <span className="block text-[10.5px] font-normal text-muted-foreground">
                            Scan &amp; solve step-by-step
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlusMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        disabled={attachments.length >= maxAttachments}
                        className="flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none active:scale-[0.98]"
                      >
                        <span className="size-7 rounded-lg bg-sky-500/12 text-sky-500 flex items-center justify-center shrink-0">
                          <ImageIcon className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block leading-tight font-semibold">Photo Gallery</span>
                          <span className="block text-[10.5px] text-muted-foreground">
                            Attach images from library
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlusMenuOpen(false);
                          cameraInputRef.current?.click();
                        }}
                        disabled={attachments.length >= maxAttachments}
                        className="flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none active:scale-[0.98]"
                      >
                        <span className="size-7 rounded-lg bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                          <Camera className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block leading-tight font-semibold">Camera</span>
                          <span className="block text-[10.5px] text-muted-foreground">
                            Take a photo to ask
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlusMenuOpen(false);
                          docInputRef.current?.click();
                        }}
                        disabled={attachments.length >= maxAttachments}
                        className="flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none active:scale-[0.98]"
                      >
                        <span className="size-7 rounded-lg bg-violet-500/12 text-violet-500 flex items-center justify-center shrink-0">
                          <FileUp className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block leading-tight font-semibold">Upload Files &amp; PDFs</span>
                          <span className="block text-[10.5px] text-muted-foreground">
                            Docs, PDFs, code, CSV, audio
                          </span>
                        </span>
                      </button>

                      <div className="my-1 mx-1.5 border-t border-border/70" />

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPlusMenuView("drive");
                          if (hasWorkspaceAccessToken()) {
                            void loadDriveFiles();
                          }
                        }}
                        className="flex items-center justify-between gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 hover:bg-accent hover:text-foreground transition-colors cursor-pointer active:scale-[0.98]"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="size-6 rounded-md bg-muted flex items-center justify-center shrink-0">
                            <DriveLogoIcon />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block leading-tight font-semibold">Google Drive</span>
                            <span className="block text-[10.5px] text-muted-foreground truncate">
                              {driveConnected ? "Browse your files" : "Connect & attach files"}
                            </span>
                          </span>
                        </span>
                        <ChevronRight className="size-3 text-muted-foreground shrink-0" />
                      </button>

                      {onOpenStudySpace && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsPlusMenuOpen(false);
                            onOpenStudySpace();
                          }}
                          className="flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 hover:bg-accent hover:text-foreground transition-colors cursor-pointer active:scale-[0.98]"
                        >
                          <span className="size-6 rounded-md bg-muted text-foreground/80 flex items-center justify-center shrink-0">
                            <BookOpen className="size-3" strokeWidth={2} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block leading-tight font-semibold">Study Space</span>
                            <span className="block text-[10.5px] text-muted-foreground">
                              Open notes, videos & PDF studio
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 p-1">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-border/70">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPlusMenuView("menu");
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-foreground hover:text-foreground/80 cursor-pointer px-1 py-0.5 rounded-lg hover:bg-accent"
                        >
                          <ArrowLeft className="size-3.5" />
                          <span>Google Drive</span>
                        </button>
                        {driveConnected && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => {
                              e.stopPropagation();
                              void loadDriveFiles();
                            }}
                            disabled={driveLoading}
                            className="size-6 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
                            aria-label="Refresh Drive files"
                          >
                            <RefreshCw className={cn("size-3", driveLoading && "animate-spin")} />
                          </button>
                        )}
                      </div>

                      {!driveConnected ? (
                        <div className="py-2 px-1 flex flex-col gap-2 text-center">
                          {(() => {
                            const hasPriorDriveLink = wasWorkspaceAuthorizedBefore(auth?.currentUser?.uid);
                            return (
                              <>
                                <p className="text-[11px] text-muted-foreground leading-relaxed">
                                  {hasPriorDriveLink
                                    ? "Tap below to refresh your Google Drive access."
                                    : "Connect Google Drive to browse and read your files in chat."}
                                </p>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleConnectDriveFromPopup();
                                  }}
                                  disabled={driveConnecting}
                                  className="h-8 w-full rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer disabled:opacity-50"
                                >
                                  {driveConnecting ? (
                                    <>
                                      <Loader2 className="size-3.5 animate-spin" />
                                      <span>Connecting...</span>
                                    </>
                                  ) : (
                                    <span>{hasPriorDriveLink ? "Refresh Google Drive" : "Connect Google Drive"}</span>
                                  )}
                                </button>
                              </>
                            );
                          })()}
                          {driveError && (
                            <p className="text-[10.5px] text-red-500 leading-snug">{driveError}</p>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5 px-2 h-8 rounded-xl border border-border bg-muted/50">
                            <Search className="size-3.5 text-muted-foreground shrink-0" />
                            <input
                              type="text"
                              value={driveQuery}
                              onChange={(e) => setDriveQuery(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void loadDriveFiles(e.currentTarget.value);
                                }
                              }}
                              placeholder="Search Drive files..."
                              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
                            />
                          </div>

                          {driveError && (
                            <div className="py-1 px-1.5 text-[11px] text-red-500 leading-snug">
                              {driveError}
                            </div>
                          )}

                          <div className="max-h-44 overflow-y-auto prompt-scrollbar flex flex-col gap-0.5">
                            {driveLoading ? (
                              <div className="py-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin" />
                                <span>Loading Drive...</span>
                              </div>
                            ) : driveFiles.length === 0 ? (
                              <div className="py-3 text-center text-[11px] text-muted-foreground">
                                No Drive files found.
                              </div>
                            ) : (
                              driveFiles.map((f) => {
                                const isAttaching = attachingDriveFileId === f.id;
                                return (
                                  <button
                                    key={f.id}
                                    type="button"
                                    disabled={Boolean(attachingDriveFileId)}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleAttachDriveFile(f);
                                    }}
                                    className="flex items-center gap-2 w-full rounded-xl px-2 py-1.5 text-left text-xs hover:bg-accent transition-colors cursor-pointer disabled:opacity-60"
                                  >
                                    {isAttaching ? (
                                      <Loader2 className="size-3.5 animate-spin text-foreground shrink-0" />
                                    ) : (
                                      <FileText className="size-3.5 text-foreground/70 shrink-0" />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate font-medium text-foreground">
                                        {f.name}
                                      </span>
                                      <span className="block truncate text-[10px] text-muted-foreground">
                                        {isAttaching
                                          ? "Downloading file contents..."
                                          : f.mimeType.replace("application/vnd.google-apps.", "Google ")}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Recording status indicator (bottom-left, replaces the hidden toolbar while listening) */}
            {isRecording && (
              <div className="pointer-events-none absolute bottom-2 left-3.5 z-[11] flex items-center gap-1.5 text-[11px] font-medium text-foreground/75">
                <span className="relative flex size-1.5 shrink-0">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#FC4C01] opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-[#FC4C01]" />
                </span>
                <span className="truncate pr-1">
                  {isDictating
                    ? dictation.phase === "preparing"
                      ? selectedPackState?.status === "downloading"
                        ? `Downloading ${selectedLanguage?.nativeName || "voice"} · ${Math.min(99, Math.floor((selectedPackState.progress || 0) * 100))}%`
                        : `Preparing ${selectedLanguage?.nativeName || "voice"}…`
                      : dictation.phase === "finishing"
                        ? "Finishing…"
                        : `Listening · ${selectedLanguage?.nativeName || "Voice"}`
                    : "Listening · Device voice"}
                </span>
              </div>
            )}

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
                  style={{ height: `${Math.max(4, Math.min(1, val) * 24)}px` }}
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
              aria-label={
                showArrow
                  ? "Send prompt"
                  : showStop
                    ? isDictating && dictation.phase === "preparing"
                      ? "Cancel voice input"
                      : "Stop recording"
                    : "Use voice input"
              }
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

          {/* Voice language popover + error / retry notice (rendered outside the card so it is never clipped) */}
          {isVoiceMenuOpen && (
            <div className="absolute bottom-full left-1/2 z-[80] mb-3 -translate-x-1/2 animate-in fade-in slide-in-from-bottom-2 zoom-in-95 duration-200">
              <VoiceLanguagePanel onClose={() => setIsVoiceMenuOpen(false)} />
            </div>
          )}

          {visibleVoiceNotice && (
            <div className="absolute bottom-full left-1/2 z-[70] mb-2.5 w-max max-w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 animate-in fade-in slide-in-from-bottom-1 duration-200">
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2 text-left text-[11.5px] leading-snug text-foreground shadow-xl backdrop-blur-xl"
              >
                <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-red-500" />
                <span className="min-w-0 flex-1">{visibleVoiceNotice.message}</span>
                {visibleVoiceNotice.action && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleVoiceNoticeAction}
                    className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold text-[#FC4C01] transition-colors hover:bg-[#FC4C01]/10 cursor-pointer"
                  >
                    {visibleVoiceNotice.action === "retry-pack" ? "Retry" : "Choose language"}
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={dismissVoiceNotice}
                  aria-label="Dismiss message"
                  className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
          )}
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
