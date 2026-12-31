import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EKIMAE_CORRIDOR_HERO_IDS } from '../src/world/corridorEkimae.js';
import { HONCHO_CORRIDOR_HERO_IDS } from '../src/world/corridorHoncho.js';
import {
  OOMACHI_BUILDING_SPECS,
  OOMACHI_OWNED_HERO_IDS,
  OOMACHI_SUPPRESS_IDS,
  REIHEISHI_CORRIDOR_HERO_IDS,
  ReiheishiCorridorHeroes,
  createReiheishiCorridor,
} from '../src/world/corridorReiheishi.js';
import { SOUTH_TAISHO_HERO_IDS } from '../src/world/corridorSouthAndTaisho.js';
import { YOROZU_TONO_CORRIDOR_HERO_IDS } from '../src/world/corridorYorozuTono.js';
import { STATION_PLAZA_HERO_IDS } from '../src/world/stationPlaza.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OOMACHI_AUDIT_PATH = path.join(ROOT, 'scripts/audit/loc_fix_08_oomachi.json');
const LANDMARKS_PATH = path.join(ROOT, 'src/world/landmarks.js');

function extractLandmarksHeroIds() {
  const source = fs
    .readFileSync(LANDMARKS_PATH, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const match = source.match(/registerCustomHeroIds\?\.\(\s*\[([\s\S]*?)\]/);
  if (!match) {
    throw new Error('Could not find registerCustomHeroIds([...]) in src/world/landmarks.js');
  }
  return [...match[1].matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));
}

function createMockContext2D() {
  return {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    fillText() {},
    strokeText() {},
    drawImage() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
}

function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext() {
            return createMockContext2D();
          },
        };
      }
      return {};
    },
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

function computeSignedVolume(geometry) {
  const pos = geometry.attributes.position;
  if (!pos) return 0;
  const idx = geometry.index;
  const count = idx ? idx.count : pos.count;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < count; i += 3) {
    const a = idx ? idx.getX(i) : i;
    const b = idx ? idx.getX(i + 1) : i + 1;
    const c = idx ? idx.getX(i + 2) : i + 2;
    v0.fromBufferAttribute(pos, a);
    v1.fromBufferAttribute(pos, b);
    v2.fromBufferAttribute(pos, c);
    cross.crossVectors(v1, v2);
    sum += v0.dot(cross) / 6;
  }
  return sum;
}

function inspectGeometryIntegrity(group) {
  let meshCount = 0;
  let doubleSideCount = 0;
  let flippedTris = 0;
  let nonFiniteVerts = 0;
  let nonFiniteNormals = 0;
  let zeroNormals = 0;
  let nonFiniteUvs = 0;
  let negativeScales = 0;
  const flippedBuckets = [];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();
  const avgN = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();

  group.traverse((obj) => {
    if (obj.scale.x <= 0 || obj.scale.y <= 0 || obj.scale.z <= 0) {
      negativeScales += 1;
    }
    if (!obj.isMesh) return;
    meshCount += 1;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat?.side === THREE.DoubleSide) doubleSideCount += 1;
    }

    const g = obj.geometry;
    const pos = g?.attributes?.position;
    const norm = g?.attributes?.normal;
    const uv = g?.attributes?.uv;
    if (!pos) return;

    for (let i = 0; i < pos.count; i++) {
      if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
        nonFiniteVerts += 1;
      }
    }

    if (norm) {
      for (let i = 0; i < norm.count; i++) {
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const nz = norm.getZ(i);
        if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
          nonFiniteNormals += 1;
        } else if (nx * nx + ny * ny + nz * nz < 0.01) {
          zeroNormals += 1;
        }
      }

      const idx = g.index;
      const triCount = idx ? idx.count : pos.count;
      for (let i = 0; i < triCount; i += 3) {
        const a = idx ? idx.getX(i) : i;
        const b = idx ? idx.getX(i + 1) : i + 1;
        const c = idx ? idx.getX(i + 2) : i + 2;
        v0.fromBufferAttribute(pos, a);
        v1.fromBufferAttribute(pos, b);
        v2.fromBufferAttribute(pos, c);
        e1.subVectors(v1, v0);
        e2.subVectors(v2, v0);
        triN.crossVectors(e1, e2);
        const lenSq = triN.lengthSq();
        if (lenSq < 1e-12) continue;
        triN.divideScalar(Math.sqrt(lenSq));

        n0.fromBufferAttribute(norm, a);
        n1.fromBufferAttribute(norm, b);
        n2.fromBufferAttribute(norm, c);
        avgN.copy(n0).add(n1).add(n2);
        if (avgN.lengthSq() < 1e-12) continue;
        avgN.normalize();

        if (triN.dot(avgN) < -0.1) flippedTris += 1;
      }
    }

    if (uv) {
      for (let i = 0; i < uv.count; i++) {
        if (!Number.isFinite(uv.getX(i)) || !Number.isFinite(uv.getY(i))) {
          nonFiniteUvs += 1;
        }
      }
    }

    if (obj.name.endsWith('_opaque') || obj.name.endsWith('_metal')) {
      const vol = computeSignedVolume(g);
      if (vol <= 0) {
        flippedBuckets.push({ name: obj.name, volume: vol });
      }
    }
  });

  return {
    meshCount,
    doubleSideCount,
    flippedTris,
    nonFiniteVerts,
    nonFiniteNormals,
    zeroNormals,
    nonFiniteUvs,
    negativeScales,
    flippedBuckets,
  };
}

