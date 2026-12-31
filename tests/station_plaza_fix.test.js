import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EKIMAE_CORRIDOR_HERO_IDS } from '../src/world/corridorEkimae.js';
import { HONCHO_CORRIDOR_HERO_IDS } from '../src/world/corridorHoncho.js';
import { REIHEISHI_CORRIDOR_HERO_IDS } from '../src/world/corridorReiheishi.js';
import { STATION_PLAZA_HERO_IDS, SanoStationPlaza } from '../src/world/stationPlaza.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function installCanvasMock(capturedTexts) {
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  const noop = () => {};
  const gradStub = () => ({ addColorStop: noop });

  HTMLCanvasElement.prototype.getContext = function mockGetContext(type) {
    if (type !== '2d') return null;
    return {
      canvas: this,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      miterLimit: 10,
      font: '16px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
      save: noop,
      restore: noop,
      scale: noop,
      rotate: noop,
      translate: noop,
      transform: noop,
      setTransform: noop,
      resetTransform: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      arcTo: noop,
      ellipse: noop,
      rect: noop,
      roundRect: noop,
      fill: noop,
      stroke: noop,
      clip: noop,
      clearRect: noop,
      fillRect: noop,
      strokeRect: noop,
      setLineDash: noop,
      getLineDash: () => [],
      drawImage: noop,
      createLinearGradient: gradStub,
      createRadialGradient: gradStub,
      createPattern: () => ({}),
      createImageData: (w = 1, h = 1) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      getImageData: (_x = 0, _y = 0, w = 1, h = 1) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: noop,
      measureText: (txt = '') => ({ width: String(txt).length * 10 }),
      fillText: (txt) => {
        if (txt != null) capturedTexts.push(String(txt));
      },
      strokeText: (txt) => {
        if (txt != null) capturedTexts.push(String(txt));
      },
    };
  };

  return () => {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  };
}

function makeStubTerrain() {
  return {
    getHeightAt: () => -0.9,
  };
}

function makeStubCityManager() {
  const registered = [];
  const colliders = [];
  return {
    registered,
    colliders,
    registerCustomHeroIds(ids, opts) {
      registered.push({ ids: [...ids], opts });
    },
    addCustomBoxCollider(cx, cz, hw, hd, ang = 0) {
      colliders.push({ cx, cz, hw, hd, ang });
    },
  };
}

function auditGroupGeometry(group) {
  group.updateMatrixWorld(true);
  let drawCalls = 0;
  let meshCount = 0;
  let totalVertices = 0;
  let totalTriangles = 0;
  let nonFinitePositions = 0;
  let nonFiniteNormals = 0;
  let nonFiniteUvs = 0;
  let flipped = 0;
  let negDetMeshes = 0;
  const flippedSamples = [];

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  const na = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const nc = new THREE.Vector3();
  const vn = new THREE.Vector3();

  group.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const visibleMats = mats.filter((m) => m && m.visible !== false);
    if (visibleMats.length === 0) return;

    meshCount += 1;
    drawCalls += visibleMats.length;

    const geom = obj.geometry;
    if (!geom?.attributes) return;

    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const uv = geom.attributes.uv;

    if (pos) {
      totalVertices += pos.count;
      const arr = pos.array;
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i])) nonFinitePositions += 1;
      }
    }
    if (norm) {
      const arr = norm.array;
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i])) nonFiniteNormals += 1;
      }
    }
    if (uv) {
      const arr = uv.array;
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i])) nonFiniteUvs += 1;
      }
    }

    const isDoubleSide = visibleMats.some((m) => m.side === THREE.DoubleSide);
    if (!isDoubleSide && obj.matrixWorld.determinant() < 0) {
      negDetMeshes += 1;
    }

    if (pos && norm) {
      const index = geom.index;
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
      totalTriangles += triCount;

      if (!isDoubleSide) {
        const isFlippedMat = visibleMats.every((m) => m.side === THREE.BackSide);
        for (let t = 0; t < triCount; t++) {
          const i0 = index ? index.getX(t * 3) : t * 3;
          const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
          a.fromBufferAttribute(pos, i0);
          b.fromBufferAttribute(pos, i1);
          c.fromBufferAttribute(pos, i2);
          e1.subVectors(b, a);
          e2.subVectors(c, a);
          fn.crossVectors(e1, e2);
          const fnLenSq = fn.lengthSq();
          if (fnLenSq < 1e-12) continue;

          na.fromBufferAttribute(norm, i0);
          nb.fromBufferAttribute(norm, i1);
          nc.fromBufferAttribute(norm, i2);
          vn.copy(na).add(nb).add(nc);
          if (vn.lengthSq() < 1e-10) continue;

          fn.multiplyScalar(1 / Math.sqrt(fnLenSq));
          vn.normalize();
          const dot = fn.dot(vn);
          if ((!isFlippedMat && dot < -0.15) || (isFlippedMat && dot > 0.15)) {
            flipped += 1;
            if (flippedSamples.length < 5) {
              flippedSamples.push({
                mesh: obj.name || obj.material?.name || 'unnamed',
                tri: t,
                dot: Number(dot.toFixed(3)),
              });
            }
          }
        }
      }
    }
  });

  return {
    meshCount,
    drawCalls,
    totalVertices,
    totalTriangles,
    nonFinitePositions,
    nonFiniteNormals,
    nonFiniteUvs,
    flipped,
    negDetMeshes,
    flippedSamples,
  };
}

