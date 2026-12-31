/**
 * ASYNCX Full-Viewport WebGL2 Optical Convergence + 3D Helical Micro-Starfield Controller
 *
 * Features:
 *  - 4 Switchable WebGL2 GLSL Procedural Optical Scenes (60fps slow breathing evolution, zero css-doodle):
 *      1. `egg`     · 光卵色散 (Chromatic Halo)
 *      2. `eclipse` · 暗星日蚀 (Planetary Limb)
 *      3. `aurora`  · 极光夜丘 (Night Ridges)
 *      4. `prism`   · 棱镜丝绸 (Silk Light Bands)
 *  - Built-in 2-mode Tone Convergence (`reference` 原版克制虹晕 <-> `tron` 收束冰蓝暗夜)
 *  - Dedicated 3D Helical Micro-Starfield (`540` crisp 1.0-2.2px pinpoints orbiting the 1px optical beam)
 *  - Unified 90-degree World-Space Rotation (`uBeamAngle`: 0 -> PI/2) locking BOTH the optical field AND
 *    the entire 3D helical starfield + 1px optical axis in 1:1 lockstep with Thread <-> Tape cards
 *  - Preserves Page 1 [Async] / [X] liquid ripple texture reveal + mouse parallax
 *  - Performance hardened: DPR <= 1.5, hidden-tab rAF suspension, prefers-reduced-motion static fallback,
 *    optional deterministic `?t=N` freeze harness, and offline data-URI media texture support.
 */

import {
  buildEclipseLutData,
  ECLIPSE_LUT_H,
  ECLIPSE_LUT_W,
} from './eclipse-data.ts';
import {
  FULLSCREEN_VERT_SRC,
  HELIX_STAR_FRAG_SRC,
  HELIX_STAR_VERT_SRC,
  SCENE_FRAG_SOURCES,
  type OpticalPaletteId,
  type OpticalSceneId,
} from './optical-shaders.ts';

export type { OpticalPaletteId, OpticalSceneId };

const MAX_DPR = 1.5;
const STAR_COUNT = 540;
const SCENE_ORDER: OpticalSceneId[] = ['egg', 'eclipse', 'aurora', 'prism'];

interface SceneProgramBundle {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface StarProgramBundle {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildHelixStarVertexData(count: number): Float32Array {
  const rand = mulberry32(20261231);
  // 8 floats per star: [phase, axisPos, radius, orbitSpeed, sizePx, tint, twinklePhase, axialDrift]
  const data = new Float32Array(count * 8);

  for (let i = 0; i < count; i++) {
    const off = i * 8;
    const strand = i % 3;
    const isHalo = i >= Math.floor(count * 0.78);

    // 3 intertwined helical filaments near the beam + sparse outer dust halo
    const basePhase = isHalo
      ? rand() * Math.PI * 2
      : (strand * Math.PI * 2) / 3 + (rand() - 0.5) * 0.78;
    const axisPos = rand() * 2 - 1; // [-1..1] along beam
    const radius = isHalo
      ? 0.08 + Math.pow(rand(), 1.45) * 0.34
      : 0.011 + Math.pow(rand(), 2.25) * 0.165;

    // Gentle orbital precession (inner strands slightly quicker, outer stars serenely slow)
    const dir = strand === 1 ? -1 : 1;
    const orbitSpeed = dir * (0.14 + (1 - Math.min(1, radius / 0.35)) * 0.24 + rand() * 0.08);

    // Crisp 1.0px..2.2px logical pinpoint sizes
    const sizePx = 1.0 + Math.pow(rand(), 1.7) * 1.2;
    const tint = rand();
    const twinklePhase = rand() * Math.PI * 2;
    const axialDrift = (rand() > 0.35 ? -1 : 1) * (0.010 + rand() * 0.024);

    data[off + 0] = basePhase;
    data[off + 1] = axisPos;
    data[off + 2] = radius;
    data[off + 3] = orbitSpeed;
    data[off + 4] = sizePx;
    data[off + 5] = tint;
    data[off + 6] = twinklePhase;
    data[off + 7] = axialDrift;
  }

