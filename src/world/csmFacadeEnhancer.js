/**
 * csmFacadeEnhancer.js
 * --------------------
 * Opt-in PBR architectural shader utilities built on MIT
 * `three-custom-shader-material/vanilla` extending `THREE.MeshStandardMaterial`.
 *
 * Provides:
 * - `createInteriorParallaxWindowMaterial(opts)` — Single-hit ray-box interior
 *   parallax room mapping, Japanese sash/mullion framing, lace curtain/blind
 *   variation, grazing Fresnel reflection, night-gated emissive illumination,
 *   and sill/eave rain-streak AO.
 * - `createWeatheredFacadeMaterial(opts)` — Procedural running-bond mortar
 *   recess AO, roof-eave rain streaks, rising base dampness, world-space
 *   micro-grain breakup, and `uWetness`-driven roughness/albedo modulation.
 * - `applyMicroWeatheringUniforms(mat, sharedUniforms, options)` — Safe live
 *   uniform linking/updating compatible with `materials.js` `sharedUniforms`
 *   (`{ value }` wrappers or raw values) and both CSM and standard materials.
 * - `createMicroWeatheringUniforms(overrides)` — Canonical default uniform bag.
 * - `disposeEnhancedMaterial(mat)` — Standard disposal honoring shared atlases.
 *
 * Compatibility: `three@0.172.0`, hardware WebGL2, and `SwiftShader` fallback.
 * All GLSL strictly avoids `dFdx`/`dFdy`, dynamic loops, inverted `smoothstep`
 * edges, unguarded divisions, and negative `pow` bases.
 */

import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';

export const CSM_SHADER_VERSION = '1.0.0';

export const DEFAULT_WEATHERING_VALUES = Object.freeze({
  uNightMix: 0.0,
  uTime: 0.0,
  uWetness: 0.0,
  uWeatheringStrength: 0.65,
  uMortarDepth: 0.35,
  uRainStreakStrength: 0.24,
  uMicroDetailScale: 1.8,
  uBaseDampHeight: 1.35,
  uRoofLineHeight: 9.0,
});

const SHARED_UNIFORM_KEYS = Object.freeze([
  'uNightMix',
  'uTime',
  'uWetness',
  'uWeatheringStrength',
  'uMortarDepth',
  'uRainStreakStrength',
  'uMicroDetailScale',
  'uBaseDampHeight',
  'uRoofLineHeight',
]);

function isUniformWrapper(val) {
  return val !== null && typeof val === 'object' && 'value' in val;
}

function toColor(input, fallbackHex) {
  if (input instanceof THREE.Color) return input.clone();
  return new THREE.Color(input !== undefined ? input : fallbackHex);
}

function toVector2(input, fx, fy) {
  if (input instanceof THREE.Vector2) return input.clone();
  if (Array.isArray(input) && input.length >= 2) {
    return new THREE.Vector2(Number(input[0]) || fx, Number(input[1]) || fy);
  }
  return new THREE.Vector2(fx, fy);
}

function assignUniformValue(targetUniform, nextValue) {
  if (targetUniform.value instanceof THREE.Color) {
    if (nextValue instanceof THREE.Color) {
      targetUniform.value.copy(nextValue);
    } else {
      targetUniform.value.set(nextValue);
    }
    return;
  }
  if (targetUniform.value instanceof THREE.Vector2) {
    if (nextValue instanceof THREE.Vector2) {
      targetUniform.value.copy(nextValue);
    } else if (Array.isArray(nextValue) && nextValue.length >= 2) {
      targetUniform.value.set(nextValue[0], nextValue[1]);
    }
    return;
  }
  if (targetUniform.value instanceof THREE.Vector3) {
    if (nextValue instanceof THREE.Vector3) {
      targetUniform.value.copy(nextValue);
    } else if (Array.isArray(nextValue) && nextValue.length >= 3) {
      targetUniform.value.set(nextValue[0], nextValue[1], nextValue[2]);
    }
    return;
  }
  targetUniform.value = nextValue;
}

/**
 * Resolve a uniform entry from `overrides` while preserving `{ value }`
 * reference identity so per-frame updates to `sharedUniforms` propagate live.
 */
function resolveUniformEntry(overrides, key, fallbackValue) {
  const entry = overrides?.[key];
  if (entry !== undefined) {
    return isUniformWrapper(entry) ? entry : { value: entry };
  }
  return { value: fallbackValue };
}

/**
 * Create a standalone uniform dictionary for micro-weathering & day/night sync.
 * Compatible with `src/world/materials.js` `sharedUniforms` (`uNightMix`, `uTime`).
 *
 * @param {Record<string, any>} [overrides]
 * @returns {Record<string, { value: any }>}
 */
export function createMicroWeatheringUniforms(overrides = {}) {
  const uniforms = {};
  for (const key of SHARED_UNIFORM_KEYS) {
    uniforms[key] = resolveUniformEntry(overrides, key, DEFAULT_WEATHERING_VALUES[key]);
  }
  return uniforms;
}

