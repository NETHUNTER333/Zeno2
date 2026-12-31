import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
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

export type NeuroVariantId = 'neuro' | 'evil';

const FBX_URL = '/hitaishi-assets/neuro/source/neuro vrchat.fbx';

const SHARED_TEX = {
  hair: '/hitaishi-assets/neuro/textures/Neuro_hair_VRC.png',
  expressions: '/hitaishi-assets/neuro/textures/neuroexpresions_VRC.png',
};

const VARIANT_TEX: Record<NeuroVariantId, { body: string; clothes: string; secondary: string; accent: number; emissive: number }> = {
  neuro: {
    body: '/hitaishi-assets/neuro/textures/body_neuro_VRC.png',
    clothes: '/hitaishi-assets/neuro/textures/Neuro_clothes_VRC.png',
    secondary: '/hitaishi-assets/neuro/textures/secondary_clothes_neuro_VRC.png',
    accent: 0x38bdf8,
    emissive: 0x60a5fa,
  },
  evil: {
    body: '/hitaishi-assets/neuro/textures/Evil_neuro_body_VRC.png',
    clothes: '/hitaishi-assets/neuro/textures/Evil_clothes_VRC.png',
    secondary: '/hitaishi-assets/neuro/textures/Secondary_clothes_evil_VRC.png',
    accent: 0xf43f5e,
    emissive: 0xe11d48,
  },
};

/** Ajian 51-joint names in exact index order (0..50). */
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

/** Exact mapping from VRM/Ajian standard humanoid bone name -> Neuro FBX bone name. */
const STANDARD_TO_NEURO_BONE: Record<string, string> = {
  hips: 'hips',
  spine: 'spine',
  chest: 'torso',
  neck: 'neck',
  head: 'head',
  leftShoulder: 'shoulder.L',
  leftUpperArm: 'arm.L',
  leftLowerArm: 'Forearm.L',
  leftHand: 'hand.L',
  rightShoulder: 'shoulder.R',
  rightUpperArm: 'arm.R',
  rightLowerArm: 'Forearm.R',
  rightHand: 'hand.R',
  leftUpperLeg: 'leg.L',
  leftLowerLeg: 'leg 2.L',
  leftFoot: 'feet.L',
  leftToes: 'Toe.L',
  rightUpperLeg: 'leg.R',
  rightLowerLeg: 'leg 2.R',
  rightFoot: 'feet.R',
  rightToes: 'Toe.R',
  // Fingers left
  leftIndexProximal: 'index finger.L',
  leftIndexIntermediate: 'index finger.L.001',
  leftIndexDistal: 'index finger.L.002',
  leftMiddleProximal: 'middle finger.L',
  leftMiddleIntermediate: 'middle finger.L.001',
  leftMiddleDistal: 'middle finger.L.002',
  leftRingProximal: 'ring finger.L',
  leftRingIntermediate: 'ring finger.L.001',
  leftRingDistal: 'ring finger.L.002',
  leftLittleProximal: 'little finger.L',
  leftLittleIntermediate: 'little finger.L.001',
  leftLittleDistal: 'little finger.L.002',
  leftThumbMetacarpal: 'thumb finger.L',
  leftThumbProximal: 'thumb finger.L.001',
  leftThumbDistal: 'thumb finger.L.002',
  // Fingers right
  rightIndexProximal: 'index finger.R',
  rightIndexIntermediate: 'index finger.R.001',
  rightIndexDistal: 'index finger.R.002',
  rightMiddleProximal: 'middle finger.R',
  rightMiddleIntermediate: 'middle finger.R.001',
  rightMiddleDistal: 'middle finger.R.002',
  rightRingProximal: 'ring finger.R',
  rightRingIntermediate: 'ring finger.R.001',
  rightRingDistal: 'ring finger.R.002',
  rightLittleProximal: 'little finger.R',
  rightLittleIntermediate: 'little finger.R.001',
  rightLittleDistal: 'little finger.R.002',
  rightThumbMetacarpal: 'thumb finger.R',
  rightThumbProximal: 'thumb finger.R.001',
  rightThumbDistal: 'thumb finger.R.002',
};

