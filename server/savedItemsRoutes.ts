import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { validateSafePublicHttpUrl } from './socialAndMediaRoutes';

export type SavedItemKind =
  | 'x'
  | 'reddit'
  | 'youtube'
  | 'tiktok'
  | 'linkedin'
  | 'mp4'
  | 'mp3'
  | 'web'
  | 'note';

export interface SavedLibraryItem {
  id: string;
  userId: string;
  kind: SavedItemKind;
  title: string;
  url: string;
  authorName?: string;
  authorHandle?: string;
  thumbnail?: string;
  text?: string;
  notes?: string;
  tags: string[];
  mediaUrls: string[];
  durationSec?: number;
  isFavorite: boolean;
  sourceId?: string;
  savedAt: number;
  updatedAt: number;
}

const VALID_KINDS = new Set<SavedItemKind>([
  'x',
  'reddit',
  'youtube',
  'tiktok',
  'linkedin',
  'mp4',
  'mp3',
  'web',
  'note',
]);

const DB_DIR = path.resolve(process.cwd(), 'data');
const DEFAULT_DB_PATH = path.join(DB_DIR, 'saved_items.sqlite');

let singletonDb: DatabaseSync | null = null;

function ensureDb(dbPath = process.env.SAVED_ITEMS_DB_PATH || DEFAULT_DB_PATH): DatabaseSync {
  if (singletonDb && dbPath === (process.env.SAVED_ITEMS_DB_PATH || DEFAULT_DB_PATH)) {
    return singletonDb;
  }
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS saved_items (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      author_name TEXT,
      author_handle TEXT,
      thumbnail TEXT,
      text TEXT,
      notes TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      media_urls_json TEXT NOT NULL DEFAULT '[]',
      duration_sec REAL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      source_id TEXT,
      saved_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_saved_items_user_updated ON saved_items (user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_saved_items_user_kind ON saved_items (user_id, kind);
  `);
  if (dbPath === (process.env.SAVED_ITEMS_DB_PATH || DEFAULT_DB_PATH)) {
    singletonDb = db;
  }
  return db;
}

export function detectSavedItemKind(rawUrl: string, fallback: SavedItemKind = 'web'): SavedItemKind {
  const s = String(rawUrl || '').trim();
  if (!s) return 'note';
  const parsed = validateSafePublicHttpUrl(s);
  if (!parsed) return fallback;
  const host = parsed.hostname.toLowerCase().replace(/^(www|m|mobile|old|new)\./, '');
  const p = parsed.pathname.toLowerCase();
  if (p.endsWith('.mp3') || p.endsWith('.m4a') || p.endsWith('.wav')) return 'mp3';
  if (p.endsWith('.mp4') || p.endsWith('.webm') || p.endsWith('.mov')) return 'mp4';
  if (host === 'x.com' || host === 'twitter.com' || host === 'fxtwitter.com' || host === 'vxtwitter.com') return 'x';
  if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit';
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') return 'youtube';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  return fallback;
}

export function sanitizeItemId(raw?: unknown): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (clean) return clean;
  return `item_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export function sanitizeSavedUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('note://')) return s.slice(0, 2048);
  const valid = validateSafePublicHttpUrl(s);
  return valid ? valid.toString().slice(0, 2048) : '';
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim().slice(0, maxLen);
    if (trimmed) out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeMediaUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const valid = validateSafePublicHttpUrl(entry);
    if (valid) out.push(valid.toString().slice(0, 1000));
    if (out.length >= 8) break;
  }
  return out;
}