/**
 * Deterministic vertex shader shared by CSM architectural enhancers.
 * Computes world position, world normal (with `USE_INSTANCING` support),
 * local position, and UV without relying on `USE_UV` defines.
 */
const ARCH_VERTEX_SHADER = /* glsl */ `
varying vec3 vCsmWorldPos;
varying vec3 vCsmWorldNormal;
varying vec3 vCsmLocalPos;
varying vec2 vCsmUv;

void main() {
  vCsmLocalPos = position;
  vCsmUv = uv;

  vec4 csmLocalPos = vec4(position, 1.0);
  vec3 csmLocalNorm = normal;

  #ifdef USE_INSTANCING
    mat4 csmWorldMat = modelMatrix * instanceMatrix;
  #else
    mat4 csmWorldMat = modelMatrix;
  #endif

  vec4 csmWp = csmWorldMat * csmLocalPos;
  vCsmWorldPos = csmWp.xyz;

  vec3 csmWn = mat3(csmWorldMat) * csmLocalNorm;
  float csmNLen = length(csmWn);
  vCsmWorldNormal = csmNLen > 1e-5 ? (csmWn / csmNLen) : vec3(0.0, 1.0, 0.0);
}
`;

/**
 * Interior parallax window fragment shader (GLSL ES 1.00 / 3.00 / SwiftShader safe).
 * Uses analytic tangent basis (no `dFdx`/`dFdy`) and a single guarded ray-box hit.
 */
