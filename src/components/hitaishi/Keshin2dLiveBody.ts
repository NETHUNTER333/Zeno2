import type { Body, BodyExpression, Pose } from '@livliv-dev/player/body';
import type { Keshin2dRigConfig } from './hitaishiCatalog';

const VERT_SRC = `#version 300 es
precision highp float;

in vec2 aPos;
in vec2 aUv;

uniform float uAspect;
uniform float uImgAspect;
uniform float uTime;
uniform float uAngleX;
uniform float uAngleY;
uniform float uAngleZ;
uniform float uBodyZ;
uniform float uMouthOpen;
uniform float uBlink;
uniform float uBreath;
uniform float uHairLag;
uniform vec2 uMove;
uniform float uScale;
uniform float uEyeLevel;
uniform float uMouthLevel;
uniform float uSwayScale;

out vec2 vUv;
out vec2 vLocal;
out float vHeadWeight;

void main() {
  vec2 p = aPos * 2.0 - 1.0;
  float yFromTop = 1.0 - aPos.y;

  float headW = smoothstep(0.66, 0.24, yFromTop);
  float torsoW = smoothstep(0.28, 0.78, yFromTop);
  float edgeDist = abs(p.x);
  float hairW = smoothstep(0.22, 0.92, edgeDist) * smoothstep(0.88, 0.14, yFromTop);

  float yaw = clamp(uAngleX / 30.0, -1.2, 1.2) * uSwayScale;
  float pitch = clamp(uAngleY / 30.0, -1.2, 1.2) * uSwayScale;
  float roll = radians(clamp(uAngleZ, -26.0, 26.0)) * 0.52 * uSwayScale;
  float bodySway = clamp(uBodyZ / 16.0, -1.2, 1.2) * 0.085 * uSwayScale;

  float breathScaleX = 1.0 + uBreath * 0.014 * torsoW;
  float breathScaleY = 1.0 + uBreath * 0.018 * (0.35 + 0.65 * torsoW);
  p.x *= breathScaleX;
  p.y *= breathScaleY;
  p.y += uBreath * 0.012 * headW;

  vec2 neckPivot = vec2(0.0, 1.0 - (uMouthLevel + 0.12) * 2.0);
  vec2 relHead = p - neckPivot;
  float c = cos(roll * headW);
  float s = sin(roll * headW);
  vec2 rotHead = vec2(relHead.x * c - relHead.y * s, relHead.x * s + relHead.y * c);
  p = mix(p, neckPivot + rotHead, headW);

  float faceCenterDist = length(vec2(p.x * 1.15, (yFromTop - uEyeLevel) * 2.1));
  float faceRelief = exp(-faceCenterDist * faceCenterDist * 2.3);
  p.x += yaw * (0.068 * headW + 0.048 * faceRelief);
  p.y += pitch * (0.052 * headW + 0.036 * faceRelief);
  p.x *= 1.0 - abs(yaw) * 0.042 * headW;
  p.y += (p.x * yaw) * 0.022 * headW;

  float heightFromBottom = aPos.y;
  p.x += bodySway * heightFromBottom * (0.55 + 0.45 * headW);

  float hairWave = sin(uTime * 2.3 + aPos.y * 5.0) * 0.008 + uHairLag * 0.042;
  p.x += hairWave * hairW * uSwayScale;
  p.y -= abs(hairWave) * 0.25 * hairW;

  float dxMouth = p.x / 0.26;
  float dyMouth = (yFromTop - uMouthLevel) / 0.11;
  float mouthFalloff = exp(-(dxMouth * dxMouth + dyMouth * dyMouth));
  float lowerJawMask = smoothstep(uMouthLevel - 0.02, uMouthLevel + 0.06, yFromTop);
  p.y -= uMouthOpen * 0.032 * mouthFalloff * (0.35 + 0.65 * lowerJawMask);

  float dyEye = (yFromTop - uEyeLevel) / 0.075;
  float dxEye = (abs(p.x) - 0.19) / 0.16;
  float eyeFalloff = exp(-(dxEye * dxEye + dyEye * dyEye));
  p.y -= uBlink * 0.012 * eyeFalloff * sign(yFromTop - uEyeLevel);

  p *= uScale;
  p += uMove;

  float fitW = 1.0;
  float fitH = 1.0;
  if (uImgAspect > uAspect) {
    fitW = uImgAspect / uAspect;
  } else {
    fitH = uAspect / uImgAspect;
  }
  float contain = min(1.0 / max(fitW, 1.0), 1.0 / max(fitH, 1.0));
  float stageBoost = mix(1.0, 1.06, clamp(uImgAspect, 0.5, 1.0));
  vec2 ndc = vec2(p.x * fitW * contain * stageBoost, p.y * fitH * contain * stageBoost);
  ndc.y -= (1.0 - fitH * contain * stageBoost) * 0.35;

  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aUv;
  vLocal = aPos;
  vHeadWeight = headW;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec2 vLocal;
in float vHeadWeight;

uniform sampler2D uTex;
uniform float uMouthOpen;
uniform float uSmile;
uniform float uBlush;
uniform float uBlink;
uniform float uEyeLevel;
uniform float uMouthLevel;
uniform float uEdgeFeather;
uniform vec3 uRimColor;

out vec4 outColor;

void main() {
  vec2 uv = vUv;
  float yFromTop = uv.y;
  float cx = uv.x - 0.5;

  float mDx = cx / 0.095;
  float mDy = (yFromTop - uMouthLevel) / 0.042;
  float mMask = exp(-(mDx * mDx + mDy * mDy));
  uv.y -= (yFromTop - uMouthLevel) * mMask * uMouthOpen * 0.24;

  float eDxL = (cx + 0.115) / 0.075;
  float eDxR = (cx - 0.115) / 0.075;
  float eDy = (yFromTop - uEyeLevel) / 0.032;
  float eMask = max(exp(-(eDxL * eDxL + eDy * eDy)), exp(-(eDxR * eDxR + eDy * eDy)));
  uv.y -= (yFromTop - uEyeLevel) * eMask * uBlink * 0.26;

  vec4 tex = texture(uTex, clamp(uv, 0.001, 0.999));

  float cheekY = mix(uEyeLevel, uMouthLevel, 0.52);
  float cDxL = (cx + 0.14) / 0.095;
  float cDxR = (cx - 0.14) / 0.095;
  float cDy = (yFromTop - cheekY) / 0.058;
  float cheekMask = max(exp(-(cDxL * cDxL + cDy * cDy)), exp(-(cDxR * cDxR + cDy * cDy)));
  vec3 blushColor = vec3(1.0, 0.44, 0.56);
  tex.rgb = mix(tex.rgb, mix(tex.rgb, blushColor, 0.42), cheekMask * clamp(uBlush + uSmile * 0.28, 0.0, 0.95));

  float mouthCore = exp(-(mDx * mDx * 2.8 + mDy * mDy * 4.2));
  tex.rgb *= 1.0 - mouthCore * uMouthOpen * 0.26;

  float rimDist = smoothstep(0.32, 0.52, abs(cx)) * smoothstep(0.95, 0.12, yFromTop);
  tex.rgb += uRimColor * rimDist * 0.11;

  float alpha = tex.a;
  if (uEdgeFeather > 0.01) {
    float leftFade = smoothstep(0.0, 0.16 * uEdgeFeather, vLocal.x);
    float rightFade = smoothstep(0.0, 0.16 * uEdgeFeather, 1.0 - vLocal.x);
    float topFade = smoothstep(0.0, 0.14 * uEdgeFeather, 1.0 - vLocal.y);
    float bottomFade = smoothstep(0.0, 0.18 * uEdgeFeather, vLocal.y);
    float radial = 1.0 - smoothstep(0.54, 0.98, length(vec2(cx * 1.65, (yFromTop - 0.46) * 1.22)));
    float rectMask = leftFade * rightFade * topFade * bottomFade;
    float softMask = mix(1.0, min(rectMask, mix(rectMask, radial, 0.42)), uEdgeFeather);
    alpha *= softMask;
  }

  outColor = vec4(tex.rgb * alpha, alpha);
}
`;

