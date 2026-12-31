/**
 * ASYNCX WebGL2 GLSL Optical Convergence Shaders + 3D Helical Micro-Starfield (v2.1)
 *
 * Faithfully ports all 4 optical dark-field artworks from the owner's reference source
 * into native 60fps WebGL2 ES 3.00 fragment shaders (zero css-doodle CPU overhead) with
 * unmistakably visible, poised astronomical Keplerian motion (`omega ~ r^(-1.5)`):
 *   1. `egg`     — 光卵色散 (Chromatic Halo: Fourier harmonic rim precession + Keplerian curved dust orbits)
 *   2. `eclipse` — 暗星日蚀 (Planetary Limb: orbital breathing + flowing limb dispersion + celestial arc stars)
 *   3. `aurora`  — 极光夜丘 (Night Ridges: multi-phase undulating aurora crests + drifting mist + zenith arc stars)
 *   4. `prism`   — 棱镜丝绸 (Silk Light Bands: gentle silk rotation/caustic shear + inclined celestial stardust)
 *
 * Plus:
 *   - Built-in smooth 2-grade tone convergence (`uPaletteMix`: 0 = 原版克制虹晕, 1 = 收束冰蓝暗夜)
 *   - Whisper-quiet Page 1 hover micro optical tint shimmer (cool blue for Async / warm amber for X) —
 *     ZERO distracting full-screen hover background images!
 *   - Unified 90-degree world rotation (`uBeamAngle`: 0 -> PI/2) locking optical field, 1px optical spine, and
 *     the 540-star 3D Keplerian helical micro-starfield in exact 1:1 lockstep.
 */

import { PRISM_SPLAT_GLSL } from './eclipse-data.ts';

export type OpticalSceneId = 'egg' | 'eclipse' | 'aurora' | 'prism';
export type OpticalPaletteId = 'reference' | 'tron';

export const FULLSCREEN_VERT_SRC = `#version 300 es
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

const COMMON_FRAG_HEADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uReveal;
uniform float uBeamCompress; // 0.0 = full Page 1 optical artwork, 1.0 = compressed into 1px optical spine
uniform float uSpineX;       // normalized [0..1] viewport X of vertical Thread spine
uniform float uQuiet;        // 0.0 = alive, 1.0 = calm reading stillness
uniform float uTapeFade;     // 0.0 = Thread/Hero, 1.0 = Tape horizontal world

// Unified 90-degree master rotation angle (shared with 1px beam, DOM cards, and 3D helical starfield!)
uniform float uBeamAngle;    // radians: 0.0 (vertical Thread) -> PI/2 (horizontal Tape CW)
uniform float uMorphPulse;   // sin(PI * pGeo) rotational momentum & optical hairline blend
uniform vec2 uAxisPivot;     // normalized [0..1, 0..1] world rotation pivot

uniform float uPaletteMix;   // 0.0 = Reference Chromatic (原版克制虹晕), 1.0 = TRON Cold Converged (收束冰蓝暗夜)
uniform float uSceneAlpha;   // 0..1 for seamless scene crossfade

uniform vec2 uMouse;         // normalized [0..1] pointer position
uniform float uHoverAsync;   // 0..1 whisper cool-blue star shimmer lift on Async hover
uniform float uHoverX;       // 0..1 whisper warm-amber star shimmer lift on X hover

uniform sampler2D uEclipseLut;

const float TWO_PI = 6.28318530718;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float randCell(vec2 cell, float ch) {
  return hash21(cell + vec2(ch * 19.37, ch * 47.13));
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 spinCol(vec3 c, float a) {
  float ca = cos(a);
  float sa = sin(a);
  return c * ca
       + vec3(0.57735027) * dot(c, vec3(0.57735027)) * (1.0 - ca)
       + vec3(c.z - c.y, c.x - c.z, c.y - c.x) * (0.57735027 * sa);
}

float lamp(float dx, float dy, float sx, float sy, float w) {
  float cw = cos(w);
  float sw = sin(w);
  float rx = (dx * cw + dy * sw) / sx;
  float ry = (dy * cw - dx * sw) / sy;
  return exp(-(rx * rx + ry * ry));
}

float splat(float dx, float dy, float sx, float sy, float w) {
  float cw = cos(w);
  float sw = sin(w);
  float rx = (dx * cw + dy * sw) / sx;
  float ry = (dy * cw - dx * sw) / sy;
  return exp(-(rx * rx + ry * ry));
}

/**
 * Seam-free polar Keplerian orbital cell evaluator (omega = kSpeed / r^1.5).
 * Inner orbital shells revolve visibly faster than outer shells while every star/dust
 * pinpoint remains a razor-sharp Euclidean circle (zero tangential arc distortion).
 */
void evalKeplerOrbitCell(
  vec2 pos,
  vec2 center,
  float dr,
  float kSpeed,
  float t,
  float layerOff,
  out vec2 cellId,
  out vec2 starPos,
  out float sdist
) {
  vec2 rel = pos - center;
  float r = length(rel);
  float rIdx = floor(r / dr);
  float rShell = (rIdx + 0.5) * dr;
  float nBins = max(12.0, floor(TWO_PI * max(rShell, dr) / dr));
  float dAng = TWO_PI / nBins;

  float omega = kSpeed / pow(max(rShell, 0.24), 1.5);
  float phase = mod(t * omega, TWO_PI);
  float ang = atan(rel.y, rel.x);
  float rotAng = mod(ang - phase + TWO_PI, TWO_PI);
  float aIdx = floor(rotAng / dAng);

  cellId = vec2(rIdx, aIdx) + layerOff;
  float ra = randCell(cellId, 1.0);
  float rb = randCell(cellId, 2.0);

  float starR = (rIdx + 0.22 + 0.56 * ra) * dr;
  float starAngLocal = (aIdx + 0.22 + 0.56 * rb) * dAng;
  float starAngWorld = starAngLocal + phase;
  starPos = center + vec2(cos(starAngWorld), sin(starAngWorld)) * starR;
  sdist = length(pos - starPos);
}

/**
 * Applies the 2-mode dark-field tone convergence:
 *  - uPaletteMix = 0.0: Reference Chromatic (原版克制虹晕) anchored onto deep obsidian #06080E
 *  - uPaletteMix = 1.0: TRON Cold Converged (收束冰蓝暗夜) #04060A + #37D0FF + restrained #FF8A2A
 */
vec3 applyToneConvergence(vec3 rawCol, float shadowFloor, float shadowKnee) {
  vec3 c = clamp(rawCol, 0.0, 1.0);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));

  vec3 refVoid = vec3(0.0235, 0.0314, 0.0549); // #06080E
  float darkPull = 1.0 - smoothstep(shadowFloor, shadowKnee, lum);
  vec3 refCol = mix(c, mix(refVoid, c * 0.42, 0.35), darkPull * 0.78);

  vec3 tVoid   = vec3(0.0157, 0.0235, 0.0392); // #04060A
  vec3 tCobalt = vec3(0.0353, 0.1137, 0.2039); // #091D34
  vec3 tCyan   = vec3(0.2157, 0.8157, 1.0000); // #37D0FF
  vec3 tIce    = vec3(0.8200, 0.9450, 1.0000); // #D1F1FF
  vec3 tAmber  = vec3(1.0000, 0.5412, 0.1647); // #FF8A2A
  vec3 tWarmHi = vec3(1.0000, 0.8900, 0.7600);

  float maxCh = max(c.r, max(c.g, c.b));
  float minCh = min(c.r, min(c.g, c.b));
  float chroma = maxCh - minCh;
  float warmth = clamp((c.r - c.b) * 1.65 + (c.r - c.g) * 0.45, 0.0, 1.0);
  float adjLum = clamp((lum - shadowFloor * 0.55) / max(0.20, 1.0 - shadowFloor * 0.55), 0.0, 1.0);

  vec3 tronCol = mix(tVoid, tCobalt, smoothstep(0.02, 0.36, adjLum));
  tronCol = mix(tronCol, tCyan, smoothstep(0.24, 0.76, adjLum) * (0.68 + 0.32 * smoothstep(0.04, 0.30, chroma)));
  tronCol = mix(tronCol, tIce, smoothstep(0.70, 0.98, adjLum) * 0.88);

  float amberMask = warmth * smoothstep(0.06, 0.34, chroma) * smoothstep(0.14, 0.65, adjLum) * (1.0 - smoothstep(0.86, 0.99, adjLum));
  tronCol = mix(tronCol, mix(tAmber, tWarmHi, smoothstep(0.45, 0.90, adjLum)), clamp(amberMask * 0.62, 0.0, 0.62));
  float starCore = smoothstep(0.86, 0.99, minCh);
  tronCol = mix(tronCol, vec3(0.97, 0.985, 1.0), starCore * 0.85);

  return mix(refCol, tronCol, uPaletteMix);
}

/**
 * Shared Page 1 -> Page 2 optical beam convergence, 90-degree rotating SDF 1px optical axis,
 * and whisper-quiet Page 1 micro optical tint shimmer on [Async] / [X] hover (zero background image!).
 */
vec3 compositeOpticalStage(
  vec3 opticalCol,
  vec3 beamTint,
  vec2 uv,
  float viewAspect,
  vec2 rotIso,
  float rotBlend,
  float c,
  float effectiveCompress
) {
  vec3 darkFloor = mix(vec3(0.020, 0.026, 0.044), vec3(0.0157, 0.0235, 0.0392), uPaletteMix);

  float axisDistIso = abs(rotIso.x);
  float axisDistNorm = axisDistIso / max(0.001, viewAspect);
  float axisDistPx = axisDistIso * uResolution.y;

  // Smooth optical ribbon compression around the rotating axis as Page 1 scrolls -> Page 2 Thread/Tape
  float ribbonHalfW = mix(1.65, 0.026 + uMorphPulse * 0.12, pow(effectiveCompress, 0.52));
  float ribbonEnv = exp(-pow(axisDistNorm / max(ribbonHalfW, 0.0008), 1.85));

  float beamTopFeather = mix(1.0, smoothstep(0.0, 0.10, uv.y), smoothstep(0.35, 0.85, c) * (1.0 - rotBlend));
  float fieldMask = mix(1.0, ribbonEnv * beamTopFeather, smoothstep(0.02, 0.24, effectiveCompress));

  // Page 2 reading legibility attenuation: artwork dims cleanly into deep obsidian around the 1px beam
  float page2Dim = mix(1.0, 0.24, smoothstep(0.28, 0.95, effectiveCompress));
  float modeEnergy = mix(1.0, 0.52, uTapeFade * (1.0 - uMorphPulse));
  float energyDamp = mix(1.0, 0.42, uQuiet) * page2Dim * modeEnergy;
  float heroFullMask = mix(fieldMask * energyDamp, 1.0, (1.0 - smoothstep(0.0, 0.22, effectiveCompress)));

  vec3 col = mix(darkFloor, opticalCol, clamp(heroFullMask * uReveal, 0.0, 1.0));

  // Whisper-quiet optical shimmer on Page 1 [Async] / [X] hover (cool ice-blue vs warm amber star sheen)
  float heroVisibility = (1.0 - smoothstep(0.18, 0.65, c)) * (1.0 - rotBlend) * uReveal;
  if ((uHoverAsync > 0.002 || uHoverX > 0.002) && heroVisibility > 0.002) {
    float centerRad = length(rotIso);
    float centerEnv = exp(-pow(centerRad / 0.52, 2.0));
    float shimmer = 0.86 + 0.14 * sin(uTime * 2.2 - centerRad * 9.0);
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float highlightGate = 0.35 + 0.65 * smoothstep(0.12, 0.65, lum);
    // Async hover -> subtle cool-blue optical tint shift
    col += vec3(0.075, 0.215, 0.335) * (uHoverAsync * heroVisibility * centerEnv * highlightGate * shimmer * 0.26);
    // X hover -> subtle warm-amber optical tint shift
    col += vec3(0.310, 0.175, 0.065) * (uHoverX * heroVisibility * centerEnv * highlightGate * shimmer * 0.26);
  }

  // Subtle scene-tinted optical filament converging into the 1px spine during Page 1 -> Page 2 scroll
  float scrollCoreW = mix(0.075, 0.00075, smoothstep(0.16, 0.96, c));
  float scrollCore = exp(-pow(axisDistNorm / max(scrollCoreW, 0.0005), 2.0)) * smoothstep(0.12, 0.78, c);
  float beamFlow = 0.78 + 0.22 * sin(rotIso.y * 8.5 - uTime * 1.65);
  float scrollMidPeak = sin(clamp(c, 0.0, 1.0) * 3.14159265);
  float scrollStrength = scrollCore * beamFlow * beamTopFeather * uReveal * (1.0 - rotBlend) * mix(1.0, 0.45, uQuiet);

  vec3 ruleOuter = vec3(0.1725, 0.2980, 0.4000); // EXACT #2C4C66 (--ax-rule-outer)
  vec3 calmCyan  = mix(beamTint, vec3(0.245, 0.585, 0.735), 0.55 + 0.45 * uPaletteMix);
  col += mix(ruleOuter, calmCyan, 0.52 * scrollMidPeak) * scrollStrength * (0.28 + 0.40 * scrollMidPeak);
  col += beamTint * ribbonEnv * (0.09 + 0.14 * scrollMidPeak) * smoothstep(0.15, 0.85, effectiveCompress) * uReveal * mix(1.0, 0.35, uQuiet);

  // Unified SDF 1px rotating optical axis (active during 90-deg morph -> 0 color shift into DOM spine/#axis!)
  float pxW = max(1.0, uDpr);
  float sdfAxis = smoothstep(pxW * 1.08, pxW * 0.15, axisDistPx);
  float axisExtent = mix(0.42, 0.54 * viewAspect, rotBlend);
  float endFade = 1.0 - smoothstep(axisExtent * 0.84, axisExtent, abs(rotIso.y));
  float morphAxisAlpha = sdfAxis * endFade * smoothstep(0.0, 0.06, uMorphPulse);

  vec3 morphAxisCol = mix(ruleOuter, calmCyan, uMorphPulse * 0.32);
  col = mix(col, morphAxisCol, clamp(morphAxisAlpha, 0.0, 1.0));
  col += calmCyan * 0.28 * exp(-axisDistPx / max(10.0, 16.0 * pxW)) * endFade * uMorphPulse * 0.22;

  return col;
}
`;