const PARALLAX_WINDOW_FRAGMENT_SHADER = /* glsl */ `
uniform float uNightMix;
uniform float uTime;
uniform float uWetness;
uniform float uWeatheringStrength;
uniform float uMortarDepth;
uniform float uRainStreakStrength;
uniform float uMicroDetailScale;
uniform float uBaseDampHeight;
uniform float uRoofLineHeight;

uniform vec2 uRoomGrid;
uniform float uRoomDepth;
uniform float uRoomLightSeed;
uniform float uLitRatio;
uniform float uMullionWidth;
uniform float uCurtainAmount;
uniform float uReflectivity;
uniform float uRoughnessBase;
uniform float uGlassRoughness;
uniform float uUseWorldSpaceUv;
uniform vec3 uMullionColor;
uniform vec3 uInteriorWarmColor;
uniform vec3 uInteriorCoolColor;
uniform vec3 uGlassTintColor;

varying vec3 vCsmWorldPos;
varying vec3 vCsmWorldNormal;
varying vec3 vCsmLocalPos;
varying vec2 vCsmUv;

float csmHash21(vec2 p) {
  vec2 q = fract(p * vec2(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

float csmSafeInv(float v) {
  return 1.0 / (abs(v) > 1e-4 ? v : (v < 0.0 ? -1e-4 : 1e-4));
}

float csmSmoothBand(float x, float edge0, float edge1) {
  return smoothstep(edge0, edge1, x);
}

void main() {
  vec3 wNorm = vCsmWorldNormal;
  float wnLen = length(wNorm);
  wNorm = wnLen > 1e-5 ? (wNorm / wnLen) : vec3(0.0, 0.0, 1.0);

  // Right-handed architectural tangent frame (B always points UP on vertical walls)
  vec3 upRef = abs(wNorm.y) > 0.92 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 tAxis = cross(upRef, wNorm);
  float tLen = length(tAxis);
  tAxis = tLen > 1e-5 ? (tAxis / tLen) : vec3(1.0, 0.0, 0.0);
  vec3 bAxis = normalize(cross(wNorm, tAxis));

  // Select mesh UV or world-space planar projection
  vec2 worldProj = vec2(dot(vCsmWorldPos, tAxis), dot(vCsmWorldPos, bAxis));
  vec2 baseUv = mix(vCsmUv, worldProj, clamp(uUseWorldSpaceUv, 0.0, 1.0));
  vec2 grid = max(uRoomGrid, vec2(1.0));
  vec2 scaledUv = baseUv * grid;
  vec2 cellId = floor(scaledUv);
  vec2 cellUv = fract(scaledUv);

  float cellSeed = csmHash21(cellId + vec2(uRoomLightSeed * 17.3, uRoomLightSeed * 9.7));
  float cellTone = csmHash21(cellId * 1.73 + vec2(13.1, 7.9) + uRoomLightSeed);
  float nightMix = clamp(uNightMix, 0.0, 1.0);
  float wetness = clamp(uWetness, 0.0, 1.0);
  float weatherStr = clamp(uWeatheringStrength, 0.0, 1.0);

  // Outer masonry reveal & anodized sash/mullion mask
  float fw = clamp(uMullionWidth, 0.015, 0.22);
  float outerX = csmSmoothBand(cellUv.x, 0.0, fw * 0.45) * (1.0 - csmSmoothBand(cellUv.x, 1.0 - fw * 0.45, 1.0));
  float outerY = csmSmoothBand(cellUv.y, 0.0, fw * 0.45) * (1.0 - csmSmoothBand(cellUv.y, 1.0 - fw * 0.45, 1.0));
  float insideFrame = outerX * outerY;

  float paneX = csmSmoothBand(cellUv.x, fw * 0.85, fw * 1.15) * (1.0 - csmSmoothBand(cellUv.x, 1.0 - fw * 1.15, 1.0 - fw * 0.85));
  float paneY = csmSmoothBand(cellUv.y, fw * 0.85, fw * 1.15) * (1.0 - csmSmoothBand(cellUv.y, 1.0 - fw * 1.15, 1.0 - fw * 0.85));
  float centerMul = 1.0 - (
    csmSmoothBand(cellUv.x, 0.5 - fw * 0.28, 0.5 - fw * 0.14) *
    (1.0 - csmSmoothBand(cellUv.x, 0.5 + fw * 0.14, 0.5 + fw * 0.28))
  );
  float transomMul = 1.0 - (
    csmSmoothBand(cellUv.y, 0.64 - fw * 0.22, 0.64 - fw * 0.10) *
    (1.0 - csmSmoothBand(cellUv.y, 0.64 + fw * 0.10, 0.64 + fw * 0.22))
  );
  float glassMask = clamp(paneX * paneY * centerMul * transomMul, 0.0, 1.0);
  float mullionMask = clamp(1.0 - glassMask, 0.0, 1.0);

  // Subtle reveal recess AO around window perimeter
  float revealEdge = clamp(1.0 - insideFrame, 0.0, 1.0);
  float sillBand = (1.0 - csmSmoothBand(cellUv.y, 0.0, fw * 1.65)) * outerX;
  float headBand = csmSmoothBand(cellUv.y, 1.0 - fw * 1.65, 1.0) * outerX;

  // View ray from camera into the window volume in tangent space
  vec3 viewVec = vCsmWorldPos - cameraPosition;
  float vDist = length(viewVec);
  vec3 viewDirW = vDist > 1e-4 ? (viewVec / vDist) : -wNorm;
  vec3 rayTS = vec3(dot(viewDirW, tAxis), dot(viewDirW, bAxis), dot(viewDirW, wNorm));
  // Ensure ray points into the room interior (-Z) even at extreme grazing angles
  rayTS.z = min(rayTS.z, -0.05);

  float depth = clamp(uRoomDepth, 0.35, 3.5);
  vec3 pEntry = vec3(cellUv * 2.0 - 1.0, 0.0);

  float hitWallX = rayTS.x > 0.0 ? 1.0 : -1.0;
  float hitWallY = rayTS.y > 0.0 ? 1.0 : -1.0;
  float tx = (hitWallX - pEntry.x) * csmSafeInv(rayTS.x);
  float ty = (hitWallY - pEntry.y) * csmSafeInv(rayTS.y);
  float tz = (-depth - pEntry.z) * csmSafeInv(rayTS.z);

  float tHit = max(0.0, min(tz, min(tx, ty)));
  vec3 hit = pEntry + rayTS * tHit;

  float isBack = step(tz, min(tx, ty) + 1e-4);
  float isFloor = (1.0 - isBack) * step(ty, tx) * step(rayTS.y, 0.0);
  float isCeil = (1.0 - isBack) * step(ty, tx) * (1.0 - step(rayTS.y, 0.0));
  float isSide = clamp(1.0 - isBack - isFloor - isCeil, 0.0, 1.0);

  // Per-cell room palette & lighting temperature
  float isCool = step(0.62, cellTone);
  vec3 roomTint = mix(uInteriorWarmColor, uInteriorCoolColor, isCool);
  vec3 wallBase = mix(vec3(0.42, 0.39, 0.34), vec3(0.32, 0.36, 0.40), isCool);
  wallBase *= (0.86 + 0.24 * cellSeed);

  // Room face shading (ceiling LED strip, back wall shelf/art band, wood/carpet floor)
  vec3 backCol = wallBase * 0.90;
  float shelfBand = (1.0 - csmSmoothBand(hit.y, -0.58, -0.46)) * csmSmoothBand(hit.y, -0.95, -0.85);
  float artPanel = step(0.28, cellSeed) *
    csmSmoothBand(abs(hit.x), 0.14, 0.18) * (1.0 - csmSmoothBand(abs(hit.x), 0.48, 0.52)) *
    csmSmoothBand(hit.y, -0.05, 0.0) * (1.0 - csmSmoothBand(hit.y, 0.42, 0.47));
  backCol = mix(backCol, wallBase * 0.48, shelfBand * 0.72);
  backCol = mix(backCol, mix(vec3(0.65, 0.58, 0.48), roomTint * 0.55, 0.35), artPanel * 0.65);

  vec3 ceilCol = wallBase * 1.12;
  float ledRect = (1.0 - csmSmoothBand(abs(hit.x), 0.38, 0.46)) *
    csmSmoothBand(abs(hit.z + depth * 0.5), 0.0, depth * 0.20) *
    (1.0 - csmSmoothBand(abs(hit.z + depth * 0.5), depth * 0.20, depth * 0.32));
  ceilCol = mix(ceilCol, vec3(0.88, 0.89, 0.92), ledRect * 0.35);

  vec3 floorCol = mix(vec3(0.26, 0.19, 0.14), vec3(0.18, 0.21, 0.25), isCool);
  float plank = 0.92 + 0.08 * sin(hit.x * 16.0);
  floorCol *= plank;

  vec3 sideCol = wallBase * 0.76;

  vec3 interiorCol = backCol * isBack + ceilCol * isCeil + floorCol * isFloor + sideCol * isSide;

  // Box interior depth & corner crease AO
  float depthNorm = clamp(abs(hit.z) / max(depth, 0.25), 0.0, 1.0);
  float depthAo = mix(1.0, 0.46, depthNorm);
  float cornerAoX = mix(0.68, 1.0, 1.0 - csmSmoothBand(abs(hit.x), 0.72, 1.0));
  float cornerAoY = mix(0.72, 1.0, 1.0 - csmSmoothBand(abs(hit.y), 0.72, 1.0));
  interiorCol *= depthAo * cornerAoX * cornerAoY;

  // Optional lace curtain / venetian blind layer
  float curtainFrac = clamp(uCurtainAmount, 0.0, 1.0);
  float hasCurtain = step(1.0 - curtainFrac, csmHash21(cellId + vec2(3.7, 19.3)));
  float pleat = 0.84 + 0.16 * sin(cellUv.x * 46.0 + cellSeed * 6.28);
  float upperBlind = csmSmoothBand(cellUv.y, 0.52 + 0.28 * cellTone, 0.58 + 0.28 * cellTone);
  float sideLace = csmSmoothBand(abs(cellUv.x - 0.5), 0.20, 0.34);
  float drapeMask = hasCurtain * clamp(max(upperBlind, sideLace * 0.85), 0.0, 1.0);
  float curtainAlpha = clamp(drapeMask * 0.62, 0.0, 0.75);
  vec3 curtainCol = vec3(0.76, 0.78, 0.80) * pleat;

  // Grazing Fresnel sky/ground reflection
  float ndotv = clamp(abs(dot(wNorm, -viewDirW)), 0.0, 1.0);
  float fresnel = pow(max(1.0 - ndotv, 0.0), 3.0);
  float reflMix = clamp(mix(uReflectivity * 0.38, uReflectivity * 0.92, fresnel) + wetness * 0.14, 0.0, 0.92);
  float skyBand = csmSmoothBand(cellUv.y, 0.30, 0.70);
  vec3 reflEnv = mix(vec3(0.06, 0.075, 0.095), mix(vec3(0.54, 0.64, 0.76), vec3(0.10, 0.15, 0.26), nightMix), skyBand);

  // Combine interior behind glass + curtain + glass reflection
  vec3 dayInterior = interiorCol * 0.34;
  vec3 glazedCol = mix(dayInterior, curtainCol, curtainAlpha);
  glazedCol = mix(glazedCol, reflEnv * uGlassTintColor, reflMix * (1.0 - curtainAlpha * 0.35));

  // Weathering: mortar edge grime around sash + rain streaks beneath sill
  float streakSeed = csmHash21(vec2(floor(worldProj.x * 5.2 + cellId.x * 1.9), cellId.y));
  float rainFlow = 0.0;
  if (wetness > 0.01) {
    float dropV = fract(cellUv.y * 2.5 + uTime * (0.28 + 0.18 * streakSeed) + streakSeed * 5.0);
    float dropMask = csmSmoothBand(dropV, 0.0, 0.08) * (1.0 - csmSmoothBand(dropV, 0.08, 0.22));
    float dropX = 1.0 - csmSmoothBand(abs(fract(cellUv.x * 9.0 + streakSeed * 4.0) - 0.5), 0.02, 0.14);
    rainFlow = dropMask * dropX * wetness * glassMask;
  }
  float streakFade = (1.0 - csmSmoothBand(cellUv.y, 0.0, 0.72)) * (0.45 + 0.55 * streakSeed);
  float rainAo = clamp(uRainStreakStrength * weatherStr * streakFade * (0.55 + 0.65 * wetness), 0.0, 0.55);
  float mortarAo = clamp(uMortarDepth * weatherStr * (revealEdge * 0.65 + sillBand * 0.45 + headBand * 0.35), 0.0, 0.62);

  // Mullion & sash frame color with weathering
  vec3 frameCol = uMullionColor * (1.0 - 0.22 * wetness) * (1.0 - rainAo * 0.45);
  frameCol *= mix(1.0, 0.64, revealEdge);

  vec3 finalRgb = mix(frameCol, glazedCol, glassMask);
  finalRgb = mix(finalRgb, finalRgb * 1.18 + vec3(0.06), rainFlow * 0.55);

  // Strictly night-gated interior emissive (zero neon glow in daylight)
  float isLit = step(1.0 - clamp(uLitRatio, 0.0, 1.0), cellSeed);
  float ceilingBoost = isCeil * ledRect * 1.35;
  float interiorGlowMask = glassMask * isLit * nightMix * (1.0 - curtainAlpha * 0.45);
  vec3 nightGlow = roomTint * (interiorCol * 1.35 + vec3(ceilingBoost)) * interiorGlowMask * 0.92;

  // Base tint multiplication honors Material.color and optional map
  csm_DiffuseColor = vec4(csm_DiffuseColor.rgb * finalRgb, csm_DiffuseColor.a);
  csm_Emissive = emissive + nightGlow;

  // Roughness: crisp glossy glazing vs brushed metallic mullions vs wet glass
  float targetRough = mix(uRoughnessBase, uGlassRoughness, glassMask);
  targetRough = mix(targetRough, 0.04, wetness * 0.55 * glassMask);
  csm_Roughness = clamp(targetRough, 0.03, 0.98);

  // CSM AO: 0.0 = unoccluded, 1.0 = fully occluded
  float windowRecessAo = clamp(max(mortarAo, rainAo * (1.0 - glassMask * 0.6)), 0.0, 0.72);
  csm_AO = max(csm_AO, windowRecessAo);
}
`;

