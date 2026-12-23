import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, apiUrl } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';

export interface XMediaPlayerProps {
  src: string;
  poster?: string;
  sourcePageUrl?: string;
  title?: string;
  durationHintSec?: number;
  autoPlay?: boolean;
  loop?: boolean;
  isGif?: boolean;
  className?: string;
  onDownloadComplete?: (sizeBytes: number) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function sanitizeFilename(input: string, fallback = 'kinich-video'): string {
  const clean = String(input || '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return clean || fallback;
}

function shouldPreferStreamProxy(rawUrl: string): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.includes('twimg.com') ||
      host.includes('v.redd.it') ||
      host.includes('redditmedia.com') ||
      host.includes('tiktokcdn') ||
      host.includes('fbcdn.net') ||
      host.includes('cdninstagram.com') ||
      host.includes('scontent')
    );
  } catch {
    return false;
  }
}

function toStreamProxyUrl(rawUrl: string): string {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return apiUrl(`/api/media/stream?url=${encodeURIComponent(rawUrl)}`);
}

/**
 * X / Twitter inspired inline media player with auto-hiding controls,
 * precision scrubber, double-tap seek, speed toggle, mute, PiP, fullscreen,
 * and integrated server-proxied MP4 download button.
 */
export const XMediaPlayer: React.FC<XMediaPlayerProps> = ({
  src,
  poster,
  sourcePageUrl,
  title = 'video',
  durationHintSec,
  autoPlay = false,
  loop = false,
  isGif = false,
  className = '',
  onDownloadComplete,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const skipTimerRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHintSec || 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [muted, setMuted] = useState(Boolean(isGif));
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [skipFeedback, setSkipFeedback] = useState<'left' | 'right' | null>(null);
  const [downloadState, setDownloadState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [downloadLabel, setDownloadLabel] = useState<string>('');
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [usingProxy, setUsingProxy] = useState(() => shouldPreferStreamProxy(src));
  const [posterFailed, setPosterFailed] = useState(false);

  const effectiveSrc = usingProxy ? toStreamProxyUrl(src) : src;
  const effectivePoster =
    poster && !posterFailed
      ? shouldPreferStreamProxy(poster)
        ? toStreamProxyUrl(poster)
        : poster
      : undefined;

  useEffect(() => {
    setPipSupported(
      typeof document !== 'undefined' &&
        Boolean((document as any).pictureInPictureEnabled)
    );
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      if (!isScrubbingRef.current) {
        setShowControls(false);
      }
    }, 2600);
  }, [clearHideTimer]);

  const revealControls = useCallback(() => {
    setShowControls(true);
    const vid = videoRef.current;
    if (vid && !vid.paused) {
      scheduleHideControls();
    }
  }, [scheduleHideControls]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
    };
  }, [clearHideTimer]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    setHasError(false);
    setCurrentTime(0);
    setBufferedPct(0);
    setDuration(durationHintSec || 0);
    setIsPlaying(false);
    setShowControls(true);
    setUsingProxy(shouldPreferStreamProxy(src));
    setPosterFailed(false);
    setDownloadMenuOpen(false);
  }, [src, durationHintSec]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) {
      vid
        .play()
        .then(() => {
          setIsPlaying(true);
          scheduleHideControls();
        })
        .catch(() => {
          setHasError(false);
          setIsPlaying(false);
          setShowControls(true);
        });
    } else {
      vid.pause();
      setIsPlaying(false);
      clearHideTimer();
      setShowControls(true);
    }
  }, [clearHideTimer, scheduleHideControls]);

  const seekBy = useCallback((deltaSec: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const total = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
    const next = Math.max(0, Math.min(total || 0, (vid.currentTime || 0) + deltaSec));
    vid.currentTime = next;
    setCurrentTime(next);
    setSkipFeedback(deltaSec < 0 ? 'left' : 'right');
    if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    skipTimerRef.current = window.setTimeout(() => setSkipFeedback(null), 550);
    revealControls();
  }, [duration, revealControls]);

  const seekToClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      const vid = videoRef.current;
      const total =
        vid && Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      if (!track || !vid || total <= 0) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const target = ratio * total;
      vid.currentTime = target;
      setCurrentTime(target);
    },
    [duration]
  );

  const toggleMute = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = !vid.muted;
    setMuted(vid.muted);
    revealControls();
  }, [revealControls]);

  const cycleSpeed = useCallback(() => {
    const vid = videoRef.current;
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    if (vid) vid.playbackRate = next;
    revealControls();
  }, [playbackRate, revealControls]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    const vid = videoRef.current as any;
    if (!el) return;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {
          vid?.webkitEnterFullscreen?.();
        });
      } else if (vid?.webkitEnterFullscreen) {
        vid.webkitEnterFullscreen();
      }
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
    revealControls();
  }, [revealControls]);

  const togglePip = useCallback(() => {
    const vid = videoRef.current as any;
    if (!vid) return;
    if ((document as any).pictureInPictureElement) {
      (document as any).exitPictureInPicture?.().catch(() => {});
    } else {
      vid.requestPictureInPicture?.().catch(() => {});
    }
    revealControls();
  }, [revealControls]);

  const handleDownload = useCallback(
    async (
      e: React.MouseEvent,
      format: 'mp4' | 'mp3' | 'image' = 'mp4'
    ) => {
      e.stopPropagation();
      if (downloadState === 'loading') return;
      const targetUrl = format === 'image' ? poster || '' : src;
      if (!targetUrl) return;

      setDownloadMenuOpen(false);
      setDownloadState('loading');
      setDownloadLabel(format === 'mp3' ? 'MP3...' : format === 'image' ? 'Image...' : 'MP4...');
      revealControls();

      const ext = format === 'mp3' ? 'mp3' : format === 'image' ? 'jpg' : 'mp4';
      const baseName = sanitizeFilename(title);
      const fileName = `${baseName}.${ext}`;

      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/media/pull', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: sourcePageUrl || targetUrl,
            mediaUrl: targetUrl,
            format,
            filename: baseName,
          }),
        });

        if (!res.ok) {
          throw new Error(`Proxy returned HTTP ${res.status}`);
        }

        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
        setDownloadState('done');
        setDownloadLabel('Saved');
        onDownloadComplete?.(blob.size);
        window.setTimeout(() => {
          setDownloadState('idle');
          setDownloadLabel('');
        }, 2000);
        return;
      } catch {
        // Fallback: direct stream download for mp4 / image
        if (format !== 'mp3') {
          try {
            const anchor = document.createElement('a');
            anchor.href = toStreamProxyUrl(targetUrl);
            anchor.download = fileName;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setDownloadState('done');
            setDownloadLabel('Opened');
            window.setTimeout(() => {
              setDownloadState('idle');
              setDownloadLabel('');
            }, 2000);
            return;
          } catch {}
        }
        setDownloadState('error');
        setDownloadLabel('Failed');
        window.setTimeout(() => {
          setDownloadState('idle');
          setDownloadLabel('');
        }, 2400);
      }
    },
    [downloadState, onDownloadComplete, poster, revealControls, sourcePageUrl, src, title]
  );

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'right' | 'center' =
      xRatio < 0.3 ? 'left' : xRatio > 0.7 ? 'right' : 'center';
    const now = Date.now();

    if (now - lastTapRef.current.time < 280 && lastTapRef.current.side === side && side !== 'center') {
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current = { time: 0, side: 'center' };
      return;
    }

    lastTapRef.current = { time: now, side };

    if (!isPlaying) {
      togglePlay();
    } else if (showControls) {
      togglePlay();
    } else {
      revealControls();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      toggleMute();
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekBy(-5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekBy(5);
    }
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const remainingSec = Math.max(0, duration - currentTime);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={revealControls}
      onMouseLeave={() => {
        if (isPlaying && !isScrubbingRef.current) setShowControls(false);
      }}
      className={`group/xplayer relative w-full bg-black rounded-2xl overflow-hidden select-none outline-none border border-black/10 dark:border-white/[0.12] ${
        isFullscreen ? 'rounded-none border-0 h-screen' : 'aspect-video max-h-[72dvh]'
      } ${className}`}
    >
      {/* Core HTML5 Video Surface (auto-routes restricted CDNs via /api/media/stream Range proxy) */}
      <video
        key={effectiveSrc}
        ref={videoRef}
        src={effectiveSrc}
        poster={effectivePoster}
        playsInline
        preload="metadata"
        autoPlay={autoPlay || isGif}
        loop={loop || isGif}
        muted={muted}
        onPlay={() => {
          setIsPlaying(true);
          setIsBuffering(false);
          setHasError(false);
          scheduleHideControls();
        }}
        onPause={() => {
          setIsPlaying(false);
          clearHideTimer();
          setShowControls(true);
        }}
        onEnded={() => {
          setIsPlaying(false);
          clearHideTimer();
          setShowControls(true);
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          setHasError(false);
        }}
        onCanPlay={() => {
          setIsBuffering(false);
          setHasError(false);
        }}
        onError={() => {
          // Automatically retry once through our server-side Range streaming proxy before failing
          if (!usingProxy && /^https?:\/\//i.test(src)) {
            setUsingProxy(true);
            setIsBuffering(true);
            setHasError(false);
            return;
          }
          setHasError(true);
          setIsBuffering(false);
          setShowControls(true);
        }}
        onLoadedMetadata={(e) => {
          const vid = e.currentTarget;
          if (Number.isFinite(vid.duration) && vid.duration > 0) {
            setDuration(vid.duration);
          }
          vid.playbackRate = playbackRate;
        }}
        onTimeUpdate={(e) => {
          if (isScrubbingRef.current) return;
          const vid = e.currentTarget;
          setCurrentTime(vid.currentTime || 0);
          if (vid.buffered && vid.buffered.length > 0 && vid.duration > 0) {
            const end = vid.buffered.end(vid.buffered.length - 1);
            setBufferedPct(Math.min(100, Math.max(0, (end / vid.duration) * 100)));
          }
        }}
        className="w-full h-full object-contain bg-black block"
      />

      {/* Tap / Double-Tap Surface */}
      <div
        onClick={handleSurfaceClick}
        className="absolute inset-0 z-10 cursor-pointer flex items-center justify-center"
      >
        {/* Double-tap seek indicator */}
        {skipFeedback && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 ${
              skipFeedback === 'left' ? 'left-8' : 'right-8'
            } flex flex-col items-center gap-1 px-3.5 py-2.5 rounded-full bg-black/70 backdrop-blur-md text-white text-xs font-medium pointer-events-none`}
          >
            {skipFeedback === 'left' ? (
              <RotateCcw className="w-4 h-4" />
            ) : (
              <RotateCw className="w-4 h-4" />
            )}
            <span className="font-mono text-[11px] tabular-nums">10s</span>
          </div>
        )}

        {/* Loading Spinner */}
        {isBuffering && !hasError && (
          <div className="size-12 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white pointer-events-none">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}

        {/* Iconic X Center Play Button (only when paused / ready) */}
        {!isPlaying && !isBuffering && !hasError && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label="Play video"
            className="size-14 sm:size-15 rounded-full bg-white/95 text-black border-2 border-white shadow-[0_8px_32px_rgba(0,0,0,0.45)] flex items-center justify-center transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer"
          >
            <Play className="w-6 h-6 fill-current ml-0.5" />
          </button>
        )}

        {/* Error state with direct fallback actions */}
        {hasError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="px-4 py-3 rounded-xl bg-black/80 backdrop-blur-md border border-white/15 text-center space-y-2.5 max-w-xs"
          >
            <p className="text-xs text-white/90 font-medium">Stream could not play inline</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => handleDownload(e, 'mp4')}
                className="h-8 px-3 rounded-full bg-white text-black text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>MP4</span>
              </button>
              <button
                type="button"
                onClick={(e) => handleDownload(e, 'mp3')}
                className="h-8 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Music className="w-3.5 h-3.5" />
                <span>MP3</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top Corner Pill: Duration badge when paused (X style) + GIF tag */}
      {!showControls && !isPlaying && isGif && (
        <div className="absolute bottom-3 left-3 z-20 px-1.5 py-0.5 rounded bg-black/75 text-white font-mono text-[10px] font-semibold tracking-wide pointer-events-none">
          GIF
        </div>
      )}

      {/* Top-right Save Menu (MP4 / MP3 / Cover Image) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-2.5 right-2.5 z-30 flex flex-col items-end gap-1.5 transition-opacity duration-200 ${
          showControls || !isPlaying || downloadState === 'loading' || downloadMenuOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (downloadState === 'loading') return;
            setDownloadMenuOpen((open) => !open);
          }}
          disabled={downloadState === 'loading'}
          title="Download media"
          aria-label="Download media"
          className="h-8 px-3 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md border border-white/15 text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-75"
        >
          {downloadState === 'loading' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : downloadState === 'done' ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>
            {downloadState === 'loading'
              ? downloadLabel || 'Saving...'
              : downloadState === 'done'
              ? downloadLabel || 'Saved'
              : downloadState === 'error'
              ? 'Failed'
              : 'Save'}
          </span>
        </button>

        {downloadMenuOpen && (
          <div className="min-w-[144px] py-1 rounded-xl bg-[#0e0e11]/95 backdrop-blur-md border border-white/15 shadow-xl text-white overflow-hidden">
            <button
              type="button"
              onClick={(e) => handleDownload(e, 'mp4')}
              className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-white/10 flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 opacity-80" />
              <span>Video (MP4)</span>
            </button>
            <button
              type="button"
              onClick={(e) => handleDownload(e, 'mp3')}
              className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-white/10 flex items-center gap-2 cursor-pointer"
            >
              <Music className="w-3.5 h-3.5 opacity-80" />
              <span>Audio (MP3)</span>
            </button>
            {poster && (
              <button
                type="button"
                onClick={(e) => handleDownload(e, 'image')}
                className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-white/10 flex items-center gap-2 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 opacity-80" />
                <span>Cover image</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Top-left subtle GIF or time badge when idle */}
      {!isPlaying && duration > 0 && !isGif && (
        <div className="absolute bottom-3 left-3 z-20 px-2 py-0.5 rounded-md bg-black/75 text-white font-mono text-[11px] font-medium tabular-nums pointer-events-none">
          {formatClock(remainingSec)}
        </div>
      )}

      {/* Bottom X-Style Overlay Control Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 pt-10 pb-2.5 px-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
          showControls || isScrubbing || !isPlaying
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
        style={{
          visibility: !isPlaying && currentTime === 0 ? 'hidden' : 'visible',
        }}
      >
        {/* Precision Hairline Scrubber */}
        <div
          ref={trackRef}
          role="slider"
          aria-label="Seek video"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={(e) => {
            isScrubbingRef.current = true;
            setIsScrubbing(true);
            e.currentTarget.setPointerCapture?.(e.pointerId);
            seekToClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!isScrubbingRef.current) return;
            seekToClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            if (!isScrubbingRef.current) return;
            isScrubbingRef.current = false;
            setIsScrubbing(false);
            e.currentTarget.releasePointerCapture?.(e.pointerId);
            if (isPlaying) scheduleHideControls();
          }}
          className="group/scrub relative w-full h-5 flex items-center cursor-pointer touch-none"
        >
          <div className="relative w-full h-[3px] group-hover/scrub:h-[5px] transition-[height] duration-150 rounded-full bg-white/30 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-white/40 rounded-full"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-white rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white shadow transition-transform duration-150 pointer-events-none ${
              isScrubbing
                ? 'size-3.5 scale-100'
                : 'size-3 scale-0 group-hover/scrub:scale-100'
            }`}
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Bottom Controls Row */}
        <div className="flex items-center justify-between gap-2 pt-0.5 text-white">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="size-8 rounded-full hover:bg-white/15 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <span className="font-mono text-[11px] tabular-nums text-white/95 whitespace-nowrap">
              {formatClock(currentTime)}
              {duration > 0 ? ` / ${formatClock(duration)}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={cycleSpeed}
              title="Playback speed"
              aria-label="Playback speed"
              className="h-7 px-1.5 rounded-full hover:bg-white/15 font-mono text-[11px] font-medium tabular-nums text-white/90 transition-colors cursor-pointer"
            >
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={toggleMute}
              title={muted ? 'Unmute' : 'Mute'}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="size-8 rounded-full hover:bg-white/15 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={(e) => handleDownload(e, 'mp4')}
              disabled={downloadState === 'loading'}
              title="Download MP4"
              aria-label="Download MP4"
              className="size-8 rounded-full hover:bg-white/15 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
            >
              {downloadState === 'loading' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : downloadState === 'done' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
            </button>

            {pipSupported && (
              <button
                type="button"
                onClick={togglePip}
                title="Picture in Picture"
                aria-label="Picture in Picture"
                className="hidden sm:inline-flex size-8 rounded-full hover:bg-white/15 items-center justify-center transition-colors cursor-pointer"
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="size-8 rounded-full hover:bg-white/15 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
