import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Download,
  Heart,
  Loader2,
  MessageCircle,
  Repeat2,
  Search,
  Eye,
  ArrowBigUp,
  BadgeCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { downloadPostArchive } from '../lib/postDownloader';
import { SavedItemsStore } from '../lib/savedItemsStore';
import { XMediaPlayer } from './XMediaPlayer';

export interface XPostItem {
  platform: 'x';
  id: string;
  url: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  verified?: boolean;
  text: string;
  createdAt?: string;
  likes?: number;
  reposts?: number;
  replies?: number;
  views?: number;
  bookmarks?: number;
  media: Array<{
    type: 'photo' | 'video' | 'gif';
    url: string;
    thumbnailUrl?: string;
    durationSec?: number;
  }>;
}

export interface RedditPostItem {
  platform: 'reddit';
  id: string;
  url: string;
  subreddit: string;
  author: string;
  title: string;
  text: string;
  flair?: string;
  createdAt?: string;
  upvotes?: number;
  comments?: number;
  thumbnail?: string;
}

export interface GenericSocialPostItem {
  platform: 'youtube' | 'tiktok' | 'linkedin';
  id: string;
  url: string;
  authorName: string;
  authorHandle?: string;
  title: string;
  text: string;
  thumbnail?: string;
  durationSec?: number;
  views?: number;
  likes?: number;
  comments?: number;
  publishedAt?: string;
}

export type AnySocialPostItem = XPostItem | RedditPostItem | GenericSocialPostItem;

interface MediaInspectResult {
  ok: boolean;
  source?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  durationSec?: number;
  sizeBytes?: number;
  directMediaUrl?: string;
  availableFormats?: Array<'mp4' | 'mp3'>;
  pullSupported?: boolean;
  note?: string;
  error?: string;
}