function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return [0.55, 0.36, 0.96];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [0.55, 0.36, 0.96];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 shader creation failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'shader compile error';
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

const DEFAULT_RIG: Keshin2dRigConfig = {
  eyeLevel: 0.34,
  mouthLevel: 0.48,
  swayIntensity: 1.0,
  edgeFeather: 0.55,
};

export class Keshin2dLiveBody implements Body {
  readonly format = 'keshin2d';
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private indexCount = 0;
  private imgWidth = 768;
  private imgHeight = 1024;
  private elapsed = 0;
  private hairLag = 0;
  private smoothMouth = 0;
  private smoothBlush = 0;
  private smoothSmile = 0;
  private smoothBlink = 0;
  private autoBlinkTimer = 2.6;
  private autoBlinkPhase = 0;
  private rigConfig: Keshin2dRigConfig;
  private rimRgb: [number, number, number];
  private imageUrlOverride?: string;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  constructor(options?: {
    imageUrl?: string;
    rigConfig?: Partial<Keshin2dRigConfig>;
    rimColor?: string;
  }) {
    this.imageUrlOverride = options?.imageUrl;
    this.rigConfig = { ...DEFAULT_RIG, ...(options?.rigConfig || {}) };
    this.rimRgb = hexToRgbNorm(options?.rimColor || '#8B5CF6');
  }

