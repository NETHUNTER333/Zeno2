import { Router, type Request, type Response } from 'express';

/**
 * Ported room signaling protocol helpers from upstream livliv-dev/stage (collab/protocol.mjs).
 * Read-only validation and status metadata — no unauthenticated public WebSocket relay exposed.
 */
export const HITAISHI_COLLAB_ROOM_VERSION = 1;
export const HITAISHI_COLLAB_MAX_MEMBERS = 4;
export const HITAISHI_UPSTREAM_COMMIT = 'aa4f41a'; // PR #45 LivLiv Stage 1.1.0 (2026-12-26)
export const HITAISHI_STAGE_VERSION = '1.1.0';
export const HITAISHI_PLAYER_VERSION = '0.7.4';

/** Extended native @livliv-dev/player 0.7.3+ / 0.7.4 act() moves ported from Stage 1.1.0. */
export const HITAISHI_EXTRA_ACTIONS = [
  'perk', 'lean', 'fidget', 'turnAway', 'startle', 'blinks', 'droop', 'downcast', 'huff', 'glare', 'ponder',
  'bounce', 'tremble', 'sigh', 'bow', 'laugh', 'lookAway', 'approach', 'stepBack', 'squint', 'closeEyes',
  'wink', 'smug', 'skeptical', 'gasp', 'flinch',
] as const;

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

/**
 * Backend-authoritative motion catalog (48 motions total) for the 3D Ajian Motion engine
 * and separate 2D LivLiv/Keshin engine routing.
 */
export const HITAISHI_CUTE_IDLE_POOL = [
  'cute-idle',
  'cute-sway',
  'cute-breathe',
  'cute-tilt',
  'cute-peek',
  'cute-bounce',
] as const;

export type HitaishiMotionEngine = '3d-ajian' | '2d-livliv';

export interface BackendMotionEntry {
  id: string;
  label: string;
  group: 'Idle' | 'Gesture' | 'Companion' | 'Locomotion' | 'Step';
  source: 'ajian' | 'vrma';
  loop: boolean;
  blendMs: number;
  ease: 'cubic-in-out';
  expression: 'smile' | 'shy' | 'playful' | 'angry' | 'sad' | null;
}