function wrapSceneFrag(sceneFnGlsl: string, beamTintGlsl: string, shadowFloor: string, shadowKnee: string): string {
  return `${COMMON_FRAG_HEADER}
${sceneFnGlsl}

void main() {
  float screenU = gl_FragCoord.x / max(1.0, uResolution.x);
  float screenV = 1.0 - (gl_FragCoord.y / max(1.0, uResolution.y));
  vec2 uv = vec2(screenU, screenV);
  float viewAspect = uResolution.x / max(1.0, uResolution.y);

  float c = clamp(uBeamCompress, 0.0, 1.0);
  float rotBlend = clamp(uBeamAngle / 1.5707963, 0.0, 1.0);
  // Keep Page 1 Hero dead-center (0.5) on mobile & desktop, gliding smoothly onto uSpineX as Page 2 arrives!
  float spineAnchorX = mix(0.5, uSpineX, smoothstep(0.06, 0.72, c));
  vec2 activePivot = vec2(
    mix(spineAnchorX, uAxisPivot.x, smoothstep(0.0, 0.15, rotBlend + uMorphPulse)),
    uAxisPivot.y
  );

  // Isotropic pixel-aspect vector around activePivot (Y points down), rotated CLOCKWISE by +uBeamAngle
  vec2 deltaIso = vec2((uv.x - activePivot.x) * viewAspect, uv.y - activePivot.y);
  float ca = cos(uBeamAngle);
  float sa = sin(uBeamAngle);
  mat2 invRot = mat2(ca, -sa, sa, ca);
  vec2 rotIso = invRot * deltaIso;

  float effectiveCompress = max(c, max(uMorphPulse * 0.88, uTapeFade * 0.96));

  // Isotropic height-safe optical framing: matches 1:2 portrait cleanly & gives cinematic widescreen framing on 1440x900
  float frameScale = max(1.0 / max(0.38, viewAspect), 1.32);
  float pinch = mix(1.0, 2.25, effectiveCompress * effectiveCompress);
  vec2 mPar = invRot * ((uMouse - 0.5) * vec2(viewAspect, 1.0)) * 0.016 * (1.0 - c);
  vec2 sceneCoord = vec2(rotIso.x * pinch, rotIso.y) * frameScale + mPar;

  vec3 rawScene = evalOpticalScene(sceneCoord, uv, viewAspect, uTime);
  vec3 graded = applyToneConvergence(rawScene, ${shadowFloor}, ${shadowKnee});
  vec3 finalCol = compositeOpticalStage(graded, ${beamTintGlsl}, uv, viewAspect, rotIso, rotBlend, c, effectiveCompress);

  outColor = vec4(finalCol, clamp(uSceneAlpha, 0.0, 1.0));
}
`;
}

