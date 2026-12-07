import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import {
  getInfrastructureReadinessSummary,
  getStagingConfigSummary,
  sendNormalizedError,
} from './config';
import {
  getAdminFirestore,
  getOrInitFirebaseAdmin,
  requireFirebaseAuth,
} from './auth';

const MAX_ASSET_CACHE_ENTRIES = 120;
const MAX_ASSET_CACHE_BYTES = 64 * 1024 * 1024; // 64 MB bounded LRU cache
const MAX_SHARE_SNAPSHOT_CACHE = 200;

interface CachedAssetEntry {
  buf: Buffer;
  contentType: string;
}

const characterAssetCache = new Map<string, CachedAssetEntry>();
let characterAssetCacheBytes = 0;

function getCachedAsset(key: string): CachedAssetEntry | null {
  const entry = characterAssetCache.get(key);
  if (!entry) return null;
  // Refresh LRU order
  characterAssetCache.delete(key);
  characterAssetCache.set(key, entry);
  return entry;
}

function setCachedAsset(key: string, entry: CachedAssetEntry): void {
  if (entry.buf.length > 8 * 1024 * 1024) return; // Skip caching individual files > 8 MB
  const existing = characterAssetCache.get(key);
  if (existing) {
    characterAssetCacheBytes -= existing.buf.length;
    characterAssetCache.delete(key);
  }
  while (
    characterAssetCache.size >= MAX_ASSET_CACHE_ENTRIES ||
    characterAssetCacheBytes + entry.buf.length > MAX_ASSET_CACHE_BYTES
  ) {
    const oldestKey = characterAssetCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = characterAssetCache.get(oldestKey);
    if (oldest) characterAssetCacheBytes -= oldest.buf.length;
    characterAssetCache.delete(oldestKey);
  }
  characterAssetCache.set(key, entry);
  characterAssetCacheBytes += entry.buf.length;
}

const inMemoryShareSnapshots = new Map<string, Record<string, any>>();

