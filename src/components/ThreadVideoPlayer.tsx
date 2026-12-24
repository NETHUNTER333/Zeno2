import React, { useMemo, useState } from 'react';
import { Bookmark, ExternalLink, MessageSquare, Play, Video } from 'lucide-react';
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
  const [nativeError, setNativeError] = useState(false);

  const resolved = useMemo(() => {
    const parsed = parseVideoUrl(url);
    const platform = video?.platform || parsed?.platform || 'generic';
    const platformLabel = video?.platformLabel || parsed?.platformLabel || 'Post';
    const directVideoUrl = video?.directVideoUrl || parsed?.directVideoUrl;
    const rawEmbed = video?.embedUrl || parsed?.embedUrl;
    const embedUrl = buildEmbedUrlWithTheme(rawEmbed, platform, isDark, isPlaying && !autoExpand);
    const aspectRatio = video?.aspectRatio || parsed?.aspectRatio || '16/9';
    const poster = thumbnailUrl || video?.thumbnailUrl;
    return {
      platform,
      platformLabel,
      directVideoUrl,
      embedUrl,
      aspectRatio,
      poster,
      duration: video?.duration,
      author: video?.author,
    };
  }, [url, video, thumbnailUrl, isDark, isPlaying, autoExpand]);

  const canPlayNative = Boolean(resolved.directVideoUrl) && !nativeError;
  const canPlayEmbed = Boolean(resolved.embedUrl);
  const hasAnyPlayer = canPlayNative || canPlayEmbed;

  const isVertical = resolved.aspectRatio === '9/16';
  const isPortrait = resolved.aspectRatio === '4/5';

  const containerFrameClass = cn(
    'relative w-full overflow-hidden rounded-xl border',
    isDark ? 'bg-[#09090b] border-white/[0.09]' : 'bg-zinc-100/80 border-black/[0.08]'
  );

  const aspectClass = compact
    ? 'aspect-video'
    : isVertical
      ? 'aspect-[9/16] max-h-[460px] mx-auto max-w-[290px]'
      : isPortrait
        ? 'aspect-[4/5] max-h-[440px] mx-auto max-w-[360px]'
        : 'aspect-video';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full space-y-2"
    >
      <div className={containerFrameClass}>
        {isPlaying && hasAnyPlayer ? (
          <div className={cn('relative w-full bg-black', isVertical || isPortrait ? 'min-h-[380px] flex items-center justify-center' : aspectClass)}>
            {canPlayNative ? (
              <video
                src={resolved.directVideoUrl}
                poster={resolved.poster}
                controls
                playsInline
                autoPlay={isPlaying && !autoExpand}
                preload="metadata"
                onError={() => setNativeError(true)}
                className={cn(
                  'w-full h-full object-contain bg-black',
                  isVertical || isPortrait ? 'max-h-[480px]' : 'absolute inset-0'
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
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                className={cn(
                  'w-full border-0 bg-white dark:bg-[#09090b]',
                  isVertical
                    ? 'h-[480px] max-w-[340px] mx-auto'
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
            onClick={() => {
              if (hasAnyPlayer) {
                setIsPlaying(true);
              } else {
                window.open(url, '_blank', 'noopener,noreferrer');
              }
            }}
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

            {/* Subtle dark scrim for crisp contrast */}
            <div className="absolute inset-0 bg-black/28 group-hover:bg-black/38 transition-colors" />

            {/* Center play circle */}
            <span className="relative z-10 size-12 rounded-full bg-white/92 text-zinc-950 flex items-center justify-center shadow-md transition-transform duration-200 group-hover:scale-105">
              <Play className="size-5 ml-0.5 fill-zinc-950" strokeWidth={1.5} />
            </span>

            {/* Top-left calm platform label */}
            <span className="absolute top-2.5 left-2.5 z-10 inline-flex items-center px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-semibold backdrop-blur-md">
              {resolved.platformLabel}
            </span>

            {/* Bottom-right duration badge */}
            {resolved.duration && (
              <span className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center px-2 py-0.5 rounded-full bg-black/75 text-white text-[11px] font-semibold tabular-nums backdrop-blur-md">
                {resolved.duration}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Clean calm metadata + action strip */}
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
