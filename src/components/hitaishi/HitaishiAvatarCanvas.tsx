import React, { useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion } from 'motion/react';
import { Player } from '@livliv-dev/player';
import { BodyPlayer } from '@livliv-dev/player/body';
import { startFaceTracking } from '@livliv-dev/player/tracking';
import { createSpeech, startLipSync, type Speech } from '@livliv-dev/player/voice';
import {
  HITAISHI_WARDROBE_LOOKS,
  type HitaishiActionId,
  type HitaishiLoopMotionId,
  type HitaishiStageCharacter,
} from './hitaishiCatalog';
import { Procedural3dBody } from './Procedural3dBody';
import { Keshin2dLiveBody } from './Keshin2dLiveBody';
import { VrmaEnhancedVrmBody } from './VrmaEnhancedVrmBody';
import { Ajian3dCompanionBody, type AjianClipId } from './Ajian3dCompanionBody';
import { NeuroFbx3dBody } from './NeuroFbx3dBody';
import { UniversalFbxAjianBody } from './UniversalFbxAjianBody';

export interface HitaishiSpeechClipRequest {
  seq: number;
  audioBlob?: Blob | null;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
}

interface HitaishiAvatarCanvasProps {
  character: HitaishiStageCharacter;
  speechClip?: HitaishiSpeechClipRequest | null;
  onTrackingStatusChange?: (uid: string, status: { active: boolean; mode: string; error?: string }) => void;
  onAjianClipChange?: (clipId: AjianClipId | null) => void;
}

type AnyLivLivPlayer = Player | BodyPlayer;
interface ExpressionPoseOffsets {
  browLY: number; browRY: number; angleY: number; angleZ: number;
  eyeBallX: number; eyeBallY: number; smile: number; bodyZ: number; blinkDip: number;
}

const mkPose = (browLY: number, browRY: number, angleY: number, angleZ: number, eyeBallX: number, eyeBallY: number, smile: number, bodyZ: number): Omit<ExpressionPoseOffsets, 'blinkDip'> =>
  ({ browLY, browRY, angleY, angleZ, eyeBallX, eyeBallY, smile, bodyZ });

const EXPRESSION_POSE_TARGETS: Record<string, Omit<ExpressionPoseOffsets, 'blinkDip'>> = {
  neutral: mkPose(0, 0, 0, 0, 0, 0, 0, 0),
  smile: mkPose(0.36, 0.36, 1.8, 2.2, 0, 0.04, 0.88, 0.75),
  shy: mkPose(-0.24, -0.24, -4.2, -3.4, -0.22, -0.18, 0.25, -1.1),
  playful: mkPose(0.45, -0.15, 2.4, 5.2, 0.18, 0.08, 0.92, 1.4),
  angry: mkPose(-0.72, -0.72, -2.8, 1.2, 0, 0.04, 0, 1.35),
  sad: mkPose(-0.48, -0.48, -5.5, -2.4, -0.08, -0.22, 0, -0.95),
};

const BUILTIN_LIVLIV_ACTIONS = new Set([
  'nod', 'shake', 'tilt', 'hop', 'shy',
  'perk', 'lean', 'fidget', 'turnAway', 'startle', 'blinks', 'droop', 'downcast', 'huff', 'glare', 'ponder',
  'bounce', 'tremble', 'sigh', 'bow', 'laugh', 'lookAway', 'approach', 'stepBack', 'squint', 'closeEyes',
  'wink', 'smug', 'skeptical', 'gasp', 'flinch',
]);

const safeCall = (fn?: (() => void) | null) => {
  try { fn?.(); } catch {}
};

