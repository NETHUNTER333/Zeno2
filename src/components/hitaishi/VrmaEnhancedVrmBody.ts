import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation';
import type { Body, BodyExpression, Pose } from '@livliv-dev/player/body';
import type { HitaishiActionId, HitaishiLoopMotionId } from './hitaishiCatalog';
import {
  COMPANION_CLIP_MAP,
  easeInOutCubic,
  loadAjianClipData,
  loadAjianRig,
  pickNextCuteIdleClip,
  type AjianClipJson,
  type AjianRigJson,
  type CompanionClipId,
  type CompanionClipMeta,
} from './motionLibrary';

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

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.48)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const vrmaRawCache = new Map<string, Promise<any>>();

function loadVrmaAnimationAsset(url: string): Promise<any> {
  if (!vrmaRawCache.has(url)) {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    vrmaRawCache.set(
      url,
      loader
        .loadAsync(url)
        .then((gltf) => gltf.userData.vrmAnimations?.[0] || null)
        .catch(() => null)
    );
  }
  return vrmaRawCache.get(url)!;
}

const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _qY180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _qY180Inv = _qY180.clone().invert();
const _qParentWorld = new THREE.Quaternion();
const _qDesiredWorld = new THREE.Quaternion();
const _qHeadAdd = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

interface BoundVrmBone {
  stdName: string;
  node: THREE.Object3D;
  restWorldQuat: THREE.Quaternion;
  isHead: boolean;
  isChest: boolean;
}

export class VrmaEnhancedVrmBody implements Body {
  readonly format = 'vrm';
  private readonly defaultModelUrl?: string;
  private readonly accentHex: number;
  private readonly onClipChange?: (clipId: CompanionClipId | null) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private stageRoot: THREE.Group | null = null;
  private modelPivot: THREE.Group | null = null;
  private glowRingMat: THREE.MeshBasicMaterial | null = null;
  private vrm: VRM | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private currentVrmaAction: THREE.AnimationAction | null = null;
  private loadedVrmaKey: string | null = null;
  private clipMode: 'vrma-mixer' | 'ajian' | 'idle-pose' = 'idle-pose';

  private boundBones: BoundVrmBone[] = [];
  private ajianRig: AjianRigJson | null = null;
  private ajianLocalQ: THREE.Quaternion[] = [];
  private ajianWorldQ: THREE.Quaternion[] = [];
  private activeClipMeta: CompanionClipMeta | null = null;
  private activeAjian: AjianClipJson | null = null;
  private activeClipTime = 0;
  private activeClipLoop = true;
  private isDefaultIdleClip = true;
  private _returningToIdle = false;
  private readonly _deltas = new Map<string, THREE.Quaternion>();
  private readonly _poseBuf = new Array<number>(207).fill(0);
  private readonly _hipDeltaY = { value: 0 };

  private elapsed = 0;
  private nextBlinkAt = 2.6;
  private blinkTimer = -1;
  private loopMotion: HitaishiLoopMotionId = 'idle';
  private isVrm0 = false;
  private headHeight = 1.42;
  private orbitYawTarget = 0;
  private orbitYawCurrent = 0;
  private _disposed = false;
  private _springSettled = false;
  private readonly _prevQuats = new Map<string, THREE.Quaternion>();
  private readonly _blendTargetQ = new THREE.Quaternion();
  private clipBlendAlpha = 1;
  private clipBlendDuration = 0.55;
  private nextIdleCycleAt = 10;
  private activeDefaultIdleId: CompanionClipId = 'cute-idle';

  constructor(options?: {
    modelUrl?: string;
    accentHex?: number;
    onClipChange?: (clipId: CompanionClipId | null) => void;
  }) {
    this.defaultModelUrl = options?.modelUrl;
    this.accentHex = options?.accentHex ?? 0x38bdf8;
    this.onClipChange = options?.onClipChange;
  }

  setOrbitYawDelta(deltaRad: number): void {
    this.orbitYawTarget += deltaRad;
  }

  resetOrbitYaw(): void {
    this.orbitYawTarget = 0;
  }

