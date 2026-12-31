import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Body, BodyExpression, Pose } from '@livliv-dev/player/body';
import type { HitaishiActionId, HitaishiLoopMotionId } from './hitaishiCatalog';
import {
  COMPANION_CLIP_MAP,
  easeInOutCubic,
  loadAjianClipData,
  loadAjianRig,
  loadVrmaClipData,
  pickNextCuteIdleClip,
  sampleVrmaWorldDeltas,
  type AjianClipJson,
  type AjianRigJson,
  type CompanionClipId,
  type CompanionClipMeta,
  type LoadedVrmaClip,
} from './motionLibrary';

export type FbxCompanionPresetId =
  | 'anime-girl-kawaii'
  | 'cute-anime-girl'
  | 'judy-hopps'
  | 'ranni'
  | 'seolhwa';

interface FbxPresetConfig {
  id: FbxCompanionPresetId;
  label: string;
  url: string;
  accentHex: number;
  targetHeight: number;
  defaultIdle: CompanionClipId;
  materialStyle: 'toon' | 'pbr';
  rigOverride?: 'rigify' | 'judy' | 'none';
  cameraZ?: number;
  lookY?: number;
  faceYawOffset?: number;
}

export const FBX_COMPANION_PRESETS: Record<FbxCompanionPresetId, FbxPresetConfig> = {
  'anime-girl-kawaii': {
    id: 'anime-girl-kawaii',
    label: 'Kawaii Girl',
    url: '/hitaishi-assets/companions/anime-girl-kawaii.fbx',
    accentHex: 0xf472b6,
    targetHeight: 1.62,
    defaultIdle: 'cute-idle',
    materialStyle: 'toon',
    rigOverride: 'rigify',
    cameraZ: 3.05,
    lookY: 0.86,
  },
  'cute-anime-girl': {
    id: 'cute-anime-girl',
    label: 'Cute Girl',
    url: '/hitaishi-assets/companions/cute-anime-girl.fbx',
    accentHex: 0xc084fc,
    targetHeight: 1.6,
    defaultIdle: 'cute-sway',
    materialStyle: 'toon',
    rigOverride: 'rigify',
    cameraZ: 3.05,
    lookY: 0.84,
  },
  'judy-hopps': {
    id: 'judy-hopps',
    label: 'Judy Hopps',
    url: '/hitaishi-assets/companions/judy-hopps.fbx',
    accentHex: 0x60a5fa,
    targetHeight: 1.6,
    defaultIdle: 'cute-bounce',
    materialStyle: 'pbr',
    rigOverride: 'judy',
    cameraZ: 3.12,
    lookY: 0.86,
  },
  ranni: {
    id: 'ranni',
    label: 'Ranni',
    url: '/hitaishi-assets/companions/ranni.fbx',
    accentHex: 0x38bdf8,
    targetHeight: 1.68,
    defaultIdle: 'cute-breathe',
    materialStyle: 'pbr',
    rigOverride: 'none',
    cameraZ: 3.28,
    lookY: 0.9,
  },
  seolhwa: {
    id: 'seolhwa',
    label: 'Seolhwa',
    url: '/hitaishi-assets/companions/seolhwa.fbx',
    accentHex: 0x2dd4bf,
    targetHeight: 1.64,
    defaultIdle: 'cute-idle',
    materialStyle: 'toon',
    rigOverride: 'none',
    cameraZ: 3.08,
    lookY: 0.86,
  },
};

const AJIAN_JOINT_NAMES: string[] = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
  'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
  'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
  'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
  'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
  'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
  'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
  'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
  'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
];

const RETARGET_ORDER: string[] = [...AJIAN_JOINT_NAMES];

