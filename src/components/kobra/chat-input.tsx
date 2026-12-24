import React, { useMemo } from 'react';
import { PromptInput, resolveModelIcon, type PromptInputModelItem } from '../ui/ai-chat-input';
import { ModelOption, GROK_MODELS, getBestModelForAttachments } from '../GrokModelPicker';
import { SearchMode, ChatAttachment, ChatMessage, AgentOrchestrationMode } from '../../types';
import { ChatHistoryItem, ChatHistoryMessageItem } from './chat-history';
import { extractTextFromPdfFile } from '../../lib/pdfStudyEngine';
import type { PdfStudioTab } from '../InbuiltPdfViewer';

export interface PdfStudioLaunchPayload {
  pdfUrl?: string;
  pdfName?: string;
  extractedText?: string;
  initialTab?: PdfStudioTab;
}

interface ChatInputProps {
  onSend: (message: string, searchMode: SearchMode, attachments?: ChatAttachment[]) => void;
  onCancel?: () => void;
  isRunning: boolean;
  searchMode: SearchMode;
  onToggleSearchMode: (mode: SearchMode) => void;
  selectedModel: ModelOption;
  onSelectModel: (model: ModelOption) => void;
  placeholder?: string;
  autoFocus?: boolean;
  theme?: 'dark' | 'light';
  recentPrompts?: string[];
  recentMessageItems?: ChatHistoryMessageItem[];
  historicalThreads?: ChatHistoryItem[];
  onSelectThread?: (threadId: string) => void;
  onSelectMessage?: (messageId: string, threadId: string, content: string) => void;
  lastAssistantResponse?: string;
  messages?: ChatMessage[];
  isResearchMode?: boolean;
  onToggleResearchMode?: (enabled: boolean) => void;
  onOpenDeepResearch?: (initialTopic?: string) => void;
  onOpenUrlReader?: (initialUrl?: string) => void;
  onOpenArxivReader?: (payload?: PdfStudioLaunchPayload) => void;
  agentMode?: AgentOrchestrationMode | null;
  onSelectAgentMode?: (mode: AgentOrchestrationMode | null) => void;
  onOpenSkillsConnectors?: () => void;
  showAgentBar?: boolean;
  onOpenSnapSolve?: () => void;
  onOpenStudySpace?: () => void;
}

// Format file sizes into human-readable strings
export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Detect file category and theme accent color
export function getFileCategory(name: string, type: string): {
  category: 'image' | 'pdf' | 'code' | 'data' | 'audio' | 'video' | 'document' | 'other';
  color: string;
} {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'tiff'].includes(ext)) {
    return { category: 'image', color: 'text-blue-500' };
  }
  if (type.includes('pdf') || ext === 'pdf') {
    return { category: 'pdf', color: 'text-red-500' };
  }
  if (
    type.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma'].includes(ext)
  ) {
    return { category: 'audio', color: 'text-amber-500' };
  }
  if (
    type.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'flv'].includes(ext)
  ) {
    return { category: 'video', color: 'text-purple-500' };
  }
  if (
    ['json', 'csv', 'tsv', 'xlsx', 'xls', 'parquet'].includes(ext) ||
    type.includes('csv') ||
    type.includes('json')
  ) {
    return { category: 'data', color: 'text-emerald-500' };
  }
  if (
    [
      'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs',
      'php', 'rb', 'swift', 'kt', 'sql', 'html', 'css', 'scss', 'xml', 'yaml', 'yml',
      'sh', 'bash', 'env', 'toml', 'ini', 'dockerfile', 'vue', 'svelte', 'r', 'm'
    ].includes(ext)
  ) {
    return { category: 'code', color: 'text-cyan-500' };
  }
  if (['doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'tex', 'log'].includes(ext)) {
    return { category: 'document', color: 'text-indigo-500' };
  }
  return { category: 'other', color: 'text-neutral-400' };
}

