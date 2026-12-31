/**
 * sanoBotanicals.js
 * -----------------
 * Procedural Japanese urban & temple botanical generator inspired by
 * @dgreenheck/ez-tree parameter presets and real Sano City photographs:
 *   - t05501.jpg          : Sano Station North Plaza sculpted black pine (仕立松) & zelkova
 *   - t05701.jpg          : Ekimae-dori upright pruned boulevard zelkova & clipped camellia planters
 *   - t05518.jpg          : Shiroyama Park multi-trunk cherry (桜) & sloped black pines
 *   - Soshu-ji_Temple.JPG : Sano Yakuyoke Daishi niwaki pines, temple shade trees & clipped azalea banks
 *
 * Pure Three.js, zero external network assets, deterministic seeded RNG.
 * All 5 signature Sano species share a single 512x512 multi-species botanical
 * alpha-cutout atlas (CanvasTexture) and vertex-colored bark geometry so a
 * mixed forest/streetscape renders in exactly **2 draw calls total**:
 *   1. 1 bark mesh (100% outward-wound, flipped: 0)
 *   2. 1 alpha-cutout botanical card mesh (alphaTest: 0.44, DoubleSide)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ============================================================================
// Species Registry & @dgreenheck/ez-tree Compatible Parameter Presets
// ============================================================================

export const SANO_SPECIES_IDS = Object.freeze({
  BOULEVARD_PRUNED_ZELKOVA: 'boulevard_pruned_zelkova',
  NIWAKI_BLACK_PINE: 'niwaki_black_pine',
  SHIROYAMA_SAKURA: 'shiroyama_sakura',
  TEMPLE_MATURE_ZELKOVA: 'temple_mature_zelkova',
  CLIPPED_CAMELLIA_HEDGE: 'clipped_camellia_hedge',
});

/**
 * Optional @dgreenheck/ez-tree parameter preset mirrors for Sano species.
 * Pure data — does not require `@dgreenheck/ez-tree` to be installed at runtime.
 */
export const EZ_TREE_PRESETS = Object.freeze({
  [SANO_SPECIES_IDS.BOULEVARD_PRUNED_ZELKOVA]: {
    type: 'deciduous',
    seed: 101,
    bark: { type: 'elm', tint: 0x76726b, flatShading: false, textured: true },
    branch: {
      levels: 3,
      angle: { 1: 22, 2: 18, 3: 24 },
      children: { 0: 7, 1: 3, 2: 2 },
      gnarliness: { 0: 0.06, 1: 0.08, 2: 0.1, 3: 0.06 },
      length: { 0: 2.7, 1: 2.45, 2: 1.05, 3: 0.55 },
      radius: { 0: 0.22, 1: 0.085, 2: 0.036, 3: 0.015 },
      taper: { 0: 0.6, 1: 0.38, 2: 0.45, 3: 0.45 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.35 },
    },
    leaves: { type: 'zelkova', count: 14, size: 1.15, alphaTest: 0.44, tint: 0xaec87c },
  },
  [SANO_SPECIES_IDS.NIWAKI_BLACK_PINE]: {
    type: 'evergreen',
    seed: 202,
    bark: { type: 'pine', tint: 0x625044, flatShading: false, textured: true },
    branch: {
      levels: 3,
      angle: { 1: 74, 2: 46, 3: 32 },
      children: { 0: 7, 1: 3, 2: 2 },
      gnarliness: { 0: 0.28, 1: 0.22, 2: 0.18, 3: 0.12 },
      length: { 0: 3.45, 1: 1.75, 2: 0.72, 3: 0.32 },
      radius: { 0: 0.26, 1: 0.095, 2: 0.042, 3: 0.018 },
      taper: { 0: 0.3, 1: 0.42, 2: 0.48, 3: 0.5 },
      force: { direction: { x: 0, y: -0.05, z: 0 }, strength: 0.08 },
    },
    leaves: { type: 'black_pine', count: 38, size: 0.78, alphaTest: 0.44, tint: 0x4b6c40 },
  },
  [SANO_SPECIES_IDS.SHIROYAMA_SAKURA]: {
    type: 'deciduous',
    seed: 303,
    bark: { type: 'cherry', tint: 0x5c4f52, flatShading: false, textured: true },
    branch: {
      levels: 3,
      angle: { 1: 34, 2: 42, 3: 36 },
      children: { 0: 5, 1: 4, 2: 3 },
      gnarliness: { 0: 0.14, 1: 0.18, 2: 0.16, 3: 0.1 },
      length: { 0: 2.85, 1: 2.25, 2: 1.35, 3: 0.75 },
      radius: { 0: 0.18, 1: 0.095, 2: 0.045, 3: 0.018 },
      taper: { 0: 0.55, 1: 0.48, 2: 0.45, 3: 0.45 },
      force: { direction: { x: 0, y: 0.25, z: 0 }, strength: 0.12 },
    },
    leaves: { type: 'sakura', count: 44, size: 1.32, alphaTest: 0.44, tint: 0xf7e3ea },
  },
  [SANO_SPECIES_IDS.TEMPLE_MATURE_ZELKOVA]: {
    type: 'deciduous',
    seed: 404,
    bark: { type: 'zelkova', tint: 0x6b6256, flatShading: false, textured: true },
    branch: {
      levels: 3,
      angle: { 1: 34, 2: 36, 3: 32 },
      children: { 0: 7, 1: 4, 2: 3 },
      gnarliness: { 0: 0.08, 1: 0.14, 2: 0.15, 3: 0.1 },
      length: { 0: 3.7, 1: 3.3, 2: 2.1, 3: 1.05 },
      radius: { 0: 0.48, 1: 0.19, 2: 0.082, 3: 0.028 },
      taper: { 0: 0.62, 1: 0.46, 2: 0.42, 3: 0.44 },
      force: { direction: { x: 0, y: 0.6, z: 0 }, strength: 0.2 },
    },
    leaves: { type: 'zelkova', count: 52, size: 1.65, alphaTest: 0.44, tint: 0x7b9154 },
  },
  [SANO_SPECIES_IDS.CLIPPED_CAMELLIA_HEDGE]: {
    type: 'shrub',
    seed: 505,
    bark: { type: 'shrub', tint: 0x564637, flatShading: false, textured: true },
    branch: {
      levels: 2,
      angle: { 1: 38, 2: 45 },
      children: { 0: 6, 1: 3 },
      gnarliness: { 0: 0.16, 1: 0.14 },
      length: { 0: 0.52, 1: 0.28 },
      radius: { 0: 0.026, 1: 0.012 },
      taper: { 0: 0.5, 1: 0.45 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.15 },
    },
    leaves: { type: 'camellia', count: 48, size: 0.46, alphaTest: 0.44, tint: 0x627d42 },
  },
});

// 2x2 Atlas UV quadrants (CanvasTexture flipY = true: top-left canvas -> v in [0.5, 1.0]).
// Safe inset padding eliminates bilinear/mipmap bleed across neighboring species tiles.
const ATLAS_PAD = 0.016;
const ATLAS_QUADRANTS = Object.freeze({
  zelkova:  { u0: 0.0 + ATLAS_PAD, v0: 0.5 + ATLAS_PAD, u1: 0.5 - ATLAS_PAD, v1: 1.0 - ATLAS_PAD },
  pine:     { u0: 0.5 + ATLAS_PAD, v0: 0.5 + ATLAS_PAD, u1: 1.0 - ATLAS_PAD, v1: 1.0 - ATLAS_PAD },
  sakura:   { u0: 0.0 + ATLAS_PAD, v0: 0.0 + ATLAS_PAD, u1: 0.5 - ATLAS_PAD, v1: 0.5 - ATLAS_PAD },
  camellia: { u0: 0.5 + ATLAS_PAD, v0: 0.0 + ATLAS_PAD, u1: 1.0 - ATLAS_PAD, v1: 0.5 - ATLAS_PAD },
});

// ============================================================================
// Deterministic RNG & Math Helpers
// ============================================================================

