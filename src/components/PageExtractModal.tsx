import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Copy,
  Check,
  Download,
  Eye,
  FileText,
  Heart,
  Image as ImageIcon,
  Loader2,
  ExternalLink,
  MessageCircle,
  Music,
  Play,
  Printer,
  Repeat2,
  X,
  ChevronRight,
  ChevronDown,
  Search,
  ArrowUpRight,
  BookOpen,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { apiFetch, apiUrl } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { extractYouTubeIdFromInput } from '../lib/youtube';
import { CodeBlockSkeleton } from './Skeleton';
import { XMediaPlayer } from './XMediaPlayer';

const PeleDiagram = lazy(() =>
  import('./PeleDiagram').then((m) => ({ default: m.PeleDiagram }))
);
const PrismCodeBlock = lazy(() =>
  import('./PrismCodeBlock').then((m) => ({ default: m.PrismCodeBlock }))
);

interface ExtractedHeading {
  level: number;
  text: string;
  id: string;
}

interface ExtractedLink {
  text: string;
  url: string;
}

interface ExtractedMediaItem {
  type: 'photo' | 'video' | 'gif';
  url: string;
  thumbnailUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

interface ExtractedPageStats {
  stars?: number;
  forks?: number;
  language?: string;
  license?: string;
  topics?: string[];
  defaultBranch?: string;
  fileTree?: string[];
  languages?: Array<{ name: string; bytes: number; percent: number }>;
  arxivId?: string;
  authors?: string[];
  categories?: string[];
  score?: number;
  commentsCount?: number;
  videoId?: string;
  videoUrl?: string;
  authorAvatar?: string;
  verified?: boolean;
  mediaItems?: ExtractedMediaItem[];
  durationSec?: number;
  views?: number;
  likes?: number;
  reposts?: number;
  thumbnailUrl?: string;
  embedUrl?: string;
  subreddit?: string;
  handle?: string;
  pages?: number;
}

interface RecentExtractedEntry {
  url: string;
  title: string;
  sourceType: string;
}

const RECENT_EXTRACTS_STORAGE_KEY = 'kinich_url_reader_recent_v1';

export interface PageExtractModalProps {
  url: string | null;
  isOpen?: boolean;
  onClose: () => void;
  isDark?: boolean;
  selectedModelId?: string;
  onChatWithPage?: (
    url: string,
    title: string,
    extractedMarkdown: string,
    userQuestion?: string
  ) => void;
  onStudyPage?: (url: string, title: string, extractedMarkdown: string) => void;
}

const INSTACLOUD_API_BASE =
  'https://prod-main-zeno-api-c257d4-00gfx3c9932.compute.instacloud-edge.com';

async function callKinichEndpoint(path: string, init?: RequestInit): Promise<Response> {
  const isStaticHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.includes('vercel.app') ||
      window.location.hostname.includes('netlify.app'));
  if (isStaticHost) {
    return fetch(`${INSTACLOUD_API_BASE}${path}`, init);
  }
  try {
    const localRes = await fetch(path, init);
    const ct = localRes.headers.get('content-type') || '';
    if (
      (localRes.ok ||
        localRes.status === 400 ||
        localRes.status === 401 ||
        localRes.status === 403 ||
        localRes.status === 429) &&
      ct.includes('application/json')
    ) {
      return localRes;
    }
  } catch {}
  return fetch(`${INSTACLOUD_API_BASE}${path}`, init);
}