// Convert an image File into a pristine high-resolution base64 data URL
async function readImageFileAsDataUrl(file: File): Promise<{ url: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      // For images under 15MB or SVGs, preserve 100% native resolution and quality
      if (file.size < 15 * 1024 * 1024 || file.type.includes('svg')) {
        // Compress large images (>500KB) to max 1024px to avoid edge/proxy body limits
        if (file.size > 500 * 1024 && !file.type.includes('svg')) {
          const img = new Image();
          img.onerror = () => resolve({ url: rawDataUrl, width: 0, height: 0 });
          img.onload = () => {
            const maxDim = 1024;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
              else { width = Math.round((width * maxDim) / height); height = maxDim; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (ctx) ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.8);
            resolve({ url: compressed, width, height });
          };
          img.src = rawDataUrl;
          return;
        }
        const img = new Image();
        img.onerror = () => resolve({ url: rawDataUrl, width: 0, height: 0 });
        img.onload = () =>
          resolve({
            url: rawDataUrl,
            width: img.naturalWidth || img.width,
            height: img.naturalHeight || img.height,
          });
        img.src = rawDataUrl;
        return;
      }

      // For massive images (>15MB), preserve high resolution up to 4096px
      const img = new Image();
      img.onerror = () => resolve({ url: rawDataUrl, width: 0, height: 0 });
      img.onload = () => {
        const maxDim = 4096;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL(file.type || 'image/jpeg', 0.94);
            resolve({ url: compressed, width, height });
            return;
          }
        } catch {}
        resolve({ url: rawDataUrl, width: img.width, height: img.height });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

// Convert any text or code file into string (up to 200,000 characters) with Android/mobile SAF fallbacks
async function readTextFileAsString(file: File): Promise<string> {
  try {
    if (typeof file.text === 'function') {
      const direct = await file.text();
      if (direct && direct.length > 0) {
        return direct.slice(0, 200000);
      }
    }
  } catch {}

  const viaReader = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve('');
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.slice(0, 200000));
    };
    try {
      reader.readAsText(file, 'utf-8');
    } catch {
      resolve('');
    }
  });
  if (viaReader && viaReader.length > 0) return viaReader;

  // Final fallback: read via ArrayBuffer + TextDecoder
  try {
    if (typeof file.arrayBuffer === 'function') {
      const buf = await file.arrayBuffer();
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      if (decoded && decoded.length > 0) {
        return decoded.slice(0, 200000);
      }
    }
  } catch {}

  return '';
}

// Process any uploaded file with support for unlimited formats and large sizes
export async function processUploadedFile(file: File): Promise<ChatAttachment> {
  const isImage = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif|svg|bmp|ico|tiff)$/i.test(file.name);
  const isPdf = file.type.includes('pdf') || /\.pdf$/i.test(file.name);
  const isAudioOrVideo =
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/') ||
    /\.(mp3|wav|m4a|ogg|flac|mp4|webm|mov|avi|mkv)$/i.test(file.name);
  const isTextLike =
    file.type.startsWith('text/') ||
    /json|xml|javascript|typescript|yaml|csv/i.test(file.type || '') ||
    /\.(md|markdown|txt|skill|prompt|json|csv|tsv|ts|tsx|js|jsx|py|c|cpp|h|hpp|cs|go|rs|java|kt|swift|sql|html|css|scss|xml|yaml|yml|sh|bash|log|env|ini|conf|toml|diff|patch|vue|svelte|rb|php|r|m|scala|srt|vtt|rst|tex|properties|gradle)$/i.test(
      file.name
    );

  let dataUrl: string | undefined;
  let textContent: string | undefined;
  let width: number | undefined;
  let height: number | undefined;

  if (isImage) {
    try {
      const res = await readImageFileAsDataUrl(file);
      dataUrl = res.url;
      width = res.width;
      height = res.height;
    } catch {}
  } else if (isPdf) {
    try {
      const [readDataUrl, extractedPdf] = await Promise.all([
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Read error'));
          reader.readAsDataURL(file);
        }),
        extractTextFromPdfFile(file, file.name),
      ]);
      dataUrl = readDataUrl;
      textContent = extractedPdf.text;
    } catch {}
  } else if (isTextLike) {
    try {
      textContent = await readTextFileAsString(file);
    } catch {}
    // If text extraction returned empty on mobile/Android SAF, keep a base64 dataUrl fallback for server-side UTF-8 decoding
    if (!textContent || !textContent.trim()) {
      try {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Read error'));
          reader.readAsDataURL(file);
        });
      } catch {}
    }
  } else {
    // Audio, Video, Datasets, Archives, or unknown MIME types (e.g. Android content:// text files)
    if (!isAudioOrVideo && file.size > 0 && file.size <= 2 * 1024 * 1024) {
      try {
        const candidate = await readTextFileAsString(file);
        // If it looks like readable UTF-8 text (very few NUL/control bytes), preserve as textContent
        if (candidate && !/\u0000/.test(candidate.slice(0, 2000))) {
          textContent = candidate;
        }
      } catch {}
    }
    if (!textContent) {
      try {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Read error'));
          reader.readAsDataURL(file);
        });
      } catch {}
    }
  }

  return {
    name: file.name,
    size: file.size,
    type: file.type || (isTextLike ? 'text/plain' : 'application/octet-stream'),
    url: dataUrl,
    dataUrl: dataUrl,
    textContent,
    width,
    height,
  };
}