/**
 * Weathered architectural facade fragment shader (GLSL ES 1.00 / 3.00 / SwiftShader safe).
 * Adds running-bond mortar recess AO, roof-eave rain streaks, rising base dampness,
 * world-space micro-detail grain, and wet-weather roughness/albedo cues.
 */
const WEATHERED_FACADE_FRAGMENT_SHADER = /* glsl */ `
uniform float uNightMix;
uniform float uTime;
uniform float uWetness;
uniform float uWeatheringStrength;
uniform float uMortarDepth;
uniform float uRainStreakStrength;
uniform float uMicroDetailScale;
uniform float uBaseDampHeight;
uniform float uRoofLineHeight;

uniform vec2 uMortarScale;
uniform float uMortarWidth;
uniform vec3 uMortarColor;
uniform float uRoughnessBase;

varying vec3 vCsmWorldPos;
varying vec3 vCsmWorldNormal;
varying vec3 vCsmLocalPos;
varying vec2 vCsmUv;

float csmHash21(vec2 p) {
  vec2 q = fract(p * vec2(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

float csmValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = csmHash21(i);
  float b = csmHash21(i + vec2(1.0, 0.0));
  float c = csmHash21(i + vec2(0.0, 1.0));
  float d = csmHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec3 wNorm = vCsmWorldNormal;
  float wnLen = length(wNorm);
  wNorm = wnLen > 1e-5 ? (wNorm / wnLen) : vec3(0.0, 1.0, 0.0);

  vec3 upRef = abs(wNorm.y) > 0.92 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 tAxis = cross(upRef, wNorm);
  float tLen = length(tAxis);
  tAxis = tLen > 1e-5 ? (tAxis / tLen) : vec3(1.0, 0.0, 0.0);
  vec3 bAxis = normalize(cross(wNorm, tAxis));

  float horizCoord = dot(vCsmWorldPos, tAxis);
  float vertCoord = vCsmWorldPos.y;
  float isVerticalWall = 1.0 - smoothstep(0.55, 0.85, abs(wNorm.y));

  float wetness = clamp(uWetness, 0.0, 1.0);
  float weatherStr = clamp(uWeatheringStrength, 0.0, 1.0);
  float microScale = max(uMicroDetailScale, 0.2);

  // Running-bond mortar / precast panel seams
  vec2 mUv = vec2(horizCoord, dot(vCsmWorldPos, bAxis)) * max(uMortarScale, vec2(0.1));
  float rowIdx = floor(mUv.y);
  mUv.x += mod(rowIdx, 2.0) * 0.5;
  vec2 mCell = fract(mUv);
  vec2 mId = floor(mUv);

  float mw = clamp(uMortarWidth, 0.01, 0.20);
  float edgeX = smoothstep(0.0, mw, mCell.x) * (1.0 - smoothstep(1.0 - mw, 1.0, mCell.x));
  float edgeY = smoothstep(0.0, mw, mCell.y) * (1.0 - smoothstep(1.0 - mw, 1.0, mCell.y));
  float blockMask = mix(1.0, edgeX * edgeY, isVerticalWall);
  float mortarMask = clamp(1.0 - blockMask, 0.0, 1.0);

  // Subtle per-block tonal breakup + multi-scale grain
  float blockVar = 0.90 + 0.20 * csmHash21(mId);
  float grainCoarse = csmValueNoise(vec2(horizCoord, vertCoord) * microScale * 0.65);
  float grainFine = csmValueNoise(vec2(horizCoord, vertCoord) * microScale * 2.8);
  float microGrain = mix(grainCoarse, grainFine, 0.42);

  // Roof-eave rain streaks descending vertically on walls
  float streakBand = csmValueNoise(vec2(horizCoord * 1.85, vertCoord * 0.14));
  float distFromRoof = max(uRoofLineHeight - vertCoord, 0.0);
  float roofFalloff = 1.0 - smoothstep(0.0, 3.2, distFromRoof);
  float rainStreak = isVerticalWall * weatherStr * uRainStreakStrength *
    clamp(roofFalloff * (0.35 + 0.85 * streakBand) + wetness * 0.22 * streakBand, 0.0, 1.0);

  // Rising ground splashback dampness near y = 0
  float dampHeight = max(uBaseDampHeight, 0.25);
  float baseDampMask = isVerticalWall * (1.0 - smoothstep(0.0, dampHeight, max(vCsmLocalPos.y, 0.0)));
  float baseDamp = clamp(baseDampMask * (0.28 + 0.55 * wetness) * weatherStr, 0.0, 0.72);

  vec3 baseRgb = csm_DiffuseColor.rgb * mix(1.0, blockVar, 0.55 * isVerticalWall);
  baseRgb *= mix(0.88, 1.08, microGrain);
  baseRgb = mix(baseRgb, uMortarColor, mortarMask * clamp(uMortarDepth, 0.0, 1.0) * 0.85);
  baseRgb *= (1.0 - rainStreak * 0.38);
  baseRgb *= (1.0 - baseDamp * 0.36);
  // Subtle wet darkening across exposed surfaces
  baseRgb *= mix(1.0, 0.74, wetness * (0.45 + 0.55 * (1.0 - isVerticalWall)));

  // Roughness modulation (rougher in mortar seams, smoother when wet)
  float baseRough = clamp(uRoughnessBase + (microGrain - 0.5) * 0.18, 0.15, 0.98);
  float mortarRough = mix(baseRough, 0.96, mortarMask * clamp(uMortarDepth, 0.0, 1.0));
  float wetRough = mix(mortarRough, 0.24, clamp(wetness * 0.65 + baseDamp * 0.35, 0.0, 0.85));

  // Ambient occlusion: mortar recess + rain streaks + base damp crease
  float combinedAo = clamp(
    mortarMask * clamp(uMortarDepth, 0.0, 1.0) * 0.52 +
    rainStreak * 0.42 +
    baseDamp * 0.28,
    0.0,
    0.78
  );

  // Respect existing material emissive with slight night dimming if desired
  float nightScale = mix(1.0, 0.95, clamp(uNightMix, 0.0, 1.0));
  csm_DiffuseColor = vec4(baseRgb * nightScale, csm_DiffuseColor.a);
  csm_Roughness = wetRough;
  csm_AO = max(csm_AO, combinedAo);
}
`;

