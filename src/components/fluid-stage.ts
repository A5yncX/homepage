/**
 * ASYNCX Full-Viewport WebGL2 Optical Convergence + 3D Keplerian Helical Micro-Starfield Controller (v2.1)
 *
 * Features:
 *  - 4 Switchable WebGL2 GLSL Procedural Optical Scenes with poised astronomical Keplerian motion:
 *      1. `egg`     · 光卵色散 (Chromatic Halo)
 *      2. `eclipse` · 暗星日蚀 (Planetary Limb)
 *      3. `aurora`  · 极光夜丘 (Night Ridges)
 *      4. `prism`   · 棱镜丝绸 (Silk Light Bands)
 *  - Random starting scene per load (using `sessionStorage` to avoid repeating the exact same scene twice in a row)
 *    plus `randomizeScene()` for the HUD `随机重抽` button.
 *  - Built-in 2-mode Tone Convergence (`reference` 原版克制虹晕 <-> `tron` 收束冰蓝暗夜).
 *  - Dedicated 3D Keplerian Helical Micro-Starfield (`540` crisp 1.0-2.2px pinpoints orbiting the 1px optical beam
 *    with differential Keplerian angular speed `omega ~ r^-1.5` and 3D front/back depth).
 *  - Unified 90-degree World-Space Rotation (`uBeamAngle`: 0 -> PI/2) locking BOTH the optical field AND
 *    the entire 3D helical starfield + 1px optical axis in 1:1 lockstep with Thread <-> Tape cards.
 *  - Pure optical Page 1 hover micro-shimmer (`uHoverAsync` / `uHoverX`) — ZERO full-screen hover images!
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
export const SCENE_ORDER: readonly OpticalSceneId[] = ['egg', 'eclipse', 'aurora', 'prism'] as const;
const LAST_SCENE_STORAGE_KEY = 'ax_last_optical_scene';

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

function readLastScene(): OpticalSceneId | null {
  try {
    const raw = window.sessionStorage.getItem(LAST_SCENE_STORAGE_KEY);
    if (raw && (SCENE_ORDER as readonly string[]).includes(raw)) {
      return raw as OpticalSceneId;
    }
  } catch {
    // Ignore restricted storage contexts (e.g. strict file:// sandboxes)
  }
  return null;
}

function writeLastScene(scene: OpticalSceneId): void {
  try {
    window.sessionStorage.setItem(LAST_SCENE_STORAGE_KEY, scene);
  } catch {
    // Ignore restricted storage contexts
  }
}

function pickRandomScene(exclude?: OpticalSceneId | null): OpticalSceneId {
  const pool = exclude ? SCENE_ORDER.filter((s) => s !== exclude) : [...SCENE_ORDER];
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? 'egg';
  writeLastScene(chosen);
  return chosen;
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
  // 8 floats per star: [phase, axisPos, radius, keplerOmega, sizePx, tint, twinklePhase, axialDrift]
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
      ? 0.085 + Math.pow(rand(), 1.45) * 0.34
      : 0.014 + Math.pow(rand(), 2.10) * 0.165;

    // True Keplerian differential orbital angular velocity: omega ~ r^(-1.5)
    // Inner stars (~0.9..1.55 rad/s) clearly spiral faster than mid (~0.4..0.75 rad/s) and outer (~0.15..0.32 rad/s)
    const dir = strand === 1 ? -1 : 1;
    const rawKepler = 0.0165 / Math.pow(Math.max(radius, 0.042), 1.5);
    const orbitSpeed = dir * Math.max(0.15, Math.min(1.55, rawKepler)) * (0.88 + rand() * 0.24);

    // Crisp 1.0px..2.2px logical pinpoint sizes
    const sizePx = 1.0 + Math.pow(rand(), 1.65) * 1.2;
    const tint = rand();
    const twinklePhase = rand() * Math.PI * 2;
    const axialDrift = (rand() > 0.35 ? -1 : 1) * (0.026 + rand() * 0.040);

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
  private texEclipseLut: WebGLTexture | null = null;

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

  // Whisper-quiet Page 1 hover micro optical tint shimmer (NO full-screen image!)
  private curHoverAsync = 0;
  private targetHoverAsync = 0;
  private curHoverX = 0;
  private targetHoverX = 0;

  private curMouseX = 0.5;
  private curMouseY = 0.5;
  private targetMouseX = 0.5;
  private targetMouseY = 0.5;

  private cleanupFns: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, startHidden = false) {
    this.canvas = canvas;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.curReveal = startHidden && !this.reducedMotion ? 0 : 1;
    this.targetReveal = this.curReveal;

    // Default to picking one of the 4 scenes at random (never repeating twice in a row via sessionStorage),
    // unless an explicit `?scene=...` URL param overrides it for deterministic inspection.
    const params = new URLSearchParams(window.location.search);
    const sceneParam = (params.get('scene') || '').toLowerCase();
    if (sceneParam === '1' || sceneParam === 'egg') {
      this.activeScene = 'egg';
      writeLastScene('egg');
    } else if (sceneParam === '2' || sceneParam === 'eclipse') {
      this.activeScene = 'eclipse';
      writeLastScene('eclipse');
    } else if (sceneParam === '3' || sceneParam === 'aurora') {
      this.activeScene = 'aurora';
      writeLastScene('aurora');
    } else if (sceneParam === '4' || sceneParam === 'prism') {
      this.activeScene = 'prism';
      writeLastScene('prism');
    } else {
      this.activeScene = pickRandomScene(readLastScene());
    }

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
    writeLastScene(scene);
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

  public randomizeScene(): OpticalSceneId {
    const next = pickRandomScene(this.activeScene);
    this.setScene(next, false);
    return next;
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
    this.targetHoverAsync = mode === 'async' ? 1 : 0;
    this.targetHoverX = mode === 'x' ? 1 : 0;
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

    // Compile dedicated 3D Keplerian Helical Micro-Starfield program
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
    this.texEclipseLut = this.createEclipseLutTex(gl);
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

  private bindEvents(): void {
    const onResize = () => this.resize();
    const onPointerMove = (ev: PointerEvent) => {
      const { left, top, width, height } = this.canvasRect;
      this.targetMouseX = (ev.clientX - left) / width;
      this.targetMouseY = (ev.clientY - top) / height;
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

      if (this.prevScene && this.sceneBlend < 1) {
        this.sceneBlend = Math.min(1, this.sceneBlend + dt / 0.34);
        if (this.sceneBlend >= 1) {
          this.prevScene = null;
        }
      }

      if (this.frozenTime !== null) {
        this.simTime = this.frozenTime;
      } else if (!this.reducedMotion) {
        // Real-time 1.0x astronomical clock (gently calmed when reading a detail card)
        const speed = 1.0 * (1 - this.curQuiet * 0.45);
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

    if (u.uEclipseLut && this.texEclipseLut) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texEclipseLut);
      gl.uniform1i(u.uEclipseLut, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawHelixStars(): void {
    const gl = this.gl;
    const sb = this.starBundle;
    if (!gl || !sb) return;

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
