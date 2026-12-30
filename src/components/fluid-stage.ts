/**
 * ASYNCX Full-Viewport WebGL2 Unified World-Space Fluid + Liquid Texture + Rotational Axis Shader
 * Iteration 11 (D31):
 *  - Unified world-space 2D rotation (`uWorldAngle: 0 -> PI/2` rad, `uMorphPulse: sin(PI*p)`)
 *    around aspect-corrected pivot `uAxisPivot`: rotates BOTH the 4-layer sine domain-warped
 *    deep-space fluid lightfield AND the crisp 1px optical axis together as one physical world!
 *  - Zero color shift: SDF-antialiased 1px optical axis uses exact `#2C4C66` (`--ax-rule-outer`).
 *  - Strictly TRON Dark-only (`#04060A` / cobalt / restrained cyan-slate / subtle amber).
 *  - Performance hardened: DPR capped at `<= 1.5`, zero per-frame `getBoundingClientRect()`
 *    layout thrashing (cached via ResizeObserver), complete rAF suspension when hidden, and
 *    calm half-rate pacing when completely idle.
 */

const MAX_DPR = 1.5;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uAmplitude;
uniform float uReveal;
uniform float uBeamCompress; // 0.0 = full 100vw fluid, 1.0 = compressed 1px spine
uniform float uSpineX;       // normalized [0..1] viewport X of vertical Thread spine
uniform float uQuiet;        // 0.0 = alive, 1.0 = calm reading stillness
uniform float uTapeFade;     // 0.0 = Thread/Hero active, 1.0 = Tape horizontal world

// Unified World-Space Rotation uniforms (Iter 9 D27)
uniform float uWorldAngle;   // radians: 0.0 (Thread vertical) -> PI/2 (Tape horizontal CW)
uniform float uMorphPulse;   // sin(PI * p) rotational momentum & optical hairline blend
uniform vec2 uAxisPivot;     // normalized [0..1, 0..1] world rotation pivot

uniform vec2 uMouse;         // normalized [0..1] pointer position
uniform float uHoverAsync;   // 0..1 smooth Sakamoto reveal
uniform float uHoverX;       // 0..1 smooth Axion reveal
uniform float uRipple;       // transient liquid displacement impulse
uniform float uHasTexAsync;
uniform float uHasTexX;
uniform float uAspectAsync;
uniform float uAspectX;

uniform sampler2D uTexAsync;
uniform sampler2D uTexX;

vec2 coverUv(vec2 uv, float texAspect, float viewAspect, vec2 focus) {
  vec2 outUv = uv;
  if (viewAspect > texAspect) {
    float scale = texAspect / viewAspect;
    outUv.y = (uv.y - focus.y) * scale + focus.y;
  } else {
    float scale = viewAspect / texAspect;
    outUv.x = (uv.x - focus.x) * scale + focus.x;
  }
  return clamp(outUv, 0.002, 0.998);
}

