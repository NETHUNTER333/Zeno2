import type { Article, Crop } from '@/components/EditorialReader';
import type { ThreadsReaderTarget } from '@/components/ThreadsReaderView';
import { DEFAULT_THREAD_TOPICS } from '@/lib/distillThreadsStore';

export interface ExtractedEditorialData {
  url?: string;
  title?: string;
  domain?: string;
  siteName?: string;
  author?: string;
  publishedTime?: string;
  readingMinutes?: number;
  description?: string;
  excerpt?: string;
  articleMarkdown?: string;
  image?: string;
}

const TOPIC_LABEL_MAP = new Map(
  DEFAULT_THREAD_TOPICS.map((t) => [t.id.toLowerCase(), t.label])
);

const EXTRA_TOPIC_LABELS: Record<string, string> = {
  news: 'News',
  reading: 'Reading',
  ideas: 'Ideas',
  hn: 'Hacker News',
  rss: 'RSS',
  llm: 'LLMs',
  cs: 'Computer Science',
  webdev: 'Web Dev',
};

const EDITORIAL_PALETTE_LIGHT = [
  '#1e3a5f',
  '#2d3748',
  '#4a2c2a',
  '#1f4338',
  '#3b3151',
  '#4a3f2f',
];

const EDITORIAL_PALETTE_DARK = [
  '#111827',
  '#18181b',
  '#1f1716',
  '#121f1a',
  '#1a1625',
  '#1e1b16',
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function pickEditorialColor(seed: string, isDark: boolean): string {
  const list = isDark ? EDITORIAL_PALETTE_DARK : EDITORIAL_PALETTE_LIGHT;
  return list[hashString(seed || 'editorial') % list.length];
}

export function formatTopicLabel(raw?: string): string {
  if (!raw) return '';
  const key = raw.trim().toLowerCase();
  if (!key) return '';
  const known = TOPIC_LABEL_MAP.get(key) || EXTRA_TOPIC_LABELS[key];
  if (known) return known;
  return raw
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatEditorialDate(val?: number | string): string {
  if (!val) return '';
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    const day = d.getDate();
    const month = d.toLocaleDateString('en-US', { month: 'short' });
    const year = d.getFullYear();
    return `${day} ${month}. ${year}`;
  } catch {
    return '';
  }
}

/**
 * Safety net rejecting minified CSS, JS, HTML shells, or Google News wrapper artifacts.
 */
export function looksLikeCodeGarbage(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return false;
  if (
    /(?:body\s*,\s*html|html\s*,\s*body|-webkit-font-smoothing|-moz-osx-font-smoothing|font-family\s*:|display\s*:\s*none|position\s*:\s*absolute|overflow\s*:\s*hidden|z-index\s*:\s*\d|text-size-adjust|rgba\(\s*\d+\s*,\s*\d+|#apps-debug-tracers|\.[a-zA-Z0-9_-]{3,}\{[^}]*\}|@media\s*\(|@keyframes\s+|window\.__|document\.querySelector)/i.test(
      s
    )
  ) {
    return true;
  }
  const braces = (s.match(/[{}]/g) || []).length;
  const semis = (s.match(/;/g) || []).length;
  const colons = (s.match(/:/g) || []).length;
  if (s.length > 50 && (braces >= 3 || (semis >= 3 && colons >= 3 && braces >= 1))) {
    return true;
  }
  if (/[A-Za-z0-9_{}:;.,#()'"-]{80,}/.test(s.replace(/https?:\/\/\S+/g, ''))) {
    return true;
  }
  return false;
}

/**
 * Splits a headline into 2-4 balanced display lines suited for editorial cover typography
 * without forcing excessively wide lines that crush horizontal letterforms.
 */
export function splitEditorialTitle(rawTitle: string): string[] {
  const clean = (rawTitle || 'Untitled')
    .replace(/\s+/g, ' ')
    .replace(/\s*[|\-–—]\s*[^|\-–—]{2,28}$/, '')
    .trim();
  const effective = clean.length >= 6 ? clean : (rawTitle || 'Untitled').trim();
  const words = effective.split(/\s+/).filter(Boolean);

  if (words.length <= 1) return [effective.slice(0, 22)];
  if (words.length === 2) return [words[0], words[1]];

  const maxWords = words.length > 10 ? 10 : words.length;
  const trimmed = words.slice(0, maxWords);
  if (words.length > maxWords && trimmed.length > 0) {
    trimmed[trimmed.length - 1] = trimmed[trimmed.length - 1].replace(/[,.;:]+$/, '') + '…';
  }

  // Wrap greedily around ~15 chars per line so titles stay tall, narrow, and legible
  const totalLen = trimmed.join(' ').length;
  const maxCharsPerLine = totalLen > 42 ? 17 : totalLen > 24 ? 14 : 12;
  const lines: string[] = [];
  let current = '';

  for (const word of trimmed) {
    if (current && current.length + 1 + word.length > maxCharsPerLine) {
      lines.push(current);
      current = word;
      if (lines.length === 3) break;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);

  // If the last line is a tiny orphan word and we can fit it gracefully, balance
  if (lines.length >= 2 && lines[lines.length - 1].length <= 3) {
    const last = lines.pop()!;
    lines[lines.length - 1] = `${lines[lines.length - 1]} ${last}`;
  }

  return lines.slice(0, 4);
}

/**
 * Splits a pull-quote sentence into 2-4 crisp display lines.
 */
function splitQuoteLines(text: string): string[] {
  const clean = text.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 12);
  if (words.length === 0) return [];
  if (words.length <= 3) return [words.join(' ')];

  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (current && (current.length + 1 + w.length > 16 || current.split(' ').length >= 3)) {
      lines.push(current);
      current = w;
      if (lines.length === 3) break;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current && lines.length < 4) lines.push(current);
  return lines;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface EditorialParts {
  intro: string;
  lead: string;
  body: string[];
  quote?: string[];
  after?: string[];
  cleanWordCount: number;
}

/**
 * Converts Markdown or plain snippet text into structured editorial blocks
 * (intro, lead, body paragraphs, pull quote, closing paragraphs).
 */
export function markdownToEditorialParts(
  markdown: string,
  fallbackIntro: string,
  fallbackLead: string
): EditorialParts {
  const safeMarkdown = looksLikeCodeGarbage(markdown) ? '' : markdown || '';
  const rawBlocks = safeMarkdown
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  let extractedQuote: string[] | undefined;
  const paragraphs: string[] = [];

  for (const block of rawBlocks) {
    if (/^```/.test(block) || /^---+$|^\*\*\*+$/.test(block)) continue;
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(block)) continue;

    if (/^>\s?/.test(block)) {
      const qText = stripInlineMarkdown(block.replace(/^>\s?/gm, ''));
      if (qText.length >= 16 && qText.length <= 160 && !looksLikeCodeGarbage(qText) && !extractedQuote) {
        extractedQuote = splitQuoteLines(qText);
      }
      continue;
    }

    if (/^#{1,6}\s+/.test(block)) {
      const heading = stripInlineMarkdown(block.replace(/^#{1,6}\s+/, ''));
      if (heading.length > 4 && heading.length < 95 && !looksLikeCodeGarbage(heading) && paragraphs.length > 0) {
        paragraphs.push(heading);
      }
      continue;
    }

    const clean = stripInlineMarkdown(
      block
        .replace(/^[-*+]\s+/gm, '')
        .replace(/^\d+\.\s+/gm, '')
        .replace(/\n+/g, ' ')
    );
    if (clean.length < 18) continue;
    if (looksLikeCodeGarbage(clean)) continue;
    if (/^(subscribe|sign in|log in|cookie|advertisement|share this|follow us|google news)\b/i.test(clean) && clean.length < 85) {
      continue;
    }
    paragraphs.push(clean);
  }

  const unique: string[] = [];
  for (const p of paragraphs) {
    if (unique.some((u) => u === p || (p.length > 40 && u.startsWith(p.slice(0, 40))))) continue;
    unique.push(p);
  }

  const rawIntro = looksLikeCodeGarbage(fallbackIntro) ? '' : stripInlineMarkdown(fallbackIntro || '').slice(0, 210);
  const rawLeadFallback = looksLikeCodeGarbage(fallbackLead) ? '' : stripInlineMarkdown(fallbackLead || '');

  if (unique.length === 0) {
    const safeLead =
      rawLeadFallback ||
      rawIntro ||
      'Full article text is unavailable in-app for this publisher. Tap Open original above to read the complete story.';
    return {
      intro: rawIntro && rawIntro !== safeLead ? rawIntro : safeLead.slice(0, 175),
      lead: safeLead,
      body: [],
      cleanWordCount: safeLead.split(/\s+/).filter(Boolean).length,
    };
  }

  const lead = unique[0];
  const rest = unique.slice(1);
  const intro =
    rawIntro && rawIntro !== lead && !lead.startsWith(rawIntro.slice(0, 45))
      ? rawIntro
      : lead.length > 140
        ? `${lead.slice(0, 138).replace(/\s+\S*$/, '')}…`
        : lead;

  if (!extractedQuote && rest.length >= 2) {
    const candidate = rest
      .flatMap((p) => p.match(/[^.!?]+[.!?]/g) || [])
      .map((s) => s.trim())
      .find((s) => s.length >= 28 && s.length <= 76 && !/https?:|www\./i.test(s) && !looksLikeCodeGarbage(s));
    if (candidate) {
      extractedQuote = splitQuoteLines(candidate);
    }
  }

  const cleanWordCount = [lead, ...rest].join(' ').split(/\s+/).filter(Boolean).length;

  if (rest.length <= 2) {
    return {
      intro,
      lead,
      body: rest,
      quote: extractedQuote,
      cleanWordCount,
    };
  }

  const splitAt = Math.max(1, Math.min(rest.length - 1, Math.ceil(rest.length * 0.65)));
  return {
    intro,
    lead,
    body: rest.slice(0, splitAt),
    quote: extractedQuote,
    after: rest.slice(splitAt),
    cleanWordCount,
  };
}

export function buildEditorialArticle(
  target: ThreadsReaderTarget,
  extracted: ExtractedEditorialData | null | undefined,
  isDark: boolean
): Article {
  const titleText =
    (extracted?.title &&
    extracted.title !== extracted.domain &&
    extracted.title.toLowerCase() !== 'google news'
      ? extracted.title
      : '') ||
    target.title ||
    'Untitled';

  const domain = extracted?.domain || target.domain || '';
  const cleanSite =
    extracted?.siteName && extracted.siteName.toLowerCase() !== 'google news'
      ? extracted.siteName
      : '';
  const sourceLabel = target.platformLabel || cleanSite || domain || 'Threads';
  const author = (extracted?.author || target.author || sourceLabel).trim();
  const date = formatEditorialDate(extracted?.publishedTime || target.publishedAt);

  // Deduplicate metadata lines cleanly and format topic IDs (e.g. "ml" -> "Machine Learning")
  const kind: string[] = [];
  const topicLabel = formatTopicLabel(target.topic);
  if (topicLabel && topicLabel.toLowerCase() !== author.toLowerCase()) {
    kind.push(topicLabel);
  }
  if (
    sourceLabel &&
    sourceLabel.toLowerCase() !== author.toLowerCase() &&
    sourceLabel.toLowerCase() !== topicLabel.toLowerCase()
  ) {
    kind.push(sourceLabel);
  } else if (
    domain &&
    domain.toLowerCase() !== author.toLowerCase() &&
    !author.toLowerCase().replace(/\s+/g, '').includes(domain.split('.')[0].toLowerCase()) &&
    domain.toLowerCase() !== 'news.google.com'
  ) {
    kind.push(domain);
  }

  const markdown =
    extracted?.articleMarkdown ||
    target.entry?.text ||
    target.snippet ||
    '';

  const fallbackIntro =
    extracted?.description ||
    extracted?.excerpt ||
    target.summary ||
    target.snippet ||
    '';

  const parts = markdownToEditorialParts(markdown, fallbackIntro, target.snippet || '');
  const minutes = Math.max(1, Math.round(parts.cleanWordCount / 215));

  // Ignore known generic Google News icon/placeholder images
  const rawImage = extracted?.image || target.imageUrl || '';
  const image =
    rawImage &&
    !/lh3\.googleusercontent\.com\/J6_coFbogxhRI9iM864NL_liGXvsQp2AupsKei7z0cNNfDvGUmWUy20nuUhkreqyrpY/i.test(
      rawImage
    )
      ? rawImage
      : '';

  const detailCrop: Crop | undefined = image
    ? { zoom: 1.65, x: 0.56, y: 0.34 }
    : undefined;

  return {
    id: target.id,
    title: splitEditorialTitle(titleText),
    by: author,
    date: date || 'Recent',
    kind: kind.slice(0, 2),
    minutes,
    image,
    imageColor: pickEditorialColor(target.id || titleText, isDark),
    imageAlt: titleText,
    detail: detailCrop,
    intro: parts.intro,
    lead: parts.lead,
    body: parts.body,
    quote: parts.quote,
    after: parts.after,
  };
}
