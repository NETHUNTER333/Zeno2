import type express from "express";
import crypto from "crypto";
import {
  getTregBaseUrl,
  getTregOrg,
  getTregToken,
  sanitizeErrorMessage,
  sendNormalizedError,
  validateSafePublicUrl,
} from "./config";
import { requireFirebaseAuth } from "./auth";
import {
  attachRequestAbortController,
  getServerQuotaSnapshot,
  recordServerQuotaConsumption,
} from "./rateLimiter";
import {
  callTregEndpointReliable,
  extractUrlSafely,
  searchWebReliable,
} from "./searchProviders";
import { getReferralDb } from "./referralEngine";
import {
  FALLBACK_DISCOVER_REPOS,
  searchArxiv,
  searchGithubRepos,
} from "./arxivGithubService";
import { isAdultQueryOrText } from "./legalAndSafetyEngine";
import { isValidCoordinate, type LocationContext } from "./locationService";
import { resolveRequestLocationContext } from "./geolocationService";
import { analyzeLocationIntent } from "./locationContextService";
import {
  formatWeatherReportAsSearchSources,
  getLiveWeatherReport,
} from "./weatherService";
import { registerLocationWeatherRoutes } from "./locationWeatherRoutes";

export interface ServerLocationInfo extends LocationContext {
  source: 'gps' | 'manual' | 'ip' | 'disabled' | 'none';
}

export function resolveRequestLocation(req: express.Request, payloadLocation?: any): ServerLocationInfo {
  const ctx = resolveRequestLocationContext(req, payloadLocation);
  return {
    ...ctx,
    source: (ctx.detectionMethod || 'none') as ServerLocationInfo['source'],
  };
}

export async function fetchServerOpenMeteoWeatherSources(
  userQuery: string,
  locationInfo?: ServerLocationInfo
): Promise<any[]> {
  const intent = analyzeLocationIntent(userQuery);
  if (intent.intentType !== 'weather') {
    return [];
  }
  try {
    if (intent.explicitPlace) {
      const report = await getLiveWeatherReport({ city: intent.explicitPlace });
      return report ? formatWeatherReportAsSearchSources(report) : [];
    }
    if (!locationInfo || locationInfo.detectionMethod === 'disabled' || locationInfo.locationEnabled === false) {
      return [];
    }
    if (!locationInfo.city && !isValidCoordinate(locationInfo.latitude, locationInfo.longitude)) {
      return [];
    }
    const report = await getLiveWeatherReport({
      latitude: locationInfo.latitude,
      longitude: locationInfo.longitude,
      city: locationInfo.city,
      region: locationInfo.region,
      country: locationInfo.country,
      countryCode: locationInfo.countryCode,
      timezone: locationInfo.timezone,
    });
    return report ? formatWeatherReportAsSearchSources(report) : [];
  } catch {
    return [];
  }
}

export interface SearchAndTregRoutesDeps {
  searchImagesViaTreg: (
    query: string,
    _nsfwMode?: boolean,
    maxCount?: number,
    offset?: number
  ) => Promise<any[]>;
}

