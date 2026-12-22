import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Router, type Request, type Response } from 'express';

export type AgentMemoryKind = 'fact' | 'decision' | 'preference' | 'observation' | 'bugfix' | 'session';

export interface AgentMemoryRecord {
  id: string;
  userId: string;
  content: string;
  summary: string;
  concepts: string[];
  kind: AgentMemoryKind;
  sourceSession: string;
  importance: number;
  tokensEst: number;
  accessCount: number;
  createdAt: string;
  updatedAt: string;
  score?: number;
  matchType?: 'bm25' | 'graph' | 'recent' | 'external';
}

export interface AgentMemoryStatus {
  ok: true;
  engine: 'agentmemory-embedded-sqlite';
  repository: 'https://github.com/rohitg00/agentmemory';
  externalDaemon: {
    configured: boolean;
    url?: string;
    reachable: boolean;
  };
  stats: {
    memories: number;
    concepts: number;
    sessions: number;
    savedTokensEstimate: number;
  };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'been', 'will', 'would', 'could',
  'should', 'what', 'when', 'where', 'which', 'about', 'into', 'than', 'then', 'them', 'they',
  'your', 'you', 'our', 'are', 'was', 'were', 'not', 'but', 'can', 'has', 'had', 'just', 'like',
  'also', 'more', 'some', 'very', 'here', 'there', 'only', 'make', 'made', 'using', 'used',
]);

let dbInstance: DatabaseSync | null = null;
let dbPathOverride: string | null = null;

function resolveDbPath(): string {
  if (dbPathOverride) return dbPathOverride;
  const envPath = process.env.AGENTMEMORY_DB_PATH?.trim();
  if (envPath) return path.resolve(envPath);
  return path.resolve(process.cwd(), 'data', 'agentmemory.sqlite');
}