function buildMaterialBaseOptions(opts, defaults) {
  const baseOpts = {
    color: opts.color !== undefined ? opts.color : defaults.color,
    roughness: opts.roughness !== undefined ? opts.roughness : defaults.roughness,
    metalness: opts.metalness !== undefined ? opts.metalness : defaults.metalness,
    side: opts.side !== undefined ? opts.side : THREE.FrontSide,
    transparent: opts.transparent !== undefined ? opts.transparent : false,
    opacity: opts.opacity !== undefined ? opts.opacity : 1.0,
    vertexColors: opts.vertexColors !== undefined ? opts.vertexColors : false,
  };
  if (opts.map) baseOpts.map = opts.map;
  if (opts.normalMap) baseOpts.normalMap = opts.normalMap;
  if (opts.roughnessMap) baseOpts.roughnessMap = opts.roughnessMap;
  if (opts.aoMap) baseOpts.aoMap = opts.aoMap;
  if (opts.emissive !== undefined) baseOpts.emissive = opts.emissive;
  if (opts.emissiveIntensity !== undefined) baseOpts.emissiveIntensity = opts.emissiveIntensity;
  if (opts.polygonOffset !== undefined) baseOpts.polygonOffset = opts.polygonOffset;
  if (opts.polygonOffsetFactor !== undefined) baseOpts.polygonOffsetFactor = opts.polygonOffsetFactor;
  if (opts.polygonOffsetUnits !== undefined) baseOpts.polygonOffsetUnits = opts.polygonOffsetUnits;
  return baseOpts;
}