export const HITAISHI_BACKEND_MOTIONS: BackendMotionEntry[] = [
  // Cute idle loops (Ajian Motion)
  { id: 'cute-idle', label: 'Cute Idle', group: 'Idle', source: 'ajian', loop: true, blendMs: 650, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'cute-sway', label: 'Cute Sway', group: 'Idle', source: 'ajian', loop: true, blendMs: 650, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'cute-breathe', label: 'Soft Breathe', group: 'Idle', source: 'ajian', loop: true, blendMs: 720, ease: 'cubic-in-out', expression: null },
  { id: 'cute-tilt', label: 'Cute Tilt', group: 'Idle', source: 'ajian', loop: false, blendMs: 520, ease: 'cubic-in-out', expression: 'playful' },
  { id: 'cute-bounce', label: 'Cute Bounce', group: 'Idle', source: 'ajian', loop: true, blendMs: 550, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'cute-peek', label: 'Curious Peek', group: 'Idle', source: 'ajian', loop: false, blendMs: 550, ease: 'cubic-in-out', expression: null },
  // New expressive Ajian Motion gestures
  { id: 'warm-greet', label: 'Warm Greet', group: 'Gesture', source: 'ajian', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'gentle-nod', label: 'Gentle Nod', group: 'Gesture', source: 'ajian', loop: false, blendMs: 360, ease: 'cubic-in-out', expression: null },
  { id: 'playful-shake', label: 'Playful Shake', group: 'Gesture', source: 'ajian', loop: false, blendMs: 380, ease: 'cubic-in-out', expression: 'playful' },
  { id: 'shy-fidget', label: 'Shy Fidget', group: 'Gesture', source: 'ajian', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: 'shy' },
  { id: 'happy-hop', label: 'Happy Hop', group: 'Gesture', source: 'ajian', loop: false, blendMs: 350, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'thoughtful-pause', label: 'Thoughtful Pause', group: 'Gesture', source: 'ajian', loop: false, blendMs: 500, ease: 'cubic-in-out', expression: null },
  { id: 'soft-bow', label: 'Soft Bow', group: 'Gesture', source: 'ajian', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: null },
  { id: 'shoulder-shrug', label: 'Shrug', group: 'Gesture', source: 'ajian', loop: false, blendMs: 400, ease: 'cubic-in-out', expression: 'playful' },
  { id: 'stretch-arms', label: 'Cozy Stretch', group: 'Gesture', source: 'ajian', loop: false, blendMs: 550, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'listen-attentive', label: 'Attentive Listen', group: 'Gesture', source: 'ajian', loop: false, blendMs: 520, ease: 'cubic-in-out', expression: null },
  // Upstream Ajian Motion gestures (MIT)
  { id: '06-wave', label: 'Turn & Wave', group: 'Gesture', source: 'ajian', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'offer-left', label: 'Offer Hand', group: 'Gesture', source: 'ajian', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'open', label: 'Turn & Look', group: 'Gesture', source: 'ajian', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'align', label: 'Align Pose', group: 'Gesture', source: 'ajian', loop: false, blendMs: 500, ease: 'cubic-in-out', expression: null },
  { id: 'raise-cup', label: 'Lift & Reach', group: 'Gesture', source: 'ajian', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'sit', label: 'Sit Down', group: 'Gesture', source: 'ajian', loop: false, blendMs: 520, ease: 'cubic-in-out', expression: null },
  { id: '04-shoes', label: 'Check Shoe', group: 'Gesture', source: 'ajian', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'tray-stop', label: 'Steady Hold', group: 'Gesture', source: 'ajian', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: null },
  { id: 'set-case', label: 'Set Down', group: 'Gesture', source: 'ajian', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'chop-wrist', label: 'Quick Chop', group: 'Gesture', source: 'ajian', loop: false, blendMs: 380, ease: 'cubic-in-out', expression: 'playful' },
  // Locomotion & Steps (Ajian Motion)
  { id: 'walk', label: 'Walk', group: 'Locomotion', source: 'ajian', loop: true, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'run', label: 'Run', group: 'Locomotion', source: 'ajian', loop: true, blendMs: 420, ease: 'cubic-in-out', expression: null },
  { id: 'sprint', label: 'Sprint', group: 'Locomotion', source: 'ajian', loop: true, blendMs: 380, ease: 'cubic-in-out', expression: null },
  { id: 'run-hello', label: 'Run & Wave', group: 'Locomotion', source: 'ajian', loop: true, blendMs: 450, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'forward', label: 'Step Fwd', group: 'Step', source: 'ajian', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: null },
  { id: 'back', label: 'Step Back', group: 'Step', source: 'ajian', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: null },
  { id: 'left', label: 'Step Left', group: 'Step', source: 'ajian', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: null },
  { id: 'right', label: 'Step Right', group: 'Step', source: 'ajian', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: null },
  // Companion VRMA clips (MIT / Apache-2.0)
  { id: 'idle-maid', label: 'Cute Maid Idle', group: 'Companion', source: 'vrma', loop: true, blendMs: 600, ease: 'cubic-in-out', expression: null },
  { id: 'relax', label: 'Relax Idle', group: 'Companion', source: 'vrma', loop: true, blendMs: 600, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'idle-sitting', label: 'Sit Idle', group: 'Companion', source: 'vrma', loop: true, blendMs: 600, ease: 'cubic-in-out', expression: null },
  { id: 'clapping', label: 'Clap', group: 'Companion', source: 'vrma', loop: false, blendMs: 420, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'blush', label: 'Blush', group: 'Companion', source: 'vrma', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: 'shy' },
  { id: 'thinking', label: 'Think', group: 'Companion', source: 'vrma', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'surprised', label: 'Surprised', group: 'Companion', source: 'vrma', loop: false, blendMs: 360, ease: 'cubic-in-out', expression: 'playful' },
  { id: 'lookaround', label: 'Look Around', group: 'Companion', source: 'vrma', loop: false, blendMs: 480, ease: 'cubic-in-out', expression: null },
  { id: 'goodbye', label: 'Wave Bye', group: 'Companion', source: 'vrma', loop: false, blendMs: 450, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'jump', label: 'Jump', group: 'Companion', source: 'vrma', loop: false, blendMs: 350, ease: 'cubic-in-out', expression: 'smile' },
  { id: 'angry', label: 'Angry', group: 'Companion', source: 'vrma', loop: false, blendMs: 400, ease: 'cubic-in-out', expression: 'angry' },
  { id: 'sad', label: 'Sad', group: 'Companion', source: 'vrma', loop: false, blendMs: 500, ease: 'cubic-in-out', expression: 'sad' },
  { id: 'sleepy', label: 'Sleepy', group: 'Companion', source: 'vrma', loop: false, blendMs: 580, ease: 'cubic-in-out', expression: null },
  { id: 'grabbed', label: 'Flustered', group: 'Companion', source: 'vrma', loop: true, blendMs: 450, ease: 'cubic-in-out', expression: 'shy' },
];