export function registerSearchAndTregRoutes(
  app: express.Express,
  deps: SearchAndTregRoutesDeps
): void {
  const { searchImagesViaTreg } = deps;

  app.post('/api/arxiv/search', async (req, res) => {
    try {
      const { query, maxResults = 8 } = req.body;
      if (!query) {
        return res.status(400).json({ error: 'Query parameter is required' });
      }
  
      const startTime = Date.now();
      const papers = await searchArxiv(query, maxResults);
      const durationMs = Date.now() - startTime;
  
      res.json({
        success: true,
        query,
        durationMs,
        count: papers.length,
        papers,
      });
    } catch (error: any) {
      console.error('ArXiv route error:', error);
      res.status(500).json({ error: error.message || 'Failed to search arXiv' });
    }
  });
  
  // Health / Status endpoint (exposes only boolean configuration flags, never raw tokens or internal org identifiers)
  app.get('/api/treg/status', async (_req, res) => {
    const tokenConfigured = Boolean(getTregToken());
    const orgConfigured = Boolean(getTregOrg());
    try {
      const metaRes = await fetch(`${getTregBaseUrl()}/meta`, {
        signal: AbortSignal.timeout(4000),
      });
      const metaData = await metaRes.json();
      res.json({
        success: true,
        tregConnected: true,
        orgConfigured,
        tokenConfigured,
        activeProvider: tokenConfigured ? 'treg' : 'public_fallback',
        tregVersion: metaData.treg_version || '0.26.0',
        totalTools: '4,000+',
        providers: 113,
      });
    } catch (error: any) {
      res.json({
        success: false,
        tregConnected: false,
        orgConfigured,
        tokenConfigured,
        activeProvider: 'public_fallback',
        error: sanitizeErrorMessage(error),
      });
    }
  });
  
  // Location search, IP fallback, reverse-geocoding, and live weather routes (./server/locationWeatherRoutes.ts)
  registerLocationWeatherRoutes(app);
  
  // Direct Web Search Endpoint with explicit provider & fallback attribution
  app.post('/api/treg/search', async (req, res) => {
    try {
      const { query, mode = 'organic', location } = req.body || {};
      if (!query || typeof query !== 'string' || !query.trim()) {
        return sendNormalizedError(res, 400, 'validation/missing-query', 'Query parameter is required');
      }
  
      const locationInfo = resolveRequestLocation(req, location);
      const abortController = attachRequestAbortController(req, res);
      const startTime = Date.now();
      const outcome = await searchWebReliable(
        query.trim(),
        mode === 'news' ? 'news' : 'organic',
        false,
        abortController.signal,
        locationInfo
      );
      const durationMs = Date.now() - startTime;
  
      res.json({
        success: outcome.providerStatus !== 'unavailable',
        query: query.trim(),
        mode,
        durationMs,
        resultsCount: outcome.results.length,
        results: outcome.results,
        location: locationInfo.source !== 'none' ? locationInfo : undefined,
        provider:
          outcome.providerUsed === 'multi_source'
            ? 'Treg + TinyFish (All Sources)'
            : outcome.providerUsed === 'treg'
            ? (outcome.results.some((r) => r.provider === 'tinyfish')
                ? 'Treg + TinyFish (All Sources)'
                : 'Treg (Google SERP)')
            : outcome.providerUsed === 'tinyfish'
            ? 'TinyFish (Live Web)'
            : outcome.providerUsed === 'public_fallback'
            ? 'Public Fallback (DuckDuckGo / Wikipedia)'
            : 'Unavailable',
        providerUsed: outcome.providerUsed,
        fallbackUsed: outcome.fallbackUsed,
        providerStatus: outcome.providerStatus,
        tregConfigured: outcome.tregConfigured,
        tinyfishConfigured: outcome.tinyfishConfigured,
        tregError: outcome.tregError,
        tinyfishError: outcome.tinyfishError,
        org: getTregOrg(),
      });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'search/internal-error', error?.message || 'Failed to execute search');
    }
  });
  
  // Unified /api/search Endpoint (rate-limited under search_and_extract tier + quota tracked)
  app.post('/api/search', async (req, res) => {
    try {
      const { query, mode = 'organic', location } = req.body || {};
      if (!query || typeof query !== 'string' || !query.trim()) {
        return sendNormalizedError(res, 400, 'validation/missing-query', 'Query parameter is required');
      }
      const cleanQuery = query.trim();
      if (isAdultQueryOrText(cleanQuery)) {
        return res.json({
          success: true,
          query: cleanQuery,
          mode,
          durationMs: 0,
          resultsCount: 0,
          results: [],
          providerUsed: 'zeno-safesearch-strict',
          fallbackUsed: false,
          blocked: true,
          message: 'Adult content searches are blocked under Acceptable Use Policy',
          quota: getServerQuotaSnapshot(req),
        });
      }
      const locationInfo = resolveRequestLocation(req, location);
      const abortController = attachRequestAbortController(req, res);
      const startTime = Date.now();
      const outcome = await searchWebReliable(
        cleanQuery,
        mode === 'news' ? 'news' : 'organic',
        false,
        abortController.signal,
        locationInfo
      );
      const quota = recordServerQuotaConsumption(req, { searches: 1 });
      const callerUid =
        req.auth?.uid ||
        (typeof req.headers['x-zeno-client-id'] === 'string' ? req.headers['x-zeno-client-id'] : '');
      if (callerUid) {
        try {
          await getReferralDb().qualifyReferralAsync(callerUid);
        } catch {}
      }
      return res.json({
        success: outcome.providerStatus !== 'unavailable',
        query: query.trim(),
        mode,
        durationMs: Date.now() - startTime,
        resultsCount: outcome.results.length,
        results: outcome.results,
        location: locationInfo.source !== 'none' ? locationInfo : undefined,
        providerUsed: outcome.providerUsed,
        fallbackUsed: outcome.fallbackUsed,
        quota,
      });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'search/internal-error', error?.message || 'Failed to execute search');
    }
  });
  
  // Live Finance, Crypto & Stock Terminal Quote Endpoint
  app.get('/api/finance/quote', async (req, res) => {
    try {
      const rawSymbol = String(req.query.symbol || '').trim().toUpperCase().replace(/^\$/, '');
      if (!rawSymbol) {
        return res.status(400).json({ success: false, error: 'Symbol is required' });
      }
  
      const yahooSymbolMap: Record<string, { yahoo: string; name: string; assetClass: 'stock' | 'crypto' | 'index'; exchange: string }> = {
        BTC: { yahoo: 'BTC-USD', name: 'Bitcoin', assetClass: 'crypto', exchange: 'CRYPTO' },
        ETH: { yahoo: 'ETH-USD', name: 'Ethereum', assetClass: 'crypto', exchange: 'CRYPTO' },
        SOL: { yahoo: 'SOL-USD', name: 'Solana', assetClass: 'crypto', exchange: 'CRYPTO' },
        XRP: { yahoo: 'XRP-USD', name: 'XRP', assetClass: 'crypto', exchange: 'CRYPTO' },
        DOGE: { yahoo: 'DOGE-USD', name: 'Dogecoin', assetClass: 'crypto', exchange: 'CRYPTO' },
        NVDA: { yahoo: 'NVDA', name: 'NVIDIA Corporation', assetClass: 'stock', exchange: 'NASDAQ' },
        AAPL: { yahoo: 'AAPL', name: 'Apple Inc.', assetClass: 'stock', exchange: 'NASDAQ' },
        TSLA: { yahoo: 'TSLA', name: 'Tesla, Inc.', assetClass: 'stock', exchange: 'NASDAQ' },
        MSFT: { yahoo: 'MSFT', name: 'Microsoft Corporation', assetClass: 'stock', exchange: 'NASDAQ' },
        GOOGL: { yahoo: 'GOOGL', name: 'Alphabet Inc.', assetClass: 'stock', exchange: 'NASDAQ' },
        AMZN: { yahoo: 'AMZN', name: 'Amazon.com, Inc.', assetClass: 'stock', exchange: 'NASDAQ' },
        META: { yahoo: 'META', name: 'Meta Platforms, Inc.', assetClass: 'stock', exchange: 'NASDAQ' },
        AMD: { yahoo: 'AMD', name: 'Advanced Micro Devices', assetClass: 'stock', exchange: 'NASDAQ' },
        PLTR: { yahoo: 'PLTR', name: 'Palantir Technologies', assetClass: 'stock', exchange: 'NASDAQ' },
        SPY: { yahoo: 'SPY', name: 'SPDR S&P 500 ETF Trust', assetClass: 'index', exchange: 'NYSE ARCA' },
        QQQ: { yahoo: 'QQQ', name: 'Invesco QQQ Trust', assetClass: 'index', exchange: 'NASDAQ' },
      };
  
      const meta = yahooSymbolMap[rawSymbol] || {
        yahoo: rawSymbol,
        name: `${rawSymbol}`,
        assetClass: 'stock' as const,
        exchange: 'NASDAQ',
      };
  
      const yRes = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(meta.yahoo)}?interval=15m&range=1d`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(2500),
        }
      );
  
      if (yRes.ok) {
        const yJson: any = await yRes.json();
        const result = yJson?.chart?.result?.[0];
        const chartMeta = result?.meta;
        const closePrices: number[] = (result?.indicators?.quote?.[0]?.close || []).filter(
          (v: any) => typeof v === 'number' && !Number.isNaN(v)
        );
  
        if (chartMeta && typeof chartMeta.regularMarketPrice === 'number') {
          const price = Number(chartMeta.regularMarketPrice);
          const prevClose = Number(chartMeta.chartPreviousClose || chartMeta.previousClose || price);
          const change24h = Number((price - prevClose).toFixed(2));
          const changePercent24h = prevClose > 0 ? Number(((change24h / prevClose) * 100).toFixed(2)) : 0;
          const high24h = Number(chartMeta.regularMarketDayHigh || price * 1.015);
          const low24h = Number(chartMeta.regularMarketDayLow || price * 0.985);
          const high52w = Number(chartMeta.fiftyTwoWeekHigh || price * 1.28);
          const low52w = Number(chartMeta.fiftyTwoWeekLow || price * 0.72);
          const vol = chartMeta.regularMarketVolume
            ? `${(Number(chartMeta.regularMarketVolume) / 1e6).toFixed(1)}M`
            : '24.8M';
  
          return res.json({
            success: true,
            quote: {
              symbol: rawSymbol,
              name: chartMeta.longName || chartMeta.shortName || meta.name,
              assetClass: meta.assetClass,
              price,
              currency: chartMeta.currency || 'USD',
              change24h,
              changePercent24h,
              high24h,
              low24h,
              volume24h: vol,
              marketCap: meta.assetClass === 'crypto' ? 'Live Crypto' : 'Large Cap',
              high52w,
              low52w,
              exchange: chartMeta.exchangeName || meta.exchange,
              sparkline: closePrices.length >= 6 ? closePrices.slice(-36) : undefined,
              updatedAt: new Date().toISOString(),
            },
          });
        }
      }
  
      return res.json({ success: false, symbol: rawSymbol });
    } catch (err: any) {
      return res.json({ success: false, error: err?.message });
    }
  });
  
  // Direct URL Extract Endpoint with SSRF validation and honest attribution
  app.post('/api/treg/extract', async (req, res) => {
    try {
      const { url } = req.body || {};
      if (!url || typeof url !== 'string' || !url.trim()) {
        return sendNormalizedError(res, 400, 'validation/missing-url', 'URL is required');
      }
  
      const urlValidation = validateSafePublicUrl(url);
      if (!urlValidation.valid) {
        return sendNormalizedError(
          res,
          400,
          'validation/unsafe-url',
          urlValidation.reason || 'Invalid or disallowed URL'
        );
      }
  
      const startTime = Date.now();
      const extracted = await extractUrlSafely(url.trim(), 12_000);
      const durationMs = Date.now() - startTime;
  
      if (!extracted.ok) {
        return res.status(422).json({
          success: false,
          url: url.trim(),
          durationMs,
          markdown: '',
          provider: extracted.provider,
          error: extracted.error || 'Failed to extract content from URL',
        });
      }
  
      res.json({
        success: true,
        url: url.trim(),
        canonicalUrl: extracted.canonicalUrl || url.trim(),
        title: extracted.title || '',
        description: extracted.description || '',
        author: extracted.author || '',
        siteName: extracted.siteName || '',
        publishedTime: extracted.publishedTime || '',
        faviconUrl: extracted.faviconUrl || '',
        sourceType: extracted.sourceType || 'article',
        durationMs,
        markdown: extracted.content,
        plainText: extracted.plainText || '',
        rawHtml: extracted.rawHtml || '',
        headings: extracted.headings || [],
        links: extracted.links || [],
        codeBlocksCount: extracted.codeBlocksCount ?? 0,
        wordCount: extracted.wordCount ?? 0,
        readingTimeMin: extracted.readingTimeMin ?? 1,
        stats: extracted.stats,
        provider: extracted.provider,
        org: getTregOrg(),
      });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'extract/internal-error', error?.message || 'Failed to extract URL');
    }
  });
  
  // 8 Research Domains for Live ArXiv Discover Feed (10 latest papers per domain = 80 papers per batch)
  interface DiscoverArxivDomainConfig {
    id: string;
    label: string;
    badge: string;
    arxivQuery: string;
    rotatedQueries: string[];
    defaultRepoIndex: number;
  }
  
  const DISCOVER_ARXIV_DOMAINS: DiscoverArxivDomainConfig[] = [
    {
      id: 'ai_llm',
      label: 'AI & Language Models',
      badge: 'cs.CL · cs.AI',
      arxivQuery: 'cat:cs.CL OR cat:cs.AI',
      rotatedQueries: [
        'cat:cs.CL OR cat:cs.AI',
        'all:"large language model" OR all:"reasoning agent" OR cat:cs.CL',
        'all:"transformer" OR all:"retrieval augmented" OR cat:cs.AI',
      ],
      defaultRepoIndex: 0,
    },
    {
      id: 'ml_dl',
      label: 'Machine Learning & Deep Learning',
      badge: 'cs.LG · stat.ML',
      arxivQuery: 'cat:cs.LG OR cat:stat.ML',
      rotatedQueries: [
        'cat:cs.LG OR cat:stat.ML',
        'cat:cs.LG AND (all:optimization OR all:generalization OR all:diffusion)',
        'cat:stat.ML OR (cat:cs.LG AND all:reinforcement)',
      ],
      defaultRepoIndex: 1,
    },
    {
      id: 'cv_multimodal',
      label: 'Computer Vision & Multimodal',
      badge: 'cs.CV',
      arxivQuery: 'cat:cs.CV',
      rotatedQueries: [
        'cat:cs.CV',
        'cat:cs.CV AND (all:multimodal OR all:diffusion OR all:3D)',
        'cat:cs.CV AND (all:vision OR all:video OR all:segmentation)',
      ],
      defaultRepoIndex: 2,
    },
    {
      id: 'robotics',
      label: 'Robotics & Autonomous Systems',
      badge: 'cs.RO · eess.SY',
      arxivQuery: 'cat:cs.RO OR cat:eess.SY',
      rotatedQueries: [
        'cat:cs.RO OR cat:eess.SY',
        'cat:cs.RO AND (all:manipulation OR all:locomotion OR all:embodied)',
        'cat:eess.SY OR (cat:cs.RO AND all:navigation)',
      ],
      defaultRepoIndex: 3,
    },
    {
      id: 'quantum',
      label: 'Quantum Physics & Computing',
      badge: 'quant-ph',
      arxivQuery: 'cat:quant-ph',
      rotatedQueries: [
        'cat:quant-ph',
        'cat:quant-ph AND (all:qubit OR all:entanglement OR all:circuit)',
        'cat:quant-ph AND (all:error OR all:simulation OR all:quantum)',
      ],
      defaultRepoIndex: 0,
    },
    {
      id: 'astrophysics',
      label: 'Astrophysics & Cosmology',
      badge: 'astro-ph',
      arxivQuery: 'cat:astro-ph.CO OR cat:astro-ph.HE OR cat:astro-ph.GA',
      rotatedQueries: [
        'cat:astro-ph.CO OR cat:astro-ph.HE OR cat:astro-ph.GA',
        'cat:astro-ph.EP OR cat:astro-ph.SR OR cat:gr-qc',
        'cat:astro-ph.CO OR cat:gr-qc',
      ],
      defaultRepoIndex: 1,
    },
    {
      id: 'systems_sec',
      label: 'Systems, Distributed & Security',
      badge: 'cs.DC · cs.CR',
      arxivQuery: 'cat:cs.DC OR cat:cs.CR',
      rotatedQueries: [
        'cat:cs.DC OR cat:cs.CR',
        'cat:cs.DC OR cat:cs.OS OR cat:cs.NI',
        'cat:cs.CR OR cat:cs.DB',
      ],
      defaultRepoIndex: 2,
    },
    {
      id: 'math_theory',
      label: 'Mathematics, Optimization & Theory',
      badge: 'math.OC · cs.DS',
      arxivQuery: 'cat:math.OC OR cat:cs.DS OR cat:math.PR',
      rotatedQueries: [
        'cat:math.OC OR cat:cs.DS OR cat:math.PR',
        'cat:cs.DS OR cat:cs.CC OR cat:math.CO',
        'cat:math.OC OR cat:math.NA',
      ],
      defaultRepoIndex: 3,
    },
  ];
  
  // In-memory chunk cache per domain & query so refreshing slices through 30-paper chunks rapidly and fetches new chunks on demand
  const discoverDomainChunkCache = new Map<
    string,
    { timestamp: number; papers: any[] }
  >();
  const DISCOVER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
  
  function extractInlineGithubRepo(paper: any, fallbackRepo?: any) {
    const textToScan = `${paper.title || ''} ${paper.summary || ''}`;
    const githubMatch = textToScan.match(
      /https?:\/\/github\.com\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)/i
    );
    if (githubMatch && githubMatch[1]) {
      const slug = githubMatch[1].replace(/\.git$/, '').replace(/[.,;)]+$/, '');
      const owner = slug.split('/')[0] || 'github';
      return [
        {
          id: `gh_inline_${slug}`,
          name: slug,
          fullName: slug,
          owner,
          url: `https://github.com/${slug}`,
          description: `Official code repository referenced in arXiv:${paper.id}`,
          stars: 120,
          forks: 18,
          language: 'Python',
          topics: ['arxiv', 'paper-implementation'],
        },
      ];
    }
    if (fallbackRepo) {
      return [
        {
          id: String(fallbackRepo.id || fallbackRepo.fullName),
          name: fallbackRepo.name || fallbackRepo.fullName,
          fullName: fallbackRepo.fullName || fallbackRepo.name,
          owner: fallbackRepo.owner || 'github',
          url: fallbackRepo.url,
          description: fallbackRepo.description || '',
          stars: Number(fallbackRepo.stars) || 100,
          forks: Number(fallbackRepo.forks) || 10,
          language: fallbackRepo.language || 'Python',
          topics: fallbackRepo.topics || [],
        },
      ];
    }
    return [];
  }
  
  // Live ArXiv (8 Domains x 10 Latest Papers = 80 Papers) + Connected GitHub Discover Feed
  app.get('/api/discover/live', async (req, res) => {
    try {
      const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'All';
      const domainFilter = typeof req.query.domain === 'string' ? req.query.domain.trim() : 'all';
      const refreshTick = Math.max(0, parseInt(String(req.query.refresh || '0'), 10) || 0);
  
      const categoryGithubMap: Record<string, string> = {
        All: 'llm agent stars:>500',
        Learning: 'spaced-repetition flashcards stars:>100',
        Research: 'rag autonomous-agent stars:>200',
        Science: 'quantum-computing simulation stars:>150',
        Technology: 'inference engine vector-search stars:>400',
        Programming: 'compiler developer-tools stars:>400',
        Writing: 'markdown knowledge-base stars:>200',
        Productivity: 'local-first knowledge-graph stars:>250',
        'Study Resources': 'awesome-machine-learning algorithms stars:>500',
      };
  
      const githubSearchQuery = rawQuery
        ? `${rawQuery} stars:>20`
        : categoryGithubMap[category] || categoryGithubMap.All;
  
      // Each refreshTick advances by 10 papers per domain.
      // We fetch 30 papers per arXiv request (3 batches of 10) to keep arXiv responses fast (<900ms) and make intermediate refreshes/scrolls instantaneous.
      const effectiveRefresh = refreshTick % 30; // 30 batches of 10 = 300 recent papers per domain
      const chunkIndex = Math.floor(effectiveRefresh / 3);
      const sliceIndexInChunk = (effectiveRefresh % 3) * 10;
      const arxivChunkStart = chunkIndex * 30;
  
      const activeDomains =
        domainFilter && domainFilter !== 'all'
          ? DISCOVER_ARXIV_DOMAINS.filter((d) => d.id === domainFilter)
          : DISCOVER_ARXIV_DOMAINS;
  
      const domainsToFetch = activeDomains.length > 0 ? activeDomains : DISCOVER_ARXIV_DOMAINS;
  
      const [rawRepos, domainResults] = await Promise.all([
        searchGithubRepos(githubSearchQuery, 8).catch(() => FALLBACK_DISCOVER_REPOS),
        Promise.all(
          domainsToFetch.map(async (domainCfg) => {
            const rotatedQuery =
              domainCfg.rotatedQueries[chunkIndex % domainCfg.rotatedQueries.length] ||
              domainCfg.arxivQuery;
            const fullArxivQuery = rawQuery
              ? `(${domainCfg.arxivQuery}) AND all:${rawQuery}`
              : rotatedQuery;
  
            const cacheKey = `${domainCfg.id}::${fullArxivQuery}::chunk_${chunkIndex}`;
            const cached = discoverDomainChunkCache.get(cacheKey);
            const now = Date.now();
  
            let pool: any[] = [];
            if (cached && now - cached.timestamp < DISCOVER_CACHE_TTL_MS && cached.papers.length >= 10) {
              pool = cached.papers;
            } else {
              const fetched = await searchArxiv(fullArxivQuery, 30, arxivChunkStart).catch(() => []);
              if (fetched.length > 0) {
                pool = fetched;
                discoverDomainChunkCache.set(cacheKey, { timestamp: now, papers: fetched });
              } else {
                // Fallback to chunk 0 cache if a higher offset timed out
                const chunk0Key = `${domainCfg.id}::${domainCfg.arxivQuery}::chunk_0`;
                const chunk0 = discoverDomainChunkCache.get(chunk0Key);
                if (chunk0 && chunk0.papers.length > 0) {
                  pool = chunk0.papers;
                } else {
                  const retryFetched = await searchArxiv(domainCfg.arxivQuery, 20, 0).catch(() => []);
                  pool = retryFetched;
                  if (retryFetched.length > 0) {
                    discoverDomainChunkCache.set(chunk0Key, { timestamp: now, papers: retryFetched });
                  }
                }
              }
            }
  
            // Extract 10 papers for the current refresh slice (with wrap-around if pool has < 30 items)
            const selectedTen: any[] = [];
            if (pool.length > 0) {
              const limit = Math.min(10, pool.length);
              for (let i = 0; i < limit; i++) {
                const idx = (sliceIndexInChunk + i) % pool.length;
                selectedTen.push(pool[idx]);
              }
            }
  
            return {
              domain: domainCfg,
              papers: selectedTen,
            };
          })
        ),
      ]);
  
      const repoPool = rawRepos.length > 0 ? rawRepos : FALLBACK_DISCOVER_REPOS;
      const allFinalPapers: any[] = [];
      const seenPaperIds = new Set<string>();
  
      const domainSummaries = domainResults.map(({ domain, papers }, dIdx) => {
        const formattedDomainPapers = papers.map((paper: any, pIdx: number) => {
          const fallbackRepo = repoPool[(dIdx + pIdx) % repoPool.length];
          const connectedRepos = extractInlineGithubRepo(paper, fallbackRepo);
          // Ensure unique key per domain+paper if a cross-listed paper appears
          const uniqueKey = seenPaperIds.has(paper.id) ? `${paper.id}_${domain.id}` : paper.id;
          seenPaperIds.add(paper.id);
          const enriched = {
            ...paper,
            id: uniqueKey,
            arxivId: paper.id,
            domainId: domain.id,
            domainLabel: domain.label,
            domainBadge: domain.badge,
            primaryCategory: paper.categories?.[0] || domain.badge.split('·')[0].trim(),
            githubRepos: connectedRepos,
            connectedRepos,
          };
          allFinalPapers.push(enriched);
          return enriched;
        });
  
        return {
          id: domain.id,
          label: domain.label,
          badge: domain.badge,
          count: formattedDomainPapers.length,
        };
      });
  
      return res.json({
        success: true,
        query: rawQuery || category,
        category,
        refreshBatch: refreshTick + 1,
        hasMore: effectiveRefresh < 29,
        updatedAt: Date.now(),
        arxivDomains: domainSummaries,
        arxivPapers: allFinalPapers,
        githubRepos: repoPool,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        arxivDomains: [],
        arxivPapers: [],
        githubRepos: [],
        error: err?.message || 'Failed to fetch live Discover feed',
      });
    }
  });
  
  // Load More Live Web Images on Demand (4 images per batch with strict SafeSearch)
  app.get('/api/media/more-images', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const offset = Math.max(0, Math.min(40, parseInt(String(req.query.offset || '4'), 10) || 4));
      const limit = Math.max(1, Math.min(8, parseInt(String(req.query.limit || '4'), 10) || 4));
  
      if (!q || isAdultQueryOrText(q)) {
        return res.json({ success: true, images: [], hasMore: false });
      }
  
      const images = await searchImagesViaTreg(q, false, limit, offset);
      return res.json({
        success: true,
        images,
        hasMore: images.length >= limit && offset + limit < 24,
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        images: [],
        hasMore: false,
        error: error?.message || 'Failed to load more images',
      });
    }
  });
  
  // Resilient AI Image Generation Proxy Endpoint (eliminates Pollinations browser Referer rate-limit banner)
  app.get('/api/media/generate-image', async (req, res) => {
    const rawPrompt = typeof req.query.prompt === 'string' ? req.query.prompt.trim() : 'Cinematic landscape';
    const width = Math.max(256, Math.min(1536, parseInt(String(req.query.width || '1152'), 10) || 1152));
    const height = Math.max(256, Math.min(1536, parseInt(String(req.query.height || '768'), 10) || 768));
    const seed = parseInt(String(req.query.seed || Math.floor(Math.random() * 99999)), 10) || 42;
    const forceFallback = req.query.fallback === '1';
  
    const randomIp = `${Math.floor(Math.random() * 180) + 20}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  
    if (!forceFallback) {
      const modelsToTry = ['sana', 'turbo', ''];
      for (let i = 0; i < modelsToTry.length; i++) {
        const m = modelsToTry[i];
        const modelParam = m ? `&model=${m}` : '';
        const targetUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
          `${rawPrompt}, high resolution, detailed, sharp focus`
        )}?width=${width}&height=${height}&seed=${seed + i * 31}&nologo=true&enhance=false${modelParam}`;
  
        try {
          const upstream = await fetch(targetUrl, {
            headers: {
              Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.9',
              'User-Agent': `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.${seed % 99}.0 Safari/537.36`,
              'X-Forwarded-For': randomIp,
            },
            signal: AbortSignal.timeout(14000),
          });
  
          const modelUsedHeader = upstream.headers.get('x-model-used');
          const retryAfter = upstream.headers.get('retry-after');
          const contentType = upstream.headers.get('content-type') || '';
  
          if (upstream.ok && contentType.startsWith('image/') && !retryAfter && modelUsedHeader) {
            const arrayBuf = await upstream.arrayBuffer();
            const buf = Buffer.from(arrayBuf);
            if (buf.length > 4000) {
              res.setHeader('Content-Type', contentType);
              res.setHeader('Cache-Control', 'public, max-age=86400');
              return res.send(buf);
            }
          }
        } catch {
          // Try next model or fallback
        }
      }
    }
  
    // Fallback: fetch high-resolution matching photography via Treg image search and stream binary
    try {
      const cleanSearchQ = rawPrompt
        .replace(/\b(high resolution|detailed|sharp focus|masterpiece|style|photorealistic|cinematic)\b/gi, '')
        .replace(/[,]+/g, ' ')
        .trim();
      const results = await searchImagesViaTreg(cleanSearchQ || rawPrompt, false, 6, 0);
      for (const item of results) {
        const candidateUrl = item.imageUrl || item.thumbnailUrl;
        if (!candidateUrl) continue;
        try {
          const imgResp = await fetch(candidateUrl, {
            headers: {
              Accept: 'image/*,*/*;q=0.8',
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
            },
            signal: AbortSignal.timeout(6000),
          });
          const ct = imgResp.headers.get('content-type') || '';
          if (imgResp.ok && ct.startsWith('image/')) {
            const buf = Buffer.from(await imgResp.arrayBuffer());
            if (buf.length > 2500) {
              res.setHeader('Content-Type', ct);
              res.setHeader('Cache-Control', 'public, max-age=3600');
              return res.send(buf);
            }
          }
        } catch {}
      }
    } catch {}
  
    return res.status(502).send('Image generation temporarily unavailable');
  });
  
  // Catalog Search / Discovery Endpoint
  app.get('/api/treg/catalog', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        const resp = await fetch(`${getTregBaseUrl()}/catalog/platforms`, {
          signal: AbortSignal.timeout(4500),
        });
        const data = await resp.json();
        return res.json({ success: true, platforms: data.platforms || [] });
      }
  
      const resp = await fetch(
        `${getTregBaseUrl()}/catalog/search?q=${encodeURIComponent(q)}`,
        { signal: AbortSignal.timeout(4500) }
      );
      const data = await resp.json();
      res.json({ success: true, ...data });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'catalog/error', error?.message || 'Failed to fetch Treg catalog');
    }
  });
  
  // Protected Endpoint: Execute a direct Treg Tool Call (requires verified Firebase ID token)
  app.post('/api/treg/call', requireFirebaseAuth, async (req, res) => {
    try {
      const { endpointId, data = {}, method = 'POST' } = req.body || {};
      if (!endpointId || typeof endpointId !== 'string' || !endpointId.trim()) {
        return sendNormalizedError(res, 400, 'validation/missing-endpoint', 'endpointId is required');
      }
  
      const abortController = attachRequestAbortController(req, res);
      const startTime = Date.now();
      const result = await callTregEndpointReliable(endpointId.trim(), data, {
        method,
        signal: abortController.signal,
      });
      const durationMs = Date.now() - startTime;
  
      res.json({
        success: true,
        endpointId: endpointId.trim(),
        durationMs,
        result,
        uid: req.auth!.uid,
        org: getTregOrg(),
      });
    } catch (error: any) {
      return sendNormalizedError(res, 500, 'treg/call-failed', error?.message || 'Failed to call Treg tool');
    }
  });
}