function makeRng(seed = 1) {
  let s = (Math.floor(seed) | 0) >>> 0;
  if (s === 0) s = 0x6d2b79f5;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgbLinear(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function safeNormalize(v, fallbackX = 0, fallbackY = 1, fallbackZ = 0) {
  const l = v.length();
  if (!Number.isFinite(l) || l < 1e-6) {
    v.set(fallbackX, fallbackY, fallbackZ);
  } else {
    v.multiplyScalar(1 / l);
  }
  return v;
}

// ============================================================================
// Outward-Wound Geometry Builder (Guaranteed flipped: 0)
// ============================================================================

function createAccumulator() {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
  };
}

function finalizeAccumulator(acc) {
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(acc.positions.length);
  const nrm = new Float32Array(acc.normals.length);
  const uv = new Float32Array(acc.uvs.length);
  const col = new Float32Array(acc.colors.length);

  for (let i = 0; i < acc.positions.length; i++) {
    const pv = acc.positions[i];
    const nv = acc.normals[i];
    pos[i] = Number.isFinite(pv) ? pv : 0;
    nrm[i] = Number.isFinite(nv) ? nv : 0;
  }
  for (let i = 0; i < acc.uvs.length; i++) {
    uv[i] = Number.isFinite(acc.uvs[i]) ? acc.uvs[i] : 0;
  }
  for (let i = 0; i < acc.colors.length; i++) {
    col[i] = Number.isFinite(acc.colors[i]) ? acc.colors[i] : 1;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _triN = new THREE.Vector3();
const _avgOut = new THREE.Vector3();

/**
 * Emits a single triangle into `acc`, guaranteeing outward winding relative to `outDir`.
 */
function pushOutwardTri(
  acc,
  a, b, c,
  nA, nB, nC,
  uvA, uvB, uvC,
  cA, cB, cC,
  outDir = null
) {
  _e1.subVectors(b, a);
  _e2.subVectors(c, a);
  _triN.crossVectors(_e1, _e2);
  if (_triN.lengthSq() < 1e-12) return;

  if (outDir) {
    _avgOut.copy(outDir);
  } else {
    _avgOut.copy(nA).add(nB).add(nC);
  }

  const flip = _triN.dot(_avgOut) < 0;
  const v0 = a;
  const v1 = flip ? c : b;
  const v2 = flip ? b : c;
  const nn0 = nA;
  const nn1 = flip ? nC : nB;
  const nn2 = flip ? nB : nC;
  const t0 = uvA;
  const t1 = flip ? uvC : uvB;
  const t2 = flip ? uvB : uvC;
  const k0 = cA;
  const k1 = flip ? cC : cB;
  const k2 = flip ? cB : cC;

  acc.positions.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
  acc.normals.push(nn0.x, nn0.y, nn0.z, nn1.x, nn1.y, nn1.z, nn2.x, nn2.y, nn2.z);
  acc.uvs.push(t0[0], t0[1], t1[0], t1[1], t2[0], t2[1]);
  acc.colors.push(k0[0], k0[1], k0[2], k1[0], k1[1], k1[2], k2[0], k2[1], k2[2]);
}

/**
 * Computes rotation-minimizing (Bishop) frames along a polyline of THREE.Vector3 points.
 */
function computeBishopFrames(points) {
  const n = points.length;
  const tangents = new Array(n);
  const normals = new Array(n);
  const binormals = new Array(n);

  for (let i = 0; i < n; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(points[1], points[0]);
    else if (i === n - 1) t.subVectors(points[n - 1], points[n - 2]);
    else t.subVectors(points[i + 1], points[i - 1]);
    safeNormalize(t, 0, 1, 0);
    tangents[i] = t;
  }

  const ref = Math.abs(tangents[0].y) < 0.92
    ? new THREE.Vector3(0, 1, 0)
    : new THREE.Vector3(1, 0, 0);
  const n0 = new THREE.Vector3().crossVectors(tangents[0], ref);
  safeNormalize(n0, 1, 0, 0);
  normals[0] = n0;
  binormals[0] = new THREE.Vector3().crossVectors(tangents[0], n0).normalize();

  const rotQ = new THREE.Quaternion();
  for (let i = 1; i < n; i++) {
    rotQ.setFromUnitVectors(tangents[i - 1], tangents[i]);
    const ni = normals[i - 1].clone().applyQuaternion(rotQ);
    // Re-orthogonalize against tangents[i]
    ni.addScaledVector(tangents[i], -ni.dot(tangents[i]));
    safeNormalize(ni, 1, 0, 0);
    normals[i] = ni;
    binormals[i] = new THREE.Vector3().crossVectors(tangents[i], ni).normalize();
  }

  return { tangents, normals, binormals };
}

/**
 * Adds a 100% outward-wound tapered bark tube along `points` into `acc`.
 * Supports flared root lobes (`flareFn(t, theta)`), bark ridges, UV scaling,
 * vertex-color AO gradient, and optional flat-top outward-wound end caps.
 */
function addBarkTube(acc, points, radii, radialSegs, opts = {}) {
  if (points.length < 2 || radii.length < 2) return;
  const segs = Math.max(4, radialSegs | 0);
  const n = points.length;
  const {
    baseColor = [0.42, 0.39, 0.36],
    tipColor = null,
    aoBottom = 0.72,
    aoTop = 1.0,
    uvRepeatU = 1.0,
    uvVScale = 0.85,
    capStart = false,
    capEnd = true,
    flareFn = null,
    ridgeAmp = 0.0,
    ridgeFreq = 5.0,
    ridgePhase = 0.0,
    lenticelAmp = 0.0,
  } = opts;

  const tCol = tipColor || baseColor;
  const { tangents, normals, binormals } = computeBishopFrames(points);

  // Cumulative arc length for distortion-free bark UVs
  const arcLen = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    arcLen[i] = arcLen[i - 1] + points[i].distanceTo(points[i - 1]);
  }

  const rings = [];
  const ringNormals = [];
  const ringUvs = [];
  const ringColors = [];

  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = points[i];
    const rBase = Math.max(0.003, radii[i]);
    const N = normals[i];
    const B = binormals[i];
    const T = tangents[i];
    const dr = i === 0
      ? (radii[1] - radii[0])
      : i === n - 1
        ? (radii[n - 1] - radii[n - 2])
        : (radii[i + 1] - radii[i - 1]) * 0.5;
    const ds = i === 0
      ? Math.max(1e-4, arcLen[1] - arcLen[0])
      : i === n - 1
        ? Math.max(1e-4, arcLen[n - 1] - arcLen[n - 2])
        : Math.max(1e-4, (arcLen[i + 1] - arcLen[i - 1]) * 0.5);
    const slope = clamp(-dr / ds, -0.85, 0.85);

    const ao = lerp(aoBottom, aoTop, t);
    const lent = lenticelAmp > 0 ? (1.0 + lenticelAmp * Math.sin(arcLen[i] * 26.0)) : 1.0;
    const cr = clamp(lerp(baseColor[0], tCol[0], t) * ao * lent, 0.04, 1.0);
    const cg = clamp(lerp(baseColor[1], tCol[1], t) * ao * lent, 0.04, 1.0);
    const cb = clamp(lerp(baseColor[2], tCol[2], t) * ao * lent, 0.04, 1.0);

    const ringPts = [];
    const ringNrm = [];
    const ringUv = [];
    const ringCol = [];

    for (let j = 0; j <= segs; j++) {
      const uFrac = j / segs;
      const theta = uFrac * Math.PI * 2;
      const dir = new THREE.Vector3()
        .addScaledVector(N, Math.cos(theta))
        .addScaledVector(B, Math.sin(theta));
      let r = rBase;
      if (flareFn) r *= Math.max(0.25, flareFn(t, theta));
      if (ridgeAmp > 0) {
        r *= 1.0 + ridgeAmp * (1.0 - t * 0.6) * Math.sin(theta * ridgeFreq + ridgePhase + t * 2.2);
      }
      const pos = p.clone().addScaledVector(dir, r);
      const nrm = dir.clone().addScaledVector(T, slope);
      safeNormalize(nrm, dir.x, dir.y, dir.z);
      ringPts.push(pos);
      ringNrm.push(nrm);
      ringUv.push([uFrac * uvRepeatU, arcLen[i] * uvVScale]);
      ringCol.push([cr, cg, cb]);
    }
    rings.push(ringPts);
    ringNormals.push(ringNrm);
    ringUvs.push(ringUv);
    ringColors.push(ringCol);
  }

  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = rings[i][j];
      const b = rings[i][j + 1];
      const c = rings[i + 1][j + 1];
      const d = rings[i + 1][j];

      const nA = ringNormals[i][j];
      const nB = ringNormals[i][j + 1];
      const nC = ringNormals[i + 1][j + 1];
      const nD = ringNormals[i + 1][j];

      const uvA = ringUvs[i][j];
      const uvB = ringUvs[i][j + 1];
      const uvC = ringUvs[i + 1][j + 1];
      const uvD = ringUvs[i + 1][j];

      const cA = ringColors[i][j];
      const cB = ringColors[i][j + 1];
      const cC = ringColors[i + 1][j + 1];
      const cD = ringColors[i + 1][j];

      const out1 = new THREE.Vector3().copy(nA).add(nB).add(nC).normalize();
      const out2 = new THREE.Vector3().copy(nA).add(nC).add(nD).normalize();
      pushOutwardTri(acc, a, b, c, nA, nB, nC, uvA, uvB, uvC, cA, cB, cC, out1);
      pushOutwardTri(acc, a, c, d, nA, nC, nD, uvA, uvC, uvD, cA, cC, cD, out2);
    }
  }

  if (capStart) {
    const center = points[0];
    const capN = tangents[0].clone().negate();
    const capCol = ringColors[0][0];
    for (let j = 0; j < segs; j++) {
      pushOutwardTri(
        acc,
        center,
        rings[0][j + 1],
        rings[0][j],
        capN, capN, capN,
        [0.5, 0.5], [0.5 + 0.1 * Math.cos((j + 1) / segs * Math.PI * 2), 0.5 + 0.1 * Math.sin((j + 1) / segs * Math.PI * 2)], [0.5 + 0.1 * Math.cos(j / segs * Math.PI * 2), 0.5 + 0.1 * Math.sin(j / segs * Math.PI * 2)],
        capCol, capCol, capCol,
        capN
      );
    }
  }

  if (capEnd) {
    const last = n - 1;
    const center = points[last];
    const capN = tangents[last].clone();
    // Slight lighter cut-wood heartwood tint on pruned stub tops
    const cutCol = [
      clamp(ringColors[last][0][0] * 1.18 + 0.04, 0, 1),
      clamp(ringColors[last][0][1] * 1.12 + 0.03, 0, 1),
      clamp(ringColors[last][0][2] * 0.98 + 0.01, 0, 1),
    ];
    for (let j = 0; j < segs; j++) {
      pushOutwardTri(
        acc,
        center,
        rings[last][j],
        rings[last][j + 1],
        capN, capN, capN,
        [0.5, 0.5],
        [0.5 + 0.1 * Math.cos(j / segs * Math.PI * 2), 0.5 + 0.1 * Math.sin(j / segs * Math.PI * 2)],
        [0.5 + 0.1 * Math.cos((j + 1) / segs * Math.PI * 2), 0.5 + 0.1 * Math.sin((j + 1) / segs * Math.PI * 2)],
        cutCol, cutCol, cutCol,
        capN
      );
    }
  }
}

/**
 * Generates a curved 3D polyline between `p0` and `p1` with quadratic bend and organic wobble.
 */
function makeCurvedPoints(p0, p1, steps, bendVec, rng, wobbleAmp = 0.0) {
  const pts = [];
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5).add(bendVec);
  const perp = new THREE.Vector3().subVectors(p1, p0);
  const len = perp.length();
  const wSeedA = rng() * Math.PI * 2;
  const wSeedB = rng() * Math.PI * 2;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const it = 1 - t;
    const x = it * it * p0.x + 2 * it * t * mid.x + t * t * p1.x;
    const y = it * it * p0.y + 2 * it * t * mid.y + t * t * p1.y;
    const z = it * it * p0.z + 2 * it * t * mid.z + t * t * p1.z;
    const p = new THREE.Vector3(x, y, z);
    if (wobbleAmp > 0 && i > 0 && i < steps) {
      const env = Math.sin(t * Math.PI);
      const w = wobbleAmp * len * env;
      p.x += Math.sin(t * 7.5 + wSeedA) * w;
      p.z += Math.cos(t * 6.8 + wSeedB) * w;
    }
    pts.push(p);
  }
  return pts;
}

function makeTaperedRadii(steps, r0, r1, power = 1.0) {
  const arr = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    arr.push(lerp(r0, r1, Math.pow(t, power)));
  }
  return arr;
}

/**
 * Adds a curved botanical alpha-card mapped strictly to an atlas quadrant.
 * Normals are biased smoothly outward/upward from `crownCenter` for cohesive
 * sunlit canopy volume instead of harsh flat card creases.
 */