export function normalizeSavedItemInput(userId: string, raw: Record<string, unknown>): SavedLibraryItem | null {
  const safeUserId = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeUserId) return null;

  const rawUrl = String(raw.url || '').trim();
  const requestedKind = String(raw.kind || '').toLowerCase() as SavedItemKind;
  const kind: SavedItemKind = VALID_KINDS.has(requestedKind)
    ? requestedKind
    : detectSavedItemKind(rawUrl, rawUrl ? 'web' : 'note');

  const safeUrl = kind === 'note' && !rawUrl ? 'note://local' : sanitizeSavedUrl(rawUrl);
  if (!safeUrl) return null;

  const title = String(raw.title || raw.authorName || rawUrl || 'Saved item').trim().slice(0, 300);
  const id = sanitizeItemId(raw.id);
  const now = Date.now();
  const savedAt = Number.isFinite(Number(raw.savedAt)) && Number(raw.savedAt) > 0 ? Number(raw.savedAt) : now;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : now;
  const thumb = raw.thumbnail ? sanitizeSavedUrl(raw.thumbnail).slice(0, 1000) : undefined;
  const durationNum = raw.durationSec !== undefined && Number.isFinite(Number(raw.durationSec)) && Number(raw.durationSec) >= 0
    ? Number(raw.durationSec)
    : undefined;

  return {
    id,
    userId: safeUserId,
    kind,
    title: title || 'Saved item',
    url: safeUrl,
    authorName: raw.authorName ? String(raw.authorName).trim().slice(0, 160) : undefined,
    authorHandle: raw.authorHandle ? String(raw.authorHandle).trim().replace(/^@/, '').slice(0, 120) : undefined,
    thumbnail: thumb || undefined,
    text: raw.text ? String(raw.text).slice(0, 8000) : undefined,
    notes: raw.notes ? String(raw.notes).slice(0, 2000) : undefined,
    tags: sanitizeStringArray(raw.tags, 12, 48),
    mediaUrls: sanitizeMediaUrls(raw.mediaUrls),
    durationSec: durationNum,
    isFavorite: Boolean(raw.isFavorite),
    sourceId: raw.sourceId ? String(raw.sourceId).trim().slice(0, 160) : undefined,
    savedAt,
    updatedAt,
  };
}

function rowToItem(row: Record<string, any>): SavedLibraryItem {
  let tags: string[] = [];
  let mediaUrls: string[] = [];
  try {
    tags = JSON.parse(String(row.tags_json || '[]'));
    if (!Array.isArray(tags)) tags = [];
  } catch {
    tags = [];
  }
  try {
    mediaUrls = JSON.parse(String(row.media_urls_json || '[]'));
    if (!Array.isArray(mediaUrls)) mediaUrls = [];
  } catch {
    mediaUrls = [];
  }
  return {
    id: String(row.id),
    userId: String(row.user_id),
    kind: (VALID_KINDS.has(row.kind) ? row.kind : 'web') as SavedItemKind,
    title: String(row.title || 'Saved item'),
    url: String(row.url || ''),
    authorName: row.author_name ? String(row.author_name) : undefined,
    authorHandle: row.author_handle ? String(row.author_handle) : undefined,
    thumbnail: row.thumbnail ? String(row.thumbnail) : undefined,
    text: row.text ? String(row.text) : undefined,
    notes: row.notes ? String(row.notes) : undefined,
    tags,
    mediaUrls,
    durationSec: typeof row.duration_sec === 'number' ? row.duration_sec : undefined,
    isFavorite: Boolean(row.is_favorite),
    sourceId: row.source_id ? String(row.source_id) : undefined,
    savedAt: Number(row.saved_at) || Date.now(),
    updatedAt: Number(row.updated_at) || Date.now(),
  };
}

export function upsertSavedItem(item: SavedLibraryItem, dbPath?: string): SavedLibraryItem {
  const db = ensureDb(dbPath);
  const stmt = db.prepare(`
    INSERT INTO saved_items (
      user_id, id, kind, title, url, author_name, author_handle, thumbnail,
      text, notes, tags_json, media_urls_json, duration_sec, is_favorite,
      source_id, saved_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET
      kind = excluded.kind,
      title = excluded.title,
      url = excluded.url,
      author_name = excluded.author_name,
      author_handle = excluded.author_handle,
      thumbnail = excluded.thumbnail,
      text = excluded.text,
      notes = excluded.notes,
      tags_json = excluded.tags_json,
      media_urls_json = excluded.media_urls_json,
      duration_sec = excluded.duration_sec,
      is_favorite = excluded.is_favorite,
      source_id = excluded.source_id,
      updated_at = excluded.updated_at
  `);
  stmt.run(
    item.userId,
    item.id,
    item.kind,
    item.title,
    item.url,
    item.authorName ?? null,
    item.authorHandle ?? null,
    item.thumbnail ?? null,
    item.text ?? null,
    item.notes ?? null,
    JSON.stringify(item.tags),
    JSON.stringify(item.mediaUrls),
    item.durationSec ?? null,
    item.isFavorite ? 1 : 0,
    item.sourceId ?? null,
    item.savedAt,
    item.updatedAt
  );
  return item;
}

