import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Body, BodyExpression, Pose } from '@livliv-dev/player/body';
import type { HitaishiActionId, HitaishiLoopMotionId } from './hitaishiCatalog';

import {
  COMPANION_CLIP_MAP,
  loadVrmaClipData,
  pickNextCuteIdleClip,
  sampleVrmaWorldDeltas,
  type CompanionClipId,
  type LoadedVrmaClip,
  type VrmaClipId,
} from './motionLibrary';

export type AjianClipId = CompanionClipId;

export interface AjianClipMeta {
  id: AjianClipId;
  label: string;
  group: 'Gesture' | 'Locomotion' | 'Step' | 'Companion';
  inPlace?: boolean;
  loop?: boolean;
}

export const AJIAN_MOTION_CLIPS: AjianClipMeta[] = [
  { id: '06-wave', label: 'Turn & Wave', group: 'Gesture', loop: false },
  { id: 'offer-left', label: 'Offer Hand', group: 'Gesture', loop: false },
  { id: 'open', label: 'Turn & Look', group: 'Gesture', loop: false },
  { id: 'align', label: 'Align Pose', group: 'Gesture', loop: false },
  { id: 'raise-cup', label: 'Lift & Reach', group: 'Gesture', loop: false },
  { id: 'sit', label: 'Sit Down', group: 'Gesture', loop: false },
  { id: '04-shoes', label: 'Check Shoe', group: 'Gesture', loop: false },
  { id: 'tray-stop', label: 'Steady Hold', group: 'Gesture', loop: false },
  { id: 'set-case', label: 'Set Down', group: 'Gesture', loop: false },
  { id: 'chop-wrist', label: 'Quick Chop', group: 'Gesture', loop: false },
  { id: 'walk', label: 'Walk Cycle', group: 'Locomotion', inPlace: true, loop: true },
  { id: 'run', label: 'Run Cycle', group: 'Locomotion', inPlace: true, loop: true },
  { id: 'sprint', label: 'Sprint', group: 'Locomotion', inPlace: true, loop: true },
  { id: 'run-hello', label: 'Run & Wave', group: 'Locomotion', inPlace: true, loop: true },
  { id: 'forward', label: 'Step Forward', group: 'Step', inPlace: true, loop: false },
  { id: 'back', label: 'Step Back', group: 'Step', inPlace: true, loop: false },
  { id: 'left', label: 'Step Left', group: 'Step', inPlace: true, loop: false },
  { id: 'right', label: 'Step Right', group: 'Step', inPlace: true, loop: false },
];

export type AjianCompanionTheme = 'aira' | 'selene' | 'kage';

interface CompanionPalette {
  skin: number;
  hair: number;
  hairHighlight: number;
  jacket: number;
  jacketTrim: number;
  skirt: number;
  boots: number;
  irisTop: string;
  irisBot: string;
  accent: number;
  emissive: number;
}

const COMPANION_PALETTES: Record<AjianCompanionTheme, CompanionPalette> = {
  aira: {
    skin: 0xfbe2d4,
    hair: 0x1c1d2e,
    hairHighlight: 0x6366f1,
    jacket: 0xf4f5f8,
    jacketTrim: 0x18181f,
    skirt: 0x1e202b,
    boots: 0x15161d,
    irisTop: '#38bdf8',
    irisBot: '#4338ca',
    accent: 0x38bdf8,
    emissive: 0x60a5fa,
  },
  selene: {
    skin: 0xfce7dc,
    hair: 0xe6e8f2,
    hairHighlight: 0xc084fc,
    jacket: 0x1b1929,
    jacketTrim: 0xe9d5ff,
    skirt: 0x26213a,
    boots: 0x14121f,
    irisTop: '#e879f9',
    irisBot: '#6d28d9',
    accent: 0xc084fc,
    emissive: 0xa855f7,
  },
  kage: {
    skin: 0xf4d6c4,
    hair: 0x18181b,
    hairHighlight: 0xf43f5e,
    jacket: 0x202229,
    jacketTrim: 0xf43f5e,
    skirt: 0x111216,
    boots: 0x0c0d10,
    irisTop: '#fb7185',
    irisBot: '#9f1239',
    accent: 0xf43f5e,
    emissive: 0xfb7185,
  },
};

interface AjianRigJson {
  ids: number[];
  parent: number[];
  rest: number[][];
  names: string[];
}

interface AjianClipJson {
  duration: number;
  poses: number[][];
}

// Reusable module-scope math temporaries (zero GC in render loop)
const _upVec = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpQ0 = new THREE.Quaternion();
const _tmpQ1 = new THREE.Quaternion();
const _tmpQTarget = new THREE.Quaternion();
const _tmpQExtra = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpColor = new THREE.Color();
const _tmpTint = new THREE.Color();

function makeRadialCanvasTex(stops: Array<[number, string]>, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const r = size / 2;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeIrisTexture(topHex: string, botHex: string, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.28, botHex);
  grad.addColorStop(0.75, topHex);
  grad.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle iris radial sheen
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.12)';
    ctx.fillRect(-3, 24, 6, 86);
  }
  ctx.restore();

  // Dark pupil
  ctx.fillStyle = '#070a14';
  ctx.beginPath();
  ctx.arc(128, 130, 44, 0, Math.PI * 2);
  ctx.fill();

  // Crisp studio catchlights
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.beginPath();
  ctx.ellipse(98, 96, 22, 18, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(224,242,254,0.88)';
  ctx.beginPath();
  ctx.arc(162, 158, 9.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso || 1);
  return tex;
}

