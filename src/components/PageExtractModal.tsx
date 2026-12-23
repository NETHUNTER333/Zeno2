import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  Loader2,
  ExternalLink,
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
import { getAuthHeaders } from '../lib/firebase';
import { extractYouTubeIdFromInput } from '../lib/youtube';
import { CodeBlockSkeleton } from './Skeleton';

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

function loadRecentExtracts(): RecentExtractedEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_EXTRACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.url === 'string' && /^https?:\/\//i.test(x.url))
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveRecentExtract(entry: RecentExtractedEntry): RecentExtractedEntry[] {
  const cleanUrl = entry.url.split('#')[0];
  const prev = loadRecentExtracts().filter((item) => item.url !== cleanUrl);
  const next = [{ ...entry, url: cleanUrl }, ...prev].slice(0, 8);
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

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
      setActiveUrl(initialUrl);
      fetchUrlContent(initialUrl);
    }
  }, [initialUrl]);

  const fetchUrlContent = async (targetUrl: string) => {
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) return;
    const normalizedUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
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
    setAiSummary('');
    setActiveSummaryLens('');
    setViewMode('reader');
    setDuration(null);

    const startTime = Date.now();

    try {
      const authHeaders = await getAuthHeaders();
      const res = await callKinichEndpoint('/api/treg/extract', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ url: normalizedUrl }),
      });

      const data = await res.json();
      if (res.ok && data?.success) {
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

      // Client fallback for YouTube if server extraction failed
      const ytId = extractYouTubeIdFromInput(normalizedUrl);
      if (ytId) {
        try {
          const transcriptRes = await fetch(
            'https://prod-main-transcript-api-6588e7-006jmayjabt.compute.instacloud-edge.com/api/transcript',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ videoId: ytId }),
            }
          );
          const ytData = await transcriptRes.json();
          if (
            transcriptRes.ok &&
            ytData?.success &&
            Array.isArray(ytData.segments) &&
            ytData.segments.length > 0
          ) {
            const ytTitle = ytData.title || `YouTube Video (${ytId})`;
            const ytAuthor = ytData.author ? `Channel: ${ytData.author}\n\n` : '';
            const transcriptBody = ytData.segments
              .map((s: any) => s.text || '')
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            const formattedMd = `# ${ytTitle}\n\n${ytAuthor}${transcriptBody}`;
            setContent(formattedMd);
            setPlainText(transcriptBody);
            setTitle(ytTitle);
            setCanonicalUrl(`https://www.youtube.com/watch?v=${ytId}`);
            setAuthor(ytData.author || '');
            setSiteName('YouTube');
            setSourceType('youtube');
            setStats({ videoId: ytId, embedUrl: `https://www.youtube.com/embed/${ytId}` });
            setDuration(Date.now() - startTime);
            setRecentExtracts(
              saveRecentExtract({ url: normalizedUrl, title: ytTitle, sourceType: 'youtube' })
            );
            return;
          }
        } catch {}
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

  return (
    <div
      className={`fixed inset-0 z-50 w-full h-[100dvh] flex flex-col overflow-hidden transition-colors ${
        isDark ? 'bg-[#09090b] text-[#fafafa]' : 'bg-white text-[#09090b]'
      }`}
    >
      {/* Clean Flat Header (Zero Scrim / Zero Blur) */}
      <header className="shrink-0 z-20 bg-transparent transition-colors">
        <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 h-13 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              className={`size-7 rounded-lg flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                isDark
                  ? 'bg-[#121215] hover:bg-white/[0.08] border-white/[0.08] text-white'
                  : 'bg-[#f4f4f5] hover:bg-black/[0.06] border-black/[0.08] text-[#09090b]'
              }`}
              title="Back"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[13px] font-semibold tracking-tight truncate">
                  {title || 'URL Reader'}
                </h1>
                {wordCount > 0 && (
                  <span
                    className={`hidden sm:inline-block text-[11px] font-mono tabular-nums shrink-0 ${mutedText}`}
                  >
                    · {readTimeMin}m
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Editorial Font Style & Size Controls */}
            {content && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFontMode((m) => (m === 'serif' ? 'sans' : 'serif'))}
                  className={`h-7 px-2 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-[#121215] border-white/[0.08] text-neutral-300 hover:text-white'
                      : 'bg-[#f4f4f5] border-black/[0.08] text-neutral-700 hover:text-black'
                  }`}
                  title={fontMode === 'serif' ? 'Switch to Sans' : 'Switch to Editorial Serif'}
                >
                  {fontMode === 'serif' ? 'Serif' : 'Sans'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFontScale((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'))
                  }
                  className={`h-7 px-2 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-[#121215] border-white/[0.08] text-neutral-300 hover:text-white'
                      : 'bg-[#f4f4f5] border-black/[0.08] text-neutral-700 hover:text-black'
                  }`}
                  title="Cycle text size"
                >
                  Aa
                </button>
              </div>
            )}

            {/* Compact View Switcher */}
            <div
              className={`inline-flex items-center p-0.5 rounded-lg border overflow-x-auto scrollbar-none ${
                isDark
                  ? 'bg-[#121215] border-white/[0.08]'
                  : 'bg-[#f4f4f5] border-black/[0.08]'
              }`}
            >
              {(
                [
                  { id: 'reader', label: 'Reader' },
                  { id: 'markdown', label: 'Markdown' },
                  ...(headings.length > 0 ? [{ id: 'outline', label: 'Outline' }] : []),
                  ...(links.length > 0 ? [{ id: 'links', label: 'Links' }] : []),
                  { id: 'raw', label: 'Raw' },
                ] as Array<{ id: typeof viewMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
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

            <button
              type="button"
              onClick={copyToClipboard}
              disabled={!content || loading}
              className={`size-7 rounded-lg flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-40 ${
                isDark
                  ? 'bg-[#121215] hover:bg-white/[0.08] border-white/[0.08] text-white'
                  : 'bg-[#f4f4f5] hover:bg-black/[0.06] border-black/[0.08] text-[#09090b]'
              }`}
              title="Copy Markdown"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>

            {activeUrl && (
              <a
                href={activeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`size-7 rounded-lg flex items-center justify-center border transition-colors ${
                  isDark
                    ? 'bg-[#121215] hover:bg-white/[0.08] border-white/[0.08] text-white'
                    : 'bg-[#f4f4f5] hover:bg-black/[0.06] border-black/[0.08] text-[#09090b]'
                }`}
                title="Open source URL"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin">
        <main className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-6 min-w-0">
          {/* Compact Single-Row URL Input Bar */}
          <div className="flex items-center gap-2 mb-4">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchUrlContent(urlInput);
              }}
              placeholder="Paste any link — video, X/Reddit post, PDF, repo, or webpage..."
              className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border text-xs sm:text-[13px] font-mono outline-none transition-colors ${
                isDark
                  ? 'bg-[#121215] border-white/[0.1] text-white placeholder-neutral-500 focus:border-white/[0.28]'
                  : 'bg-[#f4f4f5] border-black/[0.1] text-[#09090b] placeholder-neutral-400 focus:border-black/[0.28]'
              }`}
            />
            <button
              type="button"
              onClick={() => fetchUrlContent(urlInput)}
              disabled={loading || !urlInput.trim()}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-40 ${
                isDark
                  ? 'bg-white text-black hover:bg-neutral-200'
                  : 'bg-[#09090b] text-white hover:bg-neutral-800'
              }`}
            >
              {loading ? 'Reading...' : 'Read'}
            </button>
          </div>

          {/* Action Lenses + Question + Study/Chat Bridge */}
          {content && !loading && (
            <div className="mb-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 overflow-x-auto scrollbar-none pb-0.5">
                <div className="flex items-center gap-1.5 shrink-0">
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

                <div className="flex items-center gap-1.5 shrink-0">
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

          {/* Empty State with Editorial Intro, Samples, and Recent History */}
          {!loading && !error && !content && (
            <div className="py-10 max-w-xl mx-auto space-y-7">
              <div className="text-center space-y-2">
                <h2
                  className="text-2xl sm:text-[26px] font-semibold tracking-tight text-balance"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  Read any link without noise
                </h2>
                <p className={`text-xs sm:text-[13px] ${mutedText}`}>
                  Extract clean content from any website, YouTube or social video, X/Reddit thread, PDF, arXiv paper, or GitHub repo.
                </p>
              </div>

              <div className="space-y-2">
                <div className={`text-[11px] font-medium uppercase tracking-wider text-center ${mutedText}`}>
                  Sample Sources
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {[
                    'https://www.youtube.com/watch?v=aircAruvnKk',
                    'https://github.com/karpathy/nanoGPT',
                    'https://www.reddit.com/r/MachineLearning',
                    'https://arxiv.org/abs/1706.03762',
                  ].map((sampleUrl) => (
                    <button
                      key={sampleUrl}
                      type="button"
                      onClick={() => {
                        setUrlInput(sampleUrl);
                        fetchUrlContent(sampleUrl);
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-mono text-[11px] transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-[#121215] border-white/[0.08] hover:border-white/[0.2] text-neutral-300 hover:text-white'
                          : 'bg-[#f4f4f5] border-black/[0.08] hover:border-black/[0.2] text-neutral-700 hover:text-black'
                      }`}
                    >
                      {sampleUrl.replace(/^https?:\/\//, '')}
                    </button>
                  ))}
                </div>
              </div>

              {recentExtracts.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between px-1">
                    <span className={`text-[11px] font-medium uppercase tracking-wider ${mutedText}`}>
                      Recent
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.removeItem(RECENT_EXTRACTS_STORAGE_KEY);
                        setRecentExtracts([]);
                      }}
                      className={`text-[11px] cursor-pointer hover:underline ${mutedText}`}
                    >
                      Clear
                    </button>
                  </div>
                  <div className={`divide-y rounded-xl border ${borderHairline} ${isDark ? 'divide-white/[0.06]' : 'divide-black/[0.06]'}`}>
                    {recentExtracts.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => fetchUrlContent(item.url)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer first:rounded-t-xl last:rounded-b-xl ${
                          isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.03]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">{item.title}</div>
                          <div className={`text-[11px] font-mono truncate ${mutedText}`}>
                            {formatSourceKindLabel(item.sourceType)} · {item.url.replace(/^https?:\/\//, '')}
                          </div>
                        </div>
                        <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${mutedText}`} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Extracted Content Views */}
          {!loading && !error && content && (
            <article ref={articleContainerRef} className="min-w-0 max-w-full pb-12">
              {/* Clean Unboxed Typographic Metadata Strip */}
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
                    <span className="tabular-nums">{stats.views.toLocaleString()} views</span>
                  </>
                )}
                {typeof stats?.likes === 'number' && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{stats.likes.toLocaleString()} likes</span>
                  </>
                )}
                <span>·</span>
                <span className="tabular-nums">{wordCount.toLocaleString()} words</span>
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
                {stats?.embedUrl && (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setShowVideoEmbed((v) => !v)}
                      className="underline underline-offset-2 cursor-pointer hover:opacity-80"
                    >
                      {showVideoEmbed ? 'Hide player' : 'Watch inline'}
                    </button>
                  </>
                )}
              </div>

              {/* Optional Compact Inline Video Player for YouTube / Video URLs */}
              {showVideoEmbed && stats?.embedUrl && (
                <div className={`mb-5 rounded-xl overflow-hidden border aspect-video ${borderHairline}`}>
                  <iframe
                    src={stats.embedUrl}
                    title={title || 'Embedded video'}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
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

              {/* View 1: Reader */}
              {viewMode === 'reader' && (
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