const STANDARD_BONE_CANDIDATES: Record<string, string[]> = {
  hips: ['hips', 'pelvis', 'spine', 'mixamorighips', 'bip01pelvis', 'root'],
  spine: ['spine001', 'spine1', 'spine', 'mixamorigspine', 'torso'],
  chest: ['spine003', 'spine002', 'chest', 'upperchest', 'mixamorigspine2', 'mixamorigspine1', 'torso'],
  neck: ['neck', 'spine004', 'spine005', 'mixamorigneck'],
  head: ['head', 'mixamorighead'],
  leftShoulder: ['shoulderl', 'claviclel', 'leftshoulder', 'mixamorigleftshoulder'],
  leftUpperArm: ['upperarml', 'arml', 'leftupperarm', 'mixamorigleftarm'],
  leftLowerArm: ['forearml', 'lowerarml', 'leftlowerarm', 'mixamorigleftforearm'],
  leftHand: ['handl', 'lefthand', 'mixamoriglefthand'],
  rightShoulder: ['shoulderr', 'clavicler', 'rightshoulder', 'mixamorigrightshoulder'],
  rightUpperArm: ['upperarmr', 'armr', 'rightupperarm', 'mixamorigrightarm'],
  rightLowerArm: ['forearmr', 'lowerarmr', 'rightlowerarm', 'mixamorigrightforearm'],
  rightHand: ['handr', 'righthand', 'mixamorigrighthand'],
  leftUpperLeg: ['thighl', 'upperlegl', 'legl', 'leftupperleg', 'mixamorigleftupleg'],
  leftLowerLeg: ['shinl', 'calfl', 'lowerlegl', 'leg2l', 'leftlowerleg', 'mixamorigleftleg'],
  leftFoot: ['footl', 'feetl', 'leftfoot', 'mixamorigleftfoot'],
  leftToes: ['toel', 'toesl', 'lefttoes', 'mixamoriglefttoebase'],
  rightUpperLeg: ['thighr', 'upperlegr', 'legr', 'rightupperleg', 'mixamorigrightupleg'],
  rightLowerLeg: ['shinr', 'calfr', 'lowerlegr', 'leg2r', 'rightlowerleg', 'mixamorigrightleg'],
  rightFoot: ['footr', 'feetr', 'rightfoot', 'mixamorigrightfoot'],
  rightToes: ['toer', 'toesr', 'righttoes', 'mixamorigrighttoebase'],
  leftIndexProximal: ['findex01l', 'indexfingerl', 'mixamoriglefthandindex1'],
  leftIndexIntermediate: ['findex02l', 'indexfingerl001', 'mixamoriglefthandindex2'],
  leftIndexDistal: ['findex03l', 'indexfingerl002', 'mixamoriglefthandindex3'],
  leftMiddleProximal: ['fmiddle01l', 'middlefingerl', 'mixamoriglefthandmiddle1'],
  leftMiddleIntermediate: ['fmiddle02l', 'middlefingerl001', 'mixamoriglefthandmiddle2'],
  leftMiddleDistal: ['fmiddle03l', 'middlefingerl002', 'mixamoriglefthandmiddle3'],
  leftRingProximal: ['fring01l', 'ringfingerl', 'mixamoriglefthandring1'],
  leftRingIntermediate: ['fring02l', 'ringfingerl001', 'mixamoriglefthandring2'],
  leftRingDistal: ['fring03l', 'ringfingerl002', 'mixamoriglefthandring3'],
  leftLittleProximal: ['fpinky01l', 'littlefingerl', 'mixamoriglefthandpinky1'],
  leftLittleIntermediate: ['fpinky02l', 'littlefingerl001', 'mixamoriglefthandpinky2'],
  leftLittleDistal: ['fpinky03l', 'littlefingerl002', 'mixamoriglefthandpinky3'],
  leftThumbMetacarpal: ['thumb01l', 'thumbfingerl', 'mixamoriglefthandthumb1'],
  leftThumbProximal: ['thumb02l', 'thumbfingerl001', 'mixamoriglefthandthumb2'],
  leftThumbDistal: ['thumb03l', 'thumbfingerl002', 'mixamoriglefthandthumb3'],
  rightIndexProximal: ['findex01r', 'indexfingerr', 'mixamorigrighthandindex1'],
  rightIndexIntermediate: ['findex02r', 'indexfingerr001', 'mixamorigrighthandindex2'],
  rightIndexDistal: ['findex03r', 'indexfingerr002', 'mixamorigrighthandindex3'],
  rightMiddleProximal: ['fmiddle01r', 'middlefingerr', 'mixamorigrighthandmiddle1'],
  rightMiddleIntermediate: ['fmiddle02r', 'middlefingerr001', 'mixamorigrighthandmiddle2'],
  rightMiddleDistal: ['fmiddle03r', 'middlefingerr002', 'mixamorigrighthandmiddle3'],
  rightRingProximal: ['fring01r', 'ringfingerr', 'mixamorigrighthandring1'],
  rightRingIntermediate: ['fring02r', 'ringfingerr001', 'mixamorigrighthandring2'],
  rightRingDistal: ['fring03r', 'ringfingerr002', 'mixamorigrighthandring3'],
  rightLittleProximal: ['fpinky01r', 'littlefingerr', 'mixamorigrighthandpinky1'],
  rightLittleIntermediate: ['fpinky02r', 'littlefingerr001', 'mixamorigrighthandpinky2'],
  rightLittleDistal: ['fpinky03r', 'littlefingerr002', 'mixamorigrighthandpinky3'],
  rightThumbMetacarpal: ['thumb01r', 'thumbfingerr', 'mixamorigrighthandthumb1'],
  rightThumbProximal: ['thumb02r', 'thumbfingerr001', 'mixamorigrighthandthumb2'],
  rightThumbDistal: ['thumb03r', 'thumbfingerr002', 'mixamorigrighthandthumb3'],
};

const JUDY_HOPPS_BONES: Record<string, string> = {
  hips: 'Bone008',
  spine: 'Bone001',
  chest: 'Bone003',
  neck: 'Bone005',
  head: 'Bone007',
  leftShoulder: 'Bone023',
  leftUpperArm: 'Bone024',
  leftLowerArm: 'Bone025',
  leftHand: 'Bone026',
  rightShoulder: 'Bone127',
  rightUpperArm: 'Bone128',
  rightLowerArm: 'Bone129',
  rightHand: 'Bone130',
  leftUpperLeg: 'Bone010',
  leftLowerLeg: 'Bone011',
  leftFoot: 'Bone012',
  rightUpperLeg: 'Bone114',
  rightLowerLeg: 'Bone115',
  rightFoot: 'Bone116',
};

const LEFT_ARM_CHAIN_RE = /^(leftUpperArm|leftLowerArm|leftHand|leftIndex|leftMiddle|leftRing|leftLittle|leftThumb)/;
const RIGHT_ARM_CHAIN_RE = /^(rightUpperArm|rightLowerArm|rightHand|rightIndex|rightMiddle|rightRing|rightLittle|rightThumb)/;

const fbxCache = new Map<string, Promise<THREE.Group>>();

function loadCachedFbx(url: string): Promise<THREE.Group> {
  if (!fbxCache.has(url)) {
    const loader = new FBXLoader();
    fbxCache.set(url, loader.loadAsync(url));
  }
  return fbxCache.get(url)!;
}

function normalizeBoneKey(s: string): string {
  return s.toLowerCase().replace(/[\s._:-]+/g, '');
}