export function setAgentMemoryDbPathForTests(filePath: string | null): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {}
    dbInstance = null;
  }
  dbPathOverride = filePath;
}

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const target = resolveDbPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS am_memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      content TEXT NOT NULL,
      summary TEXT NOT NULL,
      concepts_json TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'observation',
      source_session TEXT NOT NULL DEFAULT 'chat',
      importance REAL NOT NULL DEFAULT 0.6,
      tokens_est INTEGER NOT NULL DEFAULT 0,
      access_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_am_memories_user ON am_memories(user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS am_concepts (
      user_id TEXT NOT NULL,
      concept TEXT NOT NULL,
      memory_id TEXT NOT NULL,
      PRIMARY KEY (user_id, concept, memory_id)
    );
    CREATE INDEX IF NOT EXISTS idx_am_concepts_lookup ON am_concepts(user_id, concept);

    CREATE TABLE IF NOT EXISTS am_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      turn_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_am_sessions_user ON am_sessions(user_id, updated_at DESC);
  `);
  dbInstance = db;
  return db;
}

function tokenize(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function extractConcepts(text: string, explicitConcepts?: string[]): string[] {
  const out = new Set<string>();
  if (Array.isArray(explicitConcepts)) {
    for (const c of explicitConcepts) {
      const clean = String(c || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-_./+ ]+/g, '')
        .replace(/\s+/g, '-')
        .slice(0, 48);
      if (clean.length >= 2) out.add(clean);
    }
  }
  const tokens = tokenize(text);
  const freq = new Map<string, number>();
  for (const t of tokens) {
    if (t.length >= 3) freq.set(t, (freq.get(t) || 0) + 1);
  }
  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 6);
  for (const [term] of ranked) {
    out.add(term.slice(0, 48));
  }
  return Array.from(out).slice(0, 10);
}

export function compressMemoryText(raw: string, maxLen = 240): string {
  const cleaned = String(raw || '')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  let acc = '';
  for (const s of sentences) {
    if (!acc) acc = s;
    else if (acc.length + 1 + s.length <= maxLen) acc += ` ${s}`;
    else break;
  }
  if (acc.length > maxLen) return `${acc.slice(0, maxLen - 1).trimEnd()}…`;
  return acc || `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

function rowToRecord(row: any): AgentMemoryRecord {
  let concepts: string[] = [];
  try {
    const parsed = JSON.parse(String(row.concepts_json || '[]'));
    if (Array.isArray(parsed)) concepts = parsed.map((c) => String(c));
  } catch {}
  return {
    id: String(row.id),
    userId: String(row.user_id),
    content: String(row.content),
    summary: String(row.summary),
    concepts,
    kind: (['fact', 'decision', 'preference', 'observation', 'bugfix', 'session'].includes(String(row.kind))
      ? String(row.kind)
      : 'observation') as AgentMemoryKind,
    sourceSession: String(row.source_session || 'chat'),
    importance: Number(row.importance ?? 0.6),
    tokensEst: Number(row.tokens_est ?? estimateTokens(String(row.summary))),
    accessCount: Number(row.access_count ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function getExternalAgentMemoryConfig(): { url: string; secret: string } | null {
  const rawUrl = (process.env.AGENTMEMORY_URL || '').trim().replace(/\/+$/, '');
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return { url: parsed.origin, secret: (process.env.AGENTMEMORY_SECRET || '').trim() };
  } catch {
    return null;
  }
}

async function callExternalAgentMemory(
  pathname: string,
  method: 'GET' | 'POST',
  body?: unknown
): Promise<any | null> {
  const cfg = getExternalAgentMemoryConfig();
  if (!cfg) return null;
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    if (cfg.secret) headers.Authorization = `Bearer ${cfg.secret}`;
    const res = await fetch(`${cfg.url}${pathname}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

export function rememberMemory(
  userId: string,
  input: {
    content: string;
    concepts?: string[];
    kind?: AgentMemoryKind;
    sourceSession?: string;
    importance?: number;
  }
): AgentMemoryRecord {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) throw new Error('userId is required');
  const content = String(input.content || '').trim().slice(0, 4000);
  if (!content) throw new Error('content is required');
  const summary = compressMemoryText(content, 240);
  const concepts = extractConcepts(content, input.concepts);
  const kind: AgentMemoryKind =
    input.kind && ['fact', 'decision', 'preference', 'observation', 'bugfix', 'session'].includes(input.kind)
      ? input.kind
      : 'observation';
  const sourceSession = String(input.sourceSession || 'chat').slice(0, 120);
  const importance = Math.min(1, Math.max(0.1, Number(input.importance ?? 0.65)));
  const tokensEst = estimateTokens(summary);
  const now = new Date().toISOString();
  const id = `mem_${crypto.createHash('sha256').update(`${cleanUser}:${summary.toLowerCase()}`).digest('hex').slice(0, 16)}`;

  const db = getDb();
  const existing = db
    .prepare('SELECT id, access_count, created_at FROM am_memories WHERE id = ? AND user_id = ?')
    .get(id, cleanUser) as any;

  if (existing) {
    db.prepare(`
      UPDATE am_memories
      SET content = ?, summary = ?, concepts_json = ?, kind = ?, source_session = ?, importance = ?, tokens_est = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(content, summary, JSON.stringify(concepts), kind, sourceSession, importance, tokensEst, now, id, cleanUser);
  } else {
    db.prepare(`
      INSERT INTO am_memories (id, user_id, content, summary, concepts_json, kind, source_session, importance, tokens_est, access_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(id, cleanUser, content, summary, JSON.stringify(concepts), kind, sourceSession, importance, tokensEst, now, now);
  }

  db.prepare('DELETE FROM am_concepts WHERE user_id = ? AND memory_id = ?').run(cleanUser, id);
  const insertConcept = db.prepare(
    'INSERT OR IGNORE INTO am_concepts (user_id, concept, memory_id) VALUES (?, ?, ?)'
  );
  for (const concept of concepts) {
    insertConcept.run(cleanUser, concept, id);
  }

  // Opportunistic fire-and-forget mirror to standalone agentmemory daemon when configured
  void callExternalAgentMemory('/agentmemory/remember', 'POST', {
    content: summary,
    concepts,
  });

  return {
    id,
    userId: cleanUser,
    content,
    summary,
    concepts,
    kind,
    sourceSession,
    importance,
    tokensEst,
    accessCount: existing ? Number(existing.access_count || 0) : 0,
    createdAt: existing ? String(existing.created_at) : now,
    updatedAt: now,
  };
}

export function recordMemorySession(userId: string, sessionId: string, title: string, summary: string): void {
  const cleanUser = String(userId || '').trim();
  const cleanSid = String(sessionId || '').trim().slice(0, 120);
  if (!cleanUser || !cleanSid) return;
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id, turn_count FROM am_sessions WHERE id = ? AND user_id = ?').get(cleanSid, cleanUser) as any;
  if (existing) {
    db.prepare('UPDATE am_sessions SET title = ?, summary = ?, turn_count = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      String(title || 'Chat session').slice(0, 160),
      compressMemoryText(summary, 280),
      Number(existing.turn_count || 1) + 1,
      now,
      cleanSid,
      cleanUser
    );
  } else {
    db.prepare('INSERT INTO am_sessions (id, user_id, title, summary, turn_count, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(
      cleanSid,
      cleanUser,
      String(title || 'Chat session').slice(0, 160),
      compressMemoryText(summary, 280),
      now,
      now
    );
  }
}

export function listMemoriesForUser(userId: string, limit = 50): AgentMemoryRecord[] {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return [];
  const cap = Math.min(200, Math.max(1, Math.trunc(limit)));
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM am_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
    .all(cleanUser, cap) as any[];
  return rows.map((r) => ({ ...rowToRecord(r), matchType: 'recent' }));
}

export function smartSearchMemories(
  userId: string,
  query: string,
  limit = 6
): AgentMemoryRecord[] {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return [];
  const cap = Math.min(25, Math.max(1, Math.trunc(limit)));
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM am_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 250')
    .all(cleanUser) as any[];
  if (rows.length === 0) return [];

  const records = rows.map(rowToRecord);
  const qTerms = tokenize(query);
  if (qTerms.length === 0) {
    return records
      .sort((a, b) => b.importance - a.importance || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, cap)
      .map((r) => ({ ...r, score: r.importance, matchType: 'recent' as const }));
  }

  // BM25 scoring over summary + content + concepts
  const N = records.length;
  const docs = records.map((r) => {
    const terms = tokenize(`${r.summary} ${r.content} ${r.concepts.join(' ')}`);
    const tf = new Map<string, number>();
    for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
    return { record: r, tf, length: terms.length || 1 };
  });
  const avgdl = docs.reduce((acc, d) => acc + d.length, 0) / Math.max(1, N);
  const df = new Map<string, number>();
  for (const term of new Set(qTerms)) {
    let count = 0;
    for (const d of docs) if (d.tf.has(term)) count++;
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored = new Map<string, { record: AgentMemoryRecord; score: number; matchType: 'bm25' | 'graph' }>();

  for (const d of docs) {
    let score = 0;
    for (const term of qTerms) {
      const f = d.tf.get(term) || 0;
      if (f === 0) continue;
      const nq = df.get(term) || 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.length / Math.max(1, avgdl)))));
    }
    if (score > 0) {
      // Slight boost by importance
      scored.set(d.record.id, {
        record: d.record,
        score: score * (0.85 + d.record.importance * 0.35),
        matchType: 'bm25',
      });
    }
  }

  // 1-hop knowledge graph expansion on shared concepts from top BM25 hits
  const seedHits = Array.from(scored.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const seedConcepts = new Set<string>();
  for (const hit of seedHits) {
    for (const c of hit.record.concepts) seedConcepts.add(c);
  }
  if (seedConcepts.size > 0) {
    const stmt = db.prepare(
      'SELECT memory_id FROM am_concepts WHERE user_id = ? AND concept = ? LIMIT 12'
    );
    const byId = new Map(records.map((r) => [r.id, r]));
    for (const concept of seedConcepts) {
      const linked = stmt.all(cleanUser, concept) as any[];
      for (const link of linked) {
        const memId = String(link.memory_id);
        if (scored.has(memId)) {
          scored.get(memId)!.score += 0.25;
        } else {
          const rec = byId.get(memId);
          if (rec) {
            scored.set(memId, { record: rec, score: 0.45 * rec.importance, matchType: 'graph' });
          }
        }
      }
    }
  }

  const results = Array.from(scored.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, cap)
    .map(({ record, score, matchType }) => ({
      ...record,
      score: Number(score.toFixed(4)),
      matchType,
    }));

  if (results.length > 0) {
    const bump = db.prepare('UPDATE am_memories SET access_count = access_count + 1 WHERE id = ? AND user_id = ?');
    for (const r of results) bump.run(r.id, cleanUser);
  }

  return results;
}

export function forgetMemory(userId: string, memoryId: string): boolean {
  const cleanUser = String(userId || '').trim();
  const cleanId = String(memoryId || '').trim();
  if (!cleanUser || !cleanId) return false;
  const db = getDb();
  const res = db.prepare('DELETE FROM am_memories WHERE id = ? AND user_id = ?').run(cleanId, cleanUser);
  db.prepare('DELETE FROM am_concepts WHERE user_id = ? AND memory_id = ?').run(cleanUser, cleanId);
  return Number(res.changes || 0) > 0;
}

export function consolidateMemories(userId: string): { kept: number; removed: number } {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return { kept: 0, removed: 0 };
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM am_memories WHERE user_id = ? ORDER BY importance DESC, updated_at DESC')
    .all(cleanUser) as any[];
  const seen = new Set<string>();
  let removed = 0;
  for (const row of rows) {
    const norm = String(row.summary || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (seen.has(norm)) {
      forgetMemory(cleanUser, String(row.id));
      removed++;
    } else {
      seen.add(norm);
    }
  }
  return { kept: seen.size, removed };
}

export function autoCaptureMemoryFromUserTurn(userId: string, userText: string, sessionId = 'chat'): AgentMemoryRecord | null {
  const cleanUser = String(userId || '').trim();
  const text = String(userText || '').trim();
  if (!cleanUser || text.length < 12 || text.length > 1500) return null;

  const isExplicitRemember = /\b(remember\s+that|don'?t\s+forget|save\s+this\s+to\s+memory|keep\s+in\s+mind|note\s+that\s+i)\b/i.test(text);
  const isPreferenceOrFact = /\b(my\s+(?:favorite|preferred|goal|stack|project|name\s+is|job|exam|deadline)|i\s+(?:prefer|always\s+use|am\s+building|am\s+studying|work\s+as|live\s+in))\b/i.test(text);
  if (!isExplicitRemember && !isPreferenceOrFact) return null;

  return rememberMemory(cleanUser, {
    content: text,
    kind: isExplicitRemember ? 'fact' : 'preference',
    sourceSession: sessionId,
    importance: isExplicitRemember ? 0.92 : 0.78,
  });
}

export function formatAgentMemoryContext(memories: AgentMemoryRecord[]): string {
  if (!memories.length) return '';
  const lines = memories.map((m, idx) => {
    const tags = m.concepts.length ? ` [${m.concepts.slice(0, 4).join(', ')}]` : '';
    return `- [AM ${idx + 1} · ${m.kind}${tags}] ${m.summary}`;
  });
  return `\n\n[AGENTMEMORY PERSISTENT RECALL (Hybrid BM25 + Concept Graph)]:\nUse these compressed cross-session memories intelligently when relevant:\n${lines.join('\n')}`;
}

export async function getAgentMemoryStatus(userId: string): Promise<AgentMemoryStatus> {
  const cleanUser = String(userId || '').trim();
  const db = getDb();
  const memCount = cleanUser
    ? Number((db.prepare('SELECT COUNT(*) as c FROM am_memories WHERE user_id = ?').get(cleanUser) as any)?.c || 0)
    : 0;
  const conceptCount = cleanUser
    ? Number((db.prepare('SELECT COUNT(DISTINCT concept) as c FROM am_concepts WHERE user_id = ?').get(cleanUser) as any)?.c || 0)
    : 0;
  const sessionCount = cleanUser
    ? Number((db.prepare('SELECT COUNT(*) as c FROM am_sessions WHERE user_id = ?').get(cleanUser) as any)?.c || 0)
    : 0;
  const tokensRow = cleanUser
    ? (db.prepare('SELECT SUM(LENGTH(content)) as raw_len, SUM(LENGTH(summary)) as sum_len FROM am_memories WHERE user_id = ?').get(cleanUser) as any)
    : { raw_len: 0, sum_len: 0 };
  const rawLen = Number(tokensRow?.raw_len || 0);
  const sumLen = Number(tokensRow?.sum_len || 0);
  const savedTokensEstimate = Math.max(0, Math.round((rawLen - sumLen) / 4));

  const extCfg = getExternalAgentMemoryConfig();
  let reachable = false;
  if (extCfg) {
    const live = await callExternalAgentMemory('/agentmemory/livez', 'GET');
    reachable = live !== null;
  }

  return {
    ok: true,
    engine: 'agentmemory-embedded-sqlite',
    repository: 'https://github.com/rohitg00/agentmemory',
    externalDaemon: {
      configured: Boolean(extCfg),
      url: extCfg?.url,
      reachable,
    },
    stats: {
      memories: memCount,
      concepts: conceptCount,
      sessions: sessionCount,
      savedTokensEstimate,
    },
  };
}

function resolveUserId(req: Request): string {
  const authUid = req.auth?.uid || req.firebaseUid;
  if (authUid) return String(authUid);
  const clientId = typeof req.headers['x-zeno-client-id'] === 'string' ? req.headers['x-zeno-client-id'].trim() : '';
  return clientId ? `guest_${clientId.slice(0, 64)}` : '';
}

export function createAgentMemoryRouter(): Router {
  const router = Router();

  // Public liveness check mirroring rohitg00/agentmemory
  router.get('/agentmemory/livez', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'agentmemory', mode: 'embedded-sqlite' });
  });

  router.get('/api/agentmemory/status', async (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    const status = await getAgentMemoryStatus(userId);
    res.json(status);
  });

  router.get('/api/agentmemory/memories', (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in or provide a client session to view memories.' });
    const limit = Number(req.query.limit || 50);
    const items = listMemoriesForUser(userId, Number.isFinite(limit) ? limit : 50);
    return res.json({ ok: true, count: items.length, memories: items });
  });

  const handleRemember = (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required to save memory.' });
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ ok: false, error: 'Memory content is required.' });
    try {
      const record = rememberMemory(userId, {
        content,
        concepts: Array.isArray(req.body?.concepts) ? req.body.concepts : undefined,
        kind: req.body?.kind,
        sourceSession: req.body?.sourceSession,
        importance: req.body?.importance,
      });
      return res.status(201).json({ ok: true, memory: record });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save memory.' });
    }
  };
  router.post('/api/agentmemory/remember', handleRemember);
  router.post('/agentmemory/remember', handleRemember);

  const handleSmartSearch = (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required to search memory.' });
    const query = String(req.body?.query || '').trim();
    const limit = Number(req.body?.limit || 8);
    const results = smartSearchMemories(userId, query, Number.isFinite(limit) ? limit : 8);
    return res.json({ ok: true, query, count: results.length, results });
  };
  router.post('/api/agentmemory/smart-search', handleSmartSearch);
  router.post('/agentmemory/smart-search', handleSmartSearch);

  router.post('/api/agentmemory/consolidate', (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required.' });
    const result = consolidateMemories(userId);
    return res.json({ ok: true, ...result });
  });

  router.delete('/api/agentmemory/memories/:id', (req: Request, res: Response) => {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ ok: false, error: 'Sign in required.' });
    const deleted = forgetMemory(userId, String(req.params.id || ''));
    if (!deleted) return res.status(404).json({ ok: false, error: 'Memory not found.' });
    return res.json({ ok: true, deleted: true });
  });

  return router;
}
