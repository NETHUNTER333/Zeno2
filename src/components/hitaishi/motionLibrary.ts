import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type AjianOnlyClipId =
  | 'cute-idle'
  | 'cute-sway'
  | 'cute-breathe'
  | 'cute-tilt'
  | 'cute-bounce'
  | 'cute-peek'
  | 'gentle-nod'
  | 'playful-shake'
  | 'shy-fidget'
  | 'happy-hop'
  | 'warm-greet'
  | 'thoughtful-pause'
  | 'soft-bow'
  | 'shoulder-shrug'
  | 'stretch-arms'
  | 'listen-attentive'
  | '06-wave'
  | 'offer-left'
  | 'open'
  | 'align'
  | 'raise-cup'
  | 'sit'
  | '04-shoes'
  | 'tray-stop'
  | 'set-case'
  | 'chop-wrist'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'run-hello'
  | 'forward'
  | 'back'
  | 'left'
  | 'right';

export type VrmaClipId =
  | 'relax'
  | 'idle-maid'
  | 'idle-sitting'
  | 'clapping'
  | 'blush'
  | 'angry'
  | 'sad'
  | 'sleepy'
  | 'surprised'
  | 'thinking'
  | 'lookaround'
  | 'goodbye'
  | 'jump'
  | 'grabbed';

export type CompanionClipId = AjianOnlyClipId | VrmaClipId;

export type CompanionClipGroup = 'Idle' | 'Companion' | 'Gesture' | 'Locomotion' | 'Step';

export interface CompanionClipMeta {
  id: CompanionClipId;
  label: string;
  group: CompanionClipGroup;
  source: 'vrma' | 'ajian';
  url: string;
  inPlace?: boolean;
  loop?: boolean;
  /** Default crossfade blend duration (seconds) for Ajian Motion transitions */
  blendDuration?: number;
  /** Optional expression hint when triggered by backend */
  expression?: 'smile' | 'shy' | 'playful' | 'angry' | 'sad' | null;
}

/** Smooth cubic ease-in-out curve for silky Ajian Motion clip transitions. */
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Primary cute idle pool driven by the 3D Ajian Motion engine.
 * Companions gently cycle through these poses with smooth crossfades automatically.
 */
export const CUTE_IDLE_AJIAN_POOL: CompanionClipId[] = [
  'cute-idle',
  'cute-sway',
  'cute-breathe',
  'cute-tilt',
  'cute-peek',
  'cute-bounce',
];

export function pickNextCuteIdleClip(current?: string | null): CompanionClipId {
  const pool = CUTE_IDLE_AJIAN_POOL;
  if (pool.length <= 1) return pool[0];
  const candidates = pool.filter((id) => id !== current);
  return candidates[Math.floor(Math.random() * candidates.length)] || 'cute-idle';
}

/**
 * 48 backend-managed humanoid motion clips:
 * - 34 Ajian Motion clips (18 MIT upstream + 16 smooth procedural cute/expressive motions)
 * - 14 VRMA clips (MIT / Apache-2.0)
 */