// ============================================================================
// SCENE 1 · 光卵色散 (Egg / Chromatic Halo)
// Visible continuous Fourier chromatic precession + elliptical tilt + Keplerian curved dust orbits
// ============================================================================
const EGG_SCENE_BODY = `
vec3 evalOpticalScene(vec2 g, vec2 uv, float viewAspect, float t) {
  float gx = g.x;
  float gy = g.y + 0.004;

  // Poised, unmistakably visible astronomical precession (noticeable within 1-2s!)
  float r_hue  = t * 0.28 + 0.20 * sin(t * 0.52);
  float r_erot = 0.20 * sin(t * 0.42 + 0.4) + 0.06 * cos(t * 0.27);
  float r_easp = 1.0 + 0.058 * sin(t * 0.56);
  float r_ex   = 1.0 + 0.025 * cos(t * 0.44);
  float r_ey   = 1.0 + 0.025 * sin(t * 0.48);
  float r_wbx  = 0.048 * cos(t * 0.62);
  float r_wby  = 0.038 * sin(t * 0.50);
  float r_wbs  = 1.0 + 0.09 * sin(t * 0.45);
  float r_wst  = 0.93;
  float r_wwx  = 0.052 * sin(t * 0.56 + 1.1);
  float r_wwy  = 0.040 * cos(t * 0.46 + 0.5);
  float r_wws  = 1.0 + 0.09 * cos(t * 0.52);
  float r_gold = 0.035 * sin(t * 0.40);
  float r_fsig = 1.0 + 0.06 * sin(t * 0.36);
  float r_fbri = 0.98 + 0.08 * cos(t * 0.42);
  float r_fcy  = 0.024 * sin(t * 0.34);
  float r_sha  = 0.10 + 0.038 * sin(t * 0.85);

  // Subtle star shimmer boost on Async/X hover
  float hoverBoost = 1.0 + 0.18 * (uHoverAsync + uHoverX);
  float r_srot = t * 0.12 + 0.14 * sin(t * 0.72);
  float r_sarm = 1.0 + 0.09 * sin(t * 0.78);
  float r_sax  = (1.0 + 0.16 * sin(t * 1.12)) * hoverBoost;
  float r_say  = (1.0 + 0.14 * cos(t * 0.96)) * hoverBoost;
  float r_sbr  = (0.98 + 0.14 * sin(t * 1.45)) * hoverBoost;

  // Elliptical polar coordinates in the egg's precessing frame
  float ec = cos(r_erot);
  float es = sin(r_erot);
  float ax = gx * ec - gy * es;
  float ay = gx * es + gy * ec;
  float ex = (ax - 0.004) / (0.305 * r_ex * r_easp);
  float ey = (ay - 0.004) / (0.402 * r_ey);
  float re = length(vec2(ex, ey));
  float th = atan(ex, -ey) + r_hue;
  float ct = cos(th);
  float st = sin(th);

  // Interior optical body
  float wb = r_wst * exp(-pow(abs(ax + 0.005 - r_wbx) / (0.145 * r_wbs), 3.4) - pow(abs(ay + 0.205 - r_wby) / (0.145 * r_wbs), 3.4));
  float ww = exp(-pow(abs(ax - 0.04 - r_wwx) / (0.19 * r_wws), 2.0) - pow(abs(ay - 0.26 - r_wwy) / (0.13 * r_wws), 2.0));
  float wpl = 0.75 * exp(-pow(abs(ax + 0.11) / 0.10, 2.0) - pow(abs(ay - 0.23) / 0.10, 2.0));
  float wgold = smoothstep(0.26 + r_gold, 0.40 + r_gold, ay);

  vec3 col = mix(vec3(0.690, 0.776, 0.933), vec3(0.259, 0.490, 0.831), wb);
  col = mix(col, vec3(0.55, 0.74, 0.95), 0.28 * exp(-pow(abs(wb - 0.55) / 0.30, 2.0)));
  col = mix(col, mix(vec3(0.957, 0.682, 0.671), vec3(0.969, 0.745, 0.541), wgold), ww);
  col = mix(col, vec3(0.953, 0.871, 0.855), wpl * (1.0 - smoothstep(0.80, 0.92, re)));
  col += vec3(0.030, 0.018, 0.0) * ww * smoothstep(0.22, 0.34, ay);

  // Fourier harmonic chromatic rim fields (exact 6/7/7/5 harmonic synthesis)
  float c2t = cos(2.0 * th), s2t = sin(2.0 * th);
  float c3t = cos(3.0 * th), s3t = sin(3.0 * th);
  float c4t = cos(4.0 * th), s4t = sin(4.0 * th);
  float c5t = cos(5.0 * th), s5t = sin(5.0 * th);
  float c6t = cos(6.0 * th), s6t = sin(6.0 * th);
  float c7t = cos(7.0 * th), s7t = sin(7.0 * th);

  vec3 c1 = (
    vec3(220.58, 212.14, 217.17)
    + vec3(-15.73, 5.59, 33.71) * ct + vec3(8.02, -4.63, -7.05) * st
    + vec3(20.72, 3.62, -18.50) * c2t + vec3(-8.93, 11.99, 13.03) * s2t
    + vec3(7.56, 7.78, 5.59) * c3t + vec3(-5.69, -2.62, -4.68) * s3t
    + vec3(-2.24, -1.97, 1.98) * c4t + vec3(5.49, 1.17, 1.52) * s4t
    + vec3(-4.26, -1.14, -0.19) * c5t + vec3(-0.40, -0.40, -1.94) * s5t
    + vec3(-6.48, -6.04, -1.70) * c6t + vec3(0.74, -3.21, -1.92) * s6t
  ) / 255.0;

  vec3 c2 = (
    vec3(190.79, 183.92, 186.74)
    + vec3(-27.71, -1.32, 35.82) * ct + vec3(10.67, -5.67, -6.31) * st
    + vec3(47.34, 4.18, -50.59) * c2t + vec3(-23.86, 17.98, 15.02) * s2t
    + vec3(24.34, 12.84, -1.93) * c3t + vec3(-11.39, -0.79, 0.27) * s3t
    + vec3(14.86, 5.94, -0.90) * c4t + vec3(1.56, 4.03, -0.01) * s4t
    + vec3(4.78, 2.71, -7.29) * c5t + vec3(-8.48, 6.20, 4.64) * s5t
    + vec3(-4.95, -4.26, 2.00) * c6t + vec3(5.03, -2.29, -4.33) * s6t
    + vec3(2.43, -0.33, 1.85) * c7t + vec3(4.47, 0.85, -1.80) * s7t
  ) / 255.0;

  vec3 c3 = (
    vec3(152.59, 151.46, 170.33)
    + vec3(-51.07, -10.34, 40.84) * ct + vec3(14.32, -9.23, -6.49) * st
    + vec3(50.43, -6.33, -61.02) * c2t + vec3(-28.40, 19.71, 11.88) * s2t
    + vec3(16.94, 11.67, 2.34) * c3t + vec3(-6.70, -2.51, 2.38) * s3t
    + vec3(25.76, 9.33, 1.05) * c4t + vec3(-5.54, 1.39, -3.43) * s4t
    + vec3(11.10, 4.66, -7.28) * c5t + vec3(-16.00, 5.45, 2.89) * s5t
    + vec3(-1.75, -3.89, 1.50) * c6t + vec3(4.70, -2.79, -3.32) * s6t
    + vec3(7.47, -0.90, -0.32) * c7t + vec3(-1.55, 1.55, -4.87) * s7t
  ) / 255.0;

  vec3 c4 = (
    vec3(115.67, 119.57, 157.16)
    + vec3(-64.66, -10.76, 31.71) * ct + vec3(12.93, -13.05, -9.24) * st
    + vec3(42.42, -18.25, -63.29) * c2t + vec3(-25.50, 16.99, 10.44) * s2t
    + vec3(-1.73, 9.33, 3.25) * c3t + vec3(6.65, -3.68, 1.32) * s3t
    + vec3(24.23, 9.98, 6.88) * c4t + vec3(-6.56, 0.84, -5.87) * s4t
    + vec3(4.13, 3.18, -6.62) * c5t + vec3(-10.05, 4.82, 3.28) * s5t
  ) / 255.0;

  float w1a = smoothstep(0.56, 0.84, re);
  float w1b = smoothstep(0.73, 0.92, re);
  float w1 = mix(w1a, w1b, ct * ct);
  float w2 = smoothstep(0.88, 0.98, re);
  float w3 = smoothstep(0.98, 1.05, re);
  float w4 = smoothstep(1.05, 1.12, re);
  float w5 = smoothstep(1.11, 1.32 + 0.16 * st * st + 0.08 * (1.0 - ct) * 0.5, re);

  col = mix(col, c1, w1);
  col = mix(col, c2, w2);
  col = mix(col, c3, w3);
  col = mix(col, c4, w4);

  float bl = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float bs = smoothstep(0.84, 0.93, re) * (1.0 - smoothstep(1.05, 1.2, re));
  col = mix(vec3(bl), col, 1.0 + 0.16 * bs);

  // Dark blue-obsidian field background
  float sig = r_fsig * (0.39 - 0.035 * smoothstep(-0.04, 0.2, gy));
  float field = exp(-pow(abs(gy + 0.005 - r_fcy) / sig, 2.0)) * exp(-pow(abs(gx) / max(0.85, 0.72 * viewAspect), 2.2));
  vec3 dim = vec3(0.032, 0.036, 0.058) + vec3(0.133, 0.345, 0.667) * field * r_fbri * 0.88;
  dim += vec3(0.020, 0.034, 0.058) * smoothstep(0.24, 0.58, abs(gx)) * (1.0 - smoothstep(0.75, 1.15, abs(gx))) * smoothstep(0.62, 0.95, uv.y);
  col = mix(col, dim, w5);

  // Limb sheen near equator
  float shine = r_sha * exp(-pow(abs(ay) / 0.16, 2.0)) * exp(-pow(abs(re - 0.84) / 0.065, 2.0));
  col += vec3(1.0, 0.97, 0.99) * shine;

  // Center warm-white 4-pointed diffraction star (with whisper hover color tint)
  float sgx = gx;
  float sgy = gy + 0.003;
  float ssc = cos(r_srot);
  float sss = sin(r_srot);
  float sd = length(vec2(sgx, sgy));
  float sxa = abs(sgx * ssc - sgy * sss) * r_sarm;
  float sya = abs(sgx * sss + sgy * ssc) / r_sarm;
  float score = exp(-pow(sd / 0.011, 2.0));
  float sglow = exp(-pow(sd / 0.025, 2.0));
  float shalo = 0.012 / (1.0 + pow(sd / 0.035, 2.0));
  float spx = r_sbr * (0.72 * exp(-sya / 0.0011) * exp(-pow(sxa / (0.058 * r_sax), 1.6)) + 0.18 * exp(-sya / 0.003) * exp(-pow(sxa / (0.028 * r_sax), 1.6)));
  float spy = r_sbr * (0.68 * exp(-sxa / 0.0011) * exp(-pow(sya / (0.047 * r_say), 1.6)) + 0.17 * exp(-sxa / 0.003) * exp(-pow(sya / (0.024 * r_say), 1.6)));
  vec3 starRayTint = mix(vec3(1.0, 0.97, 0.92), vec3(0.68, 0.92, 1.0), uHoverAsync * 0.65);
  starRayTint = mix(starRayTint, vec3(1.0, 0.78, 0.48), uHoverX * 0.65);
  col = mix(col, vec3(1.0, 0.985, 0.955), clamp((score * 0.86 + sglow * 0.42) * r_sbr, 0.0, 1.0));
  col += starRayTint * clamp(spx + spy + shalo * r_sbr, 0.0, 1.0);

  // 4-layer cosmic dust orbiting around the optical egg center on Keplerian curved tracks (omega ~ r^-1.5)
  const float CS[4] = float[4](0.011, 0.019, 0.032, 0.056);
  const float OFF[4] = float[4](11.3, 43.7, 79.1, 121.9);
  const float MULT[4] = float[4](0.82, 0.78, 0.72, 0.64);
  const float RR0[4] = float[4](0.80, 1.00, 1.25, 1.55);
  const float RR1[4] = float[4](0.55, 0.70, 0.95, 1.40);
  const float KSPEED[4] = float[4](0.044, 0.036, 0.028, 0.020);

  for (int k = 0; k < 4; k++) {
    vec2 cec;
    vec2 dpos;
    float sdist;
    evalKeplerOrbitCell(vec2(ax, ay), vec2(0.004, 0.004), CS[k], KSPEED[k], t, OFF[k], cec, dpos, sdist);

    float rc = randCell(cec, 3.0);
    float rd = randCell(cec, 4.0);
    float rk = randCell(cec, 5.0);
    float dpx = dpos.x;
    float dpy = dpos.y;

    float ddx = dpx - 0.004;
    float ddy = dpy - 0.004;
    float dre = length(vec2(ddx / (0.305 * r_easp), ddy / 0.402));
    float topw = exp(-pow(abs(dpx + 0.01) / 0.24, 4.0) - pow(abs(dpy + 0.445) / 0.062, 4.0));
    float topw2 = 0.32 * exp(-pow(abs(dpx + 0.02) / 0.2, 2.0) - pow(abs(dpy + 0.49) / 0.075, 2.0));
    float botw = exp(-pow(abs(dpx - 0.06) / 0.28, 4.0) - pow(abs(dpy - 0.45) / 0.095, 4.0));
    float botw2 = 0.30 * exp(-pow(abs(dpx - 0.03) / 0.22, 2.0) - pow(abs(dpy - 0.52) / 0.08, 2.0));
    float blw = exp(-pow(abs(dpx + 0.23) / 0.085, 2.0) - pow(abs(dpy - 0.35) / 0.065, 2.0));
    float brw = exp(-pow(abs(dpx - 0.32) / 0.085, 2.0) - pow(abs(dpy - 0.33) / 0.085, 2.0));
    float tailw = exp(-pow(abs(dpx - 0.02) / 0.12, 2.0) - pow(abs(dpy - 0.58) / 0.055, 2.0));
    float bandw = exp(-pow(abs(dre - 1.27) / 0.30, 2.0)) * smoothstep(-0.64, -0.44, dpy) * (1.0 - smoothstep(0.50, 0.68, dpy)) * (1.0 - clamp(topw + botw, 0.0, 1.0));
    float outerField = 0.16 * exp(-pow(abs(dre - 1.85) / 0.85, 2.0));
    float dense = ((topw + topw2) + (botw + 1.1 * botw2) + 0.65 * blw + 0.55 * brw + 0.30 * tailw + 0.42 * bandw + outerField) * (0.06 + 0.94 * smoothstep(0.86, 1.04, dre));

    if (rd < dense * MULT[k]) {
      float sidew = smoothstep(-0.04, 0.16, dpx);
      float pw = 0.03 + topw * (0.60 - 0.30 * sidew) + topw2 * 0.24 + botw * (0.68 - 0.08 * sidew) + botw2 * 0.38 + brw * 0.52 + blw * 0.02 + bandw * 0.02 + tailw * 0.42;
      float pg = 0.05 + topw * (0.07 + 0.07 * sidew) + topw2 * 0.02 + botw * 0.02 + botw2 * 0.02 + blw * 0.42 + bandw * 0.05 + brw * 0.02;
      float pc = 0.04 + topw * (0.02 + 0.08 * sidew) + topw2 * 0.01 + botw * 0.01 + botw2 * 0.01 + blw * 0.15 + bandw * 0.18 + brw * 0.02;
      float pb = 0.05 + topw * (0.12 * sidew) + botw * 0.005 + blw * 0.06 + bandw * 0.44 + brw * 0.02;
      float cat = randCell(cec, 6.0);
      float hc = randCell(cec, 7.0);
      vec3 dcol = vec3(1.0, 0.953, 0.878);
      if (cat < pw) {
        dcol = hc < 0.34 ? vec3(1.0, 0.322, 0.125) : hc < 0.60 ? vec3(1.0, 0.435, 0.157) : hc < 0.80 ? vec3(1.0, 0.561, 0.212) : hc < 0.92 ? vec3(1.0, 0.745, 0.329) : vec3(1.0, 0.341, 0.314);
      } else if (cat < pw + pg) {
        dcol = hc < 0.5 ? vec3(0.239, 0.863, 0.431) : vec3(0.184, 0.769, 0.525);
      } else if (cat < pw + pg + pc) {
        dcol = hc < 0.5 ? vec3(0.184, 0.816, 0.933) : vec3(0.400, 0.886, 1.0);
      } else if (cat < pw + pg + pc + pb) {
        dcol = hc < 0.5 ? vec3(0.247, 0.490, 1.0) : vec3(0.431, 0.651, 1.0);
      }
      float tw = 0.82 + 0.18 * sin(t * (1.8 + rk * 2.2) + hc * 6.28);
      float rr = (RR0[k] + rc * rc * RR1[k]) / 960.0;
      float dotv = clamp((rr - sdist) / 0.00054, 0.0, 1.0);
      col = mix(col, dcol * (0.84 + 0.16 * rk) * tw, dotv);
    }
  }

  // 35mm luminance-weighted film grain
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float g1 = vnoise(vec2(gx, gy) * 620.0 + 2.1);
  float g2 = vnoise(vec2(gx, gy) * 620.0 + 17.3);
  float g3 = vnoise(vec2(gx, gy) * 620.0 + 41.7);
  float g4 = vnoise(vec2(gx, gy) * 1300.0 + 7.7);
  float g5 = vnoise(vec2(gx, gy) * 330.0 + 29.4);
  float gw = 0.24 + 0.36 * smoothstep(0.06, 0.36, lum) - 0.22 * smoothstep(0.45, 0.75, lum);
  col += (((g1 - 0.5) + 0.40 * (g4 - 0.5) + 0.28 * (g5 - 0.5)) * 0.44 + (vec3(g2, g2, g3) - 0.5) * 0.08) * gw;

  return col;
}
`;

