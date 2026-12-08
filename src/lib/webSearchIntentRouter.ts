/**
 * Dynamic Retrieval & Web Search Intent Router
 *
 * Implements a 4-pillar decision framework inspired by modern AI assistants
 * (ChatGPT Search, Perplexity, Claude Web Search, Gemini Dynamic Retrieval):
 *
 * 1. Parametric Memory & Conversational Exclusion Guardrails:
 *    Never trigger live web search on casual greetings, small talk, social/relationship/bio advice,
 *    emoji interpretations, creative writing, summarization/translation, coding, or math.
 * 2. Explicit Search & Verification Commands:
 *    Trigger when the user explicitly requests online search, sources, links, fact-checking,
 *    URLs, GitHub repositories, or enables Deep Research / News mode.
 * 3. Temporal Freshness & Volatile Real-Time Domains:
 *    Trigger when the query asks for "latest", "recent", "today", "current", "2025/2026/2027",
 *    breaking news, live weather, stock/crypto prices, sports scores, or release dates.
 * 4. Entity / Profile / Public Person & Specific Real-World Lookups:
 *    Trigger when the user asks for a public figure or organization profile ("who is", "profile of",
 *    "biography", "net worth", "CEO of", "<Name> profile"), scholarly papers, or explicit media lookup.
 */

export interface WebSearchIntentOptions {
  /** Whether the user's global web search toggle is enabled (defaults to true) */
  webSearchEnabled?: boolean;
  /** Whether Deep Research mode is explicitly active */
  isResearchMode?: boolean;
  /** Active search mode ('organic' | 'news' | 'off') */
  searchMode?: string;
  /** Whether the message includes file/image attachments */
  hasAttachments?: boolean;
  /** Whether this is an internal study-tool generation call (quiz, flashcards, mindmap) */
  isStudyToolGeneration?: boolean;
}

export interface WebSearchIntentDecision {
  shouldSearch: boolean;
  category:
    | 'disabled'
    | 'conversational_or_personal'
    | 'coding_or_math'
    | 'creative_or_writing'
    | 'attachment_analysis'
    | 'static_knowledge'
    | 'research_or_news_mode'
    | 'explicit_search_command'
    | 'temporal_freshness'
    | 'volatile_realtime_domain'
    | 'entity_or_profile_lookup'
    | 'media_or_url_lookup';
  reason: string;
}

/**
 * Detects casual greetings, pleasantries, short acknowledgements, or emoji-only messages.
 */
export function isCasualGreetingOrSmallTalk(query: string): boolean {
  const raw = String(query || '').trim();
  if (!raw) return true;
  if (/^[\p{Extended_Pictographic}\p{Emoji}\s\u200d\ufe0f👋✋✌️🙌🤝✨💌🎉❤️]+$/u.test(raw)) {
    return true;
  }
  const clean = raw
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return true;

  return (
    /^(hi+|hey+|hello+|yo+|sup|wassup|whats\s*up|howdy|greetings|good\s*(morning|afternoon|evening|night)|thanks|thank\s*you|thx|ty|ok|okay|k|cool|nice|great|awesome|got\s*it|understood|lol|lmao|haha|yes|yep|yeah|no|nope|nah|bye|goodbye|see\s*ya|cya|test|testing|who\s*are\s*you|what\s*are\s*you|what\s*is\s*your\s*name|whats\s*your\s*name|what\s*can\s*you\s*do|help|bruh|bro|wave|hand\s*wave|waving|welcome)$/i.test(
      clean
    ) ||
    /^(how\s*(are|r)\s*(you|u)(\s*doing)?(\s*today)?|hows\s*it\s*going(\s*today)?|how\s*(you|u)\s*doing(\s*today)?|hru|how\s*r\s*u)$/i.test(
      clean
    ) ||
    /^(hi+|hey+|hello+|yo+|good\s*(morning|afternoon|evening|night)|greetings)(\s+(there|bro|bruh|dude|man|zeno|friend|mate|everyone|all|guys))?(\s+(how\s*(are|r)\s*(you|u)(\s*doing)?(\s*today)?|hows\s*it\s*going|whats\s*up|how\s*(you|u)\s*doing|sup|hru))?$/i.test(
      clean
    )
  );
}

