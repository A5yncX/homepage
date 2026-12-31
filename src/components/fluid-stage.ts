/**
 * ASYNCX Full-Viewport WebGL2 Optical Convergence + Tight Zero-Halo Beam Particle Controller (v3)
 *
 * Features:
 *  - 3 Authentic Restrained Chromatic Optical Dark-Field Scenes (Egg & cold TRON palette removed):
 *      1. `eclipse` · 暗星日蚀 (Planetary Limb)
 *      2. `aurora`  · 极光夜丘 (Night Ridges — NO hero star)
 *      3. `prism`   · 棱镜丝绸 (Silk Light Bands — NO hero star)
 *  - Random starting scene (non-repeating via `sessionStorage`) + random chromatic color seed
 *    (`uHueSpin`, `uWarmTint`, `uSatBoost`) on every load and on `randomizeSceneAndColor()`.
 *  - Tightly confined, smaller (`0.65–1.35px` radius), ZERO-halo, calm astronomical Page-2 beam
 *    micro-particles (`260` pinpoints within a `6px–26px` tight sheath, concentrated near beam ends).
 *  - Real-time beam-to-timeline lock (`uSpineX`, `uAxisPivot`) tracking Thread spine shift (detail card!)
 *    and Tape `#axis` at `0.000px`, plus continuous reversible Tape -> Page 1 reverse-unfold (`setTapeUnfold`).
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
  type OpticalSceneId,
} from './optical-shaders.ts';

export type { OpticalSceneId };

export interface OpticalColorSeed {
  hueSpin: number;
  warmTint: number;
  satBoost: number;
}

const MAX_DPR = 1.5;
const PARTICLE_COUNT = 260;
export const SCENE_ORDER: readonly OpticalSceneId[] = ['eclipse', 'aurora', 'prism'] as const;
const LAST_SCENE_STORAGE_KEY = 'ax_last_optical_scene_v3';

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
    // Ignore restricted storage contexts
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
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? 'eclipse';
  writeLastScene(chosen);
  return chosen;
}

function generateColorSeed(prevHue?: number): OpticalColorSeed {
  let hueSpin = (Math.random() * 2 - 1) * 0.55;
  if (typeof prevHue === 'number' && Math.abs(hueSpin - prevHue) < 0.18) {
    hueSpin = prevHue >= 0 ? -0.24 - Math.random() * 0.30 : 0.24 + Math.random() * 0.30;
  }
  const warmTint = (Math.random() * 2 - 1) * 0.08;
  const satBoost = 0.90 + Math.random() * 0.22;
  return {
    hueSpin: Number(hueSpin.toFixed(4)),
    warmTint: Number(warmTint.toFixed(4)),
    satBoost: Number(satBoost.toFixed(4)),
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(0.0001, e1 - e0));
  return t * t * (3 - 2 * t);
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

/**
 * Builds 260 tightly-confined, smaller, ZERO-halo, calm astronomical micro-particles:
 *  - ~68% concentrated softly near the head & tail ends of the 1px beam (`|axisPos| ∈ [0.42, 0.96]`)
 *  - ~32% whispering tightly along the central shaft (`radiusCssPx ∈ [2.0, 11.5]`)
 *  - Strict spatial confinement: `radiusCssPx ∈ [2.0, 24.0]` CSS px (`6px–26px` tight sheath, zero scatter!)
 *  - Smaller crisp pinpoints: `sizeRadiusPx ∈ [0.65, 1.35]` CSS px
 *  - Calm speed: ~25%–35% of v2.1 (`0.06–0.38 rad/s` orbital, `±0.008–0.018` axial drift)
 */
