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

const CLIENT_BOILERPLATE_RE = new RegExp(
  [
    'you are logged in',
    'active subscription',
    'subscribe now',
    'subscribed with another email',
    'logout and login',
    'unlock these with',
    'subscription products',
    'additional subscription benefits',
    'need help with your subscription',
    'customersupport@',
    'support@[a-z0-9.-]+\\.[a-z]{2,}',
    'access \\d+ free stories every month',
    'save stories to read later',
    'access to comment on every story',
    'manage your newsletter subscriptions',
    'early access to discounts',
    'offers on our products',
    'terms & conditions\\s*\\|',
    'institutional subscriber',
    'comments have to be in english',
    'community guidelines for posting',
    'abide by our community guidelines',
    'migrated to a new commenting platform',
    'older comments by logging into',
    'vuukle',
    'register and login to post comments',
    'continue to engage with our articles',
    'if you are already a registered user',
    'weather news\\s+[a-z]+\\s+\\d{1,2},\\s*\\d{4}\\s+e-paper',
    'the view from india looking at world affairs',
    'gender agenda stories from beyond',
    'on books books of the week',
    'read later see all',
    'copy link$',
    'all rights reserved',
  ].join('|'),
  'i'
);

export function isBoilerplateLine(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  if (CLIENT_BOILERPLATE_RE.test(s)) return true;
  if (s.length < 140 && (/\bLOGOUT\b/i.test(s) || /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(s))) {
    return true;
  }
  return false;
}

/**
 * Cleans headline without aggressively slicing or crushing letterforms.
 */
export function splitEditorialTitle(rawTitle: string): string[] {
  const clean = (rawTitle || 'Untitled')
    .replace(/\s+/g, ' ')
    .replace(/\s*[|\-–—]\s*[^|\-–—]{2,32}$/, '')
    .trim();
  const effective = clean.length >= 6 ? clean : (rawTitle || 'Untitled').trim();
  return [effective];
}

/**
 * Picks a genuine editorial pull quote sentence — never boilerplate or UI prompts.
 */
function pickQuoteSentence(paragraphs: string[]): string[] | undefined {
  for (const p of paragraphs) {
    const sentences = p.match(/[^.!?]+[.!?]/g) || [];
    for (const raw of sentences) {
      const s = raw.trim();
      if (s.length < 40 || s.length > 125) continue;
      if (s.endsWith('?')) continue;
      if (/https?:|www\.|@|subscrib|login|logout|comment|cookie|newsletter|vuukle|e-paper/i.test(s)) continue;
      if (looksLikeCodeGarbage(s) || isBoilerplateLine(s)) continue;
      // Prefer genuine quoted remarks or strong declarative sentences
      if (/^["“]/.test(s) || /["”]/.test(s)) {
        return [s.replace(/^["'“”]+|["'“”]+$/g, '').trim()];
      }
    }
  }
  // Secondary pass for a crisp short declarative sentence inside body
  for (const p of paragraphs.slice(0, 4)) {
    const sentences = p.match(/[^.!?]+[.!?]/g) || [];
    const hit = sentences
      .map((x) => x.trim())
      .find(
        (s) =>
          s.length >= 44 &&
          s.length <= 105 &&
          !s.endsWith('?') &&
          !/https?:|www\.|@|subscrib|login|logout|comment|cookie|newsletter|vuukle|e-paper|published/i.test(s) &&
          !looksLikeCodeGarbage(s) &&
          !isBoilerplateLine(s)
      );
    if (hit) return [hit];
  }
  return undefined;
}

function splitWallOfText(text: string): string[] {
  if (text.length <= 420) return [text];
  const sentences = text.match(/[^.!?]+(?:[.!?]+["”’)]*|\s*$)/g);
  if (!sentences || sentences.length <= 2) return [text];
  const chunks: string[] = [];
  let current = '';
  let count = 0;
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if (current && (count >= 3 || current.length + s.length > 360)) {
      chunks.push(current);
      current = s;
      count = 1;
    } else {
      current = current ? `${current} ${s}` : s;
      count += 1;
    }
  }
  if (current) chunks.push(current);
  return chunks;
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
    // Clean broken emphasis star runs like "** *****"
    .replace(/\s*\*{2,}\s*/g, ' ')
    .replace(/\s*(?:READ LATER|SEE ALL|Read Comments?|Copy link)\b[\s\S]{0,40}$/i, '')
    .replace(/\s*Published\s*-\s*[A-Za-z]+\s+\d{1,2},\s*\d{4}[^.]{0,60}(?:IST|UTC|GMT|EST|PST)\b/gi, '')
    .replace(/\s*\|\s*Photo Credit:\s*[^.]{2,60}/gi, '')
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
      if (
        qText.length >= 24 &&
        qText.length <= 160 &&
        !looksLikeCodeGarbage(qText) &&
        !isBoilerplateLine(qText) &&
        !extractedQuote
      ) {
        extractedQuote = [qText.replace(/^["'“”]+|["'“”]+$/g, '').trim()];
      }
      continue;
    }

    if (/^#{1,6}\s+/.test(block)) {
      const heading = stripInlineMarkdown(block.replace(/^#{1,6}\s+/, ''));
      if (
        heading.length > 4 &&
        heading.length < 95 &&
        !looksLikeCodeGarbage(heading) &&
        !isBoilerplateLine(heading) &&
        paragraphs.length > 0
      ) {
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
    if (clean.length < 22) continue;
    if (looksLikeCodeGarbage(clean) || isBoilerplateLine(clean)) continue;
    if (
      /^(subscribe|sign in|log in|logout|loading|cookie|advertisement|share this|follow us|google news|need help)\b/i.test(
        clean
      ) &&
      clean.length < 110
    ) {
      continue;
    }
    for (const chunk of splitWallOfText(clean)) {
      if (chunk.length >= 22 && !isBoilerplateLine(chunk)) {
        paragraphs.push(chunk);
      }
    }
  }

  const unique: string[] = [];
  for (const p of paragraphs) {
    if (unique.some((u) => u === p || (p.length > 48 && u.startsWith(p.slice(0, 48))))) continue;
    unique.push(p);
  }

  const rawIntro =
    looksLikeCodeGarbage(fallbackIntro) || isBoilerplateLine(fallbackIntro)
      ? ''
      : stripInlineMarkdown(fallbackIntro || '').slice(0, 220);
  const rawLeadFallback =
    looksLikeCodeGarbage(fallbackLead) || isBoilerplateLine(fallbackLead)
      ? ''
      : stripInlineMarkdown(fallbackLead || '');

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
      : '';

  if (!extractedQuote && rest.length >= 2) {
    extractedQuote = pickQuoteSentence(rest);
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

  const splitAt = Math.max(1, Math.min(rest.length - 1, Math.ceil(rest.length * 0.6)));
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