/**
 * Create an opt-in CSM `MeshStandardMaterial` featuring single-hit ray-box
 * interior parallax rooms, Japanese sash/mullion framing, lace curtains,
 * grazing Fresnel sky reflections, night-gated emissive lighting, and
 * micro-weathering rain-streak AO.
 *
 * @param {object} [opts]
 * @returns {THREE.MeshStandardMaterial & { uniforms: Record<string, { value: any }> }}
 */
export function createInteriorParallaxWindowMaterial(opts = {}) {
  const shared = opts.sharedUniforms || {};
  const baseUniforms = createMicroWeatheringUniforms({
    ...shared,
    ...(opts.nightMix !== undefined ? { uNightMix: opts.nightMix } : {}),
    ...(opts.time !== undefined ? { uTime: opts.time } : {}),
    ...(opts.wetness !== undefined ? { uWetness: opts.wetness } : {}),
    ...(opts.weatheringStrength !== undefined ? { uWeatheringStrength: opts.weatheringStrength } : {}),
    ...(opts.mortarDepth !== undefined ? { uMortarDepth: opts.mortarDepth } : {}),
    ...(opts.rainStreakStrength !== undefined ? { uRainStreakStrength: opts.rainStreakStrength } : {}),
    ...(opts.microDetailScale !== undefined ? { uMicroDetailScale: opts.microDetailScale } : {}),
    ...(opts.baseDampHeight !== undefined ? { uBaseDampHeight: opts.baseDampHeight } : {}),
    ...(opts.roofLineHeight !== undefined ? { uRoofLineHeight: opts.roofLineHeight } : {}),
  });

  const uniforms = {
    ...baseUniforms,
    uRoomGrid: { value: toVector2(opts.roomGrid, 1.0, 1.0) },
    uRoomDepth: { value: opts.roomDepth !== undefined ? opts.roomDepth : 1.35 },
    uRoomLightSeed: { value: opts.roomLightSeed !== undefined ? opts.roomLightSeed : 0.42 },
    uLitRatio: { value: opts.litRatio !== undefined ? opts.litRatio : 0.48 },
    uMullionWidth: { value: opts.mullionWidth !== undefined ? opts.mullionWidth : 0.065 },
    uCurtainAmount: { value: opts.curtainAmount !== undefined ? opts.curtainAmount : 0.42 },
    uReflectivity: { value: opts.reflectivity !== undefined ? opts.reflectivity : 0.62 },
    uRoughnessBase: { value: opts.frameRoughness !== undefined ? opts.frameRoughness : 0.44 },
    uGlassRoughness: { value: opts.glassRoughness !== undefined ? opts.glassRoughness : 0.08 },
    uUseWorldSpaceUv: { value: opts.useWorldSpaceUv ? 1.0 : 0.0 },
    uMullionColor: { value: toColor(opts.mullionColor, '#2d3138') },
    uInteriorWarmColor: { value: toColor(opts.interiorWarmColor, '#ffd089') },
    uInteriorCoolColor: { value: toColor(opts.interiorCoolColor, '#c8e4ff') },
    uGlassTintColor: { value: toColor(opts.glassTintColor, '#d8e6f2') },
  };

  const baseOpts = buildMaterialBaseOptions(opts, {
    color: 0xffffff,
    roughness: opts.glassRoughness !== undefined ? opts.glassRoughness : 0.08,
    metalness: opts.metalness !== undefined ? opts.metalness : 0.12,
  });

  const cacheVariant = opts.cacheKeySuffix ? `-${opts.cacheKeySuffix}` : '';
  const mat = new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: ARCH_VERTEX_SHADER,
    fragmentShader: PARALLAX_WINDOW_FRAGMENT_SHADER,
    uniforms,
    cacheKey: () => `csm-parallax-window-v${CSM_SHADER_VERSION}${cacheVariant}`,
    ...baseOpts,
  });

  mat.name = opts.name || 'CSMInteriorParallaxWindow';
  mat.userData.csmType = 'interior-parallax-window';
  mat.userData.csmVersion = CSM_SHADER_VERSION;
  mat.userData.csmOwnedTextures = [];

  if (opts.sharedUniforms) {
    applyMicroWeatheringUniforms(mat, opts.sharedUniforms);
  }

  return mat;
}

