import { extractExplicitPlaceFromQuery } from './locationContextService';

// ============================================================================
// REAL-TIME CLOCK & TIMEZONE ENGINE
// ============================================================================

export interface RealTimeClockContext {
  timezone: string;
  utcOffset: string;
  localFull: string;
  localDateOnly: string;
  localTimeOnly: string;
  utcFull: string;
  iso: string;
  timestampMs: number;
  year: number;
  month: number;
  day: number;
  weekdayName: string;
  monthName: string;
}

export function buildRealTimeClockContext(clientClock?: any): RealTimeClockContext {
  const now = new Date();
  let tz = 'UTC';
  if (clientClock?.timezone && typeof clientClock.timezone === 'string') {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: clientClock.timezone }).format(now);
      tz = clientClock.timezone;
    } catch {
      tz = 'UTC';
    }
  } else {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      tz = 'UTC';
    }
  }

  const localFull =
    (typeof clientClock?.localFull === 'string' && clientClock.localFull.trim()) ||
    new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: tz,
      timeZoneName: 'short',
    }).format(now);

  const localDateOnly =
    (typeof clientClock?.localDateOnly === 'string' && clientClock.localDateOnly.trim()) ||
    new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: tz,
    }).format(now);

  const localTimeOnly =
    (typeof clientClock?.localTimeOnly === 'string' && clientClock.localTimeOnly.trim()) ||
    new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: tz,
      timeZoneName: 'short',
    }).format(now);

  const utcFull = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(now);

  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: tz,
  }).formatToParts(now);
  const year =
    (typeof clientClock?.year === 'number' && clientClock.year) ||
    Number(parts.find((p) => p.type === 'year')?.value) ||
    now.getUTCFullYear();
  const monthName =
    (typeof clientClock?.monthName === 'string' && clientClock.monthName) ||
    parts.find((p) => p.type === 'month')?.value ||
    'October';
  const weekdayName =
    (typeof clientClock?.weekdayName === 'string' && clientClock.weekdayName) ||
    parts.find((p) => p.type === 'weekday')?.value ||
    'Friday';
  const day =
    (typeof clientClock?.day === 'number' && clientClock.day) ||
    Number(parts.find((p) => p.type === 'day')?.value) ||
    now.getUTCDate();

  const numParts = new Intl.DateTimeFormat('en-US', {
    month: 'numeric',
    timeZone: tz,
  }).formatToParts(now);
  const month =
    (typeof clientClock?.month === 'number' && clientClock.month) ||
    Number(numParts.find((p) => p.type === 'month')?.value) ||
    now.getUTCMonth() + 1;

  return {
    timezone: tz,
    utcOffset: clientClock?.utcOffset || tz,
    localFull,
    localDateOnly,
    localTimeOnly,
    utcFull,
    iso: now.toISOString(),
    timestampMs: now.getTime(),
    year,
    month,
    day,
    weekdayName,
    monthName,
  };
}