export const EGG_FRAG_SRC = wrapSceneFrag(
  EGG_SCENE_BODY,
  'vec3(0.26, 0.54, 0.88)',
  '0.045',
  '0.16'
);

// ============================================================================
// SCENE 2 · 暗星日蚀 (Eclipse / Planetary Limb)
// Orbital limb breathing + flowing dispersion arc + nebula advection + celestial circular star tracks
// ============================================================================
const ECLIPSE_SCENE_BODY = `
vec3 evalFringeStop(int stopIdx, float xb) {
  int row = 13 + clamp(stopIdx, 0, 20);
  vec3 q1 = texelFetch(uEclipseLut, ivec2(0, row), 0).rgb;
  vec3 q2 = texelFetch(uEclipseLut, ivec2(1, row), 0).rgb + 2.0 * xb * q1;
  vec3 q3 = texelFetch(uEclipseLut, ivec2(2, row), 0).rgb + 2.0 * xb * q2 - q1;
  q1 = texelFetch(uEclipseLut, ivec2(3, row), 0).rgb + 2.0 * xb * q3 - q2;
  q2 = texelFetch(uEclipseLut, ivec2(4, row), 0).rgb + 2.0 * xb * q1 - q3;
  q3 = texelFetch(uEclipseLut, ivec2(5, row), 0).rgb + 2.0 * xb * q2 - q1;
  q1 = texelFetch(uEclipseLut, ivec2(6, row), 0).rgb + 2.0 * xb * q3 - q2;
  q2 = texelFetch(uEclipseLut, ivec2(7, row), 0).rgb + 2.0 * xb * q1 - q3;
  q3 = texelFetch(uEclipseLut, ivec2(8, row), 0).rgb + 2.0 * xb * q2 - q1;
  q1 = texelFetch(uEclipseLut, ivec2(9, row), 0).rgb + 2.0 * xb * q3 - q2;
  q2 = texelFetch(uEclipseLut, ivec2(10, row), 0).rgb + 2.0 * xb * q1 - q3;
  return texelFetch(uEclipseLut, ivec2(11, row), 0).rgb + xb * q2 - q1;
}

vec3 hueRot(vec3 c, float ang) {
  float ch = cos(ang);
  float sh = sin(ang);
  return clamp(vec3(
    dot(c, vec3(0.213 + 0.787 * ch - 0.213 * sh, 0.715 - 0.715 * ch - 0.715 * sh, 0.072 - 0.072 * ch + 0.928 * sh)),
    dot(c, vec3(0.213 - 0.213 * ch + 0.143 * sh, 0.715 + 0.285 * ch + 0.140 * sh, 0.072 - 0.072 * ch - 0.283 * sh)),
    dot(c, vec3(0.213 - 0.213 * ch - 0.787 * sh, 0.715 - 0.715 * ch + 0.715 * sh, 0.072 + 0.928 * ch + 0.072 * sh))
  ), 0.0, 1.0);
}

vec3 evalOpticalScene(vec2 g, vec2 uv, float viewAspect, float t) {
  float gx = g.x;
  float gy = g.y;

  // Poised visible astronomical motion (orbital breathing, flowing dispersion arc, nebula advection)
  float r_rad  = 0.036 * sin(t * 0.55) + 0.014 * cos(t * 0.34);
  float r_fsh  = 0.022 * sin(t * 0.72 + 0.6);
  float r_arc  = 7.5 * sin(t * 0.48) + 3.0 * cos(t * 0.31);
  float r_rot  = 0.13 * sin(t * 0.38 + 0.5);
  float r_glb  = 0.99 + 0.08 * cos(t * 0.52);
  float r_hg   = 0.20 * sin(t * 0.36);
  float r_hf   = t * 0.16 + 0.18 * sin(t * 0.42);

  float hoverBoost = 1.0 + 0.18 * (uHoverAsync + uHoverX);
  float r_srot = t * 0.10 + 0.14 * sin(t * 0.78);
  float r_sarm = 1.0 + 0.09 * sin(t * 0.74);
  float r_sax  = (1.0 + 0.16 * cos(t * 1.05)) * hoverBoost;
  float r_sbr  = (0.98 + 0.15 * sin(t * 1.38)) * hoverBoost;

  // Planetary limb polar coordinates
  vec2 planetCenter = vec2(-0.7422, 1.2827);
  float qx = gx - planetCenter.x;
  float qy = gy - planetCenter.y;
  float rho = length(vec2(qx, qy));
  float rd = rho - (1.3122 + r_rad);
  float ad = atan(qx, -qy) * 57.29578;
  float rf0 = rd + r_fsh;
  float rdf = clamp(rf0, -0.36, 0.18);

  // Upper-left luminous blue-white glow cloud (13x20 LUT basis + slow nebula advection)
  float gc_c = cos(r_rot);
  float gc_s = sin(r_rot);
  float wideCloud = mix(1.0, 0.62, smoothstep(0.72, 1.50, viewAspect));
  float advX = 0.048 * sin(t * 0.44);
  float advY = 0.038 * cos(t * 0.36);
  float qx2 = (gx * wideCloud + advX) * gc_c - (gy + advY) * gc_s;
  float qy2 = (gx * wideCloud + advX) * gc_s + (gy + advY) * gc_c;

  float gb[20];
  for (int j = 0; j < 20; j++) {
    float cy = -1.0400 + float(j) * 0.10947368;
    float d = (qy2 - cy) / 0.0876;
    gb[j] = exp(-d * d);
  }

  float glVal = 0.0;
  for (int i = 0; i < 13; i++) {
    float cx = -0.5200 + float(i) * 0.08666667;
    float dx = (qx2 - cx) / 0.0820;
    float ga = exp(-dx * dx);
    if (ga > 0.0005) {
      float rowSum = 0.0;
      for (int c4 = 0; c4 < 5; c4++) {
        vec4 w = texelFetch(uEclipseLut, ivec2(c4, i), 0);
        int base = c4 * 4;
        rowSum += w.x * gb[base] + w.y * gb[base + 1] + w.z * gb[base + 2] + w.w * gb[base + 3];
      }
      glVal += ga * rowSum;
    }
  }
  float cloudFeather = 1.0 - smoothstep(0.32, 0.56, abs(qx2)) * smoothstep(0.75, 1.45, viewAspect);
  float glc = clamp(r_glb * glVal * (0.20 + 0.80 * cloudFeather), 0.0, 1.0);

  vec3 gc = vec3(0.0880, 0.0880, 0.0880);
  gc += vec3(-0.0081, -0.0068, -0.0008) * smoothstep(0.000, 0.071, glc);
  gc += vec3(0.0222, 0.0251, 0.0342) * smoothstep(0.071, 0.107, glc);
  gc += vec3(0.0266, 0.0336, 0.0608) * smoothstep(0.107, 0.144, glc);
  gc += vec3(0.0230, 0.0375, 0.0911) * smoothstep(0.144, 0.180, glc);
  gc += vec3(0.0199, 0.0365, 0.0812) * smoothstep(0.180, 0.217, glc);
  gc += vec3(0.0220, 0.0393, 0.0760) * smoothstep(0.217, 0.253, glc);
  gc += vec3(0.0238, 0.0366, 0.0576) * smoothstep(0.253, 0.289, glc);
  gc += vec3(0.0217, 0.0394, 0.0634) * smoothstep(0.289, 0.326, glc);
  gc += vec3(0.0188, 0.0387, 0.0598) * smoothstep(0.326, 0.362, glc);
  gc += vec3(0.0156, 0.0401, 0.0592) * smoothstep(0.362, 0.399, glc);
  gc += vec3(0.0235, 0.0397, 0.0464) * smoothstep(0.399, 0.435, glc);
  gc += vec3(0.0201, 0.0408, 0.0525) * smoothstep(0.435, 0.472, glc);
  gc += vec3(0.0261, 0.0397, 0.0455) * smoothstep(0.472, 0.508, glc);
  gc += vec3(0.0270, 0.0383, 0.0331) * smoothstep(0.508, 0.545, glc);
  gc += vec3(0.0398, 0.0365, 0.0299) * smoothstep(0.545, 0.581, glc);
  gc += vec3(0.0420, 0.0361, 0.0234) * smoothstep(0.581, 0.618, glc);
  gc += vec3(0.0598, 0.0323, 0.0089) * smoothstep(0.618, 0.654, glc);
  gc += vec3(0.0571, 0.0336, 0.0100) * smoothstep(0.654, 0.691, glc);
  gc += vec3(0.0609, 0.0340, 0.0046) * smoothstep(0.691, 0.727, glc);
  gc += vec3(0.0469, 0.0331, 0.0143) * smoothstep(0.727, 0.764, glc);
  gc += vec3(0.0515, 0.0324, 0.0073) * smoothstep(0.764, 0.800, glc);
  gc += vec3(0.0387, 0.0324, 0.0181) * smoothstep(0.800, 0.837, glc);
  gc += vec3(0.1631, 0.0932, -0.0145) * smoothstep(0.837, 0.920, glc);

  // Rainbow dispersion fringe along the planetary limb (exact 21-stop Clenshaw Chebyshev evaluation)
  const float STOPS[21] = float[21](
    -0.360, -0.290, -0.225, -0.175, -0.140, -0.115, -0.095,
    -0.076, -0.058, -0.041, -0.024, -0.008,  0.008,  0.024,
     0.040,  0.058,  0.077,  0.098,  0.122,  0.150,  0.180
  );
  float xb = clamp((ad - 43.5 + r_arc) * 0.02941, -1.0, 1.0);
  int seg = 0;
  for (int s = 0; s < 20; s++) {
    if (rdf >= STOPS[s]) seg = s;
  }
  float segT = smoothstep(STOPS[seg], STOPS[seg + 1], rdf);
  vec3 fringec = mix(evalFringeStop(seg, xb), evalFringeStop(seg + 1, xb), segT);

  // Dark sphere interior
  float ix = clamp(gx * 2.0, -1.0, 1.0);
  float iy = clamp(gy, -1.0, 1.0);
  float ia0 = 1.0, ia1 = ix, ia2 = 2.0 * ix * ia1 - ia0, ia3 = 2.0 * ix * ia2 - ia1;
  float ib0 = 1.0, ib1 = iy, ib2 = 2.0 * iy * ib1 - ib0, ib3 = 2.0 * iy * ib2 - ib1, ib4 = 2.0 * iy * ib3 - ib2;
  vec3 ic0 = vec3(0.4909, 0.4067, 0.6397) * ib0 + vec3(-0.4182, -0.3415, -0.8635) * ib1 + vec3(-0.0289, -0.0342, 0.4336) * ib2 + vec3(-0.0129, 0.0317, -0.2068) * ib3 + vec3(0.0584, 0.0165, 0.0591) * ib4;
  vec3 ic1 = vec3(-0.1108, -0.1225, -0.5999) * ib0 + vec3(0.4211, 0.3566, 0.9231) * ib1 + vec3(-0.4027, -0.3389, -0.3213) * ib2 + vec3(-0.0348, 0.0324, -0.1300) * ib3 + vec3(0.1308, 0.0575, 0.0979) * ib4;
  vec3 ic2 = vec3(0.1710, 0.2167, 0.3545) * ib0 + vec3(-0.3085, -0.3925, -0.6927) * ib1 + vec3(0.3242, 0.3239, 0.5835) * ib2 + vec3(-0.3216, -0.2390, -0.3600) * ib3 + vec3(0.1381, 0.0819, 0.0939) * ib4;
  vec3 ic3 = vec3(-0.2184, -0.2944, -0.4816) * ib0 + vec3(0.2828, 0.4144, 0.6924) * ib1 + vec3(-0.0107, -0.1108, -0.2180) * ib2 + vec3(-0.1069, -0.0421, -0.0294) * ib3 + vec3(0.0547, 0.0298, 0.0296) * ib4;
  vec3 intc = clamp(ic0 * ia0 + ic1 * ia1 + ic2 * ia2 + ic3 * ia3, 0.0, 1.0);
  intc = mix(intc, vec3(0.028, 0.032, 0.050), smoothstep(0.48, 0.86, abs(gx)) * 0.72);

  vec3 gc2 = hueRot(gc, r_hg);
  vec3 fr2 = hueRot(fringec, r_hf);

  float wF = 1.0 - smoothstep(0.13, 0.21, rf0);
  vec3 col = mix(gc2, fr2, wF);
  float wI = 1.0 - smoothstep(-0.36, -0.29, rd);
  col = mix(col, intc, wI);

  float outerFade = smoothstep(0.68, 1.08, abs(gx)) * smoothstep(0.14, 0.36, rd);
  col = mix(col, vec3(0.024, 0.030, 0.052), outerFade * 0.68);

  // Two crisp 4-pointed stars above the planetary limb
  float bsc = cos(r_srot);
  float bss = sin(r_srot);
  vec3 starTint = mix(vec3(1.0, 0.95, 0.90), vec3(0.68, 0.92, 1.0), uHoverAsync * 0.65);
  starTint = mix(starTint, vec3(1.0, 0.76, 0.44), uHoverX * 0.65);

  float bx = gx + 0.0032;
  float by = gy + 0.0006;
  float br = length(vec2(bx, by));
  float bxa = abs(bx * bsc - by * bss) * r_sarm;
  float bya = abs(bx * bss + by * bsc) / r_sarm;
  float bcore = exp(-pow(br / 0.0048, 2.0));
  float bglow = exp(-pow(br / 0.014, 2.0));
  float bhalo = 0.26 / (1.0 + pow(br / 0.034, 2.0));
  float bspx = 0.62 * exp(-bya / 0.00075) * exp(-pow(bxa / (0.044 * r_sax), 1.3)) + 0.17 * exp(-bya / 0.0022) * exp(-pow(bxa / (0.022 * r_sax), 1.3));
  float bspy = 0.62 * exp(-bxa / 0.00075) * exp(-pow(bya / (0.050 * r_sax), 1.3)) + 0.17 * exp(-bxa / 0.0022) * exp(-pow(bya / (0.025 * r_sax), 1.3));
  col = mix(col, vec3(1.0, 0.985, 0.96), clamp((bcore * 0.84 + bglow * 0.50) * r_sbr, 0.0, 1.0));
  col += starTint * clamp((bspx + bspy + bhalo) * r_sbr, 0.0, 1.0);

  float sx = gx - 0.0876;
  float sy = gy + 0.0844;
  float sr = length(vec2(sx, sy));
  float sxa = abs(sx * bsc - sy * bss) * r_sarm;
  float sya = abs(sx * bss + sy * bsc) / r_sarm;
  float score = exp(-pow(sr / 0.0033, 2.0));
  float sglow = exp(-pow(sr / 0.0105, 2.0));
  float shalo = 0.13 / (1.0 + pow(sr / 0.017, 2.0));
  float sspx = 0.60 * exp(-sya / 0.0008) * exp(-pow(sxa / (0.028 * r_sax), 1.3)) + 0.16 * exp(-sya / 0.0024) * exp(-pow(sxa / (0.012 * r_sax), 1.3));
  float sspy = 0.60 * exp(-sxa / 0.0008) * exp(-pow(sya / (0.030 * r_sax), 1.3)) + 0.16 * exp(-sxa / 0.0024) * exp(-pow(sya / (0.013 * r_sax), 1.3));
  col = mix(col, vec3(1.0, 0.985, 0.96), clamp((score * 0.88 + sglow * 0.50) * r_sbr, 0.0, 1.0));
  col += starTint * clamp((sspx + sspy + shalo) * r_sbr, 0.0, 1.0);

  // 4-layer celestial background stars gliding smoothly along Keplerian circular arcs around the planetary limb
  float prelum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  const float CS[4] = float[4](0.013, 0.022, 0.038, 0.068);
  const float OFF[4] = float[4](17.3, 51.1, 83.7, 127.9);
  const float MULT[4] = float[4](0.64, 0.74, 0.70, 0.56);
  const float RR0[4] = float[4](0.50, 0.68, 0.92, 1.22);
  const float RR1[4] = float[4](0.45, 0.60, 0.88, 1.18);
  const float KSPEED[4] = float[4](0.105, 0.082, 0.060, 0.042);

  for (int k = 0; k < 4; k++) {
    vec2 cec;
    vec2 dpos;
    float sdst;
    evalKeplerOrbitCell(vec2(gx, gy), planetCenter, CS[k], KSPEED[k], t, OFF[k], cec, dpos, sdst);

    float rc = randCell(cec, 3.0);
    float rd_ = randCell(cec, 4.0);
    float rk = randCell(cec, 5.0);
    float pqx = dpos.x - planetCenter.x;
    float pqy = dpos.y - planetCenter.y;
    float prd = sqrt(pqx * pqx + pqy * pqy) - 1.3122;
    float pad = atan(pqx, -pqy) * 57.29578;
    float darkw = 1.0 - smoothstep(0.10, 0.28, prelum);
    float inw = 1.0 - smoothstep(-0.02, 0.04, prd);
    float spg = 0.30 + 1.20 * smoothstep(-0.74, -0.12, prd);
    float frw = smoothstep(31.0, 44.0, pad) * exp(-pow(abs(prd - 0.06) / 0.28, 2.0));
    float cld = (1.0 - smoothstep(34.0, 46.0, pad)) * smoothstep(0.10, 0.26, prelum) * (1.0 - smoothstep(0.80, 0.93, prelum));
    float dens = darkw * ((1.0 - inw) * 0.82 + inw * spg) + (1.0 - darkw) * (0.16 + frw * 1.05) + cld * 0.42;

    if (rd_ < dens * MULT[k]) {
      float cat = randCell(cec, 6.0);
      float hc = randCell(cec, 7.0);
      float wblue = (1.0 - darkw) * 0.88;
      vec3 dcol = hc < 0.5 ? vec3(1.0, 0.949, 0.863) : vec3(1.0);
      if (cat < 0.46) {
        dcol = hc < 0.25 ? vec3(1.0, 0.353, 0.149) : hc < 0.55 ? vec3(1.0, 0.478, 0.188) : hc < 0.80 ? vec3(1.0, 0.604, 0.235) : hc < 0.93 ? vec3(1.0, 0.745, 0.333) : vec3(1.0, 0.310, 0.290);
      } else if (cat < 0.56) {
        dcol = hc < 0.5 ? vec3(0.624, 0.839, 0.416) : vec3(0.784, 0.784, 0.353);
      } else if (cat < 0.63) {
        dcol = hc < 0.5 ? vec3(0.373, 0.816, 0.949) : vec3(0.498, 0.690, 1.0);
      } else if (cat < 0.80) {
        dcol = hc < 0.5 ? vec3(0.310, 0.525, 1.0) : vec3(0.431, 0.651, 1.0);
      }
      vec3 bcol = hc < 0.45 ? vec3(1.0) : hc < 0.72 ? vec3(0.949, 0.965, 1.0) : hc < 0.90 ? vec3(0.875, 0.914, 1.0) : vec3(1.0, 0.965, 0.902);
      float dc_l = dot(dcol, vec3(0.2126, 0.7152, 0.0722));
      vec3 dcol3 = mix(dcol, vec3(dc_l), (1.0 - inw) * 0.62);
      vec3 dcol2 = mix(dcol3, bcol, wblue * 0.9);
      float tw = 0.82 + 0.18 * sin(t * (1.7 + rk * 2.1) + hc * 6.28);
      float rr = (RR0[k] + rc * rc * RR1[k]) / 960.0;
      float dotv = clamp((rr - sdst) / 0.00055, 0.0, 1.0);
      col = mix(col, dcol2 * (0.80 + 0.20 * rk) * tw, dotv);
    }
  }

  // 35mm film grain
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float nx = gx * 0.8 - gy * 0.6;
  float ny = gx * 0.6 + gy * 0.8;
  float g1 = vnoise(vec2(nx, ny) * 520.0 + 2.1);
  float g2 = vnoise(vec2(nx, ny) * 520.0 + 17.3);
  float g3 = vnoise(vec2(nx, ny) * 520.0 + 41.7);
  float g4 = vnoise(vec2(nx - ny, nx + ny) * 760.0 + 7.7);
  float g5 = vnoise(vec2(nx, ny) * 280.0 + 29.4);
  float gw = 0.19 + 0.50 * smoothstep(0.05, 0.40, lum) - 0.45 * smoothstep(0.42, 0.84, lum);
  col += ((g1 - 0.5) + 0.32 * (g4 - 0.5) + 0.26 * (g5 - 0.5)) * (0.44 * gw) + (vec3(g2, g2, g3) - 0.5) * (0.08 * gw);

  return col;
}
`;