function makeLimbGeometry(radiusTop: number, radiusBottom: number, length: number): THREE.LatheGeometry {
  const safeLen = Math.max(0.015, length);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(radiusTop * 0.72, safeLen * 0.04),
    new THREE.Vector2(radiusTop, safeLen * 0.18),
    new THREE.Vector2((radiusTop * 0.52 + radiusBottom * 0.48) * 1.03, safeLen * 0.5),
    new THREE.Vector2(radiusBottom, safeLen * 0.84),
    new THREE.Vector2(radiusBottom * 0.72, safeLen * 0.96),
    new THREE.Vector2(0.001, safeLen),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

function makeSegmentMesh(
  fromLocal: THREE.Vector3,
  toLocal: THREE.Vector3,
  radiusStart: number,
  radiusEnd: number,
  material: THREE.Material,
  castShadow = true
): THREE.Mesh {
  _tmpDir.copy(toLocal).sub(fromLocal);
  const len = Math.max(0.015, _tmpDir.length());
  const mesh = new THREE.Mesh(makeLimbGeometry(radiusStart, radiusEnd, len), material);
  mesh.position.copy(fromLocal);
  _tmpDir.normalize();
  mesh.quaternion.setFromUnitVectors(_upVec, _tmpDir);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 3D AI Companion engine driven directly by the MIT-licensed Ajian Motion 51-joint rig & clip library.
 * Uses an original stylized studio humanoid mesh (zero external character files, zero 404s).
 */
export class Ajian3dCompanionBody implements Body {
  readonly format = '3d-ajian';
  private theme: AjianCompanionTheme;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private stageRoot: THREE.Group | null = null;
  private rigRoot: THREE.Group | null = null;
  private isSoftwareGl = false;

  // Ajian 51-joint rig state
  private rigData: AjianRigJson | null = null;
  private bones: THREE.Group[] = [];
  private boneOffsets: THREE.Vector3[] = [];
  private nameToIdx = new Map<string, number>();
  private clipCache = new Map<AjianClipId, AjianClipJson>();
  private clipLoading = new Set<AjianClipId>();

  // Active playback + cross-fade state
  private activeClipId: AjianClipId | null = null;
  private activeClip: AjianClipJson | null = null;
  private activeVrmaClip: LoadedVrmaClip | null = null;
  private readonly _vrmaDeltas = new Map<string, THREE.Quaternion>();
  private readonly _vrmaHipDeltaY = { value: 0 };
  private activeClipTime = 0;
  private activeClipMeta: AjianClipMeta | null = null;
  private blendAlpha = 0; // 0 = idle breathing, 1 = full Ajian clip
  private idleFramePose: number[] | null = null;
  private loopMotion: HitaishiLoopMotionId = 'idle';
  private gestureQueueClip: AjianClipId | null = null;
  private isDefaultIdleClip = true;
  private nextIdleCycleAt = 8.5;
  private elapsed = 0;

  // Turntable user orbit (smoothly damped)
  private orbitYawTarget = 0;
  private orbitYawCurrent = 0;
  private rimMat: THREE.MeshStandardMaterial | null = null;
  private accentMat: THREE.MeshStandardMaterial | null = null;
  private stageGlowMat: THREE.MeshBasicMaterial | null = null;

  // Face expression rig refs
  private eyeOpenGroups: THREE.Group[] = [];
  private happyArcs: THREE.Mesh[] = [];
  private browL: THREE.Mesh | null = null;
  private browR: THREE.Mesh | null = null;
  private cheekMats: THREE.SpriteMaterial[] = [];
  private mouthUpper: THREE.Mesh | null = null;
  private mouthInner: THREE.Mesh | null = null;
  private hairBackGroup: THREE.Group | null = null;
  private extraTextures: THREE.Texture[] = [];

  // Default rest pelvis height to anchor feet on floor
  private restPelvisPos = new THREE.Vector3(0, 0.91, 0);
  private headWorldY = 1.48;
  private onClipChange?: (clipId: AjianClipId | null) => void;

  constructor(
    theme: AjianCompanionTheme = 'aira',
    onClipChange?: (clipId: AjianClipId | null) => void
  ) {
    this.theme = theme;
    this.onClipChange = onClipChange;
  }

  setOrbitYawDelta(deltaRad: number): void {
    this.orbitYawTarget += deltaRad;
  }

  resetOrbitYaw(): void {
    this.orbitYawTarget = 0;
  }

  setLoopMotion(mode: HitaishiLoopMotionId): void {
    this.loopMotion = mode;
    if (mode === 'wave') {
      void this.playAjianClip('06-wave', true);
    } else if (mode === 'groove') {
      void this.playAjianClip('run-hello', true);
    } else if (mode === 'think') {
      void this.playAjianClip('open', true);
    } else if (mode === 'idle') {
      // Gently cross-fade back to calm breathing idle unless a one-shot clip was manually triggered
      this.gestureQueueClip = null;
      if (this.activeClipMeta?.loop) {
        this.activeClip = null;
        this.activeClipId = null;
        this.activeClipMeta = null;
        this.onClipChange?.(null);
      }
    }
  }

  triggerGesture(id: HitaishiActionId): void {
    if (id === 'wave') void this.playAjianClip('06-wave', false);
    else if (id === 'cheer') void this.playAjianClip('raise-cup', false);
    else if (id === 'think') void this.playAjianClip('open', false);
    else if (id === 'groove') void this.playAjianClip('run-hello', false);
    else if (id === 'shy') void this.playAjianClip('offer-left', false);
    else if (id === 'tilt') void this.playAjianClip('align', false);
  }

  async playAjianClip(clipId: AjianClipId | null, forceLoop?: boolean, asDefaultIdle = false): Promise<boolean> {
    if (!clipId) {
      const nextIdle = pickNextCuteIdleClip(this.activeClipId);
      this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5;
      return this.playAjianClip(nextIdle, true, true);
    }
    const libMeta = COMPANION_CLIP_MAP.get(clipId);
    if (!libMeta) return false;

    if (libMeta.source === 'vrma') {
      const vrma = await loadVrmaClipData(clipId as VrmaClipId);
      if (!vrma) return false;
      this.activeVrmaClip = vrma;
      this.activeClip = null;
      this.activeClipId = clipId;
      this.activeClipTime = 0;
      this.isDefaultIdleClip = asDefaultIdle;
      this.activeClipMeta = {
        id: clipId,
        label: libMeta.label,
        group: 'Companion',
        inPlace: true,
        loop: forceLoop ?? libMeta.loop,
      };
      this.onClipChange?.(asDefaultIdle ? null : clipId);
      return true;
    }

    const clip = await this.fetchClip(clipId);
    if (!clip) return false;

    this.activeVrmaClip = null;
    this.activeClipId = clipId;
    this.activeClip = clip;
    this.activeClipTime = 0;
    this.isDefaultIdleClip = asDefaultIdle;
    this.activeClipMeta = {
      id: clipId,
      label: libMeta.label,
      group: libMeta.group === 'Idle' ? 'Companion' : libMeta.group,
      inPlace: libMeta.inPlace ?? true,
      loop: forceLoop ?? libMeta.loop,
    };
    this.onClipChange?.(asDefaultIdle ? null : clipId);
    return true;
  }

  private async fetchClip(clipId: AjianClipId): Promise<AjianClipJson | null> {
    const cached = this.clipCache.get(clipId);
    if (cached) return cached;
    if (this.clipLoading.has(clipId)) return null;
    this.clipLoading.add(clipId);
    try {
      const res = await fetch(`/ajian-motion/${clipId}.json`);
      if (!res.ok) return null;
      const json = (await res.json()) as AjianClipJson;
      if (!json?.poses?.length || !Number.isFinite(json.duration)) return null;
      this.clipCache.set(clipId, json);
      return json;
    } catch {
      return null;
    } finally {
      this.clipLoading.delete(clipId);
    }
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {}

    // Balanced 3-point warm/cool studio lighting rig
    scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x1e1b4b, 0.85));

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.95);
    keyLight.position.set(2.2, 3.6, 2.8);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      keyLight.shadow.camera.left = -1.6;
      keyLight.shadow.camera.right = 1.6;
      keyLight.shadow.camera.top = 2.4;
      keyLight.shadow.camera.bottom = -0.4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc4b5fd, 0.65);
    fillLight.position.set(-2.4, 1.8, 1.8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(0.0, 2.4, -2.6);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 40);
    camera.position.set(0, 1.18, 3.05);
    camera.lookAt(0, 0.92, 0);

    const stageRoot = new THREE.Group();
    const rigRoot = new THREE.Group();
    scene.add(stageRoot);
    stageRoot.add(rigRoot);

    this.buildStageFloor(stageRoot);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.stageRoot = stageRoot;
    this.rigRoot = rigRoot;
  }

  private buildStageFloor(stageRoot: THREE.Group): void {
    const pal = COMPANION_PALETTES[this.theme];
    const shadowTex = makeRadialCanvasTex([
      [0, 'rgba(0,0,0,0.48)'],
      [0.52, 'rgba(0,0,0,0.18)'],
      [1, 'rgba(0,0,0,0)'],
    ], 256);
    this.extraTextures.push(shadowTex);

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.004;
    stageRoot.add(contactShadow);

    // Subtle thin beveled studio plinth ring beneath feet
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.72, 0.022, 48),
      new THREE.MeshStandardMaterial({ color: 0x101118, roughness: 0.35, metalness: 0.72 })
    );
    plinth.position.y = -0.011;
    plinth.receiveShadow = true;
    stageRoot.add(plinth);

    const glowRingMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.stageGlowMat = glowRingMat;
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.685, 0.006, 10, 64), glowRingMat);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.002;
    stageRoot.add(glowRing);
  }

  context(): WebGL2RenderingContext | null {
    return (this.renderer?.getContext() as WebGL2RenderingContext | null) || null;
  }

  async load(): Promise<{ name: string; expressions: BodyExpression[] }> {
    const rigRes = await fetch('/ajian-motion/rig.json');
    if (!rigRes.ok) throw new Error('Failed to load Ajian Motion rig.json');
    const rig = (await rigRes.json()) as AjianRigJson;
    this.rigData = rig;

    this.buildAjianSkeletonAndCharacter(rig);

    // Preload greeting wave clip for natural neutral stance & welcoming entrance
    const waveClip = await this.fetchClip('06-wave');
    if (waveClip?.poses?.length) {
      this.idleFramePose = waveClip.poses[0];
      // Play welcoming turn & wave on first entry
      this.activeClipId = '06-wave';
      this.activeClip = waveClip;
      this.activeClipTime = 0;
      this.activeClipMeta = { ...AJIAN_MOTION_CLIPS[0], loop: false };
      this.blendAlpha = 1;
      this.onClipChange?.('06-wave');
    }

    // Warm-cache walk clip silently in background
    void this.fetchClip('walk');

    return {
      name: this.theme === 'aira' ? 'Aira 3D' : this.theme === 'selene' ? 'Selene 3D' : 'Kage 3D',
      expressions: [
        { id: 'smile', label: 'Happy' },
        { id: 'shy', label: 'Shy' },
        { id: 'playful', label: 'Playful' },
        { id: 'angry', label: 'Fiery' },
        { id: 'sad', label: 'Sad' },
      ],
    };
  }

  private buildAjianSkeletonAndCharacter(rig: AjianRigJson): void {
    if (!this.rigRoot || !this.renderer) return;

    // Clear previous rig if reloading
    while (this.rigRoot.children.length > 0) {
      this.rigRoot.remove(this.rigRoot.children[0]);
    }
    this.bones = [];
    this.boneOffsets = [];
    this.nameToIdx.clear();
    this.eyeOpenGroups = [];
    this.happyArcs = [];
    this.cheekMats = [];

    const idToIdx = new Map<number, number>();
    rig.ids.forEach((id, i) => {
      idToIdx.set(id, i);
      this.nameToIdx.set(rig.names[i], i);
    });

    // Build exact 51-joint hierarchy using rest world positions from rig.json
    for (let i = 0; i < rig.ids.length; i++) {
      const id = rig.ids[i];
      const pid = rig.parent[id];
      const pi = idToIdx.has(pid) ? idToIdx.get(pid)! : -1;
      const g = new THREE.Group();
      g.name = rig.names[i];
      const rest = rig.rest[id] || [0, 0, 0];
      if (pi >= 0) {
        const pRest = rig.rest[rig.ids[pi]] || [0, 0, 0];
        const off = new THREE.Vector3(rest[0] - pRest[0], rest[1] - pRest[1], rest[2] - pRest[2]);
        g.position.copy(off);
        this.boneOffsets.push(off);
      } else {
        const rootOff = new THREE.Vector3(rest[0], rest[1], rest[2]);
        this.restPelvisPos.copy(rootOff);
        g.position.copy(rootOff);
        this.boneOffsets.push(new THREE.Vector3(0, 0, 0));
      }
      this.bones.push(g);
    }

    for (let i = 0; i < rig.ids.length; i++) {
      const id = rig.ids[i];
      const pid = rig.parent[id];
      const pi = idToIdx.has(pid) ? idToIdx.get(pid)! : -1;
      if (pi >= 0) this.bones[pi].add(this.bones[i]);
      else this.rigRoot.add(this.bones[i]);
    }

    const pal = COMPANION_PALETTES[this.theme];
    const cast = !this.isSoftwareGl;

    const skinMat = new THREE.MeshPhysicalMaterial({
      color: pal.skin,
      roughness: 0.56,
      metalness: 0.0,
      sheen: 0.32,
      sheenColor: new THREE.Color(0xfda4af),
      sheenRoughness: 0.72,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: pal.hair,
      roughness: 0.36,
      metalness: 0.14,
    });
    const hairHighlightMat = new THREE.MeshStandardMaterial({
      color: pal.hairHighlight,
      roughness: 0.28,
      metalness: 0.25,
      emissive: pal.hairHighlight,
      emissiveIntensity: 0.16,
    });
    const jacketMat = new THREE.MeshPhysicalMaterial({
      color: pal.jacket,
      roughness: 0.74,
      metalness: 0.04,
      sheen: 0.4,
      sheenColor: new THREE.Color(pal.accent),
      sheenRoughness: 0.65,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: pal.jacketTrim,
      roughness: 0.44,
      metalness: 0.25,
    });
    const skirtMat = new THREE.MeshPhysicalMaterial({
      color: pal.skirt,
      roughness: 0.72,
      metalness: 0.08,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: pal.boots,
      roughness: 0.38,
      metalness: 0.22,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: pal.accent,
      emissive: pal.emissive,
      emissiveIntensity: 0.75,
      roughness: 0.18,
      metalness: 0.85,
    });
    this.accentMat = accentMat;
    this.rimMat = trimMat;

    const getBone = (name: string) => {
      const idx = this.nameToIdx.get(name);
      return idx !== undefined ? this.bones[idx] : null;
    };
    const getOffset = (name: string) => {
      const idx = this.nameToIdx.get(name);
      return idx !== undefined ? this.boneOffsets[idx] : new THREE.Vector3();
    };
    const zero = new THREE.Vector3(0, 0, 0);

    // 1. HIPS / PELVIS + tailored pleated skirt silhouette
    const hipsBone = getBone('hips');
    if (hipsBone) {
      const pelvisCore = new THREE.Mesh(makeLimbGeometry(0.118, 0.128, 0.15), skirtMat);
      pelvisCore.scale.set(1.16, 1.0, 0.78);
      pelvisCore.position.set(0, -0.04, 0.004);
      pelvisCore.castShadow = cast;
      hipsBone.add(pelvisCore);

      // Pleated flared skirt
      const skirtPts = [
        new THREE.Vector2(0.112, 0.06),
        new THREE.Vector2(0.132, 0.0),
        new THREE.Vector2(0.175, -0.14),
        new THREE.Vector2(0.205, -0.24),
        new THREE.Vector2(0.19, -0.245),
      ];
      const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtPts, 28), skirtMat);
      skirt.scale.set(1.06, 1.0, 0.86);
      skirt.position.set(0, 0.02, 0);
      skirt.castShadow = cast;
      skirt.receiveShadow = true;
      hipsBone.add(skirt);

      // Sleek metallic waist belt + front clasp
      const belt = new THREE.Mesh(new THREE.TorusGeometry(0.126, 0.011, 10, 32), trimMat);
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(1.08, 0.82, 1.0);
      belt.position.set(0, 0.068, 0.004);
      hipsBone.add(belt);
      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.014), accentMat);
      clasp.position.set(0, 0.068, 0.105);
      hipsBone.add(clasp);
    }

    // 2. SPINE / WAIST
    const spineBone = getBone('spine');
    if (spineBone) {
      const waist = new THREE.Mesh(makeLimbGeometry(0.102, 0.116, 0.155), trimMat);
      waist.scale.set(1.08, 1.0, 0.72);
      waist.position.set(0, -0.02, 0.004);
      waist.castShadow = cast;
      spineBone.add(waist);
    }

    // 3. CHEST / STUDIO JACKET + collar & luminous core brooch
    const chestBone = getBone('chest');
    if (chestBone) {
      const torso = new THREE.Mesh(makeLimbGeometry(0.132, 0.106, 0.195), jacketMat);
      torso.scale.set(1.16, 1.0, 0.76);
      torso.position.set(0, -0.045, 0.006);
      torso.castShadow = cast;
      torso.receiveShadow = true;
      chestBone.add(torso);

      // Sculpted soft bust/chest contour
      const bust = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), jacketMat);
      bust.scale.set(1.25, 0.78, 0.74);
      bust.position.set(0, 0.042, 0.056);
      bust.castShadow = cast;
      chestBone.add(bust);

      // Dark tailored collar & lapel trim
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 10, 24), trimMat);
      collar.rotation.x = Math.PI / 2.25;
      collar.position.set(0, 0.125, 0.01);
      chestBone.add(collar);

      // Center luminous companion brooch
      const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 1), accentMat);
      brooch.scale.set(0.85, 1.15, 0.55);
      brooch.position.set(0, 0.072, 0.118);
      chestBone.add(brooch);
    }

    // 4. NECK
    const neckBone = getBone('neck');
    if (neckBone) {
      const neckOff = getOffset('head');
      neckBone.add(makeSegmentMesh(zero, neckOff, 0.042, 0.045, skinMat, cast));
      // Sleek studio choker ring
      const choker = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.006, 8, 22), accentMat);
      choker.rotation.x = Math.PI / 2;
      choker.position.set(0, 0.036, 0.003);
      neckBone.add(choker);
    }

    // 5. HEAD + EXPRESSIVE 3D FACE + LAYERED STYLIZED HAIR
    const headBone = getBone('head');
    if (headBone) {
      this.buildStylizedHead(headBone, pal, skinMat, hairMat, hairHighlightMat, accentMat, cast);
      this.headWorldY = (rig.rest[rig.ids[this.nameToIdx.get('head') || 4]]?.[1] || 1.45) + 0.08;
    }

    // 6. SHOULDERS, ARMS, HANDS & 5-FINGER CHAINS
    const sides: Array<{ prefix: 'left' | 'right'; sign: number }> = [
      { prefix: 'left', sign: -1 },
      { prefix: 'right', sign: 1 },
    ];
    for (const { prefix, sign } of sides) {
      const sh = getBone(`${prefix}Shoulder`);
      const ua = getBone(`${prefix}UpperArm`);
      const la = getBone(`${prefix}LowerArm`);
      const ha = getBone(`${prefix}Hand`);
      if (sh) {
        sh.add(makeSegmentMesh(zero, getOffset(`${prefix}UpperArm`), 0.052, 0.048, jacketMat, cast));
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 14), jacketMat);
        puff.position.copy(getOffset(`${prefix}UpperArm`));
        puff.castShadow = cast;
        sh.add(puff);
      }
      if (ua) {
        ua.add(makeSegmentMesh(zero, getOffset(`${prefix}LowerArm`), 0.046, 0.037, jacketMat, cast));
      }
      if (la) {
        la.add(makeSegmentMesh(zero, getOffset(`${prefix}Hand`), 0.036, 0.028, skinMat, cast));
        // Jacket cuff band
        const cuffOff = getOffset(`${prefix}Hand`).clone().multiplyScalar(0.76);
        const cuff = new THREE.Mesh(makeLimbGeometry(0.034, 0.036, 0.042), trimMat);
        cuff.position.copy(cuffOff);
        cuff.quaternion.setFromUnitVectors(_upVec, getOffset(`${prefix}Hand`).clone().normalize());
        la.add(cuff);
      }
      if (ha) {
        const palm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.022), skinMat);
        palm.position.set(sign * 0.022, -0.028, 0.004);
        palm.castShadow = cast;
        ha.add(palm);

        const fingerChains: Array<[string, string, string, number]> = [
          ['IndexProximal', 'IndexIntermediate', 'IndexDistal', 0.0075],
          ['MiddleProximal', 'MiddleIntermediate', 'MiddleDistal', 0.0078],
          ['RingProximal', 'RingIntermediate', 'RingDistal', 0.0072],
          ['LittleProximal', 'LittleIntermediate', 'LittleDistal', 0.0062],
          ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal', 0.0085],
        ];
        for (const [b1Name, b2Name, b3Name, rad] of fingerChains) {
          const b1 = getBone(`${prefix}${b1Name}`);
          const b2 = getBone(`${prefix}${b2Name}`);
          const b3 = getBone(`${prefix}${b3Name}`);
          if (b1 && b2) b1.add(makeSegmentMesh(zero, getOffset(`${prefix}${b2Name}`), rad, rad * 0.88, skinMat, false));
          if (b2 && b3) b2.add(makeSegmentMesh(zero, getOffset(`${prefix}${b3Name}`), rad * 0.88, rad * 0.78, skinMat, false));
          if (b3) {
            const tip = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.76, 8, 8), skinMat);
            tip.position.set(sign * 0.008, -0.01, 0.002);
            b3.add(tip);
          }
        }
      }
    }

    // 7. LEGS, SOCKS, SCULPTED STUDIO BOOTS
    for (const { prefix } of sides) {
      const ul = getBone(`${prefix}UpperLeg`);
      const ll = getBone(`${prefix}LowerLeg`);
      const ft = getBone(`${prefix}Foot`);
      const ts = getBone(`${prefix}Toes`);
      if (ul) {
        const kneeOff = getOffset(`${prefix}LowerLeg`);
        ul.add(makeSegmentMesh(zero, kneeOff, 0.072, 0.052, skinMat, cast));
        const thighBand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), skinMat);
        thighBand.scale.set(1, 0.9, 1);
        ul.add(thighBand);
        const knee = new THREE.Mesh(new THREE.SphereGeometry(0.049, 14, 12), skinMat);
        knee.position.copy(kneeOff);
        ul.add(knee);
      }
      if (ll) {
        const ankleOff = getOffset(`${prefix}Foot`);
        // Upper leg segment + sleek high boot cuff
        ll.add(makeSegmentMesh(zero, ankleOff, 0.051, 0.036, bootMat, cast));
        const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 20), accentMat);
        topRim.rotation.x = Math.PI / 2;
        topRim.position.set(0, -0.055, 0);
        ll.add(topRim);
      }
      if (ft) {
        const toeOff = getOffset(`${prefix}Toes`);
        // Sculpted boot foot & sole grounded cleanly to y=0
        const footBody = makeSegmentMesh(new THREE.Vector3(0, -0.025, -0.025), new THREE.Vector3(toeOff.x, -0.032, toeOff.z), 0.044, 0.038, bootMat, cast);
        ft.add(footBody);
        const sole = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.024, 0.19), trimMat);
        sole.position.set(0, -0.062, 0.048);
        sole.receiveShadow = true;
        sole.castShadow = cast;
        ft.add(sole);
      }
      if (ts) {
        const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), bootMat);
        toeCap.scale.set(1.06, 0.58, 1.15);
        toeCap.position.set(0, -0.005, 0.015);
        ts.add(toeCap);
      }
    }
  }

  private buildStylizedHead(
    headBone: THREE.Group,
    pal: CompanionPalette,
    skinMat: THREE.Material,
    hairMat: THREE.Material,
    hairHighlightMat: THREE.Material,
    accentMat: THREE.Material,
    cast: boolean
  ): void {
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.095, 0.012);
    headBone.add(headPivot);

    // Sculpted soft-anime rounded head silhouette
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.118, 28, 24), skinMat);
    skull.scale.set(0.96, 1.04, 0.94);
    skull.castShadow = cast;
    skull.receiveShadow = true;
    headPivot.add(skull);

    // Soft rounded chin taper
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 14), skinMat);
    chin.scale.set(1.02, 0.72, 0.85);
    chin.position.set(0, -0.078, 0.032);
    headPivot.add(chin);

    // Delicate ears + metallic ear-cuff rings
    ([-1, 1] as const).forEach((s) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), skinMat);
      ear.scale.set(0.45, 1.15, 0.8);
      ear.position.set(s * 0.112, -0.008, -0.005);
      headPivot.add(ear);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0032, 8, 16), accentMat);
      cuff.position.set(s * 0.121, -0.02, -0.002);
      cuff.rotation.y = Math.PI / 2;
      headPivot.add(cuff);
    });

    // Subtle sculpted nose
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.02, 10), skinMat);
    nose.rotation.x = Math.PI / 2.2;
    nose.position.set(0, -0.022, 0.114);
    headPivot.add(nose);

    // Layered expressive 3D Eyes
    const maxAniso = this.renderer?.capabilities.getMaxAnisotropy() || 1;
    const irisTex = makeIrisTexture(pal.irisTop, pal.irisBot, maxAniso);
    const cheekTex = makeRadialCanvasTex([
      [0, 'rgba(255,130,165,0.92)'],
      [0.5, 'rgba(251,113,133,0.38)'],
      [1, 'rgba(251,113,133,0)'],
    ], 128);
    this.extraTextures.push(irisTex, cheekTex);

    ([-1, 1] as const).forEach((s) => {
      const eyeSocket = new THREE.Group();
      eyeSocket.position.set(s * 0.044, -0.002, 0.097);
      eyeSocket.rotation.y = s * 0.24;

      const openGrp = new THREE.Group();
      const sclera = new THREE.Mesh(
        new THREE.CircleGeometry(0.026, 20),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc })
      );
      sclera.scale.set(1.06, 1.0, 1);

      const iris = new THREE.Mesh(
        new THREE.CircleGeometry(0.02, 22),
        new THREE.MeshBasicMaterial({ map: irisTex, transparent: true })
      );
      iris.position.z = 0.003;

      const lashCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.028, 0.004, 0.005),
        new THREE.Vector3(0, 0.026, 0.007),
        new THREE.Vector3(0.029, 0.008, 0.005),
      ]);
      const lash = new THREE.Mesh(
        new THREE.TubeGeometry(lashCurve, 14, 0.0046, 6, false),
        new THREE.MeshBasicMaterial({ color: 0x0f1018 })
      );
      openGrp.add(sclera, iris, lash);
      this.eyeOpenGroups.push(openGrp);

      // Happy / winking arc
      const arcCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.026, -0.004, 0.007),
        new THREE.Vector3(0, 0.017, 0.009),
        new THREE.Vector3(0.026, -0.004, 0.007),
      ]);
      const happyArc = new THREE.Mesh(
        new THREE.TubeGeometry(arcCurve, 14, 0.0045, 6, false),
        new THREE.MeshBasicMaterial({ color: 0x0f1018, transparent: true, opacity: 0 })
      );
      this.happyArcs.push(happyArc);

      eyeSocket.add(openGrp, happyArc);
      headPivot.add(eyeSocket);

      // Rosy cheek blush
      const cMat = new THREE.SpriteMaterial({
        map: cheekTex,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      this.cheekMats.push(cMat);
      const blush = new THREE.Sprite(cMat);
      blush.scale.set(0.056, 0.032, 1);
      blush.position.set(s * 0.068, -0.036, 0.094);
      headPivot.add(blush);
    });

    // Expressive eyebrows
    const makeBrow = (s: -1 | 1) => {
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.024, -0.002, 0.002),
        new THREE.Vector3(0, 0.006, 0.004),
        new THREE.Vector3(0.024, -0.001, 0.002),
      ]);
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.0028, 6, false), hairMat);
      m.position.set(s * 0.044, 0.04, 0.104);
      m.rotation.y = s * 0.2;
      headPivot.add(m);
      return m;
    };
    this.browL = makeBrow(-1);
    this.browR = makeBrow(1);

    // Expressive animated 3D mouth (lips + interior depth for live speech lip-sync!)
    const mouthGrp = new THREE.Group();
    mouthGrp.position.set(0, -0.056, 0.104);
    const mouthInner = new THREE.Mesh(
      new THREE.CircleGeometry(0.018, 16),
      new THREE.MeshBasicMaterial({ color: 0x7f1d3a, transparent: true, opacity: 0.85 })
    );
    mouthInner.scale.set(1.25, 0.12, 1);
    const lipLine = new THREE.Mesh(
      new THREE.TorusGeometry(0.019, 0.0028, 8, 20, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0xbe4b68 })
    );
    lipLine.rotation.z = Math.PI;
    lipLine.position.set(0, 0.004, 0.002);
    mouthGrp.add(mouthInner, lipLine);
    headPivot.add(mouthGrp);
    this.mouthInner = mouthInner;
    this.mouthUpper = lipLine;

    // Stylized layered hair crown + swept bangs + cheek-framing locks + back hair flow
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat
    );
    hairCap.scale.set(1.01, 1.06, 1.01);
    hairCap.position.set(0, 0.012, -0.008);
    hairCap.castShadow = cast;
    headPivot.add(hairCap);

    // Luminous top hair halo-strand accent
    const highlightBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.118, 0.008, 8, 32, Math.PI * 0.85),
      hairHighlightMat
    );
    highlightBand.rotation.x = Math.PI / 2.6;
    highlightBand.rotation.z = Math.PI * 0.08;
    highlightBand.position.set(0, 0.088, 0.024);
    headPivot.add(highlightBand);

    // Swept anime bangs
    [-0.068, -0.032, 0.004, 0.04, 0.072].forEach((bx, idx) => {
      const bang = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.082 + (idx % 2) * 0.018, 10), hairMat);
      bang.position.set(bx, 0.064, 0.098 - Math.abs(bx) * 0.25);
      bang.rotation.x = Math.PI + 0.18;
      bang.rotation.z = bx * 1.4;
      bang.scale.set(0.95, 1.0, 0.45);
      headPivot.add(bang);
    });

    // Cheek-framing side locks
    ([-1, 1] as const).forEach((s) => {
      const lock = new THREE.Mesh(makeLimbGeometry(0.024, 0.008, 0.21), hairMat);
      lock.position.set(s * 0.105, 0.025, 0.045);
      lock.rotation.z = Math.PI + s * 0.1;
      lock.rotation.x = 0.08;
      lock.castShadow = cast;
      headPivot.add(lock);
    });

    // Flowing back hair group (subtle secondary sway in render loop!)
    const backHair = new THREE.Group();
    backHair.position.set(0, 0.035, -0.085);
    const backMass = new THREE.Mesh(makeLimbGeometry(0.115, 0.085, 0.36), hairMat);
    backMass.scale.set(1.08, 1.0, 0.56);
    backMass.rotation.x = Math.PI + 0.1;
    backMass.castShadow = cast;
    backHair.add(backMass);
    ([-0.07, 0.07] as const).forEach((sx) => {
      const strand = new THREE.Mesh(makeLimbGeometry(0.032, 0.012, 0.42), hairMat);
      strand.position.set(sx, -0.02, -0.01);
      strand.rotation.x = Math.PI + 0.14;
      strand.rotation.z = sx * -0.9;
      backHair.add(strand);
    });
    headPivot.add(backHair);
    this.hairBackGroup = backHair;

    // Subtle futuristic hair clip accessory
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.009, 0.012), accentMat);
    clip.position.set(-0.072, 0.068, 0.104);
    clip.rotation.z = 0.42;
    headPivot.add(clip);
  }

  private samplePoseInto(clip: AjianClipJson, timeSec: number, outPose: number[]): void {
    const n = clip.poses.length;
    if (n === 1) {
      const p0 = clip.poses[0];
      for (let i = 0; i < p0.length; i++) outPose[i] = p0[i];
      return;
    }
    const dur = Math.max(0.001, clip.duration);
    const u = Math.max(0, Math.min(1, timeSec / dur)) * (n - 1);
    const i0 = Math.min(n - 2, Math.floor(u));
    const i1 = i0 + 1;
    const t = u - i0;
    const a = clip.poses[i0];
    const b = clip.poses[i1];

    // Linearly interpolate pelvis XYZ
    outPose[0] = a[0] + (b[0] - a[0]) * t;
    outPose[1] = a[1] + (b[1] - a[1]) * t;
    outPose[2] = a[2] + (b[2] - a[2]) * t;

    // Slerp all 51 joint quaternions
    for (let j = 0; j < 51; j++) {
      const base = 3 + j * 4;
      _tmpQ0.set(a[base], a[base + 1], a[base + 2], a[base + 3]).normalize();
      _tmpQ1.set(b[base], b[base + 1], b[base + 2], b[base + 3]).normalize();
      if (_tmpQ0.dot(_tmpQ1) < 0) {
        _tmpQ1.set(-_tmpQ1.x, -_tmpQ1.y, -_tmpQ1.z, -_tmpQ1.w);
      }
      _tmpQ0.slerp(_tmpQ1, t);
      outPose[base] = _tmpQ0.x;
      outPose[base + 1] = _tmpQ0.y;
      outPose[base + 2] = _tmpQ0.z;
      outPose[base + 3] = _tmpQ0.w;
    }
  }

  private readonly _poseBuf = new Array<number>(207).fill(0);

  render(canvas: HTMLCanvasElement, pose: Pose, w: number, h: number, dt: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.rigRoot) return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.elapsed += safeDt;

    if (canvas.width !== w || canvas.height !== h) {
      this.renderer.setSize(w, h, false);
    }
    const aspect = Math.max(0.35, w / Math.max(1, h));
    this.camera.aspect = aspect;

    // Framing scales smoothly with Hitaishi's zoom & portrait mobile viewports
    const zoom = Math.max(0.65, Math.min(1.6, pose.move?.s || 1));
    const portraitFactor = aspect < 0.78 ? Math.min(1.45, 0.78 / aspect) : 1;
    const targetCamZ = (3.05 / Math.sqrt(zoom)) * portraitFactor;
    const targetCamY = 1.04 - (pose.move?.y || 0) * 0.25;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 7, safeDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 7, safeDt);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, -(pose.move?.x || 0) * 0.65, 7, safeDt);
    this.camera.lookAt(0, Math.min(this.headWorldY - 0.56, 0.96), 0);
    this.camera.updateProjectionMatrix();

    // Smooth turntable orbit rotation
    this.orbitYawCurrent = THREE.MathUtils.damp(this.orbitYawCurrent, this.orbitYawTarget, 9, safeDt);
    if (this.stageRoot) {
      this.stageRoot.rotation.y = this.orbitYawCurrent;
    }

    const P = pose.params || ({} as any);
    const expr = pose.expr || {};
    const smileW = Math.max(Number(expr.smile || 0), Number(P.smile || 0) * 0.65);
    const shyW = Number(expr.shy || 0);
    const playfulW = Number(expr.playful || 0);
    const angryW = Number(expr.angry || 0);
    const sadW = Number(expr.sad || 0);
    const mouthOpen = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));

    // 1. Update 51-joint Ajian Motion + VRMA skeleton playback with smooth cute-idle auto-cycling
    if (this.bones.length === 51) {
      if ((!this.activeClip && !this.activeVrmaClip) || (this.isDefaultIdleClip && this.elapsed >= this.nextIdleCycleAt)) {
        this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5;
        const nextIdle = pickNextCuteIdleClip(this.activeClipId);
        void this.playAjianClip(nextIdle, true, true);
      }

      const hasClip = Boolean((this.activeClip || this.activeVrmaClip) && this.activeClipMeta);
      const targetBlend = hasClip ? 1 : 0;
      this.blendAlpha = THREE.MathUtils.damp(this.blendAlpha, targetBlend, 6.2, safeDt);

      if (hasClip && this.activeClipMeta) {
        const dur = this.activeVrmaClip ? this.activeVrmaClip.duration : this.activeClip!.duration;
        this.activeClipTime += safeDt;
        if (this.activeClipTime >= dur) {
          if (this.activeClipMeta.loop) {
            this.activeClipTime %= Math.max(0.001, dur);
          } else {
            this.activeClipTime = dur;
            this.nextIdleCycleAt = this.elapsed + 8.5 + Math.random() * 5;
            void this.playAjianClip(pickNextCuteIdleClip(this.activeClipId), true, true);
          }
        }
      }

      const activeVrma = this.activeVrmaClip;
      const activeClip = this.activeClip;
      if (activeVrma) {
        sampleVrmaWorldDeltas(
          activeVrma,
          this.activeClipTime,
          Boolean(this.activeClipMeta?.loop),
          this._vrmaDeltas,
          this._vrmaHipDeltaY
        );
        const hips = this.bones[0];
        hips.position.x = THREE.MathUtils.damp(hips.position.x, 0, 10, safeDt);
        hips.position.y = THREE.MathUtils.damp(hips.position.y, this.restPelvisPos.y + this._vrmaHipDeltaY.value * 0.45, 10, safeDt);
        hips.position.z = THREE.MathUtils.damp(hips.position.z, 0, 10, safeDt);

        for (let j = 0; j < 51; j++) {
          const jointName = this.rigData?.names?.[j];
          const delta = jointName ? this._vrmaDeltas.get(jointName) : undefined;
          if (delta) {
            _tmpQTarget.copy(delta).normalize();
          } else {
            _tmpQTarget.identity();
          }
          this.bones[j].quaternion.slerp(_tmpQTarget, Math.min(1, safeDt * 12));
        }
      } else if (activeClip) {
        this.samplePoseInto(activeClip, this.activeClipTime, this._poseBuf);
        const hips = this.bones[0];
        const px = this.activeClipMeta?.inPlace ? 0 : this._poseBuf[0] * 0.45;
        const py = this._poseBuf[1];
        const pz = this.activeClipMeta?.inPlace ? 0 : this._poseBuf[2] * 0.3;
        hips.position.x = THREE.MathUtils.damp(hips.position.x, px, 12, safeDt);
        hips.position.y = THREE.MathUtils.damp(hips.position.y, py, 12, safeDt);
        hips.position.z = THREE.MathUtils.damp(hips.position.z, pz, 12, safeDt);

        for (let j = 0; j < 51; j++) {
          const base = 3 + j * 4;
          _tmpQTarget.set(
            this._poseBuf[base],
            this._poseBuf[base + 1],
            this._poseBuf[base + 2],
            this._poseBuf[base + 3]
          ).normalize();
          this.bones[j].quaternion.slerp(_tmpQTarget, Math.min(1, safeDt * 14));
        }
      } else {
        // Calm standing breathing idle rooted cleanly in Ajian neutral pose
        const breath = Math.sin(this.elapsed * 1.9);
        const sway = Math.sin(this.elapsed * 0.9);
        const hips = this.bones[0];
        hips.position.x = THREE.MathUtils.damp(hips.position.x, sway * 0.014, 5, safeDt);
        hips.position.y = THREE.MathUtils.damp(hips.position.y, this.restPelvisPos.y + breath * 0.008, 6, safeDt);
        hips.position.z = THREE.MathUtils.damp(hips.position.z, 0, 5, safeDt);

        for (let j = 0; j < 51; j++) {
          if (this.idleFramePose) {
            const base = 3 + j * 4;
            _tmpQTarget.set(
              this.idleFramePose[base],
              this.idleFramePose[base + 1],
              this.idleFramePose[base + 2],
              this.idleFramePose[base + 3]
            ).normalize();
          } else {
            _tmpQTarget.identity();
          }
          // Subtle living chest/spine breath
          if (j === 1 || j === 2) {
            _tmpEuler.set(breath * 0.018, 0, sway * 0.015);
            _tmpQExtra.setFromEuler(_tmpEuler);
            _tmpQTarget.multiply(_tmpQExtra);
          }
          this.bones[j].quaternion.slerp(_tmpQTarget, Math.min(1, safeDt * 5.5));
        }
      }

      // Layer live head look-at, speaking bob & conversational gaze right onto the head/neck bones!
      const headIdx = this.nameToIdx.get('head');
      const neckIdx = this.nameToIdx.get('neck');
      const talkBob = mouthOpen * Math.sin(this.elapsed * 11) * 0.045;
      const headYaw = THREE.MathUtils.degToRad((Number(P.angleX || 0)) * 0.55);
      const headPitch = THREE.MathUtils.degToRad(-(Number(P.angleY || 0)) * 0.45) + talkBob;
      const headRoll = THREE.MathUtils.degToRad(-(Number(P.angleZ || 0)) * 0.42);
      if (headIdx !== undefined) {
        _tmpEuler.set(headPitch, headYaw, headRoll);
        _tmpQExtra.setFromEuler(_tmpEuler);
        this.bones[headIdx].quaternion.multiply(_tmpQExtra);
      }
      if (neckIdx !== undefined) {
        _tmpEuler.set(headPitch * 0.25, headYaw * 0.25, headRoll * 0.2);
        _tmpQExtra.setFromEuler(_tmpEuler);
        this.bones[neckIdx].quaternion.multiply(_tmpQExtra);
      }
    }

    // 2. Hair secondary sway
    if (this.hairBackGroup) {
      this.hairBackGroup.rotation.z = Math.sin(this.elapsed * 2.1) * 0.035;
      this.hairBackGroup.rotation.x = Math.sin(this.elapsed * 1.4) * 0.025 + (this.activeClipMeta?.id === 'run' || this.activeClipMeta?.id === 'sprint' ? 0.24 : 0);
    }

    // 3. Facial expression & lip-sync animations
    const lerpFast = Math.min(1, safeDt * 13);
    const openL = Math.max(0.05, Math.min(1.1, Number(P.eyeLOpen ?? 1)));
    const openR = Math.max(0.05, Math.min(1.1, Number(P.eyeROpen ?? 1)));
    const happySquintL = Math.max(0, Math.min(1, (smileW - 0.38) * 1.55));
    const happySquintR = Math.max(happySquintL, Math.min(1, playfulW * 1.45));

    [happySquintL, happySquintR].forEach((sq, idx) => {
      const og = this.eyeOpenGroups[idx];
      const arc = this.happyArcs[idx];
      const eOpen = idx === 0 ? openL : openR;
      if (og) {
        og.visible = sq < 0.72;
        og.scale.y = Math.max(0.06, eOpen * (1 - sq * 0.7));
      }
      if (arc) {
        const m = arc.material as THREE.MeshBasicMaterial;
        m.opacity = THREE.MathUtils.lerp(m.opacity, sq > 0.28 ? 0.96 : 0, lerpFast);
        arc.visible = m.opacity > 0.02;
      }
    });

    if (this.browL && this.browR) {
      const lift = Number(P.browLY || 0) * 0.008 + smileW * 0.006 - angryW * 0.008;
      this.browL.position.y = THREE.MathUtils.lerp(this.browL.position.y, 0.04 + lift + playfulW * 0.005, lerpFast);
      this.browR.position.y = THREE.MathUtils.lerp(this.browR.position.y, 0.04 + lift, lerpFast);
      const tilt = -angryW * 0.28 + sadW * 0.25 + shyW * 0.14;
      this.browL.rotation.z = THREE.MathUtils.lerp(this.browL.rotation.z, tilt, lerpFast);
      this.browR.rotation.z = THREE.MathUtils.lerp(this.browR.rotation.z, -tilt, lerpFast);
    }

    const targetBlush = Math.min(0.82, 0.24 + shyW * 0.55 + smileW * 0.25 + playfulW * 0.2);
    this.cheekMats.forEach((m) => {
      m.opacity = THREE.MathUtils.lerp(m.opacity, targetBlush, lerpFast * 0.6);
    });

    if (this.mouthInner) {
      const openScaleY = 0.08 + mouthOpen * 0.95 + Math.max(0, smileW - 0.5) * 0.35;
      this.mouthInner.scale.y = THREE.MathUtils.lerp(this.mouthInner.scale.y, openScaleY, lerpFast);
      this.mouthInner.scale.x = THREE.MathUtils.lerp(this.mouthInner.scale.x, 1.05 + smileW * 0.28 + playfulW * 0.2, lerpFast);
    }
    if (this.mouthUpper) {
      const flip = angryW > 0.3 || sadW > 0.3 ? 0 : Math.PI;
      this.mouthUpper.rotation.z = flip;
      this.mouthUpper.position.y = flip === 0 ? -0.012 : 0.005;
    }

    // 4. Live emotion color morph across brooch, choker, boot rim & stage glow ring
    const pal = COMPANION_PALETTES[this.theme];
    _tmpColor.setHex(pal.emissive);
    if (angryW > 0.2) _tmpColor.lerp(_tmpTint.setHex(0xf97316), Math.min(1, angryW));
    else if (shyW > 0.2) _tmpColor.lerp(_tmpTint.setHex(0xf472b6), Math.min(1, shyW));
    else if (playfulW > 0.2) _tmpColor.lerp(_tmpTint.setHex(0xc084fc), Math.min(1, playfulW));
    else if (sadW > 0.2) _tmpColor.lerp(_tmpTint.setHex(0x60a5fa), Math.min(1, sadW));
    else if (smileW > 0.2) _tmpColor.lerp(_tmpTint.setHex(0x34d399), Math.min(0.8, smileW * 0.8));

    if (this.accentMat) this.accentMat.emissive.lerp(_tmpColor, lerpFast * 0.5);
    if (this.stageGlowMat) this.stageGlowMat.color.lerp(_tmpColor, lerpFast * 0.5);

    this.renderer.render(this.scene, this.camera);
  }

  head(): { x: number; y: number; rx: number; ry: number } {
    return { x: 0.5, y: 0.24, rx: 0.14, ry: 0.16 };
  }

  dispose(): void {
    this.scene?.traverse((obj: any) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m: any) => m.dispose?.());
      else obj.material?.dispose?.();
    });
    this.extraTextures.forEach((t) => t.dispose());
    this.extraTextures = [];
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }
}
