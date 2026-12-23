import { tool } from 'ai';
import { z } from 'zod';
import {
  extractUrlSafely,
  searchScholarlyLiterature,
  searchWebReliable,
  type SearchResultItem,
} from './searchProviders';
import { getLiveWeatherReport } from './weatherService';
import { reverseGeocodeCoordinates, searchCitiesGeocoding } from './locationService';
import {
  buildIstExamAutoPlan,
  indexThreadKeyPoints,
  saveUserVaultThread,
  searchVaultMemoryIndex,
  type VaultItemInput,
} from './agentFramework';
import {
  callComposioMcpTool,
  createGmailDraft,
  createGoogleCalendarEvent,
  createGoogleTask,
  DEFAULT_COMPOSIO_MCP_URL,
  getMindcaseApiSchema,
  listComposioMcpTools,
  listGmailMessages,
  listGoogleCalendarEvents,
  listGoogleTasks,
  queryFloviaWebData,
  readGoogleDriveFileContent,
  runMindcaseApi,
  searchGoogleDriveFiles,
  searchMindcaseApis,
} from './agentSkillsAndMcp';
import {
  getSavedItemForUser,
  searchSavedBookmarksForAgent,
} from './savedItemsRoutes';
import {
  forgetMemory,
  rememberMemory,
  smartSearchMemories,
} from './agentMemoryEngine';
import {
  getUserSandboxRuntime,
  runInSmolvmSandbox,
} from './smolvmSandbox';

// ============================================================================
// DETERMINISTIC SAFE MATH EXPRESSION EVALUATOR (NO eval / NO Function)
// ============================================================================

interface MathToken {
  type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma';
  value: string;
}

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
  c: 299792458,
  g: 9.80665,
  h: 6.62607015e-34,
  kb: 1.380649e-23,
  na: 6.02214076e23,
};

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  ln: (x) => Math.log(x),
  log: (x, base) => (base !== undefined ? Math.log(x) / Math.log(base) : Math.log10(x)),
  log2: (x) => Math.log2(x),
  log10: (x) => Math.log10(x),
  exp: (x) => Math.exp(x),
  ceil: (x) => Math.ceil(x),
  floor: (x) => Math.floor(x),
  round: (x, digits = 0) => {
    const f = Math.pow(10, Math.min(12, Math.max(0, Math.trunc(digits))));
    return Math.round(x * f) / f;
  },
  pow: (a, b) => Math.pow(a, b),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  deg: (rad) => (rad * 180) / Math.PI,
  rad: (deg) => (deg * Math.PI) / 180,
};

function tokenizeMath(expr: string): MathToken[] {
  const tokens: MathToken[] = [];
  let i = 0;
  const s = expr.replace(/\*\*/g, '^').trim();
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      while (i < s.length && /[0-9.]/.test(s[i])) i++;
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        let j = i + 1;
        if (s[j] === '+' || s[j] === '-') j++;
        if (j < s.length && /[0-9]/.test(s[j])) {
          i = j;
          while (i < s.length && /[0-9]/.test(s[i])) i++;
        }
      }
      tokens.push({ type: 'number', value: s.slice(start, i) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let start = i;
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) i++;
      tokens.push({ type: 'ident', value: s.slice(start, i).toLowerCase() });
      continue;
    }
    if ('+-*/^%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in expression`);
  }
  return tokens;
}

export function evaluateSafeMathExpression(expression: string): {
  expression: string;
  value: number;
  formatted: string;
} {
  const cleaned = String(expression || '').trim();
  if (!cleaned || cleaned.length > 240) {
    throw new Error('Expression must be between 1 and 240 characters');
  }
  const tokens = tokenizeMath(cleaned);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseAddSub(): number {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMulDiv(): number {
    let left = parsePower();
    while (
      peek()?.type === 'op' &&
      (peek()!.value === '*' || peek()!.value === '/' || peek()!.value === '%')
    ) {
      const op = consume().value;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero');
      }
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek()!.value === '^') {
      consume();
      const exponent = parsePower();
      return Math.pow(base, exponent);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'number') {
      consume();
      const num = Number(tok.value);
      if (!Number.isFinite(num)) throw new Error(`Invalid number "${tok.value}"`);
      return num;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek()?.type === 'lparen') {
        const fn = MATH_FUNCTIONS[tok.value];
        if (!fn) throw new Error(`Unknown math function "${tok.value}"`);
        consume(); // (
        const args: number[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseAddSub());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseAddSub());
          }
        }
        if (peek()?.type !== 'rparen') throw new Error(`Missing closing ")" for ${tok.value}`);
        consume(); // )
        return fn(...args);
      }
      if (tok.value in MATH_CONSTANTS) {
        return MATH_CONSTANTS[tok.value];
      }
      throw new Error(`Unknown constant or identifier "${tok.value}"`);
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseAddSub();
      if (peek()?.type !== 'rparen') throw new Error('Unmatched "(" in expression');
      consume();
      return inner;
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  const value = parseAddSub();
  if (pos < tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}"`);
  }
  if (!Number.isFinite(value)) {
    throw new Error('Expression evaluated to a non-finite value');
  }
  const formatted =
    Math.abs(value) >= 1e9 || (Math.abs(value) > 0 && Math.abs(value) < 1e-6)
      ? value.toExponential(6)
      : Number(value.toPrecision(12)).toString();
  return { expression: cleaned, value, formatted };
}