export const HITAISHI_BACKEND_MOTION_MAP = new Map(HITAISHI_BACKEND_MOTIONS.map((m) => [m.id, m]));

export function planBackendMotion(opts: {
  text?: string;
  mood?: string | null;
  engine?: string;
  currentClip?: string | null;
}): {
  engine: HitaishiMotionEngine;
  clip: string;
  idleFallback: string;
  action2d: string;
  expression: 'smile' | 'shy' | 'playful' | 'angry' | 'sad' | null;
  transitionMs: number;
  ease: 'cubic-in-out';
} {
  const engine: HitaishiMotionEngine = opts.engine === '2d-livliv' ? '2d-livliv' : '3d-ajian';
  const t = String(opts.text || '').toLowerCase();
  const mood = String(opts.mood || '').toLowerCase();
  const idleCandidates = HITAISHI_CUTE_IDLE_POOL.filter((id) => id !== opts.currentClip);
  const idleFallback = idleCandidates[Math.floor(Math.random() * idleCandidates.length)] || 'cute-idle';

  let clip: string = idleFallback;
  let action2d = 'bounce';
  let expression: 'smile' | 'shy' | 'playful' | 'angry' | 'sad' | null = 'smile';

  if (/\b(hello|hi|hey|welcome|good morning|good evening)\b/.test(t)) {
    clip = 'warm-greet'; action2d = 'perk'; expression = 'smile';
  } else if (/\b(bye|goodbye|see you|goodnight|gn)\b/.test(t)) {
    clip = 'soft-bow'; action2d = 'bow'; expression = 'smile';
  } else if (/\b(thank|appreciate|grateful|bow)\b/.test(t)) {
    clip = 'soft-bow'; action2d = 'bow'; expression = 'smile';
  } else if (/\b(cute|blush|shy|aww|flirt|love you|adorable)\b/.test(t) || mood === 'shy') {
    clip = 'shy-fidget'; action2d = 'fidget'; expression = 'shy';
  } else if (/\b(yay|hooray|awesome|amazing|congrats|bravo|jump|hop)\b/.test(t)) {
    clip = 'happy-hop'; action2d = 'bounce'; expression = 'smile';
  } else if (/\b(haha|hehe|lol|tease|wink|silly|joke)\b/.test(t) || mood === 'playful') {
    clip = 'playful-shake'; action2d = 'wink'; expression = 'playful';
  } else if (/\b(think|hmm|maybe|wonder|explain|why|how|study|quiz)\b/.test(t)) {
    clip = 'thoughtful-pause'; action2d = 'ponder'; expression = null;
  } else if (/\b(shrug|dunno|not sure|idk|whatever)\b/.test(t)) {
    clip = 'shoulder-shrug'; action2d = 'skeptical'; expression = 'playful';
  } else if (/\b(stretch|tired|sleepy|yawn|nap|break)\b/.test(t)) {
    clip = 'stretch-arms'; action2d = 'sigh'; expression = 'smile';
  } else if (/\b(angry|mad|annoyed|grr|unfair)\b/.test(t) || mood === 'angry') {
    clip = 'angry'; action2d = 'huff'; expression = 'angry';
  } else if (/\b(sad|sorry|cry|miss|hurt|lonely)\b/.test(t) || mood === 'sad') {
    clip = 'sad'; action2d = 'droop'; expression = 'sad';
  } else if (/\b(listen|tell me more|go on|yes|agree|yeah|got it)\b/.test(t)) {
    clip = 'gentle-nod'; action2d = 'nod'; expression = null;
  }

  const meta = HITAISHI_BACKEND_MOTION_MAP.get(clip);
  return {
    engine,
    clip,
    idleFallback,
    action2d,
    expression,
    transitionMs: meta?.blendMs ?? 480,
    ease: 'cubic-in-out',
  };
}