  return data;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  src: string,
  label: string,
  errorSink: string[]
): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'unknown compile error';
    const msg = `[OpticalStage:${label}] Shader compile error: ${log}`;
    errorSink.push(msg);
    console.error(msg);
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vs: WebGLShader,
  fs: WebGLShader,
  label: string,
  errorSink: string[]
): WebGLProgram | null {
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'unknown link error';
    const msg = `[OpticalStage:${label}] Program link error: ${log}`;
    errorSink.push(msg);
    console.error(msg);
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

const SCENE_UNIFORM_NAMES = [
  'uResolution',
  'uDpr',
  'uTime',
  'uReveal',
  'uBeamCompress',
  'uSpineX',
  'uQuiet',
  'uTapeFade',
  'uBeamAngle',
  'uMorphPulse',
  'uAxisPivot',
  'uPaletteMix',
  'uSceneAlpha',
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
  'uEclipseLut',
] as const;

const STAR_UNIFORM_NAMES = [
  'uResolution',
  'uDpr',
  'uTime',
  'uReveal',
  'uBeamCompress',
  'uSpineX',
  'uQuiet',
  'uTapeFade',
  'uBeamAngle',
  'uMorphPulse',
  'uAxisPivot',
  'uPaletteMix',
  'uSceneIndex',
] as const;

export class FluidStageController {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private scenePrograms = new Map<OpticalSceneId, SceneProgramBundle>();
  private starBundle: StarProgramBundle | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private texAsync: WebGLTexture | null = null;
  private texX: WebGLTexture | null = null;
  private texEclipseLut: WebGLTexture | null = null;
  private hasTexAsync = 0;
  private hasTexX = 0;
  private aspectAsync = 1.6;
  private aspectX = 1.5;

  private shaderErrors: string[] = [];
  private rafId = 0;
  private destroyed = false;
  private paused = false;
  private frameCount = 0;
  private reducedMotion = false;
  private curDpr = 1;
  private canvasRect = { left: 0, top: 0, width: 1, height: 1 };

  // Active optical scene & smooth crossfade state
  private activeScene: OpticalSceneId = 'egg';
  private prevScene: OpticalSceneId | null = null;
  private sceneBlend = 1;

  // Palette convergence state (0 = Reference Chromatic, 1 = TRON Cold Converged)
  private activePalette: OpticalPaletteId = 'reference';
  private curPaletteMix = 0;
  private targetPaletteMix = 0;

  // Animated state
  private frozenTime: number | null = null;
  private simTime = 1.2;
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
  private curBeamAngle = 0;
  private curMorphPulse = 0;
  private curPivotX = 0.5;
  private curPivotY = 0.5;

  private curHoverAsync = 0;
  private targetHoverAsync = 0;
  private curHoverX = 0;
  private targetHoverX = 0;
  private curRipple = 0;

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

    // Optional deterministic URL query params for scene, palette, and frozen time (?t=N)
    const params = new URLSearchParams(window.location.search);
    const sceneParam = (params.get('scene') || '').toLowerCase();
    if (sceneParam === '1' || sceneParam === 'egg') this.activeScene = 'egg';
    else if (sceneParam === '2' || sceneParam === 'eclipse') this.activeScene = 'eclipse';
    else if (sceneParam === '3' || sceneParam === 'aurora') this.activeScene = 'aurora';
    else if (sceneParam === '4' || sceneParam === 'prism') this.activeScene = 'prism';

    const palParam = (params.get('palette') || '').toLowerCase();
    if (palParam === 'tron' || palParam === 'cold' || palParam === 'ice') {
      this.activePalette = 'tron';
      this.curPaletteMix = 1;
      this.targetPaletteMix = 1;
    }

    const tParam = params.get('t');
    if (tParam !== null && Number.isFinite(parseFloat(tParam))) {
      this.frozenTime = parseFloat(tParam);
      this.simTime = this.frozenTime;
    }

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
    return this.gl !== null && this.scenePrograms.size === 4 && this.starBundle !== null;
  }

  public setScene(scene: OpticalSceneId, instant = false): void {
    if (!SCENE_ORDER.includes(scene) || scene === this.activeScene) return;
    if (instant || this.reducedMotion) {
      this.prevScene = null;
      this.activeScene = scene;
      this.sceneBlend = 1;
    } else {
      this.prevScene = this.activeScene;
      this.activeScene = scene;
      this.sceneBlend = 0;
    }
    if (this.frozenTime !== null) {
      this.renderFrame();
    }
  }

  public getScene(): OpticalSceneId {
    return this.activeScene;
  }

  public setPalette(palette: OpticalPaletteId, instant = false): void {
    this.activePalette = palette;
    this.targetPaletteMix = palette === 'tron' ? 1 : 0;
    if (instant || this.reducedMotion || this.frozenTime !== null) {
      this.curPaletteMix = this.targetPaletteMix;
      if (this.frozenTime !== null) this.renderFrame();
    }
  }

  public getPalette(): OpticalPaletteId {
    return this.activePalette;
  }

  public setFrozenTime(t: number | null): void {
    this.frozenTime = t;
    if (t !== null) {
      this.simTime = t;
      this.renderFrame();
    }
  }

  public setReveal(value: number): void {
    this.targetReveal = Math.max(0, Math.min(1, value));
    if (this.reducedMotion || this.frozenTime !== null) {
      this.curReveal = this.targetReveal;
      if (this.frozenTime !== null) this.renderFrame();
    }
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
    }
  }