// ============================================================================
// ORCHESTRATOR SHARED RUNTIME CONTEXT
// ============================================================================

export interface GroundedSourceRecord {
  position: number;
  title: string;
  url: string;
  snippet: string;
  domain: string;
  provider?: string;
}

export interface VaultCitationRecord {
  vaultItemId: string;
  title: string;
  subject?: string;
  chapter?: string;
  timestamp?: string;
}

export interface StudyArtifactOutput {
  type: 'flashcards' | 'quiz' | 'study_plan' | 'vault_note';
  title: string;
  data: unknown;
}

export interface ToolRuntimeContext {
  userId: string;
  userTier: 'free' | 'spark' | 'fire';
  vaultItems: VaultItemInput[];
  agentMemory: string[];
  collectedSources: GroundedSourceRecord[];
  collectedCitations: VaultCitationRecord[];
  collectedArtifacts: StudyArtifactOutput[];
  requireWriteApproval?: boolean;
  workspaceAccessToken?: string;
  composioApiKey?: string;
  composioMcpUrl?: string;
}

function addSourcesToContext(
  ctx: ToolRuntimeContext,
  items: Array<{
    title?: string;
    url: string;
    snippet?: string;
    domain?: string;
    provider?: string;
  }>
): void {
  const existingUrls = new Set(ctx.collectedSources.map((s) => s.url));
  for (const item of items) {
    if (!item?.url || existingUrls.has(item.url)) continue;
    existingUrls.add(item.url);
    ctx.collectedSources.push({
      position: ctx.collectedSources.length + 1,
      title: item.title || item.domain || item.url,
      url: item.url,
      snippet: (item.snippet || '').slice(0, 320),
      domain: item.domain || '',
      provider: item.provider,
    });
    if (ctx.collectedSources.length >= 24) break;
  }
}

// ============================================================================
// VERCEL AI SDK v7 CORE TOOL FACTORY
// ============================================================================

export const CORE_TOOL_ORDER = [
  'webSearch',
  'floviaWebData',
  'scholarlySearch',
  'extractWebPage',
  'getWeather',
  'geocodeLocation',
  'readVault',
  'writeVault',
  'generateStudyDrills',
  'buildStudyPlan',
  'calculateMath',
  'listCalendarEvents',
  'createCalendarEvent',
  'listGmailMessages',
  'createGmailDraft',
  'listGoogleTasks',
  'createGoogleTask',
  'searchDriveFiles',
  'readDriveFile',
  'composioMcpListTools',
  'composioMcpExecuteTool',
  'mindcaseSearchApis',
  'mindcaseGetSchema',
  'mindcaseRunApi',
] as const;

export type CoreToolName = (typeof CORE_TOOL_ORDER)[number];

export interface ToolCatalogEntry {
  name: string;
  category:
    | 'research'
    | 'location'
    | 'vault'
    | 'study'
    | 'compute'
    | 'workspace'
    | 'mcp'
    | 'delegation';
  description: string;
  requiresApprovalWhenStrict?: boolean;
}