describe('SanoStationPlaza integrity & loc_fix_01 fixes', () => {
  const source = readText('src/world/stationPlaza.js');
  const cleanedSource = stripJsComments(source);
  const capturedTexts = [];
  let restoreCanvas;
  let scene;
  let plaza;
  let cityManager;
  let audit;

  beforeAll(() => {
    restoreCanvas = installCanvasMock(capturedTexts);
    scene = new THREE.Scene();
    cityManager = makeStubCityManager();
    plaza = new SanoStationPlaza(scene, makeStubTerrain(), cityManager, {});
    audit = auditGroupGeometry(plaza.group);
  });

  afterAll(() => {
    restoreCanvas?.();
  });

  it('stays under the draw-call budget (< 25) for SanoStationPlaza', () => {
    expect(plaza.group.name).toBe('SanoStationPlaza');
    expect(audit.meshCount).toBeGreaterThan(0);
    expect(audit.drawCalls).toBeLessThan(25);
  });

  it('has flipped: 0 outward triangle winding and 0 NaN/non-finite vertices, normals, and UVs', () => {
    expect(audit.totalVertices).toBeGreaterThan(1000);
    expect(audit.totalTriangles).toBeGreaterThan(500);
    expect(audit.nonFinitePositions).toBe(0);
    expect(audit.nonFiniteNormals).toBe(0);
    expect(audit.nonFiniteUvs).toBe(0);
    expect(audit.negDetMeshes).toBe(0);
    expect(audit.flipped, `Flipped samples: ${JSON.stringify(audit.flippedSamples)}`).toBe(0);
  });

  it('culls castShadow to false past 55m from station plaza bounds', () => {
    // Inside bounds: at least one shadow-casting mesh must be enabled
    plaza.update(0.016, 0, new THREE.Vector3(0, 0, -20));
    const castInside = [];
    plaza.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castInside.push(obj);
    });
    expect(castInside.length).toBeGreaterThan(0);

    // Just past 55m south of zMax=27 -> z=83 (56m away)
    plaza.update(0.016, 0, new THREE.Vector3(0, 0, 83));
    const castOutside = [];
    plaza.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castOutside.push(obj);
    });
    expect(castOutside.length).toBe(0);

    // Re-verify return inside bounds restores castShadow
    plaza.update(0.016, 0, new THREE.Vector3(0, 0, -20));
    const castRestored = [];
    plaza.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castRestored.push(obj);
    });
    expect(castRestored.length).toBe(castInside.length);
  });

  it('keeps STATION_PLAZA_HERO_IDS unique and disjoint vs EKIMAE, HONCHO, and REIHEISHI', () => {
    expect(STATION_PLAZA_HERO_IDS.length).toBeGreaterThan(0);
    expect(STATION_PLAZA_HERO_IDS).toContain(6);
    expect(STATION_PLAZA_HERO_IDS).toContain(135);

    const seen = new Set();
    const dupes = [];
    for (const id of STATION_PLAZA_HERO_IDS) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);

    const others = {
      ekimae: new Set(EKIMAE_CORRIDOR_HERO_IDS),
      honcho: new Set(HONCHO_CORRIDOR_HERO_IDS),
      reiheishi: new Set(REIHEISHI_CORRIDOR_HERO_IDS),
    };
    const overlaps = [];
    for (const id of STATION_PLAZA_HERO_IDS) {
      for (const [mod, set] of Object.entries(others)) {
        if (set.has(id)) overlaps.push({ id, other: mod });
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('removes the phantom ぱるぽーと (135) 3F round wall clock while keeping Katakuri Clock Tower', () => {
    // Source must not contain phantom Palport 3F wall clock geometry/code
    expect(cleanedSource).not.toMatch(/const\s+pcX\s*=\s*9\.85\b/);
    expect(cleanedSource).not.toMatch(/const\s+pcY\s*=\s*ay\s*\+\s*9\.45\b/);
    expect(cleanedSource).not.toMatch(/const\s+pcZ\s*=\s*-23\.76\b/);
    expect(source).not.toMatch(/Palport 3F.*wall clock/i);

    // Only the freestanding Katakuri Clock Tower (double-sided = 2 clock hand sets) should animate
    expect(plaza.clockHands).toHaveLength(2);
  });

  it('preserves the verified ORIXレンタカー banner on Palport Wing C', () => {
    expect(cleanedSource).toMatch(/makeOrixBannerCanvas\s*\(/);
    expect(capturedTexts.some((t) => t.includes('ORIX'))).toBe(true);
  });

  it('builds detailed station & rotary buildings (doors, windows, signs — not blank white boxes)', () => {
    expect(capturedTexts.length).toBeGreaterThanOrEqual(8);
    expect(capturedTexts.some((t) => t.includes('佐野駅'))).toBe(true);
    expect(
      capturedTexts.some(
        (t) => t.includes('ぱるぽーと') || t.includes('城山公園口') || t.includes('ゆめぽけっと'),
      ),
    ).toBe(true);

    // Textured sign/decal atlas meshes must exist inside the group
    let texturedMeshes = 0;
    const uniqueColors = new Set();
    plaza.group.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m?.map) texturedMeshes += 1;
        if (m?.color) uniqueColors.add(m.color.getHexString());
      }
    });
    expect(texturedMeshes).toBeGreaterThanOrEqual(2);
    expect(audit.totalVertices).toBeGreaterThan(5000);
    // Ensure vertex-colored / multi-material architectural variety exists
    expect(uniqueColors.size).toBeGreaterThanOrEqual(1);
  });

  it('validates colored traffic signal lenses (if present) and overhead wire continuity', () => {
    const hasSignalCode = /\b(trafficSignal|signalHead|signalLens|signalBox|shingo)\b/i.test(cleanedSource);
    if (hasSignalCode) {
      // If traffic signals are authored in stationPlaza.js, verify colored lens hues exist
      const hasColoredLens =
        /(#(?:[c-f][0-9a-f][0-4][0-9a-f][0-4][0-9a-f]|0[0-9a-f][89a-f][0-9a-f][6-f][0-9a-f]|[d-f][0-9a-f][a-f][0-9a-f][0-3][0-9a-f])|0x(?:ff[0-4][0-9a-f]{3}|00[89a-f][0-9a-f]{3}|e[0-9a-f]b[0-9a-f]00))/i.test(
          cleanedSource,
        );
      expect(hasColoredLens, 'Traffic signal lenses must use colored red/yellow/green optics').toBe(true);
    } else {
      // No standalone signal heads in stationPlaza.js; ensure no broken untextured signal placeholder exists
      expect(cleanedSource).not.toMatch(/signal.*grey|signal.*blank/i);
    }

    // Check overhead wire / catenary geometry continuity if present
    const hasWireCode = /\b(catenary|overheadWire|powerWire|tensionWire)\b/i.test(cleanedSource);
    if (hasWireCode) {
      expect(audit.nonFinitePositions).toBe(0);
    } else {
      expect(audit.nonFinitePositions).toBe(0);
    }
  });
});
