import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';

export interface VideoPlayerContextValue {
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  isFullscreen: boolean;
  togglePlay: () => void;
  seek: (timeSec: number) => void;
  setVolumeLevel: (vol: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
}

const VideoPlayerContext = createContext<VideoPlayerContextValue | null>(null);

export function useVideoPlayer(): VideoPlayerContextValue {
  const ctx = useContext(VideoPlayerContext);
  if (!ctx) {
    throw new Error('VideoPlayer subcomponents must be used within <VideoPlayer>');
  }
  return ctx;
}

function formatClock(seconds: number, negative = false): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return negative ? `-${formatted}` : formatted;
}

export interface VideoPlayerProps {
  children: React.ReactNode;
  className?: string;
  /** Optional controlled playback state for canvas / custom studio players */
  isPlaying?: boolean;
  currentTime?: number;
  duration?: number;
  volume?: number;
  muted?: boolean;
  onTogglePlay?: () => void;
  onSeek?: (timeSec: number) => void;
  onVolumeChange?: (vol: number) => void;
  onToggleMute?: () => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  children,
  className = '',
  isPlaying: controlledPlaying,
  currentTime: controlledTime,
  duration: controlledDuration,
  volume: controlledVolume,
  muted: controlledMuted,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [internalPlaying, setInternalPlaying] = useState(false);
  const [internalTime, setInternalTime] = useState(0);
  const [internalDuration, setInternalDuration] = useState(0);
  const [internalVolume, setInternalVolume] = useState(1);
  const [internalMuted, setInternalMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isControlled =
    typeof controlledPlaying === 'boolean' ||
    typeof controlledTime === 'number' ||
    typeof controlledDuration === 'number';

  const isPlaying =
    typeof controlledPlaying === 'boolean' ? controlledPlaying : internalPlaying;
  const currentTime =
    typeof controlledTime === 'number' ? controlledTime : internalTime;
  const duration =
    typeof controlledDuration === 'number' ? controlledDuration : internalDuration;
  const volume =
    typeof controlledVolume === 'number' ? controlledVolume : internalVolume;
  const muted =
    typeof controlledMuted === 'boolean' ? controlledMuted : internalMuted;

  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement;
      setIsFullscreen(Boolean(fsEl && containerRef.current && fsEl === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    if (onTogglePlay) {
      onTogglePlay();
      return;
    }
    const vid = videoRef.current;
    if (!vid) {
      setInternalPlaying((p) => !p);
      return;
    }
    if (vid.paused) {
      vid.play().catch(() => {});
      setInternalPlaying(true);
    } else {
      vid.pause();
      setInternalPlaying(false);
    }
  }, [onTogglePlay]);

  const seek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(duration || 0, timeSec));
      if (onSeek) {
        onSeek(clamped);
        return;
      }
      const vid = videoRef.current;
      if (vid) {
        vid.currentTime = clamped;
      }
      setInternalTime(clamped);
    },
    [duration, onSeek]
  );

  const setVolumeLevel = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      if (onVolumeChange) {
        onVolumeChange(clamped);
      } else {
        const vid = videoRef.current;
        if (vid) {
          vid.volume = clamped;
          vid.muted = clamped === 0;
        }
        setInternalVolume(clamped);
        setInternalMuted(clamped === 0);
      }
    },
    [onVolumeChange]
  );

  const toggleMute = useCallback(() => {
    if (onToggleMute) {
      onToggleMute();
      return;
    }
    const vid = videoRef.current;
    if (vid) {
      vid.muted = !vid.muted;
      setInternalMuted(vid.muted);
    } else {
      setInternalMuted((m) => !m);
    }
  }, [onToggleMute]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (isControlled) return;
    const vid = videoRef.current;
    if (!vid) return;

    const handleTime = () => setInternalTime(vid.currentTime || 0);
    const handleMeta = () => setInternalDuration(Number.isFinite(vid.duration) ? vid.duration : 0);
    const handlePlay = () => setInternalPlaying(true);
    const handlePause = () => setInternalPlaying(false);
    const handleEnded = () => setInternalPlaying(false);

    vid.addEventListener('timeupdate', handleTime);
    vid.addEventListener('loadedmetadata', handleMeta);
    vid.addEventListener('durationchange', handleMeta);
    vid.addEventListener('play', handlePlay);
    vid.addEventListener('pause', handlePause);
    vid.addEventListener('ended', handleEnded);

    return () => {
      vid.removeEventListener('timeupdate', handleTime);
      vid.removeEventListener('loadedmetadata', handleMeta);
      vid.removeEventListener('durationchange', handleMeta);
      vid.removeEventListener('play', handlePlay);
      vid.removeEventListener('pause', handlePause);
      vid.removeEventListener('ended', handleEnded);
    };
  }, [isControlled]);

  const ctxValue = useMemo<VideoPlayerContextValue>(
    () => ({
      containerRef,
      videoRef,
      isPlaying,
      currentTime,
      duration,
      volume,
      muted,
      isFullscreen,
      togglePlay,
      seek,
      setVolumeLevel,
      toggleMute,
      toggleFullscreen,
    }),
    [
      isPlaying,
      currentTime,
      duration,
      volume,
      muted,
      isFullscreen,
      togglePlay,
      seek,
      setVolumeLevel,
      toggleMute,
      toggleFullscreen,
    ]
  );

  return (
    <VideoPlayerContext.Provider value={ctxValue}>
      <div
        ref={containerRef}
        className={`group/player relative w-full overflow-hidden rounded-2xl bg-black text-white border border-white/15 shadow-xl select-none flex flex-col justify-between ${className}`}
      >
        {children}
      </div>
    </VideoPlayerContext.Provider>
  );
};