function addFoliageCard(acc, opts) {
  const {
    center,
    quat,
    width,
    height,
    quadrant,
    crownCenter,
    cupAmount = 0.14,
    normalUpBias = 0.34,
    baseTint = [1, 1, 1],
    aoLow = 0.72,
    aoHigh = 1.08,
    aoY0 = 0,
    aoY1 = 1,
    clampFn = null,
    subdivX = 2,
    subdivY = 2,
  } = opts;

  const q = ATLAS_QUADRANTS[quadrant] || ATLAS_QUADRANTS.zelkova;
  const cols = subdivX + 1;
  const rows = subdivY + 1;
  const gridPos = new Array(rows * cols);
  const gridNrm = new Array(rows * cols);
  const gridUv = new Array(rows * cols);
  const gridCol = new Array(rows * cols);

  const cardForward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
  const invSpan = 1 / Math.max(0.05, aoY1 - aoY0);

  for (let iy = 0; iy < rows; iy++) {
    const vf = iy / subdivY; // 0 = bottom, 1 = top
    const ly = (vf - 0.5) * height;
    const ny = (vf - 0.5) * 2;
    for (let ix = 0; ix < cols; ix++) {
      const uf = ix / subdivX;
      const lx = (uf - 0.5) * width;
      const nx = (uf - 0.5) * 2;
      const bulge = (1.0 - (nx * nx * 0.52 + ny * ny * 0.48)) * cupAmount * Math.max(width, height);

      const wp = new THREE.Vector3(lx, ly, bulge).applyQuaternion(quat).add(center);
      if (clampFn) clampFn(wp);

      const wn = new THREE.Vector3().subVectors(wp, crownCenter);
      if (wn.lengthSq() < 1e-6) wn.copy(cardForward);
      else wn.normalize();
      wn.y += normalUpBias;
      wn.normalize();

      const hFrac = clamp((wp.y - aoY0) * invSpan, 0, 1);
      const radialAO = clamp(
        0.86 + 0.14 * Math.min(1.0, wp.distanceTo(crownCenter) / Math.max(0.5, width * 1.4)),
        0.72,
        1.04
      );
      const ao = lerp(aoLow, aoHigh, hFrac) * radialAO;
      const cr = clamp(baseTint[0] * ao, 0.05, 1.35);
      const cg = clamp(baseTint[1] * ao, 0.05, 1.35);
      const cb = clamp(baseTint[2] * ao, 0.05, 1.35);

      const idx = iy * cols + ix;
      gridPos[idx] = wp;
      gridNrm[idx] = wn;
      gridUv[idx] = [lerp(q.u0, q.u1, uf), lerp(q.v0, q.v1, vf)];
      gridCol[idx] = [cr, cg, cb];
    }
  }

  for (let iy = 0; iy < subdivY; iy++) {
    for (let ix = 0; ix < subdivX; ix++) {
      const i00 = iy * cols + ix;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      pushOutwardTri(
        acc,
        gridPos[i00], gridPos[i10], gridPos[i11],
        gridNrm[i00], gridNrm[i10], gridNrm[i11],
        gridUv[i00], gridUv[i10], gridUv[i11],
        gridCol[i00], gridCol[i10], gridCol[i11],
        null
      );
      pushOutwardTri(
        acc,
        gridPos[i00], gridPos[i11], gridPos[i01],
        gridNrm[i00], gridNrm[i11], gridNrm[i01],
        gridUv[i00], gridUv[i11], gridUv[i01],
        gridCol[i00], gridCol[i11], gridCol[i01],
        null
      );
    }
  }
}

// ============================================================================
// Species 1: Boulevard Pruned Zelkova (駅前通り Upright ケヤキ, t05701.jpg)
// ============================================================================

/**
 * Slim upright-pruned street zelkova matching 駅前通り (t05701.jpg) & station approach.
 * Airy high spring foliage strictly above y = 4.3m (radius <= 1.48m) so 1F-2F shop
 * signage stays 100% readable.
 *
 * @param {number} [seed=101]
 * @returns {{ bark: THREE.BufferGeometry, foliage: THREE.BufferGeometry, meta: object }}
 */
export function createBoulevardPrunedZelkovaGeometry(seed = 101) {
  const rng = makeRng(seed);
  const barkAcc = createAccumulator();
  const folAcc = createAccumulator();

  const trunkColor = hexToRgbLinear(0x6e6a63);
  const twigColor = hexToRgbLinear(0x5b544b);

  const trunkH = 2.68 + rng() * 0.28;
  const leanX = (rng() - 0.5) * 0.08;
  const leanZ = (rng() - 0.5) * 0.08;
  const trunkPts = makeCurvedPoints(
    new THREE.Vector3(0, -0.04, 0),
    new THREE.Vector3(leanX, trunkH, leanZ),
    7,
    new THREE.Vector3((rng() - 0.5) * 0.08, 0.05, (rng() - 0.5) * 0.08),
    rng,
    0.014
  );
  const trunkRadii = makeTaperedRadii(7, 0.225 + rng() * 0.018, 0.132, 0.85);
  addBarkTube(barkAcc, trunkPts, trunkRadii, 9, {
    baseColor: trunkColor,
    tipColor: trunkColor,
    aoBottom: 0.68,
    aoTop: 0.96,
    capStart: false,
    capEnd: true,
    flareFn: (t, theta) => {
      if (t > 0.24) return 1.0;
      const f = Math.pow(1 - t / 0.24, 2);
      return 1.0 + f * (0.34 + 0.1 * Math.cos(theta * 5.0));
    },
    ridgeAmp: 0.032,
    ridgeFreq: 7,
    ridgePhase: rng() * 6,
  });

  const scaffoldCount = 6 + (rng() > 0.45 ? 1 : 0);
  const twigTips = [];

  for (let i = 0; i < scaffoldCount; i++) {
    const isCenter = i === 0;
    const az = (i / scaffoldCount) * Math.PI * 2 + (rng() - 0.5) * 0.36;
    const startT = clamp(0.84 + (i % 3) * 0.06, 0.78, 0.96);
    const sIdx = Math.min(trunkPts.length - 1, Math.floor(startT * (trunkPts.length - 1)));
    const p0 = trunkPts[sIdx].clone();
    const rOut = isCenter ? (0.1 + rng() * 0.14) : (0.52 + rng() * 0.34);
    const topY = isCenter ? (5.95 + rng() * 0.35) : (4.82 + rng() * 0.72);
    const p1 = new THREE.Vector3(
      Math.cos(az) * rOut + leanX,
      topY,
      Math.sin(az) * rOut + leanZ
    );
    const bend = new THREE.Vector3(
      Math.cos(az) * (isCenter ? 0.04 : 0.24),
      -0.18,
      Math.sin(az) * (isCenter ? 0.04 : 0.24)
    );
    const sPts = makeCurvedPoints(p0, p1, 5, bend, rng, 0.025);
    addBarkTube(barkAcc, sPts, makeTaperedRadii(5, isCenter ? 0.086 : 0.072, 0.028, 0.8), 6, {
      baseColor: trunkColor,
      tipColor: twigColor,
      aoBottom: 0.84,
      aoTop: 1.0,
      capEnd: true,
    });

    // Secondary upright pruned broom forks (characteristic of winter-pruned 駅前通り trees)
    const forkCount = 3;
    for (let f = 0; f < forkCount; f++) {
      const fStart = sPts[Math.min(sPts.length - 2, 2 + (f % 2))].clone();
      const fAz = az + (f - 1) * (0.48 + rng() * 0.25);
      const fRad = clamp(rOut + (f === 1 ? 0.16 : 0.34) + rng() * 0.16, 0.12, 1.18);
      const fEnd = new THREE.Vector3(
        Math.cos(fAz) * fRad + leanX * 0.6,
        Math.min(6.72, p1.y + 0.45 + rng() * 0.68),
        Math.sin(fAz) * fRad + leanZ * 0.6
      );
      const fPts = makeCurvedPoints(fStart, fEnd, 3, new THREE.Vector3(0, -0.06, 0), rng, 0.03);
      addBarkTube(barkAcc, fPts, makeTaperedRadii(3, 0.03, 0.012, 0.85), 5, {
        baseColor: twigColor,
        tipColor: twigColor,
        aoBottom: 0.9,
        aoTop: 1.02,
        capEnd: true,
      });
      twigTips.push(fEnd);

      // Delicate pruned stub twigs in upper airy crown
      const subEnd = new THREE.Vector3(
        clamp(fEnd.x + (rng() - 0.5) * 0.46, -1.22, 1.22),
        Math.min(6.88, fEnd.y + 0.24 + rng() * 0.38),
        clamp(fEnd.z + (rng() - 0.5) * 0.46, -1.22, 1.22)
      );
      const subPts = makeCurvedPoints(fPts[2], subEnd, 2, new THREE.Vector3(0, 0.02, 0), rng, 0.02);
      addBarkTube(barkAcc, subPts, makeTaperedRadii(2, 0.016, 0.008, 1.0), 4, {
        baseColor: twigColor,
        tipColor: twigColor,
        aoBottom: 0.94,
        aoTop: 1.04,
        capEnd: true,
      });
    }
  }

  // Airy, light-spring-green zelkova leaf-sprig cards HIGH in upper crown (y >= 4.35m, r <= 1.48m)
  const crownCenter = new THREE.Vector3(leanX, 5.65, leanZ);
  const springTint = [1.02, 1.12, 0.88];
  const cardCount = Math.min(14, Math.max(11, twigTips.length));
  const usedQ = new THREE.Quaternion();
  const upVec = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i < cardCount; i++) {
    const anchor = twigTips[i % twigTips.length];
    const isTop = i >= cardCount - 3;
    const cx = clamp(anchor.x * 0.82 + (rng() - 0.5) * 0.24, -0.98, 0.98);
    const cz = clamp(anchor.z * 0.82 + (rng() - 0.5) * 0.24, -0.98, 0.98);
    const cy = isTop ? (6.15 + rng() * 0.38) : clamp(anchor.y - 0.28 + rng() * 0.36, 4.92, 6.2);
    const cPos = new THREE.Vector3(cx, cy, cz);
    const size = isTop ? (0.98 + rng() * 0.18) : (1.05 + rng() * 0.22);

    const outDir = new THREE.Vector3(cx, (cy - crownCenter.y) * 0.8 + 0.55, cz);
    safeNormalize(outDir, 0, 1, 0);
    usedQ.setFromUnitVectors(upVec, outDir);
    usedQ.multiply(
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler((rng() - 0.5) * 0.72, (rng() - 0.5) * 0.95, (rng() - 0.5) * 1.6)
      )
    );

    addFoliageCard(folAcc, {
      center: cPos,
      quat: usedQ,
      width: size,
      height: size * 0.94,
      quadrant: 'zelkova',
      crownCenter,
      cupAmount: 0.14,
      normalUpBias: 0.38,
      baseTint: springTint,
      aoLow: 0.78,
      aoHigh: 1.08,
      aoY0: 4.35,
      aoY1: 6.95,
      clampFn: (wp) => {
        if (wp.y < 4.35) wp.y = 4.35;
        if (wp.y > 6.98) wp.y = 6.98;
        const hr = Math.hypot(wp.x, wp.z);
        if (hr > 1.48) {
          const s = 1.48 / hr;
          wp.x *= s;
          wp.z *= s;
        }
      },
    });
  }

  return {
    bark: finalizeAccumulator(barkAcc),
    foliage: finalizeAccumulator(folAcc),
    meta: {
      species: SANO_SPECIES_IDS.BOULEVARD_PRUNED_ZELKOVA,
      seed,
      height: 6.95,
      canopyBottom: 4.35,
      canopyRadius: 1.48,
    },
  };
}

// ============================================================================
// Species 2: Niwaki Black Pine (仕立松 / クロマツ, t05501.jpg, Soshu-ji_Temple.JPG)
// ============================================================================

/**
 * Gnarled Japanese cloud-pruned black pine (クロマツ / 仕立松).
 * Features sinuous exposed bark trunk, horizontal crooked scaffold limbs,
 * and flat-bottomed layered horizontal needle pads (ZERO spheres!).
 *
 * @param {number} [seed=202]
 * @returns {{ bark: THREE.BufferGeometry, foliage: THREE.BufferGeometry, meta: object }}
 */
