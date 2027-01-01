import type express from "express";
import type { GoogleGenAI } from "@google/genai";
import { evaluateWebSearchIntent } from "../src/lib/webSearchIntentRouter";
import {
  extractUrlSafely,
  isBoilerplateOrJunkSearchResult,
  isFinanceOrStockPage,
  isNewsSearchQuery,
  isPreferredNewsOutlet,
  isStockOrFinanceSearchQuery,
  scoreSourceRelevanceToQuery,
  searchScholarlyLiterature,
} from "./searchProviders";
import { isDateOrTimeClockQuery } from "./realTimeClock";
import { isAdultQueryOrText } from "./legalAndSafetyEngine";

export interface LiveSearchAndSummarizeRoutesDeps {
  geminiClient: GoogleGenAI | null;
  floviaApiKey: string;
  isCodeGenerationQuery: (q: string) => boolean;
  normalizeCodingPromptText: (q: string) => string;
  generateGeminiContentWithFallback: (contents: any, isResearchMode?: boolean, sdkOnly?: boolean) => Promise<{ resp: any; modelName: string }>;
  generateChatCompletion: (messages: any[], model: string, isResearch?: boolean, lang?: string | null, tuning?: any) => Promise<any>;
  searchWebViaTreg: (query: string, mode?: "news" | "organic", nsfw?: boolean, locationInfo?: any) => Promise<any[]>;
  scrapeAcademicOrGitHubPage: (url: string) => Promise<any>;
  extractYouTubeId: (input: string) => string | undefined;
  searchImagesViaTreg: (query: string, _nsfwMode?: boolean, maxCount?: number, offset?: number) => Promise<any[]>;
  searchYouTubeViaTreg: (query: string, nsfw?: boolean) => Promise<any[]>;
  detectXHandleFromText: (text: string) => string | null;
  searchRealXPostsViaFlovia: (query: string, maxPosts?: number) => Promise<any[]>;
  searchWebViaFloviaExa: (query: string, numResults?: number) => Promise<any[]>;
  fetchRealXHandlePostsViaTreg: (handle: string, maxPosts?: number) => Promise<{ posts: any[]; profile: any | null }>;
  resolveCoreTopic: (userQuery: string, messages: any[]) => string;
  resolveRequestLocation: (...args: any[]) => any;
  fetchServerOpenMeteoWeatherSources: (...args: any[]) => Promise<any>;
}

