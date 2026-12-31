export function isAdultUrl(url?: string): boolean {
  if (!url) return false;
  return (
    /\b(pornhub|xvideos|xnxx|xhamster|spankbang|eporner|youporn|motherless|redgifs|chaturbate|stripchat|cam4|onlyfans|fansly|beeg|tube8|tnaflix|drtuber|daftsex|xcafe|livejasmin|bongacams|brazzers|bangbros|naughtyamerica|realitykings|javlibrary|nhentai|hanime|fapelo|rule34)\b/i.test(
      url
    ) || /\.(xxx|porn|adult|sex|sexy)(\/|$)/i.test(url)
  );
}

/**
 * Convert any video webpage URL into a safe embeddable player URL.
 */
export function getUniversalClientEmbedUrl(
  url?: string,
  ytId?: string,
  existingEmbed?: string
): string {
  if (url && isAdultUrl(url)) {
    return '';
  }
  if (ytId) {
    return `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  }
  if (existingEmbed && !existingEmbed.startsWith('/api/media/embed-proxy')) {
    return existingEmbed;
  }
  if (!url) return existingEmbed || '';

  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (ytMatch) {
    return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  }

  let m: RegExpMatchArray | null;
  if ((m = url.match(/vimeo\.com\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/|video\/)?(\d+)/i))) {
    return `https://player.vimeo.com/video/${m[1]}?autoplay=1`;
  }
  if ((m = url.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-zA-Z0-9]+)/i))) {
    return `https://geo.dailymotion.com/player.html?video=${m[1]}&autoplay=1`;
  }
  if ((m = url.match(/tiktok\.com\/.*\/video\/(\d+)/i))) {
    return `https://www.tiktok.com/player/v1/${m[1]}?autoplay=1`;
  }
  if ((m = url.match(/reddit\.com\/r\/([^/]+)\/comments\/([a-zA-Z0-9]+)(?:\/([^/?#]*))?/i))) {
    return `https://www.redditmedia.com/r/${m[1]}/comments/${m[2]}/${m[3] || ''}?ref_source=embed&ref=share&embed=true&theme=dark`;
  }
  if ((m = url.match(/(?:twitter\.com|x\.com)\/[^/]+\/status\/(\d+)/i))) {
    return `https://platform.twitter.com/embed/Tweet.html?id=${m[1]}&theme=dark`;
  }
  if ((m = url.match(/archive\.org\/(?:details|embed)\/([^/?#&]+)/i))) {
    return `https://archive.org/embed/${m[1]}?autoplay=1`;
  }
  if ((m = url.match(/streamable\.com\/(?:e\/)?([a-zA-Z0-9]+)/i))) {
    return `https://streamable.com/e/${m[1]}?autoplay=1`;
  }
  if ((m = url.match(/odysee\.com\/(@[^/]+\/[^/?#]+|[^/?#]+:[a-f0-9]+)/i))) {
    return `https://odysee.com/$/embed/${m[1]}`;
  }
  if ((m = url.match(/rumble\.com\/embed\/([a-zA-Z0-9]+)/i))) {
    return `https://rumble.com/embed/${m[1]}/?pub=4`;
  }
  if ((m = url.match(/bilibili\.com\/video\/(BV[a-zA-Z0-9]+)/i))) {
    return `https://player.bilibili.com/player.html?bvid=${m[1]}&autoplay=1&high_quality=1`;
  }
  if (/facebook\.com\/.*\/videos\/|fb\.watch\//i.test(url)) {
    return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=true`;
  }
  if ((m = url.match(/instagram\.com\/(?:p|reel|tv)\/([a-zA-Z0-9_-]+)/i))) {
    return `https://www.instagram.com/p/${m[1]}/embed/`;
  }
  if ((m = url.match(/ted\.com\/talks\/([a-zA-Z0-9_-]+)/i))) {
    return `https://embed.ted.com/talks/${m[1]}`;
  }

  return existingEmbed || `/api/media/embed-proxy?url=${encodeURIComponent(url)}`;
}