export function createNiwakiBlackPineGeometry(seed = 202) {
  const rng = makeRng(seed);
  const barkAcc = createAccumulator();
  const folAcc = createAccumulator();

  const pineBark = hexToRgbLinear(0x5c493d);
  const pineTwig = hexToRgbLinear(0x4a3d33);

  const totalH = 3.35 + rng() * 0.65;
  const sCurveX = (rng() > 0.5 ? 1 : -1) * (0.36 + rng() * 0.16);
  const sCurveZ = (rng() - 0.5) * 0.28;

  // Expressive S-curved trunk polyline
  const trunkSteps = 12;
  const trunkPts = [];
  const trunkRadii = [];
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const x = Math.sin(t * Math.PI * 1.45) * sCurveX * (0.6 + t * 0.45);
    const z = Math.sin(t * Math.PI * 1.15 + 0.8) * sCurveZ + Math.cos(t * Math.PI * 2.0) * 0.08 * t;
    const y = lerp(-0.04, totalH, t);
    trunkPts.push(new THREE.Vector3(x, y, z));
    trunkRadii.push(lerp(0.25 + rng() * 0.015, 0.055, Math.pow(t, 0.82)));
  }

  addBarkTube(barkAcc, trunkPts, trunkRadii, 10, {
    baseColor: pineBark,
    tipColor: pineTwig,
    aoBottom: 0.62,
    aoTop: 0.94,
    capStart: false,
    capEnd: true,
    flareFn: (t, theta) => {
      if (t > 0.22) return 1.0;
      const f = Math.pow(1 - t / 0.22, 2.0);
      return 1.0 + f * (0.48 + 0.18 * Math.cos(theta * 5.0 + 0.4));
    },
    ridgeAmp: 0.075,
    ridgeFreq: 6,
    ridgePhase: rng() * 6,
  });

  // Helper to build one layered horizontal cloud-pruned needle pad (flat bottom, domed top)
  const addNeedleCloudPad = (padCenter, rx, rz, thick, yaw) => {
    const layers = 4;
    const padTint = [0.88 + rng() * 0.08, 0.96 + rng() * 0.08, 0.84 + rng() * 0.06];
    const crownRef = new THREE.Vector3(padCenter.x, padCenter.y - 0.15, padCenter.z);
    const up = new THREE.Vector3(0, 0, 1);
    const horizQ = new THREE.Quaternion();

    for (let l = 0; l < layers; l++) {
      const lf = l / (layers - 1); // 0 = broad flat underside, 1 = slightly domed crest
      const scale = lerp(1.04, 0.56, Math.pow(lf, 1.35));
      const w = rx * 2.05 * scale;
      const h = rz * 2.05 * scale;
      const ly = padCenter.y + lf * thick;
      const jx = (rng() - 0.5) * rx * 0.14 * (1 - lf * 0.5);
      const jz = (rng() - 0.5) * rz * 0.14 * (1 - lf * 0.5);
      const cPos = new THREE.Vector3(padCenter.x + jx, ly, padCenter.z + jz);

      // Predominantly horizontal needle planes with slight natural tilt
      const tiltN = new THREE.Vector3(
        (rng() - 0.5) * 0.26,
        1.0,
        (rng() - 0.5) * 0.26
      ).normalize();
      horizQ.setFromUnitVectors(up, tiltN);
      horizQ.multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw + l * 1.15 + rng() * 0.4));

      addFoliageCard(folAcc, {
        center: cPos,
        quat: horizQ,
        width: w,
        height: h,
        quadrant: 'pine',
        crownCenter: crownRef,
        cupAmount: 0.07 + lf * 0.05,
        normalUpBias: 0.65,
        baseTint: padTint,
        aoLow: 0.58 + lf * 0.14,
        aoHigh: 0.92 + lf * 0.16,
        aoY0: padCenter.y - 0.08,
        aoY1: padCenter.y + thick + 0.12,
        clampFn: (wp) => {
          // Enforce classic crisp sheared flat underside of Japanese 仕立松 cloud pad
          if (wp.y < padCenter.y - 0.03) wp.y = padCenter.y - 0.03;
        },
      });
    }

    // Add 3 angled rim tufts fanning outward along the pad edge to eliminate flat-wafer look
    for (let k = 0; k < 3; k++) {
      const ka = yaw + (k / 3) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const kp = new THREE.Vector3(
        padCenter.x + Math.cos(ka) * rx * 0.54,
        padCenter.y + thick * 0.36,
        padCenter.z + Math.sin(ka) * rz * 0.54
      );
      const outN = new THREE.Vector3(Math.cos(ka) * 0.58, 0.82, Math.sin(ka) * 0.58).normalize();
      horizQ.setFromUnitVectors(up, outN);
      horizQ.multiply(new THREE.Quaternion().setFromAxisAngle(up, ka + Math.PI * 0.5));
      addFoliageCard(folAcc, {
        center: kp,
        quat: horizQ,
        width: Math.max(rx, rz) * 1.12,
        height: Math.max(rx, rz) * 0.92,
        quadrant: 'pine',
        crownCenter: crownRef,
        cupAmount: 0.1,
        normalUpBias: 0.55,
        baseTint: padTint,
        aoLow: 0.64,
        aoHigh: 0.98,
        aoY0: padCenter.y - 0.06,
        aoY1: padCenter.y + thick + 0.14,
        clampFn: (wp) => {
          if (wp.y < padCenter.y - 0.03) wp.y = padCenter.y - 0.03;
        },
      });
    }
  };

  // Tiered horizontal sculptural limbs (asymmetric alternate heights matching t05501 & Soshu-ji)
  const limbSpecs = [
    { t: 0.38, az: 0.15 + rng() * 0.4, reach: 1.68, rise: -0.05, r0: 0.098, padRx: 0.86, padRz: 0.68, padTh: 0.25 },
    { t: 0.48, az: 2.85 + rng() * 0.45, reach: 1.56, rise: 0.06, r0: 0.090, padRx: 0.80, padRz: 0.66, padTh: 0.24 },
    { t: 0.58, az: 1.45 + rng() * 0.5, reach: 1.38, rise: 0.12, r0: 0.082, padRx: 0.74, padRz: 0.62, padTh: 0.23 },
    { t: 0.68, az: 4.35 + rng() * 0.45, reach: 1.32, rise: 0.16, r0: 0.074, padRx: 0.70, padRz: 0.58, padTh: 0.22 },
    { t: 0.78, az: 5.55 + rng() * 0.45, reach: 1.04, rise: 0.22, r0: 0.064, padRx: 0.62, padRz: 0.52, padTh: 0.20 },
    { t: 0.88, az: 2.15 + rng() * 0.55, reach: 0.84, rise: 0.24, r0: 0.056, padRx: 0.56, padRz: 0.48, padTh: 0.19 },
  ];

  for (const spec of limbSpecs) {
    const sIdx = Math.min(trunkPts.length - 2, Math.floor(spec.t * (trunkPts.length - 1)));
    const p0 = trunkPts[sIdx].clone();
    const cosA = Math.cos(spec.az);
    const sinA = Math.sin(spec.az);
    const p1 = new THREE.Vector3(
      p0.x + cosA * spec.reach,
      p0.y + spec.rise + 0.12,
      p0.z + sinA * spec.reach
    );
    // Classic niwaki downward dip followed by upturned elbow at the pad
    const midBend = new THREE.Vector3(
      (rng() - 0.5) * 0.22,
      -0.28,
      (rng() - 0.5) * 0.22
    );
    const bPts = makeCurvedPoints(p0, p1, 6, midBend, rng, 0.045);
    addBarkTube(barkAcc, bPts, makeTaperedRadii(6, spec.r0, 0.026, 0.8), 6, {
      baseColor: pineBark,
      tipColor: pineTwig,
      aoBottom: 0.68,
      aoTop: 0.92,
      capEnd: true,
      ridgeAmp: 0.04,
      ridgeFreq: 5,
    });

    // Primary pad at limb tip
    addNeedleCloudPad(
      new THREE.Vector3(p1.x, p1.y + 0.04, p1.z),
      spec.padRx,
      spec.padRz,
      spec.padTh,
      spec.az
    );

    // Secondary side sub-pad tucked midway along longer lower limbs
    if (spec.reach >= 1.25) {
      const subAz = spec.az + (rng() > 0.5 ? 0.82 : -0.82);
      const sp0 = bPts[3].clone();
      const sp1 = new THREE.Vector3(
        sp0.x + Math.cos(subAz) * (0.58 + rng() * 0.18),
        sp0.y + 0.22,
        sp0.z + Math.sin(subAz) * (0.58 + rng() * 0.18)
      );
      const sPts = makeCurvedPoints(sp0, sp1, 3, new THREE.Vector3(0, -0.06, 0), rng, 0.04);
      addBarkTube(barkAcc, sPts, makeTaperedRadii(3, spec.r0 * 0.54, 0.02, 0.9), 5, {
        baseColor: pineTwig,
        tipColor: pineTwig,
        aoBottom: 0.72,
        aoTop: 0.94,
        capEnd: true,
      });
      addNeedleCloudPad(
        new THREE.Vector3(sp1.x, sp1.y + 0.03, sp1.z),
        spec.padRx * 0.66,
        spec.padRz * 0.66,
        spec.padTh * 0.86,
        subAz
      );
    }
  }

  // Broad sculptural apex cloud cap
  const apex = trunkPts[trunkPts.length - 1];
  addNeedleCloudPad(
    new THREE.Vector3(apex.x, apex.y + 0.06, apex.z),
    0.78,
    0.66,
    0.26,
    rng() * Math.PI * 2
  );

  return {
    bark: finalizeAccumulator(barkAcc),
    foliage: finalizeAccumulator(folAcc),
    meta: {
      species: SANO_SPECIES_IDS.NIWAKI_BLACK_PINE,
      seed,
      height: totalH + 0.45,
      canopyBottom: 1.25,
      canopyRadius: 2.35,
    },
  };
}

// ============================================================================
// Species 3: Shiroyama Sakura (城山公園 Multi-trunk ソメイヨシノ, t05518.jpg)
// ============================================================================

/**
 * Spreading multi-trunk Yoshino cherry (ソメイヨシノ) inspired by t05518.jpg.
 * 4-5 arching trunks rise from a shared root collar and spread into a broad
 * umbrella crown of pale blossom & fresh young leaf sprigs.
 *
 * @param {number} [seed=303]
 * @returns {{ bark: THREE.BufferGeometry, foliage: THREE.BufferGeometry, meta: object }}
 */