export const ECLIPSE_FRAG_SRC = wrapSceneFrag(
  ECLIPSE_SCENE_BODY,
  'vec3(0.42, 0.68, 0.96)',
  '0.065',
  '0.18'
);

// ============================================================================
// SCENE 3 · 极光夜丘 (Aurora / Night Ridges)
// Multi-phase propagating aurora ridge waves + drifting nocturnal mist + celestial arc stars
// ============================================================================
const AURORA_SCENE_BODY = `
vec3 sampleSkyGrad(float f) {
  vec3 c = vec3(0.133, 0.145, 0.118); // #22251e
  c = mix(c, vec3(0.153, 0.180, 0.153), smoothstep(0.10, 0.15, f));
  c = mix(c, vec3(0.173, 0.227, 0.212), smoothstep(0.15, 0.20, f));
  c = mix(c, vec3(0.212, 0.286, 0.294), smoothstep(0.20, 0.25, f));
  c = mix(c, vec3(0.247, 0.353, 0.380), smoothstep(0.25, 0.35, f));
  c = mix(c, vec3(0.302, 0.439, 0.498), smoothstep(0.35, 0.47, f));
  c = mix(c, vec3(0.349, 0.525, 0.616), smoothstep(0.47, 0.585, f));
  c = mix(c, vec3(0.455, 0.659, 0.737), smoothstep(0.585, 0.71, f));
  c = mix(c, vec3(0.643, 0.792, 0.851), smoothstep(0.71, 0.84, f));
  c = mix(c, vec3(0.686, 0.827, 0.886), smoothstep(0.84, 0.90, f));
  c = mix(c, vec3(0.812, 0.902, 0.925), smoothstep(0.90, 1.00, f));
  return c;
}

vec3 sampleGreenGrad(float f) {
  vec3 c = vec3(0.129, 0.153, 0.114); // #21271d
  c = mix(c, vec3(0.149, 0.188, 0.137), smoothstep(0.12, 0.16, f));
  c = mix(c, vec3(0.169, 0.220, 0.157), smoothstep(0.16, 0.22, f));
  c = mix(c, vec3(0.204, 0.278, 0.184), smoothstep(0.22, 0.28, f));
  c = mix(c, vec3(0.239, 0.341, 0.216), smoothstep(0.28, 0.335, f));
  c = mix(c, vec3(0.271, 0.400, 0.243), smoothstep(0.335, 0.40, f));
  c = mix(c, vec3(0.302, 0.459, 0.282), smoothstep(0.40, 0.46, f));
  c = mix(c, vec3(0.333, 0.518, 0.310), smoothstep(0.46, 0.525, f));
  c = mix(c, vec3(0.373, 0.576, 0.337), smoothstep(0.525, 0.585, f));
  c = mix(c, vec3(0.420, 0.635, 0.373), smoothstep(0.585, 0.645, f));
  c = mix(c, vec3(0.486, 0.694, 0.420), smoothstep(0.645, 0.70, f));
  c = mix(c, vec3(0.576, 0.753, 0.486), smoothstep(0.70, 0.76, f));
  c = mix(c, vec3(0.675, 0.816, 0.604), smoothstep(0.76, 0.82, f));
  c = mix(c, vec3(0.745, 0.855, 0.643), smoothstep(0.82, 0.88, f));
  c = mix(c, vec3(0.835, 0.902, 0.722), smoothstep(0.88, 1.00, f));
  return c;
}

vec3 evalOpticalScene(vec2 g, vec2 uv, float viewAspect, float t) {
  float gx = g.x;
  float gy = g.y;

  // Visible multi-phase aurora curtain propagation + drifting mist pools + star scintillation
  float r_hs    = 0.24 * sin(t * 0.34);
  float r_hk    = 0.22 * cos(t * 0.30 + 0.6);
  float r_glb   = 1.00 + 0.08 * sin(t * 0.48);
  float r_shift = 0.080 * sin(t * 0.36);
  float r_h3    = 1.0 + 0.16 * sin(t * 0.52);
  float r_h2    = 1.0 + 0.18 * sin(t * 0.44 + 1.5);
  float r_h1    = 1.0 + 0.20 * sin(t * 0.58 + 2.9);
  float r_y3    = 0.032 * sin(t * 0.46 + 0.4);
  float r_y2    = 0.036 * cos(t * 0.40 + 1.1);
  float r_y1    = 0.026 * sin(t * 0.54 + 2.2);
  float r_mist  = 0.140 * sin(t * 0.44) + 0.045 * cos(t * 0.29);

  float hoverBoost = 1.0 + 0.18 * (uHoverAsync + uHoverX);
  float r_srot  = 0.16 * sin(t * 0.68);
  float r_sarm  = 1.0 + 0.10 * sin(t * 0.72);
  float r_diag  = (0.72 + 0.28 * sin(t * 1.25)) * hoverBoost;
  float r_sax   = (1.0 + 0.16 * sin(t * 1.08)) * hoverBoost;
  float r_sbr   = (0.98 + 0.15 * cos(t * 1.52)) * hoverBoost;

  // Widescreen-safe smooth horizontal mapping
  float wideFactor = mix(1.0, 0.56, smoothstep(0.85, 1.55, viewAspect));
  float gxW = gx * wideFactor;
  float hx = clamp((gxW + r_shift), -0.56, 0.56);
  float xc = clamp(hx, -0.5, 0.25);

  // 3 rolling aurora ridges with distinct travelling harmonic phase waves
  float wave3 = 0.026 * sin(hx * 7.2 - t * 0.96) + 0.011 * cos(hx * 12.4 + t * 0.68);
  float wave2 = 0.022 * sin(hx * 8.6 + t * 0.78) + 0.009 * cos(hx * 13.8 - t * 0.60);
  float wave1 = 0.017 * cos(hx * 10.5 - t * 1.12);

  float h3 = 0.354 + r_y3 + wave3 + (1.206 * hx * hx * hx * hx + 0.879 * hx * hx * hx - 0.051 * hx * hx - 0.48 * hx) * r_h3;
  float h2 = 0.068 + r_y2 + wave2 + (((0.631 * xc + 1.383) * xc + 0.446) * xc) * r_h2;
  float h1 = -0.125 + r_y1 + wave1 + 0.109 * r_h1 * exp(-pow(abs(hx - 0.118) / 0.132, 2.0));

  // Nocturnal blue mist sky (5 light pools + crest glow)
  float fb = 0.138 - 0.007 * gxW + 0.011 * gy;
  fb += 0.561 * lamp(gxW + 0.439 + r_mist, gy - 0.390 - 0.6 * r_mist, 0.540, 0.097, -0.08727);
  fb += 0.710 * lamp(gxW - 0.428 - 0.4 * r_mist, gy - 0.214 + 0.5 * r_mist, 0.540, 0.218, -0.17453);
  fb += 0.571 * lamp(gxW + 0.112 + 0.7 * r_mist, gy - 0.033, 0.450, 0.118, 0.10472);
  fb += 0.510 * lamp(gxW - 0.086 + 0.5 * r_mist, gy + 0.112 + 0.4 * r_mist, 0.099, 0.293, -1.57080);
  fb += 0.531 * lamp(gxW - 0.754 + 0.5 * r_mist, gy + 0.137, 0.540, 0.153, 0.17453);
  fb += 0.054 * exp(-pow(abs(gy - h3 + 0.035) / 0.045, 2.0));
  fb += 0.105 * exp(-pow(abs(gy - h2 - 0.042) / 0.037, 2.0));
  fb -= 0.070 * smoothstep(0.083, 0.128, hx) * exp(-pow(abs(gy - h1 - 0.027) / 0.005, 2.0));
  fb = clamp(fb * r_glb, 0.0, 1.0);
  vec3 sky = sampleSkyGrad(fb);

  // Hill 3 · foreground
  float d3 = gy - h3;
  float eU3 = max(0.203 - 0.492 * smoothstep(0.0, 0.4, hx), 0.003);
  float w3 = smoothstep(0.2, 0.45, hx);
  float rim3 = clamp(0.85 + 0.15 * w3, 0.0, 1.0);
  float deep3 = 0.183 - 0.053 * w3;
  float q3 = smoothstep(0.22, 0.5, hx);
  float d03 = max(0.024 - 1.326 * q3, 0.0);
  float L3 = exp(-1.548 - 0.749 * q3);
  float prof3 = exp(-pow(max(d3 - d03, 0.0) / L3, 1.58));
  float g3v = deep3 + (rim3 - deep3) * prof3;
  float c3 = smoothstep(-eU3, 0.053, d3);

  // Hill 2 · middle
  float d2 = gy - h2;
  float rim2 = clamp(0.252 + 0.893 * smoothstep(-0.42, -0.06, hx) - 0.043 * smoothstep(0.02, 0.18, hx), 0.0, 1.0);
  float deep2 = clamp(0.213 + 0.264 * smoothstep(-0.24, 0.04, hx), 0.0, 1.0);
  float L2 = exp(-2.541 + 1.427 * smoothstep(-0.26, 0.04, hx));
  float T2 = max(0.101 + 0.14 * exp(-pow(abs(hx + 0.16) / 0.3, 2.0)), 0.0);
  float prof2 = exp(-max(d2, 0.0) / L2);
  float g2v = deep2 + (rim2 - deep2) * prof2;
  float gate2 = (1.0 - smoothstep(0.06, 0.17, hx)) * smoothstep(0.0, 0.02, T2);
  float c2 = smoothstep(-0.035, 0.034, d2) * (1.0 - smoothstep(T2 - 0.08, T2, d2)) * gate2;

  // Hill 1 · upper right
  float d1 = gy - h1;
  float rim1 = clamp(0.892 - 0.129 * smoothstep(0.2, 0.45, hx), 0.0, 1.0);
  float deep1 = clamp(0.635 - 0.282 * smoothstep(0.2, 0.45, hx), 0.0, 1.0);
  float L1 = exp(-2.858);
  float T1 = max(0.044 + 0.086 * smoothstep(0.15, 0.3, hx), 0.0);
  float prof1 = exp(-max(d1, 0.0) / L1);
  float g1v = deep1 + (rim1 - deep1) * prof1;
  float gate1 = smoothstep(0.083, 0.128, hx) * smoothstep(0.0, 0.01, T1);
  float c1 = smoothstep(-0.042, 0.041, d1) * (1.0 - smoothstep(T1 - 0.087, T1, d1)) * gate1;

  float C23 = c2 * (1.0 - c3);
  float C13 = c1 * (1.0 - c3) * (1.0 - c2);
  float cov = 1.0 - (1.0 - c3) * (1.0 - c2) * (1.0 - c1);
  float tg = clamp((g3v * c3 + g2v * C23 + g1v * C13) / max(cov, 0.0001), 0.0, 1.0);

  sky = spinCol(sky, r_hs);
  vec3 green = spinCol(sampleGreenGrad(tg), r_hk);
  vec3 col = mix(sky, green, cov);

  // Warm-white 4-pointed star + 4 diagonal rays above the ridges
  float stx = gx - 0.009;
  float sty = gy + 0.206;
  float ssc = cos(r_srot);
  float sss = sin(r_srot);
  float sr = length(vec2(stx, sty));
  float sxa = abs(stx * ssc - sty * sss) * r_sarm;
  float sya = abs(stx * sss + sty * ssc) / r_sarm;
  float shalo = exp(-pow(sr / 0.044, 1.35));
  float shx = exp(-pow(sya / 0.0024, 1.2)) * exp(-pow(sxa / (0.08 * r_sax), 1.5));
  float shy = exp(-pow(sxa / 0.0024, 1.2)) * exp(-pow(sya / (0.08 * r_sax), 1.5));
  float sdia = r_diag * exp(-pow(abs(sxa - sya) / 0.0025, 1.5)) * exp(-pow(sr / 0.045, 1.5));
  float sray = clamp(shx + shy + 0.55 * sdia, 0.0, 1.3);
  float score = exp(-pow(sr / 0.02, 2.0));
  float sglow = exp(-pow(sr / 0.032, 2.0));

  vec3 haloTint = mix(vec3(1.0, 0.60, 0.36), vec3(0.45, 0.86, 1.0), uHoverAsync * 0.6);
  vec3 rayTint  = mix(vec3(1.0, 0.74, 0.44), vec3(0.70, 0.94, 1.0), uHoverAsync * 0.6);
  col = mix(col, haloTint, clamp(shalo * 0.95 * r_sbr, 0.0, 1.0));
  col = mix(col, rayTint, clamp(sray * 1.2 * r_sbr, 0.0, 1.0));
  col = mix(col, vec3(1.0, 1.0, 1.0), clamp((score * 1.2 + sglow * 0.38) * r_sbr, 0.0, 1.0));

  // 4-layer celestial background stars drifting slowly along polar zenith arcs
  float prelum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec2 zenithPole = vec2(0.05, -0.82);
  const float CS[4] = float[4](0.013, 0.022, 0.038, 0.068);
  const float OFF[4] = float[4](17.3, 51.1, 83.7, 127.9);
  const float MULT[4] = float[4](0.62, 0.72, 0.68, 0.55);
  const float RR0[4] = float[4](0.45, 0.62, 0.85, 1.12);
  const float RR1[4] = float[4](0.40, 0.55, 0.82, 1.08);
  const float KSPEED[4] = float[4](0.074, 0.058, 0.044, 0.032);

  for (int k = 0; k < 4; k++) {
    vec2 ch;
    vec2 dpos;
    float sdst;
    evalKeplerOrbitCell(vec2(gx, gy), zenithPole, CS[k], KSPEED[k], t, OFF[k], ch, dpos, sdst);

    float rc = randCell(ch, 3.0);
    float rk = randCell(ch, 4.0);
    float dark = 1.0 - smoothstep(0.14, 0.30, prelum);
    float dens = (0.14 + 2.6 * smoothstep(0.13, 0.72, prelum)) * (1.0 + 0.35 * dark);

    if (randCell(ch, 5.0) < dens * MULT[k]) {
      float cat = randCell(ch, 6.0);
      vec3 dcol = cat < 0.36 ? vec3(1.0, 0.941, 0.878)
                : cat < 0.58 ? vec3(1.0, 0.824, 0.612)
                : cat < 0.74 ? vec3(1.0, 0.706, 0.525)
                : cat < 0.88 ? vec3(1.0, 0.776, 0.816)
                : vec3(0.824, 0.925, 1.0);
      float tw = 0.80 + 0.20 * sin(t * (1.8 + rk * 2.2) + cat * 6.28);
      float rr = (RR0[k] + rc * rc * RR1[k]) / 680.0;
      float dotv = clamp((rr - sdst) / 0.0008, 0.0, 1.0);
      col = mix(col, dcol * (0.86 + 0.14 * rk) * tw, dotv * (0.52 + 0.34 * rk));
    }
  }

  // 35mm film grain
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float g1 = vnoise(vec2(gx, gy) * 620.0 + 2.1);
  float g2 = vnoise(vec2(gx, gy) * 620.0 + 17.3);
  float g3 = vnoise(vec2(gx, gy) * 620.0 + 41.7);
  float g4 = vnoise(vec2(gx * 0.8 - gy * 0.6, gx * 0.6 + gy * 0.8) * 900.0 + 7.7);
  float g5 = vnoise(vec2(gx, gy) * 300.0 + 29.4);
  float gw = 0.22 + 0.18 * smoothstep(0.08, 0.38, lum) + 0.12 * smoothstep(0.38, 0.75, lum) - 0.45 * smoothstep(0.80, 0.97, lum);
  col += ((g1 - 0.5) + 0.35 * (g4 - 0.5) + 0.30 * (g5 - 0.5)) * (0.36 * gw) + (vec3(g2, g2, g3) - 0.5) * (0.12 * gw);

  return col;
}
`;