function makeToonGradientMap(): THREE.DataTexture {
  // Smooth 4-band anime cel ramp: keeps shadow regions bright & pastel instead of dark/muddy
  const ramp = new Uint8Array([
    182, 182, 188, 255,
    214, 214, 218, 255,
    240, 240, 242, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(ramp, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** True only when an FBX material texture actually loaded valid image pixels (never missing E:\ paths). */
function hasValidTextureImage(mat: THREE.Material | undefined): THREE.Texture | null {
  const std = mat as THREE.MeshStandardMaterial | THREE.MeshPhongMaterial | undefined;
  const tex = std?.map;
  if (!tex || !tex.image) return null;
  const img = tex.image as { width?: number; naturalWidth?: number; videoWidth?: number };
  const w = img.naturalWidth || img.width || img.videoWidth || 0;
  return w > 0 ? tex : null;
}

function buildStyledMaterial(
  preset: FbxCompanionPresetId,
  meshName: string,
  matName: string,
  origMat: THREE.Material | undefined,
  gradientMap: THREE.DataTexture
): THREE.Material {
  const m = meshName.toLowerCase();
  const n = matName.toLowerCase();

  const validTex = hasValidTextureImage(origMat);
  if (validTex) {
    validTex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshToonMaterial({ map: validTex, gradientMap, side: THREE.DoubleSide });
  }

  // Dark outline helper slots (only used when geometry groups actually assign them)
  if (n.includes('outline')) {
    return new THREE.MeshBasicMaterial({ color: 0x2a1a24, side: THREE.BackSide });
  }

  const toon = (
    color: number,
    side: THREE.Side = THREE.DoubleSide,
    extra?: Partial<THREE.MeshToonMaterialParameters>
  ) => new THREE.MeshToonMaterial({ color, gradientMap, side, vertexColors: false, ...extra });

  const pbr = (
    color: number,
    roughness = 0.58,
    metalness = 0.05,
    emissive = 0x000000,
    emissiveIntensity = 0,
    extra?: Partial<THREE.MeshStandardMaterialParameters>
  ) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
      side: THREE.DoubleSide,
      vertexColors: false,
      ...extra,
    });

  if (preset === 'anime-girl-kawaii') {
    if (m.includes('eyelash') || m.includes('eye_line') || m.includes('eye line') || m.includes('eyebrow') || m.includes('nose')) {
      return toon(0x3a2330);
    }
    if (m.includes('eye')) return toon(0x3b82f6);
    if (m.includes('headband')) return toon(0xfb7185);
    if (m.includes('hair')) return toon(0xf48fb1);
    if (m.includes('t-shirt') || m.includes('shirt')) return toon(0xfffaf6);
    if (m.includes('jean') || m.includes('short')) return toon(0x5279b8);
    if (m.includes('bag')) return toon(0x7c4a3e);
    if (m.includes('mule') || m.includes('shoe') || m.includes('heel')) return toon(0x4a2f2a);
    return toon(0xfde2d4);
  }

  if (preset === 'cute-anime-girl') {
    if (m.includes('eyelash') || m.includes('eyebrow') || m.includes('face_detail') || m.includes('face detail')) {
      return toon(0x332238);
    }
    if (m.includes('eye')) return toon(0x818cf8);
    if (m.includes('hair')) return toon(0xc4b5fd);
    if (m.includes('sock')) return toon(0xf8fafc);
    if (m.includes('shoe')) return toon(0x6d507a);
    if (m.includes('sweatshirt')) return toon(0xfce7f3);
    if (n.includes('shoe')) return toon(0x6d507a);
    if (n.includes('clothes')) return toon(0xfce7f3);
    return toon(0xfde4da);
  }

  if (preset === 'judy-hopps') {
    const stdOrig = origMat as THREE.MeshStandardMaterial | THREE.MeshPhongMaterial | undefined;
    const col = stdOrig?.color ? stdOrig.color.clone() : new THREE.Color(0x9b8a7d);
    if (n.includes('iris')) return pbr(col.getHex(), 0.22, 0.08, col.getHex(), 0.35);
    if (n.includes('pupil') || n === 'material') return pbr(0x111116, 0.2, 0.1);
    if (n.includes('teeth')) return pbr(0xf5f2eb, 0.4, 0.0);
    if (n.includes('eyes')) return pbr(0xf8fafc, 0.18, 0.02);
    if (n.includes('eyelash') || n.includes('claws')) return pbr(0x1e1b22, 0.52, 0.05);
    if (n.includes('mouth') || n.includes('eyeborder')) return pbr(col.getHex(), 0.5, 0.0);
    // Keep pants & jacket pushed cleanly in front of inner leg mesh to eliminate white poke-through
    if (m.includes('pants') || n.includes('material.005')) {
      return pbr(0x1e293b, 0.58, 0.12, 0x000000, 0, {
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
    }
    if (m.includes('jacket') || n.includes('material.002')) {
      return pbr(0x3f4c8f, 0.55, 0.08, 0x000000, 0, {
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
    }
    if (n.includes('material.003')) return pbr(0x131d2c, 0.55, 0.18);
    if (n.includes('material.004')) return pbr(0xe2e8f0, 0.5, 0.05);
    return pbr(0xe5e0de, 0.82, 0.0);
  }

  if (preset === 'ranni') {
    if (m.includes('eyeball') || n.includes('eyesgreen')) {
      return pbr(0x67e8f9, 0.18, 0.05, 0x22d3ee, 0.78);
    }
    if (m.includes('eyelash') || m.includes('eyebrow')) return pbr(0x1e293b, 0.7, 0.0);
    if (n.includes('hairsrannifresnel') || n.includes('headrannifresnel')) {
      return pbr(0x7dd3fc, 0.35, 0.1, 0x38bdf8, 0.35, {
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
    }
    if (n.includes('hairsranni') || m.includes('hair')) return pbr(0xcfe4fb, 0.62, 0.08, 0x1e3a5f, 0.12);
    if (n.includes('furs') || m === 'mesh' || m === 'mesh001' || m === 'plane007') {
      return pbr(0xc2cedf, 0.9, 0.0, 0x334155, 0.08);
    }
    if (n.includes('clothes') || m.includes('hat') || m.includes('top') || m.includes('skirt') || m.includes('belt') || m.includes('collar') || m.includes('ribbon') || m.includes('crown')) {
      return pbr(0x27355c, 0.64, 0.18, 0x0f172a, 0.12);
    }
    if (m.includes('teeth')) return pbr(0xe2e8f0, 0.5, 0.0);
    if (m.includes('tongue')) return pbr(0x94a3b8, 0.6, 0.0);
    // Porcelain blue skin (HeadRanni / BodyRanni)
    return pbr(0xbdd5ec, 0.48, 0.05, 0x1e3a5f, 0.08);
  }

  // seolhwa — tasteful ivory/porcelain/slate-teal Granado Espada summer styling (no flat neon mannequin)
  if (n.includes('object_2.001')) return toon(0xfafafa); // tooth
  if (n.includes('object_1_p_1.003') || n.includes('object_1_p_2.003')) return toon(0xf8dccb); // face skin
  if (n.includes('object_1_p_1.002') || n.includes('object_1_p_2.002') || n.includes('object_1_p_3.002')) {
    return toon(0x2a243b); // dark hair
  }
  if (n.includes('object_2_p_1.001')) return toon(0xf4efe8); // alabaster pearl summer dress
  if (n.includes('object_2_p_2.001')) return toon(0x3a6475); // refined muted slate-teal summer trim
  return toon(0xf8dccb); // warm skin matching face across torso, arms & legs
}

interface BoundBone {
  stdName: string;
  bones: THREE.Object3D[];
  restLocalQuats: THREE.Quaternion[];
  restWorldQuat: THREE.Quaternion;
  tPoseWorldQuat: THREE.Quaternion;
  ajianWorldQuat: THREE.Quaternion;
  isHead?: boolean;
  isChest?: boolean;
}

interface SecondaryBone {
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  phase: number;
  amp: number;
}

interface MorphRef {
  mesh: THREE.SkinnedMesh | THREE.Mesh;
  index: number;
}

const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qDesiredWorld = new THREE.Quaternion();
const _qHeadAdd = new THREE.Quaternion();
const _qY180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _qY180Inv = _qY180.clone().invert();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vL = new THREE.Vector3();
const _vR = new THREE.Vector3();

export class UniversalFbxAjianBody implements Body {
  readonly id: string;
  readonly format = '3d-fbx-ajian' as const;
  private readonly cfg: FbxPresetConfig;
  private readonly onClipChange?: (clipId: CompanionClipId | null) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private stageRoot: THREE.Group | null = null;
  private modelRoot: THREE.Group | null = null;
  private glowRingMat: THREE.MeshBasicMaterial | null = null;
  private toonGradient: THREE.DataTexture | null = null;
  private isSoftwareGl = false;

  private boundBones: BoundBone[] = [];
  private secondaryBones: SecondaryBone[] = [];
  private hipsBones: THREE.Object3D[] = [];
  private restHipsPositions: THREE.Vector3[] = [];
  private headWorldY = 1.48;
  private isRigged = false;

  private morphs = new Map<string, MorphRef[]>();

  private ajianRig: AjianRigJson | null = null;
  private ajianLocalQ: THREE.Quaternion[] = [];
  private ajianWorldQ: THREE.Quaternion[] = [];

  private activeClipMeta: CompanionClipMeta | null = null;
  private activeVrma: LoadedVrmaClip | null = null;
  private activeAjian: AjianClipJson | null = null;
  private activeClipTime = 0;
  private activeClipLoop = true;
  private isDefaultIdleClip = true;
  private loopMotion: HitaishiLoopMotionId = 'idle';

  private elapsed = 0;
  private nextBlinkAt = 2.6;
  private blinkTimer = -1;
  private orbitYawTarget = 0;
  private orbitYawCurrent = 0;
  private currentGlowColor = new THREE.Color();
  private targetGlowColor = new THREE.Color();
  private readonly _deltas = new Map<string, THREE.Quaternion>();
  private readonly _poseBuf = new Array<number>(207).fill(0);
  private readonly _hipDeltaY = { value: 0 };
  private _disposed = false;
  private _returningToIdle = false;
  private readonly _prevQuats = new Map<string, THREE.Quaternion>();
  private clipBlendAlpha = 1;
  private clipBlendDuration = 0.52;
  private nextIdleCycleAt = 9.5;
  private readonly _blendTargetQ = new THREE.Quaternion();

  constructor(presetId: FbxCompanionPresetId, onClipChange?: (clipId: CompanionClipId | null) => void) {
    this.cfg = FBX_COMPANION_PRESETS[presetId];
    this.id = `fbx-ajian-${presetId}`;
    this.onClipChange = onClipChange;
  }

  get expressions(): BodyExpression[] {
    return [
      { id: 'smile', label: 'Happy' },
      { id: 'shy', label: 'Shy' },
      { id: 'playful', label: 'Playful' },
      { id: 'angry', label: 'Fiery' },
      { id: 'sad', label: 'Sad' },
    ];
  }

  context(): WebGL2RenderingContext | null {
    return (this.renderer?.getContext() as WebGL2RenderingContext | null) || null;
  }

  head(): { x: number; y: number; rx: number; ry: number } {
    return { x: 0.5, y: 0.24, rx: 0.14, ry: 0.16 };
  }

  setOrbitYawDelta(deltaRad: number): void {
    this.orbitYawTarget += deltaRad;
  }

  resetOrbitYaw(): void {
    this.orbitYawTarget = 0;
  }

  setLoopMotion(loop: HitaishiLoopMotionId): void {
    this.loopMotion = loop;
    if (!this.isRigged) return;
    if (loop === 'wave') void this.playClip('goodbye', true);
    else if (loop === 'think') void this.playClip('thinking', true);
    else if (loop === 'groove') void this.playClip('clapping', true);
    else if (loop === 'idle' && !this.isDefaultIdleClip && this.activeClipLoop) {
      void this.playDefaultIdle();
    }
  }

  triggerGesture(id: HitaishiActionId): void {
    if (!this.isRigged) return;
    if (id === 'wave') void this.playClip('06-wave', false);
    else if (id === 'cheer') void this.playClip('clapping', false);
    else if (id === 'think') void this.playClip('thinking', false);
    else if (id === 'shy') void this.playClip('blush', false);
    else if (id === 'hop') void this.playClip('jump', false);
    else if (id === 'groove') void this.playClip('run-hello', true);
    else if (id === 'tilt') void this.playClip('lookaround', false);
  }

  async playDefaultIdle(nextIdleId?: CompanionClipId): Promise<void> {
    if (!this.isRigged) return;
    const id = nextIdleId || this.cfg.defaultIdle || 'cute-idle';
    this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5.5;
    await this.playClip(id, true, true);
  }

  async playClip(clipId: CompanionClipId | null, forceLoop?: boolean, asDefaultIdle = false): Promise<boolean> {
    if (!this.isRigged) {
      this.onClipChange?.(null);
      return false;
    }
    if (!clipId) {
      await this.playDefaultIdle();
      return true;
    }
    const meta = COMPANION_CLIP_MAP.get(clipId);
    if (!meta) return false;

    for (let i = 0; i < this.boundBones.length; i++) {
      const b = this.boundBones[i];
      if (!b.bones[0]) continue;
      let prev = this._prevQuats.get(b.stdName);
      if (!prev) {
        prev = new THREE.Quaternion();
        this._prevQuats.set(b.stdName, prev);
      }
      prev.copy(b.bones[0].quaternion);
    }

    if (meta.source === 'vrma') {
      const vrma = await loadVrmaClipData(clipId as any);
      if (!vrma || this._disposed) return false;
      this.activeVrma = vrma;
      this.activeAjian = null;
    } else {
      const ajian = await loadAjianClipData(clipId);
      if (!ajian || this._disposed) return false;
      this.activeAjian = ajian;
      this.activeVrma = null;
    }

    this.activeClipMeta = meta;
    this.activeClipTime = 0;
    this.activeClipLoop = forceLoop ?? Boolean(meta.loop);
    this.isDefaultIdleClip = asDefaultIdle;
    this._returningToIdle = false;
    this.clipBlendDuration = meta.blendDuration ?? 0.5;
    this.clipBlendAlpha = 0;
    this.onClipChange?.(asDefaultIdle ? null : clipId);
    return true;
  }

  attach(canvas: HTMLCanvasElement): void {
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(probe.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = this.cfg.materialStyle === 'pbr' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.toneMappingExposure = this.cfg.materialStyle === 'pbr' ? 1.18 : 1.0;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();

    // Studio RoomEnvironment reflection so PBR models (Ranni, Judy) never look flat or dark
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {}

    if (this.cfg.materialStyle === 'pbr') {
      scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.55));
      const key = new THREE.DirectionalLight(0xfffaf2, 1.65);
      key.position.set(1.8, 3.2, 3.2);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xc7d2fe, 0.95);
      fill.position.set(-2.4, 1.6, 2.2);
      scene.add(fill);
    } else {
      scene.add(new THREE.HemisphereLight(0xffffff, 0x4b4263, 1.2));
      const key = new THREE.DirectionalLight(0xfffcf8, 0.62);
      key.position.set(1.8, 3.2, 3.2);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xfaf5ff, 0.36);
      fill.position.set(-2.2, 1.4, 2.2);
      scene.add(fill);
    }

    const rim = new THREE.DirectionalLight(this.cfg.accentHex, 0.72);
    rim.position.set(0.0, 2.2, -2.6);
    scene.add(rim);

    const camZ = this.cfg.cameraZ ?? 3.1;
    const camera = new THREE.PerspectiveCamera(34, 9 / 16, 0.08, 30);
    camera.position.set(0, 1.0, camZ);

    const stageRoot = new THREE.Group();
    scene.add(stageRoot);

    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.75),
      new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.004;
    stageRoot.add(shadowDisc);

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.74, 0.028, 48),
      new THREE.MeshStandardMaterial({ color: 0x16141f, roughness: 0.42, metalness: 0.35 })
    );
    plinth.position.y = -0.014;
    stageRoot.add(plinth);

    const glowRingMat = new THREE.MeshBasicMaterial({
      color: this.cfg.accentHex,
      transparent: true,
      opacity: 0.65,
    });
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.685, 0.715, 64), glowRingMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.003;
    stageRoot.add(glowRing);

    this.currentGlowColor.setHex(this.cfg.accentHex);
    this.targetGlowColor.setHex(this.cfg.accentHex);
    this.toonGradient = makeToonGradientMap();

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.stageRoot = stageRoot;
    this.glowRingMat = glowRingMat;
  }

  private resolveBones(rawBones: Map<string, THREE.Object3D[]>, stdName: string, swapLR: boolean): THREE.Object3D[] {
    let effective = stdName;
    if (swapLR) {
      if (stdName.startsWith('left')) effective = 'right' + stdName.slice(4);
      else if (stdName.startsWith('right')) effective = 'left' + stdName.slice(5);
    }

    if (this.cfg.rigOverride === 'judy') {
      const target = JUDY_HOPPS_BONES[effective];
      return target ? rawBones.get(normalizeBoneKey(target)) || [] : [];
    }

    const candidates = STANDARD_BONE_CANDIDATES[effective];
    if (!candidates) return [];
    for (const c of candidates) {
      const found = rawBones.get(normalizeBoneKey(c));
      if (found && found.length > 0) return found;
    }
    return [];
  }

  async load(_files?: Map<string, Blob>): Promise<{ name: string; expressions: BodyExpression[] }> {
    const emptyResult = { name: this.cfg.label, expressions: this.expressions };
    if (!this.stageRoot || !this.renderer) return emptyResult;

    const [baseFbx, ajianRig] = await Promise.all([
      loadCachedFbx(this.cfg.url),
      loadAjianRig(),
    ]);

    if (this._disposed || !this.stageRoot) return emptyResult;

    this.ajianRig = ajianRig;
    this.ajianLocalQ = ajianRig.parent.map(() => new THREE.Quaternion());
    this.ajianWorldQ = ajianRig.parent.map(() => new THREE.Quaternion());

    const clone = SkeletonUtils.clone(baseFbx) as THREE.Group;
    const modelRoot = new THREE.Group();
    modelRoot.add(clone);
    this.stageRoot.add(modelRoot);
    this.modelRoot = modelRoot;

    // Collect arrays of bones per normalized name (fixes Judy Hopps's duplicate Bone008/Bone024 skeleton copies!)
    const rawBones = new Map<string, THREE.Object3D[]>();
    this.morphs.clear();
    this.secondaryBones = [];
    const visibleMeshes: THREE.Object3D[] = [];
    const gradientMap = this.toonGradient || makeToonGradientMap();

    clone.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || (!((obj as THREE.Mesh).isMesh) && obj.name)) {
        const k = normalizeBoneKey(obj.name);
        let list = rawBones.get(k);
        if (!list) {
          list = [];
          rawBones.set(k, list);
        }
        list.push(obj);
      }

      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (/^cube(\.\d+)?$/i.test(mesh.name)) {
        mesh.visible = false;
        return;
      }

      visibleMeshes.push(mesh);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;

      // CRITICAL FIX #1: Three.js WebGLRenderer silently skips ANY mesh that has an Array
      // of materials AND geometry.groups.length === 0! Pick the single primary non-outline/
      // non-emission material when groups are empty so Kawaii Girl & Cute Girl render 100%!
      const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const hasGroups = Boolean(mesh.geometry.groups && mesh.geometry.groups.length > 0);
      if (hasGroups && Array.isArray(mesh.material)) {
        mesh.material = origMats.map((m) =>
          buildStyledMaterial(this.cfg.id, mesh.name || '', m?.name || '', m, gradientMap)
        );
      } else {
        const primary =
          origMats.find((m) => {
            const nm = (m?.name || '').toLowerCase();
            return !nm.includes('outline') && !nm.includes('emission');
          }) || origMats[0];
        mesh.material = buildStyledMaterial(
          this.cfg.id,
          mesh.name || '',
          primary?.name || '',
          primary,
          gradientMap
        );
      }

      // Hide Ranni's Fresnel shell slightly behind alpha or render order so her eyes/face stay crystal clear
      if (this.cfg.id === 'ranni' && (mesh.name || '').toLowerCase().includes('fresnel')) {
        mesh.renderOrder = 3;
      }

      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        for (const [k, idx] of Object.entries(mesh.morphTargetDictionary)) {
          const lk = k.toLowerCase().trim();
          let list = this.morphs.get(lk);
          if (!list) {
            list = [];
            this.morphs.set(lk, list);
          }
          list.push({ mesh, index: idx });
        }
      }
    });

    // Normalize scale & ground position
    modelRoot.updateMatrixWorld(true);
    const bbox = new THREE.Box3();
    for (const m of visibleMeshes) bbox.expandByObject(m);
    if (bbox.isEmpty()) bbox.setFromObject(clone);
    const size = new THREE.Vector3();
    bbox.getSize(size);
    const scale = size.y > 0.001 ? this.cfg.targetHeight / size.y : 1;
    clone.scale.setScalar(scale);

    // Orient facing +Z camera
    modelRoot.updateMatrixWorld(true);
    const headBone =
      this.cfg.rigOverride === 'judy'
        ? rawBones.get('bone007')?.[0]
        : rawBones.get('head')?.[0] || rawBones.get('mixamorighead')?.[0];
    const eyeL = rawBones.get('eyel')?.[0] || rawBones.get('eye')?.[0];
    const eyeR = rawBones.get('eyer')?.[0] || rawBones.get('eye001')?.[0];
    if (this.cfg.faceYawOffset) {
      clone.rotation.y += this.cfg.faceYawOffset;
    } else if (headBone && eyeL && eyeR) {
      headBone.getWorldPosition(_vA);
      eyeL.getWorldPosition(_vB);
      eyeR.getWorldPosition(_vC);
      if ((_vB.z + _vC.z) * 0.5 < _vA.z - 0.002) {
        clone.rotation.y = Math.PI;
      }
    }

    modelRoot.updateMatrixWorld(true);
    const groundedBox = new THREE.Box3();
    for (const m of visibleMeshes) groundedBox.expandByObject(m);
    if (groundedBox.isEmpty()) groundedBox.setFromObject(clone);
    const center = new THREE.Vector3();
    groundedBox.getCenter(center);
    clone.position.x -= center.x;
    clone.position.z -= center.z;
    clone.position.y -= groundedBox.min.y;
    modelRoot.updateMatrixWorld(true);

    // Verify L/R facing so arms & legs never mirror
    let swapLR = false;
    if (this.cfg.rigOverride !== 'none') {
      const probeL = this.resolveBones(rawBones, 'leftUpperArm', false)[0];
      const probeR = this.resolveBones(rawBones, 'rightUpperArm', false)[0];
      if (probeL && probeR) {
        probeL.getWorldPosition(_vA);
        probeR.getWorldPosition(_vB);
        if (_vA.x < _vB.x) swapLR = true;
      }
    }

    this.boundBones = [];
    this.hipsBones = [];
    this.restHipsPositions = [];
    const seenBoneObjects = new Set<THREE.Object3D>();
    if (this.cfg.rigOverride !== 'none') {
      const armLBone = this.resolveBones(rawBones, 'leftUpperArm', swapLR)[0];
      const forearmLBone = this.resolveBones(rawBones, 'leftLowerArm', swapLR)[0];
      const armRBone = this.resolveBones(rawBones, 'rightUpperArm', swapLR)[0];
      const forearmRBone = this.resolveBones(rawBones, 'rightLowerArm', swapLR)[0];

      const qAtoT_L = new THREE.Quaternion();
      const qAtoT_R = new THREE.Quaternion();
      const qAtoAjian_L = new THREE.Quaternion();
      const qAtoAjian_R = new THREE.Quaternion();

      if (armLBone && forearmLBone) {
        armLBone.getWorldPosition(_vA);
        forearmLBone.getWorldPosition(_vB);
        _vL.copy(_vB).sub(_vA).normalize();
        if (_vL.lengthSq() > 0.001) {
          qAtoT_L.setFromUnitVectors(_vL, _vC.set(1, 0, 0));
          qAtoAjian_L.setFromUnitVectors(_vL, _vC.set(0.48, -0.87, 0.16).normalize());
        }
      }
      if (armRBone && forearmRBone) {
        armRBone.getWorldPosition(_vA);
        forearmRBone.getWorldPosition(_vB);
        _vR.copy(_vB).sub(_vA).normalize();
        if (_vR.lengthSq() > 0.001) {
          qAtoT_R.setFromUnitVectors(_vR, _vC.set(-1, 0, 0));
          qAtoAjian_R.setFromUnitVectors(_vR, _vC.set(-0.48, -0.87, 0.16).normalize());
        }
      }

      for (const stdName of RETARGET_ORDER) {
        const bones = this.resolveBones(rawBones, stdName, swapLR).filter((b) => !seenBoneObjects.has(b));
        if (bones.length === 0) continue;
        bones.forEach((b) => seenBoneObjects.add(b));

        const primaryBone = bones[0];
        const restLocalQuats = bones.map((b) => b.quaternion.clone());
        const restWorldQuat = new THREE.Quaternion();
        primaryBone.getWorldQuaternion(restWorldQuat);

        const isLeftChain = LEFT_ARM_CHAIN_RE.test(stdName);
        const isRightChain = RIGHT_ARM_CHAIN_RE.test(stdName);

        const tPoseWorldQuat = isLeftChain
          ? qAtoT_L.clone().multiply(restWorldQuat)
          : isRightChain
            ? qAtoT_R.clone().multiply(restWorldQuat)
            : restWorldQuat.clone();

        const ajianWorldQuat = isLeftChain
          ? qAtoAjian_L.clone().multiply(restWorldQuat)
          : isRightChain
            ? qAtoAjian_R.clone().multiply(restWorldQuat)
            : restWorldQuat.clone();

        this.boundBones.push({
          stdName,
          bones,
          restLocalQuats,
          restWorldQuat,
          tPoseWorldQuat,
          ajianWorldQuat,
          isHead: stdName === 'head',
          isChest: stdName === 'chest',
        });
        if (stdName === 'hips') {
          this.hipsBones = bones;
          this.restHipsPositions = bones.map((b) => b.position.clone());
        }
      }
    }

    this.isRigged = this.boundBones.length >= 10;

    if (headBone) {
      headBone.getWorldPosition(_vA);
      this.headWorldY = Math.max(1.15, _vA.y);
    }

    let idx = 0;
    rawBones.forEach((boneList, key) => {
      const isSecondary =
        /hair|skirt|ribbon|cape|ear|tail|pigtail/.test(key) ||
        (this.cfg.rigOverride === 'judy' && /^bone(039|042|199|200|201)$/.test(key));
      if (!isSecondary) return;
      for (const bone of boneList) {
        if (seenBoneObjects.has(bone)) continue;
        this.secondaryBones.push({
          bone,
          restLocalQuat: bone.quaternion.clone(),
          phase: idx * 0.62,
          amp: this.cfg.rigOverride === 'judy' ? 0.042 : 0.02,
        });
      }
      idx++;
    });

    if (this.isRigged) {
      await this.playDefaultIdle();
    }

    return { name: this.cfg.label, expressions: this.expressions };
  }

  private setMorphMatch(patterns: RegExp[], weight: number): void {
    const clamped = Math.max(0, Math.min(1, weight));
    this.morphs.forEach((refs, key) => {
      if (!patterns.some((re) => re.test(key))) return;
      for (let i = 0; i < refs.length; i++) {
        const r = refs[i];
        if (r.mesh.morphTargetInfluences) {
          r.mesh.morphTargetInfluences[r.index] = clamped;
        }
      }
    });
  }

  private sampleAjianDeltasInto(clip: AjianClipJson, timeSec: number): void {
    const n = clip.poses.length;
    const dur = Math.max(0.001, clip.duration);
    const u = Math.max(0, Math.min(1, timeSec / dur)) * (n - 1);
    const i0 = Math.min(Math.max(0, n - 2), Math.floor(u));
    const i1 = Math.min(n - 1, i0 + 1);
    const t = u - i0;
    const a = clip.poses[i0];
    const b = clip.poses[i1];

    for (let i = 0; i < a.length; i++) {
      this._poseBuf[i] = a[i] + (b[i] - a[i]) * t;
    }

    const rig = this.ajianRig;
    if (rig && this.ajianLocalQ.length === rig.parent.length) {
      for (let r = 0; r < this.ajianLocalQ.length; r++) this.ajianLocalQ[r].identity();
      for (let j = 0; j < AJIAN_JOINT_NAMES.length; j++) {
        const rigNode = rig.ids[j];
        if (rigNode === undefined || rigNode < 0 || rigNode >= this.ajianLocalQ.length) continue;
        const base = 3 + j * 4;
        _q0.set(a[base], a[base + 1], a[base + 2], a[base + 3]).normalize();
        _q1.set(b[base], b[base + 1], b[base + 2], b[base + 3]).normalize();
        if (_q0.dot(_q1) < 0) _q1.set(-_q1.x, -_q1.y, -_q1.z, -_q1.w);
        this.ajianLocalQ[rigNode].copy(_q0).slerp(_q1, t).normalize();
      }

      for (let r = 0; r < rig.parent.length; r++) {
        const pid = rig.parent[r];
        if (pid >= 0 && pid < this.ajianWorldQ.length) {
          this.ajianWorldQ[r].copy(this.ajianWorldQ[pid]).multiply(this.ajianLocalQ[r]);
        } else {
          this.ajianWorldQ[r].copy(this.ajianLocalQ[r]);
        }
      }

      for (let j = 0; j < AJIAN_JOINT_NAMES.length; j++) {
        const name = AJIAN_JOINT_NAMES[j];
        const rigNode = rig.ids[j];
        let out = this._deltas.get(name);
        if (!out) {
          out = new THREE.Quaternion();
          this._deltas.set(name, out);
        }
        if (rigNode >= 0 && rigNode < this.ajianWorldQ.length) {
          out.copy(this.ajianWorldQ[rigNode]);
          out.premultiply(_qY180).multiply(_qY180Inv);
        } else {
          out.identity();
        }
      }
    }

    this._hipDeltaY.value = (this._poseBuf[1] - (clip.poses[0]?.[1] || 0)) * 0.55;
  }

  render(canvas: HTMLCanvasElement, pose: Pose, w: number, h: number, dt: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.stageRoot) return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.elapsed += safeDt;

    if (canvas.width !== w || canvas.height !== h) {
      this.renderer.setSize(w, h, false);
    }
    const aspect = Math.max(0.35, w / Math.max(1, h));
    this.camera.aspect = aspect;

    const baseZ = this.cfg.cameraZ ?? 3.1;
    const zoom = Math.max(0.65, Math.min(1.6, pose.move?.s || 1));
    const portraitFactor = aspect < 0.78 ? Math.min(1.38, 0.78 / aspect) : 1;
    const targetCamZ = (baseZ / Math.sqrt(zoom)) * portraitFactor;
    const targetCamY = 0.96 - (pose.move?.y || 0) * 0.25;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 7, safeDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 7, safeDt);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, -(pose.move?.x || 0) * 0.65, 7, safeDt);
    this.camera.lookAt(0, this.cfg.lookY ?? Math.min(this.headWorldY - 0.56, 0.88), 0);
    this.camera.updateProjectionMatrix();

    this.orbitYawCurrent = THREE.MathUtils.damp(this.orbitYawCurrent, this.orbitYawTarget, 9, safeDt);
    this.stageRoot.rotation.y = this.orbitYawCurrent + (this.isRigged ? 0 : Math.sin(this.elapsed * 0.48) * 0.16);

    const P = pose.params || ({} as any);
    const expr = pose.expr || {};
    const smileW = Math.max(Number(expr.smile || 0), Number(P.smile || 0) * 0.65);
    const shyW = Number(expr.shy || 0);
    const angryW = Number(expr.angry || 0);
    const sadW = Number(expr.sad || 0);
    const mouthOpen = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));

    if (this.isRigged) {
      if (this.isDefaultIdleClip && this.elapsed >= this.nextIdleCycleAt) {
        void this.playDefaultIdle(pickNextCuteIdleClip(this.activeClipMeta?.id || this.cfg.defaultIdle));
      }

      const usingVrma = Boolean(this.activeVrma);
      if (this.activeClipMeta && (this.activeVrma || this.activeAjian)) {
        const dur = this.activeVrma ? this.activeVrma.duration : this.activeAjian!.duration;
        this.activeClipTime += safeDt;
        if (this.activeClipTime >= dur) {
          if (this.activeClipLoop) {
            this.activeClipTime %= Math.max(0.001, dur);
          } else if (!this._returningToIdle) {
            this._returningToIdle = true;
            this.activeClipTime = dur;
            void this.playDefaultIdle(pickNextCuteIdleClip(this.activeClipMeta.id));
          }
        }

        if (this.activeVrma) {
          sampleVrmaWorldDeltas(this.activeVrma, this.activeClipTime, this.activeClipLoop, this._deltas, this._hipDeltaY);
        } else if (this.activeAjian) {
          this.sampleAjianDeltasInto(this.activeAjian, this.activeClipTime);
        }

        this.clipBlendAlpha = Math.min(1, this.clipBlendAlpha + safeDt / Math.max(0.18, this.clipBlendDuration));
        const easedAlpha = easeInOutCubic(this.clipBlendAlpha);

        for (let i = 0; i < this.boundBones.length; i++) {
          const b = this.boundBones[i];
          let delta = this._deltas.get(b.stdName);
          if (!delta && b.stdName === 'leftThumbProximal') delta = this._deltas.get('leftThumbIntermediate');
          else if (!delta && b.stdName === 'rightThumbProximal') delta = this._deltas.get('rightThumbIntermediate');
          const refRest = usingVrma ? b.tPoseWorldQuat : b.ajianWorldQuat;
          if (delta) _qDesiredWorld.copy(delta).multiply(refRest);
          else _qDesiredWorld.copy(refRest);

          if (b.isHead) {
            const headYaw = THREE.MathUtils.clamp((Number(P.angleX || 0) * Math.PI) / 180 * 0.42, -0.3, 0.3);
            const headPitch = THREE.MathUtils.clamp(
              -(Number(P.angleY || 0) * Math.PI) / 180 * 0.32 + Math.sin(this.elapsed * 7.2) * mouthOpen * 0.04,
              -0.24,
              0.24
            );
            const headRoll = THREE.MathUtils.clamp(
              (Number(P.angleZ || 0) * Math.PI) / 180 * 0.3 + Math.sin(this.elapsed * 1.1) * 0.02,
              -0.2,
              0.2
            );
            _euler.set(headPitch, headYaw, headRoll, 'YXZ');
            _qHeadAdd.setFromEuler(_euler);
            _qDesiredWorld.premultiply(_qHeadAdd);
          } else if (b.isChest) {
            _euler.set(Math.sin(this.elapsed * 2.1) * 0.018, 0, 0, 'YXZ');
            _qHeadAdd.setFromEuler(_euler);
            _qDesiredWorld.premultiply(_qHeadAdd);
          }

          // Apply computed local rotation to ALL matching bone copies (handles Judy's 6× duplicated rig!)
          const prev = easedAlpha < 0.999 ? this._prevQuats.get(b.stdName) : undefined;
          for (let k = 0; k < b.bones.length; k++) {
            const bone = b.bones[k];
            if (bone.parent) {
              bone.parent.getWorldQuaternion(_qParentWorld);
              this._blendTargetQ.copy(_qParentWorld).invert().multiply(_qDesiredWorld);
            } else {
              this._blendTargetQ.copy(_qDesiredWorld);
            }
            if (prev) bone.quaternion.copy(prev).slerp(this._blendTargetQ, easedAlpha);
            else bone.quaternion.copy(this._blendTargetQ);
            bone.updateMatrixWorld(false);
          }
        }

        if (this.modelRoot) {
          for (let k = 0; k < this.hipsBones.length; k++) {
            this.hipsBones[k].position.copy(this.restHipsPositions[k]);
          }
          const hopY = this.activeClipMeta.id === 'jump' || this.activeClipMeta.id === 'happy-hop'
            ? Math.max(0, this._hipDeltaY.value * 0.65)
            : Math.max(-0.24, Math.min(0.16, this._hipDeltaY.value * 0.25));
          this.modelRoot.position.y = hopY;
        }
      }
    } else if (this.modelRoot) {
      // Sweet breathing + gentle floating idle sway for static showcase characters (Ranni, Seolhwa)
      this.modelRoot.position.y =
        Math.sin(this.elapsed * 1.55) * (this.cfg.id === 'ranni' ? 0.03 : 0.014) +
        Math.sin(this.elapsed * 8.5) * mouthOpen * 0.014;
      this.modelRoot.rotation.z = Math.sin(this.elapsed * 1.05) * 0.022;
      this.modelRoot.rotation.x = Math.sin(this.elapsed * 0.78) * 0.012;
    }

    for (let i = 0; i < this.secondaryBones.length; i++) {
      const sb = this.secondaryBones[i];
      _euler.set(
        Math.sin(this.elapsed * 1.9 + sb.phase) * sb.amp,
        0,
        Math.cos(this.elapsed * 1.45 + sb.phase * 1.3) * sb.amp * 0.7,
        'XYZ'
      );
      _qHeadAdd.setFromEuler(_euler);
      sb.bone.quaternion.copy(sb.restLocalQuat).multiply(_qHeadAdd);
    }

    if (this.morphs.size > 0) {
      if (this.elapsed >= this.nextBlinkAt) {
        this.blinkTimer = 0;
        this.nextBlinkAt = this.elapsed + 2.5 + Math.random() * 2.8;
      }
      let blinkW = 0;
      if (this.blinkTimer >= 0) {
        this.blinkTimer += safeDt;
        const dur = 0.14;
        if (this.blinkTimer < dur) blinkW = Math.sin((this.blinkTimer / dur) * Math.PI);
        else this.blinkTimer = -1;
      }
      if (this.activeClipMeta?.id === 'sleepy') {
        blinkW = Math.max(blinkW, 0.55 + Math.sin(this.elapsed * 1.6) * 0.25);
      }

      this.setMorphMatch([/^blink/, /^blinl/, /^eye [lr]$/, /^eyelash [lr]$/], blinkW);
      this.setMorphMatch([/^a$/, /^a,e,i$/, /^e;i$/], mouthOpen * 0.78);
      this.setMorphMatch([/^o$/, /^u$/, /^o,u$/], mouthOpen * 0.45 * Math.max(0, -Math.sin(this.elapsed * 10)));
      this.setMorphMatch([/^angry/], angryW * 0.85);
      this.setMorphMatch([/^sorrow/], sadW * 0.8);
    }

    if (this.glowRingMat) {
      if (angryW > 0.35) this.targetGlowColor.setHex(0xf43f5e);
      else if (shyW > 0.35) this.targetGlowColor.setHex(0xf472b6);
      else if (sadW > 0.35) this.targetGlowColor.setHex(0x60a5fa);
      else if (smileW > 0.35) this.targetGlowColor.setHex(0x34d399);
      else this.targetGlowColor.setHex(this.cfg.accentHex);
      this.currentGlowColor.lerp(this.targetGlowColor, Math.min(1, safeDt * 5));
      this.glowRingMat.color.copy(this.currentGlowColor);
      this.glowRingMat.opacity = 0.55 + mouthOpen * 0.25 + Math.sin(this.elapsed * 2.4) * 0.08;
    }

    if (this.loopMotion === 'groove' && this.modelRoot) {
      this.modelRoot.position.y += Math.abs(Math.sin(this.elapsed * 5.2)) * 0.03;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this._disposed = true;
    this.boundBones = [];
    this.secondaryBones = [];
    this.hipsBones = [];
    this.morphs.clear();
    this.toonGradient?.dispose();
    this.toonGradient = null;
    if (this.scene) {
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        mats.forEach((m) => m.dispose());
      });
    }
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.stageRoot = null;
    this.modelRoot = null;
    this.glowRingMat = null;
  }
}