export interface VideoPlayerVideoProps
  extends React.VideoHTMLAttributes<HTMLVideoElement> {
  src?: string;
  children?: React.ReactNode;
  className?: string;
}

export const VideoPlayerVideo: React.FC<VideoPlayerVideoProps> = ({
  src,
  children,
  className = '',
  ...rest
}) => {
  const { videoRef, togglePlay } = useVideoPlayer();

  if (children) {
    return (
      <div className={`relative w-full aspect-video bg-black overflow-hidden ${className}`}>
        {children}
      </div>
    );
  }

  return (
    <div
      onClick={togglePlay}
      className={`relative w-full aspect-video bg-black overflow-hidden cursor-pointer ${className}`}
    >
      <video
        ref={videoRef}
        src={src}
        playsInline
        className="w-full h-full object-contain block bg-black"
        {...rest}
      />
    </div>
  );
};

export interface VideoPlayerControlsProps {
  children: React.ReactNode;
  className?: string;
}

export const VideoPlayerControls: React.FC<VideoPlayerControlsProps> = ({
  children,
  className = '',
}) => {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`w-full px-3.5 py-2.5 bg-[#0a0a0c] border-t border-white/12 flex items-center gap-3 text-white ${className}`}
    >
      {children}
    </div>
  );
};

export interface VideoPlayerPlayProps {
  className?: string;
}

export const VideoPlayerPlay: React.FC<VideoPlayerPlayProps> = ({ className = '' }) => {
  const { isPlaying, togglePlay } = useVideoPlayer();
  return (
    <button
      type="button"
      onClick={togglePlay}
      aria-label={isPlaying ? 'Pause' : 'Play'}
      title={isPlaying ? 'Pause' : 'Play'}
      className={`size-9 rounded-xl bg-white text-black hover:bg-neutral-200 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${className}`}
    >
      {isPlaying ? (
        <Pause className="w-4 h-4 fill-current" />
      ) : (
        <Play className="w-4 h-4 fill-current ml-0.5" />
      )}
    </button>
  );
};

export interface VideoPlayerTimeProps {
  mode?: 'elapsed' | 'remaining' | 'duration';
  className?: string;
}

export const VideoPlayerTime: React.FC<VideoPlayerTimeProps> = ({
  mode = 'elapsed',
  className = '',
}) => {
  const { currentTime, duration } = useVideoPlayer();
  const display =
    mode === 'remaining'
      ? formatClock(Math.max(0, duration - currentTime), true)
      : mode === 'duration'
      ? formatClock(duration, false)
      : formatClock(currentTime, false);

  return (
    <span
      className={`text-xs font-mono tabular-nums text-neutral-300 shrink-0 select-none ${className}`}
    >
      {display}
    </span>
  );
};

export interface VideoPlayerSeekProps {
  className?: string;
}

export const VideoPlayerSeek: React.FC<VideoPlayerSeekProps> = ({ className = '' }) => {
  const { currentTime, duration, seek } = useVideoPlayer();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const handlePointerSeek = (clientX: number) => {
    const track = trackRef.current;
    if (!track || duration <= 0) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seek(ratio * duration);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Video timeline"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
      onClick={(e) => handlePointerSeek(e.clientX)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') seek(currentTime + 5);
        if (e.key === 'ArrowLeft') seek(currentTime - 5);
      }}
      className={`group/seek relative flex-1 h-6 flex items-center cursor-pointer ${className}`}
    >
      <div className="relative w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
        <div
          className="h-full bg-white rounded-full transition-[width] duration-75"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-white shadow-md opacity-0 group-hover/seek:opacity-100 transition-opacity pointer-events-none"
        style={{ left: `${progressPct}%` }}
      />
    </div>
  );
};

export interface VideoPlayerVolumeProps {
  className?: string;
}

export const VideoPlayerVolume: React.FC<VideoPlayerVolumeProps> = ({ className = '' }) => {
  const { muted, volume, toggleMute } = useVideoPlayer();
  const isSilent = muted || volume === 0;

  return (
    <button
      type="button"
      onClick={toggleMute}
      aria-label={isSilent ? 'Unmute' : 'Mute'}
      title={isSilent ? 'Unmute' : 'Mute'}
      className={`size-9 rounded-xl border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.14] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${className}`}
    >
      {isSilent ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
    </button>
  );
};

export interface VideoPlayerFullscreenProps {
  className?: string;
}

export const VideoPlayerFullscreen: React.FC<VideoPlayerFullscreenProps> = ({
  className = '',
}) => {
  const { isFullscreen, toggleFullscreen } = useVideoPlayer();

  return (
    <button
      type="button"
      onClick={toggleFullscreen}
      aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      className={`size-9 rounded-xl border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.14] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${className}`}
    >
      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </button>
  );
};

export default function VideoPlayerDemo() {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <VideoPlayer>
        <VideoPlayerVideo src="https://cdn.21st.dev/assets/localized/0cd83d944a6ca7822b4a8306cecc60a36e859b041f6702c6a1ad9ead78924451.mp4" />
        <VideoPlayerControls>
          <VideoPlayerPlay />
          <VideoPlayerTime mode="elapsed" />
          <VideoPlayerSeek />
          <VideoPlayerTime mode="remaining" />
          <VideoPlayerVolume />
          <VideoPlayerFullscreen />
        </VideoPlayerControls>
      </VideoPlayer>
    </div>
  );
}