  attach(canvas: HTMLCanvasElement): void {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {}

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(1.5, 2.4, 2.5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc4b5fd, 0.6);
    fillLight.position.set(-2.0, 1.2, 1.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(this.accentHex, 0.65);
    rimLight.position.set(0.0, 2.2, -2.5);
    scene.add(rimLight);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x1e1b4b, 0.72));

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
      color: this.accentHex,
      transparent: true,
      opacity: 0.62,
    });
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.685, 0.715, 64), glowRingMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.003;
    stageRoot.add(glowRing);

    const camera = new THREE.PerspectiveCamera(34, 9 / 16, 0.08, 30);
    camera.position.set(0, 0.96, 3.05);
    camera.lookAt(0, 0.84, 0);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.stageRoot = stageRoot;
    this.glowRingMat = glowRingMat;
  }

  context(): WebGL2RenderingContext | null {
    return (this.renderer?.getContext() as WebGL2RenderingContext | null) || null;
  }

  async load(files: Map<string, Blob>): Promise<{ name: string; expressions: BodyExpression[] }> {
    if (!this.stageRoot) throw new Error('VrmaEnhancedVrmBody not attached');

    let vrmBlob: Blob | null = null;
    let fileName = 'VRM Avatar';
    if (files) {
      for (const [k, b] of files.entries()) {
        if (k.toLowerCase().endsWith('.vrm')) {
          vrmBlob = b;
          fileName = k.replace(/\.[^.]+$/, '') || fileName;
          break;
        }
      }
      if (!vrmBlob && !this.defaultModelUrl) {
        for (const [k, b] of files.entries()) {
          vrmBlob = b;
          fileName = k.replace(/\.[^.]+$/, '') || fileName;
          break;
        }
      }
    }

    const loadUrl = vrmBlob ? URL.createObjectURL(vrmBlob) : this.defaultModelUrl;
    if (!loadUrl) throw new Error('No .vrm model file found');

    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const [gltf, ajianRig] = await Promise.all([
        loader.loadAsync(loadUrl),
        loadAjianRig(),
      ]);
      if (this._disposed || !this.stageRoot) {
        return { name: fileName, expressions: [] };
      }

      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) throw new Error('File does not contain a valid VRM rig');

      this.ajianRig = ajianRig;
      this.ajianLocalQ = ajianRig.parent.map(() => new THREE.Quaternion());
      this.ajianWorldQ = ajianRig.parent.map(() => new THREE.Quaternion());

      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.removeUnnecessaryJoints(gltf.scene);

      this.isVrm0 = vrm.meta?.metaVersion === '0';
      if (this.isVrm0) {
        VRMUtils.rotateVRM0(vrm);
      }

      vrm.scene.traverse((obj) => {
        obj.frustumCulled = false;
      });

      if (this.modelPivot) this.stageRoot.remove(this.modelPivot);
      if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);

      const pivot = new THREE.Group();
      pivot.add(vrm.scene);
      this.stageRoot.add(pivot);
      this.modelPivot = pivot;
      this.vrm = vrm;
      this.mixer = new THREE.AnimationMixer(vrm.scene);

      // CRITICAL FIX: Kaos's VRM embeds giant unscaled sphere colliders on Plush (r=0.578) and Shorts (r=0.596)
      // at the root origin [0,0,0]. When the model scales down, those colliders violently blast the hoodie
      // drawstrings (Laces_L/R) straight UP across his mouth & nose! Strip oversized colliders and give
      // gentle downward gravity so laces hang cleanly down over his chest.
      if (vrm.springBoneManager) {
        const sbm = vrm.springBoneManager as any;
        if (sbm.joints) {
          for (const joint of sbm.joints) {
            if (Array.isArray(joint.colliderGroups)) {
              joint.colliderGroups = joint.colliderGroups.filter((cg: any) => {
                const cols = Array.isArray(cg?.colliders) ? cg.colliders : [];
                return !cols.some((c: any) => {
                  const pname = (c?.parent?.name || '').toLowerCase();
                  const r = c?.shape?.radius ?? 0;
                  return pname === 'plush' || pname === 'shorts' || r > 0.25;
                });
              });
            }
            if (joint.settings) {
              const bname = (joint.bone?.name || '').toLowerCase();
              if (bname.includes('lace')) {
                joint.settings.gravityPower = 0.85;
                joint.settings.stiffness = 0.32;
                joint.settings.dragForce = 0.55;
                joint.settings.hitRadius = 0.005;
              } else if (joint.settings.gravityPower === 0) {
                joint.settings.gravityPower = 0.45;
              }
              joint.settings.gravityDir.set(0, -1, 0);
            }
          }
        }
      }
      // Put avatar into clean upright relaxed standing pose BEFORE measuring height/grounding
      this.applyCleanRelaxedPose(0);
      vrm.update(0.016);
      vrm.springBoneManager?.reset?.();

      pivot.updateMatrixWorld(true);
      const bbox = new THREE.Box3().setFromObject(vrm.scene);
      const size = new THREE.Vector3();
      bbox.getSize(size);
      const scale = size.y > 0.001 ? 1.56 / size.y : 1;
      vrm.scene.scale.setScalar(scale);
      pivot.updateMatrixWorld(true);
      const grounded = new THREE.Box3().setFromObject(vrm.scene);
      const center = new THREE.Vector3();
      grounded.getCenter(center);
      vrm.scene.position.x -= center.x;
      vrm.scene.position.z -= center.z;
      vrm.scene.position.y -= grounded.min.y;
      pivot.updateMatrixWorld(true);
      vrm.springBoneManager?.reset?.();

      // Capture rest world quaternions of normalized humanoid bones (for Ajian Motion clips)
      this.boundBones = [];
      const hmd = vrm.humanoid;
      if (hmd) {
        for (const stdName of AJIAN_JOINT_NAMES) {
          const vrmName = stdName as Parameters<NonNullable<typeof hmd>['getNormalizedBoneNode']>[0];
          const node = hmd.getNormalizedBoneNode(vrmName);
          if (!node) continue;
          const restWorldQuat = new THREE.Quaternion();
          node.getWorldQuaternion(restWorldQuat);
          this.boundBones.push({
            stdName,
            node,
            restWorldQuat,
            isHead: stdName === 'head',
            isChest: stdName === 'chest',
          });
        }
      }

      const headNode = hmd?.getNormalizedBoneNode('head');
      if (headNode) {
        const wp = new THREE.Vector3();
        headNode.getWorldPosition(wp);
        if (wp.y > 0.3 && wp.y < 3.0) this.headHeight = wp.y;
      }

      // Reset spring bones so hoodie strings hang cleanly downward over his chest
      this._springSettled = false;
      this.activeDefaultIdleId = 'cute-idle';
      this.nextIdleCycleAt = 8.5 + Math.random() * 4;
      await this.playDefaultIdle();

      return {
        name: fileName,
        expressions: [
          { id: 'smile', label: 'Happy' },
          { id: 'shy', label: 'Shy' },
          { id: 'playful', label: 'Playful' },
          { id: 'angry', label: 'Fiery' },
          { id: 'sad', label: 'Sad' },
        ],
      };
    } finally {
      if (vrmBlob) URL.revokeObjectURL(loadUrl);
    }
  }

  /** Clean, natural upright standing pose with arms comfortably lowered at the sides (guaranteed zero ceiling stare). */
  private applyCleanRelaxedPose(t: number, headYaw = 0, headPitch = 0, headRoll = 0): void {
    if (!this.vrm?.humanoid) return;
    const hmd = this.vrm.humanoid;
    const set = (name: Parameters<NonNullable<typeof hmd>['getNormalizedBoneNode']>[0], x: number, y: number, z: number) => {
      const n = hmd.getNormalizedBoneNode(name);
      if (n) n.rotation.set(x, y, z);
    };
    const breath = Math.sin(t * 1.9);
    const sway = Math.sin(t * 0.95);
    set('hips', 0, 0, 0);
    set('spine', breath * 0.016, 0, sway * 0.018);
    set('chest', breath * 0.012, 0, sway * 0.01);
    set('neck', headPitch * 0.3, headYaw * 0.3, headRoll * 0.2);
    set('head', headPitch, headYaw, headRoll);
    // In VRM0 normalized T-pose (after rotateVRM0, facing +Z):
    // +Z on leftUpperArm and -Z on rightUpperArm lower both arms DOWN comfortably to the sides
    set('leftUpperArm', 0.04, 0, 1.24 - Math.sin(t * 1.2) * 0.02);
    set('rightUpperArm', 0.04, 0, -1.24 + Math.sin(t * 1.2) * 0.02);
    set('leftLowerArm', 0.0, 0.08, 0.14);
    set('rightLowerArm', 0.0, -0.08, -0.14);
    set('leftHand', 0, 0, 0);
    set('rightHand', 0, 0, 0);
    set('leftUpperLeg', 0, 0, 0);
    set('rightUpperLeg', 0, 0, 0);
    set('leftLowerLeg', 0, 0, 0);
    set('rightLowerLeg', 0, 0, 0);
    set('leftFoot', 0, 0, 0);
    set('rightFoot', 0, 0, 0);
  }

  async playDefaultIdle(nextIdleId?: CompanionClipId): Promise<void> {
    const targetId = nextIdleId || this.activeDefaultIdleId || 'cute-idle';
    this.activeDefaultIdleId = targetId;
    this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5.5;
    const ok = await this.playClip(targetId, true, true);
    if (!ok) {
      if (this.currentVrmaAction) {
        this.currentVrmaAction.fadeOut(0.32);
        this.currentVrmaAction = null;
        this.loadedVrmaKey = null;
      }
      this.activeClipMeta = null;
      this.activeAjian = null;
      this.isDefaultIdleClip = true;
      this.clipMode = 'idle-pose';
      this.onClipChange?.(null);
    }
  }

  private captureCurrentBoneQuats(): void {
    for (let i = 0; i < this.boundBones.length; i++) {
      const b = this.boundBones[i];
      let prev = this._prevQuats.get(b.stdName);
      if (!prev) {
        prev = new THREE.Quaternion();
        this._prevQuats.set(b.stdName, prev);
      }
      prev.copy(b.node.quaternion);
    }
  }

  async playClip(clipId: CompanionClipId | null, forceLoop?: boolean, asDefaultIdle = false): Promise<boolean> {
    if (!this.vrm || !this.mixer) return false;
    if (!clipId) {
      await this.playDefaultIdle();
      return true;
    }
    const meta = COMPANION_CLIP_MAP.get(clipId);
    if (!meta) return false;

    this.captureCurrentBoneQuats();
    this.clipBlendDuration = meta.blendDuration ?? 0.48;

    if (meta.source === 'vrma') {
      // Native createVRMAnimationClip ensures exact VRM 0.x <-> VRM 1.0 conversion
      const vrmAnim = await loadVrmaAnimationAsset(meta.url);
      if (!vrmAnim || this._disposed || !this.vrm || !this.mixer) return false;
      const clip = createVRMAnimationClip(
        vrmAnim,
        this.vrm as unknown as Parameters<typeof createVRMAnimationClip>[1]
      );
      const nextAction = this.mixer.clipAction(clip);
      nextAction.reset();
      const shouldLoop = forceLoop ?? Boolean(meta.loop);
      nextAction.setLoop(shouldLoop ? THREE.LoopRepeat : THREE.LoopOnce, shouldLoop ? Infinity : 1);
      nextAction.clampWhenFinished = !shouldLoop;
      nextAction.fadeIn(this.clipBlendDuration).play();
      if (this.currentVrmaAction && this.currentVrmaAction !== nextAction) {
        this.currentVrmaAction.fadeOut(this.clipBlendDuration);
      }
      this.currentVrmaAction = nextAction;
      this.loadedVrmaKey = meta.id;
      this.activeClipMeta = meta;
      this.activeAjian = null;
      this.activeClipLoop = shouldLoop;
      this.isDefaultIdleClip = asDefaultIdle;
      this.clipMode = 'vrma-mixer';
      this.clipBlendAlpha = 0;
      this.onClipChange?.(asDefaultIdle ? null : clipId);
      return true;
    }

    // Ajian Motion procedural clip (primary smooth 3D playback engine)
    const ajian = await loadAjianClipData(clipId);
    if (!ajian || this._disposed) return false;
    if (this.currentVrmaAction) {
      this.currentVrmaAction.fadeOut(Math.min(0.45, this.clipBlendDuration));
      this.currentVrmaAction = null;
      this.loadedVrmaKey = null;
    }
    this.captureCurrentBoneQuats();
    this.activeAjian = ajian;
    this.activeClipMeta = meta;
    this.activeClipTime = 0;
    this.activeClipLoop = forceLoop ?? Boolean(meta.loop);
    this.isDefaultIdleClip = asDefaultIdle;
    this._returningToIdle = false;
    this.clipMode = 'ajian';
    this.clipBlendAlpha = 0;
    this.onClipChange?.(asDefaultIdle ? null : clipId);
    return true;
  }

  async playVrmaBlob(blob: Blob | null, key?: string): Promise<boolean> {
    if (!this.vrm || !this.mixer) return false;
    if (!blob) {
      if (this.currentVrmaAction) {
        this.currentVrmaAction.fadeOut(0.25);
        this.currentVrmaAction = null;
      }
      this.loadedVrmaKey = null;
      this.clipMode = 'idle-pose';
      return true;
    }
    if (key && this.loadedVrmaKey === key && this.currentVrmaAction) return true;
    const url = URL.createObjectURL(blob);
    try {
      const vrmAnim = await loadVrmaAnimationAsset(url);
      if (!vrmAnim) return false;
      const clip = createVRMAnimationClip(
        vrmAnim,
        this.vrm as unknown as Parameters<typeof createVRMAnimationClip>[1]
      );
      const nextAction = this.mixer.clipAction(clip);
      nextAction.reset();
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.fadeIn(0.28).play();
      if (this.currentVrmaAction && this.currentVrmaAction !== nextAction) {
        this.currentVrmaAction.fadeOut(0.28);
      }
      this.currentVrmaAction = nextAction;
      this.loadedVrmaKey = key || `vrma-${Date.now()}`;
      this.clipMode = 'vrma-mixer';
      return true;
    } catch {
      return false;
    } finally {
      URL.revokeObjectURL(url);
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

  setLoopMotion(mode: HitaishiLoopMotionId): void {
    this.loopMotion = mode;
    if (mode === 'wave') void this.playClip('goodbye', true);
    else if (mode === 'think') void this.playClip('thinking', true);
    else if (mode === 'groove') void this.playClip('clapping', true);
    else if (mode === 'idle' && !this.isDefaultIdleClip) void this.playDefaultIdle();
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
    for (let i = 0; i < a.length; i++) this._poseBuf[i] = a[i] + (b[i] - a[i]) * t;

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
          if (this.isVrm0) {
            out.premultiply(_qY180).multiply(_qY180Inv);
          }
        } else {
          out.identity();
        }
      }
    }
    this._hipDeltaY.value = (this._poseBuf[1] - (clip.poses[0]?.[1] || 0)) * 0.45;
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
    const portraitFactor = aspect < 0.78 ? Math.min(1.38, 0.78 / aspect) : 1;
    const targetCamZ = (3.05 / Math.sqrt(zoom)) * portraitFactor;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 7, safeDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 0.96 - (pose.move?.y || 0) * 0.25, 7, safeDt);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, -(pose.move?.x || 0) * 0.65, 7, safeDt);
    this.camera.lookAt(0, Math.min(this.headHeight - 0.54, 0.84), 0);
    this.camera.updateProjectionMatrix();

    this.orbitYawCurrent = THREE.MathUtils.damp(this.orbitYawCurrent, this.orbitYawTarget, 9, safeDt);
    this.stageRoot.rotation.y = this.orbitYawCurrent;

    if (this.vrm) {
      const P = pose.params || ({} as any);
      const exprMap = pose.expr || {};
      const mouthOpen = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));
      const headYaw = THREE.MathUtils.clamp((Number(P.angleX || 0) * Math.PI) / 180 * 0.35, -0.28, 0.28);
      const headPitch = THREE.MathUtils.clamp(-(Number(P.angleY || 0) * Math.PI) / 180 * 0.28, -0.2, 0.2);
      const headRoll = THREE.MathUtils.clamp((Number(P.angleZ || 0) * Math.PI) / 180 * 0.26, -0.18, 0.18);

      // Automatically rotate cute idle motions smoothly in the background via Ajian Motion
      if (this.isDefaultIdleClip && this.elapsed >= this.nextIdleCycleAt) {
        const nextIdle = pickNextCuteIdleClip(this.activeClipMeta?.id || this.activeDefaultIdleId);
        void this.playDefaultIdle(nextIdle);
      }

      if (this.clipMode === 'vrma-mixer' && this.currentVrmaAction && this.mixer) {
        this.mixer.update(safeDt);
        if (this.modelPivot) this.modelPivot.position.y = 0;
      } else if (this.clipMode === 'ajian' && this.activeAjian && this.activeClipMeta) {
        const dur = this.activeAjian.duration;
        this.activeClipTime += safeDt;
        if (this.activeClipTime >= dur) {
          if (this.activeClipLoop) {
            this.activeClipTime %= Math.max(0.001, dur);
          } else if (!this._returningToIdle) {
            this._returningToIdle = true;
            void this.playDefaultIdle(pickNextCuteIdleClip(this.activeClipMeta.id));
          }
        }
        this.sampleAjianDeltasInto(this.activeAjian, this.activeClipTime);
        this.clipBlendAlpha = Math.min(1, this.clipBlendAlpha + safeDt / Math.max(0.18, this.clipBlendDuration));
        const easedAlpha = easeInOutCubic(this.clipBlendAlpha);

        for (let i = 0; i < this.boundBones.length; i++) {
          const b = this.boundBones[i];
          const delta = this._deltas.get(b.stdName);
          if (delta) _qDesiredWorld.copy(delta).multiply(b.restWorldQuat);
          else _qDesiredWorld.copy(b.restWorldQuat);

          if (b.isHead) {
            _euler.set(headPitch, headYaw, headRoll, 'YXZ');
            _qHeadAdd.setFromEuler(_euler);
            _qDesiredWorld.premultiply(_qHeadAdd);
          } else if (b.isChest) {
            _euler.set(Math.sin(this.elapsed * 2.1) * 0.016, 0, 0, 'YXZ');
            _qHeadAdd.setFromEuler(_euler);
            _qDesiredWorld.premultiply(_qHeadAdd);
          }

          if (b.node.parent) {
            b.node.parent.getWorldQuaternion(_qParentWorld);
            this._blendTargetQ.copy(_qParentWorld).invert().multiply(_qDesiredWorld);
          } else {
            this._blendTargetQ.copy(_qDesiredWorld);
          }
          if (easedAlpha < 0.999) {
            const prev = this._prevQuats.get(b.stdName);
            if (prev) b.node.quaternion.copy(prev).slerp(this._blendTargetQ, easedAlpha);
            else b.node.quaternion.copy(this._blendTargetQ);
          } else {
            b.node.quaternion.copy(this._blendTargetQ);
          }
          b.node.updateMatrixWorld(false);
        }
        if (this.modelPivot) {
          this.modelPivot.position.y = Math.max(-0.18, Math.min(0.16, this._hipDeltaY.value * 0.25));
        }
      } else {
        this.applyCleanRelaxedPose(this.elapsed, headYaw, headPitch, headRoll);
        if (this.modelPivot) this.modelPivot.position.y = 0;
      }

      const em = this.vrm.expressionManager;
      if (em) {
        if (this.elapsed >= this.nextBlinkAt) {
          this.blinkTimer = 0;
          this.nextBlinkAt = this.elapsed + 2.5 + Math.random() * 2.8;
        }
        let autoBlink = 0;
        if (this.blinkTimer >= 0) {
          this.blinkTimer += safeDt;
          if (this.blinkTimer < 0.14) autoBlink = Math.sin((this.blinkTimer / 0.14) * Math.PI);
          else this.blinkTimer = -1;
        }
        const blink = Math.max(autoBlink, Math.min(1, 1 - (((P.eyeLOpen ?? 1) + (P.eyeROpen ?? 1)) * 0.5)));
        em.setValue('aa', mouthOpen);
        em.setValue('blink', this.activeClipMeta?.id === 'sleepy' ? Math.max(blink, 0.7) : blink);
        em.setValue('happy', Math.max(Number(P.smile || 0) * 0.8, Number((exprMap as any).smile || 0), Number((exprMap as any).playful || 0) * 0.75));
        em.setValue('angry', Number((exprMap as any).angry || 0));
        em.setValue('sad', Number((exprMap as any).sad || 0));
        em.setValue('relaxed', Number((exprMap as any).shy || 0) * 0.8);
      }

      if (this.glowRingMat) {
        this.glowRingMat.opacity = 0.52 + mouthOpen * 0.24 + Math.sin(this.elapsed * 2.3) * 0.08;
      }

      this.vrm.update(safeDt);
      if (!this._springSettled && this.elapsed > 0.08) {
        this._springSettled = true;
        this.vrm.springBoneManager?.reset?.();
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  head(): { x: number; y: number; rx: number; ry: number } {
    return { x: 0.5, y: 0.24, rx: 0.14, ry: 0.16 };
  }

  anchor(): null {
    return null;
  }

  dispose(): void {
    this._disposed = true;
    this.boundBones = [];
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.currentVrmaAction = null;
    if (this.vrm && this.modelPivot && this.stageRoot) {
      this.stageRoot.remove(this.modelPivot);
      VRMUtils.deepDispose(this.vrm.scene);
      this.vrm = null;
    }
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.stageRoot = null;
    this.modelPivot = null;
    this.glowRingMat = null;
  }
}