export function createHitaishiCollabRouter(): Router {
  const router = Router();

  router.get('/api/hitaishi/motions', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      total: HITAISHI_BACKEND_MOTIONS.length,
      engines: {
        '3d': { name: '3d-ajian', defaultEase: 'cubic-in-out', defaultTransitionMs: 480, cuteIdlePool: HITAISHI_CUTE_IDLE_POOL },
        '2d': { name: '2d-livliv', playerVersion: HITAISHI_PLAYER_VERSION, actions: HITAISHI_EXTRA_ACTIONS },
      },
      cuteIdlePool: HITAISHI_CUTE_IDLE_POOL,
      motions: HITAISHI_BACKEND_MOTIONS,
    });
  });

  router.post('/api/hitaishi/motions/plan', (req: Request, res: Response) => {
    const plan = planBackendMotion({
      text: typeof req.body?.text === 'string' ? req.body.text : '',
      mood: typeof req.body?.mood === 'string' ? req.body.mood : null,
      engine: typeof req.body?.engine === 'string' ? req.body.engine : '3d-ajian',
      currentClip: typeof req.body?.currentClip === 'string' ? req.body.currentClip : null,
    });
    return res.json({ ok: true, ...plan });
  });

  router.get('/api/hitaishi/collab/info', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      upstream: 'livliv-dev/stage',
      stageVersion: HITAISHI_STAGE_VERSION,
      commit: HITAISHI_UPSTREAM_COMMIT,
      playerVersion: HITAISHI_PLAYER_VERSION,
      roomVersion: HITAISHI_COLLAB_ROOM_VERSION,
      maxMembers: HITAISHI_COLLAB_MAX_MEMBERS,
      extraActions: HITAISHI_EXTRA_ACTIONS,
      motionCount: HITAISHI_BACKEND_MOTIONS.length,
      cuteIdlePool: HITAISHI_CUTE_IDLE_POOL,
      patches: [
        {
          id: 'pr-42-nana-brows',
          character: 'd03ft',
          summary: 'Nana angry expression uses redrawn brows and clean wide mouth texture.',
        },
        {
          id: 'pr-43-char07-facing',
          character: 'char07',
          summary: 'Sora (char07) marked facing="front" so closing eyelids follow lash lines.',
        },
        {
          id: 'pr-43-player-0.7.3-moves',
          character: 'all',
          summary: 'Added 26 native act() moves and smoother direct expression switching.',
        },
        {
          id: 'player-0.7.4-smile-eyes',
          character: 'all',
          summary: 'Upgraded @livliv-dev/player to 0.7.4 fixing double eyes during held smiles and faster expression swaps.',
        },
        {
          id: 'pr-45-stage-1.1.0-collab',
          character: 'all',
          summary: 'Synced backend collab metadata and extended action protocol to LivLiv Stage 1.1.0 (aa4f41a).',
        },
        {
          id: 'ajian-48-backend-motions',
          character: 'all',
          summary: 'Expanded backend motion engine to 48 clips with cute idle cycling and smooth cubic transitions.',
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