export const AURORA_FRAG_SRC = wrapSceneFrag(
  AURORA_SCENE_BODY,
  'vec3(0.34, 0.76, 0.58)',
  '0.10',
  '0.24'
);

// ============================================================================
// SCENE 4 · 棱镜丝绸 (Prism / Silk Light Bands)
// Visible silk light rotation + caustic wave shear + inclined celestial stardust tracks
// ============================================================================
const PRISM_SCENE_BODY = `
vec3 evalOpticalScene(vec2 g, vec2 uv, float viewAspect, float t) {
  float gx = g.x;
  float gy = g.y;

  // Poised visible light-field rotation, caustic shearing, and spectral shimmer
  float r_hs    = t * 0.14 + 0.18 * sin(t * 0.38);
  float r_glb   = 1.00 + 0.09 * sin(t * 0.62);
  float r_shift = 0.080 * sin(t * 0.44 + 0.4);
  float r_rot   = -0.06 + 0.18 * sin(t * 0.40);

  float hoverBoost = 1.0 + 0.18 * (uHoverAsync + uHoverX);
  float r_srot  = t * 0.11 + 0.14 * cos(t * 0.76);
  float r_sarm  = 1.0 + 0.09 * sin(t * 0.74);
  float r_diag  = (0.72 + 0.26 * cos(t * 1.18)) * hoverBoost;
  float r_sax   = (1.0 + 0.16 * sin(t * 1.06)) * hoverBoost;
  float r_sbr   = (0.98 + 0.16 * sin(t * 1.44)) * hoverBoost;

  float xScale = mix(1.0, 0.76, smoothstep(0.90, 1.55, viewAspect));
  float gxs = gx * xScale;

  float rc = cos(r_rot);
  float rs = sin(r_rot);
  float bx0 = (gxs + r_shift) * rc - gy * rs;
  float by0 = (gxs + r_shift) * rs + gy * rc;
  // Gentle silk caustic wave shearing
  float bx = bx0 + 0.024 * sin(by0 * 5.0 - t * 0.88);
  float by = by0 + 0.020 * cos(bx0 * 4.6 + t * 0.74);

  // Deep indigo-obsidian canvas + exact 39 oblique prismatic silk Gaussian splats
  vec3 col = vec3(0.115, 0.120, 0.145) + vec3(-0.015, -0.014, -0.024) * bx + vec3(0.002, -0.003, -0.008) * by;
${PRISM_SPLAT_GLSL}
  col = spinCol(clamp(col * r_glb, 0.0, 1.0), r_hs);

  float wingDark = smoothstep(0.58, 1.12, length(vec2(gx * 0.78, gy * 0.92)));
  col = mix(col, vec3(0.024, 0.031, 0.055), wingDark * 0.65);

  // Fine upper 4-pointed star + diagonal diffraction rays
  float stx = gx - 0.001;
  float sty = gy + 0.353;
  float ssc = cos(r_srot);
  float sss = sin(r_srot);
  float sr = length(vec2(stx, sty));
  float sxa = abs(stx * ssc - sty * sss) * r_sarm;
  float sya = abs(stx * sss + sty * ssc) / r_sarm;
  float score = exp(-pow(sr / 0.0065, 2.0));
  float sglow = exp(-pow(sr / 0.018, 2.0));
  float shalo = exp(-pow(sr / 0.035, 1.4));
  float shx = exp(-pow(sya / 0.0012, 1.3)) * exp(-pow(sxa / (0.05 * r_sax), 1.5));
  float shy = exp(-pow(sxa / 0.0012, 1.3)) * exp(-pow(sya / (0.05 * r_sax), 1.5));
  float sd1 = (stx + sty) * 0.70710678;
  float sd2 = (stx - sty) * 0.70710678;
  float sdia = exp(-pow(abs(sd1) / 0.0012, 1.3)) * exp(-pow(abs(sd2) / (0.04 * r_sax), 1.5))
             + exp(-pow(abs(sd2) / 0.0012, 1.3)) * exp(-pow(abs(sd1) / (0.04 * r_sax), 1.5));
  float sray = clamp(shx + shy + 0.7 * r_diag * sdia, 0.0, 1.2);

  vec3 haloTint = mix(vec3(1.0, 0.72, 0.50), vec3(0.55, 0.88, 1.0), uHoverAsync * 0.65);
  vec3 rayTint  = mix(vec3(1.0, 0.86, 0.68), vec3(0.75, 0.94, 1.0), uHoverAsync * 0.65);
  col = mix(col, haloTint, clamp(shalo * 0.55 * r_sbr, 0.0, 1.0));
  col = mix(col, rayTint, clamp(sray * 0.95 * r_sbr, 0.0, 1.0));
  col = mix(col, vec3(1.0, 0.99, 0.97), clamp((score * 1.1 + sglow * 0.65) * r_sbr, 0.0, 1.0));

  // 4-layer colorful stardust cruising slowly along inclined celestial tracks (multi-layer parallax velocities)
  float prelum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec2 trackDir = vec2(0.875, 0.484);
  const float CS[4] = float[4](0.012, 0.021, 0.036, 0.066);
  const float OFF[4] = float[4](17.3, 51.1, 83.7, 127.9);
  const float MULT[4] = float[4](0.60, 0.70, 0.68, 0.55);
  const float RR0[4] = float[4](0.45, 0.62, 0.85, 1.12);
  const float RR1[4] = float[4](0.40, 0.55, 0.82, 1.08);
  const float VEL[4] = float[4](0.048, 0.034, 0.022, 0.013);

  for (int k = 0; k < 4; k++) {
    float cs = CS[k];
    vec2 drift = trackDir * (t * VEL[k]);
    vec2 gp = vec2(gx, gy) - drift;
    vec2 cc = floor(gp / cs);
    vec2 ch = cc + OFF[k];
    float ra = randCell(ch, 1.0);
    float rb = randCell(ch, 2.0);
    float rc = randCell(ch, 3.0);
    float rk = randCell(ch, 4.0);
    float dpx = (cc.x + 0.25 + 0.5 * ra) * cs;
    float dpy = (cc.y + 0.25 + 0.5 * rb) * cs;
    float dark = 1.0 - smoothstep(0.14, 0.30, prelum);
    float dens = (0.24 + 5.4 * smoothstep(0.12, 0.58, prelum)) * (1.0 + 0.20 * dark);

    if (randCell(ch, 5.0) < dens * MULT[k]) {
      float cat = randCell(ch, 6.0);
      vec3 dcol = cat < 0.30 ? vec3(1.0, 0.961, 0.918)
                : cat < 0.50 ? vec3(1.0, 0.824, 0.478)
                : cat < 0.64 ? vec3(1.0, 0.604, 0.333)
                : cat < 0.78 ? vec3(0.498, 0.847, 1.0)
                : cat < 0.88 ? vec3(1.0, 0.714, 0.769)
                : cat < 0.95 ? vec3(0.722, 0.941, 0.627)
                : vec3(0.624, 0.706, 1.0);
      float tw = 0.80 + 0.20 * sin(t * (1.9 + rk * 2.1) + cat * 6.28);
      float rr = (RR0[k] + rc * rc * RR1[k]) / 880.0;
      float sdst = length(gp - vec2(dpx, dpy));
      float dotv = clamp((rr - sdst) / 0.0008, 0.0, 1.0);
      col = mix(col, dcol * (0.84 + 0.16 * rk) * tw, dotv * (0.70 + 0.30 * rk));
    }
  }

  // 35mm film grain
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float g1 = vnoise(vec2(gx, gy) * 620.0 + 2.1);
  float g2 = vnoise(vec2(gx, gy) * 620.0 + 17.3);
  float g3 = vnoise(vec2(gx, gy) * 620.0 + 41.7);
  float g4 = vnoise(vec2(gx * 0.8 - gy * 0.6, gx * 0.6 + gy * 0.8) * 900.0 + 7.7);
  float g5 = vnoise(vec2(gx, gy) * 300.0 + 29.4);
  float gw = 0.22 + 0.12 * smoothstep(0.06, 0.35, lum) + 0.42 * smoothstep(0.35, 0.72, lum) - 0.52 * smoothstep(0.82, 0.97, lum);
  col += ((g1 - 0.5) + 0.32 * (g4 - 0.5) + 0.26 * (g5 - 0.5)) * (0.30 * gw) + (vec3(g2, g2, g3) - 0.5) * (0.11 * gw);

  return col;
}
`;

