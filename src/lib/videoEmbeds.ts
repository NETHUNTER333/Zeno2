export type VideoPlatform =
  | 'youtube'
  | 'bilibili'
  | 'reddit'
  | 'x'
  | 'instagram'
  | 'threads'
  | 'tiktok'
  | 'vimeo'
  | 'twitch'
  | 'dailymotion'
  | 'direct'
  | 'generic';

export interface ParsedVideoEmbed {
  platform: VideoPlatform;
  platformLabel: string;
  originalUrl: string;
  embedUrl?: string;
  directVideoUrl?: string;
  videoId?: string;
  aspectRatio: '16/9' | '9/16' | '4/5' | '1/1';
  isLikelyVideo: boolean;
}

export interface ThreadVideoInfo {
  platform: VideoPlatform;
  platformLabel: string;
  embedUrl?: string;
  directVideoUrl?: string;
  thumbnailUrl?: string;
  duration?: string;
  author?: string;
  aspectRatio?: '16/9' | '9/16' | '4/5' | '1/1';
}

export interface ThreadVideoSearchItem {
  id: string;
  platform: VideoPlatform;
  platformLabel: string;
  title: string;
  url: string;
  embedUrl?: string;
  directVideoUrl?: string;
  thumbnailUrl?: string;
  author?: string;
  duration?: string;
  snippet?: string;
  score?: number;
  aspectRatio: '16/9' | '9/16' | '4/5' | '1/1';
}

export const PLATFORM_LABELS: Record<VideoPlatform, string> = {
  youtube: 'YouTube',
  bilibili: 'Bilibili',
  reddit: 'Reddit',
  x: 'X',
  instagram: 'Instagram',
  threads: 'Threads',
  tiktok: 'TikTok',
  vimeo: 'Vimeo',
  twitch: 'Twitch',
  dailymotion: 'Dailymotion',
  direct: 'Video',
  generic: 'Post',
};