  public setBeamCompression(progress: number, spineXNorm?: number): void {
    this.targetBeam = Math.max(0, Math.min(1, progress));
    if (typeof spineXNorm === 'number' && Number.isFinite(spineXNorm)) {
      this.curSpineX = Math.max(0.05, Math.min(0.95, spineXNorm));
    }
    if (this.reducedMotion || this.frozenTime !== null) {
      this.curBeam = this.targetBeam;
      if (this.frozenTime !== null) this.renderFrame();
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
      this.curBeamAngle = isTape ? Math.PI * 0.5 : 0;
      this.curMorphPulse = 0;
    }
  }

  /**
   * Direct frame-synchronized world-space rotation input from StreamMorphController's master clock.
   * Zero internal lag so WebGL optical scene, 1px optical axis, 3D helical starfield, and DOM cards share ONE angle!
   */
  public setWorldRotation(
    angleRad: number,
    morphPulse: number,
    pivotXNorm = 0.5,
    pivotYNorm = 0.5
  ): void {
    this.curBeamAngle = Math.max(0, Math.min(Math.PI * 0.5, angleRad));
    this.curMorphPulse = Math.max(0, Math.min(1, morphPulse));
    this.curPivotX = Math.max(0.05, Math.min(0.95, pivotXNorm));
    this.curPivotY = Math.max(0.05, Math.min(0.95, pivotYNorm));
    const rotFrac = this.curBeamAngle / (Math.PI * 0.5);
    this.curTapeFade = rotFrac;
    this.targetTapeFade = rotFrac > 0.5 ? 1 : 0;
  }

  public getDebugState(): Record<string, number | boolean | string | string[]> {
    return {
      webgl: this.isWebGLActive(),
      programsCompiled: this.scenePrograms.size + (this.starBundle ? 1 : 0),
      shaderErrors: [...this.shaderErrors],
      scene: this.activeScene,
      palette: this.activePalette,
      paletteMix: Number(this.curPaletteMix.toFixed(3)),
      helixStarCount: this.starBundle ? STAR_COUNT : 0,
      paused: this.paused,
      frameCount: this.frameCount,
      dpr: Number(this.curDpr.toFixed(2)),
      simTime: Number(this.simTime.toFixed(3)),
      reveal: Number(this.curReveal.toFixed(3)),
      beamCompress: Number(this.curBeam.toFixed(3)),
      spineX: Number(this.curSpineX.toFixed(4)),
      beamAngle: Number(this.curBeamAngle.toFixed(4)),
      worldAngle: Number(this.curBeamAngle.toFixed(4)),
      worldAngleDeg: Number(((this.curBeamAngle * 180) / Math.PI).toFixed(2)),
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

    const quadVs = compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERT_SRC, 'quad-vs', this.shaderErrors);
    if (!quadVs) {
      this.canvas.classList.add('is-fallback');
      return;
    }

    for (const id of SCENE_ORDER) {
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, SCENE_FRAG_SOURCES[id], `scene-${id}`, this.shaderErrors);
      if (!fs) continue;
      const program = linkProgram(gl, quadVs, fs, `scene-${id}`, this.shaderErrors);
      gl.deleteShader(fs);
      if (!program) continue;
      const uniforms: Record<string, WebGLUniformLocation | null> = {};
      for (const n of SCENE_UNIFORM_NAMES) {
        uniforms[n] = gl.getUniformLocation(program, n);
      }
      this.scenePrograms.set(id, { program, uniforms });
    }
    gl.deleteShader(quadVs);