export function createShiroyamaSakuraGeometry(seed = 303) {
  const rng = makeRng(seed);
  const barkAcc = createAccumulator();
  const folAcc = createAccumulator();

  const cherryBark = hexToRgbLinear(0x524648);
  const cherryTwig = hexToRgbLinear(0x463b3c);

  // Shared broad root collar base (seen circled by stone bollards in t05518.jpg)
  const collarPts = [
    new THREE.Vector3(0, -0.05, 0),
    new THREE.Vector3(0, 0.2, 0),
    new THREE.Vector3(0, 0.44, 0),
  ];
  addBarkTube(barkAcc, collarPts, [0.46, 0.34, 0.26], 10, {
    baseColor: cherryBark,
    tipColor: cherryBark,
    aoBottom: 0.6,
    aoTop: 0.85,
    capEnd: true,
    flareFn: (t, theta) => 1.0 + (1 - t) * 0.22 * Math.cos(theta * 5.0),
    lenticelAmp: 0.04,
  });

  const trunkCount = 4 + (rng() > 0.4 ? 1 : 0);
  const canopyTips = [];

  for (let i = 0; i < trunkCount; i++) {
    const az = (i / trunkCount) * Math.PI * 2 + (rng() - 0.5) * 0.38;
    const spread1 = 1.18 + rng() * 0.48;
    const h1 = 2.65 + rng() * 0.65;
    const p0 = new THREE.Vector3(Math.cos(az) * 0.14, 0.18, Math.sin(az) * 0.14);
    const p1 = new THREE.Vector3(Math.cos(az) * spread1, h1, Math.sin(az) * spread1);
    const bend = new THREE.Vector3(
      Math.cos(az) * 0.32,
      0.22,
      Math.sin(az) * 0.32
    );
    const tPts = makeCurvedPoints(p0, p1, 7, bend, rng, 0.032);
    const r0 = 0.145 + rng() * 0.032;
    addBarkTube(barkAcc, tPts, makeTaperedRadii(7, r0, 0.068, 0.82), 8, {
      baseColor: cherryBark,
      tipColor: cherryTwig,
      aoBottom: 0.68,
      aoTop: 0.96,
      capEnd: true,
      lenticelAmp: 0.055,
    });

    // Spreading arching boughs (secondary)
    const boughCount = 3;
    for (let b = 0; b < boughCount; b++) {
      const bStart = tPts[Math.min(tPts.length - 1, 4 + (b % 3))].clone();
      const bAz = az + (b - 1) * (0.64 + rng() * 0.25);
      const bLen = 1.65 + rng() * 0.95;
      const bEnd = new THREE.Vector3(
        bStart.x + Math.cos(bAz) * bLen,
        bStart.y + 0.85 + rng() * 1.18,
        bStart.z + Math.sin(bAz) * bLen
      );
      const bPts = makeCurvedPoints(
        bStart,
        bEnd,
        5,
        new THREE.Vector3(Math.cos(bAz) * 0.2, 0.42, Math.sin(bAz) * 0.2),
        rng,
        0.04
      );
      addBarkTube(barkAcc, bPts, makeTaperedRadii(5, 0.068, 0.025, 0.85), 6, {
        baseColor: cherryBark,
        tipColor: cherryTwig,
        aoBottom: 0.82,
        aoTop: 1.0,
        capEnd: true,
        lenticelAmp: 0.04,
      });

      // Fine outer arching twigs (tertiary)
      for (let k = 0; k < 2; k++) {
        const kStart = bPts[Math.min(bPts.length - 1, 3 + k)].clone();
        const kAz = bAz + (k === 0 ? -0.52 : 0.52) + (rng() - 0.5) * 0.3;
        const kLen = 0.78 + rng() * 0.55;
        const kEnd = new THREE.Vector3(
          kStart.x + Math.cos(kAz) * kLen,
          kStart.y + 0.2 + rng() * 0.72,
          kStart.z + Math.sin(kAz) * kLen
        );
        const kPts = makeCurvedPoints(kStart, kEnd, 3, new THREE.Vector3(0, 0.22, 0), rng, 0.04);
        addBarkTube(barkAcc, kPts, makeTaperedRadii(3, 0.026, 0.011, 0.9), 4, {
          baseColor: cherryTwig,
          tipColor: cherryTwig,
          aoBottom: 0.9,
          aoTop: 1.04,
          capEnd: true,
        });
        canopyTips.push(kEnd);
      }
      canopyTips.push(bEnd);
    }
  }

  // Broad airy sakura blossom & young leaf sprig cloud along outer/upper tips
  const crownCenter = new THREE.Vector3(0, 4.35, 0);
  const upVec = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion();
  const blossomTint = [1.04, 0.98, 1.0];

  for (let i = 0; i < canopyTips.length; i++) {
    const tip = canopyTips[i];
    const repeats = i % 2 === 0 ? 2 : 1;
    for (let r = 0; r < repeats; r++) {
      const cPos = new THREE.Vector3(
        tip.x + (rng() - 0.5) * 0.62,
        tip.y + 0.1 + (rng() - 0.5) * 0.48,
        tip.z + (rng() - 0.5) * 0.62
      );
      const outDir = new THREE.Vector3().subVectors(cPos, crownCenter);
      outDir.y += 0.9;
      safeNormalize(outDir, 0, 1, 0);
      q.setFromUnitVectors(upVec, outDir);
      q.multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler((rng() - 0.5) * 0.85, (rng() - 0.5) * 1.1, rng() * Math.PI * 2)
        )
      );
      const size = 1.24 + rng() * 0.42;
      addFoliageCard(folAcc, {
        center: cPos,
        quat: q,
        width: size,
        height: size * 0.92,
        quadrant: 'sakura',
        crownCenter,
        cupAmount: 0.16,
        normalUpBias: 0.42,
        baseTint: blossomTint,
        aoLow: 0.82,
        aoHigh: 1.08,
        aoY0: 2.9,
        aoY1: 6.2,
      });
    }
  }

  return {
    bark: finalizeAccumulator(barkAcc),
    foliage: finalizeAccumulator(folAcc),
    meta: {
      species: SANO_SPECIES_IDS.SHIROYAMA_SAKURA,
      seed,
      height: 6.4,
      canopyBottom: 2.8,
      canopyRadius: 4.3,
    },
  };
}

// ============================================================================
// Species 4: Temple Mature Zelkova (惣宗寺・城山公園 Flared-root ケヤキ/イチョウ)
// ============================================================================

/**
 * Tall monumental flared-root temple shade tree (ケヤキ / イチョウ) matching
 * mature shade canopies seen in t05501.jpg (right), Sano_Shiroyama_Park.JPG,
 * and Soshu-ji temple grounds.
 *
 * @param {number} [seed=404]
 * @returns {{ bark: THREE.BufferGeometry, foliage: THREE.BufferGeometry, meta: object }}
 */
export function createTempleMatureZelkovaGeometry(seed = 404) {
  const rng = makeRng(seed);
  const barkAcc = createAccumulator();
  const folAcc = createAccumulator();

  const zelkovaBark = hexToRgbLinear(0x635b50);
  const zelkovaTwig = hexToRgbLinear(0x4d453b);

  const trunkH = 3.65 + rng() * 0.55;
  const trunkPts = makeCurvedPoints(
    new THREE.Vector3(0, -0.08, 0),
    new THREE.Vector3((rng() - 0.5) * 0.16, trunkH, (rng() - 0.5) * 0.16),
    9,
    new THREE.Vector3((rng() - 0.5) * 0.14, 0.08, (rng() - 0.5) * 0.14),
    rng,
    0.015
  );
  addBarkTube(barkAcc, trunkPts, makeTaperedRadii(9, 0.44 + rng() * 0.04, 0.25, 0.85), 12, {
    baseColor: zelkovaBark,
    tipColor: zelkovaBark,
    aoBottom: 0.56,
    aoTop: 0.94,
    capStart: false,
    capEnd: true,
    flareFn: (t, theta) => {
      if (t > 0.28) return 1.0;
      const f = Math.pow(1 - t / 0.28, 2.1);
      return 1.0 + f * (0.44 + 0.18 * Math.cos(theta * 5.0 + 0.2));
    },
    ridgeAmp: 0.055,
    ridgeFreq: 8,
    ridgePhase: rng() * 6,
  });

  // 5 organic surface root buttresses grounding the mature temple tree
  const rootCount = 5;
  for (let i = 0; i < rootCount; i++) {
    const az = (i / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const p0 = new THREE.Vector3(Math.cos(az) * 0.24, 0.52 + rng() * 0.22, Math.sin(az) * 0.24);
    const p1 = new THREE.Vector3(Math.cos(az) * (0.86 + rng() * 0.22), -0.06, Math.sin(az) * (0.86 + rng() * 0.22));
    const rPts = makeCurvedPoints(p0, p1, 4, new THREE.Vector3(Math.cos(az) * 0.14, 0.12, Math.sin(az) * 0.14), rng, 0.03);
    addBarkTube(barkAcc, rPts, makeTaperedRadii(4, 0.16, 0.065, 0.9), 6, {
      baseColor: zelkovaBark,
      tipColor: zelkovaBark,
      aoBottom: 0.62,
      aoTop: 0.48,
      capStart: true,
      capEnd: true,
    });
  }

  // Tall classic zelkova broom-vase scaffold boughs
  const limbCount = 7;
  const crownTips = [];

  for (let i = 0; i < limbCount; i++) {
    const isLeader = i === 0;
    const az = (i / limbCount) * Math.PI * 2 + (rng() - 0.5) * 0.34;
    const startT = clamp(0.8 + (i % 3) * 0.08, 0.78, 0.98);
    const sIdx = Math.min(trunkPts.length - 1, Math.floor(startT * (trunkPts.length - 1)));
    const p0 = trunkPts[sIdx].clone();
    const reach = isLeader ? (0.45 + rng() * 0.35) : (2.1 + rng() * 0.78);
    const topY = isLeader ? (8.3 + rng() * 0.7) : (6.6 + rng() * 1.15);
    const p1 = new THREE.Vector3(
      p0.x + Math.cos(az) * reach,
      topY,
      p0.z + Math.sin(az) * reach
    );
    const bPts = makeCurvedPoints(
      p0,
      p1,
      6,
      new THREE.Vector3(Math.cos(az) * (isLeader ? 0.1 : 0.45), -0.18, Math.sin(az) * (isLeader ? 0.1 : 0.45)),
      rng,
      0.032
    );
    addBarkTube(barkAcc, bPts, makeTaperedRadii(6, isLeader ? 0.165 : 0.135, 0.048, 0.8), 7, {
      baseColor: zelkovaBark,
      tipColor: zelkovaTwig,
      aoBottom: 0.76,
      aoTop: 0.98,
      capEnd: true,
    });

    const subCount = 3;
    for (let s = 0; s < subCount; s++) {
      const sp0 = bPts[Math.min(bPts.length - 1, 3 + (s % 3))].clone();
      const sAz = az + (s - 1) * (0.62 + rng() * 0.25);
      const sReach = 1.25 + rng() * 0.78;
      const sp1 = new THREE.Vector3(
        sp0.x + Math.cos(sAz) * sReach,
        sp0.y + 0.85 + rng() * 1.15,
        sp0.z + Math.sin(sAz) * sReach
      );
      const sPts = makeCurvedPoints(sp0, sp1, 4, new THREE.Vector3(0, 0.18, 0), rng, 0.04);
      addBarkTube(barkAcc, sPts, makeTaperedRadii(4, 0.056, 0.02, 0.85), 5, {
        baseColor: zelkovaTwig,
        tipColor: zelkovaTwig,
        aoBottom: 0.86,
        aoTop: 1.0,
        capEnd: true,
      });
      crownTips.push(sp1);
      crownTips.push(sPts[2].clone().lerp(sp1, 0.45));
    }
    crownTips.push(p1);
  }

  // Deep sunlit-to-shaded olive zelkova dome canopy
  const crownCenter = new THREE.Vector3(0, 6.7, 0);
  const upVec = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion();
  const matureTint = [0.92, 0.98, 0.84];

  // Limit card count for fast rendering while preserving rich layered shade
  const cardTotal = Math.min(54, Math.max(44, crownTips.length));
  for (let i = 0; i < cardTotal; i++) {
    const tip = crownTips[i % crownTips.length];
    const cPos = new THREE.Vector3(
      tip.x + (rng() - 0.5) * 0.95,
      tip.y + (rng() - 0.4) * 0.72,
      tip.z + (rng() - 0.5) * 0.95
    );
    const outDir = new THREE.Vector3().subVectors(cPos, crownCenter);
    outDir.y += 0.65;
    safeNormalize(outDir, 0, 1, 0);
    q.setFromUnitVectors(upVec, outDir);
    q.multiply(
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler((rng() - 0.5) * 0.8, (rng() - 0.5) * 1.1, rng() * Math.PI * 2)
      )
    );
    const size = 1.62 + rng() * 0.54;
    addFoliageCard(folAcc, {
      center: cPos,
      quat: q,
      width: size,
      height: size * 0.94,
      quadrant: 'zelkova',
      crownCenter,
      cupAmount: 0.16,
      normalUpBias: 0.36,
      baseTint: matureTint,
      aoLow: 0.58,
      aoHigh: 1.08,
      aoY0: 4.5,
      aoY1: 9.8,
    });
  }

  return {
    bark: finalizeAccumulator(barkAcc),
    foliage: finalizeAccumulator(folAcc),
    meta: {
      species: SANO_SPECIES_IDS.TEMPLE_MATURE_ZELKOVA,
      seed,
      height: 10.2,
      canopyBottom: 4.4,
      canopyRadius: 4.6,
    },
  };
}

