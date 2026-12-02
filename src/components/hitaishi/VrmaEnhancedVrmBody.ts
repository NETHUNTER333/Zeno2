import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation';
import type { Body, BodyExpression, Pose } from '@livliv-dev/player/body';
import type { HitaishiActionId, HitaishiLoopMotionId } from './hitaishiCatalog';

export class VrmaEnhancedVrmBody implements Body {
  readonly format = 'vrm';
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private vrm: VRM | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private currentVrmaAction: THREE.AnimationAction | null = null;
  private loadedVrmaKey: string | null = null;
  private elapsed = 0;
  private gestureId: HitaishiActionId | null = null;
  private gestureTime = 0;
  private gestureDuration = 0;
  private loopMotion: HitaishiLoopMotionId = 'idle';
  private isVrm0 = false;
  private headHeight = 1.48;

  attach(canvas: HTMLCanvasElement): void {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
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

    const fillLight = new THREE.DirectionalLight(0xc4b5fd, 0.55);
    fillLight.position.set(-2.0, 1.2, 1.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(0.0, 2.2, -2.5);
    scene.add(rimLight);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x1e1b4b, 0.55));

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
    camera.position.set(0, 1.38, 2.35);
    camera.lookAt(0, 1.32, 0);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
  }

  context(): WebGL2RenderingContext | null {
    return (this.renderer?.getContext() as WebGL2RenderingContext | null) || null;
  }

  async load(files: Map<string, Blob>): Promise<{ name: string; expressions: BodyExpression[] }> {
    if (!this.scene) throw new Error('VrmaEnhancedVrmBody not attached');

    let vrmBlob: Blob | null = null;
    let fileName = 'VRM Avatar';
    for (const [k, b] of files.entries()) {
      if (k.toLowerCase().endsWith('.vrm') || !vrmBlob) {
        vrmBlob = b;
        fileName = k.replace(/\.[^.]+$/, '') || fileName;
      }
    }
    if (!vrmBlob) throw new Error('No .vrm model file found');

    const url = URL.createObjectURL(vrmBlob);
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) throw new Error('File does not contain a valid VRM rig');

      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.removeUnnecessaryJoints(gltf.scene);

      this.isVrm0 = vrm.meta?.metaVersion === '0';
      if (this.isVrm0) {
        VRMUtils.rotateVRM0(vrm);
      }

      vrm.scene.traverse((obj) => {
        obj.frustumCulled = false;
      });

      if (this.vrm) {
        this.scene.remove(this.vrm.scene);
        VRMUtils.deepDispose(this.vrm.scene);
      }
      this.vrm = vrm;
      this.scene.add(vrm.scene);
      this.mixer = new THREE.AnimationMixer(vrm.scene);

      const headNode = vrm.humanoid?.getNormalizedBoneNode('head');
      if (headNode) {
        const worldPos = new THREE.Vector3();
        vrm.scene.updateMatrixWorld(true);
        headNode.getWorldPosition(worldPos);
        if (worldPos.y > 0.3 && worldPos.y < 3.0) {
          this.headHeight = worldPos.y;
        }
      }
      if (this.camera) {
        this.camera.position.set(0, this.headHeight - 0.12, 2.3);
        this.camera.lookAt(0, this.headHeight - 0.18, 0);
      }

      const expressions: BodyExpression[] = [
        { id: 'smile', label: 'Happy' },
        { id: 'shy', label: 'Shy' },
        { id: 'playful', label: 'Playful' },
        { id: 'angry', label: 'Fiery' },
        { id: 'sad', label: 'Sad' },
      ];
      return { name: fileName, expressions };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async playVrmaBlob(blob: Blob | null, key?: string): Promise<boolean> {
    if (!this.vrm || !this.mixer) return false;
    if (!blob) {
      if (this.currentVrmaAction) {
        this.currentVrmaAction.fadeOut(0.25);
        this.currentVrmaAction = null;
      }
      this.loadedVrmaKey = null;
      return true;
    }
    if (key && this.loadedVrmaKey === key && this.currentVrmaAction) {
      return true;
    }
    const url = URL.createObjectURL(blob);
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
      const gltf = await loader.loadAsync(url);
      const vrmAnimations = gltf.userData.vrmAnimations;
      if (!Array.isArray(vrmAnimations) || vrmAnimations.length === 0) {
        return false;
      }
      const clip = createVRMAnimationClip(
        vrmAnimations[0],
        this.vrm as unknown as Parameters<typeof createVRMAnimationClip>[1],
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
      return true;
    } catch (err) {
      console.warn('[VrmaEnhancedVrmBody] Failed to load VRMA clip:', err);
      return false;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  triggerGesture(id: HitaishiActionId): void {
    this.gestureId = id;
    this.gestureTime = 0;
    this.gestureDuration = id === 'wave' || id === 'cheer' || id === 'groove' ? 2.4 : 1.5;
  }

  setLoopMotion(mode: HitaishiLoopMotionId): void {
    this.loopMotion = mode;
    if (mode !== 'vrma' && this.currentVrmaAction) {
      this.currentVrmaAction.fadeOut(0.25);
      this.currentVrmaAction = null;
      this.loadedVrmaKey = null;
    }
  }

  render(canvas: HTMLCanvasElement, pose: Pose, w: number, h: number, dt: number): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.elapsed += safeDt;

    if (canvas.width !== w || canvas.height !== h) {
      this.renderer.setSize(w, h, false);
    }
    const aspect = w / Math.max(1, h);
    if (Math.abs(this.camera.aspect - aspect) > 0.002) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    if (this.vrm) {
      const P = pose.params || ({} as any);
      const exprMap = pose.expr || {};
      const dir = this.isVrm0 ? -1 : 1;

      if (this.currentVrmaAction && this.mixer && this.loopMotion === 'vrma') {
        this.mixer.update(safeDt);
      } else {
        const hmd = this.vrm.humanoid;
        const setRot = (bone: Parameters<NonNullable<typeof hmd>['getNormalizedBoneNode']>[0], x: number, y: number, z: number) => {
          const n = hmd?.getNormalizedBoneNode(bone);
          if (n) n.rotation.set(x, y, z);
        };

        const t = this.elapsed;
        const breath = Math.sin(t * 1.9);

        let lArmZ = -1.16 + Math.sin(t * 1.1) * 0.03;
        let rArmZ = 1.16 - Math.sin(t * 1.1) * 0.03;
        let lArmX = 0.06;
        let rArmX = 0.06;
        let lForearmZ = -0.14;
        let rForearmZ = 0.14;
        let spineZ = Math.sin(t * 0.9) * 0.025 + ((P.bodyZ || 0) * Math.PI) / 180 * 0.35;
        let spineX = breath * 0.022;
        let headExtraX = 0;
        let headExtraY = 0;
        let headExtraZ = 0;
        let rootY = Math.max(0, Number(pose.move?.y || 0)) * 0.18;

        if (this.loopMotion === 'groove') {
          spineZ += Math.sin(t * 3.6) * 0.09;
          spineX += Math.abs(Math.sin(t * 3.6)) * 0.04;
          lArmZ = -0.75 + Math.sin(t * 3.6) * 0.25;
          rArmZ = 0.75 + Math.sin(t * 3.6) * 0.25;
          lForearmZ = -0.65;
          rForearmZ = 0.65;
          headExtraZ += Math.sin(t * 3.6) * 0.14;
          rootY += Math.abs(Math.sin(t * 3.6)) * 0.025;
        } else if (this.loopMotion === 'think') {
          rArmZ = 0.32;
          rArmX = -0.58;
          rForearmZ = 1.25;
          headExtraZ += 0.16;
          headExtraX -= 0.08;
        } else if (this.loopMotion === 'wave') {
          rArmZ = -0.75;
          rArmX = -0.25;
          rForearmZ = 0.65 + Math.sin(t * 7.2) * 0.32;
          headExtraZ -= 0.08;
        }

        if (this.gestureId) {
          this.gestureTime += safeDt;
          const p = Math.min(1, this.gestureTime / Math.max(0.2, this.gestureDuration));
          const env = Math.sin(p * Math.PI);
          if (this.gestureId === 'wave') {
            rArmZ = THREE.MathUtils.lerp(rArmZ, -0.82, env);
            rArmX = THREE.MathUtils.lerp(rArmX, -0.25, env);
            rForearmZ = THREE.MathUtils.lerp(rForearmZ, 0.7 + Math.sin(this.gestureTime * 9.5) * 0.38, env);
          } else if (this.gestureId === 'cheer') {
            lArmZ = THREE.MathUtils.lerp(lArmZ, 0.85, env);
            rArmZ = THREE.MathUtils.lerp(rArmZ, -0.85, env);
            lForearmZ = THREE.MathUtils.lerp(lForearmZ, -0.25, env);
            rForearmZ = THREE.MathUtils.lerp(rForearmZ, 0.25, env);
            rootY += Math.abs(Math.sin(p * Math.PI * 2)) * 0.055 * env;
          } else if (this.gestureId === 'nod') {
            headExtraX += Math.sin(p * Math.PI * 3) * 0.22 * env;
          } else if (this.gestureId === 'shake') {
            headExtraY += Math.sin(p * Math.PI * 3) * 0.26 * env;
          } else if (this.gestureId === 'tilt') {
            headExtraZ += 0.26 * env;
          } else if (this.gestureId === 'hop') {
            rootY += Math.sin(p * Math.PI) * 0.085;
          } else if (this.gestureId === 'shy') {
            lArmZ = THREE.MathUtils.lerp(lArmZ, -0.68, env);
            rArmZ = THREE.MathUtils.lerp(rArmZ, 0.68, env);
            lArmX = THREE.MathUtils.lerp(lArmX, -0.35, env);
            rArmX = THREE.MathUtils.lerp(rArmX, -0.35, env);
            headExtraY -= 0.14 * env;
            headExtraX += 0.12 * env;
          } else if (this.gestureId === 'think') {
            rArmZ = THREE.MathUtils.lerp(rArmZ, 0.32, env);
            rArmX = THREE.MathUtils.lerp(rArmX, -0.58, env);
            rForearmZ = THREE.MathUtils.lerp(rForearmZ, 1.25, env);
            headExtraZ += 0.18 * env;
          } else if (this.gestureId === 'groove') {
            spineZ += Math.sin(this.gestureTime * 6.0) * 0.12 * env;
            lArmZ = THREE.MathUtils.lerp(lArmZ, -0.7, env);
            rArmZ = THREE.MathUtils.lerp(rArmZ, 0.7, env);
          }
          if (p >= 1) this.gestureId = null;
        }

        this.vrm.scene.position.y = rootY;
        setRot('spine', spineX, 0, spineZ);
        setRot('chest', breath * 0.015, 0, spineZ * 0.5);
        setRot('leftUpperArm', lArmX, 0, lArmZ);
        setRot('rightUpperArm', rArmX, 0, rArmZ);
        setRot('leftLowerArm', 0, 0, lForearmZ);
        setRot('rightLowerArm', 0, 0, rForearmZ);

        const headYaw = ((Number(P.angleX || 0) * Math.PI) / 180) * 0.55 * dir + headExtraY;
        const headPitch = ((Number(P.angleY || 0) * Math.PI) / 180) * 0.45 * -dir + headExtraX;
        const headRoll = ((Number(P.angleZ || 0) * Math.PI) / 180) * 0.45 * dir + headExtraZ;
        setRot('head', headPitch, headYaw, headRoll);
        setRot('neck', headPitch * 0.35, headYaw * 0.35, headRoll * 0.25);
      }

      const em = this.vrm.expressionManager;
      if (em) {
        const mouth = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));
        const blink = Math.max(0, Math.min(1, 1 - (((P.eyeLOpen ?? 1) + (P.eyeROpen ?? 1)) * 0.5)));
        em.setValue('aa', mouth);
        em.setValue('blink', blink);
        em.setValue('happy', Math.max(Number(P.smile || 0) * 0.8, Number((exprMap as any).smile || 0), Number((exprMap as any).playful || 0) * 0.75));
        em.setValue('angry', Number((exprMap as any).angry || 0));
        em.setValue('sad', Number((exprMap as any).sad || 0));
        em.setValue('relaxed', Number((exprMap as any).shy || 0) * 0.8);
      }

      this.vrm.update(safeDt);
    }

    this.renderer.render(this.scene, this.camera);
  }

  head(): { x: number; y: number; rx: number; ry: number } {
    return { x: 0.5, y: 0.32, rx: 0.14, ry: 0.14 };
  }

  anchor(): null {
    return null;
  }

  dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.currentVrmaAction = null;
    if (this.vrm && this.scene) {
      this.scene.remove(this.vrm.scene);
      VRMUtils.deepDispose(this.vrm.scene);
      this.vrm = null;
    }
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }
}