function formatCompact(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function formatRelativeDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function getInitials(name: string): string {
  return String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export const XPostCard: React.FC<{
  post: XPostItem;
  isDark?: boolean;
  onPullMedia?: (url: string, format: 'mp4' | 'mp3') => void;
}> = ({ post, isDark = true, onPullMedia }) => {
  const [saved, setSaved] = useState(() => SavedItemsStore.hasUrl(post.url));
  const card = isDark ? 'bg-[#0e0e11] border-white/[0.1] text-white' : 'bg-white border-neutral-200 text-neutral-950';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const divider = isDark ? 'border-white/[0.08]' : 'border-neutral-200';
  const hasVideo = post.media.some((m) => m.type === 'video' || m.type === 'gif');

  const handleBookmark = () => {
    void SavedItemsStore.saveItem({
      kind: 'x',
      title: `@${post.authorHandle}: ${post.text.slice(0, 72)}`,
      url: post.url,
      authorName: post.authorName,
      authorHandle: post.authorHandle,
      thumbnail: post.media[0]?.thumbnailUrl || post.media[0]?.url || post.authorAvatar,
      text: post.text,
      mediaUrls: post.media.map((m) => m.url),
      sourceId: post.id,
    }).then(() => setSaved(true));
  };

  return (
    <article className={`rounded-xl border overflow-hidden ${card}`}>
      <div className="p-4 space-y-3">
        {/* Author Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {post.authorAvatar ? (
              <img
                src={post.authorAvatar}
                alt={post.authorName}
                className="w-9 h-9 rounded-full object-cover shrink-0 bg-neutral-800"
              />
            ) : (
              <div className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold ${isDark ? 'bg-white/10' : 'bg-neutral-200'}`}>
                {getInitials(post.authorName)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[13px] font-semibold truncate">{post.authorName}</span>
                {post.verified && <BadgeCheck className="w-3.5 h-3.5 shrink-0 text-sky-500" />}
              </div>
              <div className={`text-xs truncate ${muted}`}>
                @{post.authorHandle}
                {post.createdAt ? ` · ${formatRelativeDate(post.createdAt)}` : ''}
              </div>
            </div>
          </div>

          <a
            href={post.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${isDark ? 'border-white/[0.12] hover:bg-white/[0.06]' : 'border-neutral-200 hover:bg-neutral-100'}`}
          >
            <span>Open</span>
            <ArrowUpRight className="w-3 h-3" />
          </a>
        </div>

        {/* Post Body */}
        <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">{post.text}</p>

        {/* Native Media Grid (X-style inline video player with download button) */}
        {post.media.length > 0 && (
          <div className={`grid gap-2 ${post.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {post.media.slice(0, 4).map((m, idx) => (
              <div key={idx} className="rounded-2xl overflow-hidden bg-black">
                {m.type === 'video' || m.type === 'gif' ? (
                  <XMediaPlayer
                    src={m.url}
                    poster={m.thumbnailUrl}
                    sourcePageUrl={post.url}
                    title={`${post.authorHandle}-${post.id}`}
                    durationHintSec={m.durationSec}
                    isGif={m.type === 'gif'}
                  />
                ) : (
                  <img
                    src={m.url}
                    alt="Post media"
                    className="w-full max-h-80 object-cover border border-white/10 rounded-2xl"
                    loading="lazy"
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {/* Metrics + Optional Video Pull Controls */}
        <div className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums ${divider} ${muted}`}>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="w-3.5 h-3.5" />
              {formatCompact(post.replies)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Repeat2 className="w-3.5 h-3.5" />
              {formatCompact(post.reposts)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5" />
              {formatCompact(post.likes)}
            </span>
            {typeof post.views === 'number' && (
              <span className="inline-flex items-center gap-1">
                <Eye className="w-3.5 h-3.5" />
                {formatCompact(post.views)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleBookmark}
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                saved
                  ? isDark
                    ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                    : 'border-emerald-500 text-emerald-700 bg-emerald-50'
                  : isDark
                  ? 'border-white/[0.14] text-white hover:bg-white/[0.08]'
                  : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <Bookmark className={`w-3 h-3 ${saved ? 'fill-current' : ''}`} />
              <span>{saved ? 'Saved' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadPostArchive(
                  {
                    kind: 'x',
                    title: `@${post.authorHandle}: ${post.text.slice(0, 64)}`,
                    url: post.url,
                    authorName: post.authorName,
                    authorHandle: post.authorHandle,
                    text: post.text,
                    mediaUrls: post.media.map((m) => m.url),
                    savedAt: Date.now(),
                  },
                  'md'
                )
              }
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'border-white/[0.14] text-white hover:bg-white/[0.08]' : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'}`}
            >
              <Download className="w-3 h-3" />
              <span>Post</span>
            </button>
            {hasVideo && onPullMedia && (
              <>
                <button
                  type="button"
                  onClick={() => onPullMedia(post.url, 'mp4')}
                  className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'border-white/[0.14] text-white hover:bg-white/[0.08]' : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'}`}
                >
                  <Download className="w-3 h-3" />
                  <span>MP4</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPullMedia(post.url, 'mp3')}
                  className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'border-white/[0.14] text-white hover:bg-white/[0.08]' : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'}`}
                >
                  <Download className="w-3 h-3" />
                  <span>MP3</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};

export const RedditPostCard: React.FC<{
  post: RedditPostItem;
  isDark?: boolean;
}> = ({ post, isDark = true }) => {
  const [saved, setSaved] = useState(() => SavedItemsStore.hasUrl(post.url));
  const card = isDark ? 'bg-[#0e0e11] border-white/[0.1] text-white' : 'bg-white border-neutral-200 text-neutral-950';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const divider = isDark ? 'border-white/[0.08]' : 'border-neutral-200';

  return (
    <article className={`rounded-xl border p-4 space-y-2.5 ${card}`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0 truncate">
          <span className="font-semibold">r/{post.subreddit}</span>
          <span className={`mx-1.5 ${muted}`}>·</span>
          <span className={muted}>u/{post.author}</span>
          {post.flair && (
            <>
              <span className={`mx-1.5 ${muted}`}>·</span>
              <span className={`text-[11px] ${muted}`}>{post.flair}</span>
            </>
          )}
        </div>
        <a
          href={post.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${isDark ? 'border-white/[0.12] hover:bg-white/[0.06]' : 'border-neutral-200 hover:bg-neutral-100'}`}
        >
          <span>Thread</span>
          <ArrowUpRight className="w-3 h-3" />
        </a>
      </div>

      <div className="flex gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h4 className="text-[14px] font-semibold leading-snug">{post.title}</h4>
          {post.text && (
            <p className={`text-xs leading-relaxed line-clamp-4 whitespace-pre-wrap ${muted}`}>
              {post.text}
            </p>
          )}
        </div>
        {post.thumbnail && (
          <img
            src={post.thumbnail}
            alt={post.title}
            className="w-20 h-20 rounded-lg object-cover shrink-0 border border-white/10"
            loading="lazy"
          />
        )}
      </div>

      <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums ${divider} ${muted}`}>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1">
            <ArrowBigUp className="w-3.5 h-3.5" />
            {formatCompact(post.upvotes)}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageCircle className="w-3.5 h-3.5" />
            {formatCompact(post.comments)} comments
          </span>
          {post.createdAt && <span>{formatRelativeDate(post.createdAt)}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void SavedItemsStore.saveItem({
                kind: 'reddit',
                title: post.title,
                url: post.url,
                authorName: `u/${post.author}`,
                authorHandle: `r/${post.subreddit}`,
                thumbnail: post.thumbnail,
                text: post.text,
                sourceId: post.id,
              }).then(() => setSaved(true));
            }}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
              saved
                ? isDark
                  ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                  : 'border-emerald-500 text-emerald-700 bg-emerald-50'
                : isDark
                ? 'border-white/[0.14] text-white hover:bg-white/[0.08]'
                : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'
            }`}
          >
            <Bookmark className={`w-3 h-3 ${saved ? 'fill-current' : ''}`} />
            <span>{saved ? 'Saved' : 'Save'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadPostArchive(
                {
                  kind: 'reddit',
                  title: post.title,
                  url: post.url,
                  authorName: `u/${post.author} in r/${post.subreddit}`,
                  text: post.text,
                  savedAt: Date.now(),
                },
                'md'
              )
            }
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'border-white/[0.14] text-white hover:bg-white/[0.08]' : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'}`}
          >
            <Download className="w-3 h-3" />
            <span>Post</span>
          </button>
        </div>
      </div>
    </article>
  );
};

export const SocialPostCard: React.FC<{
  post: GenericSocialPostItem;
  isDark?: boolean;
}> = ({ post, isDark = true }) => {
  const [saved, setSaved] = useState(() => SavedItemsStore.hasUrl(post.url));
  const card = isDark ? 'bg-[#0e0e11] border-white/[0.1] text-white' : 'bg-white border-neutral-200 text-neutral-950';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';

  return (
    <article className={`rounded-xl border overflow-hidden ${card}`}>
      <div className="flex flex-col sm:flex-row">
        {post.thumbnail && (
          <div className="sm:w-44 aspect-video sm:aspect-auto bg-black shrink-0 overflow-hidden">
            <img src={post.thumbnail} alt={post.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" loading="lazy" />
          </div>
        )}
        <div className="p-4 flex-1 min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={`font-mono uppercase ${muted}`}>{post.platform}</span>
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 ${isDark ? 'border-white/[0.12] hover:bg-white/[0.06]' : 'border-neutral-200 hover:bg-neutral-100'}`}
            >
              <span>Open</span>
              <ArrowUpRight className="w-3 h-3" />
            </a>
          </div>
          <h4 className="text-[13px] font-semibold leading-snug line-clamp-2">{post.title}</h4>
          <p className={`text-xs truncate ${muted}`}>{post.authorName}</p>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                void SavedItemsStore.saveItem({
                  kind: post.platform,
                  title: post.title,
                  url: post.url,
                  authorName: post.authorName,
                  authorHandle: post.authorHandle,
                  thumbnail: post.thumbnail,
                  text: post.text,
                  durationSec: post.durationSec,
                  sourceId: post.id,
                }).then(() => setSaved(true));
              }}
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                saved
                  ? isDark
                    ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                    : 'border-emerald-500 text-emerald-700 bg-emerald-50'
                  : isDark
                  ? 'border-white/[0.14] text-white hover:bg-white/[0.08]'
                  : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <Bookmark className={`w-3 h-3 ${saved ? 'fill-current' : ''}`} />
              <span>{saved ? 'Saved' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadPostArchive(
                  {
                    kind: post.platform,
                    title: post.title,
                    url: post.url,
                    authorName: post.authorName,
                    text: post.text,
                    savedAt: Date.now(),
                  },
                  'md'
                )
              }
              className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'border-white/[0.14] text-white hover:bg-white/[0.08]' : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100'}`}
            >
              <Download className="w-3 h-3" />
              <span>Post</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

export const SocialAndMediaPullPanel: React.FC<{ isDark?: boolean }> = ({ isDark = true }) => {
  const [mode, setMode] = useState<'social' | 'media'>('social');
  const [inputVal, setInputVal] = useState('');
  const [format, setFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [posts, setPosts] = useState<AnySocialPostItem[]>([]);
  const [rawResult, setRawResult] = useState<unknown>(null);
  const [mediaInfo, setMediaInfo] = useState<MediaInspectResult | null>(null);

  const border = isDark ? 'border-white/[0.1]' : 'border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const inputBg = isDark
    ? 'bg-[#0a0a0c] border-white/[0.12] text-white placeholder:text-neutral-500 focus:border-white/35'
    : 'bg-white border-neutral-300 text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-600';
  const track = isDark ? 'bg-white/[0.05] border-white/[0.08]' : 'bg-neutral-100 border-neutral-200';
  const activeTab = isDark ? 'bg-neutral-800 text-white shadow-xs' : 'bg-white text-neutral-950 shadow-xs';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const ghostBtn = isDark
    ? 'border-white/[0.14] text-neutral-200 hover:bg-white/[0.07]'
    : 'border-neutral-300 text-neutral-900 hover:bg-neutral-100';

  const triggerDownload = async (url: string, targetFormat: 'mp4' | 'mp3') => {
    setDownloading(true);
    setError(null);
    setNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/media/pull', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, format: targetFormat }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `kinich-pull.${targetFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
      setNotice(`Saved ${targetFormat.toUpperCase()} (${formatBytes(blob.size)})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const headers = await getAuthHeaders();
      if (mode === 'social') {
        setPosts([]);
        setRawResult(null);
        const isUrl = /^https?:\/\//i.test(trimmed);
        const res = await apiFetch('/api/social/pull', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(isUrl ? { url: trimmed } : { platform: 'reddit', query: trimmed }),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error || `Pull failed (${res.status})`);
        }
        setPosts(Array.isArray(json.posts) ? json.posts : []);
        if (json.raw) setRawResult(json.raw);
      } else {
        setMediaInfo(null);
        const res = await apiFetch('/api/media/inspect', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed }),
        });
        const json = (await res.json()) as MediaInspectResult;
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error || `Could not inspect URL (${res.status})`);
        }
        setMediaInfo(json);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Social &amp; Media Pull</h3>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Pull native X &amp; Reddit post cards or extract MP4 / MP3 streams — no iframe embeds.
          </p>
        </div>

        <div className={`inline-flex p-1 rounded-lg border ${track}`}>
          {([
            ['social', 'Posts'],
            ['media', 'MP4 / MP3'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setError(null);
                setNotice(null);
              }}
              className={`h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                mode === id ? activeTab : muted
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder={
            mode === 'social'
              ? 'Paste X, Reddit, YouTube, TikTok, LinkedIn URL — or search Reddit'
              : 'Paste X video post URL or direct .mp4 / .webm / .mp3 link'
          }
          className={`flex-1 min-w-0 h-10 px-3 rounded-lg border text-xs outline-none transition-colors ${inputBg}`}
        />
        <button
          type="submit"
          disabled={loading || !inputVal.trim()}
          className={`h-10 px-4 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${primaryBtn}`}
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          <span>{mode === 'social' ? 'Pull Post' : 'Inspect'}</span>
        </button>
      </form>

      {error && (
        <div className={`px-3.5 py-2.5 rounded-lg border text-xs ${isDark ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-red-300 bg-red-50 text-red-800'}`}>
          {error}
        </div>
      )}
      {notice && (
        <div className={`px-3.5 py-2.5 rounded-lg border text-xs ${isDark ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>
          {notice}
        </div>
      )}

      {/* Social post card results */}
      {mode === 'social' && posts.length > 0 && (
        <div className="space-y-3">
          {posts.map((post, i) => {
            if (post.platform === 'x') {
              return (
                <XPostCard
                  key={`${post.id}-${i}`}
                  post={post}
                  isDark={isDark}
                  onPullMedia={(url, fmt) => void triggerDownload(url, fmt)}
                />
              );
            }
            if (post.platform === 'reddit') {
              return <RedditPostCard key={`${post.id}-${i}`} post={post} isDark={isDark} />;
            }
            return <SocialPostCard key={`${post.id}-${i}`} post={post} isDark={isDark} />;
          })}
        </div>
      )}

      {mode === 'social' && rawResult !== null && posts.length === 0 && (
        <pre className={`p-3 rounded-lg border font-mono text-[11px] max-h-60 overflow-auto whitespace-pre-wrap break-words ${border} ${muted}`}>
          {JSON.stringify(rawResult, null, 2).slice(0, 5000)}
        </pre>
      )}

      {/* Media Inspect & MP4/MP3 Pull Result */}
      {mode === 'media' && mediaInfo && (
        <div className={`rounded-xl border overflow-hidden ${isDark ? 'bg-[#0e0e11]' : 'bg-white'} ${border}`}>
          <div className="p-4 flex flex-col sm:flex-row gap-4">
            {mediaInfo.thumbnail && (
              <img
                src={mediaInfo.thumbnail}
                alt={mediaInfo.title || 'Media thumbnail'}
                className="w-full sm:w-44 aspect-video object-cover rounded-lg border border-white/10 shrink-0 bg-black"
              />
            )}
            <div className="flex-1 min-w-0 space-y-3">
              <div>
                <div className={`text-[11px] font-mono uppercase ${muted}`}>
                  {mediaInfo.source || 'media'}
                  {mediaInfo.durationSec ? ` · ${mediaInfo.durationSec}s` : ''}
                  {mediaInfo.sizeBytes ? ` · ${formatBytes(mediaInfo.sizeBytes)}` : ''}
                </div>
                <h4 className="text-[14px] font-semibold leading-snug mt-0.5 line-clamp-2">
                  {mediaInfo.title || 'Ready to pull'}
                </h4>
              </div>

              {mediaInfo.pullSupported ? (
                <div className="flex flex-wrap items-center gap-2">
                  <div className={`inline-flex p-0.5 rounded-lg border ${track}`}>
                    {(['mp4', 'mp3'] as const)
                      .filter((f) => !mediaInfo.availableFormats || mediaInfo.availableFormats.includes(f))
                      .map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setFormat(f)}
                          className={`h-7 px-3 rounded-md text-xs font-medium uppercase cursor-pointer ${
                            format === f ? activeTab : muted
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                  </div>
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => void triggerDownload(inputVal.trim(), format)}
                    className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${primaryBtn}`}
                  >
                    {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{downloading ? 'Pulling…' : `Download ${format.toUpperCase()}`}</span>
                  </button>
                </div>
              ) : (
                <p className={`text-xs leading-relaxed ${muted}`}>{mediaInfo.note}</p>
              )}
            </div>
          </div>
          {downloading && (
            <div className={`px-4 py-2 border-t text-[11px] flex items-center gap-2 ${border} ${muted}`}>
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Preparing {format.toUpperCase()} stream…</span>
            </div>
          )}
        </div>
      )}

      {/* Helpful quick examples row */}
      <div className={`flex flex-wrap items-center gap-2 text-[11px] ${muted}`}>
        <span>Try:</span>
        {mode === 'social' ? (
          <>
            <button
              type="button"
              onClick={() => setInputVal('open source AI research 2026')}
              className={`px-2 py-1 rounded-md border cursor-pointer ${ghostBtn}`}
            >
              Reddit search
            </button>
            <button
              type="button"
              onClick={() => setInputVal('https://www.youtube.com/watch?v=aircAruvnKk')}
              className={`px-2 py-1 rounded-md border cursor-pointer ${ghostBtn}`}
            >
              YouTube card
            </button>
          </>
        ) : (
          <span className="opacity-80">Works with any public X video post URL or direct .mp4/.webm/.mp3 link.</span>
        )}
      </div>
    </div>
  );
};