export const ChatInput: React.FC<ChatInputProps> = ({
  onSend,
  searchMode,
  selectedModel,
  onSelectModel,
  placeholder = "Ask anything",
  agentMode = null,
  onSelectAgentMode,
  onOpenSkillsConnectors,
  onOpenSnapSolve,
  onOpenStudySpace,
  onOpenUrlReader,
}) => {
  const modelItems = useMemo<PromptInputModelItem[]>(
    () =>
      GROK_MODELS.map((m) => {
        const iconMeta = resolveModelIcon(`${m.id} ${m.name}`);
        return {
          id: m.id,
          name: m.name,
          icon: iconMeta.icon,
          invertDark: iconMeta.invertDark,
          supportsVision: m.supportsVision,
        };
      }),
    []
  );

  const handleSelectModelId = (modelId: string) => {
    const found = GROK_MODELS.find((m) => m.id === modelId);
    if (found) onSelectModel(found);
  };

  const handleFilesAdded = (files: File[]) => {
    if (!files || files.length === 0) return;
    const { model: bestModel, reason } = getBestModelForAttachments(files, selectedModel);
    if (reason !== 'keep' && bestModel && bestModel.id !== selectedModel.id) {
      onSelectModel(bestModel);
    }
  };

  const handlePromptSubmit = async (
    val: string,
    meta: { model: string; agent: AgentOrchestrationMode | null; attachments: File[] }
  ) => {
    const trimmed = val.trim();
    if (!trimmed && meta.attachments.length === 0) return;

    let processed: ChatAttachment[] | undefined;
    if (meta.attachments.length > 0) {
      processed = await Promise.all(
        meta.attachments.map((file) => processUploadedFile(file))
      );
    }

    onSend(trimmed, searchMode === "news" ? "news" : "organic", processed);
  };

  return (
    <div className="relative w-full flex justify-center">
      <PromptInput
        onSubmit={handlePromptSubmit}
        placeholder={placeholder}
        models={modelItems}
        selectedModelId={selectedModel.id}
        onSelectModelId={handleSelectModelId}
        onFilesAdded={handleFilesAdded}
        agentMode={agentMode}
        onSelectAgentMode={onSelectAgentMode}
        onOpenSkillsConnectors={onOpenSkillsConnectors}
        onOpenSnapSolve={onOpenSnapSolve}
        onOpenStudySpace={onOpenStudySpace}
        onOpenUrlReader={onOpenUrlReader ? () => onOpenUrlReader() : undefined}
        className="mx-auto"
      />
    </div>
  );
};

export default ChatInput;