void main() {
  // Exact framebuffer UV (0..1 left-to-right, top-to-bottom)
  float screenU = gl_FragCoord.x / max(1.0, uResolution.x);
  float screenV = 1.0 - (gl_FragCoord.y / max(1.0, uResolution.y));
  vec2 uv = vec2(screenU, screenV);
  float viewAspect = uResolution.x / max(1.0, uResolution.y);

  // =========================================================================
  // UNIFIED WORLD-SPACE ROTATION MATRIX (rotates fluid field + optical axis together!)
  // =========================================================================
  // At uWorldAngle = 0: pivotX = uSpineX so Thread scroll-compression stays pixel-locked (diffPx = 0.000px)
  // During morph / Tape: pivot smoothly anchors at uAxisPivot so CW +90deg lands squarely on Tape #axis!
  float rotBlend = clamp(uWorldAngle / 1.5707963, 0.0, 1.0);
  vec2 activePivot = vec2(mix(uSpineX, uAxisPivot.x, smoothstep(0.0, 0.15, rotBlend + uMorphPulse)), uAxisPivot.y);

  // Isotropic pixel-aspect vector relative to rotation pivot (Y points down)
  vec2 deltaIso = vec2((uv.x - activePivot.x) * viewAspect, uv.y - activePivot.y);

  // Column-major GLSL mat2: (invRot * deltaIso).x = ca*x + sa*y -> rotates visual scene CLOCKWISE (+uWorldAngle)!
  float ca = cos(uWorldAngle);
  float sa = sin(uWorldAngle);
  mat2 invRot = mat2(ca, -sa, sa, ca);
  vec2 rotIso = invRot * deltaIso;

  // Subtle tangential swirl momentum during active rotation (0 at rest, organic feel mid-spin)
  float radDist = length(rotIso);
  vec2 swirl = vec2(-rotIso.y, rotIso.x) * (uMorphPulse * 0.16 / (0.35 + radDist));

  // Perpendicular distance to the rotating world axis (in isotropic screen-height units & exact pixels)
  float axisDistIso = abs(rotIso.x);
  float axisDistNorm = axisDistIso / max(0.001, viewAspect);
  float axisDistPx = axisDistIso * uResolution.y;

  float c = clamp(uBeamCompress, 0.0, 1.0);
  // Keep fluid compressed around the rotating world axis during morph & Tape mode
  float effectiveCompress = max(c, max(uMorphPulse * 0.88, uTapeFade * 0.96));

  // Funnel fluid domain coordinates gently inward toward the rotating axis
  float pinch = mix(1.0, 3.8, effectiveCompress * effectiveCompress);
  vec2 p = vec2(rotIso.x * pinch, rotIso.y) * 1.48 + swirl;

  // Backhouse-inspired 4-layer stacked sine domain warping in the rotated world frame
  float t = uTime;
  float amp = uAmplitude * mix(1.0, 0.28, uQuiet) * (1.0 + uMorphPulse * 0.24);
  vec2 mBias = invRot * ((uMouse - 0.5) * vec2(viewAspect, 1.0)) * 0.22 * (1.0 - c * 0.7);
  p += mBias;

  p += amp * 0.36 * sin(p.yx * 1.85 + vec2(0.45, 1.65) + t * 0.52);
  p += amp * 0.25 * sin(p.yx * 3.05 + vec2(2.35, 0.95) - t * 0.41);
  p += amp * 0.16 * sin(p.yx * 4.75 + vec2(1.15, 3.35) + t * 0.64);
  p += amp * 0.10 * sin(p.yx * 7.10 + vec2(3.65, 2.05) - t * 0.33);

  float f1 = sin(p.x * 1.55 + p.y * 1.25 + t * 0.22) * 0.5 + 0.5;
  float f2 = cos(p.x * 1.15 - p.y * 1.65 - t * 0.18) * 0.5 + 0.5;
  float ridge = smoothstep(0.56, 0.96, sin(length(p) * 2.1 - t * 0.32) * 0.5 + 0.5);

  // TRON Dark Palette (Obsidian void / Abyssal cobalt / Optical cyan-slate / Subtle CLU amber)
  vec3 t0 = vec3(0.0157, 0.0235, 0.0392); // #04060A void
  vec3 t1 = vec3(0.0314, 0.0941, 0.1608); // #081829 abyssal cobalt
  vec3 t2 = vec3(0.0706, 0.2941, 0.4000); // #124B66 optical cyan-slate
  vec3 t3 = vec3(0.2392, 0.1294, 0.0667); // #3D2111 subtle CLU amber
  vec3 fluidCol = mix(t0, t1, smoothstep(0.08, 0.72, f1));
  fluidCol = mix(fluidCol, t2, smoothstep(0.42, 0.94, f1 * f2) * 0.78);
  fluidCol = mix(fluidCol, t3, smoothstep(0.66, 0.98, f2 * (1.0 - f1)) * 0.62);
  fluidCol += vec3(0.04, 0.15, 0.21) * ridge * 0.28;

  // Subtle optical micro-grain so gradients never band on 8-bit displays
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  fluidCol += grain * 0.008;

  // =========================================================================
  // ROTATING FLUID RIBBON + ZERO-COLOR-SHIFT 1PX OPTICAL AXIS
  // =========================================================================
  // Fluid ribbon follows the rotating world axis seamlessly (vertical -> diagonal -> horizontal!)
  float ribbonHalfW = mix(1.55, 0.045 + uMorphPulse * 0.14, pow(effectiveCompress, 0.56));
  float ribbonEnv = exp(-pow(axisDistNorm / max(ribbonHalfW, 0.0008), 1.85));

  // Soft longitudinal feathering along the axis
  float beamTopFeather = mix(1.0, smoothstep(0.0, 0.10, uv.y), smoothstep(0.35, 0.85, c) * (1.0 - rotBlend));
  float fieldMask = mix(1.0, ribbonEnv * beamTopFeather, smoothstep(0.02, 0.22, effectiveCompress));

  // Calm fluid ambient in Tape mode (soft horizontal atmospheric band, zero harsh vertical line!)
  float modeEnergy = mix(1.0, 0.34, uTapeFade * (1.0 - uMorphPulse));
  float energyDamp = mix(1.0, 0.36, uQuiet) * modeEnergy;
  vec3 col = mix(t0, fluidCol, clamp(fieldMask * uReveal * energyDamp, 0.0, 1.0));

  // Restrained optical core filament during Hero->Thread scroll compression (peaks mid-scroll, settles calm)
  float scrollCoreW = mix(0.085, 0.0008, smoothstep(0.16, 0.96, c));
  float scrollCore = exp(-pow(axisDistNorm / max(scrollCoreW, 0.0005), 2.0)) * smoothstep(0.12, 0.78, c);
  float beamFlow = 0.76 + 0.24 * sin(rotIso.y * 8.5 - t * 1.45 + p.y * 1.6);
  float scrollMidPeak = sin(clamp(c, 0.0, 1.0) * 3.14159);
  float scrollStrength = scrollCore * beamFlow * beamTopFeather * uReveal * energyDamp * (1.0 - rotBlend);

  // Calm optical steel-cyan filament (matches --ax-rule-outer #2C4C66 at rest, gentle lift mid-scroll)
  vec3 ruleOuter = vec3(0.1725, 0.2980, 0.4000); // EXACT #2C4C66 (--ax-rule-outer)
  vec3 calmCyan  = vec3(0.245, 0.585, 0.735);    // Restrained mid-motion optical highlight (ZERO neon shift!)
  col += mix(ruleOuter, calmCyan, 0.55 * scrollMidPeak) * scrollStrength * (0.28 + 0.38 * scrollMidPeak);
  col += vec3(0.06, 0.28, 0.40) * ribbonEnv * scrollMidPeak * 0.22 * uReveal * energyDamp * (1.0 - rotBlend);

  // UNIFIED SDF 1PX ROTATING OPTICAL AXIS (active during morph so Thread spine -> Tape #axis has ZERO color shift!)
  float pxW = max(1.0, uDpr);
  float sdfAxis = smoothstep(pxW * 1.08, pxW * 0.15, axisDistPx);
  // Subtle length mask that smoothly expands from visible spine height to full viewport width
  float axisExtent = mix(0.42, 0.54 * viewAspect, rotBlend);
  float endFade = 1.0 - smoothstep(axisExtent * 0.84, axisExtent, abs(rotIso.y));
  float morphAxisAlpha = sdfAxis * endFade * smoothstep(0.0, 0.06, uMorphPulse);

  // Exact #2C4C66 at start/end, ultra-subtle calm steel-cyan breath at 50% spin -> ZERO jump into DOM #axis!
  vec3 morphAxisCol = mix(ruleOuter, calmCyan, uMorphPulse * 0.34);
  col = mix(col, morphAxisCol, clamp(morphAxisAlpha, 0.0, 1.0));
  // Whisper atmospheric halo around the rotating axis
  col += vec3(0.07, 0.25, 0.36) * exp(-axisDistPx / max(10.0, 16.0 * pxW)) * endFade * uMorphPulse * 0.20;

  // =========================================================================
  // LIQUID RIPPLE TEXTURE REVEAL + MOUSE PARALLAX FOR ASYNC / X HOVER
  // =========================================================================
  float heroVisibility = (1.0 - smoothstep(0.18, 0.65, c)) * (1.0 - rotBlend) * uReveal;
  float hoverMix = clamp(uHoverAsync + uHoverX, 0.0, 1.0) * heroVisibility;

  if (hoverMix > 0.002) {
    vec2 parallax = (uMouse - 0.5) * 0.032;
    float rip = 0.003 + uRipple * 0.026;
    vec2 wave = vec2(
      sin(uv.y * 13.0 + t * 2.5 + p.x * 2.4),
      cos(uv.x * 10.5 - t * 2.0 + p.y * 2.4)
    ) * rip;

    vec2 sampleUv = uv + parallax + wave;
    vec3 texCol = vec3(0.0);
    float texWeight = 0.0;

    if (uHoverAsync > 0.002 && uHasTexAsync > 0.5) {
      vec2 aUv = coverUv(sampleUv, uAspectAsync, viewAspect, vec2(0.28, 0.36));
      vec3 s = texture(uTexAsync, aUv).rgb;
      texCol += s * uHoverAsync;
      texWeight += uHoverAsync;
    }
    if (uHoverX > 0.002 && uHasTexX > 0.5) {
      vec2 xUv = coverUv(sampleUv, uAspectX, viewAspect, vec2(0.50, 0.48));
      vec3 s = texture(uTexX, xUv).rgb;
      texCol += s * uHoverX;
      texWeight += uHoverX;
    }

    if (texWeight > 0.002) {
      texCol /= max(texWeight, 0.001);
      float rad = length((uv - vec2(0.5, 0.46)) * vec2(1.15, 1.0));
      float vig = 1.0 - smoothstep(0.30, 0.96, rad) * 0.60;
      float bottomFeather = 1.0 - smoothstep(0.72, 0.99, uv.y);
      vec3 gradedTex = texCol * 0.72;
      float imgOpacity = 0.50 * hoverMix * vig * bottomFeather;
      vec3 veiledBase = mix(col, t0, hoverMix * 0.52);
      col = mix(veiledBase, gradedTex, clamp(imgOpacity, 0.0, 0.56));
    }
  }

  outColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error('[FluidStage] Shader compile error:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error('[FluidStage] Program link error:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export class FluidStageController {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private texAsync: WebGLTexture | null = null;
  private texX: WebGLTexture | null = null;
  private hasTexAsync = 0;
  private hasTexX = 0;
  private aspectAsync = 1.6;
  private aspectX = 1.5;

  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private rafId = 0;
  private destroyed = false;
  private paused = false;
  private frameCount = 0;
  private idleTickParity = 0;
  private reducedMotion = false;
  private curDpr = 1;
  private canvasRect = { left: 0, top: 0, width: 1, height: 1 };

  // Animated state
  private simTime = 1.6;
  private lastNow = performance.now();
  private curReveal = 0;
  private targetReveal = 1;
  private curBeam = 0;
  private targetBeam = 0;
  private curSpineX = 0.5;
  private curQuiet = 0;
  private targetQuiet = 0;
  private curTapeFade = 0;
  private targetTapeFade = 0;

  // Unified World-Space Rotation state (driven directly by StreamMorphController master clock!)
  private curWorldAngle = 0;
  private curMorphPulse = 0;
  private curPivotX = 0.5;
  private curPivotY = 0.5;

  private curHoverAsync = 0;
  private targetHoverAsync = 0;
  private curHoverX = 0;
  private targetHoverX = 0;
  private curRipple = 0;
  private curAmplitude = 0.88;
  private targetAmplitude = 0.88;

  private curMouseX = 0.5;
  private curMouseY = 0.5;
  private targetMouseX = 0.5;
  private targetMouseY = 0.5;
  private pointerEnergy = 0;

  private cleanupFns: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, startHidden = false) {
    this.canvas = canvas;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.curReveal = startHidden && !this.reducedMotion ? 0 : 1;
    this.targetReveal = this.curReveal;

    this.initWebGL();
    this.bindEvents();
    this.resize();
    if (document.visibilityState === 'hidden') {
      this.paused = true;
    } else {
      this.startLoop();
    }
  }

  public isWebGLActive(): boolean {
    return this.gl !== null && this.program !== null;
  }

  public setReveal(value: number): void {
    this.targetReveal = Math.max(0, Math.min(1, value));
    if (this.reducedMotion) this.curReveal = this.targetReveal;
  }

  public setHoverMode(mode: '' | 'async' | 'x'): void {
    const prevAsync = this.targetHoverAsync;
    const prevX = this.targetHoverX;
    this.targetHoverAsync = mode === 'async' ? 1 : 0;
    this.targetHoverX = mode === 'x' ? 1 : 0;

    if (prevAsync !== this.targetHoverAsync || prevX !== this.targetHoverX) {
      if (!this.reducedMotion) {
        this.curRipple = Math.min(1.15, this.curRipple + 0.85);
      }
      this.targetAmplitude = mode === '' ? 0.88 : 1.12;
    }
  }

  public setBeamCompression(progress: number, spineXNorm?: number): void {
    this.targetBeam = Math.max(0, Math.min(1, progress));
    if (typeof spineXNorm === 'number' && Number.isFinite(spineXNorm)) {
      this.curSpineX = Math.max(0.05, Math.min(0.95, spineXNorm));
    }
    if (this.reducedMotion) {
      this.curBeam = this.targetBeam;
    }
  }

  public setSpineX(spineXNorm: number): void {
    if (Number.isFinite(spineXNorm)) {
      this.curSpineX = Math.max(0.02, Math.min(0.98, spineXNorm));
    }
  }

  public getSpineX(): number {
    return this.curSpineX;
  }

  public setQuiet(isQuiet: boolean): void {
    this.targetQuiet = isQuiet ? 1 : 0;
  }

  public setTapeMode(isTape: boolean): void {
    this.targetTapeFade = isTape ? 1 : 0;
    if (this.reducedMotion) {
      this.curTapeFade = this.targetTapeFade;
      this.curWorldAngle = isTape ? Math.PI * 0.5 : 0;
      this.curMorphPulse = 0;
    }
  }

  /**
   * Direct frame-synchronized world-space rotation input from StreamMorphController's master clock.
   * Zero internal lag so WebGL fluid, optical 1px axis, and orbiting DOM cards share ONE clock!
   */
  public setWorldRotation(
    angleRad: number,
    morphPulse: number,
    pivotXNorm = 0.5,
    pivotYNorm = 0.5
  ): void {
    this.curWorldAngle = Math.max(0, Math.min(Math.PI * 0.5, angleRad));
    this.curMorphPulse = Math.max(0, Math.min(1, morphPulse));
    this.curPivotX = Math.max(0.05, Math.min(0.95, pivotXNorm));
    this.curPivotY = Math.max(0.05, Math.min(0.95, pivotYNorm));
    const rotFrac = this.curWorldAngle / (Math.PI * 0.5);
    this.curTapeFade = rotFrac;
    this.targetTapeFade = rotFrac > 0.5 ? 1 : 0;
  }

  public getDebugState(): Record<string, number | boolean> {
    return {
      webgl: this.isWebGLActive(),
      paused: this.paused,
      frameCount: this.frameCount,
      dpr: Number(this.curDpr.toFixed(2)),
      reveal: Number(this.curReveal.toFixed(3)),
      beamCompress: Number(this.curBeam.toFixed(3)),
      spineX: Number(this.curSpineX.toFixed(4)),
      worldAngle: Number(this.curWorldAngle.toFixed(4)),
      worldAngleDeg: Number(((this.curWorldAngle * 180) / Math.PI).toFixed(2)),
      morphPulse: Number(this.curMorphPulse.toFixed(4)),
      quiet: Number(this.curQuiet.toFixed(3)),
      hoverAsync: Number(this.curHoverAsync.toFixed(3)),
      hoverX: Number(this.curHoverX.toFixed(3)),
      hasTexAsync: this.hasTexAsync > 0.5,
      hasTexX: this.hasTexX > 0.5,
    };
  }

  private initWebGL(): void {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      this.canvas.classList.add('is-fallback');
      return;
    }

    const program = createProgram(gl);
    if (!program) {
      this.canvas.classList.add('is-fallback');
      return;
    }

    this.gl = gl;
    this.program = program;
    this.vao = gl.createVertexArray();

    const names = [
      'uResolution',
      'uDpr',
      'uTime',
      'uAmplitude',
      'uReveal',
      'uBeamCompress',
      'uSpineX',
      'uQuiet',
      'uTapeFade',
      'uWorldAngle',
      'uMorphPulse',
      'uAxisPivot',
      'uMouse',
      'uHoverAsync',
      'uHoverX',
      'uRipple',
      'uHasTexAsync',
      'uHasTexX',
      'uAspectAsync',
      'uAspectX',
      'uTexAsync',
      'uTexX',
    ];
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(program, n);
    }

    this.texAsync = this.createPlaceholderTex(gl);
    this.texX = this.createPlaceholderTex(gl);
    this.loadImageTexture(gl, './media/sakamoto-bw.jpg', 'async');
    this.loadImageTexture(gl, './media/axion-cover.jpg', 'x');
  }

  private createPlaceholderTex(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([4, 6, 10, 255])
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private loadImageTexture(gl: WebGL2RenderingContext, src: string, slot: 'async' | 'x'): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (this.destroyed || !this.gl) return;
      const tex = slot === 'async' ? this.texAsync : this.texX;
      if (!tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const asp = img.naturalWidth / Math.max(1, img.naturalHeight);
      if (slot === 'async') {
        this.aspectAsync = asp;
        this.hasTexAsync = 1;
      } else {
        this.aspectX = asp;
        this.hasTexX = 1;
      }
    };
    img.src = src;
  }

  private bindEvents(): void {
    const onResize = () => this.resize();
    const onPointerMove = (ev: PointerEvent) => {
      const { left, top, width, height } = this.canvasRect;
      const nx = (ev.clientX - left) / width;
      const ny = (ev.clientY - top) / height;
      const speed = Math.hypot(nx - this.targetMouseX, ny - this.targetMouseY);
      this.pointerEnergy = Math.min(1, this.pointerEnergy + speed * 4.5);
      this.targetMouseX = nx;
      this.targetMouseY = ny;
    };

    const onVisibilityChange = () => {
      if (this.destroyed) return;
      if (document.visibilityState === 'hidden') {
        this.pauseLoop();
      } else {
        this.resumeLoop();
      }
    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.resize())
        : null;
    ro?.observe(this.canvas);
    ro?.observe(document.documentElement);

    const vv = window.visualViewport;
    window.addEventListener('resize', onResize, { passive: true });
    vv?.addEventListener('resize', onResize, { passive: true });
    vv?.addEventListener('scroll', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.cleanupFns.push(() => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      vv?.removeEventListener('resize', onResize);
      vv?.removeEventListener('scroll', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    });
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = rect.width > 1 ? rect.width : document.documentElement.clientWidth || window.innerWidth;
    const cssH = rect.height > 1 ? rect.height : document.documentElement.clientHeight || window.innerHeight;
    this.curDpr = dpr;
    this.canvasRect = {
      left: rect.left,
      top: rect.top,
      width: Math.max(1, cssW),
      height: Math.max(1, cssH),
    };
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.gl) {
      this.gl.viewport(0, 0, w, h);
    }
  }

  private pauseLoop(): void {
    this.paused = true;
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private resumeLoop(): void {
    if (this.destroyed || document.visibilityState === 'hidden') return;
    this.paused = false;
    this.lastNow = performance.now();
    if (!this.rafId) {
      this.startLoop();
    }
  }

  private isCalmIdle(): boolean {
    return (
      this.curMorphPulse < 0.001 &&
      this.pointerEnergy < 0.005 &&
      this.curRipple < 0.005 &&
      Math.abs(this.targetReveal - this.curReveal) < 0.002 &&
      Math.abs(this.targetBeam - this.curBeam) < 0.002 &&
      Math.abs(this.targetQuiet - this.curQuiet) < 0.002 &&
      Math.abs(this.targetTapeFade - this.curTapeFade) < 0.002 &&
      Math.abs(this.targetHoverAsync - this.curHoverAsync) < 0.002 &&
      Math.abs(this.targetHoverX - this.curHoverX) < 0.002 &&
      (this.curBeam > 0.92 || this.curTapeFade > 0.92 || this.curQuiet > 0.85)
    );
  }

  private startLoop(): void {
    if (this.rafId || this.destroyed || this.paused) return;
    this.lastNow = performance.now();

    const tick = (now: number) => {
      if (this.destroyed || this.paused) {
        this.rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
      this.lastNow = now;

      const k = 1 - Math.exp(-dt * 8.5);
      const kSlow = 1 - Math.exp(-dt * 5.2);
      const kBeam = 1 - Math.exp(-dt * 12.0);

      this.curReveal += (this.targetReveal - this.curReveal) * kSlow;
      this.curBeam += (this.targetBeam - this.curBeam) * kBeam;
      this.curQuiet += (this.targetQuiet - this.curQuiet) * kSlow;
      if (this.curMorphPulse < 0.001) {
        this.curTapeFade += (this.targetTapeFade - this.curTapeFade) * kSlow;
      }
      this.curHoverAsync += (this.targetHoverAsync - this.curHoverAsync) * k;
      this.curHoverX += (this.targetHoverX - this.curHoverX) * k;
      this.curMouseX += (this.targetMouseX - this.curMouseX) * kSlow;
      this.curMouseY += (this.targetMouseY - this.curMouseY) * kSlow;

      this.pointerEnergy *= Math.exp(-dt * 3.2);
      this.curRipple *= Math.exp(-dt * 3.0);

      const dynAmp = this.targetAmplitude + this.pointerEnergy * 0.28;
      this.curAmplitude += (dynAmp - this.curAmplitude) * kSlow;

      if (!this.reducedMotion) {
        const speed = (0.34 + this.pointerEnergy * 0.26) * (1 - this.curQuiet * 0.78);
        this.simTime += dt * speed;
      }

      // Half-rate GPU pacing when deeply settled in Thread/Tape reading state; full 60fps+ on any interaction
      const skipFrame = this.isCalmIdle() && (this.idleTickParity++ & 1) === 1;
      if (!skipFrame) {
        this.renderFrame();
        this.frameCount++;
      }

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private renderFrame(): void {
    const gl = this.gl;
    const prog = this.program;
    if (!gl || !prog || !this.vao) return;

    gl.useProgram(prog);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(this.uniforms.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uniforms.uDpr, this.curDpr);
    gl.uniform1f(this.uniforms.uTime, this.simTime);
    gl.uniform1f(this.uniforms.uAmplitude, this.curAmplitude);
    gl.uniform1f(this.uniforms.uReveal, this.curReveal);
    gl.uniform1f(this.uniforms.uBeamCompress, this.curBeam);
    gl.uniform1f(this.uniforms.uSpineX, this.curSpineX);
    gl.uniform1f(this.uniforms.uQuiet, this.curQuiet);
    gl.uniform1f(this.uniforms.uTapeFade, this.curTapeFade);
    gl.uniform1f(this.uniforms.uWorldAngle, this.curWorldAngle);
    gl.uniform1f(this.uniforms.uMorphPulse, this.curMorphPulse);
    gl.uniform2f(this.uniforms.uAxisPivot, this.curPivotX, this.curPivotY);
    gl.uniform2f(this.uniforms.uMouse, this.curMouseX, this.curMouseY);
    gl.uniform1f(this.uniforms.uHoverAsync, this.curHoverAsync);
    gl.uniform1f(this.uniforms.uHoverX, this.curHoverX);
    gl.uniform1f(this.uniforms.uRipple, this.curRipple);
    gl.uniform1f(this.uniforms.uHasTexAsync, this.hasTexAsync);
    gl.uniform1f(this.uniforms.uHasTexX, this.hasTexX);
    gl.uniform1f(this.uniforms.uAspectAsync, this.aspectAsync);
    gl.uniform1f(this.uniforms.uAspectX, this.aspectX);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texAsync);
    gl.uniform1i(this.uniforms.uTexAsync, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texX);
    gl.uniform1i(this.uniforms.uTexX, 1);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId) window.cancelAnimationFrame(this.rafId);
    this.cleanupFns.forEach((fn) => fn());
    if (this.gl) {
      if (this.texAsync) this.gl.deleteTexture(this.texAsync);
      if (this.texX) this.gl.deleteTexture(this.texX);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.program) this.gl.deleteProgram(this.program);
    }
  }
}