export function formatDurationSeconds(sec?: number | null): string | undefined {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return undefined;
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function buildEmbedUrlWithTheme(
  embedUrl: string | undefined,
  platform: VideoPlatform,
  isDark: boolean,
  autoplay = false
): string | undefined {
  if (!embedUrl) return undefined;
  try {
    const u = new URL(embedUrl);
    if (platform === 'youtube') {
      u.searchParams.set('rel', '0');
      u.searchParams.set('modestbranding', '1');
      if (autoplay) u.searchParams.set('autoplay', '1');
    } else if (platform === 'bilibili') {
      u.searchParams.set('high_quality', '1');
      u.searchParams.set('danmaku', '0');
      if (autoplay) u.searchParams.set('autoplay', '1');
    } else if (platform === 'vimeo') {
      if (autoplay) u.searchParams.set('autoplay', '1');
    } else if (platform === 'tiktok') {
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
    } else if (platform === 'reddit' || platform === 'x') {
      u.searchParams.set('theme', isDark ? 'dark' : 'light');
    } else if (platform === 'twitch' && typeof window !== 'undefined') {
      u.searchParams.set('parent', window.location.hostname);
    }
    return u.toString();
  } catch {
    return embedUrl;
  }
}

export function parseVideoUrl(rawUrl: string): ParsedVideoEmbed | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  } catch {
    return null;
  }

  const host = u.hostname.toLowerCase().replace(/^www\.|^m\.|^mobile\./, '');
  const path = u.pathname;
  const full = u.toString();

  // Direct HTML5 video files
  if (/\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(path)) {
    return {
      platform: 'direct',
      platformLabel: 'Video',
      originalUrl: full,
      directVideoUrl: full,
      aspectRatio: '16/9',
      isLikelyVideo: true,
    };
  }

  // YouTube (watch, shorts, embed, live, youtu.be)
  if (host === 'youtu.be') {
    const id = path.split('/').filter(Boolean)[0];
    if (id) {
      return {
        platform: 'youtube',
        platformLabel: 'YouTube',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const shortsMatch = path.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,})/);
    const vParam = u.searchParams.get('v');
    const id = shortsMatch?.[1] || vParam;
    if (id) {
      const isShort = path.startsWith('/shorts/');
      return {
        platform: 'youtube',
        platformLabel: 'YouTube',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`,
        aspectRatio: isShort ? '9/16' : '16/9',
        isLikelyVideo: true,
      };
    }
  }

  // Bilibili (bilibili.com/video/BV... or av... or b23.tv)
  if (host.endsWith('bilibili.com')) {
    const bvMatch = path.match(/\/video\/(BV[a-zA-Z0-9]+)/i);
    const avMatch = path.match(/\/video\/av(\d+)/i);
    if (bvMatch?.[1]) {
      const bvid = bvMatch[1];
      return {
        platform: 'bilibili',
        platformLabel: 'Bilibili',
        originalUrl: full,
        videoId: bvid,
        embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&page=1&high_quality=1&danmaku=0`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
    if (avMatch?.[1]) {
      const aid = avMatch[1];
      return {
        platform: 'bilibili',
        platformLabel: 'Bilibili',
        originalUrl: full,
        videoId: `av${aid}`,
        embedUrl: `https://player.bilibili.com/player.html?aid=${encodeURIComponent(aid)}&page=1&high_quality=1&danmaku=0`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }
  if (host === 'b23.tv') {
    return {
      platform: 'bilibili',
      platformLabel: 'Bilibili',
      originalUrl: full,
      aspectRatio: '16/9',
      isLikelyVideo: true,
    };
  }

  // Reddit posts & v.redd.it
  if (host === 'v.redd.it') {
    const id = path.split('/').filter(Boolean)[0];
    return {
      platform: 'reddit',
      platformLabel: 'Reddit',
      originalUrl: full,
      videoId: id,
      directVideoUrl: id ? `https://v.redd.it/${encodeURIComponent(id)}/DASH_720.mp4` : undefined,
      aspectRatio: '16/9',
      isLikelyVideo: true,
    };
  }
  if (host === 'reddit.com' || host === 'old.reddit.com' || host === 'np.reddit.com') {
    const postMatch = path.match(/(\/r\/[^/]+\/comments\/[a-zA-Z0-9]+(?:\/[^/]*)?)/);
    if (postMatch?.[1]) {
      const cleanPath = postMatch[1].replace(/\/$/, '');
      const id = cleanPath.split('/')[4];
      return {
        platform: 'reddit',
        platformLabel: 'Reddit',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://embed.reddit.com${cleanPath}/?embed=true&ref_source=embed&theme=light`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }

  // X / Twitter
  if (host === 'x.com' || host === 'twitter.com' || host === 'vxtwitter.com' || host === 'fxtwitter.com') {
    const statusMatch = path.match(/\/(?:[^/]+|i\/web)\/status\/(\d+)/);
    if (statusMatch?.[1]) {
      const id = statusMatch[1];
      return {
        platform: 'x',
        platformLabel: 'X',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${encodeURIComponent(id)}&dnt=true&theme=light`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }

  // Instagram (reel, p, tv)
  if (host === 'instagram.com' || host === 'instagr.am') {
    const igMatch = path.match(/^\/(reel|reels|p|tv)\/([a-zA-Z0-9_-]+)/);
    if (igMatch?.[1] && igMatch?.[2]) {
      const kind = igMatch[1] === 'reels' ? 'reel' : igMatch[1];
      const code = igMatch[2];
      return {
        platform: 'instagram',
        platformLabel: 'Instagram',
        originalUrl: full,
        videoId: code,
        embedUrl: `https://www.instagram.com/${kind}/${encodeURIComponent(code)}/embed/captioned/`,
        aspectRatio: kind === 'reel' || kind === 'tv' ? '9/16' : '4/5',
        isLikelyVideo: true,
      };
    }
  }

  // Meta Threads (threads.net / threads.com)
  if (host === 'threads.net' || host === 'threads.com') {
    const thMatch = path.match(/^\/(@[^/]+)\/post\/([a-zA-Z0-9_-]+)/);
    if (thMatch?.[1] && thMatch?.[2]) {
      const handle = thMatch[1];
      const code = thMatch[2];
      return {
        platform: 'threads',
        platformLabel: 'Threads',
        originalUrl: full,
        videoId: code,
        embedUrl: `https://www.threads.net/${handle}/post/${encodeURIComponent(code)}/embed`,
        aspectRatio: '4/5',
        isLikelyVideo: true,
      };
    }
  }

  // TikTok (standard /video/, /photo/, plus vm.tiktok.com / vt.tiktok.com short links)
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const ttMatch = path.match(/\/(?:video|photo)\/(\d+)/);
    const id = ttMatch?.[1];
    return {
      platform: 'tiktok',
      platformLabel: 'TikTok',
      originalUrl: full,
      videoId: id,
      embedUrl: id
        ? `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?music_info=1&description=1&rel=0`
        : undefined,
      aspectRatio: '9/16',
      isLikelyVideo: true,
    };
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vmMatch = path.match(/\/(?:video\/)?(\d{5,})/);
    if (vmMatch?.[1]) {
      const id = vmMatch[1];
      return {
        platform: 'vimeo',
        platformLabel: 'Vimeo',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://player.vimeo.com/video/${encodeURIComponent(id)}`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }

  // Twitch clips / VODs
  if (host === 'clips.twitch.tv') {
    const clip = path.split('/').filter(Boolean)[0];
    if (clip) {
      return {
        platform: 'twitch',
        platformLabel: 'Twitch',
        originalUrl: full,
        videoId: clip,
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clip)}&autoplay=false`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }
  if (host === 'twitch.tv') {
    const vodMatch = path.match(/^\/videos\/(\d+)/);
    if (vodMatch?.[1]) {
      const id = vodMatch[1];
      return {
        platform: 'twitch',
        platformLabel: 'Twitch',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://player.twitch.tv/?video=${encodeURIComponent(id)}&autoplay=false`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }

  // Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const dmMatch = path.match(/\/video\/([a-zA-Z0-9]+)/) || (host === 'dai.ly' ? path.match(/^\/([a-zA-Z0-9]+)/) : null);
    if (dmMatch?.[1]) {
      const id = dmMatch[1];
      return {
        platform: 'dailymotion',
        platformLabel: 'Dailymotion',
        originalUrl: full,
        videoId: id,
        embedUrl: `https://geo.dailymotion.com/player.html?video=${encodeURIComponent(id)}`,
        aspectRatio: '16/9',
        isLikelyVideo: true,
      };
    }
  }

  return null;
}

export function isPlayableUrl(url: string): boolean {
  return parseVideoUrl(url) !== null;
}