// ============================================================================
// Species 5: Clipped Camellia / Satsuki Hedge (カンツバキ / サツキ, t05701, Soshu-ji)
// ============================================================================

/**
 * Sheared Japanese camellia / satsuki planter & temple border hedge.
 * Built with real internal woody stems + overlapping angled alpha-cutout leaf
 * cards forming rounded clipped shoulders (never a flat box or blobby sphere).
 *
 * @param {number} [len=2.4] - Hedge length along local X axis (meters).
 * @param {number} [h=0.72]  - Hedge height above local y = 0 (meters).
 * @param {number} [seed=505]
 * @returns {{ bark: THREE.BufferGeometry, foliage: THREE.BufferGeometry, meta: object }}
 */
export function createClippedCamelliaHedgeGeometry(len = 2.4, h = 0.72, seed = 505) {
  const hedgeLen = Math.max(0.4, Number.isFinite(len) ? len : 2.4);
  const hedgeH = Math.max(0.25, Number.isFinite(h) ? h : 0.72);
  const hedgeW = clamp(hedgeH * 0.88, 0.44, 0.86);
  const rng = makeRng(seed);
  const barkAcc = createAccumulator();
  const folAcc = createAccumulator();

  const stemCol = hexToRgbLinear(0x4e3f32);
  const stemCount = Math.max(3, Math.round(hedgeLen * 2.4));

  // Real woody stems tucked inside the base so low-angle closeups read authentically
  for (let i = 0; i < stemCount; i++) {
    const f = stemCount === 1 ? 0.5 : i / (stemCount - 1);
    const sx = lerp(-hedgeLen * 0.4, hedgeLen * 0.4, f) + (rng() - 0.5) * 0.08;
    const sz = (rng() - 0.5) * hedgeW * 0.28;
    const p0 = new THREE.Vector3(sx, -0.02, sz);
    const p1 = new THREE.Vector3(
      sx + (rng() - 0.5) * 0.08,
      hedgeH * (0.58 + rng() * 0.16),
      sz + (rng() - 0.5) * 0.08
    );
    const sPts = makeCurvedPoints(p0, p1, 3, new THREE.Vector3((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.04), rng, 0.03);
    addBarkTube(barkAcc, sPts, makeTaperedRadii(3, 0.022 + rng() * 0.008, 0.009, 0.85), 5, {
      baseColor: stemCol,
      tipColor: stemCol,
      aoBottom: 0.48,
      aoTop: 0.72,
      capEnd: true,
    });

    // Two subtle inner side twigs
    for (const side of [-1, 1]) {
      const tp0 = sPts[1].clone();
      const tp1 = new THREE.Vector3(
        tp0.x + (rng() - 0.5) * 0.14,
        hedgeH * (0.5 + rng() * 0.22),
        side * hedgeW * (0.28 + rng() * 0.1)
      );
      addBarkTube(barkAcc, [tp0, tp1], [0.011, 0.006], 4, {
        baseColor: stemCol,
        tipColor: stemCol,
        aoBottom: 0.52,
        aoTop: 0.7,
        capEnd: true,
      });
    }
  }

  // Sheared rounded-shoulder evergreen camellia/satsuki leaf-card envelope
  const crownCenter = new THREE.Vector3(0, hedgeH * 0.45, 0);
  const upVec = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion();
  const baseTint = [0.96, 1.04, 0.88];
  const flushTint = [1.06, 1.12, 0.86];

  const halfL = hedgeLen * 0.5;
  const halfW = hedgeW * 0.5;
  const clampToHedge = (wp) => {
    if (wp.y < 0.03) wp.y = 0.03;
    if (wp.y > hedgeH + 0.05) wp.y = hedgeH + 0.05;
    wp.x = clamp(wp.x, -halfL - 0.06, halfL + 0.06);
    // Slightly narrower rounded shoulder near top
    const topTaper = 1.0 - Math.pow(clamp(wp.y / hedgeH, 0, 1), 3.0) * 0.16;
    const limZ = halfW * topTaper + 0.05;
    wp.z = clamp(wp.z, -limZ, limZ);
  };

  // Side skirts (+Z and -Z)
  const cols = Math.max(4, Math.ceil(hedgeLen / 0.34));
  const rows = Math.max(2, Math.ceil(hedgeH / 0.28));
  const cardW = clamp((hedgeLen / cols) * 1.48, 0.32, 0.58);
  const cardH = clamp((hedgeH / rows) * 1.42, 0.28, 0.52);

  for (const side of [-1, 1]) {
    for (let ix = 0; ix < cols; ix++) {
      const fx = (ix + 0.5) / cols;
      for (let iy = 0; iy < rows; iy++) {
        const fy = (iy + 0.5) / rows;
        const cx = lerp(-halfL * 0.92, halfL * 0.92, fx) + (rng() - 0.5) * 0.06;
        const cy = lerp(hedgeH * 0.22, hedgeH * 0.82, fy) + (rng() - 0.5) * 0.05;
        const taper = 1.0 - Math.pow(fy, 2.4) * 0.14;
        const cz = side * halfW * taper * (0.9 + rng() * 0.08);
        const outDir = new THREE.Vector3((rng() - 0.5) * 0.25, 0.28 + fy * 0.38, side).normalize();
        q.setFromUnitVectors(upVec, outDir);
        q.multiply(new THREE.Quaternion().setFromEuler(
          new THREE.Euler((rng() - 0.5) * 0.28, (rng() - 0.5) * 0.34, rng() * Math.PI * 2)
        ));
        addFoliageCard(folAcc, {
          center: new THREE.Vector3(cx, cy, cz),
          quat: q,
          width: cardW,
          height: cardH,
          quadrant: 'camellia',
          crownCenter,
          cupAmount: 0.08,
          normalUpBias: 0.36,
          baseTint: fy > 0.65 && rng() > 0.45 ? flushTint : baseTint,
          aoLow: 0.58,
          aoHigh: 1.06,
          aoY0: 0.02,
          aoY1: hedgeH + 0.04,
          clampFn: clampToHedge,
          subdivX: 1,
          subdivY: 1,
        });
      }
    }
  }

  // Sheared top crown cards (slightly domed lengthwise, sunlit green flush)
  for (let ix = 0; ix < cols; ix++) {
    const fx = (ix + 0.5) / cols;
    const cx = lerp(-halfL * 0.92, halfL * 0.92, fx) + (rng() - 0.5) * 0.06;
    for (let kz = -1; kz <= 1; kz += 2) {
      const cz = kz * halfW * (0.28 + rng() * 0.14);
      const cy = hedgeH * (0.91 + rng() * 0.05);
      const outDir = new THREE.Vector3((rng() - 0.5) * 0.24, 1.0, kz * 0.28).normalize();
      q.setFromUnitVectors(upVec, outDir);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(upVec, rng() * Math.PI * 2));
      addFoliageCard(folAcc, {
        center: new THREE.Vector3(cx, cy, cz),
        quat: q,
        width: cardW * 1.08,
        height: Math.max(0.32, hedgeW * 0.82),
        quadrant: 'camellia',
        crownCenter,
        cupAmount: 0.06,
        normalUpBias: 0.68,
        baseTint: rng() > 0.35 ? flushTint : baseTint,
        aoLow: 0.82,
        aoHigh: 1.1,
        aoY0: 0.05,
        aoY1: hedgeH + 0.05,
        clampFn: clampToHedge,
        subdivX: 1,
        subdivY: 1,
      });
    }
  }

  // Rounded end caps (+X and -X)
  for (const end of [-1, 1]) {
    for (let iy = 0; iy < rows; iy++) {
      const fy = (iy + 0.5) / rows;
      const cy = lerp(hedgeH * 0.25, hedgeH * 0.8, fy);
      const outDir = new THREE.Vector3(end, 0.24 + fy * 0.32, (rng() - 0.5) * 0.25).normalize();
      q.setFromUnitVectors(upVec, outDir);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(upVec, rng() * Math.PI * 2));
      addFoliageCard(folAcc, {
        center: new THREE.Vector3(end * halfL * 0.94, cy, (rng() - 0.5) * 0.08),
        quat: q,
        width: Math.max(0.36, hedgeW * 0.96),
        height: cardH,
        quadrant: 'camellia',
        crownCenter,
        cupAmount: 0.09,
        normalUpBias: 0.38,
        baseTint,
        aoLow: 0.62,
        aoHigh: 1.02,
        aoY0: 0.02,
        aoY1: hedgeH + 0.04,
        clampFn: clampToHedge,
        subdivX: 1,
        subdivY: 1,
      });
    }
  }

  // Darker interior vertical core baffle cards so gaps never expose empty sky through a clipped hedge
  const coreCols = Math.max(2, Math.ceil(hedgeLen / 0.55));
  for (let ix = 0; ix < coreCols; ix++) {
    const fx = (ix + 0.5) / coreCols;
    const cx = lerp(-halfL * 0.8, halfL * 0.8, fx);
    const outDir = new THREE.Vector3(0, 0.15, 1).normalize();
    q.setFromUnitVectors(upVec, outDir);
    addFoliageCard(folAcc, {
      center: new THREE.Vector3(cx, hedgeH * 0.52, 0),
      quat: q,
      width: Math.max(0.45, (hedgeLen / coreCols) * 1.38),
      height: hedgeH * 0.86,
      quadrant: 'camellia',
      crownCenter,
      cupAmount: 0.02,
      normalUpBias: 0.4,
      baseTint: [0.55, 0.62, 0.5],
      aoLow: 0.48,
      aoHigh: 0.78,
      aoY0: 0,
      aoY1: hedgeH,
      clampFn: clampToHedge,
      subdivX: 1,
      subdivY: 1,
    });
  }

  return {
    bark: finalizeAccumulator(barkAcc),
    foliage: finalizeAccumulator(folAcc),
    meta: {
      species: SANO_SPECIES_IDS.CLIPPED_CAMELLIA_HEDGE,
      seed,
      len: hedgeLen,
      height: hedgeH,
      width: hedgeW,
    },
  };
}

// ============================================================================
// High-Res 512x512 Multi-Species Botanical Atlas & Bark CanvasTextures
// ============================================================================

