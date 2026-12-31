import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EKIMAE_CORRIDOR_HERO_IDS } from '../src/world/corridorEkimae.js';
import { HONCHO_CORRIDOR_HERO_IDS } from '../src/world/corridorHoncho.js';
import { REIHEISHI_CORRIDOR_HERO_IDS } from '../src/world/corridorReiheishi.js';
import {
  GION_GATEWAY_PILLARS,
  ISHII_CURB_PYLON,
  TOWA_CURB_PYLON,
  YOROZU_TONO_BUILDING_SPECS,
  YOROZU_TONO_CORRIDOR_HERO_IDS,
  YorozuTonoCorridorHeroes,
  createYorozuTonoCorridor,
} from '../src/world/corridorYorozuTono.js';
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

describe('corridorYorozuTono hero IDs & spatial specs', () => {
  it('exports unique YOROZU_TONO_CORRIDOR_HERO_IDS disjoint from HONCHO, EKIMAE, STATION_PLAZA, and REIHEISHI', () => {
    expect(YOROZU_TONO_CORRIDOR_HERO_IDS.length).toBeGreaterThan(0);
    const seen = new Set();
    const dupes = [];
    for (const id of YOROZU_TONO_CORRIDOR_HERO_IDS) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);

    const others = {
      HONCHO: HONCHO_CORRIDOR_HERO_IDS,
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

  it('places ギオン小路 gateway pillars clear of the carriageway (north curb 296.70, px=[-173.6, -166.2], pz=294.5)', () => {
    expect(GION_GATEWAY_PILLARS.northCurbZ).toBeCloseTo(296.7, 2);
    expect(GION_GATEWAY_PILLARS.pz).toBeCloseTo(294.5, 2);
    expect(GION_GATEWAY_PILLARS.pz).toBeLessThan(GION_GATEWAY_PILLARS.northCurbZ);
    expect(GION_GATEWAY_PILLARS.px[0]).toBeCloseTo(-173.6, 2);
    expect(GION_GATEWAY_PILLARS.px[1]).toBeCloseTo(-166.2, 2);
    expect(GION_GATEWAY_PILLARS.px[1] - GION_GATEWAY_PILLARS.px[0]).toBeGreaterThanOrEqual(7.0);
  });

  it('separates ナカダのパン (491) and 山田屋酒店 (843) with >= 4m unobstructed 三日月通り opening', () => {
    const specById = new Map(YOROZU_TONO_BUILDING_SPECS.map((s) => [s.id, s]));
    const nakada = specById.get(491);
    const yamadaya = specById.get(843);
    expect(nakada).toBeDefined();
    expect(yamadaya).toBeDefined();

    const gapX = yamadaya.bounds.minX - nakada.bounds.maxX;
    expect(gapX, '三日月通り opening between 491 and 843 must be >= 4m').toBeGreaterThanOrEqual(4.0);
    expect(boxesOverlap2D(nakada.bounds, yamadaya.bounds)).toBeNull();
  });

  it('relocates ヤシカア (602) east onto 三日月通り (cx ≈ -192.2, cz ≈ 343.0)', () => {
    const specById = new Map(YOROZU_TONO_BUILDING_SPECS.map((s) => [s.id, s]));
    const yashikaa = specById.get(602);
    expect(yashikaa).toBeDefined();
    expect(yashikaa.cx).toBeCloseTo(-192.2, 1);
    expect(yashikaa.cz).toBeCloseTo(343.0, 1);
    expect(yashikaa.facing).toBe('EAST');
  });

  it('includes key corridor landmarks (不二せんべい/魚良 598, サントリーレッド 1691, カトウ薬局 438, ヤマト医院 198, 東和銀行 707, らんか寿司 3350, etc.)', () => {
    const required = [
      { id: 598, match: '不二せんべい' },
      { id: 1691, match: 'サントリーレッド' },
      { id: 438, match: 'カトウ薬局' },
      { id: 198, match: 'ヤマト医院' },
      { id: 707, match: '東和銀行' },
      { id: 3350, match: 'らんか寿司' },
      { id: 2469, match: 'リオネット' },
      { id: 409, match: '東石美術館' },
      { id: 462, match: 'オレンジ帯' },
      { id: 67, match: '群馬銀行' },
      { id: 514, match: '石井眼科' },
      { id: 106, match: 'スーパーオバナ' },
      { id: 5054, match: '大橋商事' },
    ];
    const heroSet = new Set(YOROZU_TONO_CORRIDOR_HERO_IDS);
    const specById = new Map(YOROZU_TONO_BUILDING_SPECS.map((s) => [s.id, s]));

    for (const item of required) {
      expect(heroSet.has(item.id), `Missing hero id ${item.id}`).toBe(true);
      const spec = specById.get(item.id);
      expect(spec, `Missing spec for id ${item.id}`).toBeDefined();
      expect(spec.name).toContain(item.match);
    }

    expect(ISHII_CURB_PYLON.text).toContain('石井眼科');
    expect(TOWA_CURB_PYLON.text).toContain('東和銀行');
  });

  it('has zero pairwise bounding overlaps among active (non-suppressed) YOROZU_TONO_BUILDING_SPECS', () => {
    const active = YOROZU_TONO_BUILDING_SPECS.filter((s) => !s.suppressed);
    const overlaps = [];
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const hit = boxesOverlap2D(active[i].bounds, active[j].bounds);
        if (hit) overlaps.push({ a: active[i].id, b: active[j].id, ...hit });
      }
    }
    expect(overlaps).toEqual([]);
  });
});

