import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EKIMAE_CORRIDOR_HERO_IDS } from '../src/world/corridorEkimae.js';
import {
  HONCHO_BUILDING_SPECS,
  HONCHO_CORRIDOR_HERO_IDS,
  HonchoCorridorHeroes,
  createHonchoCorridor,
} from '../src/world/corridorHoncho.js';
import { REIHEISHI_CORRIDOR_HERO_IDS } from '../src/world/corridorReiheishi.js';
import { YOROZU_TONO_CORRIDOR_HERO_IDS } from '../src/world/corridorYorozuTono.js';
import { STATION_PLAZA_HERO_IDS } from '../src/world/stationPlaza.js';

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

describe('corridorHoncho hero IDs & spatial specs', () => {
  it('exports unique HONCHO_CORRIDOR_HERO_IDS disjoint from YOROZU_TONO, EKIMAE, STATION_PLAZA, and REIHEISHI', () => {
    expect(HONCHO_CORRIDOR_HERO_IDS.length).toBeGreaterThan(0);
    const seen = new Set();
    const dupes = [];
    for (const id of HONCHO_CORRIDOR_HERO_IDS) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);

    const others = {
      YOROZU_TONO: YOROZU_TONO_CORRIDOR_HERO_IDS,
      EKIMAE: EKIMAE_CORRIDOR_HERO_IDS,
      STATION_PLAZA: STATION_PLAZA_HERO_IDS,
      REIHEISHI: REIHEISHI_CORRIDOR_HERO_IDS,
    };

    const overlaps = [];
    for (const [name, list] of Object.entries(others)) {
      for (const id of list) {
        if (seen.has(id)) overlaps.push({ module: name, id });
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('includes all 7 previously missing Honcho shops (644, 114, 1342, 391, 2562, 497, 2492)', () => {
    const required = [644, 114, 1342, 391, 2562, 497, 2492];
    const heroSet = new Set(HONCHO_CORRIDOR_HERO_IDS);
    const specById = new Map(HONCHO_BUILDING_SPECS.map((s) => [s.id, s]));
    for (const id of required) {
      expect(heroSet.has(id), `Missing hero id ${id} in HONCHO_CORRIDOR_HERO_IDS`).toBe(true);
      expect(specById.has(id), `Missing spec for id ${id} in HONCHO_BUILDING_SPECS`).toBe(true);
    }
    expect(specById.get(644).name).toContain('SATOH');
    expect(specById.get(114).facing).toBe('EAST');
    expect(specById.get(1342).facing).toBe('EAST');
    expect(specById.get(391).name).toContain('渡邊硝子');
    expect(specById.get(2562).name).toContain('ますや');
    expect(specById.get(497).name).toContain('タマカワ');
    expect(specById.get(2492).name).toContain('初谷');
  });

  it('clamps 佐野信用金庫 本店 (60, w <= 17.2) and 細川金物店 (227) with a non-overlapping gap', () => {
    const specById = new Map(HONCHO_BUILDING_SPECS.map((s) => [s.id, s]));
    const shinkin = specById.get(60);
    const hosokawa = specById.get(227);
    expect(shinkin).toBeDefined();
    expect(hosokawa).toBeDefined();

    expect(shinkin.w).toBeLessThanOrEqual(17.2);
    expect(shinkin.maxX - shinkin.minX).toBeLessThanOrEqual(17.2);
    expect(shinkin.absorbs).toContain(5211);

    const gapX = hosokawa.minX - shinkin.maxX;
    expect(gapX, 'Hosokawa (227) must clear Sano Shinkin (60) without overlap').toBeGreaterThan(0);
    expect(boxesOverlap2D(shinkin, hosokawa)).toBeNull();
  });

  it('has zero pairwise bounding overlaps across HONCHO_BUILDING_SPECS', () => {
    const overlaps = [];
    for (let i = 0; i < HONCHO_BUILDING_SPECS.length; i++) {
      for (let j = i + 1; j < HONCHO_BUILDING_SPECS.length; j++) {
        const a = HONCHO_BUILDING_SPECS[i];
        const b = HONCHO_BUILDING_SPECS[j];
        const hit = boxesOverlap2D(a, b);
        if (hit) {
          overlaps.push({ a: a.id, b: b.id, ...hit });
        }
      }
    }
    expect(overlaps).toEqual([]);
  });
});

describe('createHonchoCorridor runtime geometry, budgets & signage visibility', () => {
  it('meets draw call < 25, flipped: 0, doubleSide: 0, 0 NaNs, grounded foundations, pylon placement, <=55m shadow cull & dispose()', () => {
    withMockDocument(() => {
      const registered = [];
      const mockCityManager = {
        registerCustomHeroIds(ids) {
          for (const id of ids) registered.push(id);
        },
      };
      const scene = new THREE.Scene();
      const api = createHonchoCorridor({
        scene,
        cityManager: mockCityManager,
        terrain: { getHeightAt: () => 0 },
      });

      expect(api.group).toBeInstanceOf(THREE.Group);
      expect(api.group.parent).toBe(scene);
      expect(registered.length).toBe(HONCHO_CORRIDOR_HERO_IDS.length);

      // Draw call budget < 25 matching actual rendered meshes
      expect(api.drawCalls).toBeGreaterThan(0);
      expect(api.drawCalls).toBeLessThan(25);

      const report = inspectGeometryIntegrity(api.group);
      expect(report.meshCount).toBe(api.drawCalls);
      expect(report.doubleSideCount).toBe(0);
      expect(report.negativeScales).toBe(0);
      expect(report.nonFiniteVerts).toBe(0);
      expect(report.nonFiniteNormals).toBe(0);
      expect(report.zeroNormals).toBe(0);
      expect(report.nonFiniteUvs).toBe(0);
      expect(report.flippedTris).toBe(0);
      expect(report.flippedBuckets).toEqual([]);

      // Grounded foundations (minY <= 0, no floating buildings) on every subgroup
      for (const subgroup of api.group.children) {
        const box = new THREE.Box3().setFromObject(subgroup);
        expect(box.min.y, `${subgroup.name} foundation should be grounded (minY <= 0)`).toBeLessThanOrEqual(
          0,
        );
      }

      // Street-edge blue pylon at z ≈ 285.2 visible looking West from (-415, 296, yaw=-1.52)
      const pylon = api.shinkinPylon;
      expect(pylon).toBeDefined();
      expect(pylon.z).toBeCloseTo(285.2, 1);
      expect(pylon.height).toBeGreaterThanOrEqual(10);

      // Forward convention in sano-walk: fwd = (sin(yaw), cos(yaw))
      const checkCam = (x, z, yaw) => {
        const dx = pylon.x - x;
        const dz = pylon.z - z;
        const len = Math.hypot(dx, dz);
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const dot = (dx * fx + dz * fz) / len;
        const cross = (fx * dz - fz * dx) / len;
        return { dot, angleDeg: (Math.atan2(cross, dot) * 180) / Math.PI };
      };
      const reqView = checkCam(-415, 296, -1.52);
      expect(
        reqView.dot,
        'Pylon must lie in front hemisphere looking West from (-415, 296, yaw=-1.52)',
      ).toBeGreaterThan(0);
      expect(Math.abs(reqView.angleDeg)).toBeLessThan(70);

      // Optimal west showcase view (-385, 295, yaw=-1.89) places pylon near center of 16:9 hFOV (±43.4°)
      const optView = checkCam(-385, 295, -1.89);
      expect(Math.abs(optView.angleDeg)).toBeLessThan(10);

      // Shadow culling strictly <= 55m
      const eastGroup = api.group.getObjectByName('HonchoEast');
      const westGroup = api.group.getObjectByName('HonchoWest');
      expect(eastGroup).toBeDefined();
      expect(westGroup).toBeDefined();

      // Stand inside East Honcho (dist = 0 -> shadows ON)
      api.update(0.016, 0.0, { x: -350, z: 296 });
      expect(eastGroup.visible).toBe(true);
      expect(eastGroup.children.some((c) => c.castShadow)).toBe(true);

      // Move 56m south of East Honcho maxZ=342 -> z=399 (dist = 57m > 55m -> shadows OFF, still visible)
      api.update(0.016, 0.0, { x: -350, z: 399 });
      expect(eastGroup.visible).toBe(true);
      expect(eastGroup.children.some((c) => c.castShadow)).toBe(false);

      // Move far away (> 440m) -> group culled
      api.update(0.016, 0.5, { x: 200, z: 296 });
      expect(eastGroup.visible).toBe(false);

      // Clean dispose removes from scene
      api.dispose();
      expect(api.group.parent).toBeNull();
    });
  });

  it('constructs via HonchoCorridorHeroes class wrapper and disposes cleanly', () => {
    withMockDocument(() => {
      const scene = new THREE.Scene();
      const heroes = new HonchoCorridorHeroes(scene, null, null, null);
      expect(heroes.totalDrawCalls).toBeLessThan(25);
      expect(heroes.group.parent).toBe(scene);
      heroes.update({ x: -350, z: 296 });
      heroes.dispose();
      expect(heroes.group.parent).toBeNull();
    });
  });
});