function drawAtlasZelkovaTile(ctx, ox, oy, size, rng) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();
  ctx.translate(ox, oy);

  // Delicate zig-zag twigs radiating from bottom center
  const drawTwig = (x0, y0, ang, len, w, depth) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const cx = (x0 + x1) * 0.5 + (rng() - 0.5) * len * 0.2;
    const cy = (y0 + y1) * 0.5 + (rng() - 0.5) * len * 0.14;
    ctx.strokeStyle = depth > 0 ? '#443a31' : '#53473c';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
    if (depth > 0) {
      for (let i = 0; i < 3; i++) {
        const t = 0.28 + i * 0.3;
        const bx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
        const by = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
        drawTwig(bx, by, ang + (i % 2 === 0 ? -1 : 1) * (0.45 + rng() * 0.35), len * 0.54, w * 0.58, depth - 1);
      }
    }
  };
  drawTwig(size * 0.5, size * 0.92, -Math.PI * 0.5, size * 0.68, 3.8, 2);
  drawTwig(size * 0.5, size * 0.78, -Math.PI * 0.5 - 0.68, size * 0.38, 2.5, 1);
  drawTwig(size * 0.5, size * 0.78, -Math.PI * 0.5 + 0.66, size * 0.38, 2.5, 1);

  const pal = [
    '#324520', '#3d5327', '#4a622f', '#577036',
    '#667f3e', '#748d46', '#829a50', '#90a65b',
  ];

  const drawLeaf = (x, y, ang, len, wid, col) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const teeth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 1; i <= teeth; i++) {
      const t = i / (teeth + 1);
      const env = Math.sin(t * Math.PI) * (1 - t * 0.14);
      ctx.lineTo(len * (t - 0.04), -wid * env * 1.08);
      ctx.lineTo(len * (t + 0.02), -wid * env * 0.8);
    }
    ctx.lineTo(len, 0);
    for (let i = teeth; i >= 1; i--) {
      const t = i / (teeth + 1);
      const env = Math.sin(t * Math.PI) * (1 - t * 0.14);
      ctx.lineTo(len * (t + 0.02), wid * env * 0.8);
      ctx.lineTo(len * (t - 0.04), wid * env * 1.08);
    }
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(202, 220, 145, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.lineTo(len * 0.86, 0);
    ctx.stroke();
    ctx.restore();
  };

  for (let i = 0; i < 120; i++) {
    const pass = i / 120;
    const rr = (0.1 + Math.pow(rng(), 0.72) * 0.9) * (size * 0.4);
    const th = rng() * Math.PI * 2;
    const x = size * 0.5 + Math.cos(th) * rr;
    const y = size * 0.49 + Math.sin(th) * rr * 0.95;
    if (x < 16 || x > size - 16 || y < 14 || y > size - 14) continue;
    const ang = Math.atan2(y - size * 0.62, x - size * 0.5) + (rng() - 0.5) * 1.1;
    const pIdx = Math.min(pal.length - 1, Math.floor(pass * pal.length * 0.92 + rng() * 1.2));
    drawLeaf(x, y, ang, 16 + rng() * 14, 5.5 + rng() * 4, pal[pIdx]);
  }
  ctx.restore();
}