describe('createYorozuTonoCorridor runtime geometry, budgets & cleanup', () => {
  it('meets draw call < 25, flipped: 0, doubleSide: 0, 0 NaNs, <=55m shadow cull & dispose()', () => {
    withMockDocument(() => {
      const registered = [];
      const mockCityManager = {
        registerCustomHeroIds(ids) {
          for (const id of ids) registered.push(id);
        },
      };
      const scene = new THREE.Scene();
      const api = createYorozuTonoCorridor({
        scene,
        cityManager: mockCityManager,
        terrain: { getHeightAt: () => 0 },
      });

      expect(api.group).toBeInstanceOf(THREE.Group);
      expect(api.group.parent).toBe(scene);
      expect(registered.length).toBe(YOROZU_TONO_CORRIDOR_HERO_IDS.length);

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

      // Grounded foundations
      for (const subgroup of api.group.children) {
        const box = new THREE.Box3().setFromObject(subgroup);
        expect(box.min.y, `${subgroup.name} foundation should be grounded (minY <= 0)`).toBeLessThanOrEqual(
          0,
        );
      }

      // Shadow culling strictly <= 55m
      const yorozuGroup = api.group.getObjectByName('YorozuchoTonoGionHeroes');
      const aisatsuGroup = api.group.getObjectByName('AisatsuEastHeroes');
      const mikazukiGroup = api.group.getObjectByName('MikazukiNakachoHeroes');
      expect(yorozuGroup).toBeDefined();
      expect(aisatsuGroup).toBeDefined();
      expect(mikazukiGroup).toBeDefined();

      // Stand inside Yorozucho/Gion (dist = 0 -> shadows ON)
      api.update(0.016, 0.0, { x: -186, z: 296 });
      expect(yorozuGroup.visible).toBe(true);
      expect(yorozuGroup.children.some((c) => c.castShadow)).toBe(true);

      // Stand 57m east of Aisatsu maxX=-82 -> x=-25 (shadows OFF, still visible)
      api.update(0.016, 0.0, { x: -25, z: 296 });
      expect(aisatsuGroup.visible).toBe(true);
      expect(aisatsuGroup.children.some((c) => c.castShadow)).toBe(false);

      // Stand > 440m away from Mikazuki -> group culled
      api.update(0.016, 0.6, { x: 300, z: 300 });
      expect(mikazukiGroup.visible).toBe(false);

      // Clean dispose removes from scene
      api.dispose();
      expect(api.group.parent).toBeNull();
    });
  });

  it('constructs via YorozuTonoCorridorHeroes class wrapper and disposes cleanly', () => {
    withMockDocument(() => {
      const scene = new THREE.Scene();
      const heroes = new YorozuTonoCorridorHeroes(scene, null, null, null);
      expect(heroes.totalDrawCalls).toBeLessThan(25);
      expect(heroes.group.parent).toBe(scene);
      heroes.update(0.016, 0.2, { x: -186, z: 320 });
      heroes.dispose();
      expect(heroes.group.parent).toBeNull();
    });
  });
});