/** Ordered top-down so parent world matrices are always fresh before child retarget. */
const RETARGET_ORDER: string[] = [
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

const LEFT_ARM_CHAIN_RE = /^(leftUpperArm|leftLowerArm|leftHand|leftIndex|leftMiddle|leftRing|leftLittle|leftThumb)/;
const RIGHT_ARM_CHAIN_RE = /^(rightUpperArm|rightLowerArm|rightHand|rightIndex|rightMiddle|rightRing|rightLittle|rightThumb)/;

const cachedFbxPromise: { promise: Promise<THREE.Group> | null } = { promise: null };
const textureCache = new Map<string, Promise<THREE.Texture>>();

function loadCachedFbx(): Promise<THREE.Group> {
  if (!cachedFbxPromise.promise) {
    const loader = new FBXLoader();
    cachedFbxPromise.promise = loader.loadAsync(FBX_URL);
  }
  return cachedFbxPromise.promise;
}

function loadCachedTexture(url: string, maxAnisotropy: number): Promise<THREE.Texture> {
  if (!textureCache.has(url)) {
    const loader = new THREE.TextureLoader();
    textureCache.set(
      url,
      loader.loadAsync(url).then((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, maxAnisotropy || 4);
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
      })
    );
  }
  return textureCache.get(url)!;
}

