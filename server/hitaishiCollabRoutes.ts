import { Router, type Request, type Response } from 'express';

/**
 * Ported room signaling protocol helpers from upstream livliv-dev/stage (collab/protocol.mjs).
 * Read-only validation and status metadata — no unauthenticated public WebSocket relay exposed.
 */
export const HITAISHI_COLLAB_ROOM_VERSION = 1;
export const HITAISHI_COLLAB_MAX_MEMBERS = 4;
export const HITAISHI_UPSTREAM_COMMIT = '74175c7'; // PR #42 (2026-12-17)
export const HITAISHI_PLAYER_VERSION = '0.7.2';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function sanitizeCollabPersonName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return [...value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim()].slice(0, 24).join('');
}

export function isValidCollabSignal(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  if (isPlainObject(raw.description)) {
    const descType = String(raw.description.type || '');
    return (
      (descType === 'offer' || descType === 'answer') &&
      typeof raw.description.sdp === 'string' &&
      raw.description.sdp.length <= 60_000
    );
  }
  if (isPlainObject(raw.candidate)) {
    const sdpMidValid = raw.candidate.sdpMid == null || typeof raw.candidate.sdpMid === 'string';
    const mLineIdx = raw.candidate.sdpMLineIndex;
    const mLineValid =
      mLineIdx == null || (Number.isInteger(mLineIdx) && (mLineIdx as number) >= 0 && (mLineIdx as number) < 32);
    return (
      typeof raw.candidate.candidate === 'string' &&
      raw.candidate.candidate.length <= 8192 &&
      sdpMidValid &&
      mLineValid
    );
  }
  return false;
}

export function createHitaishiCollabRouter(): Router {
  const router = Router();

  router.get('/api/hitaishi/collab/info', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      upstream: 'livliv-dev/stage',
      commit: HITAISHI_UPSTREAM_COMMIT,
      playerVersion: HITAISHI_PLAYER_VERSION,
      roomVersion: HITAISHI_COLLAB_ROOM_VERSION,
      maxMembers: HITAISHI_COLLAB_MAX_MEMBERS,
      patches: [
        {
          id: 'pr-42-nana-brows',
          character: 'd03ft',
          summary: 'Nana angry expression uses redrawn brows and clean wide mouth texture.',
        },
      ],
    });
  });

  router.post('/api/hitaishi/collab/validate-signal', (req: Request, res: Response) => {
    const name = sanitizeCollabPersonName(req.body?.name);
    const valid = isValidCollabSignal(req.body?.signal);
    return res.json({
      ok: true,
      name,
      validSignal: valid,
      roomVersion: HITAISHI_COLLAB_ROOM_VERSION,
    });
  });

  return router;
}