function resolveExtractedAssetUrl(
  rawUrl: string | undefined,
  basePageUrl: string,
  isImage: boolean
): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  ) {
    if (isImage && /^https?:\/\/github\.com\/[^/]+\/[^/]+\/blob\//i.test(trimmed)) {
      return trimmed
        .replace(/^https?:\/\/github\.com\//i, 'https://raw.githubusercontent.com/')
        .replace(/\/blob\//, '/');
    }
    return trimmed;
  }

  try {
    const parsedBase = new URL(basePageUrl);
    if (parsedBase.hostname === 'github.com' || parsedBase.hostname === 'www.github.com') {
      const parts = parsedBase.pathname.split('/').filter(Boolean);
      if (parts.length >= 2) {
        const owner = parts[0];
        const repo = parts[1].replace(/\.git$/i, '');
        let branch = 'HEAD';
        let subDir = '';

        if ((parts[2] === 'blob' || parts[2] === 'tree') && parts[3]) {
          branch = parts[3];
          if (parts.length > 4) {
            const rest = parts.slice(4);
            if (parts[2] === 'blob') rest.pop();
            subDir = rest.length > 0 ? `${rest.join('/')}/` : '';
          }
        }

        const cleanRel = trimmed.replace(/^\.\//, '').replace(/^\//, '');
        if (isImage) {
          return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${subDir}${cleanRel}`;
        }
        return `https://github.com/${owner}/${repo}/blob/${branch}/${subDir}${cleanRel}`;
      }
    }

    return new URL(trimmed, basePageUrl).toString();
  } catch {
    return trimmed;
  }
}

function formatSourceKindLabel(sourceType: string): string {
  switch (sourceType) {
    case 'youtube':
      return 'YouTube';
    case 'video':
      return 'Video';
    case 'social_x':
      return 'X Post';
    case 'social_reddit':
      return 'Reddit';
    case 'social_bluesky':
      return 'Bluesky';
    case 'social_post':
      return 'Social Post';
    case 'pdf':
      return 'PDF';
    case 'github_repo':
      return 'GitHub Repo';
    case 'github_file':
      return 'Source File';
    case 'github_issue':
      return 'GitHub Issue';
    case 'github_gist':
      return 'GitHub Gist';
    case 'arxiv':
      return 'arXiv Paper';
    case 'wikipedia':
      return 'Wikipedia';
    case 'hackernews':
      return 'Hacker News';
    case 'json':
      return 'JSON';
    case 'markdown':
      return 'Markdown';
    default:
      return 'Article';
  }
}

function formatCompactDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}

function formatCompactCount(num?: number): string {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1)}K`;
  return num.toLocaleString();
}

function formatDisplayDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 12);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function cleanAuthorDisplayName(rawAuthor: string, handle?: string): string {
  const cleaned = String(rawAuthor || '')
    .replace(/\s*\(@[^)]+\)\s*$/g, '')
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
    .trim();
  const hasReadable = /[A-Za-z0-9\p{L}\p{N}]/u.test(cleaned);
  if (hasReadable) return cleaned;
  if (handle) return `@${handle.replace(/^@+/, '')}`;
  return 'X User';
}

function extractXBodyFromMarkdown(md: string): string {
  if (!md) return '';
  const separatorIdx = md.indexOf('\n---\n');
  let body = separatorIdx >= 0 ? md.slice(separatorIdx + 5) : md;
  body = body
    .replace(/^\*\*Attached Video\*\*:\s*\[[^\]]*\]\([^)]*\)\s*$/gim, '')
    .replace(/^!\[[^\]]*\]\([^)]*\)\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return body;
}

function sanitizeVideoFilename(input: string): string {
  const clean = String(input || '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return clean || 'kinich-file';
}

function isRestrictedMediaHost(rawUrl: string): boolean {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('twimg.com') || h.includes('redd.it') || h.includes('tiktokcdn');
  } catch {
    return false;
  }
}

function resolveDisplayMediaUrl(rawUrl: string): string {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return isRestrictedMediaHost(rawUrl)
    ? apiUrl(`/api/media/stream?url=${encodeURIComponent(rawUrl)}`)
    : rawUrl;
}

function inferDownloadFormatFromUrl(rawUrl: string): 'mp4' | 'mp3' | 'image' | 'file' {
  const clean = String(rawUrl || '').split('?')[0].toLowerCase();
  if (/\.(mp3|m4a|wav|ogg|flac)$/.test(clean)) return 'mp3';
  if (/\.(mp4|webm|mov|m4v)$/.test(clean)) return 'mp4';
  if (/\.(jpg|jpeg|png|webp|gif|avif|svg)$/.test(clean)) return 'image';
  return 'file';
}

function isLikelyDirectFileUrl(rawUrl: string): boolean {
  const clean = String(rawUrl || '').split('?')[0].toLowerCase();
  return /\.(pdf|zip|gz|tar|docx|xlsx|pptx|csv|json|xml|txt|md|mp4|webm|mov|m4v|mp3|m4a|wav|ogg|flac|jpg|jpeg|png|webp|gif|avif|svg)$/.test(
    clean
  );
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
}

function escapeHtmlSafe(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeRecentTitle(rawTitle: string, url: string, sourceType?: string): string {
  const raw = String(rawTitle || '')
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
    .trim();

  // Fix legacy X titles like "◌ (@ewedunega) on X" or " (@ewedunega) on X"
  const xOnMatch = raw.match(/^(.*?)\s*\(@([A-Za-z0-9_]+)\)\s*on X$/i);
  if (xOnMatch) {
    const namePart = xOnMatch[1].trim();
    const handle = xOnMatch[2];
    const hasReadable = /[A-Za-z0-9\p{L}\p{N}]/u.test(namePart);
    return hasReadable ? `${namePart} · @${handle}` : `@${handle} on X`;
  }

  // Strip stray leading punctuation/combining marks if no readable start exists
  const cleaned = raw.replace(/^[^\p{L}\p{N}@]+/u, '').trim();
  if (cleaned) return cleaned;

  try {
    const u = new URL(url);
    if (sourceType === 'social_x') {
      const m = u.pathname.match(/^\/([A-Za-z0-9_]+)\/status/);
      if (m) return `@${m[1]} on X`;
    }
    return u.hostname.replace(/^www\./, '');
  } catch {
    return 'Untitled link';
  }
}

function getDisplayHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').split('/')[0] || '';
  }
}

function loadRecentExtracts(): RecentExtractedEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_EXTRACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.url === 'string' && /^https?:\/\//i.test(x.url))
      .map((x) => ({
        url: x.url,
        sourceType: typeof x.sourceType === 'string' ? x.sourceType : 'article',
        title: sanitizeRecentTitle(x.title, x.url, x.sourceType),
      }))
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveRecentExtract(entry: RecentExtractedEntry): RecentExtractedEntry[] {
  const cleanUrl = entry.url.split('#')[0];
  const cleanTitle = sanitizeRecentTitle(entry.title, cleanUrl, entry.sourceType);
  const prev = loadRecentExtracts().filter((item) => item.url !== cleanUrl);
  const next = [{ ...entry, url: cleanUrl, title: cleanTitle }, ...prev].slice(0, 8);
  try {
    localStorage.setItem(RECENT_EXTRACTS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export const PageExtractModal: React.FC<PageExtractModalProps> = ({
  url: initialUrl,
  isOpen = false,
  onClose,
  isDark = true,
  selectedModelId = 'deepseek-v4.1-flash:free',
  onChatWithPage,
  onStudyPage,
}) => {
  const [urlInput, setUrlInput] = useState<string>(initialUrl || '');
  const [activeUrl, setActiveUrl] = useState<string>(initialUrl || '');
  const [canonicalUrl, setCanonicalUrl] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [author, setAuthor] = useState<string>('');
  const [siteName, setSiteName] = useState<string>('');
  const [publishedTime, setPublishedTime] = useState<string>('');
  const [sourceType, setSourceType] = useState<string>('article');
  const [content, setContent] = useState<string>('');
  const [plainText, setPlainText] = useState<string>('');
  const [rawHtml, setRawHtml] = useState<string>('');
  const [headings, setHeadings] = useState<ExtractedHeading[]>([]);
  const [links, setLinks] = useState<ExtractedLink[]>([]);
  const [stats, setStats] = useState<ExtractedPageStats | undefined>(undefined);
  const [codeBlocksCount, setCodeBlocksCount] = useState<number>(0);
  const [serverWordCount, setServerWordCount] = useState<number>(0);
  const [serverReadTimeMin, setServerReadTimeMin] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'reader' | 'markdown' | 'outline' | 'links' | 'raw'>('reader');
  const [fontMode, setFontMode] = useState<'serif' | 'sans'>('serif');
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [showFileTree, setShowFileTree] = useState<boolean>(true);
  const [showVideoEmbed, setShowVideoEmbed] = useState<boolean>(false);
  const [cardDownloadState, setCardDownloadState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [activeDownloadKey, setActiveDownloadKey] = useState<string>('');
  const [headerDownloadOpen, setHeaderDownloadOpen] = useState<boolean>(false);
  const [linkFilter, setLinkFilter] = useState<string>('');
  const [duration, setDuration] = useState<number | null>(null);
  const [recentExtracts, setRecentExtracts] = useState<RecentExtractedEntry[]>(() =>
    loadRecentExtracts()
  );

  // AI Page Summarizer & Q&A state
  const [aiSummary, setAiSummary] = useState<string>('');
  const [isSummarizing, setIsSummarizing] = useState<boolean>(false);
  const [activeSummaryLens, setActiveSummaryLens] = useState<string>('');
  const [customQuestion, setCustomQuestion] = useState<string>('');

  const articleContainerRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  const handlePasteFromClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setUrlInput(text);
        if (/^https?:\/\//i.test(text) || /^[\w-]+\.[\w.-]+\//.test(text)) {
          fetchUrlContent(text);
        } else {
          urlInputRef.current?.focus();
        }
        return;
      }
    } catch {}
    urlInputRef.current?.focus();
  };

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
      setActiveUrl(initialUrl);
      fetchUrlContent(initialUrl);
    }
  }, [initialUrl]);

  const unwrapClientRedirectUrl = (raw: string): string => {
    try {
      let cur = new URL(raw);
      for (let i = 0; i < 3; i++) {
        const host = cur.hostname.toLowerCase().replace(/^www\./, '');
        const p = cur.pathname.toLowerCase();
        let next = '';
        if ((host === 'google.com' || /^google\.[a-z.]{2,6}$/.test(host)) && p === '/url') {
          next = cur.searchParams.get('url') || cur.searchParams.get('q') || '';
        } else if (host === 'duckduckgo.com' && p.startsWith('/l/')) {
          next = cur.searchParams.get('uddg') || '';
        } else if ((host === 'l.facebook.com' || host === 'lm.facebook.com') && p === '/l.php') {
          next = cur.searchParams.get('u') || '';
        } else if (host === 'out.reddit.com') {
          next = cur.searchParams.get('url') || '';
        } else if (host === 'youtube.com' && p === '/redirect') {
          next = cur.searchParams.get('q') || '';
        }
        if (!next) break;
        const decoded = /^https?:\/\//i.test(next) ? next : decodeURIComponent(next);
        if (!/^https?:\/\//i.test(decoded)) break;
        cur = new URL(decoded);
      }
      return cur.href;
    } catch {
      return raw;
    }
  };

  const fetchUrlContent = async (targetUrl: string) => {
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) return;
    const rawNormalized = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
    const normalizedUrl = unwrapClientRedirectUrl(rawNormalized);
    setUrlInput(normalizedUrl);
    setActiveUrl(normalizedUrl);
    setLoading(true);
    setError(null);
    setContent('');
    setPlainText('');
    setRawHtml('');
    setHeadings([]);
    setLinks([]);
    setStats(undefined);
    setShowVideoEmbed(false);
    setCardDownloadState('idle');
    setAiSummary('');
    setActiveSummaryLens('');
    setViewMode('reader');
    setDuration(null);

    const startTime = Date.now();
    const ytId = extractYouTubeIdFromInput(normalizedUrl);
    const isBoilerplateYouTubePayload = (payload: any): boolean => {
      if (!ytId || !payload) return false;
      const t = String(payload.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const md = String(payload.markdown || '').toLowerCase();
      if (payload.sourceType !== 'youtube' && !payload.stats?.embedUrl) return true;
      if (
        (t === '- youtube' || t === 'youtube') &&
        md.includes('enjoy the videos and music you love')
      ) {
        return true;
      }
      return false;
    };

    try {
      const authHeaders = await getAuthHeaders();
      const res = await callKinichEndpoint('/api/treg/extract', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ url: normalizedUrl }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && !isBoilerplateYouTubePayload(data)) {
        const extractedMd = data.markdown || 'No readable text could be extracted from this URL.';
        const resolvedTitle = data.title || new URL(normalizedUrl).hostname;
        setContent(extractedMd);
        setPlainText(data.plainText || '');
        setRawHtml(data.rawHtml || '');
        setTitle(resolvedTitle);
        setCanonicalUrl(data.canonicalUrl || normalizedUrl);
        setAuthor(data.author || '');
        setSiteName(data.siteName || new URL(normalizedUrl).hostname.replace(/^www\./, ''));
        setPublishedTime(data.publishedTime || '');
        setSourceType(data.sourceType || 'article');
        setHeadings(Array.isArray(data.headings) ? data.headings : []);
        setLinks(Array.isArray(data.links) ? data.links : []);
        setStats(data.stats || undefined);
        setCodeBlocksCount(typeof data.codeBlocksCount === 'number' ? data.codeBlocksCount : 0);
        setServerWordCount(typeof data.wordCount === 'number' ? data.wordCount : 0);
        setServerReadTimeMin(typeof data.readingTimeMin === 'number' ? data.readingTimeMin : 0);
        setDuration(data.durationMs || Date.now() - startTime);
        setRecentExtracts(
          saveRecentExtract({
            url: normalizedUrl,
            title: resolvedTitle,
            sourceType: data.sourceType || 'article',
          })
        );
        return;
      }

      // YouTube recovery path: Monid-backed /api/youtube/transcript -> fast oEmbed -> guaranteed playable card
      if (ytId) {
        const canonicalYt = `https://www.youtube.com/watch?v=${ytId}`;
        const thumbYt = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
        const embedYt = `https://www.youtube.com/embed/${ytId}`;
        let resolvedYtTitle = '';
        let resolvedYtAuthor = '';

        // 1. Try our Monid-backed YouTube transcript endpoint (bounded)
        try {
          const ytRes = await callKinichEndpoint('/api/youtube/transcript', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ url: canonicalYt, videoId: ytId }),
            signal: AbortSignal.timeout(9500),
          });
          const ytData = await ytRes.json().catch(() => null);
          if (ytData?.title && !/^-?\s*youtube$/i.test(String(ytData.title).trim())) {
            resolvedYtTitle = String(ytData.title).trim();
          }
          if (ytData?.author) resolvedYtAuthor = String(ytData.author).trim();
          if (
            ytRes.ok &&
            ytData?.success &&
            Array.isArray(ytData.segments) &&
            ytData.segments.length > 0
          ) {
            const ytTitle = resolvedYtTitle || `YouTube Video (${ytId})`;
            const ytAuthorLine = resolvedYtAuthor ? `**Channel**: ${resolvedYtAuthor}\n\n` : '';
            const transcriptBody = ytData.segments
              .map((s: any) => s.text || '')
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            const formattedMd = `# ${ytTitle}\n\n${ytAuthorLine}## Transcript\n\n${transcriptBody}`;
            setContent(formattedMd);
            setPlainText(transcriptBody);
            setTitle(ytTitle);
            setCanonicalUrl(canonicalYt);
            setAuthor(resolvedYtAuthor);
            setSiteName('YouTube');
            setSourceType('youtube');
            setStats({
              videoId: ytId,
              embedUrl: embedYt,
              thumbnailUrl: ytData.thumbnail || thumbYt,
              durationSec: ytData.durationSec || undefined,
            });
            setDuration(Date.now() - startTime);
            setRecentExtracts(
              saveRecentExtract({ url: normalizedUrl, title: ytTitle, sourceType: 'youtube' })
            );
            return;
          }
        } catch {}

        // 2. Fetch clean title/author from YouTube oEmbed if still missing
        if (!resolvedYtTitle) {
          try {
            const oRes = await fetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalYt)}&format=json`,
              { signal: AbortSignal.timeout(3000) }
            );
            if (oRes.ok) {
              const oData = await oRes.json();
              if (typeof oData?.title === 'string' && oData.title.trim()) {
                resolvedYtTitle = oData.title.trim();
              }
              if (typeof oData?.author_name === 'string' && oData.author_name.trim()) {
                resolvedYtAuthor = oData.author_name.trim();
              }
            }
          } catch {}
        }

        // 3. Guaranteed playable YouTube card (handles music/captionless videos cleanly)
        const finalYtTitle = resolvedYtTitle || `YouTube Video (${ytId})`;
        const channelLine = resolvedYtAuthor ? `**Channel**: ${resolvedYtAuthor}\n\n` : '';
        const noteBody =
          'The video is ready to play above. No spoken captions are available for this video.';
        const fallbackMd = `# ${finalYtTitle}\n\n${channelLine}## Video Notes\n\n${noteBody}`;
        setContent(fallbackMd);
        setPlainText(noteBody);
        setTitle(finalYtTitle);
        setCanonicalUrl(canonicalYt);
        setAuthor(resolvedYtAuthor);
        setSiteName('YouTube');
        setSourceType('youtube');
        setStats({
          videoId: ytId,
          embedUrl: embedYt,
          thumbnailUrl: thumbYt,
        });
        setDuration(Date.now() - startTime);
        setRecentExtracts(
          saveRecentExtract({ url: normalizedUrl, title: finalYtTitle, sourceType: 'youtube' })
        );
        return;
      }

      throw new Error(data?.error || data?.reason || 'Failed to extract content from URL');
    } catch (err: any) {
      setError(err.message || 'Could not extract URL content.');
    } finally {
      setLoading(false);
    }
  };

  const runPageAiAnalysis = async (
    lens: 'summary' | 'takeaways' | 'technical' | 'eli5' | 'custom',
    customPromptText?: string
  ) => {
    if (!content || isSummarizing) return;
    setIsSummarizing(true);
    setActiveSummaryLens(lens);

    const promptInstruction =
      lens === 'summary'
        ? 'Provide a crisp, high-signal Executive Summary (core thesis, key arguments, and conclusions) of this page.'
        : lens === 'takeaways'
        ? 'Extract a bulleted list of the top 7 concrete facts, quantitative metrics, and actionable takeaways from this page.'
        : lens === 'technical'
        ? 'Analyze the technical architecture, code structure, API design, or methodology described on this page.'
        : lens === 'eli5'
        ? 'Explain this page cleanly and intuitively from first principles with clear real-world analogies.'
        : customPromptText || customQuestion || 'Summarize this page.';

    try {
      const authHeaders = await getAuthHeaders();
      const res = await callKinichEndpoint('/api/chat', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: `Analyze the following extracted webpage (${activeUrl}):\n\nTitle: ${title}\n\nPage Content:\n${content.slice(
                0,
                14000
              )}\n\nTask: ${promptInstruction}`,
            },
          ],
          webSearch: false,
          searchMode: 'off',
          model: selectedModelId,
        }),
      });
      const data = await res.json();
      if (data?.success && data?.text) {
        setAiSummary(data.text);
      } else {
        throw new Error(data?.error || 'Failed to analyze page');
      }
    } catch (err: any) {
      setAiSummary(`Error generating analysis: ${err.message}`);
    } finally {
      setIsSummarizing(false);
    }
  };

  const jumpToHeading = (headingText: string) => {
    setViewMode('reader');
    setTimeout(() => {
      const root = articleContainerRef.current;
      if (!root) return;
      const target = Array.from(root.querySelectorAll('h1, h2, h3, h4')).find(
        (el) => el.textContent?.trim().toLowerCase() === headingText.trim().toLowerCase()
      );
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  if (!isOpen && !initialUrl) return null;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copySummaryToClipboard = () => {
    if (!aiSummary) return;
    navigator.clipboard.writeText(aiSummary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleDirectMediaDownload = async (
    mediaUrl: string,
    fileLabel: string,
    format: 'mp4' | 'mp3' | 'image' | 'file' = 'mp4',
    key = `${format}:${mediaUrl}`
  ) => {
    if (!mediaUrl || cardDownloadState === 'loading') return;
    setHeaderDownloadOpen(false);
    setCardDownloadState('loading');
    setActiveDownloadKey(key);
    const defaultExt =
      format === 'mp3'
        ? 'mp3'
        : format === 'image'
        ? 'jpg'
        : format === 'mp4'
        ? 'mp4'
        : (() => {
            const m = mediaUrl.split('?')[0].match(/\.([a-z0-9]{2,6})$/i);
            return m ? m[1].toLowerCase() : 'bin';
          })();
    const baseName = sanitizeVideoFilename(fileLabel);
    const fallbackFileName = `${baseName}.${defaultExt}`;
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/media/pull', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: canonicalUrl || activeUrl || mediaUrl,
          mediaUrl,
          format,
          filename: baseName,
        }),
      });
      if (!res.ok) throw new Error(`Proxy returned HTTP ${res.status}`);
      const cd = res.headers.get('content-disposition') || '';
      const serverNameMatch = cd.match(/filename="([^"]+)"/i);
      const finalFileName = serverNameMatch?.[1] || fallbackFileName;
      const blob = await res.blob();
      triggerBlobDownload(blob, finalFileName);
      setCardDownloadState('done');
      window.setTimeout(() => {
        setCardDownloadState('idle');
        setActiveDownloadKey('');
      }, 2200);
    } catch {
      if (format !== 'mp3') {
        try {
          const a = document.createElement('a');
          a.href = resolveDisplayMediaUrl(mediaUrl);
          a.download = fallbackFileName;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setCardDownloadState('done');
          window.setTimeout(() => {
            setCardDownloadState('idle');
            setActiveDownloadKey('');
          }, 2000);
          return;
        } catch {}
      }
      setCardDownloadState('error');
      window.setTimeout(() => {
        setCardDownloadState('idle');
        setActiveDownloadKey('');
      }, 2500);
    }
  };

  const handleContentExport = (kind: 'md' | 'txt' | 'json' | 'html' | 'print') => {
    setHeaderDownloadOpen(false);
    const baseName = sanitizeVideoFilename(title || siteName || 'kinich-page');
    if (kind === 'print') {
      window.print();
      return;
    }
    if (kind === 'md') {
      triggerBlobDownload(new Blob([content || ''], { type: 'text/markdown;charset=utf-8' }), `${baseName}.md`);
      return;
    }
    if (kind === 'txt') {
      triggerBlobDownload(
        new Blob([plainText || content || ''], { type: 'text/plain;charset=utf-8' }),
        `${baseName}.txt`
      );
      return;
    }
    if (kind === 'json') {
      const payload = {
        url: canonicalUrl || activeUrl,
        title,
        author,
        siteName,
        publishedTime,
        sourceType,
        wordCount,
        stats,
        headings,
        links,
        content,
        plainText,
      };
      triggerBlobDownload(
        new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
        `${baseName}.json`
      );
      return;
    }
    const safeTitle = escapeHtmlSafe(title || baseName);
    const safeBody = escapeHtmlSafe(plainText || content || '')
      .split(/\n{2,}/)
      .map((para) => `<p>${para.replace(/\n/g, '<br/>')}</p>`)
      .join('\n');
    const htmlDoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
  <style>body{font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.65;color:#111}h1{letter-spacing:-.02em}meta-row{color:#666;font-size:13px;display:block;margin-bottom:24px}</style>
</head>
<body>
  <h1>${safeTitle}</h1>
  <meta-row>${escapeHtmlSafe([author, siteName, publishedTime, canonicalUrl || activeUrl].filter(Boolean).join(' · '))}</meta-row>
  ${safeBody}
</body>
</html>`;
    triggerBlobDownload(new Blob([htmlDoc], { type: 'text/html;charset=utf-8' }), `${baseName}.html`);
  };

  const wordCount = serverWordCount || (content ? content.trim().split(/\s+/).length : 0);
  const readTimeMin = serverReadTimeMin || Math.max(1, Math.ceil(wordCount / 220));

  const renderMarkdownComponents = {
    a: ({ node, href, children, ...props }: any) => {
      const resolvedHref = resolveExtractedAssetUrl(href, activeUrl, false);
      return (
        <a
          {...props}
          href={resolvedHref}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-3 transition-opacity hover:opacity-80 break-words"
        >
          {children}
        </a>
      );
    },
    img: ({ node, src, alt, ...props }: any) => {
      const resolvedSrc = resolveExtractedAssetUrl(src, activeUrl, true);
      if (!resolvedSrc) return null;
      return (
        <img
          {...props}
          src={resolvedSrc}
          alt={alt || ''}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          className="max-w-full h-auto rounded-xl my-3 border border-black/10 dark:border-white/10"
        />
      );
    },
    table: ({ node, children, ...props }: any) => (
      <div className="my-4 w-full max-w-full overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
        <table {...props} className="w-full border-collapse text-left text-xs sm:text-sm">
          {children}
        </table>
      </div>
    ),
    pre: ({ node, children }: any) => {
      const child = React.Children.toArray(children)[0] as React.ReactElement<any>;
      const childClassName = child?.props?.className || '';
      const childContent = String(child?.props?.children ?? children ?? '').replace(/\n$/, '');
      if (
        childClassName.includes('language-mermaid') ||
        childClassName.includes('mermaid') ||
        childContent.startsWith('graph ') ||
        childContent.startsWith('flowchart ') ||
        childContent.startsWith('sequenceDiagram')
      ) {
        return (
          <Suspense fallback={<CodeBlockSkeleton isDark={isDark} />}>
            <PeleDiagram code={childContent} isDark={isDark} />
          </Suspense>
        );
      }
      const matchLang = /language-([\w+-]+)/.exec(childClassName || '');
      const lang = matchLang ? matchLang[1] : 'text';
      return (
        <Suspense fallback={<CodeBlockSkeleton isDark={isDark} />}>
          <PrismCodeBlock language={lang} code={childContent} isDark={isDark} />
        </Suspense>
      );
    },
    code: ({ node, className, children, ...props }: any) => {
      const text = String(children ?? '');
      const isInline = !className && !text.includes('\n');
      if (isInline) {
        return (
          <code
            {...props}
            className={`font-mono text-[0.84em] px-1.5 py-0.5 rounded break-words ${
              isDark
                ? 'bg-white/[0.08] text-neutral-100'
                : 'bg-black/[0.06] text-neutral-900'
            }`}
          >
            {children}
          </code>
        );
      }
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    },
  };

  const lensLabel =
    activeSummaryLens === 'takeaways'
      ? 'Key Takeaways'
      : activeSummaryLens === 'technical'
      ? 'Architecture & Methodology'
      : activeSummaryLens === 'eli5'
      ? 'Simple Breakdown'
      : activeSummaryLens === 'custom'
      ? 'Page Q&A'
      : 'Executive Summary';

  const filteredLinks = links.filter(
    (l) =>
      !linkFilter.trim() ||
      l.text.toLowerCase().includes(linkFilter.toLowerCase()) ||
      l.url.toLowerCase().includes(linkFilter.toLowerCase())
  );

  const fontSizeClass =
    fontScale === 'sm'
      ? 'text-[14px]'
      : fontScale === 'lg'
      ? 'text-[17px]'
      : 'text-[15.25px]';

  const borderHairline = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const mutedText = isDark ? 'text-neutral-400' : 'text-neutral-500';

  const gitHubOwnerRepoMatch =
    sourceType === 'github_repo'
      ? (canonicalUrl || activeUrl).match(/github\.com\/([^/]+)\/([^/]+)/i)
      : null;

  const viewTabs: Array<{ id: typeof viewMode; label: string }> = [
    { id: 'reader', label: 'Reader' },
    { id: 'markdown', label: 'Markdown' },
    ...(headings.length > 0 ? [{ id: 'outline' as const, label: 'Outline' }] : []),
    ...(links.length > 0 ? [{ id: 'links' as const, label: 'Links' }] : []),
    { id: 'raw', label: 'Raw' },
  ];

  // Resolve inline video & photo media from structured stats (with markdown fallback for older cached payloads)
  const videoMediaItems: ExtractedMediaItem[] = (() => {
    if (stats?.mediaItems && stats.mediaItems.length > 0) {
      const vids = stats.mediaItems.filter((m) => m.type === 'video' || m.type === 'gif');
      if (vids.length > 0) return vids;
    }
    if (stats?.videoUrl) {
      return [
        {
          type: 'video',
          url: stats.videoUrl,
          thumbnailUrl: stats.thumbnailUrl,
          durationSec: stats.durationSec,
        },
      ];
    }
    const mdVideoMatch = content.match(
      /\*\*Attached Video\*\*:\s*\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i
    );
    if (mdVideoMatch?.[1]) {
      return [
        {
          type: 'video',
          url: mdVideoMatch[1],
          thumbnailUrl: stats?.thumbnailUrl,
          durationSec: stats?.durationSec,
        },
      ];
    }
    return [];
  })();

  const photoMediaItems: ExtractedMediaItem[] = (stats?.mediaItems || []).filter(
    (m) => m.type === 'photo'
  );
  const primaryVideoUrl = videoMediaItems[0]?.url || '';
  const xHandle = (
    stats?.handle ||
    (canonicalUrl || activeUrl).match(/x\.com\/([^/]+)\/status/i)?.[1] ||
    ''
  ).replace(/^@+/, '');
  const xDisplayName = cleanAuthorDisplayName(author, xHandle);
  const xBodyMarkdown = sourceType === 'social_x' ? extractXBodyFromMarkdown(content) : '';
  const headerDisplayTitle =
    sourceType === 'social_x' && xHandle
      ? `${xDisplayName !== `@${xHandle}` ? xDisplayName : ''} @${xHandle}`.trim()
      : title || 'Reader';

  const exampleLinks: Array<{ title: string; subtitle: string; domain: string; url: string }> = [
    {
      title: 'But what is a neural network?',
      subtitle: '3Blue1Brown',
      domain: 'youtube.com',
      url: 'https://www.youtube.com/watch?v=aircAruvnKk',
    },
    {
      title: 'karpathy/nanoGPT',
      subtitle: 'Repository',
      domain: 'github.com',
      url: 'https://github.com/karpathy/nanoGPT',
    },
    {
      title: 'r/MachineLearning',
      subtitle: 'Community',
      domain: 'reddit.com',
      url: 'https://www.reddit.com/r/MachineLearning',
    },
    {
      title: 'Attention Is All You Need',
      subtitle: 'arXiv paper',
      domain: 'arxiv.org',
      url: 'https://arxiv.org/abs/1706.03762',
    },
  ];

  return (
    <div
      className={`fixed inset-0 z-50 w-full h-[100dvh] flex flex-col overflow-hidden transition-colors ${
        isDark ? 'bg-[#09090b] text-[#fafafa]' : 'bg-white text-[#09090b]'
      }`}
      style={{ fontFamily: "'DM Sans', var(--font-sans)" }}
    >
      {/* Minimal Flat Header (Zero Scrim / Zero Blur / Zero Unused Icons) */}
      <header className="shrink-0 z-20 bg-transparent">
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              className={`-ml-2 size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark
                  ? 'hover:bg-white/[0.08] text-neutral-200 hover:text-white'
                  : 'hover:bg-black/[0.05] text-neutral-700 hover:text-[#09090b]'
              }`}
              title="Back"
              aria-label="Back"
            >
              <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={1.85} />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-[15px] font-semibold tracking-[-0.02em] truncate">
                  {headerDisplayTitle}
                </h1>
                {content && wordCount > 0 && sourceType !== 'social_x' && (
                  <span
                    className={`hidden md:inline-block text-xs tabular-nums shrink-0 ${mutedText}`}
                  >
                    {readTimeMin} min
                  </span>
                )}
              </div>
            </div>
          </div>

          {content && (
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Editorial Font Style & Size Controls (desktop) */}
              <div className="hidden md:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFontMode((m) => (m === 'serif' ? 'sans' : 'serif'))}
                  className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                      : 'text-neutral-600 hover:text-black hover:bg-black/[0.04]'
                  }`}
                  title={fontMode === 'serif' ? 'Switch to Sans' : 'Switch to Serif'}
                >
                  {fontMode === 'serif' ? 'Serif' : 'Sans'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFontScale((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'))
                  }
                  className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                      : 'text-neutral-600 hover:text-black hover:bg-black/[0.04]'
                  }`}
                  title="Cycle text size"
                >
                  Aa
                </button>
              </div>

              {/* Desktop View Switcher */}
              <div
                className={`hidden sm:inline-flex items-center p-0.5 rounded-lg border ${
                  isDark
                    ? 'bg-[#121215] border-white/[0.08]'
                    : 'bg-[#f4f4f5] border-black/[0.06]'
                }`}
              >
                {viewTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      viewMode === tab.id
                        ? isDark
                          ? 'bg-white text-black'
                          : 'bg-[#09090b] text-white'
                        : isDark
                        ? 'text-neutral-400 hover:text-white'
                        : 'text-neutral-600 hover:text-black'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setHeaderDownloadOpen((v) => !v)}
                  disabled={loading}
                  className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                    isDark
                      ? 'hover:bg-white/[0.08] text-neutral-300 hover:text-white'
                      : 'hover:bg-black/[0.05] text-neutral-700 hover:text-[#09090b]'
                  }`}
                  title="Download"
                  aria-label="Download options"
                >
                  {cardDownloadState === 'loading' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" strokeWidth={1.8} />
                  )}
                </button>

                {headerDownloadOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close download menu"
                      onClick={() => setHeaderDownloadOpen(false)}
                      className="fixed inset-0 z-40 cursor-default"
                    />
                    <div
                      className={`absolute right-0 top-10 z-50 w-52 py-1.5 rounded-xl border shadow-xl text-xs ${
                        isDark
                          ? 'bg-[#121215] border-white/[0.12] text-neutral-100'
                          : 'bg-white border-black/[0.1] text-[#09090b]'
                      }`}
                    >
                      {(primaryVideoUrl || stats?.thumbnailUrl || isLikelyDirectFileUrl(activeUrl)) && (
                        <>
                          {primaryVideoUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDirectMediaDownload(
                                    primaryVideoUrl,
                                    `${xHandle || title || 'video'}`,
                                    'mp4',
                                    'header:mp4'
                                  )
                                }
                                className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                                  isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                                }`}
                              >
                                <Download className="w-3.5 h-3.5 opacity-75" />
                                <span>Video (MP4)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDirectMediaDownload(
                                    primaryVideoUrl,
                                    `${xHandle || title || 'audio'}`,
                                    'mp3',
                                    'header:mp3'
                                  )
                                }
                                className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                                  isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                                }`}
                              >
                                <Music className="w-3.5 h-3.5 opacity-75" />
                                <span>Audio (MP3)</span>
                              </button>
                            </>
                          )}
                          {(photoMediaItems[0]?.url || stats?.thumbnailUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDirectMediaDownload(
                                  photoMediaItems[0]?.url || stats?.thumbnailUrl || '',
                                  `${xHandle || title || 'cover'}-image`,
                                  'image',
                                  'header:image'
                                )
                              }
                              className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                                isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                              }`}
                            >
                              <ImageIcon className="w-3.5 h-3.5 opacity-75" />
                              <span>Image / cover</span>
                            </button>
                          )}
                          {isLikelyDirectFileUrl(activeUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDirectMediaDownload(
                                  activeUrl,
                                  title || 'download',
                                  inferDownloadFormatFromUrl(activeUrl),
                                  'header:original'
                                )
                              }
                              className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                                isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                              }`}
                            >
                              <Download className="w-3.5 h-3.5 opacity-75" />
                              <span>Original file</span>
                            </button>
                          )}
                          <div className={`my-1 border-t ${borderHairline}`} />
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleContentExport('md')}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 opacity-75" />
                        <span>Markdown (.md)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleContentExport('txt')}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 opacity-75" />
                        <span>Plain text (.txt)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleContentExport('json')}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 opacity-75" />
                        <span>JSON (.json)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleContentExport('html')}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 opacity-75" />
                        <span>HTML (.html)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleContentExport('print')}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer ${
                          isDark ? 'hover:bg-white/[0.07]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <Printer className="w-3.5 h-3.5 opacity-75" />
                        <span>Print / PDF</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={copyToClipboard}
                disabled={loading}
                className={`size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark
                    ? 'hover:bg-white/[0.08] text-neutral-300 hover:text-white'
                    : 'hover:bg-black/[0.05] text-neutral-700 hover:text-[#09090b]'
                }`}
                title="Copy Markdown"
                aria-label="Copy Markdown"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" strokeWidth={1.8} />}
              </button>

              {activeUrl && (
                <a
                  href={activeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`size-9 rounded-full flex items-center justify-center transition-colors ${
                    isDark
                      ? 'hover:bg-white/[0.08] text-neutral-300 hover:text-white'
                      : 'hover:bg-black/[0.05] text-neutral-700 hover:text-[#09090b]'
                  }`}
                  title="Open original"
                  aria-label="Open original"
                >
                  <ExternalLink className="w-4 h-4" strokeWidth={1.8} />
                </a>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin">
        <main className="w-full max-w-2xl mx-auto px-4 sm:px-6 pt-3 pb-10 min-w-0">
          {/* Clean Single-Frame URL Input */}
          <div
            className={`flex items-center gap-1.5 pl-4 pr-1.5 py-1.5 mb-6 rounded-2xl border transition-colors ${
              isDark
                ? 'bg-[#121215] border-white/[0.1] focus-within:border-white/[0.3]'
                : 'bg-[#f7f7f8] border-black/[0.08] focus-within:bg-white focus-within:border-black/[0.28]'
            }`}
          >
            <input
              ref={urlInputRef}
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchUrlContent(urlInput);
              }}
              placeholder="Paste a link"
              aria-label="URL to read"
              className={`flex-1 min-w-0 bg-transparent py-2 text-[14.5px] font-normal tracking-[-0.01em] outline-none ${
                isDark
                  ? 'text-white placeholder-neutral-500'
                  : 'text-[#09090b] placeholder-neutral-400'
              }`}
            />

            {urlInput.trim() ? (
              <>
                <button
                  type="button"
                  onClick={() => setUrlInput('')}
                  aria-label="Clear link"
                  className={`size-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    isDark
                      ? 'text-neutral-400 hover:text-white hover:bg-white/[0.08]'
                      : 'text-neutral-500 hover:text-black hover:bg-black/[0.06]'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => fetchUrlContent(urlInput)}
                  disabled={loading}
                  className={`h-9 px-4 rounded-xl text-[13px] font-semibold tracking-[-0.01em] transition-colors cursor-pointer shrink-0 disabled:opacity-45 ${
                    isDark
                      ? 'bg-white text-black hover:bg-neutral-200'
                      : 'bg-[#09090b] text-white hover:bg-neutral-800'
                  }`}
                >
                  {loading ? 'Loading' : 'Open'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                className={`h-9 px-3.5 rounded-xl text-[13px] font-medium transition-colors cursor-pointer shrink-0 ${
                  isDark
                    ? 'bg-white/[0.08] text-neutral-100 hover:bg-white/[0.14]'
                    : 'bg-black/[0.06] text-neutral-800 hover:bg-black/[0.1]'
                }`}
              >
                Paste
              </button>
            )}
          </div>

          {/* Mobile View Switcher (uncrowded, full-width, zero clipping) */}
          {content && !loading && (
            <div className="sm:hidden mb-3.5 flex items-center gap-1 overflow-x-auto scrollbar-none">
              <div
                className={`inline-flex items-center p-0.5 rounded-lg border shrink-0 ${
                  isDark
                    ? 'bg-[#121215] border-white/[0.08]'
                    : 'bg-[#f4f4f5] border-black/[0.08]'
                }`}
              >
                {viewTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      viewMode === tab.id
                        ? isDark
                          ? 'bg-white text-black'
                          : 'bg-[#09090b] text-white'
                        : isDark
                        ? 'text-neutral-400 hover:text-white'
                        : 'text-neutral-600 hover:text-black'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Action Lenses + Question + Study/Chat Bridge */}
          {content && !loading && (
            <div className="mb-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'summary', label: 'Summary' },
                      { id: 'takeaways', label: 'Takeaways' },
                      { id: 'technical', label: 'Architecture' },
                      { id: 'eli5', label: 'Simple' },
                    ] as const
                  ).map((item) => {
                    const isActive =
                      activeSummaryLens === item.id && (Boolean(aiSummary) || isSummarizing);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => runPageAiAnalysis(item.id)}
                        disabled={isSummarizing}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? isDark
                              ? 'bg-white text-black border-white'
                              : 'bg-[#09090b] text-white border-[#09090b]'
                            : isDark
                            ? 'bg-transparent border-white/[0.1] text-neutral-300 hover:text-white hover:border-white/[0.22]'
                            : 'bg-transparent border-black/[0.1] text-neutral-700 hover:text-black hover:border-black/[0.22]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  {onStudyPage && (
                    <button
                      type="button"
                      onClick={() => {
                        onStudyPage(activeUrl, title, content);
                        onClose();
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isDark
                          ? 'bg-transparent border-white/[0.12] text-white hover:bg-white/[0.06]'
                          : 'bg-transparent border-black/[0.12] text-[#09090b] hover:bg-black/[0.04]'
                      }`}
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Study</span>
                    </button>
                  )}
                  {onChatWithPage && (
                    <button
                      type="button"
                      onClick={() => {
                        onChatWithPage(activeUrl, title, content);
                        onClose();
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isDark
                          ? 'bg-[#121215] border-white/[0.12] text-white hover:bg-white/[0.08]'
                          : 'bg-[#f4f4f5] border-black/[0.12] text-[#09090b] hover:bg-black/[0.06]'
                      }`}
                    >
                      Continue in Chat
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customQuestion.trim()) {
                      runPageAiAnalysis('custom', customQuestion);
                      setCustomQuestion('');
                    }
                  }}
                  placeholder="Ask anything about this page..."
                  className={`flex-1 min-w-0 px-3.5 py-2 rounded-xl border text-xs outline-none transition-colors ${
                    isDark
                      ? 'bg-[#121215] border-white/[0.08] text-white placeholder-neutral-500 focus:border-white/[0.22]'
                      : 'bg-[#f4f4f5] border-black/[0.08] text-[#09090b] placeholder-neutral-400 focus:border-black/[0.22]'
                  }`}
                />
                {customQuestion.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      runPageAiAnalysis('custom', customQuestion);
                      setCustomQuestion('');
                    }}
                    disabled={isSummarizing}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      isDark
                        ? 'bg-white text-black hover:bg-neutral-200'
                        : 'bg-[#09090b] text-white hover:bg-neutral-800'
                    }`}
                  >
                    Ask
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Active AI Synthesis Output */}
          {(isSummarizing || aiSummary) && (
            <section
              className={`mb-6 p-4 sm:p-5 rounded-2xl border min-w-0 ${
                isDark
                  ? 'bg-[#121215] border-white/[0.1]'
                  : 'bg-[#f8f8fa] border-black/[0.1]'
              }`}
            >
              <div className={`flex items-center justify-between gap-2 pb-2.5 mb-3 border-b ${borderHairline}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold tracking-tight truncate">
                    {lensLabel}
                  </span>
                  {isSummarizing && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin opacity-70 shrink-0" />
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {aiSummary && !isSummarizing && (
                    <button
                      type="button"
                      onClick={copySummaryToClipboard}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        isDark
                          ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                          : 'text-neutral-600 hover:text-black hover:bg-black/[0.05]'
                      }`}
                    >
                      {copiedSummary ? 'Copied' : 'Copy'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAiSummary('');
                      setActiveSummaryLens('');
                    }}
                    className={`p-1 rounded-md transition-colors cursor-pointer ${
                      isDark
                        ? 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                        : 'text-neutral-500 hover:text-black hover:bg-black/[0.05]'
                    }`}
                    title="Dismiss synthesis"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isSummarizing && !aiSummary ? (
                <div className="py-5 flex items-center gap-2 text-xs opacity-75">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>Synthesizing page content...</span>
                </div>
              ) : (
                <div className="prose-grok max-w-none min-w-0 text-xs sm:text-sm leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
                    rehypePlugins={[rehypeKatex]}
                    components={renderMarkdownComponents}
                  >
                    {aiSummary}
                  </ReactMarkdown>
                </div>
              )}
            </section>
          )}

          {/* Loading State */}
          {loading && (
            <div className="py-20 flex flex-col items-center justify-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin opacity-70" />
              <p className={`text-xs font-medium ${mutedText}`}>
                Extracting structured content...
              </p>
            </div>
          )}

          {/* Error State */}
          {error && !loading && (
            <div
              className={`p-4 rounded-xl border text-xs sm:text-sm space-y-1 ${
                isDark
                  ? 'bg-[#121215] border-white/[0.1] text-white'
                  : 'bg-[#f4f4f5] border-black/[0.1] text-[#09090b]'
              }`}
            >
              <p className="font-semibold">Unable to extract URL</p>
              <p className={isDark ? 'text-neutral-400' : 'text-neutral-600'}>{error}</p>
            </div>
          )}

          {/* Clean Utility-First Empty State (Zero Pills / Zero Marketing Slogans) */}
          {!loading && !error && !content && (
            <div className="space-y-8 pt-1">
              {recentExtracts.length > 0 && (
                <section>
                  <div className="flex items-center justify-between pb-2.5">
                    <h2 className={`text-[13px] font-medium tracking-[-0.01em] ${mutedText}`}>
                      Recent
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.removeItem(RECENT_EXTRACTS_STORAGE_KEY);
                        setRecentExtracts([]);
                      }}
                      className={`text-[13px] cursor-pointer transition-colors ${
                        isDark
                          ? 'text-neutral-500 hover:text-neutral-200'
                          : 'text-neutral-400 hover:text-neutral-900'
                      }`}
                    >
                      Clear
                    </button>
                  </div>
                  <div
                    className={`border-t border-b divide-y ${borderHairline} ${
                      isDark ? 'divide-white/[0.07]' : 'divide-black/[0.06]'
                    }`}
                  >
                    {recentExtracts.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => fetchUrlContent(item.url)}
                        className={`w-full py-3.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer group ${
                          isDark ? 'active:bg-white/[0.03]' : 'active:bg-black/[0.02]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-[15px] font-medium tracking-[-0.015em] leading-snug truncate">
                            {item.title}
                          </div>
                          <div className={`text-[13px] truncate ${mutedText}`}>
                            {formatSourceKindLabel(item.sourceType)} · {getDisplayHost(item.url)}
                          </div>
                        </div>
                        <ArrowUpRight
                          className={`w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
                            isDark ? 'text-neutral-600 group-hover:text-neutral-300' : 'text-neutral-300 group-hover:text-neutral-700'
                          }`}
                          strokeWidth={1.75}
                        />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section>
                <div className="pb-2.5">
                  <h2 className={`text-[13px] font-medium tracking-[-0.01em] ${mutedText}`}>
                    Examples
                  </h2>
                </div>
                <div
                  className={`border-t border-b divide-y ${borderHairline} ${
                    isDark ? 'divide-white/[0.07]' : 'divide-black/[0.06]'
                  }`}
                >
                  {exampleLinks.map((sample) => (
                    <button
                      key={sample.url}
                      type="button"
                      onClick={() => {
                        setUrlInput(sample.url);
                        fetchUrlContent(sample.url);
                      }}
                      className={`w-full py-3.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer group ${
                        isDark ? 'active:bg-white/[0.03]' : 'active:bg-black/[0.02]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium tracking-[-0.015em] leading-snug truncate">
                          {sample.title}
                        </div>
                        <div className={`text-[13px] truncate ${mutedText}`}>
                          {sample.subtitle}
                        </div>
                      </div>
                      <span
                        className={`text-[12.5px] shrink-0 transition-colors ${
                          isDark
                            ? 'text-neutral-500 group-hover:text-neutral-200'
                            : 'text-neutral-400 group-hover:text-neutral-900'
                        }`}
                      >
                        {sample.domain}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Extracted Content Views */}
          {!loading && !error && content && (
            <article ref={articleContainerRef} className="min-w-0 max-w-full pb-12">
              {/* Clean Unboxed Typographic Metadata Strip (omitted on native X Post Card view) */}
              {!(viewMode === 'reader' && sourceType === 'social_x') && (
                <div
                  className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono pb-3.5 mb-5 border-b ${mutedText} ${borderHairline}`}
                >
                  <span>{formatSourceKindLabel(sourceType)}</span>
                  {siteName && (
                    <>
                      <span>·</span>
                      <span>{siteName}</span>
                    </>
                  )}
                  {author && (
                    <>
                      <span>·</span>
                      <span className="truncate max-w-[180px]">{author}</span>
                    </>
                  )}
                  {publishedTime && (
                    <>
                      <span>·</span>
                      <span>{publishedTime.slice(0, 10)}</span>
                    </>
                  )}
                  {stats?.durationSec && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{formatCompactDuration(stats.durationSec)}</span>
                    </>
                  )}
                  {typeof stats?.pages === 'number' && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{stats.pages} pages</span>
                    </>
                  )}
                  {typeof stats?.views === 'number' && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{formatCompactCount(stats.views)} views</span>
                    </>
                  )}
                  {typeof stats?.likes === 'number' && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{formatCompactCount(stats.likes)} likes</span>
                    </>
                  )}
                  <span>·</span>
                  <span className="tabular-nums">{wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}</span>
                  <span>·</span>
                  <span className="tabular-nums">{readTimeMin} min read</span>
                  {codeBlocksCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{codeBlocksCount} code</span>
                    </>
                  )}
                  {duration !== null && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{duration}ms</span>
                    </>
                  )}
                </div>
              )}

              {/* Direct Inline X-Style Video Player for Non-X Video URLs (Reddit, TikTok, HTML5 video) */}
              {viewMode === 'reader' && sourceType !== 'social_x' && videoMediaItems.length > 0 && (
                <div className="mb-6 space-y-2.5">
                  {videoMediaItems.map((m, idx) => (
                    <XMediaPlayer
                      key={`${m.url}-${idx}`}
                      src={m.url}
                      poster={m.thumbnailUrl || stats?.thumbnailUrl}
                      sourcePageUrl={canonicalUrl || activeUrl}
                      title={title || `video-${idx + 1}`}
                      durationHintSec={m.durationSec || stats?.durationSec}
                      isGif={m.type === 'gif'}
                    />
                  ))}
                  {primaryVideoUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className={`text-[11px] font-mono ${mutedText}`}>
                        {stats?.durationSec
                          ? `HD Stream · ${formatCompactDuration(stats.durationSec)}`
                          : 'HD Stream ready'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleDirectMediaDownload(primaryVideoUrl, title || 'video', 'mp4', 'video:mp4')
                          }
                          disabled={cardDownloadState === 'loading'}
                          className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-60 ${
                            isDark
                              ? 'bg-white text-black border-white hover:bg-neutral-200'
                              : 'bg-[#09090b] text-white border-[#09090b] hover:bg-neutral-800'
                          }`}
                        >
                          {cardDownloadState === 'loading' && activeDownloadKey === 'video:mp4' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : cardDownloadState === 'done' && activeDownloadKey === 'video:mp4' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>MP4</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDirectMediaDownload(primaryVideoUrl, title || 'audio', 'mp3', 'video:mp3')
                          }
                          disabled={cardDownloadState === 'loading'}
                          className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-60 ${
                            isDark
                              ? 'bg-transparent text-white border-white/[0.16] hover:bg-white/[0.08]'
                              : 'bg-transparent text-[#09090b] border-black/[0.14] hover:bg-black/[0.05]'
                          }`}
                        >
                          {cardDownloadState === 'loading' && activeDownloadKey === 'video:mp3' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : cardDownloadState === 'done' && activeDownloadKey === 'video:mp3' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Music className="w-3.5 h-3.5" />
                          )}
                          <span>MP3</span>
                        </button>
                        {stats?.thumbnailUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              handleDirectMediaDownload(
                                stats.thumbnailUrl!,
                                `${title || 'video'}-cover`,
                                'image',
                                'video:image'
                              )
                            }
                            disabled={cardDownloadState === 'loading'}
                            className={`h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-60 ${
                              isDark
                                ? 'bg-transparent text-white border-white/[0.16] hover:bg-white/[0.08]'
                                : 'bg-transparent text-[#09090b] border-black/[0.14] hover:bg-black/[0.05]'
                            }`}
                          >
                            {cardDownloadState === 'loading' && activeDownloadKey === 'video:image' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5" />
                            )}
                            <span>Image</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* X-Style Poster Preview / Live Iframe for YouTube & Embed-Only Videos */}
              {viewMode === 'reader' &&
                sourceType !== 'social_x' &&
                videoMediaItems.length === 0 &&
                stats?.embedUrl && (
                  <div
                    className={`mb-6 relative rounded-2xl overflow-hidden border aspect-video bg-black ${borderHairline}`}
                  >
                    {showVideoEmbed ? (
                      <iframe
                        src={`${stats.embedUrl}${stats.embedUrl.includes('?') ? '&' : '?'}autoplay=1`}
                        title={title || 'Embedded video'}
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowVideoEmbed(true)}
                        className="group relative w-full h-full flex items-center justify-center cursor-pointer"
                        aria-label="Play video"
                      >
                        {stats.thumbnailUrl && (
                          <img
                            src={stats.thumbnailUrl}
                            alt={title || 'Video preview'}
                            className="absolute inset-0 w-full h-full object-cover opacity-85 transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        )}
                        <div className="relative z-10 size-15 rounded-full bg-white/95 text-black border-2 border-white shadow-[0_8px_32px_rgba(0,0,0,0.45)] flex items-center justify-center transition-transform duration-150 group-hover:scale-105 active:scale-95">
                          <Play className="w-6 h-6 fill-current ml-0.5" />
                        </div>
                        {stats.durationSec && (
                          <span className="absolute bottom-3 left-3 z-10 px-2 py-0.5 rounded-md bg-black/75 text-white font-mono text-[11px] font-medium tabular-nums">
                            {formatCompactDuration(stats.durationSec)}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                )}

              {/* GitHub Specialist Telemetry & Interactive File Tree */}
              {sourceType === 'github_repo' && stats && (
                <div
                  className={`mb-6 p-3.5 rounded-xl border space-y-2.5 ${
                    isDark ? 'bg-[#121215] border-white/[0.08]' : 'bg-[#f8f8fa] border-black/[0.08]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                      {typeof stats.stars === 'number' && (
                        <span>{stats.stars.toLocaleString()} stars</span>
                      )}
                      {typeof stats.forks === 'number' && (
                        <span>{stats.forks.toLocaleString()} forks</span>
                      )}
                      {stats.license && <span>{stats.license}</span>}
                      {stats.defaultBranch && <span>branch:{stats.defaultBranch}</span>}
                    </div>
                    {stats.fileTree && stats.fileTree.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowFileTree((v) => !v)}
                        className={`text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${mutedText} hover:text-current`}
                      >
                        {showFileTree ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                        <span>Files ({stats.fileTree.length})</span>
                      </button>
                    )}
                  </div>

                  {stats.languages && stats.languages.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                      {stats.languages.map((lang) => (
                        <span key={lang.name} className={mutedText}>
                          {lang.name} {lang.percent}%
                        </span>
                      ))}
                    </div>
                  )}

                  {showFileTree && stats.fileTree && stats.fileTree.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 pt-1">
                      {stats.fileTree.slice(0, 24).map((entry) => {
                        const cleanName = entry.replace(/^[📁📄]\s*/, '');
                        const isDir = entry.startsWith('📁');
                        const targetHref = gitHubOwnerRepoMatch
                          ? `https://github.com/${gitHubOwnerRepoMatch[1]}/${gitHubOwnerRepoMatch[2]}/${
                              isDir ? 'tree' : 'blob'
                            }/${stats.defaultBranch || 'main'}/${cleanName}`
                          : '';
                        return (
                          <button
                            key={entry}
                            type="button"
                            onClick={() => targetHref && fetchUrlContent(targetHref)}
                            className={`text-left px-2 py-1 rounded-md font-mono text-[11px] truncate transition-colors cursor-pointer ${
                              isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.05]'
                            }`}
                            title={`Inspect ${cleanName}`}
                          >
                            {entry}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* View 1: Reader (Native X Post Card for X URLs, Editorial Reader for everything else) */}
              {viewMode === 'reader' && sourceType === 'social_x' ? (
                <div
                  className={`max-w-xl mx-auto rounded-2xl border p-4 sm:p-5 space-y-4 ${
                    isDark
                      ? 'bg-[#0e0e11] border-white/[0.1]'
                      : 'bg-white border-black/[0.1]'
                  }`}
                >
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {stats?.authorAvatar ? (
                        <img
                          src={resolveDisplayMediaUrl(stats.authorAvatar)}
                          alt={xDisplayName}
                          className="size-10 rounded-full object-cover border border-black/10 dark:border-white/10 shrink-0"
                        />
                      ) : (
                        <div
                          className={`size-10 rounded-full flex items-center justify-center text-sm font-semibold shrink-0 ${
                            isDark
                              ? 'bg-white text-black'
                              : 'bg-[#09090b] text-white'
                          }`}
                        >
                          {(xHandle || xDisplayName || 'X').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-[14px] font-semibold tracking-tight truncate">
                            {xDisplayName}
                          </span>
                          {stats?.verified && (
                            <BadgeCheck className="w-4 h-4 shrink-0 fill-current text-neutral-900 dark:text-white" />
                          )}
                        </div>
                        <div className={`text-xs font-mono truncate ${mutedText}`}>
                          @{xHandle || 'x'}
                          {publishedTime ? ` · ${formatDisplayDate(publishedTime)}` : ''}
                        </div>
                      </div>
                    </div>

                    <a
                      href={canonicalUrl || activeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`size-8 rounded-full border inline-flex items-center justify-center transition-colors shrink-0 ${
                        isDark
                          ? 'border-white/[0.1] text-neutral-300 hover:text-white hover:bg-white/[0.06]'
                          : 'border-black/[0.1] text-neutral-600 hover:text-black hover:bg-black/[0.04]'
                      }`}
                      title="View original post on X"
                      aria-label="View original post on X"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  {/* Clean Post Copy */}
                  {xBodyMarkdown && (
                    <div
                      className={`prose-grok ${fontSizeClass} leading-[1.55] max-w-none min-w-0 [&>p]:my-2 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0`}
                    >
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={renderMarkdownComponents}
                      >
                        {xBodyMarkdown}
                      </ReactMarkdown>
                    </div>
                  )}

                  {/* Inline X Media Player(s) */}
                  {videoMediaItems.length > 0 && (
                    <div className="space-y-3">
                      {videoMediaItems.map((m, idx) => (
                        <XMediaPlayer
                          key={`${m.url}-${idx}`}
                          src={m.url}
                          poster={m.thumbnailUrl || stats?.thumbnailUrl}
                          sourcePageUrl={canonicalUrl || activeUrl}
                          title={`${xHandle || 'x-post'}-${idx + 1}`}
                          durationHintSec={m.durationSec || stats?.durationSec}
                          isGif={m.type === 'gif'}
                        />
                      ))}
                    </div>
                  )}

                  {/* Attached Photo Grid (with per-image Download button & stream proxy support) */}
                  {photoMediaItems.length > 0 && (
                    <div
                      className={`grid gap-1.5 rounded-2xl overflow-hidden border ${borderHairline} ${
                        photoMediaItems.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      }`}
                    >
                      {photoMediaItems.slice(0, 4).map((p, idx) => {
                        const imgKey = `x-photo:${idx}`;
                        return (
                          <div
                            key={`${p.url}-${idx}`}
                            className={`relative bg-black/5 dark:bg-white/5 overflow-hidden ${
                              photoMediaItems.length === 3 && idx === 0 ? 'row-span-2' : ''
                            }`}
                          >
                            <a href={p.url} target="_blank" rel="noopener noreferrer" className="block w-full h-full">
                              <img
                                src={resolveDisplayMediaUrl(p.url)}
                                alt={`Attachment ${idx + 1}`}
                                loading="lazy"
                                className="w-full h-full max-h-[420px] object-cover block"
                              />
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                handleDirectMediaDownload(
                                  p.url,
                                  `${xHandle || 'x-post'}-photo-${idx + 1}`,
                                  'image',
                                  imgKey
                                )
                              }
                              aria-label="Download image"
                              title="Download image"
                              className="absolute bottom-2.5 right-2.5 h-7 px-2.5 rounded-full bg-black/70 hover:bg-black/90 text-white text-[11px] font-medium inline-flex items-center gap-1 border border-white/15 cursor-pointer"
                            >
                              {cardDownloadState === 'loading' && activeDownloadKey === imgKey ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              <span>Image</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Engagement Bar + MP4 & MP3 Download Buttons */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 pt-3 border-t ${borderHairline}`}
                  >
                    <div className={`flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums ${mutedText}`}>
                      {typeof stats?.commentsCount === 'number' && (
                        <span className="inline-flex items-center gap-1.5" title="Replies">
                          <MessageCircle className="w-3.5 h-3.5" />
                          {formatCompactCount(stats.commentsCount)}
                        </span>
                      )}
                      {typeof stats?.reposts === 'number' && (
                        <span className="inline-flex items-center gap-1.5" title="Reposts">
                          <Repeat2 className="w-3.5 h-3.5" />
                          {formatCompactCount(stats.reposts)}
                        </span>
                      )}
                      {typeof stats?.likes === 'number' && (
                        <span className="inline-flex items-center gap-1.5" title="Likes">
                          <Heart className="w-3.5 h-3.5" />
                          {formatCompactCount(stats.likes)}
                        </span>
                      )}
                      {typeof stats?.views === 'number' && (
                        <span className="inline-flex items-center gap-1.5" title="Views">
                          <Eye className="w-3.5 h-3.5" />
                          {formatCompactCount(stats.views)}
                        </span>
                      )}
                    </div>

                    {primaryVideoUrl && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleDirectMediaDownload(
                              primaryVideoUrl,
                              `${xHandle || 'x-post'}-video`,
                              'mp4',
                              'x:mp4'
                            )
                          }
                          disabled={cardDownloadState === 'loading'}
                          className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                            isDark
                              ? 'bg-white text-black hover:bg-neutral-200'
                              : 'bg-[#09090b] text-white hover:bg-neutral-800'
                          }`}
                        >
                          {cardDownloadState === 'loading' && activeDownloadKey === 'x:mp4' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : cardDownloadState === 'done' && activeDownloadKey === 'x:mp4' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>MP4</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDirectMediaDownload(
                              primaryVideoUrl,
                              `${xHandle || 'x-post'}-audio`,
                              'mp3',
                              'x:mp3'
                            )
                          }
                          disabled={cardDownloadState === 'loading'}
                          className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-60 ${
                            isDark
                              ? 'bg-transparent text-white border-white/[0.16] hover:bg-white/[0.08]'
                              : 'bg-transparent text-[#09090b] border-black/[0.14] hover:bg-black/[0.05]'
                          }`}
                        >
                          {cardDownloadState === 'loading' && activeDownloadKey === 'x:mp3' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : cardDownloadState === 'done' && activeDownloadKey === 'x:mp3' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Music className="w-3.5 h-3.5" />
                          )}
                          <span>MP3</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                viewMode === 'reader' && (
                  <div
                    className={`prose-grok ${
                      fontMode === 'serif' ? 'prose-editorial' : ''
                    } ${fontSizeClass} max-w-[68ch] mx-auto min-w-0`}
                  >
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
                      rehypePlugins={[rehypeKatex]}
                      components={renderMarkdownComponents}
                    >
                      {content}
                    </ReactMarkdown>
                  </div>
                )
              )}

              {/* View 2: Markdown */}
              {viewMode === 'markdown' && (
                <pre
                  className={`font-mono text-xs p-4 rounded-xl border whitespace-pre-wrap break-words leading-relaxed min-w-0 max-w-full ${
                    isDark
                      ? 'bg-[#121215] border-white/[0.08] text-neutral-200'
                      : 'bg-[#f8f8fa] border-black/[0.08] text-[#09090b]'
                  }`}
                >
                  {content}
                </pre>
              )}

              {/* View 3: Outline (Interactive Table of Contents) */}
              {viewMode === 'outline' && (
                <div className="space-y-1 max-w-xl">
                  {headings.map((h) => (
                    <button
                      key={`${h.id}-${h.text}`}
                      type="button"
                      onClick={() => jumpToHeading(h.text)}
                      style={{ paddingLeft: `${Math.max(0, h.level - 1) * 14 + 10}px` }}
                      className={`w-full text-left py-2 pr-3 rounded-lg text-xs sm:text-[13px] transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isDark ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.04]'
                      }`}
                    >
                      <span className={h.level === 1 ? 'font-semibold' : 'font-normal'}>
                        {h.text}
                      </span>
                      <span className={`font-mono text-[10px] shrink-0 ${mutedText}`}>
                        H{h.level}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* View 4: Links */}
              {viewMode === 'links' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                    <input
                      type="text"
                      value={linkFilter}
                      onChange={(e) => setLinkFilter(e.target.value)}
                      placeholder="Filter extracted links..."
                      className={`w-full pl-8 pr-3 py-2 rounded-xl border text-xs outline-none ${
                        isDark
                          ? 'bg-[#121215] border-white/[0.08] text-white placeholder-neutral-500'
                          : 'bg-[#f4f4f5] border-black/[0.08] text-[#09090b] placeholder-neutral-400'
                      }`}
                    />
                  </div>
                  <div
                    className={`divide-y rounded-xl border ${borderHairline} ${
                      isDark ? 'divide-white/[0.06]' : 'divide-black/[0.06]'
                    }`}
                  >
                    {filteredLinks.map((link, idx) => (
                      <div
                        key={`${link.url}-${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">{link.text}</div>
                          <div className={`text-[11px] font-mono truncate ${mutedText}`}>
                            {link.url}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleDirectMediaDownload(
                                link.url,
                                link.text || 'file',
                                inferDownloadFormatFromUrl(link.url),
                                `link:${idx}`
                              )
                            }
                            disabled={cardDownloadState === 'loading'}
                            className={`p-1.5 rounded-md border cursor-pointer disabled:opacity-50 ${borderHairline} ${
                              isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.05]'
                            }`}
                            title="Download file"
                            aria-label="Download file"
                          >
                            {cardDownloadState === 'loading' && activeDownloadKey === `link:${idx}` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : cardDownloadState === 'done' && activeDownloadKey === `link:${idx}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => fetchUrlContent(link.url)}
                            className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${borderHairline} ${
                              isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.05]'
                            }`}
                          >
                            Read
                          </button>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`p-1.5 rounded-md border ${borderHairline} ${
                              isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.05]'
                            }`}
                            title="Open in new tab"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* View 5: Raw Plaintext / HTML Inspect */}
              {viewMode === 'raw' && (
                <pre
                  className={`font-mono text-xs p-4 rounded-xl border whitespace-pre-wrap break-words leading-relaxed min-w-0 max-w-full ${
                    isDark
                      ? 'bg-[#121215] border-white/[0.08] text-neutral-300'
                      : 'bg-[#f8f8fa] border-black/[0.08] text-neutral-800'
                  }`}
                >
                  {plainText || rawHtml || content}
                </pre>
              )}
            </article>
          )}
        </main>
      </div>
    </div>
  );
};