export function listSavedItemsForUser(
  userId: string,
  options?: { kind?: string; query?: string; favoritesOnly?: boolean; limit?: number },
  dbPath?: string
): SavedLibraryItem[] {
  const safeUserId = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeUserId) return [];
  const db = ensureDb(dbPath);
  const limit = Math.min(200, Math.max(1, Number(options?.limit) || 100));
  const rows = db
    .prepare(`SELECT * FROM saved_items WHERE user_id = ? ORDER BY is_favorite DESC, updated_at DESC LIMIT 300`)
    .all(safeUserId) as Record<string, any>[];

  const kindFilter = String(options?.kind || '').trim().toLowerCase();
  const q = String(options?.query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean).slice(0, 8) : [];

  const filtered = rows
    .map(rowToItem)
    .filter((item) => {
      if (options?.favoritesOnly && !item.isFavorite) return false;
      if (kindFilter && kindFilter !== 'all') {
        if (kindFilter === 'media' && item.kind !== 'mp4' && item.kind !== 'mp3') return false;
        if (kindFilter !== 'media' && item.kind !== kindFilter) return false;
      }
      if (tokens.length > 0) {
        const haystack = [
          item.title,
          item.text || '',
          item.notes || '',
          item.authorName || '',
          item.authorHandle || '',
          item.kind,
          item.url,
          item.tags.join(' '),
        ]
          .join(' ')
          .toLowerCase();
        return tokens.some((tok) => haystack.includes(tok));
      }
      return true;
    });

  return filtered.slice(0, limit);
}

export function getSavedItemForUser(userId: string, itemId: string, dbPath?: string): SavedLibraryItem | null {
  const safeUserId = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const safeId = sanitizeItemId(itemId);
  if (!safeUserId) return null;
  const db = ensureDb(dbPath);
  const row = db
    .prepare(`SELECT * FROM saved_items WHERE user_id = ? AND id = ? LIMIT 1`)
    .get(safeUserId, safeId) as Record<string, any> | undefined;
  return row ? rowToItem(row) : null;
}

export function deleteSavedItemForUser(userId: string, itemId: string, dbPath?: string): boolean {
  const safeUserId = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const safeId = sanitizeItemId(itemId);
  if (!safeUserId) return false;
  const db = ensureDb(dbPath);
  const info = db.prepare(`DELETE FROM saved_items WHERE user_id = ? AND id = ?`).run(safeUserId, safeId);
  return Number(info.changes || 0) > 0;
}

export function searchSavedBookmarksForAgent(
  userId: string,
  query: string,
  options?: { kind?: string; favoritesOnly?: boolean; limit?: number },
  dbPath?: string
): SavedLibraryItem[] {
  return listSavedItemsForUser(
    userId,
    {
      query,
      kind: options?.kind,
      favoritesOnly: options?.favoritesOnly,
      limit: Math.min(20, Math.max(1, Number(options?.limit) || 10)),
    },
    dbPath
  );
}