    // Compile dedicated 3D Helical Micro-Starfield program
    const starVs = compileShader(gl, gl.VERTEX_SHADER, HELIX_STAR_VERT_SRC, 'helix-vs', this.shaderErrors);
    const starFs = compileShader(gl, gl.FRAGMENT_SHADER, HELIX_STAR_FRAG_SRC, 'helix-fs', this.shaderErrors);
    if (starVs && starFs) {
      const starProg = linkProgram(gl, starVs, starFs, 'helix-stars', this.shaderErrors);
      if (starProg) {
        const vao = gl.createVertexArray();
        const vbo = gl.createBuffer();
        if (vao && vbo) {
          gl.bindVertexArray(vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
          gl.bufferData(gl.ARRAY_BUFFER, buildHelixStarVertexData(STAR_COUNT), gl.STATIC_DRAW);
          const stride = 8 * 4;
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 4 * 4);
          gl.bindVertexArray(null);

          const uniforms: Record<string, WebGLUniformLocation | null> = {};
          for (const n of STAR_UNIFORM_NAMES) {
            uniforms[n] = gl.getUniformLocation(starProg, n);
          }
          this.starBundle = { program: starProg, vao, vbo, uniforms };
        }
      }
    }
    if (starVs) gl.deleteShader(starVs);
    if (starFs) gl.deleteShader(starFs);

    if (this.scenePrograms.size === 0) {
      this.canvas.classList.add('is-fallback');
      return;
    }

    this.gl = gl;
    this.quadVao = gl.createVertexArray();

    // Create 16x34 RGBA32F lookup texture for Scene 2 (Eclipse glow cloud + Chebyshev fringe)
    this.texEclipseLut = this.createEclipseLutTex(gl);

    // Create hover textures (use offline embedded data URIs when present -> zero external network calls!)
    this.texAsync = this.createPlaceholderTex(gl);
    this.texX = this.createPlaceholderTex(gl);
    const offlineMedia = (window as unknown as {
      __AX_OFFLINE_MEDIA__?: { async?: string; x?: string };
    }).__AX_OFFLINE_MEDIA__;