function drawAtlasBlackPineTile(ctx, ox, oy, size, rng) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();
  ctx.translate(ox, oy);

  // Subtle reddish-brown woody fascicle shoots beneath needle fans
  const shoots = [];
  for (let i = 0; i < 14; i++) {
    const rr = Math.pow(rng(), 0.65) * size * 0.31;
    const th = rng() * Math.PI * 2;
    const x = size * 0.5 + Math.cos(th) * rr;
    const y = size * 0.5 + Math.sin(th) * rr;
    shoots.push({ x, y, ang: Math.atan2(y - size * 0.5, x - size * 0.5) });
    ctx.strokeStyle = '#4e3b2e';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.5);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  const pal = [
    '#192917', '#20351d', '#284022', '#314c28',
    '#3b5830', '#466538', '#527141',
  ];

  // Dense radiating stiff Japanese black-pine (クロマツ) twin-needle fan tufts
  for (let pass = 0; pass < 3; pass++) {
    const count = pass === 0 ? 52 : pass === 1 ? 66 : 56;
    for (let i = 0; i < count; i++) {
      const rr = (0.04 + Math.pow(rng(), 0.68) * 0.96) * size * 0.38;
      const th = rng() * Math.PI * 2;
      const cx = size * 0.5 + Math.cos(th) * rr;
      const cy = size * 0.5 + Math.sin(th) * rr;
      if (cx < 18 || cx > size - 18 || cy < 18 || cy > size - 18) continue;
      const baseAng = th + (rng() - 0.5) * 1.4;
      const col = pal[Math.min(pal.length - 1, pass * 2 + Math.floor(rng() * 3))];
      ctx.strokeStyle = col;
      ctx.lineCap = 'round';
      const needles = 11;
      for (let n = 0; n < needles; n++) {
        const f = n / (needles - 1) - 0.5;
        const na = baseAng + f * 1.65;
        const nl = (15 + rng() * 12) * (0.72 + (1 - Math.abs(f)) * 0.38);
        ctx.lineWidth = pass === 2 ? 1.8 : 2.3;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(na) * nl, cy + Math.sin(na) * nl);
        ctx.stroke();
      }
      // Subtle pale-olive candle bud tip in sunlit outer pass
      if (pass === 2 && rng() > 0.72) {
        ctx.fillStyle = '#6f854d';
        ctx.beginPath();
        ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawAtlasSakuraTile(ctx, ox, oy, size, rng) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();
  ctx.translate(ox, oy);

  // Dark purplish-brown branching cherry twig skeleton
  const drawTwig = (x0, y0, ang, len, w, depth) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    ctx.strokeStyle = '#3f3235';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (depth > 0) {
      for (let i = 0; i < 3; i++) {
        const f = 0.35 + i * 0.28;
        drawTwig(
          lerp(x0, x1, f),
          lerp(y0, y1, f),
          ang + (i % 2 === 0 ? -1 : 1) * (0.48 + rng() * 0.35),
          len * 0.56,
          w * 0.6,
          depth - 1
        );
      }
    }
  };
  drawTwig(size * 0.5, size * 0.9, -Math.PI * 0.5, size * 0.64, 3.6, 2);

  // Scattered fresh bronze-green young sakura leaves beneath petals
  const leafPal = ['#4a5e32', '#5b703d', '#6b7e48', '#68593c'];
  for (let i = 0; i < 36; i++) {
    const rr = (0.14 + Math.pow(rng(), 0.7) * 0.86) * size * 0.38;
    const th = rng() * Math.PI * 2;
    const x = size * 0.5 + Math.cos(th) * rr;
    const y = size * 0.49 + Math.sin(th) * rr;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(th + (rng() - 0.5) * 1.1);
    ctx.fillStyle = leafPal[Math.floor(rng() * leafPal.length)];
    ctx.beginPath();
    ctx.ellipse(9, 0, 10, 4.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Delicate 5-petal Yoshino cherry blossom (ソメイヨシノ) clusters
  const drawBlossom = (cx, cy, r, rot, shade) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p / 5) * Math.PI * 2);
      const grad = ctx.createRadialGradient(0, -r * 0.15, 0.5, 0, -r * 0.6, r * 0.82);
      if (shade > 0.55) {
        grad.addColorStop(0.0, '#f4ccd7');
        grad.addColorStop(0.45, '#fdeef2');
        grad.addColorStop(1.0, '#fff9fb');
      } else {
        grad.addColorStop(0.0, '#e5b1c0');
        grad.addColorStop(0.5, '#f6dce4');
        grad.addColorStop(1.0, '#fcf0f4');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-r * 0.52, -r * 0.25, -r * 0.48, -r * 0.96, -r * 0.08, -r);
      ctx.lineTo(0, -r * 0.82); // Classic notched sakura petal tip
      ctx.lineTo(r * 0.08, -r);
      ctx.bezierCurveTo(r * 0.48, -r * 0.96, r * 0.52, -r * 0.25, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    // Tiny warm crimson-pink center & stamens
    ctx.fillStyle = '#c85c7b';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.2, r * 0.18), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5be5d';
    for (let s = 0; s < 5; s++) {
      const sa = (s / 5) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.arc(Math.cos(sa) * r * 0.26, Math.sin(sa) * r * 0.26, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  for (let i = 0; i < 64; i++) {
    const pass = i / 64;
    const rr = Math.pow(rng(), 0.72) * size * 0.38;
    const th = rng() * Math.PI * 2;
    const x = size * 0.5 + Math.cos(th) * rr;
    const y = size * 0.49 + Math.sin(th) * rr;
    if (x < 16 || x > size - 16 || y < 16 || y > size - 16) continue;
    drawBlossom(x, y, 8.5 + rng() * 6.5, rng() * Math.PI * 2, pass);
  }
  ctx.restore();
}

function drawAtlasCamelliaTile(ctx, ox, oy, size, rng) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();
  ctx.translate(ox, oy);

  // Dense glossy dark-evergreen leaves with sunlit yellow-green new flush tips
  const pal = [
    '#1f3218', '#273f1e', '#304c24', '#3b5a2b',
    '#476732', '#56763a', '#6b8842', '#7e974a',
  ];

  for (let i = 0; i < 165; i++) {
    const pass = i / 165;
    const rr = Math.pow(rng(), 0.6) * size * 0.42;
    const th = rng() * Math.PI * 2;
    const x = size * 0.5 + Math.cos(th) * rr;
    const y = size * 0.5 + Math.sin(th) * rr;
    if (x < 12 || x > size - 12 || y < 12 || y > size - 12) continue;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(th + (rng() - 0.5) * 1.4);
    const len = 13 + rng() * 9;
    const wid = 6.2 + rng() * 3.8;
    const col = pal[Math.min(pal.length - 1, Math.floor(pass * pal.length * 0.9 + rng() * 1.5))];
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(len * 0.42, 0, len * 0.52, wid, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp waxy specular center rib characteristic of カンツバキ / サツキ
    ctx.strokeStyle = 'rgba(185, 208, 128, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.lineTo(len * 0.82, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Occasional small winter crimson camellia (カンツバキ) blossom accents
  for (let b = 0; b < 5; b++) {
    const rr = (0.1 + rng() * 0.58) * size * 0.36;
    const th = rng() * Math.PI * 2;
    const bx = size * 0.5 + Math.cos(th) * rr;
    const by = size * 0.5 + Math.sin(th) * rr;
    ctx.fillStyle = b % 2 === 0 ? '#a82a43' : '#c03c56';
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(bx + Math.cos(pa) * 3.4, by + Math.sin(pa) * 3.4, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#e5bc4d';
    ctx.beginPath();
    ctx.arc(bx, by, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Generates the shared 512x512 multi-species botanical alpha-cutout atlas CanvasTexture.
 * Quadrants:
 *   - Top-Left     (Q0): Zelkova (ケヤキ) serrated leaves & twigs
 *   - Top-Right    (Q1): Black Pine (クロマツ) stiff needle fans
 *   - Bottom-Left  (Q2): Sakura (ソメイヨシノ) blossom clusters & young leaves
 *   - Bottom-Right (Q3): Camellia / Satsuki (カンツバキ / サツキ) glossy hedge foliage
 *
 * @param {number} [seed=907]
 * @returns {THREE.CanvasTexture}
 */
export function createSanoBotanicalAtlasTexture(seed = 907) {
  const size = 512;
  const half = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  drawAtlasZelkovaTile(ctx, 0, 0, half, makeRng(seed + 11));
  drawAtlasBlackPineTile(ctx, half, 0, half, makeRng(seed + 29));
  drawAtlasSakuraTile(ctx, 0, half, half, makeRng(seed + 53));
  drawAtlasCamelliaTile(ctx, half, half, half, makeRng(seed + 83));

  // Softly trim each tile border inside its safe inset to avoid alphaTest quad clipping
  ctx.globalCompositeOperation = 'destination-in';
  const tileCoords = [[0, 0], [half, 0], [0, half], [half, half]];
  for (const [ox, oy] of tileCoords) {
    const cx = ox + half * 0.5;
    const cy = oy + half * 0.5;
    const mask = ctx.createRadialGradient(cx, cy, half * 0.34, cx, cy, half * 0.48);
    mask.addColorStop(0.0, 'rgba(255,255,255,1)');
    mask.addColorStop(0.84, 'rgba(255,255,255,1)');
    mask.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(ox, oy, half, half);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable 512x512 grayscale-neutral furrowed Japanese tree bark CanvasTexture
 * so vertex colors control per-species bark hue across all 5 species in 1 draw call.
 *
 * @param {number} [seed=613]
 * @returns {THREE.CanvasTexture}
 */
export function createSanoBarkTexture(seed = 613) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = makeRng(seed);

  ctx.fillStyle = '#cfcfcf';
  ctx.fillRect(0, 0, size, size);

  // Vertical bark furrows wrapping seamlessly along X and Y
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const w = 2 + rng() * 10;
    const tone = Math.floor(110 + rng() * 125);
    ctx.fillStyle = `rgba(${tone},${tone},${tone},0.34)`;
    ctx.fillRect(x, 0, w, size);
  }
  for (let i = 0; i < 240; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const h = 28 + rng() * 96;
    const w = 1.5 + rng() * 5.0;
    const dark = rng() > 0.32;
    ctx.fillStyle = dark ? 'rgba(62,58,54,0.42)' : 'rgba(235,232,226,0.22)';
    ctx.fillRect(x, y, w, h);
    if (y + h > size) ctx.fillRect(x, y - size, w, h);
  }
  // Subtle horizontal lenticel marks (helps cherry & zelkova authenticity)
  for (let i = 0; i < 95; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 10 + rng() * 24;
    ctx.fillStyle = 'rgba(205,198,192,0.2)';
    ctx.fillRect(x, y, w, 1.5 + rng() * 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Shared 2-Draw-Call Materials & Optional Wind-Sway Uniform Hook
// ============================================================================

/**
 * Injects gentle height-weighted wind sway into a foliage material.
 * Returns a `{ uTime }` uniform handle.
 */
function attachWindSway(material, amplitude = 0.055) {
  const windState = { uTime: { value: 0 } };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSanoWindTime = windState.uTime;
    shader.uniforms.uSanoWindAmp = { value: amplitude };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uSanoWindTime;
         uniform float uSanoWindAmp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float sanoW = clamp((position.y - 0.5) * 0.22, 0.0, 1.0);
         float sanoPh = position.x * 0.57 + position.z * 0.43;
         transformed.x += sin(uSanoWindTime * 1.35 + sanoPh) * uSanoWindAmp * sanoW;
         transformed.z += cos(uSanoWindTime * 1.05 + sanoPh * 1.3) * uSanoWindAmp * 0.65 * sanoW;`
      );
  };
  return windState;
}

/**
 * Creates the shared bark + foliage material pair (with matching alphaTest shadow depth material).
 *
 * @param {{ seed?: number, alphaTest?: number, windAmplitude?: number, barkTexture?: THREE.Texture, atlasTexture?: THREE.Texture }} [options]
 */
export function createSanoBotanicalMaterials(options = {}) {
  const {
    seed = 907,
    alphaTest = 0.44,
    windAmplitude = 0.055,
    barkTexture = null,
    atlasTexture = null,
  } = options;

  const barkMap = barkTexture || (typeof document !== 'undefined' ? createSanoBarkTexture(seed) : null);
  const foliageMap = atlasTexture || (typeof document !== 'undefined' ? createSanoBotanicalAtlasTexture(seed) : null);

  const barkMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.01,
  });

  const foliageMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageMap,
    alphaTest,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
  });
  const windState = attachWindSway(foliageMaterial, windAmplitude);

  const foliageDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: foliageMap,
    alphaTest,
  });

  return {
    barkMaterial,
    foliageMaterial,
    foliageDepthMaterial,
    barkMap,
    foliageMap,
    update(elapsedSec) {
      windState.uTime.value = elapsedSec;
    },
    dispose() {
      barkMaterial.dispose();
      foliageMaterial.dispose();
      foliageDepthMaterial.dispose();
      if (!barkTexture && barkMap) barkMap.dispose();
      if (!atlasTexture && foliageMap) foliageMap.dispose();
    },
  };
}

// ============================================================================
// Species Dispatcher & Unified 2-Draw-Call Instancing / Merge Batch Builder
// ============================================================================

/**
 * Generates deterministic `{ bark, foliage, meta }` geometry pair for any Sano species id.
 */
export function createSanoSpeciesGeometry(species, opts = {}) {
  const seed = opts.seed ?? 101;
  switch (species) {
    case SANO_SPECIES_IDS.BOULEVARD_PRUNED_ZELKOVA:
      return createBoulevardPrunedZelkovaGeometry(seed);
    case SANO_SPECIES_IDS.NIWAKI_BLACK_PINE:
      return createNiwakiBlackPineGeometry(seed);
    case SANO_SPECIES_IDS.SHIROYAMA_SAKURA:
      return createShiroyamaSakuraGeometry(seed);
    case SANO_SPECIES_IDS.TEMPLE_MATURE_ZELKOVA:
      return createTempleMatureZelkovaGeometry(seed);
    case SANO_SPECIES_IDS.CLIPPED_CAMELLIA_HEDGE:
      return createClippedCamelliaHedgeGeometry(opts.len ?? 2.4, opts.h ?? 0.72, seed);
    default:
      throw new Error(`Unknown Sano botanical species: "${species}"`);
  }
}

function cloneAndTransform(geom, matrix, tintColor = null) {
  const g = geom.clone();
  g.applyMatrix4(matrix);
  if (tintColor && g.attributes.color) {
    const col = g.attributes.color;
    for (let i = 0; i < col.count; i++) {
      col.setXYZ(
        i,
        clamp(col.getX(i) * tintColor[0], 0.02, 1.35),
        clamp(col.getY(i) * tintColor[1], 0.02, 1.35),
        clamp(col.getZ(i) * tintColor[2], 0.02, 1.35)
      );
    }
    col.needsUpdate = true;
  }
  return g;
}

/**
 * Builds an entire mixed-species Sano urban flora batch in EXACTLY **2 draw calls**:
 *   - `group` containing:
 *       1. `barkMesh`    (`THREE.Mesh` — all species trunks/limbs/stems, outward-wound)
 *       2. `foliageMesh` (`THREE.Mesh` — all species leaves/needles/blossoms/hedges, alphaTest: 0.44)
 *
 * @param {Array<{
 *   species: string,
 *   x?: number, y?: number, z?: number,
 *   yaw?: number,
 *   scale?: number, scaleX?: number, scaleY?: number, scaleZ?: number,
 *   seed?: number,
 *   len?: number, h?: number,
 *   tint?: [number, number, number]
 * }>} placements
 * @param {object} [options]
 * @returns {{
 *   group: THREE.Group,
 *   barkMesh: THREE.Mesh|null,
 *   foliageMesh: THREE.Mesh|null,
 *   materials: object,
 *   drawCalls: number,
 *   instanceCount: number,
 *   update: (elapsedSec: number) => void,
 *   dispose: () => void,
 * }}
 */
export function buildSanoBotanicalsBatch(placements = [], options = {}) {
  const group = new THREE.Group();
  group.name = options.name || 'SanoBotanicalsBatch';
  const materials = options.materials || createSanoBotanicalMaterials(options);
  const ownsMaterials = !options.materials;

  if (!placements.length) {
    return {
      group,
      barkMesh: null,
      foliageMesh: null,
      materials,
      drawCalls: 0,
      instanceCount: 0,
      update: materials.update,
      dispose: () => {
        if (ownsMaterials) materials.dispose();
      },
    };
  }

  // Cache deterministic prototypes by (species, seed, len, h) to avoid redundant generation
  const protoCache = new Map();
  const barkParts = [];
  const folParts = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const seed = p.seed ?? ((i * 37 + 101) % 5);
    const key = p.species === SANO_SPECIES_IDS.CLIPPED_CAMELLIA_HEDGE
      ? `${p.species}:${seed}:${(p.len ?? 2.4).toFixed(2)}:${(p.h ?? 0.72).toFixed(2)}`
      : `${p.species}:${seed}`;
    let proto = protoCache.get(key);
    if (!proto) {
      proto = createSanoSpeciesGeometry(p.species, { seed, len: p.len, h: p.h });
      protoCache.set(key, proto);
    }

    pos.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    quat.setFromAxisAngle(yAxis, p.yaw ?? 0);
    const s = p.scale ?? 1.0;
    scl.set(p.scaleX ?? s, p.scaleY ?? s, p.scaleZ ?? s);
    mat4.compose(pos, quat, scl);

    barkParts.push(cloneAndTransform(proto.bark, mat4, p.barkTint || null));
    folParts.push(cloneAndTransform(proto.foliage, mat4, p.tint || null));
  }

  const mergedBark = mergeGeometries(barkParts, false);
  const mergedFol = mergeGeometries(folParts, false);
  barkParts.forEach((g) => g.dispose());
  folParts.forEach((g) => g.dispose());
  protoCache.forEach((proto) => {
    proto.bark.dispose();
    proto.foliage.dispose();
  });

  if (!mergedBark || !mergedFol) {
    throw new Error('Failed to merge Sano botanical geometries.');
  }

  const barkMesh = new THREE.Mesh(mergedBark, materials.barkMaterial);
  barkMesh.name = 'SanoBotanicalsBark';
  barkMesh.castShadow = options.castShadow ?? true;
  barkMesh.receiveShadow = options.receiveShadow ?? true;

  const foliageMesh = new THREE.Mesh(mergedFol, materials.foliageMaterial);
  foliageMesh.name = 'SanoBotanicalsFoliage';
  foliageMesh.castShadow = options.castShadow ?? true;
  foliageMesh.receiveShadow = options.receiveShadow ?? true;
  foliageMesh.userData.skipGtao = true;
  foliageMesh.customDepthMaterial = materials.foliageDepthMaterial;

  group.add(barkMesh);
  group.add(foliageMesh);

  return {
    group,
    barkMesh,
    foliageMesh,
    materials,
    drawCalls: 2,
    instanceCount: placements.length,
    update: materials.update,
    dispose() {
      mergedBark.dispose();
      mergedFol.dispose();
      if (ownsMaterials) materials.dispose();
    },
  };
}