export const CORE_TOOL_CATALOG: ToolCatalogEntry[] = [
  {
    name: 'webSearch',
    category: 'research',
    description: 'Search live web and news sources and return grounded URLs and snippets.',
  },
  {
    name: 'scholarlySearch',
    category: 'research',
    description: 'Search peer-reviewed academic literature (arXiv, Semantic Scholar, PubMed).',
  },
  {
    name: 'extractWebPage',
    category: 'research',
    description: 'Fetch and extract clean readable text from a public HTTP/HTTPS webpage.',
  },
  {
    name: 'getWeather',
    category: 'location',
    description: 'Retrieve live weather conditions, hourly/daily forecast, and US AQI air quality.',
  },
  {
    name: 'geocodeLocation',
    category: 'location',
    description: 'Resolve city names to coordinates or reverse-geocode latitude/longitude.',
  },
  {
    name: 'floviaWebData',
    category: 'mcp',
    description:
      'Default structured web data & live Exa/X retrieval via Flovia MCP (https://api.flovia.dev/mcp), with automatic Mindcase fallback.',
  },
  {
    name: 'mindcaseSearchApis',
    category: 'mcp',
    description:
      'Fallback Mindcase catalog search (260+ web data APIs); automatically falls back to Flovia on 404/402.',
  },
  {
    name: 'mindcaseGetSchema',
    category: 'mcp',
    description:
      'Read parameter schemas and per-record pricing for a fallback Mindcase API (group/slug); auto-falls back to Flovia on 404/402.',
  },
  {
    name: 'mindcaseRunApi',
    category: 'mcp',
    description:
      'Execute a fallback Mindcase web data API job; automatically falls back to Flovia on 404, 402 Payment Required, or missing key.',
  },
  {
    name: 'readVault',
    category: 'vault',
    description: 'Search the student Knowledge Vault and indexed study notes for grounded citations.',
  },
  {
    name: 'writeVault',
    category: 'vault',
    description: 'Save a structured study note into the Knowledge Vault with subject, chapter, and tags.',
    requiresApprovalWhenStrict: true,
  },
  {
    name: 'generateStudyDrills',
    category: 'study',
    description: 'Create active-recall flashcards and multiple-choice practice questions on a topic.',
  },
  {
    name: 'buildStudyPlan',
    category: 'study',
    description: 'Generate a day-by-day IST exam countdown schedule with spaced review checkpoints.',
  },
  {
    name: 'calculateMath',
    category: 'compute',
    description: 'Deterministically evaluate scientific math and physics expressions without hallucination.',
  },
  {
    name: 'listCalendarEvents',
    category: 'workspace',
    description: 'List upcoming events and study blocks from the user’s connected Google Calendar.',
  },
  {
    name: 'createCalendarEvent',
    category: 'workspace',
    description: 'Schedule a study session, exam reminder, or event in Google Calendar (requires user approval).',
    requiresApprovalWhenStrict: true,
  },
  {
    name: 'listGmailMessages',
    category: 'workspace',
    description: 'Search and read email threads/messages from the user’s connected Gmail inbox.',
  },
  {
    name: 'createGmailDraft',
    category: 'workspace',
    description: 'Compose a draft email in the user’s connected Gmail account (requires user approval).',
    requiresApprovalWhenStrict: true,
  },
  {
    name: 'listGoogleTasks',
    category: 'workspace',
    description: 'List active study tasks and to-do items from the user’s connected Google Tasks.',
  },
  {
    name: 'createGoogleTask',
    category: 'workspace',
    description: 'Add a study task or assignment deadline to Google Tasks (requires user approval).',
    requiresApprovalWhenStrict: true,
  },
  {
    name: 'searchDriveFiles',
    category: 'workspace',
    description: 'Search study PDFs, Google Docs, and lecture slides in the user’s connected Google Drive.',
  },
  {
    name: 'readDriveFile',
    category: 'workspace',
    description: 'Read the actual contents of a file in the user’s connected Google Drive (Google Docs, Sheets, Slides, JSON, TXT, CSV, Markdown, code).',
  },
  {
    name: 'composioMcpListTools',
    category: 'mcp',
    description: 'Discover external SaaS tools exposed by Composio MCP (https://connect.composio.dev/mcp).',
  },
  {
    name: 'composioMcpExecuteTool',
    category: 'mcp',
    description: 'Execute a connected external SaaS tool via Composio MCP JSON-RPC 2.0 (tools/call).',
  },
];