export function buildPostMarkdownExport(item: {
  kind?: string;
  title?: string;
  url?: string;
  authorName?: string;
  authorHandle?: string;
  text?: string;
  notes?: string;
  tags?: string[];
  mediaUrls?: string[];
  savedAt?: number;
}): string {
  const lines: string[] = [];
  lines.push(`# ${String(item.title || 'Saved Post').trim()}`);
  lines.push('');
  if (item.kind) lines.push(`- **Type:** ${item.kind.toUpperCase()}`);
  if (item.authorName || item.authorHandle) {
    const handle = item.authorHandle ? ` (@${item.authorHandle.replace(/^@/, '')})` : '';
    lines.push(`- **Author:** ${item.authorName || 'Unknown'}${handle}`);
  }
  if (item.url && !item.url.startsWith('note://')) lines.push(`- **Source:** ${item.url}`);
  if (item.savedAt) lines.push(`- **Saved:** ${new Date(item.savedAt).toISOString()}`);
  if (Array.isArray(item.tags) && item.tags.length > 0) lines.push(`- **Tags:** ${item.tags.join(', ')}`);
  if (item.text) {
    lines.push('');
    lines.push('## Content');
    lines.push('');
    lines.push(String(item.text));
  }
  if (item.notes) {
    lines.push('');
    lines.push('## Personal Notes');
    lines.push('');
    lines.push(String(item.notes));
  }
  if (Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0) {
    lines.push('');
    lines.push('## Attached Media');
    lines.push('');
    for (const m of item.mediaUrls) {
      lines.push(`- ${m}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function resolveRequestUserId(req: Request): string | null {
  const uid = req.auth?.uid || req.firebaseUid || '';
  return uid ? String(uid).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : null;
}

export function createSavedItemsRouter(dbPath?: string): Router {
  const router = Router();

  router.get('/api/saved-items', (req: Request, res: Response) => {
    const userId = resolveRequestUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Sign in required to view saved bookmarks.' });
    }
    const items = listSavedItemsForUser(
      userId,
      {
        kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
        query: typeof req.query.q === 'string' ? req.query.q : undefined,
        favoritesOnly: req.query.favorites === '1' || req.query.favorites === 'true',
        limit: Number(req.query.limit) || 100,
      },
      dbPath
    );
    return res.json({ ok: true, items, count: items.length });
  });

  router.post('/api/saved-items', (req: Request, res: Response) => {
    const userId = resolveRequestUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Sign in required to save bookmarks.' });
    }
    const normalized = normalizeSavedItemInput(userId, (req.body || {}) as Record<string, unknown>);
    if (!normalized) {
      return res.status(400).json({ ok: false, error: 'Provide a valid public URL or note content.' });
    }
    const saved = upsertSavedItem(normalized, dbPath);
    return res.status(201).json({ ok: true, item: saved });
  });

  router.post('/api/saved-items/sync', (req: Request, res: Response) => {
    const userId = resolveRequestUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Sign in required to sync bookmarks.' });
    }
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : [];
    let synced = 0;
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const normalized = normalizeSavedItemInput(userId, raw as Record<string, unknown>);
      if (normalized) {
        upsertSavedItem(normalized, dbPath);
        synced++;
      }
    }
    return res.json({ ok: true, synced });
  });

  router.patch('/api/saved-items/:id', (req: Request, res: Response) => {
    const userId = resolveRequestUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Sign in required to update bookmarks.' });
    }
    const existing = getSavedItemForUser(userId, req.params.id, dbPath);
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Saved item not found.' });
    }
    const body = req.body || {};
    const updated = normalizeSavedItemInput(userId, {
      ...existing,
      title: body.title !== undefined ? body.title : existing.title,
      notes: body.notes !== undefined ? body.notes : existing.notes,
      tags: body.tags !== undefined ? body.tags : existing.tags,
      isFavorite: body.isFavorite !== undefined ? Boolean(body.isFavorite) : existing.isFavorite,
      savedAt: existing.savedAt,
      updatedAt: Date.now(),
    });
    if (!updated) {
      return res.status(400).json({ ok: false, error: 'Invalid update payload.' });
    }
    upsertSavedItem(updated, dbPath);
    return res.json({ ok: true, item: updated });
  });

  router.delete('/api/saved-items/:id', (req: Request, res: Response) => {
    const userId = resolveRequestUserId(req);
    if (!userId) {
      return res.status(401).json({ ok: false, error: 'Sign in required to delete bookmarks.' });
    }
    const removed = deleteSavedItemForUser(userId, req.params.id, dbPath);
    return res.json({ ok: true, removed });
  });

  router.post('/api/posts/download', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const format = String(body.format || 'md').toLowerCase() === 'json' ? 'json' : 'md';
    const rawTitle = String(body.title || body.authorHandle || 'saved-post')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const filename = `${rawTitle || 'saved-post'}.${format}`;
    const safeUrl = body.url ? sanitizeSavedUrl(body.url) : '';
    const payload = {
      kind: String(body.kind || detectSavedItemKind(safeUrl, 'web')),
      title: String(body.title || 'Saved Post').slice(0, 300),
      url: safeUrl || undefined,
      authorName: body.authorName ? String(body.authorName).slice(0, 160) : undefined,
      authorHandle: body.authorHandle ? String(body.authorHandle).slice(0, 120) : undefined,
      text: body.text ? String(body.text).slice(0, 20000) : undefined,
      notes: body.notes ? String(body.notes).slice(0, 4000) : undefined,
      tags: sanitizeStringArray(body.tags, 12, 48),
      mediaUrls: sanitizeMediaUrls(body.mediaUrls),
      savedAt: Number(body.savedAt) || Date.now(),
    };

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(JSON.stringify(payload, null, 2));
    }

    const md = buildPostMarkdownExport(payload);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(md);
  });

  return router;
}