function buildTightBeamParticleData(count: number): Float32Array {
  const rand = mulberry32(202612319);
  // 8 floats per particle: [phase, axisPos, radiusCssPx, calmKeplerOmega, sizeRadiusPx, tint, twinklePhase, axialDrift]
  const data = new Float32Array(count * 8);

  for (let i = 0; i < count; i++) {
    const off = i * 8;
    const strand = i % 3;
    const isEndCluster = i < Math.floor(count * 0.68);

    const basePhase = (strand * Math.PI * 2) / 3 + (rand() - 0.5) * 0.85;

    let axisPos: number;
    let radiusCssPx: number;
    if (isEndCluster) {
      // Soft head/tail concentration near top & bottom of vertical beam (left & right of horizontal Tape beam)
      const sign = i % 2 === 0 ? 1 : -1;
      axisPos = sign * (0.40 + Math.pow(rand(), 0.72) * 0.56);
      radiusCssPx = 2.5 + Math.pow(rand(), 1.85) * 21.5; // strictly <= 24px
    } else {
      // Ultra-tight shaft sheath immediately along the 1px spine
      axisPos = (rand() * 2 - 1) * 0.52;
      radiusCssPx = 2.0 + Math.pow(rand(), 1.95) * 9.5; // strictly <= 11.5px
    }

    // Calm Keplerian differential angular speed (~28% of v2.1): inner orbits gently faster than outer
    const dir = strand === 1 ? -1 : 1;
    const normR = Math.max(0.18, radiusCssPx / 24.0);
    const rawKepler = 0.095 / Math.pow(normR, 1.15);
    const orbitSpeed = dir * Math.max(0.06, Math.min(0.38, rawKepler)) * (0.85 + rand() * 0.30);

    // Smaller crisp pinpoint radius: 0.65px–1.35px (ZERO halo in fragment shader!)
    const sizeRadiusPx = 0.65 + Math.pow(rand(), 1.6) * 0.70;
    const tint = rand();
    const twinklePhase = rand() * Math.PI * 2;
    const axialDrift = (rand() > 0.35 ? -1 : 1) * (0.008 + rand() * 0.010);

    data[off + 0] = basePhase;
    data[off + 1] = axisPos;
    data[off + 2] = radiusCssPx;
    data[off + 3] = orbitSpeed;
    data[off + 4] = sizeRadiusPx;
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
  'uScrollStyle',
  'uBeamCompress',
  'uHeroAperture',
  'uBeamEnergy',
  'uBeamHalfLength',
  'uBeamTraceAlpha',
  'uSpineX',
  'uQuiet',
  'uTapeFade',
  'uBeamAngle',
  'uMorphPulse',
  'uAxisPivot',
  'uHueSpin',
  'uWarmTint',
  'uSatBoost',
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
  'uScrollStyle',
  'uBeamCompress',
  'uBeamEnergy',
  'uBeamHalfLength',
  'uSpineX',
  'uQuiet',
  'uBeamAngle',
  'uMorphPulse',
  'uAxisPivot',
  'uHueSpin',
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

  // Active optical scene & smooth crossfade state (3 authentic scenes only)
  private activeScene: OpticalSceneId = 'eclipse';
  private prevScene: OpticalSceneId | null = null;
  private sceneBlend = 1;

  // Randomized chromatic color seed state
  private curHueSpin = 0;
  private targetHueSpin = 0;
  private curWarmTint = 0;
  private targetWarmTint = 0;
  private curSatBoost = 1;
  private targetSatBoost = 1;

  // Animated Dual-Path Scroll State (0 = Thread Lateral Squeeze, 1 = Tape 2-Phase Aperture)
  private frozenTime: number | null = null;
  private simTime = 1.2;
  private lastNow = performance.now();
  private curReveal = 0;
  private targetReveal = 1;
  private curScrollStyle = 0;
  private curBeamCompress = 0;
  private curScrollProgress = 0;
  private curHeroAperture = 1;
  private curBeamEnergy = 0;
  private curBeamHalfLength = 1;
  private curBeamTraceAlpha = 0;
  private curSpineX = 0.5;
  private curQuiet = 0;
  private targetQuiet = 0;
  private curTapeFade = 0;
  private targetTapeFade = 0;

  // Unified World-Space Rotation & Real-Time Axis Lock state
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

    // Pick 1 of the 3 scenes randomly (non-repeating via sessionStorage) + fresh chromatic color seed
    const params = new URLSearchParams(window.location.search);
    const sceneParam = (params.get('scene') || '').toLowerCase();
    if (sceneParam === '1' || sceneParam === 'eclipse') {
      this.activeScene = 'eclipse';
      writeLastScene('eclipse');
    } else if (sceneParam === '2' || sceneParam === 'aurora') {
      this.activeScene = 'aurora';
      writeLastScene('aurora');
    } else if (sceneParam === '3' || sceneParam === 'prism') {
      this.activeScene = 'prism';
      writeLastScene('prism');
    } else {
      this.activeScene = pickRandomScene(readLastScene());
    }

    const initialSeed = generateColorSeed();
    const hueParam = params.get('hue');
    if (hueParam !== null && Number.isFinite(parseFloat(hueParam))) {
      initialSeed.hueSpin = Math.max(-0.55, Math.min(0.55, parseFloat(hueParam)));
    }
    this.curHueSpin = this.targetHueSpin = initialSeed.hueSpin;
    this.curWarmTint = this.targetWarmTint = initialSeed.warmTint;
    this.curSatBoost = this.targetSatBoost = initialSeed.satBoost;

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
    return this.gl !== null && this.scenePrograms.size === 3 && this.starBundle !== null;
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

  public randomizeSceneAndColor(): { scene: OpticalSceneId; seed: OpticalColorSeed } {
    const nextScene = pickRandomScene(this.activeScene);
    const seed = generateColorSeed(this.targetHueSpin);
    this.targetHueSpin = seed.hueSpin;
    this.targetWarmTint = seed.warmTint;
    this.targetSatBoost = seed.satBoost;
    if (this.reducedMotion || this.frozenTime !== null) {
      this.curHueSpin = seed.hueSpin;
      this.curWarmTint = seed.warmTint;
      this.curSatBoost = seed.satBoost;
    }
    this.setScene(nextScene, false);
    return { scene: nextScene, seed };
  }

  public getScene(): OpticalSceneId {
    return this.activeScene;
  }

  public getColorSeed(): OpticalColorSeed {
    return {
      hueSpin: Number(this.curHueSpin.toFixed(4)),
      warmTint: Number(this.curWarmTint.toFixed(4)),
      satBoost: Number(this.curSatBoost.toFixed(4)),
    };
  }

  public setFrozenTime(t: number | null): void {
    this.frozenTime = t;
    if (t !== null) {
      this.simTime = t;
      this.renderFrame();
    }
  }

  public setReveal(value: number): void {
    this.targetReveal = clamp01(value);
    if (this.reducedMotion || this.frozenTime !== null) {
      this.curReveal = this.targetReveal;
      if (this.frozenTime !== null) this.renderFrame();
    }
  }

  public setHoverMode(mode: '' | 'async' | 'x'): void {
    this.targetHoverAsync = mode === 'async' ? 1 : 0;
    this.targetHoverX = mode === 'x' ? 1 : 0;
  }

  /**
   * 2-Phase Cinematic Aperture Choreography for vertical scroll (`progress ∈ [0..1]`):
   *  - Phase 1 (`progress: 1.0 -> 0.54`): Horizontal Tape beam (strictly 90deg!) or Vertical Thread beam (strictly 0deg!)
   *    symmetrically contracts inward from both edges (`uBeamHalfLength: 1 -> 0`) while tight micro-particles draw
   *    inward and fade to 0 by `0.54`. NEVER rotates diagonally across Page 1!
   *  - Phase 2 (`progress: 0.54 -> 0.0`): Clean dark-field aperture blooms radially outward from center into full
   *    upright Page-1 optical dark field (`uHeroAperture: 0 -> 1`).
   */
  public setScrollAperture(
    progressRaw: number,
    mode: 'thread' | 'tape',
    spineXNorm?: number,
    axisPivotXNorm?: number,
    axisPivotYNorm?: number
  ): void {
    const p = clamp01(progressRaw);
    this.curScrollProgress = p;

    if (typeof spineXNorm === 'number' && Number.isFinite(spineXNorm)) {
      this.curSpineX = Math.max(0.02, Math.min(0.98, spineXNorm));
    }
    if (typeof axisPivotXNorm === 'number' && Number.isFinite(axisPivotXNorm)) {
      this.curPivotX = Math.max(0.05, Math.min(0.95, axisPivotXNorm));
    }
    if (typeof axisPivotYNorm === 'number' && Number.isFinite(axisPivotYNorm)) {
      this.curPivotY = Math.max(0.08, Math.min(0.92, axisPivotYNorm));
    }

    // Lock beam angle strictly to Page 2 mode (0deg Thread or 90deg Tape — NEVER diagonal on vertical scroll!)
    this.curBeamAngle = mode === 'tape' ? Math.PI * 0.5 : 0;
    this.curTapeFade = mode === 'tape' ? 1 : 0;
    this.targetTapeFade = this.curTapeFade;
    this.curMorphPulse = 0;
    this.curBeamCompress = p;

    if (mode === 'thread') {
      // PATH A: Signature P1 <-> Thread Lateral Optical-Field-to-1px-Line Squeeze (NEVER fades to black at 50%!)
      this.curScrollStyle = 0;
      this.curBeamHalfLength = 1;
      this.curBeamEnergy = smoothstep(0.24, 0.88, p);
      this.curBeamTraceAlpha = 0;
      this.curHeroAperture = 1 - smoothstep(0.0, 0.85, p);
    } else {
      // PATH B: P1 <-> Tape 2-Phase Cinematic Horizontal Aperture (ZERO diagonal slash, ZERO peeking bottom cards!)
      this.curScrollStyle = 1;
      const halfLen = smoothstep(0.54, 0.96, p);
      const beamEnergy = smoothstep(0.54, 0.88, p);
      const traceAlpha = Math.sin(Math.PI * halfLen) * 0.85;
      const heroAperture = 1 - smoothstep(0.02, 0.54, p);

      this.curBeamHalfLength = halfLen;
      this.curBeamEnergy = beamEnergy;
      this.curBeamTraceAlpha = traceAlpha;
      this.curHeroAperture = heroAperture;
    }

    if (this.frozenTime !== null) {
      this.renderFrame();
    }
  }

  public setBeamCompression(progress: number, spineXNorm?: number): void {
    this.setScrollAperture(progress, this.curTapeFade > 0.5 ? 'tape' : 'thread', spineXNorm);
  }

  public setSpineX(spineXNorm: number): void {
    if (Number.isFinite(spineXNorm)) {
      this.curSpineX = Math.max(0.02, Math.min(0.98, spineXNorm));
    }
  }

  public getSpineX(): number {
    return this.curSpineX;
  }

  public setAxisPivot(pivotXNorm: number, pivotYNorm: number): void {
    if (Number.isFinite(pivotXNorm)) {
      this.curPivotX = Math.max(0.05, Math.min(0.95, pivotXNorm));
    }
    if (Number.isFinite(pivotYNorm)) {
      this.curPivotY = Math.max(0.08, Math.min(0.92, pivotYNorm));
    }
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
   * Used STRICTLY for in-page Thread <-> Tape 90deg switching on Page 2!
   */
  public setWorldRotation(
    angleRad: number,
    morphPulse: number,
    pivotXNorm = 0.5,
    pivotYNorm = 0.5
  ): void {
    this.curBeamAngle = Math.max(0, Math.min(Math.PI * 0.5, angleRad));
    this.curMorphPulse = clamp01(morphPulse);
    this.curPivotX = Math.max(0.05, Math.min(0.95, pivotXNorm));
    this.curPivotY = Math.max(0.08, Math.min(0.92, pivotYNorm));
    const rotFrac = this.curBeamAngle / (Math.PI * 0.5);
    this.curTapeFade = rotFrac;
    this.targetTapeFade = rotFrac > 0.5 ? 1 : 0;
    this.curScrollStyle = 0;
    this.curBeamCompress = 1;
    this.curHeroAperture = 0;
    this.curBeamEnergy = 1;
    this.curBeamHalfLength = 1;
    this.curBeamTraceAlpha = 0;
  }

  public getDebugState(): Record<string, number | boolean | string | string[]> {
    return {
      webgl: this.isWebGLActive(),
      programsCompiled: this.scenePrograms.size + (this.starBundle ? 1 : 0),
      shaderErrors: [...this.shaderErrors],
      scenesAvailable: [...SCENE_ORDER],
      scene: this.activeScene,
      hueSpin: Number(this.curHueSpin.toFixed(4)),
      warmTint: Number(this.curWarmTint.toFixed(4)),
      satBoost: Number(this.curSatBoost.toFixed(4)),
      helixStarCount: this.starBundle ? PARTICLE_COUNT : 0,
      paused: this.paused,
      frameCount: this.frameCount,
      dpr: Number(this.curDpr.toFixed(2)),
      simTime: Number(this.simTime.toFixed(3)),
      reveal: Number(this.curReveal.toFixed(3)),
      scrollProgress: Number(this.curScrollProgress.toFixed(3)),
      scrollStyle: this.curScrollStyle === 0 ? 'thread-squeeze' : 'tape-aperture',
      heroAperture: Number(this.curHeroAperture.toFixed(3)),
      beamEnergy: Number(this.curBeamEnergy.toFixed(3)),
      beamHalfLength: Number(this.curBeamHalfLength.toFixed(3)),
      beamCompress: Number(this.curBeamCompress.toFixed(3)),
      tapeFade: Number(this.curTapeFade.toFixed(3)),
      spineX: Number(this.curSpineX.toFixed(4)),
      axisPivotX: Number(this.curPivotX.toFixed(4)),
      axisPivotY: Number(this.curPivotY.toFixed(4)),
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

    // Compile dedicated Tight Zero-Halo Beam Particle program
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
          gl.bufferData(gl.ARRAY_BUFFER, buildTightBeamParticleData(PARTICLE_COUNT), gl.STATIC_DRAW);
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

      this.curReveal += (this.targetReveal - this.curReveal) * kSlow;
      this.curQuiet += (this.targetQuiet - this.curQuiet) * kSlow;
      this.curHueSpin += (this.targetHueSpin - this.curHueSpin) * kSlow;
      this.curWarmTint += (this.targetWarmTint - this.curWarmTint) * kSlow;
      this.curSatBoost += (this.targetSatBoost - this.curSatBoost) * kSlow;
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
    gl.uniform1f(u.uScrollStyle, this.curScrollStyle);
    gl.uniform1f(u.uBeamCompress, this.curBeamCompress);
    gl.uniform1f(u.uHeroAperture, this.curHeroAperture);
    gl.uniform1f(u.uBeamEnergy, this.curBeamEnergy);
    gl.uniform1f(u.uBeamHalfLength, this.curBeamHalfLength);
    gl.uniform1f(u.uBeamTraceAlpha, this.curBeamTraceAlpha);
    gl.uniform1f(u.uSpineX, this.curSpineX);
    gl.uniform1f(u.uQuiet, this.curQuiet);
    gl.uniform1f(u.uTapeFade, this.curTapeFade);
    gl.uniform1f(u.uBeamAngle, this.curBeamAngle);
    gl.uniform1f(u.uMorphPulse, this.curMorphPulse);
    gl.uniform2f(u.uAxisPivot, this.curPivotX, this.curPivotY);
    gl.uniform1f(u.uHueSpin, this.curHueSpin);
    gl.uniform1f(u.uWarmTint, this.curWarmTint);
    gl.uniform1f(u.uSatBoost, this.curSatBoost);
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

  private drawTightBeamParticles(): void {
    const gl = this.gl;
    const sb = this.starBundle;
    if (!gl || !sb) return;

    const particleDrive =
      this.curScrollStyle < 0.5
        ? Math.max(this.curBeamCompress, this.curMorphPulse, this.curBeamEnergy)
        : Math.max(this.curBeamEnergy, this.curMorphPulse);
    if (particleDrive < (this.curScrollStyle < 0.5 ? 0.28 : 0.015)) return;

    const { program, vao, uniforms: u } = sb;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.uniform2f(u.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uDpr, this.curDpr);
    gl.uniform1f(u.uTime, this.simTime);
    gl.uniform1f(u.uReveal, this.curReveal);
    gl.uniform1f(u.uScrollStyle, this.curScrollStyle);
    gl.uniform1f(u.uBeamCompress, this.curBeamCompress);
    gl.uniform1f(u.uBeamEnergy, this.curBeamEnergy);
    gl.uniform1f(u.uBeamHalfLength, this.curBeamHalfLength);
    gl.uniform1f(u.uSpineX, this.curSpineX);
    gl.uniform1f(u.uQuiet, this.curQuiet);
    gl.uniform1f(u.uBeamAngle, this.curBeamAngle);
    gl.uniform1f(u.uMorphPulse, this.curMorphPulse);
    gl.uniform2f(u.uAxisPivot, this.curPivotX, this.curPivotY);
    gl.uniform1f(u.uHueSpin, this.curHueSpin);

    gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);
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

    this.drawTightBeamParticles();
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