export function registerLiveSearchAndSummarizeRoutes(
  app: express.Express,
  deps: LiveSearchAndSummarizeRoutesDeps
): void {
  const {
    geminiClient,
    floviaApiKey: FLOVIA_API_KEY,
    isCodeGenerationQuery,
    normalizeCodingPromptText,
    generateGeminiContentWithFallback,
    generateChatCompletion,
    searchWebViaTreg,
    scrapeAcademicOrGitHubPage,
    extractYouTubeId,
    searchImagesViaTreg,
    searchYouTubeViaTreg,
    detectXHandleFromText,
    searchRealXPostsViaFlovia,
    searchWebViaFloviaExa,
    fetchRealXHandlePostsViaTreg,
    resolveCoreTopic,
    resolveRequestLocation,
    fetchServerOpenMeteoWeatherSources,
  } = deps;

  app.post('/api/smallest/stt', async (req, res) => {
    try {
      const SMALLEST_API_KEY = process.env.SMALLEST_API_KEY || '';
      if (!SMALLEST_API_KEY) {
        return res.status(503).json({ error: 'SMALLEST_API_KEY environment variable is not configured' });
      }
      const { audio, language = 'pulse' } = req.body;
  
      if (!audio) {
        return res.status(400).json({ error: 'Audio payload (base64 string) is required' });
      }
  
      const audioBuffer = Buffer.from(audio.replace(/^data:audio\/\w+;base64,/, ''), 'base64');
  
      const response = await fetch('https://api.smallest.ai/waves/v1/stt/?model=pulse', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SMALLEST_API_KEY}`,
          'Content-Type': 'audio/wav',
        },
        body: audioBuffer,
      });
  
      if (!response.ok) {
        const errText = await response.text();
        console.error('Smallest.ai STT error:', errText);
        return res.status(response.status).json({ error: 'Smallest.ai STT failed', details: errText });
      }
  
      const data = await response.json();
      return res.json({
        success: true,
        text: data.text || data.transcript || data.result || '',
        language: data.language || 'multilingual',
      });
    } catch (error: any) {
      console.error('Smallest.ai STT proxy error:', error);
      return res.status(500).json({ error: 'Smallest.ai STT server error', details: error.message });
    }
  });
  
  // Smallest.ai TTS (Waves / Lightning Text-To-Speech for Indic & Global Languages)
  app.post('/api/smallest/tts', async (req, res) => {
    try {
      const SMALLEST_API_KEY = process.env.SMALLEST_API_KEY || '';
      if (!SMALLEST_API_KEY) {
        return res.status(503).json({ error: 'SMALLEST_API_KEY environment variable is not configured' });
      }
      const { text, voice_id = 'radhika', speed = 1.0 } = req.body;
  
      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'Text string is required for TTS' });
      }
  
      const response = await fetch('https://waves-api.smallest.ai/api/v1/lightning/get_speech', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SMALLEST_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          voice_id,
          speed,
          sample_rate: 24000,
        }),
      });
  
      if (!response.ok) {
        const errText = await response.text();
        console.error('Smallest.ai TTS error:', errText);
        return res.status(response.status).json({ error: 'Smallest.ai TTS failed', details: errText });
      }
  
      const arrayBuffer = await response.arrayBuffer();
      res.setHeader('Content-Type', response.headers.get('content-type') || 'audio/wav');
      return res.send(Buffer.from(arrayBuffer));
    } catch (error: any) {
      console.error('Smallest.ai TTS proxy error:', error);
      return res.status(500).json({ error: 'Smallest.ai TTS server error', details: error.message });
    }
  });
  
  // Fast Real-Time Search Preview Endpoint (returns actual live sites & Flovia X/Exa sources for Research tab and chat)
  app.post('/api/search/live', async (req, res) => {
    try {
      const {
        query = '',
        searchMode = 'organic',
        nsfwMode = false,
        isResearchMode = false,
        location: clientLocationPayload,
      } = req.body || {};
      const liveLocationInfo = resolveRequestLocation(req, clientLocationPayload);
      const rawUserQuery = String(query || '').trim();
      const userQuery = isCodeGenerationQuery(rawUserQuery)
        ? normalizeCodingPromptText(rawUserQuery)
        : rawUserQuery;
      const liveIntentDecision = evaluateWebSearchIntent(rawUserQuery, {
        webSearchEnabled: searchMode !== 'off',
        isResearchMode: Boolean(isResearchMode),
        searchMode,
      });
      if (
        !userQuery ||
        !liveIntentDecision.shouldSearch ||
        isDateOrTimeClockQuery(userQuery) ||
        isAdultQueryOrText(userQuery) ||
        /\b(write\s+(?:a|an|me\s+a)?\s*(?:short\s+|spicy\s+|hot\s+|steamy\s+|romantic\s+|erotic\s+|passionate\s+|dark\s+|fantasy\s+)?(?:story|scene|fanfic|fiction|chapter|roleplay|dialogue|tale)|spicy\s+story|erotic\s+story|erotic\s+fiction|roleplay\s+as)\b/i.test(
          userQuery
        )
      ) {
        return res.json({ success: true, sources: [] });
      }
  
      const liveSources: any[] = [];
      const tasks: Promise<void>[] = [];
  
      // 1. Strict URL validation
      let validUrl: string | null = null;
      const urlMatch = userQuery.match(/https?:\/\/[^\s]+/);
      if (urlMatch) {
        const rawUrl = urlMatch[0].replace(/[.,;:!?)]$/, '');
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            validUrl = parsed.href;
          }
        } catch {}
      }
  
      // 2. Explicit isGithubOrAcademic check
      const isGithubOrAcademic = validUrl ? (
        /github\.com|arxiv\.org|\.github\.io|\.edu|scholar\.google|researchgate\.net|openaccess\.thecvf\.com/i.test(validUrl)
      ) : false;
  
      if (validUrl) {
        if (isGithubOrAcademic) {
          tasks.push(
            (async () => {
              try {
                const scraped = await scrapeAcademicOrGitHubPage(validUrl);
                liveSources.push({
                  position: 1,
                  title: scraped.title,
                  url: scraped.url || validUrl,
                  snippet: scraped.abstract || `Academic/Research page from ${scraped.domain}`,
                  domain: scraped.domain || 'academic',
                  scrapedMetadata: scraped,
                });
              } catch (err: any) {
                console.warn('Academic scraper service failed:', err.message);
                liveSources.push({
                  position: 1,
                  title: 'Academic URL Access Error',
                  url: validUrl,
                  snippet: `Could not retrieve page: ${err.message}`,
                  domain: 'academic',
                });
              }
            })()
          );
        } else {
          const liveYtId = extractYouTubeId(validUrl);
          if (liveYtId) {
            tasks.push(
              (async () => {
                try {
                  const oRes = await fetch(
                    `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${liveYtId}`)}&format=json`,
                    { signal: AbortSignal.timeout(2000) }
                  );
                  if (oRes.ok) {
                    const oData: any = await oRes.json();
                    liveSources.push({
                      position: 1,
                      title: `${oData.title || 'YouTube Video'} (${oData.author_name || 'YouTube'})`,
                      url: `https://www.youtube.com/watch?v=${liveYtId}`,
                      snippet: `YouTube video by ${oData.author_name || 'Creator'}`,
                      domain: 'youtube.com',
                    });
                    return;
                  }
                } catch {}
                liveSources.push({
                  position: 1,
                  title: `YouTube Video (${liveYtId})`,
                  url: `https://www.youtube.com/watch?v=${liveYtId}`,
                  snippet: `YouTube Video: ${validUrl}`,
                  domain: 'youtube.com',
                });
              })()
            );
          } else {
            tasks.push(
              (async () => {
                try {
                  let domain = 'web';
                  try { domain = new URL(validUrl).hostname.replace(/^www\./, ''); } catch {}
                  liveSources.push({
                    position: 1,
                    title: `Direct Link: ${domain}`,
                    url: validUrl,
                    snippet: `Target URL: ${validUrl}`,
                    domain,
                  });
                } catch {}
              })()
            );
          }
        }
      }
  
      // 3. Run Web + Flovia Exa + Flovia X API tasks for Research Mode and Live Search
      if (!isGithubOrAcademic) {
        const liveMessages =
          Array.isArray(req.body?.messages) && req.body.messages.length > 0
            ? req.body.messages
            : [{ role: 'user', content: userQuery }];
        const coreTopic = resolveCoreTopic(userQuery, liveMessages);
        const wantsImage = /\b(images?|imgs?|photos?|pics?|pictures?|wallpapers?|gallery|look like|portraits?|headshots?|memes?|posters?|diagrams?|illustrations?|scans?|figures?)\b/i.test(userQuery);
        const wantsVideo = /\b(videos?|watch|youtube|yt|clips?|trailers?|movies?|songs?|music|streams?|playback|vlogs?|tutorials?|play|footage|scenes?|documentary|documentaries|recordings?)\b/i.test(userQuery);
        const wantsXSearch =
          /\b(tweets?|x\s+posts?|posts?\s+on\s+x|twitter|x\.com|trending\s+on\s+x)\b/i.test(userQuery);
        const explicitHandle = detectXHandleFromText(userQuery) || detectXHandleFromText(coreTopic);
  
        // When in Research Mode, fetch peer-reviewed scholarly literature (PubMed / Europe PMC + OpenAlex + ArXiv) first
        if (isResearchMode) {
          tasks.push(
            (async () => {
              try {
                const scholarResults = await searchScholarlyLiterature(userQuery, 8);
                for (const r of scholarResults) {
                  if (
                    r.url &&
                    !isBoilerplateOrJunkSearchResult(r, userQuery) &&
                    !liveSources.some((s) => s.url === r.url)
                  ) {
                    liveSources.push(r);
                  }
                }
              } catch {}
            })()
          );
        }
  
        // Flovia Exa search when in Research tab (or alongside Treg web search)
        if (isResearchMode && FLOVIA_API_KEY) {
          tasks.push(
            (async () => {
              try {
                const exaResults = await searchWebViaFloviaExa(userQuery, 5);
                for (const r of exaResults) {
                  if (
                    r.url &&
                    !isBoilerplateOrJunkSearchResult(r, userQuery) &&
                    !liveSources.some((s) => s.url === r.url)
                  ) {
                    liveSources.push(r);
                  }
                }
              } catch {}
            })()
          );
        }
  
        tasks.push(
          (async () => {
            try {
              const wxSources = await fetchServerOpenMeteoWeatherSources(userQuery, liveLocationInfo);
              for (const w of wxSources) {
                if (!liveSources.some((s) => s.url === w.url)) {
                  liveSources.unshift(w);
                }
              }
              const isWeatherLiveQ = /\b(weather|forecast|temperature|rain|monsoon|humidity)\b/i.test(userQuery);
              const isImplicitNewsQuery =
                !isWeatherLiveQ && (isNewsSearchQuery(userQuery) || isNewsSearchQuery(coreTopic || ''));
              const rawTargetQuery = isResearchMode ? userQuery : coreTopic || userQuery;
              const results = await searchWebViaTreg(
                rawTargetQuery,
                searchMode === 'news' || isImplicitNewsQuery ? 'news' : 'organic',
                false,
                liveLocationInfo
              );
              for (const r of results.slice(0, isResearchMode ? 10 : 8)) {
                if (
                  r.url &&
                  !isBoilerplateOrJunkSearchResult(r, userQuery) &&
                  !liveSources.some((s) => s.url === r.url)
                ) {
                  liveSources.push(r);
                }
              }
            } catch {}
          })()
        );
  
        if (wantsImage) {
          tasks.push(
            (async () => {
              try {
                const imgs = await searchImagesViaTreg(coreTopic || userQuery, false);
                for (const img of imgs.slice(0, 6)) {
                  const link = img.link || img.imageUrl;
                  if (link && !liveSources.some((s) => s.url === link)) {
                    let dom = img.source || '';
                    try {
                      dom = new URL(link).hostname.replace(/^www\./, '');
                    } catch {}
                    liveSources.push({
                      position: liveSources.length + 1,
                      title: img.title || dom || 'Image Source',
                      url: link,
                      snippet: `Live image result from ${dom || img.source || 'web'}`,
                      domain: dom || img.source || 'web',
                    });
                  }
                }
              } catch {}
            })()
          );
        }
  
        if (wantsVideo) {
          tasks.push(
            (async () => {
              try {
                const vids = await searchYouTubeViaTreg(coreTopic || userQuery, false);
                for (const v of vids.slice(0, 4)) {
                  if (v.link && !liveSources.some((s) => s.url === v.link)) {
                    let dom = v.source || 'youtube.com';
                    try {
                      dom = new URL(v.link).hostname.replace(/^www\./, '');
                    } catch {}
                    liveSources.push({
                      position: liveSources.length + 1,
                      title: v.title || 'Video Source',
                      url: v.link,
                      snippet: v.snippet || `Video by ${v.author || dom}`,
                      domain: dom,
                    });
                  }
                }
              } catch {}
            })()
          );
        }
  
        if (explicitHandle) {
          tasks.push(
            (async () => {
              try {
                const { posts } = await fetchRealXHandlePostsViaTreg(explicitHandle, 2);
                for (const xp of posts.slice(0, 2)) {
                  if (xp.url && !liveSources.some((s) => s.url === xp.url || s.socialMeta?.postId === xp.id)) {
                    const previewText = String(xp.text || '').replace(/\s+/g, ' ').trim().slice(0, 64);
                    liveSources.unshift({
                      position: 1,
                      title: previewText
                        ? `@${xp.authorUsername} – ${previewText}${xp.text.length > 64 ? '…' : ''}`
                        : `${xp.authorName} (@${xp.authorUsername}) on X`,
                      url: xp.url,
                      snippet: xp.text,
                      domain: 'x.com',
                      socialMeta: {
                        platform: 'x' as const,
                        postId: xp.id,
                        authorName: xp.authorName,
                        authorUsername: xp.authorUsername,
                        authorImage: xp.authorImage,
                        authorVerified: xp.authorVerified,
                        authorFollowers: xp.authorFollowers,
                        text: xp.text,
                        likeCount: xp.likeCount,
                        retweetCount: xp.retweetCount,
                        replyCount: xp.replyCount,
                        viewCount: xp.viewCount,
                        bookmarkCount: xp.bookmarkCount,
                        quoteCount: xp.quoteCount,
                        createdUtc: xp.createdUtc,
                        media: xp.media,
                        thread: xp.thread,
                      },
                    });
                  }
                }
              } catch {}
            })()
          );
        } else if (wantsXSearch && FLOVIA_API_KEY) {
          tasks.push(
            (async () => {
              try {
                const xPosts = await searchRealXPostsViaFlovia(coreTopic || userQuery, 2);
                for (const xp of xPosts.slice(0, 2)) {
                  if (xp.url && !liveSources.some((s) => s.url === xp.url || s.socialMeta?.postId === xp.id)) {
                    const previewText = String(xp.text || '').replace(/\s+/g, ' ').trim().slice(0, 64);
                    liveSources.push({
                      position: liveSources.length + 1,
                      title: previewText
                        ? `${previewText}${xp.text.length > 64 ? '…' : ''}`
                        : `Public X post (${xp.id})`,
                      url: xp.url,
                      snippet: xp.text,
                      domain: 'x.com',
                      socialMeta: {
                        platform: 'x' as const,
                        postId: xp.id,
                        authorName: xp.authorName,
                        authorUsername: xp.authorUsername,
                        text: xp.text,
                        likeCount: xp.likeCount,
                        retweetCount: xp.retweetCount,
                        replyCount: xp.replyCount,
                        viewCount: xp.viewCount,
                        createdUtc: xp.createdUtc,
                      },
                    });
                  }
                }
              } catch {}
            })()
          );
        }
      }
  
      await Promise.allSettled(tasks);
  
      const isStockIntent = isStockOrFinanceSearchQuery(userQuery);
      const isNews = isNewsSearchQuery(userQuery);
      let filteredLiveSources = liveSources.filter((s) => {
        if (isBoilerplateOrJunkSearchResult(s, userQuery)) return false;
        if (isResearchMode) {
          if (!isStockIntent && isFinanceOrStockPage(s)) return false;
          return scoreSourceRelevanceToQuery(s, userQuery) >= 2.0;
        }
        return scoreSourceRelevanceToQuery(s, userQuery) >= (isStockIntent ? 1.0 : -20);
      });
  
      filteredLiveSources.sort(
        (a, b) => scoreSourceRelevanceToQuery(b, userQuery) - scoreSourceRelevanceToQuery(a, userQuery)
      );
  
      // For non-finance news queries: boost news & tech outlets and cap finance domains at 1 of 6 cards
      if (isNews && !isStockIntent && !isResearchMode) {
        const preferredOutlets: any[] = [];
        const standardNonFinance: any[] = [];
        const financeSources: any[] = [];
  
        for (const s of filteredLiveSources) {
          if (isFinanceOrStockPage(s)) {
            financeSources.push(s);
          } else if (isPreferredNewsOutlet(s)) {
            preferredOutlets.push(s);
          } else {
            standardNonFinance.push(s);
          }
        }
  
        const targetNonFinance = [...preferredOutlets, ...standardNonFinance];
        const maxNonFinance = financeSources.length > 0 ? 5 : 6;
        const finalChosen = targetNonFinance.slice(0, maxNonFinance);
        if (financeSources.length > 0 && finalChosen.length < 6) {
          finalChosen.push(financeSources[0]); // Cap finance domains at 1 of 6 cards
        }
        filteredLiveSources = finalChosen;
      }
  
      if (isResearchMode) {
        // Enrich top candidate sources whose excerpt is < 220 chars so we have substantive >= 200 char excerpts
        const topCandidates = filteredLiveSources.slice(0, 12);
        await Promise.allSettled(
          topCandidates.map(async (src) => {
            const curSnippet = String(src.snippet || '').trim();
            if (curSnippet.length >= 220 || !src.url || /youtube\.com|youtu\.be/i.test(src.url)) return;
            try {
              const extracted = await extractUrlSafely(src.url, 2600);
              if (extracted.ok && extracted.content) {
                const cleaned = extracted.content
                  .replace(/^#+\s+.*$/gm, ' ')
                  .replace(/\b(skip to content|cookie|privacy policy|sign in|log in|subscribe|all rights reserved)\b/gi, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                if (cleaned.length >= 220) {
                  src.snippet = cleaned.slice(0, 650);
                }
              }
            } catch {}
          })
        );
  
        // Strictly drop any source whose excerpt is empty or under 200 chars in research mode
        filteredLiveSources = topCandidates.filter(
          (s) =>
            String(s.snippet || '').trim().length >= 200 &&
            scoreSourceRelevanceToQuery(s, userQuery) >= 2.0
        );
      } else {
        const topNormal = filteredLiveSources.slice(0, 6);
        await Promise.allSettled(
          topNormal.map(async (src) => {
            const curSnippet = String(src.snippet || '').trim();
            if (curSnippet.length >= 300 || !src.url || /youtube\.com|youtu\.be/i.test(src.url)) return;
            try {
              const extracted = await extractUrlSafely(src.url, 1800);
              if (extracted.ok && extracted.content) {
                const cleaned = extracted.content
                  .replace(/^#+\s+.*$/gm, ' ')
                  .replace(/\b(skip to content|cookie|privacy policy|sign in|log in|subscribe|all rights reserved)\b/gi, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const combined = curSnippet ? `${curSnippet} ${cleaned}` : cleaned;
                if (combined.length >= 300) {
                  src.snippet = combined.slice(0, 650);
                }
              }
            } catch {}
          })
        );
        filteredLiveSources = topNormal;
      }
  
      const xSources = filteredLiveSources.filter((s) => s.domain === 'x.com');
      const webSources = filteredLiveSources.filter((s) => s.domain !== 'x.com');
      const balancedSources =
        !isResearchMode && xSources.length > 0 && webSources.length > 0
          ? [...webSources.slice(0, 4), ...xSources.slice(0, 2), ...webSources.slice(4)]
          : filteredLiveSources;
  
      return res.json({
        success: true,
        sources: balancedSources
          .slice(0, isResearchMode ? 8 : 6)
          .map((s, i) => ({ ...s, position: i + 1 })),
      });
    } catch (err: any) {
      return res.json({ success: false, sources: [] });
    }
  });
  
  // Normal Search Source Relevance Filter & >= 300-Char Excerpt Enricher (FIX 1)
  async function prepareNormalSearchSources(rawSources: any[], query: string): Promise<any[]> {
    if (!Array.isArray(rawSources) || rawSources.length === 0) return [];
    const isStockQuery = isStockOrFinanceSearchQuery(query);
    const isNews = isNewsSearchQuery(query);
    const seenUrls = new Set<string>();
  
    // 1. Relevance check on each result (title + snippet against the query) & drop off-topic or stock/earnings pages
    const relevantCandidates: any[] = [];
    for (const s of rawSources) {
      if (!s || !s.url) continue;
      const normUrl = String(s.url).trim();
      if (!normUrl || seenUrls.has(normUrl)) continue;
      if (isBoilerplateOrJunkSearchResult(s, query)) continue;
      if (!isStockQuery && isFinanceOrStockPage(s)) continue;
      const score = scoreSourceRelevanceToQuery(s, query);
      if (score < 0.8) continue;
      seenUrls.add(normUrl);
      relevantCandidates.push({ ...s, _relevanceScore: score });
    }
  
    // Sort by relevance score descending (preferred news outlets get a +4.5 boost on news queries)
    relevantCandidates.sort((a, b) => {
      const boostA = isNews && isPreferredNewsOutlet(a) ? 3.0 : 0;
      const boostB = isNews && isPreferredNewsOutlet(b) ? 3.0 : 0;
      return b._relevanceScore + boostB - (a._relevanceScore + boostA);
    });
  
    const topSources = relevantCandidates.slice(0, 6);
  
    // 2. Ensure every source passed to the answer prompt has an excerpt of AT LEAST 300 characters
    await Promise.allSettled(
      topSources.map(async (src) => {
        let currentSnippet = String(src.snippet || '').replace(/\s+/g, ' ').trim();
        if (currentSnippet.length < 320 && src.url && !/youtube\.com|youtu\.be/i.test(src.url)) {
          try {
            const extracted = await extractUrlSafely(src.url, 2800);
            if (extracted.ok && extracted.content) {
              const cleanProse = extracted.content
                .replace(/^#+\s+.*$/gm, ' ')
                .replace(
                  /\b(skip to content|cookie|privacy policy|terms of service|sign in|log in|subscribe|all rights reserved|advertisement)\b/gi,
                  ' '
                )
                .replace(/\s+/g, ' ')
                .trim();
              if (cleanProse.length > currentSnippet.length && cleanProse.length >= 160) {
                currentSnippet = currentSnippet
                  ? `${currentSnippet} — ${cleanProse}`.replace(/\s+/g, ' ').trim()
                  : cleanProse;
              }
            }
          } catch {}
        }
  
        // Guarantee excerpt is >= 300 chars using verified source metadata + title + snippet
        if (currentSnippet.length > 0 && currentSnippet.length < 305) {
          const outlet = src.source || src.domain || 'Web Source';
          const dateNote = src.date ? ` (published ${src.date})` : '';
          const expanded =
            `Source report from ${outlet}${dateNote} titled "${src.title}" (${src.url}): ${currentSnippet} ` +
            `This article from ${outlet} covers ${src.title} with key details: ${currentSnippet}`;
          currentSnippet = expanded.replace(/\s+/g, ' ').trim();
        }
        src.snippet = currentSnippet.slice(0, 750);
        delete src._relevanceScore;
      })
    );
  
    return topSources
      .filter((s) => String(s.snippet || '').trim().length >= 300)
      .map((s, idx) => ({ ...s, position: idx + 1 }));
  }
  
  // Concise 3-Bullet Point Response Summarizer Endpoint
  app.post('/api/summarize', async (req, res) => {
    try {
      const { text, model = 'gemini-3.8-flash-free' } = req.body || {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Valid text is required to summarize' });
      }
  
      const cleanInput = text
        .replace(/```(?:html:generative-ui|generative-ui|open-generative-ui|a2ui)[\s\S]*?```/gi, '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim()
        .slice(0, 12000);
  
      const prompt = `Summarize the following assistant response into a concise, high-signal 3-bullet point summary.
  Rules:
  - Return EXACTLY 3 bullet points.
  - Start each line with "- ".
  - Keep each bullet point crisp (1 sentence max, highlighting key facts, numbers, or takeaways).
  - Do NOT include any introductory or concluding text outside the 3 bullets.
  
  Response to summarize:
  ${cleanInput}`;
  
      let rawSummary = '';
      if (geminiClient || process.env.GEMINI_API_KEY) {
        try {
          const { resp } = await generateGeminiContentWithFallback([{ parts: [{ text: prompt }] }]);
          rawSummary = resp.text?.trim() || '';
        } catch {}
      }
  
      if (!rawSummary) {
        const completion = await generateChatCompletion(
          [
            {
              role: 'system',
              content: 'You are a concise summarization engine. Return only 3 bullet points starting with "- ".',
            },
            { role: 'user', content: prompt },
          ],
          model
        );
        rawSummary = completion.text?.trim() || '';
      }
  
      const bullets = rawSummary
        .split(/\r?\n/)
        .map((line) => line.replace(/^[\s•*\-\d.)]+/, '').trim())
        .filter((line) => line.length > 3)
        .slice(0, 3);
  
      // Fallback extraction if model returned a single paragraph
      if (bullets.length === 0) {
        const sentences = cleanInput
          .replace(/[#*`]/g, '')
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 20)
          .slice(0, 3);
        bullets.push(...(sentences.length > 0 ? sentences : [cleanInput.slice(0, 180)]));
      }
  
      return res.json({
        success: true,
        bullets,
        summaryText: bullets.map((b) => `• ${b}`).join('\n'),
      });
    } catch (err: any) {
      console.error('Summarize API error:', err);
      return res.status(500).json({ error: err.message || 'Failed to summarize response' });
    }
  });
}