export function stripInjectedClockNote(text: string): string {
  return String(text || '')
    .replace(/\n*\[(?:VERIFIED REAL-TIME|LIVE SYSTEM CLOCK|AUTHORITATIVE REAL-TIME|SYSTEM PATCH)[\s\S]*$/i, '')
    .trim();
}

export function isDateOrTimeClockQuery(text: string): boolean {
  const q = stripInjectedClockNote(text).toLowerCase();
  if (!q) return false;

  if (extractExplicitPlaceFromQuery(q)) {
    return false;
  }

  if (
    /\b(release\s+date|due\s+date|expiration\s+date|expiry\s+date|birth\s*date|up\s+to\s+date|date\s+night|dating|blind\s+date|time\s+complexity|time\s+travel|time\s+dilation|time\s+series|screen\s+time|part\s+time|full\s+time|once\s+upon\s+a\s+time|all\s+time|lap\s+time)\b/i.test(
      q
    )
  ) {
    return false;
  }

  if (
    /\b(what\s+(is|s)\s+(today'?s?\s+date|the\s+date|the\s+time|today|the\s+day|the\s+current\s+(date|time|day|year)|the\s+real\s+(date|time))|what\s+(date|day|time|year)\s+is\s+(it|today|now|rn)|tell\s+me\s+(today'?s?\s+|the\s+|current\s+|real\s+)?(date|time|day)|current\s+(date|time|day|clock)|today'?s?\s+(date|day|time)|date\s+today|time\s+today|time\s+now|date\s+now|time\s+right\s+now|time\s+rn|date\s+rn|what'?s\s+the\s+(date|time|day)|real\s*(time|date)|true\s*(time|date)|exact\s*(time|date)|date\s+and\s+time|time\s+and\s+date)\b/i.test(
      q
    )
  ) {
    return true;
  }

  const words = q.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  if (
    wordCount <= 7 &&
    /\b(date|time|clock|what\s+day|which\s+day)\b/i.test(q) &&
    !/\b(news|weather|stock|price|btc|eth|sol|code|python|react|video|image|photo|movie|song|game|history|war|who|where|why|how\s+long|how\s+many)\b/i.test(
      q
    )
  ) {
    return true;
  }

  if (
    wordCount <= 18 &&
    /\b(today|it|the\s+date|the\s+time|the\s+day|now|yesterday|tomorrow)\s+(is|was|isn'?t|is\s+not|ain'?t|its|it'?s)\s+((the\s+)?\d{1,2}(st|nd|rd|th)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|[a-z]+\s+\d{1,2}|\d{1,2}:\d{2})/i.test(
      q
    )
  ) {
    return true;
  }

  if (
    wordCount <= 18 &&
    /\b(wrong|fake|false|incorrect|outdated|old|bad|fucked|broken|not\s+true)\b.*\b(date|time|day|clock|year)\b/i.test(
      q
    )
  ) {
    return true;
  }

  return false;
}

export function enforceAccurateClockInReply(
  replyText: string,
  liveClock: RealTimeClockContext,
  isClockQuery: boolean,
  userQuery: string,
  preferredName?: string
): string {
  let text = String(replyText || '').trim();
  if (/october\s+18,?\s+2026/i.test(text) && !/18/.test(userQuery)) {
    text = text
      .replace(/sunday,?\s+october\s+18,?\s+2026/gi, liveClock.localDateOnly)
      .replace(/october\s+18,?\s+2026/gi, `${liveClock.monthName} ${liveClock.day}, ${liveClock.year}`);
  }

  if (!isClockQuery) return text;

  const q = stripInjectedClockNote(userQuery).toLowerCase();
  const isChallengeOrCorrection =
    /\b(nah+|no+|nope|wrong|fake|fucked|not\s+true|today\s+is\s+\d+|today\s+is\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(
      q
    );

  const monthRegex = new RegExp(`\\b${liveClock.monthName}\\s+(\\d{1,2})\\b`, 'i');
  const dayMatch = text.match(monthRegex);
  const mentionedDay = dayMatch ? Number(dayMatch[1]) : null;
  const hasWrongDay = mentionedDay !== null && mentionedDay !== liveClock.day;
  const cavedToUser =
    isChallengeOrCorrection &&
    /\b(you\s+are\s+(absolutely\s+)?(right|correct)|my\s+apologies|i\s+apologize|sorry\s+for\s+the\s+confusion|thank\s+you\s+for\s+the\s+correction)\b/i.test(
      text
    );
  const hasCorrectDate =
    text.toLowerCase().includes(`${liveClock.monthName.toLowerCase()} ${liveClock.day}`) &&
    text.toLowerCase().includes(liveClock.weekdayName.toLowerCase());
  const hasTime = /\b\d{1,2}:\d{2}\b/.test(text);

  if (hasWrongDay || cavedToUser || !hasCorrectDate || !hasTime) {
    const nameGreeting = preferredName ? ` ${preferredName}` : '';
    if (isChallengeOrCorrection) {
      return `Actually${nameGreeting}, based on the synchronized real-time clock, today is **${liveClock.localDateOnly}** and the current time is **${liveClock.localTimeOnly}** (UTC: ${liveClock.utcFull}).`;
    }
    const isGreeting = /\b(hi|hey|hello|yo|sup|good\s+(morning|afternoon|evening))\b/i.test(q);
    if (isGreeting) {
      return `Hey${nameGreeting}! 👋 Today is **${liveClock.localDateOnly}**, and the current local time is **${liveClock.localTimeOnly}** (UTC: ${liveClock.utcFull}).`;
    }
    return `Today is **${liveClock.localDateOnly}**, and the current local time is **${liveClock.localTimeOnly}** (UTC: ${liveClock.utcFull}).`;
  }

  return text;
}