function boxesOverlap2D(a, b, tol = 0.001) {
  const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (overlapX > tol && overlapZ > tol) {
    return { overlapX, overlapZ };
  }
  return null;
}

describe('corridorReiheishi Stage 2 hero IDs & loc_fix_08_oomachi.json specs', () => {
  it('exports 27 unique REIHEISHI_CORRIDOR_HERO_IDS (22 owned + 5 suppress), excludes ghost 334, and has 0 overlaps vs all other modules', () => {
    expect(REIHEISHI_CORRIDOR_HERO_IDS).toHaveLength(27);
    expect(OOMACHI_OWNED_HERO_IDS).toHaveLength(22);
    expect(OOMACHI_SUPPRESS_IDS).toEqual([752, 1913, 3865, 5191, 6426]);

    // Ghost ID 334 must be removed
    expect(REIHEISHI_CORRIDOR_HERO_IDS).not.toContain(334);
    expect(OOMACHI_OWNED_HERO_IDS).not.toContain(334);
    expect(OOMACHI_SUPPRESS_IDS).not.toContain(334);

    // Migrated legacy DaishiSouth IDs must be absent
    for (const id of [815, 425, 1835, 3348, 1172]) {
      expect(REIHEISHI_CORRIDOR_HERO_IDS).not.toContain(id);
    }

    const seen = new Set();
    const dupes = [];
    for (const id of REIHEISHI_CORRIDOR_HERO_IDS) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);

    // Exact union of owned (22) + suppress (5)
    expect(new Set([...OOMACHI_OWNED_HERO_IDS, ...OOMACHI_SUPPRESS_IDS])).toEqual(seen);

    const others = {
      HONCHO: HONCHO_CORRIDOR_HERO_IDS,
      YOROZU_TONO: YOROZU_TONO_CORRIDOR_HERO_IDS,
      EKIMAE: EKIMAE_CORRIDOR_HERO_IDS,
      STATION_PLAZA: STATION_PLAZA_HERO_IDS,
      SOUTH_TAISHO: [...SOUTH_TAISHO_HERO_IDS],
      LANDMARKS: extractLandmarksHeroIds(),
    };

    const overlaps = [];
    for (const [name, list] of Object.entries(others)) {
      for (const id of list) {
        if (seen.has(id)) overlaps.push({ module: name, id });
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('matches loc_fix_08_oomachi.json hero/suppress IDs and key architectural corrections', () => {
    const audit = JSON.parse(fs.readFileSync(OOMACHI_AUDIT_PATH, 'utf8'));
    expect(new Set(OOMACHI_OWNED_HERO_IDS)).toEqual(new Set(audit.oomachi_owned_hero_ids));
    expect(new Set(OOMACHI_SUPPRESS_IDS)).toEqual(new Set(audit.oomachi_suppress_ids));

    const specById = new Map(OOMACHI_BUILDING_SPECS.map((s) => [s.id, s]));
    expect(OOMACHI_BUILDING_SPECS).toHaveLength(22);

    // 1. All 12 newly added missing heroes exist
    for (const id of [311, 1742, 1391, 2909, 1409, 923, 1497, 824, 2324, 3035, 582, 549]) {
      expect(specById.has(id), `Missing newly added Oomachi hero id=${id}`).toBe(true);
    }

    // 2. 日野政酒店（松乃梅） relocated to 923 (2F h=7.2m) and separated from 2909
    const hinomasa = specById.get(923);
    expect(hinomasa.name).toContain('日野政酒店');
    expect(hinomasa.h).toBeCloseTo(7.2, 1);
    expect(hinomasa.cx).toBeCloseTo(-664.99, 1);
    expect(specById.get(2909).name).not.toContain('日野政酒店');

    // 3. Café どんぐり main north wing on 58 + carport 3028
    expect(specById.get(58).name).toContain('どんぐり');
    expect(specById.get(58).cx).toBeCloseTo(-528.34, 1);
    expect(specById.get(3028).name).toContain('車庫');

    // 4. 育成館幼稚園 (89) yaw=-0.0557 & absorbs 3865
    expect(specById.get(89).yaw).toBeCloseTo(-0.0557, 3);
    expect(specById.get(89).absorbs).toContain(3865);

    // 5. 栃木情報センター (674) yaw=3.0713 & NW blue vertical sign
    expect(specById.get(674).yaw).toBeCloseTo(3.0713, 3);

    // 6. アカサカ釣具 (177) yaw=-0.1148 & absorbs 6426
    expect(specById.get(177).yaw).toBeCloseTo(-0.1148, 3);
    expect(specById.get(177).absorbs).toContain(6426);

    // 7. Key street-level landmark placements verified in source (妙音寺 stone pillars z=278.2, 栃木看板 NW, Daiwa/Shimano SW)
    const src = fs.readFileSync(path.join(ROOT, 'src/world/corridorReiheishi.js'), 'utf8');
    expect(src).toMatch(/b\.push\(-659\.2,\s*gY,\s*278\.2/);
    expect(src).toMatch(/b\.push\(-651\.4,\s*gY,\s*278\.2/);
    expect(src).toMatch(/b\.signDouble\(1\.05,\s*4\.5,\s*7\.7,\s*11\.4,\s*5\.85,\s*s\.tochigiSign/);
    expect(src).toMatch(/s\.daiwaPole/);
    expect(src).toMatch(/s\.shimanoPole/);
  });

  it('has zero pairwise bounding overlaps across OOMACHI_BUILDING_SPECS', () => {
    const overlaps = [];
    for (let i = 0; i < OOMACHI_BUILDING_SPECS.length; i++) {
      for (let j = i + 1; j < OOMACHI_BUILDING_SPECS.length; j++) {
        const a = OOMACHI_BUILDING_SPECS[i];
        const b = OOMACHI_BUILDING_SPECS[j];
        const hit = boxesOverlap2D(a.bounds, b.bounds);
        if (hit) overlaps.push({ a: a.id, b: b.id, ...hit });
      }
    }
    expect(overlaps).toEqual([]);
  });
});

describe('ReiheishiCorridorHeroes runtime geometry, budgets, culling & cleanup', () => {
  it('meets draw call < 25, flipped: 0, zeroNormals: 0, nans: 0, doubleSide: 0, grounded foundations, shadowDist <= 55m & dispose()', () => {
    withMockDocument(() => {
      const registrations = [];
      const mockCityManager = {
        registerCustomHeroIds(ids, opts) {
          registrations.push({ ids: [...ids], opts });
        },
      };
      const scene = new THREE.Scene();
      const heroes = new ReiheishiCorridorHeroes(scene, { getHeightAt: () => 0 }, mockCityManager);

      expect(heroes.group.parent).toBe(scene);
      expect(registrations.length).toBeGreaterThanOrEqual(1);

      expect(heroes.totalDrawCalls).toBeGreaterThan(0);
      expect(heroes.totalDrawCalls).toBeLessThan(25);

      const report = inspectGeometryIntegrity(heroes.group);
      expect(report.meshCount).toBe(heroes.totalDrawCalls);
      expect(report.doubleSideCount).toBe(0);
      expect(report.negativeScales).toBe(0);
      expect(report.nonFiniteVerts).toBe(0);
      expect(report.nonFiniteNormals).toBe(0);
      expect(report.zeroNormals).toBe(0);
      expect(report.nonFiniteUvs).toBe(0);
      expect(report.flippedTris).toBe(0);
      expect(report.flippedBuckets).toEqual([]);

      // Grounded foundations (minY <= 0) on every subgroup
      for (const subgroup of heroes.group.children) {
        const box = new THREE.Box3().setFromObject(subgroup);
        expect(box.min.y, `${subgroup.name} foundation should be grounded (minY <= 0)`).toBeLessThanOrEqual(
          0,
        );
      }

      // Shadow culling strictly <= 55m
      expect(heroes._cullEntries.length).toBeGreaterThan(0);
      for (const entry of heroes._cullEntries) {
        expect(entry.shadowDist, 'Reiheishi shadowDist must be <= 55m').toBeLessThanOrEqual(55);
      }

      // Stand inside east Oomachi -> visible + shadows ON
      heroes.update(0.016, 0.0, { x: -576, z: 275 });
      expect(heroes._cullEntries[0].subgroup.visible).toBe(true);
      expect(heroes._cullEntries[0].subgroup.children.some((c) => c.castShadow)).toBe(true);

      // Move > 55m away from all Oomachi subgroups -> shadows OFF
      heroes.update(0.016, 0.0, { x: -576, z: 420 });
      for (const entry of heroes._cullEntries) {
        expect(entry.subgroup.children.some((c) => c.castShadow)).toBe(false);
      }

      // Move > 440m away -> subgroups culled
      heroes.update(0.016, 0.5, { x: 200, z: 280 });
      for (const entry of heroes._cullEntries) {
        expect(entry.subgroup.visible).toBe(false);
      }

      // Clean dispose removes from scene
      heroes.dispose();
      expect(heroes.group.parent).toBeNull();
      expect(scene.children).toHaveLength(0);
    });
  });

  it('constructs via createReiheishiCorridor helper and disposes cleanly', () => {
    withMockDocument(() => {
      const scene = new THREE.Scene();
      const api = createReiheishiCorridor({ scene, terrain: null, cityManager: null });
      expect(api.totalDrawCalls).toBeLessThan(25);
      expect(api.group.parent).toBe(scene);
      api.update(0.016, 0.2, { x: -660, z: 280 });
      api.dispose();
      expect(api.group.parent).toBeNull();
    });
  });
});