export const HitaishiAvatarCanvas: React.FC<HitaishiAvatarCanvasProps> = ({ character, speechClip, onTrackingStatusChange, onAjianClipChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<AnyLivLivPlayer | null>(null);
  const keshinBodyRef = useRef<Keshin2dLiveBody | null>(null);
  const vrmBodyRef = useRef<VrmaEnhancedVrmBody | null>(null);
  const ajianBodyRef = useRef<Ajian3dCompanionBody | null>(null);
  const neuroBodyRef = useRef<NeuroFbx3dBody | null>(null);
  const fbxAjianBodyRef = useRef<UniversalFbxAjianBody | null>(null);
  const orbitDragRef = useRef<{ active: boolean; lastX: number; moved: boolean }>({ active: false, lastX: 0, moved: false });
  const lastAjianSeqRef = useRef(0);
  const speechRef = useRef<Speech | null>(null);
  const trackingStopRef = useRef<(() => void) | null>(null);
  const exprDriverStopRef = useRef<(() => void) | null>(null);
  const motionDriverStopRef = useRef<(() => void) | null>(null);
  const exprAnimationRef = useRef<{ stop: () => void } | null>(null);
  const lastActionSeqRef = useRef(0);
  const lastSpeechSeqRef = useRef(0);
  const prevExpressionRef = useRef<string | null | undefined>(undefined);
  const exprPoseRef = useRef<ExpressionPoseOffsets>({ ...EXPRESSION_POSE_TARGETS.neutral, blinkDip: 0 });
  const loopMotionRef = useRef<HitaishiLoopMotionId>(character.loopMotion || 'idle');
  const activeGestureRef = useRef<{ id: HitaishiActionId; startedAt: number; durationMs: number } | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');

  const activeLook = useMemo(
    () => HITAISHI_WARDROBE_LOOKS.find((l) => l.id === (character.wardrobeLook || 'original')) || HITAISHI_WARDROBE_LOOKS[0],
    [character.wardrobeLook]
  );

  useEffect(() => {
    loopMotionRef.current = character.loopMotion || 'idle';
    vrmBodyRef.current?.setLoopMotion(character.loopMotion || 'idle');
    ajianBodyRef.current?.setLoopMotion(character.loopMotion || 'idle');
    neuroBodyRef.current?.setLoopMotion(character.loopMotion || 'idle');
    fbxAjianBodyRef.current?.setLoopMotion(character.loopMotion || 'idle');
  }, [character.loopMotion]);

  useEffect(() => {
    if (keshinBodyRef.current) {
      if (character.keshinConfig) keshinBodyRef.current.setRigConfig(character.keshinConfig);
      keshinBodyRef.current.setRimColor(activeLook.id === 'original' ? character.captionColor || '#8B5CF6' : activeLook.rimColor);
    }
  }, [character.keshinConfig, character.captionColor, activeLook]);

  useEffect(() => {
    const vrmBody = vrmBodyRef.current;
    if (!vrmBody || loadState !== 'ready') return;
    if (character.loopMotion === 'vrma' && character.activeVrmaBlob) {
      vrmBody.playVrmaBlob(character.activeVrmaBlob, character.activeVrmaName || 'custom-vrma');
    } else if (character.loopMotion !== 'vrma') {
      vrmBody.playVrmaBlob(null);
    }
  }, [loadState, character.loopMotion, character.activeVrmaBlob, character.activeVrmaName]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setLoadState('loading');
    setErrorMsg('');
    prevExpressionRef.current = undefined;
    keshinBodyRef.current = null;
    vrmBodyRef.current = null;
    ajianBodyRef.current = null;
    neuroBodyRef.current = null;
    fbxAjianBodyRef.current = null;
    safeCall(trackingStopRef.current); trackingStopRef.current = null;
    safeCall(exprDriverStopRef.current); exprDriverStopRef.current = null;
    safeCall(motionDriverStopRef.current); motionDriverStopRef.current = null;
    safeCall(() => speechRef.current?.dispose()); speechRef.current = null;

    let player: AnyLivLivPlayer;
    try {
      if (character.format === '3d-neuro-fbx') {
        const neuroBody = new NeuroFbx3dBody(character.neuroVariant || 'neuro', onAjianClipChange);
        neuroBodyRef.current = neuroBody;
        player = new BodyPlayer(canvas, neuroBody);
      } else if (character.format === '3d-fbx-ajian') {
        const fbxBody = new UniversalFbxAjianBody(character.fbxCompanionPreset || 'anime-girl-kawaii', onAjianClipChange);
        fbxAjianBodyRef.current = fbxBody;
        player = new BodyPlayer(canvas, fbxBody);
      } else if (character.format === '3d-ajian') {
        const ajianBody = new Ajian3dCompanionBody(character.ajianTheme || 'aira', onAjianClipChange);
        ajianBodyRef.current = ajianBody;
        player = new BodyPlayer(canvas, ajianBody);
      } else if (character.format === '3d-procedural') {
        player = new BodyPlayer(canvas, new Procedural3dBody(character.proceduralPreset || 'nova'));
      } else if (character.format === 'vrm') {
        const vrmBody = new VrmaEnhancedVrmBody({
          modelUrl: character.modelUrl || undefined,
          accentHex: parseInt((character.captionColor || '#38bdf8').replace('#', ''), 16) || 0x38bdf8,
          onClipChange: onAjianClipChange,
        });
        vrmBodyRef.current = vrmBody;
        player = new BodyPlayer(canvas, vrmBody);
      } else if (character.format === 'keshin2d' || character.format === 'png') {
        const keshinBody = new Keshin2dLiveBody({
          imageUrl: character.modelUrl || character.avatarUrl,
          rigConfig: character.keshinConfig,
          rimColor: activeLook.id === 'original' ? character.captionColor || '#8B5CF6' : activeLook.rimColor,
        });
        keshinBodyRef.current = keshinBody;
        player = new BodyPlayer(canvas, keshinBody);
      } else {
        player = new Player(canvas);
      }
      playerRef.current = player;

      try {
        exprDriverStopRef.current = player.use({
          order: 5,
          update(frame) {
            const p = exprPoseRef.current;
            frame.add({
              browLY: p.browLY, browRY: p.browRY, angleY: p.angleY, angleZ: p.angleZ,
              eyeBallX: p.eyeBallX, eyeBallY: p.eyeBallY, eyeLOpen: -p.blinkDip, eyeROpen: -p.blinkDip, bodyZ: p.bodyZ,
            });
            if (p.smile > 0.01) frame.params.smile = Math.max(frame.params.smile || 0, p.smile);
          },
        });
      } catch {}

      try {
        motionDriverStopRef.current = player.use({
          order: 6,
          update(frame) {
            const now = performance.now();
            const t = now * 0.001;
            const loop = loopMotionRef.current;

            if (loop === 'groove') {
              frame.add({
                angleZ: Math.sin(t * 3.6) * 7.5,
                angleY: Math.abs(Math.sin(t * 3.6)) * 4.5 - 2.0,
                angleX: Math.sin(t * 1.8) * 6.0,
                bodyZ: Math.sin(t * 3.6) * 6.5,
              });
            } else if (loop === 'think') {
              frame.add({
                angleZ: 8.5 + Math.sin(t * 1.2) * 1.6,
                angleY: 3.5,
                angleX: -5.0 + Math.sin(t * 0.7) * 2.0,
                eyeBallX: 0.35,
                eyeBallY: 0.28,
                bodyZ: 2.2,
              });
            } else if (loop === 'wave') {
              frame.add({
                angleZ: Math.sin(t * 5.2) * 5.5,
                angleX: Math.sin(t * 2.6) * 5.0,
                bodyZ: Math.sin(t * 5.2) * 4.8,
                browLY: 0.25,
                browRY: 0.25,
              });
              frame.params.smile = Math.max(frame.params.smile || 0, 0.75);
            }

            const g = activeGestureRef.current;
            if (g) {
              const elapsed = now - g.startedAt;
              if (elapsed >= g.durationMs) {
                activeGestureRef.current = null;
              } else {
                const p = elapsed / g.durationMs;
                const env = Math.sin(p * Math.PI);
                if (g.id === 'wave') {
                  frame.add({
                    angleZ: Math.sin(p * Math.PI * 4) * 8.5 * env,
                    bodyZ: Math.sin(p * Math.PI * 4) * 6.5 * env,
                    angleY: 4.0 * env,
                    browLY: 0.35 * env,
                    browRY: 0.35 * env,
                  });
                  frame.params.smile = Math.max(frame.params.smile || 0, 0.85 * env);
                } else if (g.id === 'cheer') {
                  frame.add({
                    angleY: (Math.abs(Math.sin(p * Math.PI * 3)) * 10 - 2) * env,
                    angleZ: Math.sin(p * Math.PI * 3) * 7.5 * env,
                    bodyZ: Math.sin(p * Math.PI * 3) * 6.0 * env,
                    browLY: 0.45 * env,
                    browRY: 0.45 * env,
                  });
                  frame.params.smile = Math.max(frame.params.smile || 0, 0.95 * env);
                } else if (g.id === 'think') {
                  frame.add({
                    angleZ: 10.5 * env,
                    angleX: -7.5 * env,
                    angleY: 4.5 * env,
                    eyeBallX: 0.45 * env,
                    eyeBallY: 0.35 * env,
                    bodyZ: 3.5 * env,
                  });
                } else if (g.id === 'groove') {
                  frame.add({
                    angleZ: Math.sin(p * Math.PI * 4) * 10 * env,
                    bodyZ: Math.sin(p * Math.PI * 4) * 8 * env,
                    angleY: Math.cos(p * Math.PI * 4) * 4 * env,
                  });
                }
              }
            }
          },
        });
      } catch {}

      try { speechRef.current = createSpeech(player, { motion: 1.25 }); } catch {}
    } catch (err: any) {
      setLoadState('error');
      setErrorMsg(err?.message || 'WebGL initialization failed');
      return;
    }

    const source = character.customFiles?.size
      ? character.customFiles
      : character.format === '3d-neuro-fbx'
      ? new Map<string, Blob>([['model.json', new Blob([JSON.stringify({ engine: 'neuro-fbx', variant: character.neuroVariant || 'neuro' })], { type: 'application/json' })]])
      : character.format === '3d-fbx-ajian'
      ? new Map<string, Blob>([['model.json', new Blob([JSON.stringify({ engine: 'fbx-ajian', preset: character.fbxCompanionPreset || 'anime-girl-kawaii' })], { type: 'application/json' })]])
      : character.format === '3d-ajian'
      ? new Map<string, Blob>([['model.json', new Blob([JSON.stringify({ engine: 'ajian-motion', theme: character.ajianTheme || 'aira' })], { type: 'application/json' })]])
      : character.format === '3d-procedural'
      ? new Map<string, Blob>([['model.json', new Blob([JSON.stringify({ preset: character.proceduralPreset || 'nova' })], { type: 'application/json' })]])
      : character.format === 'vrm'
      ? new Map<string, Blob>([['model.json', new Blob([JSON.stringify({ engine: 'vrm', url: character.modelUrl || '' })], { type: 'application/json' })]])
      : character.format === 'keshin2d' || character.format === 'png'
      ? new Map<string, Blob>([['portrait.txt', new Blob([character.modelUrl || character.avatarUrl || ''], { type: 'text/plain' })]])
      : character.modelUrl;

    player.load(source as any).then(() => {
      if (cancelled) return;
      safeCall(() => {
        if ('watermark' in player) (player as any).watermark = null;
        (player as any).mark?.set?.('none', null, false);
        if ('blinkHandover' in player) (player as any).blinkHandover = true;
        if (character.tuning && typeof (player as any).setTuning === 'function') {
          (player as any).setTuning({ ...(player as any).tuning, ...character.tuning });
        }
      });
      setLoadState('ready');
    }).catch((err: any) => {
      if (cancelled) return;
      setLoadState('error');
      setErrorMsg(err?.message || 'Failed to load avatar rig');
    });

    return () => {
      cancelled = true;
      safeCall(() => exprAnimationRef.current?.stop()); exprAnimationRef.current = null;
      safeCall(exprDriverStopRef.current); exprDriverStopRef.current = null;
      safeCall(motionDriverStopRef.current); motionDriverStopRef.current = null;
      safeCall(trackingStopRef.current); trackingStopRef.current = null;
      safeCall(() => speechRef.current?.dispose()); speechRef.current = null;
      safeCall(() => player.dispose({ release: true }));
      if (playerRef.current === player) playerRef.current = null;
      keshinBodyRef.current = null;
      vrmBodyRef.current = null;
      ajianBodyRef.current = null;
      neuroBodyRef.current = null;
      fbxAjianBodyRef.current = null;
    };
  }, [character.uid, character.format, character.modelUrl, character.proceduralPreset, character.ajianTheme, character.neuroVariant, character.fbxCompanionPreset, character.customFiles]);

  useEffect(() => {
    const sp = speechRef.current;
    if (!sp || loadState !== 'ready' || !speechClip || speechClip.seq === lastSpeechSeqRef.current) return;
    lastSpeechSeqRef.current = speechClip.seq;
    if (!speechClip.audioBlob) { safeCall(() => sp.stop()); return; }
    try {
      sp.unlock(); sp.volume = speechClip.volume ?? 1.0; sp.stop();
      sp.say(speechClip.audioBlob, { onStart: () => speechClip.onStart?.(), onEnd: () => speechClip.onEnd?.() });
    } catch { speechClip.onEnd?.(); }
  }, [loadState, speechClip]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || loadState !== 'ready') return;
    const nextExpr = character.activeExpression;
    const strength = Math.max(0, Math.min(1, character.expressionStrength ?? 1));
    const isExprChanged = prevExpressionRef.current !== undefined && prevExpressionRef.current !== nextExpr;
    prevExpressionRef.current = nextExpr;
    safeCall(() => exprAnimationRef.current?.stop());

    const startPose = { ...exprPoseRef.current };
    const raw = EXPRESSION_POSE_TARGETS[nextExpr && EXPRESSION_POSE_TARGETS[nextExpr] ? nextExpr : 'neutral'];
    const targetPose = {
      browLY: raw.browLY * strength, browRY: raw.browRY * strength, angleY: raw.angleY * strength, angleZ: raw.angleZ * strength,
      eyeBallX: raw.eyeBallX * strength, eyeBallY: raw.eyeBallY * strength, smile: raw.smile * strength, bodyZ: raw.bodyZ * strength,
    };

    if (isExprChanged) safeCall(() => player.blink());
    let swappedTexture = !isExprChanged;
    if (!isExprChanged) safeCall(() => player.setExpression(nextExpr, strength));

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const controls = animate(0, 1, {
      type: 'spring', stiffness: 175, damping: 20, mass: 0.85,
      onUpdate: (progress) => {
        const t = Math.max(0, Math.min(1, progress));
        if (!swappedTexture && t >= 0.22) { swappedTexture = true; safeCall(() => player.setExpression(nextExpr, Math.max(0.15, t * strength))); }
        else if (swappedTexture) safeCall(() => player.setExpression(nextExpr, Math.min(1, Math.max(0.15, t) * strength)));
        exprPoseRef.current = {
          browLY: lerp(startPose.browLY, targetPose.browLY, t), browRY: lerp(startPose.browRY, targetPose.browRY, t),
          angleY: lerp(startPose.angleY, targetPose.angleY, t), angleZ: lerp(startPose.angleZ, targetPose.angleZ, t),
          eyeBallX: lerp(startPose.eyeBallX, targetPose.eyeBallX, t), eyeBallY: lerp(startPose.eyeBallY, targetPose.eyeBallY, t),
          smile: lerp(startPose.smile, targetPose.smile, t), bodyZ: lerp(startPose.bodyZ, targetPose.bodyZ, t),
          blinkDip: isExprChanged && t < 0.55 ? Math.sin((t / 0.55) * Math.PI) * 0.38 : 0,
        };
      },
      onComplete: () => { exprPoseRef.current = { ...targetPose, blinkDip: 0 }; safeCall(() => player.setExpression(nextExpr, strength)); },
    });
    exprAnimationRef.current = controls;
    return () => controls.stop();
  }, [loadState, character.activeExpression, character.expressionStrength]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || loadState !== 'ready') return;
    safeCall(() => {
      Object.assign(player.view, { zoom: character.zoom, x: character.offsetX, y: character.offsetY, fit: character.fit, head: character.headFraming });
      player.idle = character.idleMotion;
      player.followPointer = character.movementInput === 'mouse' || character.gazeMode === 'camera' ? 'page' : false;
      player.bodyMotion = character.movementRange === 'calm' ? 0.45 : character.movementRange === 'lively' ? 1.0 : 0.8;
      player.setAway(character.isAway);
      if (!speechRef.current?.busy && character.movementInput !== 'mic' && character.movementInput !== 'face') {
        player.params.mouthOpen = character.mouthOpen;
      }
    });
  }, [loadState, character.zoom, character.offsetX, character.offsetY, character.fit, character.headFraming, character.idleMotion, character.movementRange, character.movementInput, character.gazeMode, character.isAway, character.mouthOpen]);

  useEffect(() => {
    const player = playerRef.current as any;
    if (!player || loadState !== 'ready' || typeof player.setTuning !== 'function' || !character.tuning) return;
    safeCall(() => {
      const safePatch = { ...(player.tuning || {}), ...character.tuning };
      player.setTuning(safePatch);
    });
  }, [loadState, character.tuning]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || loadState !== 'ready' || !character.activeAction || character.activeAction.seq === lastActionSeqRef.current) return;
    lastActionSeqRef.current = character.activeAction.seq;
    const actId = character.activeAction.id;
    vrmBodyRef.current?.triggerGesture(actId);
    ajianBodyRef.current?.triggerGesture(actId);
    neuroBodyRef.current?.triggerGesture(actId);
    fbxAjianBodyRef.current?.triggerGesture(actId);
    if (BUILTIN_LIVLIV_ACTIONS.has(actId)) {
      safeCall(() => player.act(actId as any));
    } else {
      activeGestureRef.current = {
        id: actId,
        startedAt: performance.now(),
        durationMs: actId === 'wave' || actId === 'cheer' || actId === 'groove' ? 1900 : 1450,
      };
      if (actId === 'cheer') safeCall(() => player.act('hop'));
      else if (actId === 'wave') safeCall(() => player.act('tilt'));
    }
  }, [loadState, character.activeAction]);

  useEffect(() => {
    const req = character.activeAjianClip;
    if (!req || loadState !== 'ready' || req.seq === lastAjianSeqRef.current) return;
    lastAjianSeqRef.current = req.seq;
    const clipId = req.id === 'idle' || !req.id ? null : (req.id as AjianClipId);
    if (ajianBodyRef.current) void ajianBodyRef.current.playAjianClip(clipId, req.loop);
    if (neuroBodyRef.current) void neuroBodyRef.current.playClip(clipId, req.loop);
    if (fbxAjianBodyRef.current) void fbxAjianBodyRef.current.playClip(clipId, req.loop);
    if (vrmBodyRef.current) void vrmBodyRef.current.playClip(clipId, req.loop);
  }, [loadState, character.activeAjianClip]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || loadState !== 'ready') return;
    safeCall(trackingStopRef.current); trackingStopRef.current = null;
    let cancelled = false;

    const attachTracker = (promise: Promise<{ stop: () => void }>, mode: string, errorText?: string, onErr?: (err: any) => void) => {
      promise.then((tracker) => {
        if (cancelled) { tracker.stop(); return; }
        trackingStopRef.current = () => tracker.stop();
        onTrackingStatusChange?.(character.uid, { active: true, mode, ...(errorText ? { error: errorText } : {}) });
      }).catch((err) => onErr ? onErr(err) : onTrackingStatusChange?.(character.uid, { active: false, mode, error: err?.message }));
    };

    if (character.movementInput === 'face') {
      attachTracker(startFaceTracking(player, { mirror: true }), 'face', undefined, () => {
        if (!cancelled) attachTracker(startFaceTracking(player, { trace: 'synth' }), 'face-replay', 'Camera unavailable in preview — running live Face Replay trace', () => {});
      });
    } else if (character.movementInput === 'face-replay') {
      attachTracker(startFaceTracking(player, { trace: 'synth' }), 'face-replay');
    } else if (character.movementInput === 'mic') {
      attachTracker(startLipSync(player), 'mic', undefined, (err) => onTrackingStatusChange?.(character.uid, { active: false, mode: 'mic', error: err?.message || 'Microphone permission denied' }));
    } else {
      onTrackingStatusChange?.(character.uid, { active: false, mode: character.movementInput });
    }

    return () => { cancelled = true; safeCall(trackingStopRef.current); trackingStopRef.current = null; };
  }, [loadState, character.movementInput, character.uid]);

  const combinedFilter = useMemo(() => {
    const parts: string[] = [];
    if (activeLook.filter && activeLook.filter !== 'none') parts.push(activeLook.filter);
    if (character.shadow) parts.push('drop-shadow(0 18px 26px rgba(15, 23, 42, 0.36))');
    return parts.length > 0 ? parts.join(' ') : undefined;
  }, [activeLook.filter, character.shadow]);

  const aura = character.wardrobeAura || 'none';
  const auraColor = activeLook.id === 'original' ? character.captionColor || '#8B5CF6' : activeLook.rimColor;

  return (
    <motion.div
      key={character.uid}
      initial={{ opacity: 0, scale: 0.97, scaleX: character.flipHorizontal ? -1 : 1 }}
      animate={{ opacity: 1, scale: 1, scaleX: character.flipHorizontal ? -1 : 1 }}
      transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      className="relative w-full h-full select-none"
    >
      {aura !== 'none' && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          {aura === 'halo' && (
            <motion.div
              animate={{ scale: [1, 1.07, 1], opacity: [0.34, 0.5, 0.34] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute top-[16%] left-1/2 -translate-x-1/2 w-[78%] aspect-square rounded-full blur-[72px]"
              style={{ background: `radial-gradient(circle, ${auraColor}88 0%, transparent 72%)` }}
            />
          )}
          {aura === 'neon-ring' && (
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 22, repeat: Infinity, ease: 'linear' }}
              className="absolute top-[19%] left-1/2 -translate-x-1/2 w-[72%] aspect-square rounded-full"
              style={{
                border: `2px solid ${auraColor}70`,
                boxShadow: `0 0 36px ${auraColor}55, inset 0 0 28px ${auraColor}30`,
              }}
            />
          )}
          {(aura === 'starlight' || aura === 'sakura') && (
            <div className="absolute inset-0">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <motion.span
                  key={idx}
                  initial={{ y: aura === 'sakura' ? -20 : 10, opacity: 0 }}
                  animate={
                    aura === 'sakura'
                      ? { y: ['0%', '105%'], x: [0, idx % 2 === 0 ? 22 : -22, 0], rotate: [0, 180], opacity: [0, 0.78, 0] }
                      : { opacity: [0.15, 0.9, 0.15], scale: [0.7, 1.25, 0.7] }
                  }
                  transition={{ duration: aura === 'sakura' ? 6.5 + (idx % 3) * 1.6 : 2.6 + (idx % 4) * 0.7, repeat: Infinity, delay: idx * 0.55, ease: 'easeInOut' }}
                  className={aura === 'sakura' ? 'absolute w-2.5 h-1.5 rounded-full bg-pink-300/80' : 'absolute w-1.5 h-1.5 rounded-full'}
                  style={{
                    left: `${12 + idx * 11}%`,
                    top: aura === 'sakura' ? `${(idx * 9) % 35}%` : `${14 + ((idx * 17) % 64)}%`,
                    backgroundColor: aura === 'sakura' ? undefined : auraColor,
                    boxShadow: aura === 'starlight' ? `0 0 10px ${auraColor}` : undefined,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          if (ajianBodyRef.current || neuroBodyRef.current || fbxAjianBodyRef.current || vrmBodyRef.current) {
            orbitDragRef.current = { active: true, lastX: e.clientX, moved: false };
            e.currentTarget.setPointerCapture?.(e.pointerId);
            return;
          }
          const p = playerRef.current as any;
          const c = canvasRef.current;
          if (!p || !c || typeof p.canvasToModel !== 'function' || typeof p.poke !== 'function') return;
          const rect = c.getBoundingClientRect();
          safeCall(() => {
            const [mx, my] = p.canvasToModel(e.clientX - rect.left, e.clientY - rect.top);
            p.poke(mx, my, 1.0);
          });
        }}
        onPointerMove={(e) => {
          if (!orbitDragRef.current.active || (!ajianBodyRef.current && !neuroBodyRef.current && !fbxAjianBodyRef.current && !vrmBodyRef.current)) return;
          const dx = e.clientX - orbitDragRef.current.lastX;
          orbitDragRef.current.lastX = e.clientX;
          if (Math.abs(dx) > 1) orbitDragRef.current.moved = true;
          ajianBodyRef.current?.setOrbitYawDelta(dx * 0.011);
          neuroBodyRef.current?.setOrbitYawDelta(dx * 0.011);
          fbxAjianBodyRef.current?.setOrbitYawDelta(dx * 0.011);
          vrmBodyRef.current?.setOrbitYawDelta(dx * 0.011);
        }}
        onPointerUp={(e) => {
          if (orbitDragRef.current.active) {
            orbitDragRef.current.active = false;
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          orbitDragRef.current.active = false;
        }}
        onDoubleClick={() => {
          ajianBodyRef.current?.resetOrbitYaw();
          neuroBodyRef.current?.resetOrbitYaw();
          fbxAjianBodyRef.current?.resetOrbitYaw();
          vrmBodyRef.current?.resetOrbitYaw();
        }}
        className={`relative z-10 w-full h-full block transition-[filter] duration-300 ${
          character.format === '3d-ajian' || character.format === '3d-neuro-fbx' || character.format === '3d-fbx-ajian' || character.format === 'vrm'
            ? 'cursor-grab active:cursor-grabbing touch-none'
            : ''
        }`}
        style={{ filter: combinedFilter }}
      />

      {loadState === 'loading' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none">
          <div className="relative w-20 h-20 rounded-full overflow-hidden border-2 border-white/80 shadow-md bg-white/70 backdrop-blur-sm">
            <img src={character.avatarUrl} alt={character.name} className="w-full h-full object-cover animate-pulse" />
          </div>
          <span className="mt-2 px-2.5 py-0.5 rounded-full bg-zinc-900/75 text-white text-[11px] font-medium tracking-tight backdrop-blur-sm">
            Loading {character.name}…
          </span>
        </div>
      )}
      {loadState === 'error' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-3 text-center pointer-events-none">
          <img src={character.avatarUrl} alt={character.name} className="w-28 h-28 rounded-2xl object-cover border-2 border-white shadow-lg mb-2" />
          <span className="px-2.5 py-1 rounded-md bg-zinc-900/80 text-white text-[11px] font-medium">
            {character.name} ({errorMsg || 'Fallback Preview'})
          </span>
        </div>
      )}
    </motion.div>
  );
};