  setRigConfig(next: Partial<Keshin2dRigConfig>): void {
    this.rigConfig = { ...this.rigConfig, ...next };
  }

  setRimColor(hex: string): void {
    this.rimRgb = hexToRgbNorm(hex);
  }

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 context unavailable');
    this.gl = gl;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'WebGL2 link failed');
    }
    this.program = prog;

    const uniformNames = [
      'uTex', 'uAspect', 'uImgAspect', 'uTime', 'uAngleX', 'uAngleY', 'uAngleZ',
      'uBodyZ', 'uMouthOpen', 'uBlink', 'uBreath', 'uHairLag', 'uMove', 'uScale',
      'uEyeLevel', 'uMouthLevel', 'uSwayScale', 'uSmile', 'uBlush', 'uEdgeFeather', 'uRimColor',
    ];
    for (const u of uniformNames) {
      this.uniforms[u] = gl.getUniformLocation(prog, u);
    }

    const cols = 28;
    const rows = 36;
    const verts: number[] = [];
    const indices: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const ay = r / rows;
      const uvY = 1 - ay;
      for (let c = 0; c <= cols; c++) {
        const ax = c / cols;
        verts.push(ax, ay, ax, uvY);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * (cols + 1) + c;
        const i1 = i0 + 1;
        const i2 = i0 + (cols + 1);
        const i3 = i2 + 1;
        indices.push(i0, i1, i2, i1, i3, i2);
      }
    }
    this.indexCount = indices.length;

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aUv = gl.getAttribLocation(prog, 'aUv');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.vao = vao;
    this.vbo = vbo;
    this.ibo = ibo;
  }

  context(): WebGL2RenderingContext | null {
    return this.gl;
  }

  async load(files: Map<string, Blob>): Promise<{ name: string; expressions: BodyExpression[] }> {
    const gl = this.gl;
    if (!gl) throw new Error('Keshin2dLiveBody not attached');

    let objectUrlToRevoke: string | null = null;
    let srcUrl = this.imageUrlOverride || '';

    if (!srcUrl && files && files.size > 0) {
      for (const [, blob] of files.entries()) {
        if (blob.type.startsWith('image/') || blob.size > 64) {
          objectUrlToRevoke = URL.createObjectURL(blob);
          srcUrl = objectUrlToRevoke;
          break;
        }
      }
    }
    if (!srcUrl) throw new Error('No portrait image provided');

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode character portrait image'));
      el.src = srcUrl;
    });

    if (objectUrlToRevoke) {
      try { URL.revokeObjectURL(objectUrlToRevoke); } catch {}
    }

    this.imgWidth = img.naturalWidth || img.width || 768;
    this.imgHeight = img.naturalHeight || img.height || 1024;

    if (this.texture) gl.deleteTexture(this.texture);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.texture = tex;

    const expressions: BodyExpression[] = [
      { id: 'smile', label: 'Happy' },
      { id: 'shy', label: 'Shy' },
      { id: 'playful', label: 'Playful' },
      { id: 'angry', label: 'Fiery' },
      { id: 'sad', label: 'Sad' },
    ];
    return { name: 'Keshin 2.5D', expressions };
  }

  render(canvas: HTMLCanvasElement, pose: Pose, w: number, h: number, dt: number): void {
    const gl = this.gl;
    if (!gl || !this.program || !this.vao || !this.texture) return;

    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.elapsed += safeDt;

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const P = pose.params || ({} as any);
    const move = (pose.move || { x: 0, y: 0, s: 1 }) as { x?: number; y?: number; s?: number; talkHop?: number };
    const exprMap = pose.expr || {};

    const angleX = Number(P.angleX || 0);
    const angleY = Number(P.angleY || 0);
    const angleZ = Number(P.angleZ || 0);
    const bodyZ = Number(P.bodyZ || 0);

    const targetLag = -(angleX * 0.025 + angleZ * 0.032 + bodyZ * 0.03);
    this.hairLag += (targetLag - this.hairLag) * Math.min(1, safeDt * 6.5);

    this.autoBlinkTimer -= safeDt;
    if (this.autoBlinkTimer <= 0) {
      this.autoBlinkPhase = 1.0;
      this.autoBlinkTimer = 2.6 + Math.random() * 2.8;
    }
    if (this.autoBlinkPhase > 0) {
      this.autoBlinkPhase = Math.max(0, this.autoBlinkPhase - safeDt * 6.4);
    }
    const autoBlinkVal = Math.sin(this.autoBlinkPhase * Math.PI);
    const eyeOpenAvg = ((P.eyeLOpen ?? 1) + (P.eyeROpen ?? 1)) * 0.5;
    const targetBlink = Math.max(autoBlinkVal * 0.9, Math.max(0, 1 - eyeOpenAvg));
    this.smoothBlink += (targetBlink - this.smoothBlink) * Math.min(1, safeDt * 24);

    const targetMouth = Math.max(0, Math.min(1, Number(P.mouthOpen || 0)));
    this.smoothMouth += (targetMouth - this.smoothMouth) * Math.min(1, safeDt * 22);

    const shyWeight = Number((exprMap as any).shy || 0);
    const smileWeight = Math.max(Number(P.smile || 0), Number((exprMap as any).smile || 0), Number((exprMap as any).playful || 0) * 0.7);
    this.smoothBlush += (shyWeight - this.smoothBlush) * Math.min(1, safeDt * 8);
    this.smoothSmile += (smileWeight - this.smoothSmile) * Math.min(1, safeDt * 8);

    const breath = Math.sin(this.elapsed * 1.85) * 0.75 + Math.sin(this.elapsed * 0.92) * 0.25;
    const moveX = Number(move.x || 0) * 0.95;
    const moveY = (Number(move.y || 0) + Number(move.talkHop || 0) * 0.65) * 0.95;
    const scale = Math.max(0.75, Math.min(1.4, Number(move.s || 1)));

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    gl.uniform1i(this.uniforms.uTex, 0);
    gl.uniform1f(this.uniforms.uAspect, w / Math.max(1, h));
    gl.uniform1f(this.uniforms.uImgAspect, this.imgWidth / Math.max(1, this.imgHeight));
    gl.uniform1f(this.uniforms.uTime, this.elapsed);
    gl.uniform1f(this.uniforms.uAngleX, angleX);
    gl.uniform1f(this.uniforms.uAngleY, angleY);
    gl.uniform1f(this.uniforms.uAngleZ, angleZ);
    gl.uniform1f(this.uniforms.uBodyZ, bodyZ);
    gl.uniform1f(this.uniforms.uMouthOpen, this.smoothMouth);
    gl.uniform1f(this.uniforms.uBlink, this.smoothBlink);
    gl.uniform1f(this.uniforms.uBreath, breath);
    gl.uniform1f(this.uniforms.uHairLag, this.hairLag);
    gl.uniform2f(this.uniforms.uMove, moveX, moveY);
    gl.uniform1f(this.uniforms.uScale, scale);
    gl.uniform1f(this.uniforms.uEyeLevel, this.rigConfig.eyeLevel);
    gl.uniform1f(this.uniforms.uMouthLevel, this.rigConfig.mouthLevel);
    gl.uniform1f(this.uniforms.uSwayScale, this.rigConfig.swayIntensity);
    gl.uniform1f(this.uniforms.uSmile, this.smoothSmile);
    gl.uniform1f(this.uniforms.uBlush, this.smoothBlush);
    gl.uniform1f(this.uniforms.uEdgeFeather, this.rigConfig.edgeFeather);
    gl.uniform3f(this.uniforms.uRimColor, this.rimRgb[0], this.rimRgb[1], this.rimRgb[2]);

    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  head(): { x: number; y: number; rx: number; ry: number } {
    return { x: 0.5, y: this.rigConfig.eyeLevel, rx: 0.16, ry: 0.16 };
  }

  anchor(): null {
    return null;
  }

  dispose(): void {
    const gl = this.gl;
    if (gl) {
      if (this.texture) gl.deleteTexture(this.texture);
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.ibo) gl.deleteBuffer(this.ibo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.texture = null;
    this.vbo = null;
    this.ibo = null;
    this.vao = null;
    this.program = null;
    this.gl = null;
    this.canvas = null;
  }
}
