import { normalizeDisplayText } from '../MathMarkdown';
import { extractYouTubeIdFromInput } from '../../lib/youtube';
import type { YouTubeTranscriptSegment } from '../../types';
import type { DetailedStatementItem } from './studyTypes';

export { extractYouTubeIdFromInput };

export function cleanCaptionText(raw: string): string {
  return normalizeDisplayText(raw || '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\[(?:music|applause|laughter)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSegmentIntoSentences(
  text: string
): { sentence: string; charOffset: number }[] {
  if (!text) return [];
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(/(?<=[.!?])\s+(?=[A-Z0-9"'\n])/);
  let offset = 0;
  const results: { sentence: string; charOffset: number }[] = [];
  for (const p of parts) {
    const clean = p.trim();
    if (clean) {
      results.push({ sentence: clean, charOffset: offset });
      offset += p.length + 1;
    }
  }
  return results.length > 0 ? results : [{ sentence: trimmed, charOffset: 0 }];
}

export function consolidateTranscriptSegments(
  rawSegments: YouTubeTranscriptSegment[]
): YouTubeTranscriptSegment[] {
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) return [];

  const allDurationsHugeMs =
    rawSegments.length >= 3 &&
    rawSegments.every(
      (s: any) => Number(s.duration_s ?? s.duration ?? s.dur ?? (s as any).durationMs ?? 0) >= 600
    );

  const isMs =
    allDurationsHugeMs ||
    rawSegments.some((s: any) => {
      if (s.start_s !== undefined || s.duration_s !== undefined) return false;
      const d = Number(s.duration ?? s.dur ?? (s as any).durationMs ?? 0);
      const st = Number((s as any).offset ?? (s as any).start ?? (s as any).startMs ?? 0);
      return d > 80 || st > 36000 || (s as any).startMs !== undefined;
    });

  const cleanedRaw = rawSegments
    .map((s: any) => {
      const hasExplicitSeconds =
        (s.start_s !== undefined || s.duration_s !== undefined) && !allDurationsHugeMs;
      let rawStart = Number(s.start_s ?? s.offset ?? s.start ?? s.startMs ?? 0);
      let rawDur = Number(s.duration_s ?? s.duration ?? s.dur ?? s.durationMs ?? 2.5);
      if (!hasExplicitSeconds && (isMs || rawDur > 80 || rawStart > 36000)) {
        if (rawStart > 100) rawStart = rawStart / 1000;
        if (rawDur > 50) rawDur = rawDur / 1000;
      } else if (hasExplicitSeconds && rawStart > 86400) {
        rawStart = rawStart / 1000;
        if (rawDur > 600) rawDur = rawDur / 1000;
      }
      return {
        ...s,
        start_s: Math.max(0, Math.floor(rawStart)),
        duration_s: Math.max(0.4, Number(rawDur.toFixed(2))),
        text: cleanCaptionText(s.text),
      };
    })
    .filter((s) => Boolean(s.text));

  const avgLen =
    cleanedRaw.reduce((acc, s) => acc + (s.text || '').length, 0) /
    Math.max(1, cleanedRaw.length);
  if (avgLen > 140) {
    return cleanedRaw.map((s, idx) => ({
      ...s,
      start_s: idx === 0 && (s.start_s || 0) <= 25 ? 0 : s.start_s,
      text: cleanCaptionText(s.text),
    }));
  }

  const consolidated: YouTubeTranscriptSegment[] = [];
  let currentStart = cleanedRaw[0]?.start_s || 0;
  let currentDuration = 0;
  let buffer: string[] = [];
  let charCount = 0;

  for (let i = 0; i < cleanedRaw.length; i++) {
    const seg = cleanedRaw[i];
    const text = cleanCaptionText(seg.text);
    if (!text) continue;

    if (buffer.length === 0) {
      currentStart = seg.start_s || 0;
      currentDuration = seg.duration_s || 4;
    } else {
      currentDuration = Math.max(
        currentDuration + (seg.duration_s || 3),
        (seg.start_s || currentStart) - currentStart + (seg.duration_s || 3)
      );
    }

    buffer.push(text);
    charCount += text.length;

    const endsWithPunctuation = /[.!?।॥]["']?$/.test(text);
    const isLast = i === cleanedRaw.length - 1;

    if ((charCount >= 220 && endsWithPunctuation) || charCount >= 380 || isLast) {
      let combined = buffer.join(' ').replace(/\s+/g, ' ').trim();
      if (combined.length > 0) {
        if (/^[a-z]/.test(combined)) {
          combined = combined.charAt(0).toUpperCase() + combined.slice(1);
        }
        if (!/[.!?।॥]$/.test(combined)) combined += '.';
        const effectiveStart =
          consolidated.length === 0 && currentStart <= 25 ? 0 : currentStart;
        consolidated.push({
          start_s: effectiveStart,
          duration_s: Math.max(10, Math.round(currentDuration)),
          text: combined,
        });
      }
      buffer = [];
      charCount = 0;
      currentDuration = 0;
    }
  }

  if (buffer.length > 0) {
    let combined = buffer.join(' ').replace(/\s+/g, ' ').trim();
    if (combined.length > 0) {
      if (!/[.!?।॥]$/.test(combined)) combined += '.';
      consolidated.push({
        start_s: consolidated.length === 0 && currentStart <= 25 ? 0 : currentStart,
        duration_s: Math.max(10, Math.round(currentDuration)),
        text: combined,
      });
    }
  }

  return consolidated.length > 0 ? consolidated : cleanedRaw;
}

function extractJsonArrayAfterKey(source: string, key: string): string | null {
  const marker = `"${key}":`;
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('[', idx + marker.length);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

export async function extractYouTubeTranscriptViaCapacitorClient(
  videoId: string
): Promise<YouTubeTranscriptSegment[]> {
  try {
    const capHttp =
      typeof window !== 'undefined' ? (window as any)?.Capacitor?.Plugins?.CapacitorHttp : null;
    if (!capHttp || typeof capHttp.get !== 'function') return [];

    const watchRes = await capHttp.get({
      url: `https://www.youtube.com/watch?v=${videoId}`,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'te-IN,te;q=0.9,hi-IN,hi;q=0.8,ta-IN,ta;q=0.7,en-IN,en;q=0.6',
      },
    });
    const html = typeof watchRes?.data === 'string' ? watchRes.data : '';
    const rawTracksJson = extractJsonArrayAfterKey(html, 'captionTracks');
    if (!rawTracksJson) return [];

    const tracks: any[] = JSON.parse(rawTracksJson);
    if (!Array.isArray(tracks) || tracks.length === 0) return [];

    const priority = ['en', 'te', 'hi', 'ta', 'kn', 'ml', 'bn', 'mr', 'gu'];
    let chosen = tracks[0];
    for (const code of priority) {
      const found =
        tracks.find((t) => t.languageCode === code && t.kind !== 'asr') ||
        tracks.find((t) => t.languageCode?.startsWith(code));
      if (found) {
        chosen = found;
        break;
      }
    }

    if (!chosen?.baseUrl) return [];
    const baseUrl = String(chosen.baseUrl)
      .replace(/\\u0026/g, '&')
      .replace(/\\\//g, '/');
    const sep = baseUrl.includes('?') ? '&' : '?';
    const trackRes = await capHttp.get({
      url: `${baseUrl}${sep}fmt=json3`,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      },
    });
    const rawTrack = trackRes?.data;
    if (typeof rawTrack === 'string' && rawTrack.trim().startsWith('<')) {
      const xmlSegs: YouTubeTranscriptSegment[] = [];
      const matches = rawTrack.matchAll(/<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g);
      for (const m of matches) {
        const text = cleanCaptionText(m[3] || '');
        if (!text) continue;
        xmlSegs.push({
          start_s: Math.max(0, Number(parseFloat(m[1] || '0').toFixed(2))),
          duration_s: Math.max(0.5, Number(parseFloat(m[2] || '2.5').toFixed(2))),
          text,
        });
      }
      return xmlSegs;
    }

    const trackData = typeof rawTrack === 'string' ? JSON.parse(rawTrack) : rawTrack;
    if (!Array.isArray(trackData?.events)) return [];

    const segs: YouTubeTranscriptSegment[] = [];
    for (const ev of trackData.events) {
      if (!Array.isArray(ev?.segs)) continue;
      const text = cleanCaptionText(ev.segs.map((s: any) => s?.utf8 || '').join(''));
      if (!text) continue;
      segs.push({
        start_s: Math.max(0, Number(((ev.tStartMs || 0) / 1000).toFixed(2))),
        duration_s: Math.max(0.5, Number(((ev.dDurationMs || 2500) / 1000).toFixed(2))),
        text,
      });
    }
    return segs;
  } catch {
    return [];
  }
}

export function buildDetailedStatementBreakdown(
  chapters: Array<{ title: string; summary: string }>
): DetailedStatementItem[] {
  return (chapters || []).map((ch, idx) => ({
    index: idx + 1,
    heading: ch.title,
    claim: ch.summary,
    elaboration: ch.summary,
  }));
}
