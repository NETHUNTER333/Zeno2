import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Loader2,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Music,
  RefreshCw,
  Repeat2,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { XMediaPlayer } from './XMediaPlayer';

interface XUserProfile {
  id: string;
  name: string;
  username: string;
  profileImageUrl?: string;
  verified?: boolean;
}

interface XTweetMediaItem {
  key: string;
  type: 'photo' | 'video' | 'animated_gif';
  url?: string;
  previewImageUrl?: string;
  videoUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

interface XTimelineTweet {
  id: string;
  url: string;
  text: string;
  createdAt?: string;
  author: XUserProfile;
  metrics: {
    replies: number;
    retweets: number;
    likes: number;
    bookmarks: number;
    views: number;
  };
  media: XTweetMediaItem[];
  bookmarked?: boolean;
}

export interface XAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
  onChatWithPost?: (url: string, title: string, content: string) => void;
  onOpenInReader?: (url: string) => void;
  onStatusChange?: (connected: boolean) => void;
}

function XLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function formatCompactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

function formatRelativeDate(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function proxyImgUrl(raw?: string): string | undefined {
  if (!raw || !/^https?:\/\//i.test(raw)) return undefined;
  return apiUrl(`/api/media/stream?url=${encodeURIComponent(raw)}`);
}

function safeFileSlug(input: string, fallback = 'x-post'): string {
  return (
    String(input || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || fallback
  );
}

export const XAccountModal: React.FC<XAccountModalProps> = ({
  isOpen,
  onClose,
  isDark = false,
  onChatWithPost,
  onOpenInReader,
  onStatusChange,
}) => {
  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connected, setConnected] = useState(false);
  const [user, setUser] = useState<XUserProfile | null>(null);
  const [redirectUri, setRedirectUri] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<'feed' | 'bookmarks'>('feed');
  const [feedItems, setFeedItems] = useState<XTimelineTweet[]>([]);
  const [feedNext, setFeedNext] = useState<string | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [bookmarkItems, setBookmarkItems] = useState<XTimelineTweet[]>([]);
  const [bookmarkNext, setBookmarkNext] = useState<string | null>(null);
  const [bookmarksLoading, setBookmarksLoading] = useState(false);
  const [bookmarksError, setBookmarksError] = useState<string | null>(null);

  const [pendingBookmarkIds, setPendingBookmarkIds] = useState<Record<string, boolean>>({});
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const clearPopupPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const resp = await fetch(apiUrl('/api/auth/x/status'), {
        credentials: 'include',
        headers: await getAuthHeaders().catch(() => ({})),
      });
      const data = await resp.json().catch(() => null);
      if (data) {
        setConfigured(Boolean(data.configured));
        setConnected(Boolean(data.connected));
        setUser(data.user || null);
        if (data.redirectUri) setRedirectUri(String(data.redirectUri));
        onStatusChange?.(Boolean(data.connected));
      }
    } catch {
      setAuthError('Unable to check X connection status.');
    } finally {
      setStatusLoading(false);
    }
  }, [onStatusChange]);

  const loadList = useCallback(
    async (target: 'feed' | 'bookmarks', append = false) => {
      const token = append ? (target === 'feed' ? feedNext : bookmarkNext) : null;
      if (append && !token) return;

      if (target === 'feed') {
        setFeedLoading(true);
        setFeedError(null);
      } else {
        setBookmarksLoading(true);
        setBookmarksError(null);
      }

      try {
        const endpoint = target === 'feed' ? '/api/x/timeline' : '/api/x/bookmarks';
        const qs = token ? `?pagination_token=${encodeURIComponent(token)}` : '';
        const resp = await fetch(apiUrl(`${endpoint}${qs}`), {
          credentials: 'include',
          headers: await getAuthHeaders().catch(() => ({})),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.ok) {
          if (resp.status === 401) {
            setConnected(false);
            setUser(null);
            onStatusChange?.(false);
          }
          const msg = data?.error || `Failed to load ${target === 'feed' ? 'feed' : 'bookmarks'}.`;
          if (target === 'feed') setFeedError(msg);
          else setBookmarksError(msg);
          return;
        }
        const incoming: XTimelineTweet[] = Array.isArray(data.tweets) ? data.tweets : [];
        if (target === 'feed') {
          setFeedItems((prev) => {
            if (!append) return incoming;
            const seen = new Set(prev.map((t) => t.id));
            return [...prev, ...incoming.filter((t) => !seen.has(t.id))];
          });
          setFeedNext(data.nextToken || null);
        } else {
          setBookmarkItems((prev) => {
            if (!append) return incoming;
            const seen = new Set(prev.map((t) => t.id));
            return [...prev, ...incoming.filter((t) => !seen.has(t.id))];
          });
          setBookmarkNext(data.nextToken || null);
        }
      } catch {
        const msg = 'Network error while contacting X.';
        if (target === 'feed') setFeedError(msg);
        else setBookmarksError(msg);
      } finally {
        if (target === 'feed') setFeedLoading(false);
        else setBookmarksLoading(false);
      }
    },
    [bookmarkNext, feedNext, onStatusChange]
  );

  useEffect(() => {
    if (!isOpen) return;
    setAuthError(null);
    void loadStatus();
  }, [isOpen, loadStatus]);

  useEffect(() => {
    if (!isOpen || !connected) return;
    if (tab === 'feed' && feedItems.length === 0 && !feedLoading && !feedError) {
      void loadList('feed', false);
    }
    if (tab === 'bookmarks' && bookmarkItems.length === 0 && !bookmarksLoading && !bookmarksError) {
      void loadList('bookmarks', false);
    }
  }, [isOpen, connected, tab, feedItems.length, feedLoading, feedError, bookmarkItems.length, bookmarksLoading, bookmarksError, loadList]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const payload = event.data;
      if (!payload || typeof payload !== 'object' || payload.provider !== 'x') return;

      clearPopupPolling();
      popupRef.current = null;
      setConnecting(false);

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        setAuthError(null);
        setFeedItems([]);
        setBookmarkItems([]);
        void loadStatus();
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        setAuthError(String(payload.message || 'Could not connect X account.'));
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      clearPopupPolling();
    };
  }, [clearPopupPolling, loadStatus]);

  const handleConnect = async () => {
    setConnecting(true);
    setAuthError(null);
    try {
      const resp = await fetch(apiUrl('/api/auth/x/url'), {
        credentials: 'include',
        headers: await getAuthHeaders().catch(() => ({})),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.url) {
        if (data?.configured === false) setConfigured(false);
        if (data?.redirectUri) setRedirectUri(String(data.redirectUri));
        setAuthError(data?.error || 'Could not start X sign-in.');
        setConnecting(false);
        return;
      }

      const width = 520;
      const height = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        String(data.url),
        'kinich-x-oauth',
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
      );
      if (!popup) {
        setAuthError('Popup was blocked by the browser. Allow popups for this site and try again.');
        setConnecting(false);
        return;
      }
      popupRef.current = popup;
      clearPopupPolling();
      pollRef.current = window.setInterval(() => {
        if (!popup || popup.closed) {
          clearPopupPolling();
          popupRef.current = null;
          setConnecting(false);
          void loadStatus();
        }
      }, 600);
    } catch {
      setAuthError('Failed to start X sign-in.');
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await fetch(apiUrl('/api/auth/x/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(await getAuthHeaders().catch(() => ({}))),
        },
      });
      setConnected(false);
      setUser(null);
      setFeedItems([]);
      setBookmarkItems([]);
      setFeedNext(null);
      setBookmarkNext(null);
      onStatusChange?.(false);
    } finally {
      setDisconnecting(false);
    }
  };

  const handleToggleBookmark = async (tweet: XTimelineTweet) => {
    if (pendingBookmarkIds[tweet.id]) return;
    const nextBookmarked = !tweet.bookmarked;
    setPendingBookmarkIds((prev) => ({ ...prev, [tweet.id]: true }));

    try {
      const authHeaders = await getAuthHeaders().catch(() => ({}));
      const resp = nextBookmarked
        ? await fetch(apiUrl('/api/x/bookmarks'), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({ tweetId: tweet.id }),
          })
        : await fetch(apiUrl(`/api/x/bookmarks/${encodeURIComponent(tweet.id)}`), {
            method: 'DELETE',
            credentials: 'include',
            headers: authHeaders,
          });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        const msg = data?.error || 'Could not update bookmark on X.';
        if (tab === 'feed') setFeedError(msg);
        else setBookmarksError(msg);
        return;
      }

      setFeedItems((prev) => prev.map((t) => (t.id === tweet.id ? { ...t, bookmarked: nextBookmarked } : t)));
      if (nextBookmarked) {
        setBookmarkItems((prev) =>
          prev.some((t) => t.id === tweet.id) ? prev : [{ ...tweet, bookmarked: true }, ...prev]
        );
      } else {
        setBookmarkItems((prev) => prev.filter((t) => t.id !== tweet.id));
      }
    } finally {
      setPendingBookmarkIds((prev) => {
        const next = { ...prev };
        delete next[tweet.id];
        return next;
      });
    }
  };

  const handleDownloadMedia = async (
    key: string,
    targetUrl: string,
    format: 'mp4' | 'mp3' | 'image',
    filenameBase: string,
    sourcePageUrl?: string
  ) => {
    setDownloadingKey(key);
    try {
      const authHeaders = await getAuthHeaders().catch(() => ({}));
      const resp = await fetch(apiUrl('/api/media/pull'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          url: targetUrl,
          sourcePageUrl,
          format,
          filename: safeFileSlug(filenameBase),
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => null);
        throw new Error(err?.error || `Download failed (${resp.status})`);
      }
      const blob = await resp.blob();
      const ext = format === 'mp3' ? 'mp3' : format === 'mp4' ? 'mp4' : blob.type.includes('png') ? 'png' : 'jpg';
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `${safeFileSlug(filenameBase)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    } catch (err: any) {
      const msg = err?.message || 'Download failed.';
      if (tab === 'feed') setFeedError(msg);
      else setBookmarksError(msg);
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  if (!isOpen) return null;

  const surface = isDark ? 'bg-[#0a0a0a] text-[#f5f5f5]' : 'bg-white text-[#111111]';
  const border = isDark ? 'border-white/10' : 'border-black/10';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const subtleBg = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]';
  const btnPrimary = isDark
    ? 'bg-white text-black hover:bg-neutral-200'
    : 'bg-[#111111] text-white hover:bg-neutral-800';
  const btnGhost = isDark
    ? 'hover:bg-white/10 text-neutral-300'
    : 'hover:bg-black/5 text-neutral-600';

  const items = tab === 'feed' ? feedItems : bookmarkItems;
  const activeLoading = tab === 'feed' ? feedLoading : bookmarksLoading;
  const activeError = tab === 'feed' ? feedError : bookmarksError;
  const activeNext = tab === 'feed' ? feedNext : bookmarkNext;
  const fallbackCallback = redirectUri || `${typeof window !== 'undefined' ? window.location.origin : ''}/auth/callback`;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="X Account"
      onClick={onClose}
    >
      <div
        className={`relative flex h-full w-full flex-col sm:h-[88vh] sm:max-w-[680px] sm:rounded-2xl sm:border ${border} ${surface} overflow-hidden font-sans`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Solid crisp header (no top scrims or blur) */}
        <div className={`flex items-center justify-between gap-3 px-4 py-3 border-b ${border} shrink-0`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${subtleBg} shrink-0`}>
              <XLogo className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-tight leading-tight truncate">
                {connected && user ? user.name : 'X Account'}
              </div>
              <div className={`text-[12px] ${muted} leading-tight truncate`}>
                {connected && user ? `@${user.username}` : 'Feed, bookmarks & media downloads'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {connected && (
              <>
                <button
                  type="button"
                  onClick={() => void loadList(tab, false)}
                  disabled={activeLoading}
                  title="Refresh"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${btnGhost}`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${activeLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  disabled={disconnecting}
                  title="Disconnect X account"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${btnGhost}`}
                >
                  {disconnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogOut className="w-3.5 h-3.5" />
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${btnGhost}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Connected tab bar */}
        {connected && (
          <div className={`flex border-b ${border} shrink-0`}>
            <button
              type="button"
              onClick={() => setTab('feed')}
              className={`flex-1 py-2.5 text-[13px] font-medium transition-colors cursor-pointer border-b-2 ${
                tab === 'feed'
                  ? isDark
                    ? 'border-white text-white'
                    : 'border-[#111111] text-[#111111]'
                  : `border-transparent ${muted}`
              }`}
            >
              Following
            </button>
            <button
              type="button"
              onClick={() => setTab('bookmarks')}
              className={`flex-1 py-2.5 text-[13px] font-medium transition-colors cursor-pointer border-b-2 ${
                tab === 'bookmarks'
                  ? isDark
                    ? 'border-white text-white'
                    : 'border-[#111111] text-[#111111]'
                  : `border-transparent ${muted}`
              }`}
            >
              Bookmarks
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {statusLoading ? (
            <div className={`flex h-full items-center justify-center gap-2 text-[13px] ${muted}`}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Checking connection…</span>
            </div>
          ) : !connected ? (
            <div className="mx-auto flex max-w-md flex-col gap-5 px-5 py-10">
              <div className="flex flex-col gap-2">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${border} ${subtleBg}`}>
                  <XLogo className="w-5 h-5" />
                </div>
                <h2 className="text-[20px] font-semibold tracking-tight mt-1">
                  Connect your X account
                </h2>
                <p className={`text-[13.5px] leading-relaxed ${muted}`}>
                  Scroll your home timeline, access saved bookmarks, play videos inline, and download MP4, MP3, or images right inside Kinich.
                </p>
              </div>

              {authError && (
                <div className={`flex items-start gap-2.5 rounded-xl border ${isDark ? 'border-white/15 bg-white/[0.04]' : 'border-black/15 bg-black/[0.03]'} p-3 text-[12.5px] leading-relaxed`}>
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${btnPrimary}`}
              >
                {connecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Waiting for X authorization…</span>
                  </>
                ) : (
                  <>
                    <XLogo className="w-3.5 h-3.5" />
                    <span>Sign in with X</span>
                  </>
                )}
              </button>

              {configured === false && (
                <div className={`rounded-xl border ${border} ${subtleBg} p-4 text-[12.5px] leading-relaxed space-y-2.5`}>
                  <div className="font-semibold">Setup needed in X Developer Portal</div>
                  <p className={muted}>
                    Create an OAuth 2.0 app with read &amp; bookmark permissions, add this callback URL, and save <span className="font-mono font-medium text-current">X_CLIENT_ID</span> and <span className="font-mono font-medium text-current">X_CLIENT_SECRET</span> in Secrets.
                  </p>
                  <div className={`flex items-center justify-between gap-2 rounded-lg border ${border} ${isDark ? 'bg-black/40' : 'bg-white'} px-2.5 py-2`}>
                    <code className="text-[11.5px] truncate">{fallbackCallback}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy('cb', fallbackCallback)}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium shrink-0 cursor-pointer ${btnGhost}`}
                    >
                      {copiedKey === 'cb' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'cb' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              <p className={`text-[12px] leading-relaxed ${muted}`}>
                Your session stays encrypted server-side in an HttpOnly cookie. You can also inspect and download any single X post link without connecting an account.
              </p>

              {onOpenInReader && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenInReader('');
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl border ${border} h-10 px-4 text-[13px] font-medium transition-colors cursor-pointer ${btnGhost}`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open any X link instead</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              {activeError && (
                <div className={`mx-4 mt-4 flex items-start gap-2.5 rounded-xl border ${border} ${subtleBg} p-3 text-[12.5px] leading-relaxed`}>
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div>{activeError}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadList(tab, false)}
                    className={`rounded-md px-2 py-1 text-[11.5px] font-medium shrink-0 cursor-pointer ${btnGhost}`}
                  >
                    Retry
                  </button>
                </div>
              )}

              {activeLoading && items.length === 0 ? (
                <div className={`flex items-center justify-center gap-2 py-16 text-[13px] ${muted}`}>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading {tab === 'feed' ? 'your feed' : 'bookmarks'}…</span>
                </div>
              ) : items.length === 0 && !activeError ? (
                <div className={`flex flex-col items-center justify-center gap-2 px-6 py-16 text-center text-[13px] ${muted}`}>
                  <Bookmark className="w-5 h-5 opacity-60" />
                  <span>
                    {tab === 'feed'
                      ? 'No recent posts returned from your home timeline.'
                      : 'No bookmarks found on this X account yet.'}
                  </span>
                </div>
              ) : (
                <div className={`divide-y ${isDark ? 'divide-white/10' : 'divide-black/10'}`}>
                  {items.map((tweet) => {
                    const avatar = proxyImgUrl(tweet.author.profileImageUrl);
                    const videos = tweet.media.filter((m) => (m.type === 'video' || m.type === 'animated_gif') && m.videoUrl);
                    const photos = tweet.media.filter((m) => m.type === 'photo' && m.url);
                    const primaryVideo = videos[0];
                    const busyBookmark = Boolean(pendingBookmarkIds[tweet.id]);

                    return (
                      <article key={tweet.id} className="px-4 py-4">
                        <div className="flex items-start gap-3">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt={tweet.author.name}
                              className="h-9 w-9 rounded-full object-cover shrink-0 bg-neutral-500/15"
                            />
                          ) : (
                            <div className={`flex h-9 w-9 items-center justify-center rounded-full ${subtleBg} text-[12px] font-semibold shrink-0`}>
                              {(tweet.author.name || tweet.author.username || 'X').charAt(0).toUpperCase()}
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex items-center gap-1.5 text-[13.5px]">
                                <span className="font-semibold truncate">{tweet.author.name}</span>
                                <span className={`${muted} truncate`}>@{tweet.author.username}</span>
                                {tweet.createdAt && (
                                  <span className={`${muted} shrink-0`}>· {formatRelativeDate(tweet.createdAt)}</span>
                                )}
                              </div>
                              <a
                                href={tweet.url}
                                target="_blank"
                                rel="noreferrer"
                                title="Open on X"
                                className={`flex h-7 w-7 items-center justify-center rounded-md shrink-0 ${btnGhost}`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>

                            {tweet.text && (
                              <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[1.48]">
                                {tweet.text}
                              </p>
                            )}

                            {/* Inline X-style video player */}
                            {primaryVideo && primaryVideo.videoUrl && (
                              <div className="mt-3 overflow-hidden rounded-xl">
                                <XMediaPlayer
                                  src={primaryVideo.videoUrl}
                                  poster={primaryVideo.previewImageUrl ? proxyImgUrl(primaryVideo.previewImageUrl) : undefined}
                                  sourcePageUrl={tweet.url}
                                  title={`${tweet.author.username}-${tweet.id}`}
                                  durationHintSec={primaryVideo.durationSec}
                                  isGif={primaryVideo.type === 'animated_gif'}
                                  loop={primaryVideo.type === 'animated_gif'}
                                />
                              </div>
                            )}

                            {/* Photos grid with direct download buttons */}
                            {photos.length > 0 && (
                              <div
                                className={`mt-3 grid gap-1.5 overflow-hidden rounded-xl ${
                                  photos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                                }`}
                              >
                                {photos.map((photo, idx) => {
                                  const dlKey = `${tweet.id}-img-${idx}`;
                                  const src = proxyImgUrl(photo.url);
                                  return (
                                    <div key={photo.key} className="relative group overflow-hidden rounded-lg bg-black/10">
                                      {src && (
                                        <img
                                          src={src}
                                          alt={`Post media ${idx + 1}`}
                                          loading="lazy"
                                          className="w-full max-h-[340px] object-cover"
                                        />
                                      )}
                                      {photo.url && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleDownloadMedia(
                                              dlKey,
                                              photo.url!,
                                              'image',
                                              `${tweet.author.username}-${tweet.id}-${idx + 1}`,
                                              tweet.url
                                            )
                                          }
                                          disabled={downloadingKey === dlKey}
                                          className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-[11px] font-medium text-white hover:bg-black cursor-pointer"
                                          title="Download image"
                                        >
                                          {downloadingKey === dlKey ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <ImageIcon className="w-3 h-3" />
                                          )}
                                          <span>Save</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Metrics + actions row */}
                            <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] ${muted}`}>
                              <div className="flex items-center gap-4">
                                <span className="inline-flex items-center gap-1">
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  {formatCompactCount(tweet.metrics.replies)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Repeat2 className="w-3.5 h-3.5" />
                                  {formatCompactCount(tweet.metrics.retweets)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Heart className="w-3.5 h-3.5" />
                                  {formatCompactCount(tweet.metrics.likes)}
                                </span>
                              </div>

                              <div className="flex items-center gap-1">
                                {primaryVideo?.videoUrl && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDownloadMedia(
                                          `${tweet.id}-mp4`,
                                          primaryVideo.videoUrl!,
                                          'mp4',
                                          `${tweet.author.username}-${tweet.id}`,
                                          tweet.url
                                        )
                                      }
                                      disabled={downloadingKey === `${tweet.id}-mp4`}
                                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium cursor-pointer ${btnGhost}`}
                                      title="Download MP4"
                                    >
                                      {downloadingKey === `${tweet.id}-mp4` ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Download className="w-3 h-3" />
                                      )}
                                      <span>MP4</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDownloadMedia(
                                          `${tweet.id}-mp3`,
                                          primaryVideo.videoUrl!,
                                          'mp3',
                                          `${tweet.author.username}-${tweet.id}`,
                                          tweet.url
                                        )
                                      }
                                      disabled={downloadingKey === `${tweet.id}-mp3`}
                                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium cursor-pointer ${btnGhost}`}
                                      title="Extract MP3 audio"
                                    >
                                      {downloadingKey === `${tweet.id}-mp3` ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Music className="w-3 h-3" />
                                      )}
                                      <span>MP3</span>
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() => void handleToggleBookmark(tweet)}
                                  disabled={busyBookmark}
                                  title={tweet.bookmarked ? 'Remove bookmark on X' : 'Bookmark on X'}
                                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md cursor-pointer ${
                                    tweet.bookmarked
                                      ? isDark
                                        ? 'text-white bg-white/10'
                                        : 'text-[#111111] bg-black/10'
                                      : btnGhost
                                  }`}
                                >
                                  {busyBookmark ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Bookmark className={`w-3.5 h-3.5 ${tweet.bookmarked ? 'fill-current' : ''}`} />
                                  )}
                                </button>

                                {onChatWithPost && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onChatWithPost(
                                        tweet.url,
                                        `${tweet.author.name} (@${tweet.author.username})`,
                                        tweet.text
                                      );
                                      onClose();
                                    }}
                                    title="Ask in chat"
                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md cursor-pointer ${btnGhost}`}
                                  >
                                    <MessageSquarePlus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {activeNext && (
                <div className="p-4">
                  <button
                    type="button"
                    onClick={() => void loadList(tab, true)}
                    disabled={activeLoading}
                    className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl border ${border} text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${btnGhost}`}
                  >
                    {activeLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more…</span>
                      </>
                    ) : (
                      <span>Load more</span>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