export const COMPANION_MOTION_CLIPS: CompanionClipMeta[] = [
  // Cute idle loops (Ajian Motion engine — smooth automatic rotation)
  { id: 'cute-idle', label: 'Cute Idle', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-idle.json', loop: true, inPlace: true, blendDuration: 0.65, expression: 'smile' },
  { id: 'cute-sway', label: 'Cute Sway', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-sway.json', loop: true, inPlace: true, blendDuration: 0.65, expression: 'smile' },
  { id: 'cute-breathe', label: 'Soft Breathe', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-breathe.json', loop: true, inPlace: true, blendDuration: 0.72, expression: null },
  { id: 'cute-tilt', label: 'Cute Tilt', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-tilt.json', loop: false, inPlace: true, blendDuration: 0.52, expression: 'playful' },
  { id: 'cute-bounce', label: 'Cute Bounce', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-bounce.json', loop: true, inPlace: true, blendDuration: 0.55, expression: 'smile' },
  { id: 'cute-peek', label: 'Curious Peek', group: 'Idle', source: 'ajian', url: '/ajian-motion/cute-peek.json', loop: false, inPlace: true, blendDuration: 0.55, expression: null },

  // Expressive backend reactions & conversational gestures (Ajian Motion engine)
  { id: 'warm-greet', label: 'Warm Greet', group: 'Gesture', source: 'ajian', url: '/ajian-motion/warm-greet.json', loop: false, inPlace: true, blendDuration: 0.42, expression: 'smile' },
  { id: 'gentle-nod', label: 'Gentle Nod', group: 'Gesture', source: 'ajian', url: '/ajian-motion/gentle-nod.json', loop: false, inPlace: true, blendDuration: 0.36, expression: null },
  { id: 'playful-shake', label: 'Playful Shake', group: 'Gesture', source: 'ajian', url: '/ajian-motion/playful-shake.json', loop: false, inPlace: true, blendDuration: 0.38, expression: 'playful' },
  { id: 'shy-fidget', label: 'Shy Fidget', group: 'Gesture', source: 'ajian', url: '/ajian-motion/shy-fidget.json', loop: false, inPlace: true, blendDuration: 0.48, expression: 'shy' },
  { id: 'happy-hop', label: 'Happy Hop', group: 'Gesture', source: 'ajian', url: '/ajian-motion/happy-hop.json', loop: false, inPlace: true, blendDuration: 0.35, expression: 'smile' },
  { id: 'thoughtful-pause', label: 'Thoughtful Pause', group: 'Gesture', source: 'ajian', url: '/ajian-motion/thoughtful-pause.json', loop: false, inPlace: true, blendDuration: 0.5, expression: null },
  { id: 'soft-bow', label: 'Soft Bow', group: 'Gesture', source: 'ajian', url: '/ajian-motion/soft-bow.json', loop: false, inPlace: true, blendDuration: 0.45, expression: null },
  { id: 'shoulder-shrug', label: 'Shrug', group: 'Gesture', source: 'ajian', url: '/ajian-motion/shoulder-shrug.json', loop: false, inPlace: true, blendDuration: 0.4, expression: 'playful' },
  { id: 'stretch-arms', label: 'Cozy Stretch', group: 'Gesture', source: 'ajian', url: '/ajian-motion/stretch-arms.json', loop: false, inPlace: true, blendDuration: 0.55, expression: 'smile' },
  { id: 'listen-attentive', label: 'Attentive Listen', group: 'Gesture', source: 'ajian', url: '/ajian-motion/listen-attentive.json', loop: false, inPlace: true, blendDuration: 0.52, expression: null },

  // Upstream Ajian Motion procedural full-body gestures (MIT)
  { id: '06-wave', label: 'Turn & Wave', group: 'Gesture', source: 'ajian', url: '/ajian-motion/06-wave.json', loop: false, blendDuration: 0.45, expression: 'smile' },
  { id: 'offer-left', label: 'Offer Hand', group: 'Gesture', source: 'ajian', url: '/ajian-motion/offer-left.json', loop: false, blendDuration: 0.45, expression: 'smile' },
  { id: 'open', label: 'Turn & Look', group: 'Gesture', source: 'ajian', url: '/ajian-motion/open.json', loop: false, blendDuration: 0.48, expression: null },
  { id: 'align', label: 'Align Pose', group: 'Gesture', source: 'ajian', url: '/ajian-motion/align.json', loop: false, blendDuration: 0.5, expression: null },
  { id: 'raise-cup', label: 'Lift & Reach', group: 'Gesture', source: 'ajian', url: '/ajian-motion/raise-cup.json', loop: false, blendDuration: 0.45, expression: 'smile' },
  { id: 'sit', label: 'Sit Down', group: 'Gesture', source: 'ajian', url: '/ajian-motion/sit.json', loop: false, blendDuration: 0.52, expression: null },
  { id: '04-shoes', label: 'Check Shoe', group: 'Gesture', source: 'ajian', url: '/ajian-motion/04-shoes.json', loop: false, blendDuration: 0.48, expression: null },
  { id: 'tray-stop', label: 'Steady Hold', group: 'Gesture', source: 'ajian', url: '/ajian-motion/tray-stop.json', loop: false, blendDuration: 0.45, expression: null },
  { id: 'set-case', label: 'Set Down', group: 'Gesture', source: 'ajian', url: '/ajian-motion/set-case.json', loop: false, blendDuration: 0.48, expression: null },
  { id: 'chop-wrist', label: 'Quick Chop', group: 'Gesture', source: 'ajian', url: '/ajian-motion/chop-wrist.json', loop: false, blendDuration: 0.38, expression: 'playful' },

  // Locomotion loops (Ajian Motion, MIT)
  { id: 'walk', label: 'Walk', group: 'Locomotion', source: 'ajian', url: '/ajian-motion/walk.json', inPlace: true, loop: true, blendDuration: 0.48 },
  { id: 'run', label: 'Run', group: 'Locomotion', source: 'ajian', url: '/ajian-motion/run.json', inPlace: true, loop: true, blendDuration: 0.42 },
  { id: 'sprint', label: 'Sprint', group: 'Locomotion', source: 'ajian', url: '/ajian-motion/sprint.json', inPlace: true, loop: true, blendDuration: 0.38 },
  { id: 'run-hello', label: 'Run & Wave', group: 'Locomotion', source: 'ajian', url: '/ajian-motion/run-hello.json', inPlace: true, loop: true, blendDuration: 0.45, expression: 'smile' },

  // Directional steps (Ajian Motion, MIT)
  { id: 'forward', label: 'Step Fwd', group: 'Step', source: 'ajian', url: '/ajian-motion/forward.json', inPlace: true, loop: false, blendDuration: 0.42 },
  { id: 'back', label: 'Step Back', group: 'Step', source: 'ajian', url: '/ajian-motion/back.json', inPlace: true, loop: false, blendDuration: 0.42 },
  { id: 'left', label: 'Step Left', group: 'Step', source: 'ajian', url: '/ajian-motion/left.json', inPlace: true, loop: false, blendDuration: 0.42 },
  { id: 'right', label: 'Step Right', group: 'Step', source: 'ajian', url: '/ajian-motion/right.json', inPlace: true, loop: false, blendDuration: 0.42 },

  // Companion VRMA clips (MIT / Apache-2.0) — played via smooth Ajian-style blend
  { id: 'idle-maid', label: 'Cute Maid Idle', group: 'Companion', source: 'vrma', url: '/vrma-clips/idle-maid.vrma', loop: true, inPlace: true, blendDuration: 0.6, expression: null },
  { id: 'relax', label: 'Relax Idle', group: 'Companion', source: 'vrma', url: '/vrma-clips/relax.vrma', loop: true, inPlace: true, blendDuration: 0.6, expression: 'smile' },
  { id: 'idle-sitting', label: 'Sit Idle', group: 'Companion', source: 'vrma', url: '/vrma-clips/idle-sitting.vrma', loop: true, inPlace: true, blendDuration: 0.6, expression: null },
  { id: 'clapping', label: 'Clap', group: 'Companion', source: 'vrma', url: '/vrma-clips/clapping.vrma', loop: false, inPlace: true, blendDuration: 0.42, expression: 'smile' },
  { id: 'blush', label: 'Blush', group: 'Companion', source: 'vrma', url: '/vrma-clips/blush.vrma', loop: false, inPlace: true, blendDuration: 0.48, expression: 'shy' },
  { id: 'thinking', label: 'Think', group: 'Companion', source: 'vrma', url: '/vrma-clips/thinking.vrma', loop: false, inPlace: true, blendDuration: 0.48, expression: null },
  { id: 'surprised', label: 'Surprised', group: 'Companion', source: 'vrma', url: '/vrma-clips/surprised.vrma', loop: false, inPlace: true, blendDuration: 0.36, expression: 'playful' },
  { id: 'lookaround', label: 'Look Around', group: 'Companion', source: 'vrma', url: '/vrma-clips/lookaround.vrma', loop: false, inPlace: true, blendDuration: 0.48, expression: null },
  { id: 'goodbye', label: 'Wave Bye', group: 'Companion', source: 'vrma', url: '/vrma-clips/goodbye.vrma', loop: false, inPlace: true, blendDuration: 0.45, expression: 'smile' },
  { id: 'jump', label: 'Jump', group: 'Companion', source: 'vrma', url: '/vrma-clips/jump.vrma', loop: false, inPlace: true, blendDuration: 0.35, expression: 'smile' },
  { id: 'angry', label: 'Angry', group: 'Companion', source: 'vrma', url: '/vrma-clips/angry.vrma', loop: false, inPlace: true, blendDuration: 0.4, expression: 'angry' },
  { id: 'sad', label: 'Sad', group: 'Companion', source: 'vrma', url: '/vrma-clips/sad.vrma', loop: false, inPlace: true, blendDuration: 0.5, expression: 'sad' },
  { id: 'sleepy', label: 'Sleepy', group: 'Companion', source: 'vrma', url: '/vrma-clips/sleepy.vrma', loop: false, inPlace: true, blendDuration: 0.58, expression: null },
  { id: 'grabbed', label: 'Flustered', group: 'Companion', source: 'vrma', url: '/vrma-clips/grabbed.vrma', loop: true, inPlace: true, blendDuration: 0.45, expression: 'shy' },
];

export const COMPANION_CLIP_MAP = new Map<string, CompanionClipMeta>(
  COMPANION_MOTION_CLIPS.map((c) => [c.id, c])
);

export const VALID_COMPANION_CLIP_IDS = new Set<string>(
  COMPANION_MOTION_CLIPS.map((c) => c.id)
);

export interface AjianRigJson {
  ids: number[];
  parent: number[];
  rest: number[][];
  names: string[];
  bind?: number[][];
}

export interface AjianClipJson {
  duration: number;
  poses: number[][];
}

export interface LoadedVrmaClip {
  id: VrmaClipId;
  duration: number;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  action: THREE.AnimationAction;
  bones: Array<{
    name: string;
    node: THREE.Object3D;
    restWorldQuatInv: THREE.Quaternion;
  }>;
  hipsNode: THREE.Object3D | null;
  restHipsPos: THREE.Vector3;
}

const rigCache: { promise: Promise<AjianRigJson> | null } = { promise: null };
const ajianClipCache = new Map<string, Promise<AjianClipJson | null>>();
const vrmaClipCache = new Map<string, Promise<LoadedVrmaClip | null>>();
const sharedGltfLoader = new GLTFLoader();

const _tmpQ = new THREE.Quaternion();
const _tmpV = new THREE.Vector3();

export function loadAjianRig(): Promise<AjianRigJson> {
  if (!rigCache.promise) {
    rigCache.promise = fetch('/ajian-motion/rig.json').then((r) => {
      if (!r.ok) throw new Error(`Failed to load rig.json (${r.status})`);
      return r.json();
    });
  }
  return rigCache.promise;
}

export function loadAjianClipData(id: string): Promise<AjianClipJson | null> {
  if (!ajianClipCache.has(id)) {
    const meta = COMPANION_CLIP_MAP.get(id);
    const url = meta?.source === 'ajian' ? meta.url : `/ajian-motion/${id}.json`;
    ajianClipCache.set(
      id,
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then((json: AjianClipJson | null) =>
          json && Array.isArray(json.poses) && json.poses.length > 0 && Number.isFinite(json.duration)
            ? json
            : null
        )
        .catch(() => null)
    );
  }
  return ajianClipCache.get(id)!;
}

export function loadVrmaClipData(id: VrmaClipId): Promise<LoadedVrmaClip | null> {
  if (!vrmaClipCache.has(id)) {
    const meta = COMPANION_CLIP_MAP.get(id);
    const url = meta?.url || `/vrma-clips/${id}.vrma`;
    vrmaClipCache.set(
      id,
      (async () => {
        try {
          const gltf = await sharedGltfLoader.loadAsync(url);
          const anim = gltf.animations?.[0];
          if (!anim) return null;

          const json = (gltf.parser as { json?: any }).json;
          const humanBones: Record<string, { node: number }> | undefined =
            json?.extensions?.VRMC_vrm_animation?.humanoid?.humanBones;
          if (!humanBones) return null;

          gltf.scene.updateMatrixWorld(true);
          const bones: LoadedVrmaClip['bones'] = [];
          let hipsNode: THREE.Object3D | null = null;
          const restHipsPos = new THREE.Vector3();

          for (const [boneName, def] of Object.entries(humanBones)) {
            if (typeof def?.node !== 'number') continue;
            try {
              const node = (await gltf.parser.getDependency('node', def.node)) as THREE.Object3D | null;
              if (!node) continue;
              const restWorld = new THREE.Quaternion();
              node.getWorldQuaternion(restWorld);
              bones.push({
                name: boneName,
                node,
                restWorldQuatInv: restWorld.invert(),
              });
              if (boneName === 'hips') {
                hipsNode = node;
                node.getWorldPosition(restHipsPos);
              }
            } catch {
              // ignore unresolvable optional bone
            }
          }

          if (bones.length === 0) return null;
          const mixer = new THREE.AnimationMixer(gltf.scene);
          const action = mixer.clipAction(anim);
          action.play();
          action.paused = true;

          return {
            id,
            duration: Math.max(0.1, anim.duration),
            root: gltf.scene,
            mixer,
            action,
            bones,
            hipsNode,
            restHipsPos,
          };
        } catch {
          return null;
        }
      })()
    );
  }
  return vrmaClipCache.get(id)!;
}

/**
 * Sample a loaded VRMA clip at `timeSec` as world-space rotation deltas
 * relative to the clip's own rest pose. Writes into `outDeltas` without allocating.
 */
export function sampleVrmaWorldDeltas(
  clip: LoadedVrmaClip,
  timeSec: number,
  loop: boolean,
  outDeltas: Map<string, THREE.Quaternion>,
  outHipDeltaY?: { value: number }
): void {
  const t = loop
    ? ((timeSec % clip.duration) + clip.duration) % clip.duration
    : Math.min(clip.duration - 0.0001, Math.max(0, timeSec));

  clip.action.time = t;
  clip.mixer.update(0);
  clip.root.updateMatrixWorld(true);

  for (let i = 0; i < clip.bones.length; i++) {
    const b = clip.bones[i];
    b.node.getWorldQuaternion(_tmpQ);
    let target = outDeltas.get(b.name);
    if (!target) {
      target = new THREE.Quaternion();
      outDeltas.set(b.name, target);
    }
    target.copy(_tmpQ).multiply(b.restWorldQuatInv);
  }

  if (outHipDeltaY && clip.hipsNode) {
    clip.hipsNode.getWorldPosition(_tmpV);
    outHipDeltaY.value = _tmpV.y - clip.restHipsPos.y;
  }
}

export function getAjianCompatibleBoneName(vrmBoneName: string): string {
  return vrmBoneName;
}