/**
 * Detects personal, social media bio, relationship, crush, emoji meaning, or conversational advice queries.
 */
export function isPersonalSocialOrRelationshipQuery(query: string): boolean {
  const q = String(query || '').trim();
  if (!q) return false;

  const hasExplicitPublicPersonLookup =
    /\b(who\s+is|whos|who's|biography\s+of|profile\s+of|net\s+worth\s+of|ceo\s+of|founder\s+of)\s+[A-Z][a-z]{2,}/i.test(
      q
    ) && !/\b(whatsapp|instagram|insta|tiktok|snapchat|tinder|bumble|hinge|crush|girlfriend|boyfriend)\b/i.test(q);
  if (hasExplicitPublicPersonLookup) {
    return false;
  }

  // Social media bio / status / DM / relationship / crush / emoji meaning questions
  if (
    /\b(whatsapp|instagram|insta|tiktok|snapchat|telegram|discord|tinder|bumble|hinge)\s+(bio|status|story|profile|dm|message)\b/i.test(
      q
    ) ||
    /\b(her|his|my|your|their|crush'?s|girlfriend'?s|boyfriend'?s|ex'?s)\s+(whatsapp\s+|instagram\s+|insta\s+|tiktok\s+|snapchat\s+|tinder\s+|dating\s+)(bio|status|story|profile|vibe)\b/i.test(
      q
    ) ||
    (/\b(her|his|my|your|their|crush'?s|girlfriend'?s|boyfriend'?s|ex'?s)\s+(profile\s+)?(bio|status|story|vibe)\b/i.test(
      q
    ) &&
      !/\b(who\s+is|ceo|founder|president|actor|actress|singer|athlete|politician|billionaire|author|scientist)\b/i.test(
        q
      )) ||
    /\b(does\s+she|does\s+he|did\s+she|did\s+he|is\s+she|is\s+he)\s+(like\s+me|love\s+me|keep\s+it|kept\s+it|mean|into\s+me|interested\s+in\s+me|thinking\s+about\s+me)\b/i.test(
      q
    ) ||
    /\b(kept\s+it\s+(specifically\s+)?for\s+me|meant\s+for\s+me|crush|girlfriend|boyfriend|situationship|affectionate\s+vibe|ghosted\s+me|left\s+me\s+on\s+read|texted\s+me|replied\s+to\s+me|am\s+i\s+overthinking)\b/i.test(
      q
    ) ||
    /\b(what\s+does\s+this\s+emoji\s+mean|emoji\s+mean(ing)?|what\s+does\s+[\p{Extended_Pictographic}\p{Emoji}\s\u200d\ufe0f✨💌❤️]+\s+mean)\b/iu.test(
      q
    )
  ) {
    return true;
  }

  // If the query contains emojis and asks about meaning, feelings, or personal situations
  if (
    /[\p{Extended_Pictographic}\p{Emoji}]/u.test(q) &&
    /\b(mean|means|meant|bio|status|she|he|her|him|me|vibe|feeling|crush|friend)\b/i.test(q)
  ) {
    return true;
  }

  // General personal/opinion/conversational follow-up prompts
  if (
    /\b(should\s+i\s+text|what\s+should\s+i\s+reply|how\s+do\s+i\s+tell\s+(her|him|them|my)|in\s+your\s+opinion|give\s+me\s+advice\s+on\s+my|i\s+feel\s+lonely|i\s+am\s+feeling\s+sad|explain\s+simpler|explain\s+like\s+i'?m\s+5|eli5|tell\s+me\s+more\s+about\s+that|are\s+you\s+sure|no\s+that'?s\s+wrong|stop\s+searching|don'?t\s+search)\b/i.test(
      q
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Detects creative writing, drafting, rewriting, translation, or summarization prompts.
 */
export function isCreativeOrWritingPrompt(query: string): boolean {
  const q = String(query || '').trim();
  return (
    /^(tell\s+me\s+a\s+story|write\s+a\s+poem|write\s+an?\s+essay|give\s+me\s+a\s+joke|tell\s+a\s+joke|brainstorm|write\s+a\s+letter|translate\b|summarize\s+this|paraphrase\s+this|proofread\s+this)/i.test(
      q
    ) ||
    /\b(write\s+(?:a|an|me\s+a)?\s*(?:short\s+|spicy\s+|hot\s+|steamy\s+|romantic\s+|erotic\s+|passionate\s+|dark\s+|fantasy\s+)?(?:story|scene|fanfic|fiction|chapter|roleplay|dialogue|tale|poem|script|monologue)|rewrite\s+this|rephrase\s+this|fix\s+(?:my\s+)?grammar|make\s+this\s+sound|draft\s+an?\s+(?:email|message|reply|letter))\b/i.test(
      q
    )
  );
}

/**
 * Detects pure coding, software debugging, or mathematical calculation prompts.
 */
export function isCodingOrMathPrompt(query: string): boolean {
  const q = String(query || '').trim();
  if (!q) return false;
  return (
    /^(write|create|implement|code|generate|debug|fix|refactor|optimize)\b[^\n]{0,140}\b(code|function|class|method|component|hook|script|regex|sql|query|algorithm|python|javascript|typescript|react|c\+\+|rust|java|golang|html|css|tailwind)\b/i.test(
      q
    ) ||
    /^(calculate|compute|solve|factor|integrate|differentiate|simplify)\b/i.test(q) ||
    /^\s*\d+\s*[\+\-\*\/\^%]\s*\d+/.test(q)
  );
}

/**
 * Evaluates whether an incoming user query genuinely requires a live online web search.
 */
export function evaluateWebSearchIntent(
  query: string,
  options: WebSearchIntentOptions = {}
): WebSearchIntentDecision {
  const {
    webSearchEnabled = true,
    isResearchMode = false,
    searchMode = 'organic',
    hasAttachments = false,
    isStudyToolGeneration = false,
  } = options;

  const q = String(query || '').trim();

  if (!webSearchEnabled || searchMode === 'off' || isStudyToolGeneration || !q) {
    return {
      shouldSearch: false,
      category: 'disabled',
      reason: 'Web search is disabled or query is empty/study-tool generation.',
    };
  }

  // Deep Research Mode or explicit News tab always triggers live search
  if (isResearchMode || searchMode === 'news') {
    return {
      shouldSearch: true,
      category: 'research_or_news_mode',
      reason: isResearchMode ? 'Deep Research mode active.' : 'News search mode active.',
    };
  }

  // Attachment guard: When user uploads a file/image, only search if they explicitly ask to search online
  const hasExplicitOnlineCommand =
    /\b(search(\s+online|\s+the\s+web|\s+for|\s+google)?|web\s*search|google\s+this|look\s+up\s+online|find\s+online|browse\s+the\s+web|fact[\s-]*check\s+online|verify\s+online)\b/i.test(
      q
    );

  if (hasAttachments && !hasExplicitOnlineCommand) {
    return {
      shouldSearch: false,
      category: 'attachment_analysis',
      reason: 'Message has attachments without an explicit online search command.',
    };
  }

  // Pillar 1 Guardrails: Casual greetings, personal/relationship/social-bio chat, creative writing, coding/math
  if (isCasualGreetingOrSmallTalk(q)) {
    return {
      shouldSearch: false,
      category: 'conversational_or_personal',
      reason: 'Casual greeting or small talk.',
    };
  }

  if (isPersonalSocialOrRelationshipQuery(q) && !hasExplicitOnlineCommand) {
    return {
      shouldSearch: false,
      category: 'conversational_or_personal',
      reason: 'Personal, relationship, social bio, or emoji interpretation query.',
    };
  }

  if (isCreativeOrWritingPrompt(q) && !hasExplicitOnlineCommand) {
    return {
      shouldSearch: false,
      category: 'creative_or_writing',
      reason: 'Creative writing, drafting, translation, or summarization prompt.',
    };
  }

  if (isCodingOrMathPrompt(q) && !hasExplicitOnlineCommand) {
    return {
      shouldSearch: false,
      category: 'coding_or_math',
      reason: 'Coding or mathematical computation prompt.',
    };
  }

  // Pillar 2: Explicit Search, Verification, URL, or Media Lookup Commands
  if (
    hasExplicitOnlineCommand ||
    /\b(search|google|lookup|look\s+up|find\s+sources?|citations?\s+for|links?\s+to|official\s+website|official\s+site|fact[\s-]*check|verify|fentch|featch|fetech|fetch)\b/i.test(
      q
    )
  ) {
    return {
      shouldSearch: true,
      category: 'explicit_search_command',
      reason: 'User explicitly requested a search, source, link, or verification.',
    };
  }

  if (
    /https?:\/\/[^\s]+/i.test(q) ||
    /\b(github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+|arxiv|pubmed|research\s+papers?|scientific\s+papers?|clinical\s+trials?)\b/i.test(
      q
    ) ||
    /\b(images?|imgs?|photos?|pics?|pictures?|videos?|youtube|yt|watch|clips?|trailers?|tweets?|x\s+posts?|posts?\s+on\s+x)\s+(of|for|about|from|showing)\b/i.test(
      q
    )
  ) {
    return {
      shouldSearch: true,
      category: 'media_or_url_lookup',
      reason: 'Query requests a specific URL, repository, scholarly paper, or media lookup.',
    };
  }

  // Pillar 3: Temporal Freshness Evaluation ("latest", "current", "today", "recent", years 2025-2027)
  if (
    /\b(latest|recent|recently|today|today'?s|tonight|yesterday|this\s+week|this\s+month|this\s+year|current|currently|right\s+now|nowadays|breaking|trending|updates?|up[\s-]*to[\s-]*date|new\s+release|newly\s+released|just\s+announced|what\s+happened|happening\s+in|2025|2026|2027)\b/i.test(
      q
    )
  ) {
    return {
      shouldSearch: true,
      category: 'temporal_freshness',
      reason: 'Query contains temporal freshness markers requiring up-to-date information.',
    };
  }

  // Pillar 3b: Volatile Real-Time Domains (news, weather, stocks/crypto/prices, sports scores/schedules)
  if (
    /\b(news|headlines|weather|forecast|temperature|rain|monsoon|humidity|air\s+quality|aqi|stock\s+price|share\s+price|stocks?|market\s+cap|crypto|bitcoin|btc|ethereum|eth|solana|nifty|sensex|nasdaq|s&p\s*500|exchange\s+rate|price\s+of|cost\s+of|how\s+much\s+is|who\s+won|winner\s+of|live\s+score|match\s+score|score\s+of|standings|rankings?|schedule|upcoming|release\s+date|box\s+office|ipl|world\s+cup|nba|nfl|f1|ufc|champions\s+league|premier\s+league|election\s+results?)\b/i.test(
      q
    )
  ) {
    return {
      shouldSearch: true,
      category: 'volatile_realtime_domain',
      reason: 'Query targets a volatile real-time domain (news, weather, finance, sports, or live pricing).',
    };
  }

  // Pillar 4: Entity / Profile / Public Person & Specific Real-World Lookups ("profile", "who is", biography, leadership)
  const isPublicProfileOrEntityLookup =
    /\b(who\s+is|whos|who's|whose|profile\s+of|biography\s+of|biography|persona[\s-]*wiki|person[\s-]*wiki|wiki(pedia)?|net\s+worth|ceo\s+of|founder\s+of|cofounder\s+of|president\s+of|prime\s+minister\s+of|governor\s+of|minister\s+of|director\s+of|owner\s+of|headquarters\s+of|reviews?\s+of|specs?\s+of|benchmark\s+of|near\s+me)\b/i.test(
      q
    ) ||
    (!/\b(my|her|his|your|our|their|whatsapp|instagram|insta|tiktok|snapchat|tinder|dating)\b/i.test(q) &&
      /\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})+)\s+(profile|bio|biography|career|age|wife|husband|family|company|startup|movies|songs|albums|books|stats|record|achievements)\b/.test(
        q
      )) ||
    (!/\b(my|her|his|your|our|their|whatsapp|instagram|insta|tiktok|snapchat|tinder|dating)\b/i.test(q) &&
      /\b(profile|biography|career|achievements|filmography|discography)\s+(of|for)\s+[A-Za-z0-9]/i.test(q));

  if (isPublicProfileOrEntityLookup) {
    return {
      shouldSearch: true,
      category: 'entity_or_profile_lookup',
      reason: 'Query asks for a specific person, profile, biography, organization, or real-world entity lookup.',
    };
  }

  // Default: Use internal parametric memory without triggering unnecessary web search
  return {
    shouldSearch: false,
    category: 'static_knowledge',
    reason: 'Query can be answered from parametric knowledge without live web search.',
  };
}