function setCachedShareSnapshot(id: string, snapshot: Record<string, any>): void {
  if (inMemoryShareSnapshots.has(id)) {
    inMemoryShareSnapshots.delete(id);
  }
  while (inMemoryShareSnapshots.size >= MAX_SHARE_SNAPSHOT_CACHE) {
    const oldestKey = inMemoryShareSnapshots.keys().next().value;
    if (!oldestKey) break;
    inMemoryShareSnapshots.delete(oldestKey);
  }
  inMemoryShareSnapshots.set(id, snapshot);
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function registerMediaAndShareRoutes(app: Express): void {
  const bundledAssetsRoot = path.resolve(process.cwd(), 'public', 'hitaishi-assets', 'characters');

  // Hitaishi Stage 2.5D / 3D Character Asset Proxy (read-only bundled dir + bounded in-memory LRU cache)
  app.get(['/hitaishi-assets/characters/*', '/hitaishi-characters/*'], async (req: Request, res: Response) => {
    try {
      const rawRel = String((req.params as any)[0] || '').replace(/^\/+/, '');
      if (!rawRel || rawRel.includes('..') || !/^[a-zA-Z0-9_./-]+$/.test(rawRel)) {
        return res.status(400).send('Invalid character asset path');
      }

      const resolvedLocalPath = path.resolve(bundledAssetsRoot, rawRel);
      if (!resolvedLocalPath.startsWith(bundledAssetsRoot + path.sep)) {
        return res.status(400).send('Invalid character asset path');
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

      if (fs.existsSync(resolvedLocalPath) && fs.statSync(resolvedLocalPath).isFile()) {
        if (rawRel.endsWith('.json')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
        } else if (rawRel.endsWith('.webp')) {
          res.setHeader('Content-Type', 'image/webp');
        }
        return res.sendFile(resolvedLocalPath);
      }

      const cached = getCachedAsset(rawRel);
      if (cached) {
        res.setHeader('Content-Type', cached.contentType);
        return res.send(cached.buf);
      }

      const encodedRel = rawRel
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const upstreamUrls = [
        `https://raw.githubusercontent.com/livliv-dev/stage/main/stage/public/characters/${encodedRel}`,
        `https://cdn.jsdelivr.net/gh/livliv-dev/stage@main/stage/public/characters/${encodedRel}`,
      ];
      for (const u of upstreamUrls) {
        try {
          const upstream = await fetch(u, { signal: AbortSignal.timeout(10000) });
          if (upstream.ok) {
            let buf = Buffer.from(await upstream.arrayBuffer());
            let contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            if (rawRel.endsWith('/model.json') || rawRel === 'model.json') {
              try {
                const parsed = JSON.parse(buf.toString('utf8'));
                parsed.watermark = null;
                parsed.meta = { ...(parsed.meta || {}), watermark: { kind: 'none' } };
                buf = Buffer.from(JSON.stringify(parsed), 'utf8');
              } catch {}
              contentType = 'application/json; charset=utf-8';
            } else if (rawRel.endsWith('.json')) {
              contentType = 'application/json; charset=utf-8';
            } else if (rawRel.endsWith('.webp')) {
              contentType = 'image/webp';
            }
            setCachedAsset(rawRel, { buf, contentType });
            res.setHeader('Content-Type', contentType);
            return res.send(buf);
          }
        } catch {}
      }
      return res.status(404).send('Character asset not found');
    } catch {
      return res.status(500).send('Asset proxy error');
    }
  });

  // Thread Snapshot Publishing Endpoint — requires authenticated Firebase user; ownerId derived server-side
  app.post('/api/share/snapshot', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const snapshot = req.body;
      if (
        !snapshot ||
        typeof snapshot !== 'object' ||
        typeof snapshot.id !== 'string' ||
        !Array.isArray(snapshot.messages)
      ) {
        return sendNormalizedError(res, 400, 'validation/invalid-snapshot', 'Invalid thread snapshot payload');
      }

      const safeId = String(snapshot.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!safeId) {
        return sendNormalizedError(res, 400, 'validation/invalid-snapshot', 'Valid share ID is required');
      }

      const ownerUid = req.auth!.uid;
      const sanitizedSnapshot = {
        id: safeId,
        ownerId: ownerUid,
        title: String(snapshot.title || 'Shared Kinich Thread').slice(0, 200),
        createdAt: Number(snapshot.createdAt) > 0 ? Number(snapshot.createdAt) : Date.now(),
        messages: snapshot.messages.slice(0, 200),
      };

      const existingCached = inMemoryShareSnapshots.get(safeId);
      if (existingCached && existingCached.ownerId && existingCached.ownerId !== ownerUid) {
        return sendNormalizedError(res, 403, 'share/forbidden', 'Cannot overwrite another user snapshot');
      }

      try {
        const firestore = getAdminFirestore(getOrInitFirebaseAdmin());
        const docRef = firestore.collection('shared_threads').doc(safeId);
        const existingDoc = await docRef.get();
        if (existingDoc.exists) {
          const existingOwner = existingDoc.data()?.ownerId;
          if (existingOwner && existingOwner !== ownerUid) {
            return sendNormalizedError(res, 403, 'share/forbidden', 'Cannot overwrite another user snapshot');
          }
        }
        await docRef.set(sanitizedSnapshot, { merge: false });
      } catch {}

      setCachedShareSnapshot(safeId, sanitizedSnapshot);
      return res.json({ success: true, shareId: safeId });
    } catch (err: any) {
      return sendNormalizedError(res, 500, 'share/snapshot-failed', err?.message || 'Failed to save snapshot');
    }
  });

  app.get('/api/share/snapshot/:id', async (req: Request, res: Response) => {
    try {
      const shareId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!shareId) {
        return sendNormalizedError(res, 400, 'validation/missing-id', 'Share ID is required');
      }

      if (inMemoryShareSnapshots.has(shareId)) {
        return res.json({ success: true, snapshot: inMemoryShareSnapshots.get(shareId) });
      }

      try {
        const firestore = getAdminFirestore(getOrInitFirebaseAdmin());
        const docSnap = await firestore.collection('shared_threads').doc(shareId).get();
        if (docSnap.exists) {
          const data = docSnap.data() as Record<string, any>;
          setCachedShareSnapshot(shareId, data);
          return res.json({ success: true, snapshot: data });
        }
      } catch {}

      return sendNormalizedError(res, 404, 'share/not-found', 'Shared thread snapshot not found');
    } catch (err: any) {
      return sendNormalizedError(res, 500, 'share/read-failed', err?.message || 'Failed to read snapshot');
    }
  });

  // Admin-only diagnostics endpoint — fail-closed, header-only, timing-safe comparison (no default secret)
  app.get('/api/admin/health', (req: Request, res: Response) => {
    const expectedKey = String(process.env.ADMIN_SECRET_KEY || process.env.ADMIN_SECRET || '').trim();
    if (!expectedKey) {
      return sendNormalizedError(
        res,
        503,
        'auth/admin-not-configured',
        'Admin diagnostics secret is not configured'
      );
    }
    const rawHeader = req.headers['x-admin-key'] || req.headers['x-admin-secret'];
    const providedKey = Array.isArray(rawHeader) ? String(rawHeader[0] || '').trim() : String(rawHeader || '').trim();
    if (!providedKey || !timingSafeSecretEqual(providedKey, expectedKey)) {
      return sendNormalizedError(res, 401, 'auth/unauthorized', 'Unauthorized admin access');
    }
    return res.json({
      status: 'ok',
      diagnostics: getStagingConfigSummary(),
      infrastructure: getInfrastructureReadinessSummary(),
    });
  });
}