    this.loadImageTexture(gl, offlineMedia?.async || './media/sakamoto-bw.jpg', 'async');
    this.loadImageTexture(gl, offlineMedia?.x || './media/axion-cover.jpg', 'x');
  }

  private createEclipseLutTex(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      ECLIPSE_LUT_W,
      ECLIPSE_LUT_H,
      0,
      gl.RGBA,
      gl.FLOAT,
      buildEclipseLutData()
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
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
      if (this.frozenTime !== null) this.renderFrame();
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
    if (this.frozenTime !== null) {
      this.renderFrame();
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
      const kSlow = 1 - Math.exp(-dt * 5.6);
      const kBeam = 1 - Math.exp(-dt * 12.0);

      this.curReveal += (this.targetReveal - this.curReveal) * kSlow;
      this.curBeam += (this.targetBeam - this.curBeam) * kBeam;
      this.curQuiet += (this.targetQuiet - this.curQuiet) * kSlow;
      this.curPaletteMix += (this.targetPaletteMix - this.curPaletteMix) * kSlow;
      if (this.curMorphPulse < 0.001) {
        this.curTapeFade += (this.targetTapeFade - this.curTapeFade) * kSlow;
      }
      this.curHoverAsync += (this.targetHoverAsync - this.curHoverAsync) * k;
      this.curHoverX += (this.targetHoverX - this.curHoverX) * k;
      this.curMouseX += (this.targetMouseX - this.curMouseX) * kSlow;
      this.curMouseY += (this.targetMouseY - this.curMouseY) * kSlow;

      this.pointerEnergy *= Math.exp(-dt * 3.2);
      this.curRipple *= Math.exp(-dt * 3.0);

      if (this.prevScene && this.sceneBlend < 1) {
        this.sceneBlend = Math.min(1, this.sceneBlend + dt / 0.34);
        if (this.sceneBlend >= 1) {
          this.prevScene = null;
        }
      }

      if (this.frozenTime !== null) {
        this.simTime = this.frozenTime;
      } else if (!this.reducedMotion) {
        // Serene 60fps slow breathing evolution (calms down gently in quiet reading mode)
        const speed = 0.65 * (1 - this.curQuiet * 0.65);
        this.simTime += dt * speed;
      }

      this.renderFrame();
      this.frameCount++;

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private drawOpticalScene(sceneId: OpticalSceneId, alpha: number): void {
    const gl = this.gl;
    const bundle = this.scenePrograms.get(sceneId);
    if (!gl || !bundle || !this.quadVao) return;

    const { program, uniforms: u } = bundle;
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);

    gl.uniform2f(u.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uDpr, this.curDpr);
    gl.uniform1f(u.uTime, this.simTime);
    gl.uniform1f(u.uReveal, this.curReveal);
    gl.uniform1f(u.uBeamCompress, this.curBeam);
    gl.uniform1f(u.uSpineX, this.curSpineX);
    gl.uniform1f(u.uQuiet, this.curQuiet);
    gl.uniform1f(u.uTapeFade, this.curTapeFade);
    gl.uniform1f(u.uBeamAngle, this.curBeamAngle);
    gl.uniform1f(u.uMorphPulse, this.curMorphPulse);
    gl.uniform2f(u.uAxisPivot, this.curPivotX, this.curPivotY);
    gl.uniform1f(u.uPaletteMix, this.curPaletteMix);
    gl.uniform1f(u.uSceneAlpha, alpha);
    gl.uniform2f(u.uMouse, this.curMouseX, this.curMouseY);
    gl.uniform1f(u.uHoverAsync, this.curHoverAsync);
    gl.uniform1f(u.uHoverX, this.curHoverX);
    gl.uniform1f(u.uRipple, this.curRipple);
    gl.uniform1f(u.uHasTexAsync, this.hasTexAsync);
    gl.uniform1f(u.uHasTexX, this.hasTexX);
    gl.uniform1f(u.uAspectAsync, this.aspectAsync);
    gl.uniform1f(u.uAspectX, this.aspectX);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texAsync);
    gl.uniform1i(u.uTexAsync, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texX);
    gl.uniform1i(u.uTexX, 1);

    if (u.uEclipseLut && this.texEclipseLut) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.texEclipseLut);
      gl.uniform1i(u.uEclipseLut, 2);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawHelixStars(): void {
    const gl = this.gl;
    const sb = this.starBundle;
    if (!gl || !sb) return;

    // Skip draw call on pure Page 1 Hero when stars are dormant (zero wasted vertex work!)
    const effectiveCompress = Math.max(this.curBeam, Math.max(this.curMorphPulse * 0.92, this.curTapeFade * 0.98));
    if (effectiveCompress < 0.08) return;

    const { program, vao, uniforms: u } = sb;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.uniform2f(u.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uDpr, this.curDpr);
    gl.uniform1f(u.uTime, this.simTime);
    gl.uniform1f(u.uReveal, this.curReveal);
    gl.uniform1f(u.uBeamCompress, this.curBeam);
    gl.uniform1f(u.uSpineX, this.curSpineX);
    gl.uniform1f(u.uQuiet, this.curQuiet);
    gl.uniform1f(u.uTapeFade, this.curTapeFade);
    gl.uniform1f(u.uBeamAngle, this.curBeamAngle);
    gl.uniform1f(u.uMorphPulse, this.curMorphPulse);
    gl.uniform2f(u.uAxisPivot, this.curPivotX, this.curPivotY);
    gl.uniform1f(u.uPaletteMix, this.curPaletteMix);
    gl.uniform1f(u.uSceneIndex, SCENE_ORDER.indexOf(this.activeScene));

    gl.drawArrays(gl.POINTS, 0, STAR_COUNT);
    gl.disable(gl.BLEND);
  }

  private renderFrame(): void {
    const gl = this.gl;
    if (!gl) return;

    if (this.prevScene && this.sceneBlend < 1) {
      gl.disable(gl.BLEND);
      this.drawOpticalScene(this.prevScene, 1.0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const easeBlend = this.sceneBlend * this.sceneBlend * (3 - 2 * this.sceneBlend);
      this.drawOpticalScene(this.activeScene, easeBlend);
      gl.disable(gl.BLEND);
    } else {
      gl.disable(gl.BLEND);
      this.drawOpticalScene(this.activeScene, 1.0);
    }

    this.drawHelixStars();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId) window.cancelAnimationFrame(this.rafId);
    this.cleanupFns.forEach((fn) => fn());
    if (this.gl) {
      if (this.texAsync) this.gl.deleteTexture(this.texAsync);
      if (this.texX) this.gl.deleteTexture(this.texX);
      if (this.texEclipseLut) this.gl.deleteTexture(this.texEclipseLut);
      if (this.quadVao) this.gl.deleteVertexArray(this.quadVao);
      for (const b of this.scenePrograms.values()) {
        this.gl.deleteProgram(b.program);
      }
      this.scenePrograms.clear();
      if (this.starBundle) {
        this.gl.deleteBuffer(this.starBundle.vbo);
        this.gl.deleteVertexArray(this.starBundle.vao);
        this.gl.deleteProgram(this.starBundle.program);
        this.starBundle = null;
      }
    }
  }
}