/**
 * Create an opt-in CSM `MeshStandardMaterial` for architectural walls with
 * procedural mortar seams, eave rain-streak AO, rising base dampness, and
 * `uWetness` roughness/albedo modulation.
 *
 * @param {object} [opts]
 * @returns {THREE.MeshStandardMaterial & { uniforms: Record<string, { value: any }> }}
 */
export function createWeatheredFacadeMaterial(opts = {}) {
  const shared = opts.sharedUniforms || {};
  const baseUniforms = createMicroWeatheringUniforms({
    ...shared,
    ...(opts.nightMix !== undefined ? { uNightMix: opts.nightMix } : {}),
    ...(opts.time !== undefined ? { uTime: opts.time } : {}),
    ...(opts.wetness !== undefined ? { uWetness: opts.wetness } : {}),
    ...(opts.weatheringStrength !== undefined ? { uWeatheringStrength: opts.weatheringStrength } : {}),
    ...(opts.mortarDepth !== undefined ? { uMortarDepth: opts.mortarDepth } : {}),
    ...(opts.rainStreakStrength !== undefined ? { uRainStreakStrength: opts.rainStreakStrength } : {}),
    ...(opts.microDetailScale !== undefined ? { uMicroDetailScale: opts.microDetailScale } : {}),
    ...(opts.baseDampHeight !== undefined ? { uBaseDampHeight: opts.baseDampHeight } : {}),
    ...(opts.roofLineHeight !== undefined ? { uRoofLineHeight: opts.roofLineHeight } : {}),
  });

  const uniforms = {
    ...baseUniforms,
    uMortarScale: { value: toVector2(opts.mortarScale, 0.85, 2.1) },
    uMortarWidth: { value: opts.mortarWidth !== undefined ? opts.mortarWidth : 0.045 },
    uMortarColor: { value: toColor(opts.mortarColor, '#4e5054') },
    uRoughnessBase: { value: opts.roughness !== undefined ? opts.roughness : 0.82 },
  };

  const baseOpts = buildMaterialBaseOptions(opts, {
    color: 0xc8c6c0,
    roughness: opts.roughness !== undefined ? opts.roughness : 0.82,
    metalness: opts.metalness !== undefined ? opts.metalness : 0.04,
  });

  const cacheVariant = opts.cacheKeySuffix ? `-${opts.cacheKeySuffix}` : '';
  const mat = new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: ARCH_VERTEX_SHADER,
    fragmentShader: WEATHERED_FACADE_FRAGMENT_SHADER,
    uniforms,
    cacheKey: () => `csm-weathered-facade-v${CSM_SHADER_VERSION}${cacheVariant}`,
    ...baseOpts,
  });

  mat.name = opts.name || 'CSMWeatheredFacade';
  mat.userData.csmType = 'weathered-facade';
  mat.userData.csmVersion = CSM_SHADER_VERSION;
  mat.userData.csmOwnedTextures = [];

  if (opts.sharedUniforms) {
    applyMicroWeatheringUniforms(mat, opts.sharedUniforms);
  }

  return mat;
}