export const PRISM_FRAG_SRC = wrapSceneFrag(
  PRISM_SCENE_BODY,
  'vec3(0.88, 0.62, 0.38)',
  '0.075',
  '0.20'
);

export const SCENE_FRAG_SOURCES: Record<OpticalSceneId, string> = {
  egg: EGG_FRAG_SRC,
  eclipse: ECLIPSE_FRAG_SRC,
  aurora: AURORA_FRAG_SRC,
  prism: PRISM_FRAG_SRC,
};

// ============================================================================
// 3D KEPLERIAN HELICAL MICRO-STARFIELD ORBITING THE 1PX OPTICAL BEAM
// Unified 90-degree Co-Rotation via the EXACT same `uBeamAngle` + `activePivot`
// ============================================================================
export const HELIX_STAR_VERT_SRC = `#version 300 es
precision highp float;

// aHelix: x=basePhase(0..2pi), y=axisPos(-1..1), z=radius(isotropic), w=keplerOmega(rad/s, ~r^-1.5)
layout(location = 0) in vec4 aHelix;
// aStyle: x=sizePx(1.0..2.2), y=tint(0..1), z=twinklePhase, w=axialDrift
layout(location = 1) in vec4 aStyle;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uReveal;
uniform float uBeamCompress;
uniform float uSpineX;
uniform float uQuiet;
uniform float uTapeFade;
uniform float uBeamAngle;   // EXACT same master angle (0 -> PI/2) as optical field & 1px beam!
uniform float uMorphPulse;
uniform vec2 uAxisPivot;
uniform float uPaletteMix;  // 0 = warm-white/prismatic starlight, 1 = ice-cyan/obsidian-amber starlight
uniform float uSceneIndex;  // subtle tint harmony per scene (0..3)

out vec3 vColor;
out float vAlpha;

void main() {
  float viewAspect = uResolution.x / max(1.0, uResolution.y);
  float c = clamp(uBeamCompress, 0.0, 1.0);
  float rotBlend = clamp(uBeamAngle / 1.5707963, 0.0, 1.0);
  float spineAnchorX = mix(0.5, uSpineX, smoothstep(0.06, 0.72, c));
  vec2 activePivot = vec2(
    mix(spineAnchorX, uAxisPivot.x, smoothstep(0.0, 0.15, rotBlend + uMorphPulse)),
    uAxisPivot.y
  );

  // Activate smoothly as Page 1 scrolls into Page 2 (Thread spine or Tape axis)
  float effectiveCompress = max(c, max(uMorphPulse * 0.92, uTapeFade * 0.98));
  float starPresence = smoothstep(0.10, 0.72, effectiveCompress) * uReveal;

  // Span along the beam adapts seamlessly between vertical viewport height and horizontal viewport width
  float axisSpan = mix(0.62, max(0.62, 0.58 * viewAspect), rotBlend);
  float rawAxis = aHelix.y * axisSpan + uTime * aStyle.w;
  float axialPos = mod(rawAxis + axisSpan, 2.0 * axisSpan) - axisSpan;

  // 3D Cylindrical Keplerian Helix around the 1px optical beam axis:
  // (r * cos(theta), z_along_beam, r * sin(theta)) with inner orbits visibly faster than outer orbits!
  float helixTwist = 5.6;
  float radius = aHelix.z * mix(1.0, 0.86, rotBlend * (1.0 - uMorphPulse));
  float theta = aHelix.x + uTime * aHelix.w + axialPos * helixTwist + uMorphPulse * 0.95;

  float localX = radius * cos(theta);
  float localZ = radius * sin(theta);
  float localY = axialPos;

  // Crisp 3D cylindrical depth foreshortening (front-of-beam bright & sharp, back-of-beam soft & dim)
  float depthNorm = clamp(localZ / max(0.04, radius), -1.0, 1.0); // -1 behind beam, +1 in front
  float persp = 1.0 / (1.0 - localZ * 0.62);
  float projX = localX * persp;
  float projY = localY * (0.94 + 0.06 * persp);

  // Exact clockwise 2D rotation by +uBeamAngle around activePivot (inverse of fragment invRot!)
  float ca = cos(uBeamAngle);
  float sa = sin(uBeamAngle);
  vec2 deltaIso = vec2(
    ca * projX - sa * projY,
    sa * projX + ca * projY
  );

  // Convert isotropic Y-down screen delta to WebGL clip coordinates
  vec2 uv = vec2(
    activePivot.x + deltaIso.x / max(0.001, viewAspect),
    activePivot.y + deltaIso.y
  );
  gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);

  // Ultra-fine crisp pinpoint sizing: 1.0px..2.2px visible core with distinct front/back 3D depth sizing
  float depthScale = 0.76 + 0.40 * (depthNorm * 0.5 + 0.5);
  gl_PointSize = clamp(aStyle.x * 2.2 * depthScale * uDpr, 1.8, 6.6);

  // Scintillation + unmistakable 3D cylindrical depth brightness (front bright, back softly dimmed behind beam)
  float twinkle = 0.74 + 0.26 * sin(uTime * (1.85 + abs(aHelix.w) * 1.9) + aStyle.z);
  float depthBright = 0.24 + 0.76 * smoothstep(-1.0, 1.0, depthNorm);

  // Exponential radial falloff so micro-stars concentrate around the 1px beam & cards stay 100% legible
  float radialFade = exp(-pow(abs(projX) / 0.25, 1.52)) * 0.78 + 0.22 * exp(-pow(abs(projX) / 0.52, 2.0));
  float endFade = 1.0 - smoothstep(axisSpan * 0.84, axisSpan, abs(axialPos));
  float quietDim = mix(1.0, 0.52, uQuiet);
  float morphBoost = 1.0 + 0.28 * uMorphPulse;

  vAlpha = clamp(starPresence * depthBright * twinkle * radialFade * endFade * quietDim * morphBoost * 0.96, 0.0, 1.0);

  // Palette-harmonized micro-star tint (warm-white / ice-cyan / restrained amber)
  float tn = aStyle.y;
  vec3 warmWhite  = vec3(1.00, 0.96, 0.90);
  vec3 iceCyan    = vec3(0.45, 0.88, 1.00);
  vec3 softAmber  = vec3(1.00, 0.64, 0.34);
  vec3 starSilver = vec3(0.88, 0.95, 1.00);

  vec3 refStar = tn < 0.42 ? warmWhite
               : tn < 0.72 ? iceCyan
               : tn < 0.88 ? starSilver
               : softAmber;

  if (uSceneIndex > 1.5 && uSceneIndex < 2.5 && tn >= 0.42 && tn < 0.72) {
    refStar = mix(iceCyan, vec3(0.62, 0.95, 0.78), 0.48);
  }

  vec3 tronStar = tn < 0.36 ? starSilver
                : tn < 0.82 ? iceCyan
                : softAmber;

  vColor = mix(refStar, tronStar, uPaletteMix);
}
`;

export const HELIX_STAR_FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vColor;
in float vAlpha;
out vec4 outColor;

void main() {
  if (vAlpha <= 0.002) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  // Crisp optical pinpoint core + microscopic Airy halo
  float core = exp(-r2 * 5.8);
  float halo = exp(-r2 * 1.9) * 0.38;
  float intensity = clamp(core + halo, 0.0, 1.0);
  vec3 col = mix(vColor, vec3(1.0), core * 0.45);
  outColor = vec4(col, intensity * vAlpha);
}
`;