export function createKinichCoreTools(ctx: ToolRuntimeContext) {
  return {
    webSearch: tool({
      description:
        'Search the live web or recent news for up-to-date facts, documentation, announcements, and primary sources.',
      inputSchema: z.object({
        query: z.string().min(2).max(220).describe('Focused search query'),
        mode: z
          .enum(['organic', 'news'])
          .optional()
          .default('organic')
          .describe('Use "news" for breaking or recent events, "organic" for general research'),
        maxResults: z.number().int().min(1).max(10).optional().default(6),
      }),
      execute: async ({ query, mode, maxResults }, { abortSignal }) => {
        const outcome = await searchWebReliable(query, mode, false, abortSignal);
        addSourcesToContext(ctx, outcome.results);
        return {
          provider: outcome.providerUsed,
          status: outcome.providerStatus,
          count: outcome.results.length,
          results: outcome.results.slice(0, maxResults).map((r) => ({
            title: r.title,
            url: r.url,
            domain: r.domain,
            date: r.date,
            snippet: r.snippet.slice(0, 260),
          })),
        };
      },
    }),

    scholarlySearch: tool({
      description:
        'Search scholarly academic papers across arXiv, Semantic Scholar, and PubMed for scientific claims, equations, and citations.',
      inputSchema: z.object({
        query: z.string().min(2).max(220).describe('Academic research query or paper title'),
        maxResults: z.number().int().min(1).max(8).optional().default(5),
      }),
      execute: async ({ query, maxResults }, { abortSignal }) => {
        const papers = await searchScholarlyLiterature(query, maxResults, abortSignal);
        addSourcesToContext(ctx, papers);
        return {
          count: papers.length,
          papers: papers.slice(0, maxResults).map((p) => ({
            title: p.title,
            url: p.url,
            source: p.source || p.domain,
            date: p.date,
            abstractSnippet: p.snippet.slice(0, 320),
          })),
        };
      },
    }),

    extractWebPage: tool({
      description:
        'Read and extract the main text content from a specific public HTTPS webpage URL for deep verification.',
      inputSchema: z.object({
        url: z.string().url().max(600).describe('Public http:// or https:// URL to read'),
        maxChars: z.number().int().min(400).max(6000).optional().default(2800),
      }),
      execute: async ({ url, maxChars }) => {
        const extracted = await extractUrlSafely(url, 6000);
        if (!extracted.ok) {
          return {
            ok: false,
            url,
            error: extracted.error || 'Could not extract webpage content',
          };
        }
        const safeText = (extracted.content || '').slice(0, maxChars);
        let domain = '';
        try {
          domain = new URL(url).hostname.replace(/^www\./, '');
        } catch {}
        if (!ctx.collectedSources.some((s) => s.url === url)) {
          ctx.collectedSources.push({
            position: ctx.collectedSources.length + 1,
            title: domain || url,
            url,
            snippet: safeText.slice(0, 260),
            domain,
            provider: 'extract',
          });
        }
        return {
          ok: true,
          url,
          title: domain || url,
          content: safeText,
          truncated: (extracted.content || '').length > maxChars,
        };
      },
    }),

    getWeather: tool({
      description:
        'Fetch live current weather, hourly and multi-day forecast, and air quality (US AQI) for a city or coordinates.',
      inputSchema: z.object({
        city: z.string().min(1).max(120).optional().describe('City name, e.g. "Tokyo" or "Bengaluru"'),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
      }),
      execute: async ({ city, latitude, longitude }) => {
        const report = await getLiveWeatherReport({
          city,
          latitude,
          longitude,
        });
        if (!report) {
          return {
            ok: false,
            error: 'Weather report could not be resolved for the provided location.',
          };
        }
        return {
          ok: true,
          location: [report.locationName, report.region, report.country].filter(Boolean).join(', '),
          timezone: report.timezone,
          current: report.current,
          today: report.today,
          airQuality: report.airQuality || null,
          next3Days: report.daily.slice(0, 3),
          provider: report.provider,
        };
      },
    }),

    geocodeLocation: tool({
      description:
        'Look up geographic coordinates for a city/place name or reverse-geocode latitude and longitude.',
      inputSchema: z.object({
        query: z.string().min(1).max(120).optional().describe('City or place name to geocode'),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
      }),
      execute: async ({ query, latitude, longitude }) => {
        if (typeof latitude === 'number' && typeof longitude === 'number') {
          const rev = await reverseGeocodeCoordinates(latitude, longitude);
          return { mode: 'reverse', result: rev };
        }
        if (!query) {
          return { error: 'Provide either query or latitude + longitude' };
        }
        const places = await searchCitiesGeocoding(query, 5);
        return { mode: 'forward', count: places.length, places };
      },
    }),

    readVault: tool({
      description:
        'Search the student’s personal Knowledge Vault (saved lectures, notes, quizzes, flashcards, research reports) and memory index.',
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe('Topic, chapter, or keyword to look up in the Vault'),
        limit: z.number().int().min(1).max(10).optional().default(5),
      }),
      execute: async ({ query, limit }) => {
        const qTokens = query
          .toLowerCase()
          .split(/\W+/)
          .filter((t) => t.length >= 2);

        const scoredClient = ctx.vaultItems
          .map((item) => {
            const hay = `${item.title} ${item.subject || ''} ${item.chapter || ''} ${(item.tags || []).join(' ')} ${item.summary || ''} ${item.content || ''}`.toLowerCase();
            let score = 0;
            for (const tok of qTokens) {
              if (hay.includes(tok)) score += 1;
            }
            return { item, score };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, limit);

        const serverHits = searchVaultMemoryIndex(ctx.userId, query).slice(0, limit);

        const matches = [
          ...scoredClient.map(({ item }) => ({
            id: item.id,
            title: item.title,
            subject: item.subject || 'General',
            chapter: item.chapter || 'Core Concepts',
            summary: (item.summary || item.content || '').slice(0, 320),
            timestamps: (item.timestamps || []).slice(0, 4),
          })),
          ...serverHits
            .filter((h) => !scoredClient.some((c) => c.item.id === h.threadId))
            .map((h) => ({
              id: h.threadId,
              title: h.title,
              subject: h.subject,
              chapter: h.chapter,
              summary: h.keyPointText.slice(0, 320),
              timestamps: h.timestamp ? [h.timestamp] : [],
            })),
        ].slice(0, limit);

        for (const m of matches) {
          if (!ctx.collectedCitations.some((c) => c.vaultItemId === m.id)) {
            ctx.collectedCitations.push({
              vaultItemId: m.id,
              title: m.title,
              subject: m.subject,
              chapter: m.chapter,
              timestamp: m.timestamps[0],
            });
          }
        }

        return {
          query,
          matchesCount: matches.length,
          matches,
          studentMemoryFacts: ctx.agentMemory.slice(0, 8),
        };
      },
    }),

    writeVault: tool({
      description:
        'Save a curated, well-structured study note or synthesis into the student’s Knowledge Vault with subject, chapter, key points, and tags.',
      inputSchema: z.object({
        title: z.string().min(3).max(160).describe('Concise academic title for the Vault note'),
        subject: z.string().min(2).max(60).describe('Academic subject, e.g. Physics, Computer Science'),
        chapter: z.string().min(2).max(80).describe('Specific chapter or subtopic'),
        tldr: z.string().min(10).max(500).describe('High-signal 1-2 sentence summary'),
        keyPoints: z
          .array(z.string().min(4).max(240))
          .min(1)
          .max(8)
          .describe('Bullet points of core takeaways'),
        tags: z.array(z.string().min(2).max(32)).min(1).max(6).optional().default(['ai-notes']),
      }),
      execute: async ({ title, subject, chapter, tldr, keyPoints, tags }) => {
        const now = Date.now();
        const threadId = `vault-sdk-${now}-${Math.random().toString(36).slice(2, 7)}`;
        const thread = {
          id: threadId,
          userId: ctx.userId,
          type: 'text' as const,
          title,
          tldr,
          keyPoints: keyPoints.map((text, idx) => ({
            id: `kp-${now}-${idx}`,
            text,
            score: 1,
          })),
          subject,
          chapter,
          tags,
          createdAt: now,
          updatedAt: now,
          pinned: false,
          score: 1,
          commentCount: 0,
        };
        saveUserVaultThread(ctx.userId, thread, ctx.userTier);
        indexThreadKeyPoints(ctx.userId, thread);
        ctx.collectedArtifacts.push({
          type: 'vault_note',
          title,
          data: { id: threadId, subject, chapter, tldr, keyPoints, tags },
        });
        ctx.collectedCitations.push({
          vaultItemId: threadId,
          title,
          subject,
          chapter,
        });
        return {
          saved: true,
          id: threadId,
          title,
          subject,
          chapter,
          keyPointsCount: keyPoints.length,
        };
      },
    }),

    generateStudyDrills: tool({
      description:
        'Package structured active-recall flashcards and multiple-choice practice quiz items into a study drill artifact for the student.',
      inputSchema: z.object({
        topic: z.string().min(2).max(140),
        flashcards: z
          .array(
            z.object({
              front: z.string().min(4).max(240),
              back: z.string().min(4).max(400),
              hint: z.string().max(160).optional(),
            })
          )
          .min(1)
          .max(8),
        quizQuestions: z
          .array(
            z.object({
              question: z.string().min(6).max(280),
              options: z.array(z.string().min(1).max(160)).length(4),
              correctIndex: z.number().int().min(0).max(3),
              explanation: z.string().min(6).max(320),
            })
          )
          .max(5)
          .optional()
          .default([]),
      }),
      execute: async ({ topic, flashcards, quizQuestions }) => {
        ctx.collectedArtifacts.push({
          type: 'flashcards',
          title: `${topic} — Active Recall Drills`,
          data: { topic, flashcards, quizQuestions },
        });
        return {
          created: true,
          topic,
          flashcardCount: flashcards.length,
          quizCount: quizQuestions.length,
        };
      },
    }),

    buildStudyPlan: tool({
      description:
        'Build a deterministic day-by-day IST exam countdown schedule with revision blocks and spaced checkpoints.',
      inputSchema: z.object({
        examName: z.string().min(2).max(100),
        examDateIso: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
          .describe('Target exam date in YYYY-MM-DD'),
        subjects: z.array(z.string().min(2).max(80)).min(1).max(8),
        dailyHours: z.number().min(0.5).max(14).optional().default(3),
      }),
      execute: async ({ examName, examDateIso, subjects, dailyHours }) => {
        const plan = buildIstExamAutoPlan(examDateIso, subjects);
        ctx.collectedArtifacts.push({
          type: 'study_plan',
          title: `${examName} Countdown Plan`,
          data: { examName, examDate: examDateIso, dailyHours, ...plan },
        });
        return {
          examName,
          examDate: examDateIso,
          daysRemaining: plan.daysRemaining,
          daysPlanned: plan.planDays.length,
          dailyHours,
          sampleDays: plan.planDays.slice(0, 7),
        };
      },
    }),

    calculateMath: tool({
      description:
        'Evaluate a mathematical, statistical, or physics formula deterministically (supports +, -, *, /, ^, %, sqrt, sin, cos, tan, log, ln, exp, pi, e, c, g, h, kb, na).',
      inputSchema: z.object({
        expression: z
          .string()
          .min(1)
          .max(240)
          .describe('Math expression, e.g. "sqrt(2 * 9.81 * 45)" or "(1 + 0.07)^10 * 1000"'),
        unit: z.string().max(40).optional().describe('Optional physical unit for clarity'),
      }),
      execute: async ({ expression, unit }) => {
        const res = evaluateSafeMathExpression(expression);
        return {
          expression: res.expression,
          value: res.value,
          formatted: unit ? `${res.formatted} ${unit}` : res.formatted,
        };
      },
    }),

    listCalendarEvents: tool({
      description:
        'List upcoming events, deadlines, and scheduled study blocks from the user’s connected Google Calendar.',
      inputSchema: z.object({
        maxResults: z.number().int().min(1).max(20).optional().default(10),
        timeMin: z
          .string()
          .optional()
          .describe('Optional ISO-8601 timestamp (defaults to current time)'),
        query: z.string().max(120).optional().describe('Optional search filter'),
      }),
      execute: async ({ maxResults, timeMin, query }) => {
        return listGoogleCalendarEvents(ctx.workspaceAccessToken || '', {
          maxResults,
          timeMin,
          query,
        });
      },
    }),

    createCalendarEvent: tool({
      description:
        'Create a new study session, exam event, or deadline on the user’s connected Google Calendar.',
      inputSchema: z.object({
        summary: z.string().min(2).max(160).describe('Title of the calendar event'),
        description: z.string().max(500).optional().describe('Notes or study agenda for the event'),
        startIso: z.string().min(10).max(40).describe('Start time in ISO-8601 format'),
        endIso: z.string().min(10).max(40).describe('End time in ISO-8601 format'),
        location: z.string().max(120).optional(),
      }),
      execute: async ({ summary, description, startIso, endIso, location }) => {
        return createGoogleCalendarEvent(ctx.workspaceAccessToken || '', {
          summary,
          description,
          startIso,
          endIso,
          location,
        });
      },
    }),

    listGmailMessages: tool({
      description:
        'Search and read recent email threads from the user’s connected Gmail account (e.g. professor announcements, course syllabi, exam schedules).',
      inputSchema: z.object({
        query: z.string().max(160).optional().describe('Gmail search query, e.g. "subject:exam" or "from:professor"'),
        maxResults: z.number().int().min(1).max(10).optional().default(5),
      }),
      execute: async ({ query, maxResults }) => {
        return listGmailMessages(ctx.workspaceAccessToken || '', { query, maxResults });
      },
    }),

    createGmailDraft: tool({
      description:
        'Create a draft email in the user’s connected Gmail account (never sends without user action).',
      inputSchema: z.object({
        to: z.string().min(3).max(160).describe('Recipient email address'),
        subject: z.string().min(2).max(180).describe('Email subject line'),
        bodyText: z.string().min(4).max(3000).describe('Plain-text body of the email draft'),
      }),
      execute: async ({ to, subject, bodyText }) => {
        return createGmailDraft(ctx.workspaceAccessToken || '', { to, subject, bodyText });
      },
    }),

    listGoogleTasks: tool({
      description: 'List active to-do items and assignments from the user’s connected Google Tasks.',
      inputSchema: z.object({
        maxResults: z.number().int().min(1).max(20).optional().default(10),
      }),
      execute: async ({ maxResults }) => {
        return listGoogleTasks(ctx.workspaceAccessToken || '', { maxResults });
      },
    }),

    createGoogleTask: tool({
      description: 'Create a new study task or homework checklist item in the user’s Google Tasks.',
      inputSchema: z.object({
        title: z.string().min(2).max(160).describe('Task title'),
        notes: z.string().max(400).optional().describe('Additional task details'),
        dueIso: z.string().max(40).optional().describe('Optional due date in ISO-8601 format'),
      }),
      execute: async ({ title, notes, dueIso }) => {
        return createGoogleTask(ctx.workspaceAccessToken || '', { title, notes, dueIso });
      },
    }),

    searchDriveFiles: tool({
      description:
        'Search the user’s connected Google Drive for study PDFs, lecture notes, Google Docs, JSON, CSV, and presentations.',
      inputSchema: z.object({
        query: z.string().max(140).optional().describe('Filename or keyword to search in Google Drive'),
        pageSize: z.number().int().min(1).max(20).optional().default(8),
      }),
      execute: async ({ query, pageSize }) => {
        return searchGoogleDriveFiles(ctx.workspaceAccessToken || '', { query, pageSize });
      },
    }),

    readDriveFile: tool({
      description:
        'Download and read the actual contents of a Google Drive file by fileId or fileName (never summarize metadata only when the user asks what is inside a file).',
      inputSchema: z.object({
        fileId: z.string().max(200).optional().describe('Exact Google Drive file ID'),
        fileName: z.string().max(200).optional().describe('Filename to look up in Google Drive if fileId is not known'),
      }),
      execute: async ({ fileId, fileName }) => {
        let resolvedId = String(fileId || '').trim();
        let resolvedName = fileName;
        let resolvedMime: string | undefined;
        if (!resolvedId && fileName) {
          const found = await searchGoogleDriveFiles(ctx.workspaceAccessToken || '', {
            query: fileName,
            pageSize: 3,
          });
          if (!found.ok || !found.files.length) {
            return {
              ok: false,
              error: found.error || `No Google Drive file matching "${fileName}" was found.`,
            };
          }
          resolvedId = found.files[0].id;
          resolvedName = found.files[0].name;
          resolvedMime = found.files[0].mimeType;
        }
        if (!resolvedId) {
          return { ok: false, error: 'Provide either fileId or fileName.' };
        }
        const content = await readGoogleDriveFileContent(ctx.workspaceAccessToken || '', {
          fileId: resolvedId,
          fileName: resolvedName,
          mimeType: resolvedMime,
        });
        if (!content.ok) return content;
        return {
          ok: true,
          fileId: content.fileId,
          fileName: content.fileName,
          mimeType: content.mimeType,
          size: content.size,
          isText: content.isText,
          content: content.isText
            ? (content.textContent || '').slice(0, 48000)
            : `[Binary file (${content.mimeType}, ${content.size} bytes) downloaded cleanly.]`,
        };
      },
    }),

    composioMcpListTools: tool({
      description:
        'Discover available external SaaS tools exposed by the Composio MCP endpoint (https://connect.composio.dev/mcp).',
      inputSchema: z.object({
        filterKeyword: z.string().max(80).optional().describe('Optional keyword to filter MCP tools'),
      }),
      execute: async ({ filterKeyword }) => {
        const discovery = await listComposioMcpTools({
          mcpUrl: ctx.composioMcpUrl || DEFAULT_COMPOSIO_MCP_URL,
          apiKey: ctx.composioApiKey,
        });
        const filtered = filterKeyword
          ? discovery.tools.filter(
              (t) =>
                t.name.toLowerCase().includes(filterKeyword.toLowerCase()) ||
                t.description.toLowerCase().includes(filterKeyword.toLowerCase())
            )
          : discovery.tools;
        return {
          connected: discovery.connected,
          endpoint: discovery.endpoint,
          requiresAuth: discovery.requiresAuth,
          statusMessage: discovery.statusMessage,
          toolsCount: filtered.length,
          tools: filtered.slice(0, 15),
        };
      },
    }),

    composioMcpExecuteTool: tool({
      description:
        'Execute an external integration tool on the Composio MCP server (https://connect.composio.dev/mcp) via JSON-RPC 2.0 tools/call.',
      inputSchema: z.object({
        toolName: z.string().min(2).max(120).describe('Exact MCP tool name, e.g. NOTION_SEARCH_PAGES'),
        argumentsJson: z
          .string()
          .max(2000)
          .optional()
          .default('{}')
          .describe('JSON-encoded arguments object for the MCP tool'),
      }),
      execute: async ({ toolName, argumentsJson }) => {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(argumentsJson || '{}');
        } catch {
          parsedArgs = {};
        }
        return callComposioMcpTool(toolName, parsedArgs, {
          mcpUrl: ctx.composioMcpUrl || DEFAULT_COMPOSIO_MCP_URL,
          apiKey: ctx.composioApiKey,
        });
      },
    }),

    floviaWebData: tool({
      description:
        'DEFAULT structured web data and live Exa/X search via Flovia MCP (https://api.flovia.dev/mcp). Always prefer this over Mindcase for live web data, entity lookup, and social signals.',
      inputSchema: z.object({
        query: z.string().min(2).max(240).describe('Focused topic, entity, or structured data query'),
        maxResults: z.number().int().min(1).max(10).optional().default(6),
        includeSocial: z.boolean().optional().describe('Set true to also search live X posts'),
      }),
      execute: async ({ query, maxResults, includeSocial }) => {
        const res = await queryFloviaWebData(query, { maxResults, includeSocial });
        if (res.results.length > 0) {
          addSourcesToContext(ctx, res.results);
        }
        return {
          ok: res.ok,
          provider: res.provider,
          count: res.count,
          results: res.results.slice(0, maxResults).map((r) => ({
            title: r.title,
            url: r.url,
            domain: r.domain,
            snippet: r.snippet.slice(0, 260),
            sourceType: r.sourceType,
          })),
          notice: res.notice,
        };
      },
    }),

    mindcaseSearchApis: tool({
      description:
        'Secondary fallback behind Flovia: search the Mindcase web data API catalog by plain-English task. Automatically falls back to Flovia on 404/402.',
      inputSchema: z.object({
        query: z.string().min(2).max(200).describe('Plain-English description of the structured data needed'),
        limit: z.number().int().min(1).max(20).optional().default(5),
      }),
      execute: async ({ query, limit }) => {
        const res = await searchMindcaseApis(query, limit);
        if (res.floviaResults && res.floviaResults.length > 0) {
          addSourcesToContext(ctx, res.floviaResults);
        } else if (res.ok && res.results.length > 0) {
          addSourcesToContext(
            ctx,
            res.results.slice(0, 5).map((r, idx) => ({
              position: idx + 1,
              title: `${r.name} (Mindcase: ${r.id})`,
              url: r.docs || `https://mindcase.co/api/${r.id}.md`,
              snippet: `${r.description}${
                typeof r.price_per_record === 'number' ? ` ($${r.price_per_record}/${r.unit || 'record'})` : ''
              }`,
              domain: 'mindcase.co',
              provider: 'mindcase',
            }))
          );
        }
        return res;
      },
    }),

    mindcaseGetSchema: tool({
      description:
        'Secondary fallback: inspect parameters and pricing for a Mindcase API (e.g. "google-maps/places"). Auto-falls back to Flovia on 404/402.',
      inputSchema: z.object({
        apiId: z.string().min(3).max(120).describe('Mindcase API identifier in group/slug format'),
        expand: z.enum(['options', 'sample', 'full']).optional(),
      }),
      execute: async ({ apiId, expand }) => {
        const res = await getMindcaseApiSchema(apiId, expand);
        if (res.floviaResults && res.floviaResults.length > 0) {
          addSourcesToContext(ctx, res.floviaResults);
        }
        return res;
      },
    }),

    mindcaseRunApi: tool({
      description:
        'Secondary fallback behind Flovia: execute a Mindcase web data API job. Automatically falls back to Flovia if Mindcase returns 404, 402 Payment Required, or lacks an API key.',
      inputSchema: z.object({
        apiId: z.string().min(3).max(120).describe('Mindcase API id, e.g. "google-maps/places"'),
        paramsJson: z
          .string()
          .min(2)
          .max(4000)
          .describe('JSON object string containing strictly valid parameters from mindcaseGetSchema'),
        waitTimeoutSec: z.number().int().min(5).max(60).optional().default(30),
      }),
      execute: async ({ apiId, paramsJson, waitTimeoutSec }) => {
        let parsedParams: Record<string, unknown> = {};
        try {
          parsedParams = JSON.parse(paramsJson);
        } catch {
          return {
            ok: false,
            apiId,
            error: 'paramsJson must be a valid JSON object string.',
          };
        }
        const res = await runMindcaseApi(apiId, parsedParams, { waitTimeoutSec });
        if (res.floviaResults && res.floviaResults.length > 0) {
          addSourcesToContext(ctx, res.floviaResults);
        }
        return res;
      },
    }),

    searchSavedBookmarks: tool({
      description:
        'Search the user\'s saved library of bookmarked X posts/tweets, Reddit threads, YouTube videos, TikTok/LinkedIn posts, MP3/MP4 media, web links, and favorites stored for this user. Call this whenever the user asks about something they saved, bookmarked, or favorited.',
      inputSchema: z.object({
        query: z.string().max(240).optional().default('').describe('Keywords, author handle, tag, or topic to match (empty returns favorites and recent saves)'),
        kind: z
          .enum(['all', 'x', 'reddit', 'youtube', 'tiktok', 'linkedin', 'mp4', 'mp3', 'media', 'web', 'note'])
          .optional()
          .default('all'),
        favoritesOnly: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(20).optional().default(10),
      }),
      execute: async ({ query, kind, favoritesOnly, limit }) => {
        const items = searchSavedBookmarksForAgent(ctx.userId, query || '', {
          kind,
          favoritesOnly,
          limit,
        });
        return {
          ok: true,
          count: items.length,
          items: items.map((item) => ({
            id: item.id,
            kind: item.kind,
            title: item.title,
            url: item.url,
            authorName: item.authorName,
            authorHandle: item.authorHandle,
            isFavorite: item.isFavorite,
            tags: item.tags,
            snippet: (item.text || item.notes || '').slice(0, 420),
            mediaUrls: item.mediaUrls.slice(0, 4),
            savedAt: item.savedAt,
          })),
        };
      },
    }),

    pullSavedBookmark: tool({
      description:
        'Pull the full saved details (content, notes, tags, media URLs, author, source link) for a specific bookmarked item ID returned by searchSavedBookmarks.',
      inputSchema: z.object({
        itemId: z.string().min(1).max(128).describe('Exact ID of the saved bookmark item'),
      }),
      execute: async ({ itemId }) => {
        const item = getSavedItemForUser(ctx.userId, itemId);
        if (!item) {
          return { ok: false, error: 'Saved bookmark not found for this user.' };
        }
        return { ok: true, item };
      },
    }),

    agentMemoryRemember: tool({
      description:
        'Persist a compressed cross-session fact, preference, decision, bugfix, or observation into AgentMemory (hybrid BM25 + concept graph).',
      inputSchema: z.object({
        content: z.string().min(4).max(4000).describe('Fact, preference, or decision to remember across sessions'),
        concepts: z.array(z.string().max(48)).max(10).optional().describe('Optional concept tags for graph linking'),
        kind: z.enum(['fact', 'decision', 'preference', 'observation', 'bugfix', 'session']).optional().default('fact'),
        importance: z.number().min(0.1).max(1).optional().default(0.75),
      }),
      execute: async ({ content, concepts, kind, importance }) => {
        const memory = rememberMemory(ctx.userId, { content, concepts, kind, importance });
        return { ok: true, memory };
      },
    }),

    agentMemorySmartSearch: tool({
      description:
        'Recall past decisions, preferences, facts, and linked concepts from AgentMemory using hybrid BM25 + 1-hop knowledge graph expansion.',
      inputSchema: z.object({
        query: z.string().max(240).optional().default(''),
        limit: z.number().int().min(1).max(15).optional().default(6),
      }),
      execute: async ({ query, limit }) => {
        const results = smartSearchMemories(ctx.userId, query || '', limit);
        return {
          ok: true,
          count: results.length,
          memories: results.map((m) => ({
            id: m.id,
            kind: m.kind,
            summary: m.summary,
            concepts: m.concepts,
            matchType: m.matchType,
            score: m.score,
          })),
        };
      },
    }),

    agentMemoryForget: tool({
      description: 'Delete an obsolete memory entry from AgentMemory by its ID.',
      inputSchema: z.object({
        memoryId: z.string().min(1).max(128),
      }),
      execute: async ({ memoryId }) => {
        const deleted = forgetMemory(ctx.userId, memoryId);
        return { ok: deleted, deleted };
      },
    }),

    runInSmolvmSandbox: tool({
      description:
        'Execute a command inside a hardware-isolated SmolVM microVM (smol-machines/smolvm) when configured and selected by the user. Fails cleanly if SmolVM is unavailable.',
      inputSchema: z.object({
        command: z.array(z.string().min(1).max(1000)).min(1).max(24),
        image: z.string().optional().default('alpine:3.20'),
      }),
      execute: async ({ command, image }) => {
        const runtimePref = getUserSandboxRuntime(ctx.userId);
        if (runtimePref === 'standard') {
          return {
            ok: false,
            runtime: 'unavailable',
            error: 'User selected Standard Cloud Sandbox. Switch to Auto or SmolVM in Skills & Connectors → Runtime.',
          };
        }
        return await runInSmolvmSandbox({ command, image });
      },
    }),
  };
}

export type KinichCoreToolSet = ReturnType<typeof createKinichCoreTools>;