/**
 * Link or update micro-weathering & environment uniforms on a material.
 *
 * - Accepts `{ uNightMix: { value: 0.4 }, uTime: { value: 12.0 } }` (links
 *   the `{ value }` reference directly for zero-overhead live sync!) OR plain
 *   values `{ uNightMix: 0.4, uTime: 12.0 }` (mutates existing `.value` in place).
 * - Safely supports both `CustomShaderMaterial` instances (updating
 *   `mat.uniforms`) and plain `THREE.MeshStandardMaterial` instances (recording
 *   uniform links in `mat.userData.csmWeatheringUniforms` and attaching a
 *   non-destructive `onBeforeCompile` hook only if requested via
 *   `options.attachHook`).
 *
 * @param {THREE.Material | null | undefined} mat
 * @param {Record<string, any> | null | undefined} sharedUniforms
 * @param {{ attachHook?: boolean }} [options]
 * @returns {THREE.Material | null | undefined}
 */
export function applyMicroWeatheringUniforms(mat, sharedUniforms, options = {}) {
  if (!mat || !sharedUniforms || typeof sharedUniforms !== 'object') {
    return mat;
  }

  const target =
    mat.uniforms && typeof mat.uniforms === 'object'
      ? mat.uniforms
      : mat.userData.csmWeatheringUniforms || (mat.userData.csmWeatheringUniforms = {});

  let linkedAny = false;

  for (const key of Object.keys(sharedUniforms)) {
    const incoming = sharedUniforms[key];
    if (incoming === undefined) continue;

    if (isUniformWrapper(incoming)) {
      target[key] = incoming;
      linkedAny = true;
    } else if (target[key] && isUniformWrapper(target[key])) {
      assignUniformValue(target[key], incoming);
      linkedAny = true;
    } else {
      target[key] = { value: incoming };
      linkedAny = true;
    }
  }

  // Keep CSM internal reference table aligned if this material uses CSM
  if (mat.__csm && mat.uniforms && mat.__csm.uniforms !== mat.uniforms) {
    mat.__csm.uniforms = mat.uniforms;
  }

  // Also record metadata so tooling / tests can inspect bound uniform keys
  mat.userData.csmWeatheringKeys = Object.keys(target);

  if (options.attachHook && !mat.uniforms && !mat.userData.csmWeatheringHookAttached) {
    const prevOnBeforeCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prevOnBeforeCompile === 'function') {
        prevOnBeforeCompile.call(mat, shader, renderer);
      }
      const linked = mat.userData.csmWeatheringUniforms;
      if (linked && shader?.uniforms) {
        for (const key of Object.keys(linked)) {
          shader.uniforms[key] = linked[key];
        }
      }
    };
    mat.userData.csmWeatheringHookAttached = true;
    mat.needsUpdate = true;
  }

  if (linkedAny) {
    mat.userData.csmWeatheringApplied = true;
  }

  return mat;
}

/**
 * Safely dispose an enhanced material and any textures explicitly recorded
 * under `mat.userData.csmOwnedTextures` without touching shared atlases.
 *
 * @param {THREE.Material | null | undefined} mat
 */
export function disposeEnhancedMaterial(mat) {
  if (!mat) return;
  const owned =
    mat.userData && Array.isArray(mat.userData.csmOwnedTextures) ? mat.userData.csmOwnedTextures : [];
  for (const tex of owned) {
    if (tex && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }
  if (mat.userData) {
    mat.userData.csmOwnedTextures = [];
  }
  if (typeof mat.dispose === 'function') {
    mat.dispose();
  }
}