function makeToonGradientMap(): THREE.DataTexture {
  // Smooth 4-band anime cel ramp: preserves pastel shadows at 80% brightness & crisp unblown colors
  const ramp = new Uint8Array([
    208, 208, 208, 255,
    228, 228, 228, 255,
    246, 246, 246, 255,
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

/**
 * Normalize FBX bone names robustly:
 * FBXLoader strips dots ('.') and turns spaces into underscores ('_'),
 * e.g. 'Forearm.L' -> 'ForearmL', 'leg 2.L' -> 'leg_2L', 'index finger.L.001' -> 'index_fingerL001'.
 */
function normalizeBoneKey(s: string): string {
  return s.toLowerCase().replace(/[\s._]+/g, '');
}

interface BoundBone {
  stdName: string;
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  restWorldQuat: THREE.Quaternion;
  tPoseWorldQuat: THREE.Quaternion;
  ajianWorldQuat: THREE.Quaternion;
  isHead?: boolean;
  isNeck?: boolean;
  isChest?: boolean;
}

interface SecondaryBone {
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  phase: number;
  amp: number;
}

interface MorphRef {
  mesh: THREE.SkinnedMesh;
  index: number;
}

// Module-scope zero-GC math temporaries
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qDesiredWorld = new THREE.Quaternion();
const _qHeadAdd = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vL = new THREE.Vector3();
const _vR = new THREE.Vector3();

export class NeuroFbx3dBody implements Body {
  readonly id: string;
  readonly format = '3d-neuro-fbx' as const;
  private readonly variant: NeuroVariantId;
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
  private boundByStd = new Map<string, BoundBone>();
  private secondaryBones: SecondaryBone[] = [];
  private hipsBone: THREE.Object3D | null = null;
  private restHipsPos = new THREE.Vector3();
  private headWorldY = 1.48;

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
  private nextIdleCycleAt = 9.0;
  private readonly _blendTargetQ = new THREE.Quaternion();

  constructor(variant: NeuroVariantId = 'neuro', onClipChange?: (clipId: CompanionClipId | null) => void) {
    this.variant = variant;
    this.id = `neuro-fbx-${variant}`;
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
    if (loop === 'wave') void this.playClip('goodbye', true);
    else if (loop === 'think') void this.playClip('thinking', true);
    else if (loop === 'groove') void this.playClip('clapping', true);
    else if (loop === 'idle' && !this.isDefaultIdleClip && this.activeClipLoop) {
      void this.playDefaultIdle();
    }
  }

  triggerGesture(id: HitaishiActionId): void {
    if (id === 'wave') void this.playClip('06-wave', false);
    else if (id === 'cheer') void this.playClip('clapping', false);
    else if (id === 'think') void this.playClip('thinking', false);
    else if (id === 'shy') void this.playClip('blush', false);
    else if (id === 'hop') void this.playClip('jump', false);
    else if (id === 'groove') void this.playClip('run-hello', true);
    else if (id === 'tilt') void this.playClip('lookaround', false);
  }

  async playDefaultIdle(nextIdleId?: CompanionClipId): Promise<void> {
    const id: CompanionClipId = nextIdleId || (this.variant === 'evil' ? 'cute-sway' : 'cute-idle');
    this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5.5;
    await this.playClip(id, true, true);
  }

  async playClip(clipId: CompanionClipId | null, forceLoop?: boolean, asDefaultIdle = false): Promise<boolean> {
    if (!clipId) {
      await this.playDefaultIdle();
      return true;
    }
    const meta = COMPANION_CLIP_MAP.get(clipId);
    if (!meta) return false;

    for (let i = 0; i < this.boundBones.length; i++) {
      const b = this.boundBones[i];
      let prev = this._prevQuats.get(b.stdName);
      if (!prev) {
        prev = new THREE.Quaternion();
        this._prevQuats.set(b.stdName, prev);
      }
      prev.copy(b.bone.quaternion);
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
    // NoToneMapping preserves true sRGB anime palette without washing out cream/white clothes
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();

    // Soft anime studio lighting: rich wrap fill + gentle directional key (casts plinth shadow only)
    scene.add(new THREE.HemisphereLight(0xfff9fc, 0x3b3354, 1.05));

    const keyLight = new THREE.DirectionalLight(0xfffcf5, 0.55);
    keyLight.position.set(1.8, 3.2, 3.2);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      keyLight.shadow.camera.left = -1.4;
      keyLight.shadow.camera.right = 1.4;
      keyLight.shadow.camera.top = 2.2;
      keyLight.shadow.camera.bottom = -0.2;
      keyLight.shadow.bias = -0.0004;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.28);
    fillLight.position.set(-2.2, 1.4, 2.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(VARIANT_TEX[this.variant].accent, 0.34);
    rimLight.position.set(0.0, 2.0, -2.6);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(34, 9 / 16, 0.08, 30);
    camera.position.set(0, 1.02, 3.08);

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
    plinth.receiveShadow = !this.isSoftwareGl;
    stageRoot.add(plinth);

    const glowRingMat = new THREE.MeshBasicMaterial({
      color: VARIANT_TEX[this.variant].accent,
      transparent: true,
      opacity: 0.65,
    });
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.685, 0.715, 64), glowRingMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.003;
    stageRoot.add(glowRing);

    this.currentGlowColor.setHex(VARIANT_TEX[this.variant].accent);
    this.targetGlowColor.setHex(VARIANT_TEX[this.variant].accent);
    this.toonGradient = makeToonGradientMap();

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.stageRoot = stageRoot;
    this.glowRingMat = glowRingMat;
  }

  async load(_files?: Map<string, Blob>): Promise<{ name: string; expressions: BodyExpression[] }> {
    const emptyResult = {
      name: this.variant === 'evil' ? 'Evil Neuro 3D' : 'Neuro 3D',
      expressions: this.expressions,
    };
    if (!this.stageRoot || !this.renderer) return emptyResult;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const vcfg = VARIANT_TEX[this.variant];

    const [baseFbx, ajianRig, bodyTex, clothesTex, secondaryTex, hairTex, exprTex] = await Promise.all([
      loadCachedFbx(),
      loadAjianRig(),
      loadCachedTexture(vcfg.body, maxAniso),
      loadCachedTexture(vcfg.clothes, maxAniso),
      loadCachedTexture(vcfg.secondary, maxAniso),
      loadCachedTexture(SHARED_TEX.hair, maxAniso),
      loadCachedTexture(SHARED_TEX.expressions, maxAniso),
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

    const rawBones = new Map<string, THREE.Object3D>();
    this.morphs.clear();
    this.secondaryBones = [];

    const gradientMap = this.toonGradient || makeToonGradientMap();
    const bodyMat = new THREE.MeshToonMaterial({
      map: bodyTex,
      gradientMap,
      side: THREE.FrontSide,
      alphaTest: 0.2,
    });
    const clothesMat = new THREE.MeshToonMaterial({
      map: clothesTex,
      gradientMap,
      side: THREE.DoubleSide,
    });
    const secondaryMat = new THREE.MeshToonMaterial({
      map: secondaryTex,
      gradientMap,
      side: THREE.DoubleSide,
      alphaTest: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const hairMat = new THREE.MeshToonMaterial({
      map: hairTex,
      gradientMap,
      side: THREE.DoubleSide,
    });
    const outlineMat = new THREE.MeshBasicMaterial({
      color: this.variant === 'evil' ? 0x1a0910 : 0x2f2329,
      side: THREE.BackSide,
    });
    const exprMat = new THREE.MeshBasicMaterial({
      map: exprTex,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const visibleCharacterMeshes: THREE.Object3D[] = [];

    clone.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || (!((obj as THREE.Mesh).isMesh) && obj.name)) {
        rawBones.set(normalizeBoneKey(obj.name), obj);
      }

      const mesh = obj as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;

      // Hide leftover Blender template cube / non-skinned helper meshes so they never render or skew centering
      if (mesh.name === 'Cube' || !mesh.isSkinnedMesh) {
        mesh.visible = false;
        return;
      }

      visibleCharacterMeshes.push(mesh);
      mesh.castShadow = !this.isSoftwareGl;
      // CRITICAL: Disable self-shadowing on layered anime cloth so inner body never casts triangle acne on clothes
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        const mn = (m?.name || '').toLowerCase();
        if (mn.includes('outline')) return outlineMat;
        if (mn.includes('expression')) return exprMat;
        if (mn.includes('hair')) return hairMat;
        if (mn.includes('secondary')) return secondaryMat;
        if (mn.includes('clothes')) return clothesMat;
        return bodyMat;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];

      if (mesh.isSkinnedMesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        for (const [k, idx] of Object.entries(mesh.morphTargetDictionary)) {
          const lk = k.toLowerCase();
          let list = this.morphs.get(lk);
          if (!list) {
            list = [];
            this.morphs.set(lk, list);
          }
          list.push({ mesh, index: idx });
        }
      }
    });

    // Normalize scale & ground position ONLY using visible character skinned meshes (excludes hidden Cube)
    modelRoot.updateMatrixWorld(true);
    const bbox = new THREE.Box3();
    if (visibleCharacterMeshes.length > 0) {
      for (const m of visibleCharacterMeshes) bbox.expandByObject(m);
    } else {
      bbox.setFromObject(clone);
    }
    const size = new THREE.Vector3();
    bbox.getSize(size);
    const targetHeight = 1.62;
    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    clone.scale.setScalar(scale);

    // Orient facing +Z toward camera using Eye.L/R vs head
    modelRoot.updateMatrixWorld(true);
    const headBone = rawBones.get(normalizeBoneKey('head'));
    const eyeL = rawBones.get(normalizeBoneKey('Eye.L'));
    const eyeR = rawBones.get(normalizeBoneKey('Eye.R'));
    if (headBone && eyeL && eyeR) {
      headBone.getWorldPosition(_vA);
      eyeL.getWorldPosition(_vB);
      eyeR.getWorldPosition(_vC);
      const eyeMidZ = (_vB.z + _vC.z) * 0.5;
      if (eyeMidZ < _vA.z - 0.002) {
        clone.rotation.y = Math.PI;
      }
    }

    // Recompute grounded centered box on visible character meshes
    modelRoot.updateMatrixWorld(true);
    const groundedBox = new THREE.Box3();
    if (visibleCharacterMeshes.length > 0) {
      for (const m of visibleCharacterMeshes) groundedBox.expandByObject(m);
    } else {
      groundedBox.setFromObject(clone);
    }
    const center = new THREE.Vector3();
    groundedBox.getCenter(center);
    clone.position.x -= center.x;
    clone.position.z -= center.z;
    clone.position.y -= groundedBox.min.y;
    modelRoot.updateMatrixWorld(true);

    // Compute exact A-pose -> T-pose (for VRMA) & A-pose -> relaxed Ajian neutral (for Ajian) arm correction quaternions
    const armLBone = rawBones.get(normalizeBoneKey('arm.L'));
    const forearmLBone = rawBones.get(normalizeBoneKey('Forearm.L'));
    const armRBone = rawBones.get(normalizeBoneKey('arm.R'));
    const forearmRBone = rawBones.get(normalizeBoneKey('Forearm.R'));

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
        qAtoAjian_L.setFromUnitVectors(_vL, _vC.set(0.32, -0.947, 0).normalize());
      }
    }
    if (armRBone && forearmRBone) {
      armRBone.getWorldPosition(_vA);
      forearmRBone.getWorldPosition(_vB);
      _vR.copy(_vB).sub(_vA).normalize();
      if (_vR.lengthSq() > 0.001) {
        qAtoT_R.setFromUnitVectors(_vR, _vC.set(-1, 0, 0));
        qAtoAjian_R.setFromUnitVectors(_vR, _vC.set(-0.32, -0.947, 0).normalize());
      }
    }

    // Capture exact rest poses of all 51 humanoid bones top-down
    this.boundBones = [];
    this.boundByStd.clear();
    const seenBones = new Set<THREE.Object3D>();
    for (const stdName of RETARGET_ORDER) {
      const neuroName = STANDARD_TO_NEURO_BONE[stdName];
      if (!neuroName) continue;
      const bone = rawBones.get(normalizeBoneKey(neuroName));
      if (!bone || seenBones.has(bone)) continue;
      seenBones.add(bone);

      const restLocalQuat = bone.quaternion.clone();
      const restWorldQuat = new THREE.Quaternion();
      bone.getWorldQuaternion(restWorldQuat);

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

      const bound: BoundBone = {
        stdName,
        bone,
        restLocalQuat,
        restWorldQuat,
        tPoseWorldQuat,
        ajianWorldQuat,
        isHead: stdName === 'head',
        isNeck: stdName === 'neck',
        isChest: stdName === 'chest',
      };
      this.boundBones.push(bound);
      this.boundByStd.set(stdName, bound);
      if (stdName === 'hips') {
        this.hipsBone = bone;
        this.restHipsPos.copy(bone.position);
      }
    }

    if (headBone) {
      headBone.getWorldPosition(_vA);
      this.headWorldY = Math.max(1.2, _vA.y);
    }

    // Register secondary hair / pigtail / skirt / ribbon bones for gentle alive sway
    let idx = 0;
    rawBones.forEach((bone, key) => {
      if (seenBones.has(bone)) return;
      if (
        /backhair|sidehair|pigtail|lockofhair|skirt|bowie|cape|backclothes/.test(key) &&
        !/control/.test(key)
      ) {
        this.secondaryBones.push({
          bone,
          restLocalQuat: bone.quaternion.clone(),
          phase: idx * 0.55,
          amp: /pigtail|skirt/.test(key) ? 0.042 : 0.024,
        });
        idx++;
      }
    });

    await this.playDefaultIdle();

    return {
      name: this.variant === 'evil' ? 'Evil Neuro 3D' : 'Neuro 3D',
      expressions: this.expressions,
    };
  }

  private setMorphWeight(key: string, weight: number): void {
    const refs = this.morphs.get(key);
    if (!refs) return;
    const clamped = Math.max(0, Math.min(1, weight));
    for (let i = 0; i < refs.length; i++) {
      const r = refs[i];
      if (r.mesh.morphTargetInfluences) {
        r.mesh.morphTargetInfluences[r.index] = clamped;
      }
    }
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
      for (let r = 0; r < this.ajianLocalQ.length; r++) {
        this.ajianLocalQ[r].identity();
      }
      for (let j = 0; j < AJIAN_JOINT_NAMES.length; j++) {
        const rigNode = rig.ids[j];
        if (rigNode === undefined || rigNode < 0 || rigNode >= this.ajianLocalQ.length) continue;
        const base = 3 + j * 4;
        _q0.set(a[base], a[base + 1], a[base + 2], a[base + 3]).normalize();
        _q1.set(b[base], b[base + 1], b[base + 2], b[base + 3]).normalize();
        if (_q0.dot(_q1) < 0) _q1.set(-_q1.x, -_q1.y, -_q1.z, -_q1.w);
        this.ajianLocalQ[rigNode].copy(_q0).slerp(_q1, t).normalize();
      }

      // Accumulate hierarchical world quaternions across the 87-node Ajian rig tree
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

    const zoom = Math.max(0.65, Math.min(1.6, pose.move?.s || 1));
    const portraitFactor = aspect < 0.78 ? Math.min(1.42, 0.78 / aspect) : 1;
    const targetCamZ = (3.08 / Math.sqrt(zoom)) * portraitFactor;
    const targetCamY = 0.98 - (pose.move?.y || 0) * 0.25;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 7, safeDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 7, safeDt);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, -(pose.move?.x || 0) * 0.65, 7, safeDt);
    this.camera.lookAt(0, Math.min(this.headWorldY - 0.56, 0.88), 0);
    this.camera.updateProjectionMatrix();

    // Smooth turntable orbit
    this.orbitYawCurrent = THREE.MathUtils.damp(this.orbitYawCurrent, this.orbitYawTarget, 9, safeDt);
    this.stageRoot.rotation.y = this.orbitYawCurrent;

    const P = pose.params || ({} as any);
    const expr = pose.expr || {};
    const smileW = Math.max(Number(expr.smile || 0), Number(P.smile || 0) * 0.65);
    const shyW = Number(expr.shy || 0);
    const playfulW = Number(expr.playful || 0);
    const angryW = Number(expr.angry || 0);
    const sadW = Number(expr.sad || 0);
    const mouthOpen = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));

    // 1. Auto-cycle cute idles smoothly via Ajian Motion engine
    if (this.isDefaultIdleClip && this.elapsed >= this.nextIdleCycleAt) {
      void this.playDefaultIdle(pickNextCuteIdleClip(this.activeClipMeta?.id || 'cute-idle'));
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

      // Apply top-down world-space delta retargeting onto all 51 bones (arms, forearms, hands, 30 finger joints, legs)
      for (let i = 0; i < this.boundBones.length; i++) {
        const b = this.boundBones[i];
        let delta = this._deltas.get(b.stdName);
        if (!delta && b.stdName === 'leftThumbProximal') delta = this._deltas.get('leftThumbIntermediate');
        else if (!delta && b.stdName === 'rightThumbProximal') delta = this._deltas.get('rightThumbIntermediate');
        const refRest = usingVrma ? b.tPoseWorldQuat : b.ajianWorldQuat;
        if (delta) {
          _qDesiredWorld.copy(delta).multiply(refRest);
        } else {
          _qDesiredWorld.copy(refRest);
        }

        if (b.isHead) {
          const headYaw = THREE.MathUtils.clamp((Number(P.angleX || 0) * Math.PI) / 180 * 0.45, -0.32, 0.32);
          const headPitch = THREE.MathUtils.clamp(
            -(Number(P.angleY || 0) * Math.PI) / 180 * 0.35 + Math.sin(this.elapsed * 7.2) * mouthOpen * 0.045,
            -0.25,
            0.25
          );
          const headRoll = THREE.MathUtils.clamp(
            (Number(P.angleZ || 0) * Math.PI) / 180 * 0.32 + Math.sin(this.elapsed * 1.1) * 0.02,
            -0.22,
            0.22
          );
          _euler.set(headPitch, headYaw, headRoll, 'YXZ');
          _qHeadAdd.setFromEuler(_euler);
          _qDesiredWorld.premultiply(_qHeadAdd);
        } else if (b.isChest) {
          const breath = Math.sin(this.elapsed * 2.15) * 0.018;
          _euler.set(breath, 0, 0, 'YXZ');
          _qHeadAdd.setFromEuler(_euler);
          _qDesiredWorld.premultiply(_qHeadAdd);
        }

        if (b.bone.parent) {
          b.bone.parent.getWorldQuaternion(_qParentWorld);
          this._blendTargetQ.copy(_qParentWorld).invert().multiply(_qDesiredWorld);
        } else {
          this._blendTargetQ.copy(_qDesiredWorld);
        }

        if (easedAlpha < 0.999) {
          const prev = this._prevQuats.get(b.stdName);
          if (prev) {
            b.bone.quaternion.copy(prev).slerp(this._blendTargetQ, easedAlpha);
          } else {
            b.bone.quaternion.copy(this._blendTargetQ);
          }
        } else {
          b.bone.quaternion.copy(this._blendTargetQ);
        }
        b.bone.updateMatrixWorld(false);
      }

      if (this.hipsBone && this.modelRoot) {
        this.hipsBone.position.set(
          this.restHipsPos.x,
          this.restHipsPos.y,
          this.restHipsPos.z
        );
        const hopY = this.activeClipMeta.id === 'jump'
          ? Math.max(0, this._hipDeltaY.value * 0.65)
          : Math.max(-0.28, Math.min(0.18, this._hipDeltaY.value * 0.25));
        this.modelRoot.position.y = hopY;
      }
    }

    // 2. Subtle secondary motion on hair / pigtails / skirt / ribbons
    for (let i = 0; i < this.secondaryBones.length; i++) {
      const sb = this.secondaryBones[i];
      const swayX = Math.sin(this.elapsed * 1.9 + sb.phase) * sb.amp;
      const swayZ = Math.cos(this.elapsed * 1.45 + sb.phase * 1.3) * sb.amp * 0.7;
      _euler.set(swayX, 0, swayZ, 'XYZ');
      _qHeadAdd.setFromEuler(_euler);
      sb.bone.quaternion.copy(sb.restLocalQuat).multiply(_qHeadAdd);
    }

    // 3. Auto-blink & VRChat facial blendshapes
    if (this.elapsed >= this.nextBlinkAt) {
      this.blinkTimer = 0;
      this.nextBlinkAt = this.elapsed + 2.5 + Math.random() * 2.8;
    }
    let blinkW = 0;
    if (this.blinkTimer >= 0) {
      this.blinkTimer += safeDt;
      const dur = 0.14;
      if (this.blinkTimer < dur) {
        blinkW = Math.sin((this.blinkTimer / dur) * Math.PI);
      } else {
        this.blinkTimer = -1;
      }
    }
    const isSleepyClip = this.activeClipMeta?.id === 'sleepy';
    if (isSleepyClip) blinkW = Math.max(blinkW, 0.55 + Math.sin(this.elapsed * 1.6) * 0.25);
    this.setMorphWeight('vrc.blink', blinkW);

    // Lip-sync vowel mix when speaking
    const vowelWave = Math.sin(this.elapsed * 11.5);
    this.setMorphWeight('vrc.aa', mouthOpen * (0.55 + 0.35 * Math.max(0, vowelWave)));
    this.setMorphWeight('vrc.oh', mouthOpen * (0.45 * Math.max(0, -vowelWave)));
    this.setMorphWeight('vrc.ee', mouthOpen * 0.22 + smileW * 0.28);
    this.setMorphWeight('vrc.ou', mouthOpen * 0.18 * Math.max(0, Math.sin(this.elapsed * 7.8)));

    // Anime expression overlays
    const isBlushClip = this.activeClipMeta?.id === 'blush' || this.activeClipMeta?.id === 'grabbed';
    const isSurprised = this.activeClipMeta?.id === 'surprised' || this.activeClipMeta?.id === 'clapping';
    this.setMorphWeight('blush', Math.max(shyW * 0.95, isBlushClip ? 0.95 : 0, smileW * 0.22));
    this.setMorphWeight('heart', Math.max(shyW * 0.65, this.variant === 'evil' && playfulW > 0.4 ? 0.65 : 0));
    this.setMorphWeight('stars', Math.max(isSurprised ? 0.8 : 0, smileW * 0.35));
    this.setMorphWeight('eyebrows', Math.max(angryW * 0.85, sadW * 0.7));

    // 4. Emotion-reactive plinth glow rim
    if (this.glowRingMat) {
      if (angryW > 0.35) this.targetGlowColor.setHex(0xf43f5e);
      else if (shyW > 0.35 || isBlushClip) this.targetGlowColor.setHex(0xf472b6);
      else if (sadW > 0.35) this.targetGlowColor.setHex(0x60a5fa);
      else if (smileW > 0.35) this.targetGlowColor.setHex(this.variant === 'evil' ? 0xfb7185 : 0x34d399);
      else this.targetGlowColor.setHex(VARIANT_TEX[this.variant].accent);
      this.currentGlowColor.lerp(this.targetGlowColor, Math.min(1, safeDt * 5));
      this.glowRingMat.color.copy(this.currentGlowColor);
      this.glowRingMat.opacity = 0.55 + mouthOpen * 0.25 + Math.sin(this.elapsed * 2.4) * 0.08;
    }

    if (this.loopMotion === 'groove' && this.modelRoot) {
      this.modelRoot.position.y += Math.abs(Math.sin(this.elapsed * 5.2)) * 0.035;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this._disposed = true;
    this.boundBones = [];
    this.boundByStd.clear();
    this.secondaryBones = [];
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
