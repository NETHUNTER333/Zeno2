import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ExternalLink, Loader2, MessageSquare, Play, Video } from 'lucide-react';
import { buildEmbedUrlWithTheme, parseVideoUrl, type ThreadVideoInfo } from '@/lib/videoEmbeds';
import { cn } from '@/lib/utils';

interface ThreadVideoPlayerProps {
  url: string;
  title?: string;
  thumbnailUrl?: string;
  video?: ThreadVideoInfo;
  isDark: boolean;
  /** When true, loads player immediately instead of showing a lightweight click-to-play facade */
  autoExpand?: boolean;
  compact?: boolean;
  onDiscuss?: () => void;
  onBookmark?: () => void;
  showActions?: boolean;
}

interface TikTokResolvedMedia {
  directVideoUrl?: string;
  streamProxyUrl?: string;
  embedUrl?: string;
  thumbnailUrl?: string;
  author?: string;
  duration?: string;
}

/**
 * Calm, monochrome universal inline video player for Threads.
 * Supports YouTube, Bilibili, Reddit, X, Instagram, Meta Threads, TikTok, Vimeo, Twitch,
 * Dailymotion, and direct HTML5 video streams (.mp4 / .webm / .mov / v.redd.it fallback_url).
 */
export const ThreadVideoPlayer: React.FC<ThreadVideoPlayerProps> = ({
  url,
  title,
  thumbnailUrl,
  video,
  isDark,
  autoExpand = false,
  compact = false,
  onDiscuss,
  onBookmark,
  showActions = true,
}) => {
  const [isPlaying, setIsPlaying] = useState(autoExpand);
  const [nativeStage, setNativeStage] = useState<'primary' | 'proxy' | 'failed'>('primary');
  const [isResolvingTikTok, setIsResolvingTikTok] = useState(false);
  const [tikTokMedia, setTikTokMedia] = useState<TikTokResolvedMedia | null>(null);
  const tikTokResolveAttemptedRef = useRef(false);

  const parsedUrl = useMemo(() => parseVideoUrl(url), [url]);
  const basePlatform = video?.platform || parsedUrl?.platform || 'generic';
  const baseDirectUrl = video?.directVideoUrl || parsedUrl?.directVideoUrl;

  const resolveTikTokMedia = async (): Promise<TikTokResolvedMedia | null> => {
    if (tikTokMedia) return tikTokMedia;
    if (tikTokResolveAttemptedRef.current) return null;
    tikTokResolveAttemptedRef.current = true;
    setIsResolvingTikTok(true);
    try {
      const res = await fetch(`/api/threads/tiktok/resolve?url=${encodeURIComponent(url)}`);
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        const next: TikTokResolvedMedia = {
          directVideoUrl: typeof data.directVideoUrl === 'string' ? data.directVideoUrl : undefined,
          streamProxyUrl: typeof data.streamProxyUrl === 'string' ? data.streamProxyUrl : undefined,
          embedUrl: typeof data.embedUrl === 'string' ? data.embedUrl : undefined,
          thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
          author: typeof data.author === 'string' ? data.author : undefined,
          duration: typeof data.duration === 'string' ? data.duration : undefined,
        };
        setTikTokMedia(next);
        return next;
      }
    } catch {
      // Fall back silently to embed player
    } finally {
      setIsResolvingTikTok(false);
    }
    return null;
  };

  useEffect(() => {
    if (autoExpand && basePlatform === 'tiktok' && !baseDirectUrl && !tikTokMedia && !tikTokResolveAttemptedRef.current) {
      void resolveTikTokMedia();
    }
  }, [autoExpand, basePlatform, baseDirectUrl, tikTokMedia]);

  const resolved = useMemo(() => {
    const platform = basePlatform;
    const platformLabel = video?.platformLabel || parsedUrl?.platformLabel || 'Post';
    const primaryVideoUrl = baseDirectUrl || tikTokMedia?.directVideoUrl;
    const proxyVideoUrl = tikTokMedia?.streamProxyUrl;
    const activeNativeUrl =
      nativeStage === 'primary'
        ? primaryVideoUrl || proxyVideoUrl
        : nativeStage === 'proxy'
          ? proxyVideoUrl
          : undefined;
    const rawEmbed = tikTokMedia?.embedUrl || video?.embedUrl || parsedUrl?.embedUrl;
    const embedUrl = buildEmbedUrlWithTheme(rawEmbed, platform, isDark, isPlaying && !autoExpand);
    const aspectRatio = video?.aspectRatio || parsedUrl?.aspectRatio || '16/9';
    const poster = thumbnailUrl || video?.thumbnailUrl || tikTokMedia?.thumbnailUrl;
    return {
      platform,
      platformLabel,
      activeNativeUrl,
      hasProxyFallback: Boolean(proxyVideoUrl && nativeStage === 'primary' && primaryVideoUrl !== proxyVideoUrl),
      embedUrl,
      aspectRatio,
      poster,
      duration: video?.duration || tikTokMedia?.duration,
      author: video?.author || tikTokMedia?.author,
    };
  }, [
    basePlatform,
    baseDirectUrl,
    video,
    parsedUrl,
    tikTokMedia,
    nativeStage,
    thumbnailUrl,
    isDark,
    isPlaying,
    autoExpand,
  ]);

  const canPlayNative = Boolean(resolved.activeNativeUrl) && nativeStage !== 'failed';
  const canPlayEmbed = Boolean(resolved.embedUrl);
  const hasAnyPlayer = canPlayNative || canPlayEmbed || resolved.platform === 'tiktok';

  const isVertical = resolved.aspectRatio === '9/16';
  const isPortrait = resolved.aspectRatio === '4/5';

  const containerFrameClass = cn(
    'relative w-full overflow-hidden rounded-xl border',
    isDark ? 'bg-[#09090b] border-white/[0.09]' : 'bg-zinc-100/80 border-black/[0.08]'
  );

  const aspectClass = compact
    ? 'aspect-video'
    : isVertical
      ? 'aspect-[9/16] max-h-[500px] mx-auto max-w-[310px]'
      : isPortrait
        ? 'aspect-[4/5] max-h-[440px] mx-auto max-w-[360px]'
        : 'aspect-video';

  const handlePlayClick = async () => {
    if (resolved.platform === 'tiktok' && !baseDirectUrl && !tikTokMedia) {
      await resolveTikTokMedia();
      setIsPlaying(true);
      return;
    }
    if (hasAnyPlayer) {
      setIsPlaying(true);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full space-y-2"
    >
      <div className={containerFrameClass}>
        {isPlaying && (canPlayNative || canPlayEmbed) ? (
          <div className={cn('relative w-full bg-black', isVertical || isPortrait ? 'min-h-[420px] flex items-center justify-center' : aspectClass)}>
            {canPlayNative ? (
              <video
                key={resolved.activeNativeUrl}
                src={resolved.activeNativeUrl}
                poster={resolved.poster}
                controls
                playsInline
                autoPlay={isPlaying}
                preload="auto"
                onError={() => {
                  if (resolved.hasProxyFallback) {
                    setNativeStage('proxy');
                  } else {
                    setNativeStage('failed');
                  }
                }}
                className={cn(
                  'w-full h-full object-contain bg-black',
                  isVertical || isPortrait ? 'max-h-[520px]' : 'absolute inset-0'
                )}
              />
            ) : (
              <iframe
                src={resolved.embedUrl}
                title={title || `${resolved.platformLabel} player`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen; web-share"
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                sandbox={
                  resolved.platform === 'tiktok'
                    ? undefined
                    : 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox'
                }
                className={cn(
                  'w-full border-0 bg-white dark:bg-[#09090b]',
                  isVertical
                    ? 'h-[520px] max-w-[340px] mx-auto'
                    : isPortrait
                      ? 'h-[460px] max-w-[400px] mx-auto'
                      : 'absolute inset-0 h-full'
                )}
              />
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handlePlayClick()}
            disabled={isResolvingTikTok}
            className={cn(
              'group relative w-full overflow-hidden flex items-center justify-center text-left cursor-pointer',
              aspectClass
            )}
            aria-label={hasAnyPlayer ? `Play ${resolved.platformLabel} video` : `Open ${resolved.platformLabel} post`}
          >
            {resolved.poster ? (
              <img
                src={resolved.poster}
                alt={title || ''}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <div
                className={cn(
                  'absolute inset-0 flex items-center justify-center',
                  isDark
                    ? 'bg-gradient-to-br from-[#141418] to-[#09090b]'
                    : 'bg-gradient-to-br from-zinc-100 to-zinc-200/70'
                )}
              >
                <Video
                  className={cn('size-8', isDark ? 'text-zinc-600' : 'text-zinc-400')}
                  strokeWidth={1.6}
                />
              </div>
            )}

            <div className="absolute inset-0 bg-black/28 group-hover:bg-black/38 transition-colors" />

            <span className="relative z-10 size-12 rounded-full bg-white/92 text-zinc-950 flex items-center justify-center shadow-md transition-transform duration-200 group-hover:scale-105">
              {isResolvingTikTok ? (
                <Loader2 className="size-5 animate-spin text-zinc-950" strokeWidth={2.2} />
              ) : (
                <Play className="size-5 ml-0.5 fill-zinc-950" strokeWidth={1.5} />
              )}
            </span>

            <span className="absolute top-2.5 left-2.5 z-10 inline-flex items-center px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-semibold backdrop-blur-md">
              {resolved.platformLabel}
            </span>

            {resolved.duration && (
              <span className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center px-2 py-0.5 rounded-full bg-black/75 text-white text-[11px] font-semibold tabular-nums backdrop-blur-md">
                {resolved.duration}
              </span>
            )}
          </button>
        )}
      </div>

      {showActions && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5 min-w-0 text-[11.5px]">
            <span
              className={cn(
                'font-semibold',
                isDark ? 'text-zinc-200' : 'text-zinc-900'
              )}
            >
              {resolved.platformLabel}
            </span>
            {resolved.author && (
              <>
                <span className={isDark ? 'text-zinc-600' : 'text-zinc-300'}>·</span>
                <span className={cn('truncate font-medium', isDark ? 'text-zinc-400' : 'text-zinc-500')}>
                  {resolved.author}
                </span>
              </>
            )}
            {resolved.duration && isPlaying && (
              <>
                <span className={isDark ? 'text-zinc-600' : 'text-zinc-300'}>·</span>
                <span className={cn('tabular-nums', isDark ? 'text-zinc-400' : 'text-zinc-500')}>
                  {resolved.duration}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onDiscuss && (
              <button
                type="button"
                onClick={onDiscuss}
                className={cn(
                  'inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11.5px] font-semibold transition-colors cursor-pointer',
                  isDark
                    ? 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]'
                    : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200/80'
                )}
              >
                <MessageSquare className="size-3" strokeWidth={2.1} />
                Discuss
              </button>
            )}
            {onBookmark && (
              <button
                type="button"
                onClick={onBookmark}
                title="Save to Bookmarks"
                aria-label="Save to Bookmarks"
                className={cn(
                  'inline-flex items-center justify-center size-7 rounded-full transition-colors cursor-pointer',
                  isDark
                    ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                    : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100'
                )}
              >
                <Bookmark className="size-3.5" strokeWidth={2} />
              </button>
            )}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open on ${resolved.platformLabel}`}
              aria-label={`Open on ${resolved.platformLabel}`}
              className={cn(
                'inline-flex items-center justify-center size-7 rounded-full transition-colors',
                isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                  : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100'
              )}
            >
              <ExternalLink className="size-3.5" strokeWidth={2} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
