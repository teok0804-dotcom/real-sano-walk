import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  SOUTH_TAISHO_HERO_IDS,
  SOUTH_TAISHO_BUILDING_SPECS,
  SOUTH_TAISHO_BRIDGE_SPECS,
  buildCorridorSouthAndTaisho,
} from '../src/world/corridorSouthAndTaisho.js';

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
    drawImage() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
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

function computeMeshSignedVolume(geometry) {
  const pos = geometry.attributes.position;
  if (!pos) return 0;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    cross.crossVectors(v1, v2);
    sum += v0.dot(cross) / 6;
  }
  return sum;
}

describe('corridorSouthAndTaisho hero IDs & spatial specs', () => {
  it('exports SOUTH_TAISHO_HERO_IDS containing all expected hero IDs without landmarks.js conflicts', () => {
    expect(SOUTH_TAISHO_HERO_IDS).toBeInstanceOf(Set);
    const expectedIds = [
      // Corridor 09 (大師通り・金井上町)
      715, 4624, 815, 2397, 4504, 1675, 535, 1852, 619, 2043, 425, 1898,
      // Corridor 10 (大祝町・金屋仲町)
      396, 4892, 826, 608, 2494, 2176, 3329, 3122, 757, 3193,
      // Corridor 11 (天明町・中橋・天明大橋)
      244, 4325, 3348, 1172, 4704, 1835, 3453, 722, 5558, 1456,
      // Corridor 12 (大正通り・二条通り・相生町) — 1009 & 3171 belong to corridorEkimae.js (#199, #204)
      422, 1738, 532, 1100, 1410, 2035, 863, 2965, 620, 4030, 3825, 2900, 9001,
    ];
    for (const id of expectedIds) {
      expect(SOUTH_TAISHO_HERO_IDS.has(id), `Missing hero id ${id}`).toBe(true);
    }

    // Must NOT collide with landmarks.js IDs (including 466/4621 日本キリスト教団 佐野教会!)
    const landmarksOwned = [27, 90, 99, 223, 466, 484, 503, 2511, 3696, 4274, 4621];
    for (const id of landmarksOwned) {
      expect(SOUTH_TAISHO_HERO_IDS.has(id), `Unexpected conflict with landmarks.js id ${id}`).toBe(false);
    }

    // Must NOT collide with corridorEkimae.js IDs (1009 KAIRIN予備校, 3171 てら岡不動産 per #199, #204)
    const ekimaeOwned = [1009, 3171];
    for (const id of ekimaeOwned) {
      expect(SOUTH_TAISHO_HERO_IDS.has(id), `Unexpected conflict with corridorEkimae.js id ${id}`).toBe(false);
    }
  });

  it('places 日限地蔵尊 on the WEST side facing EAST (+X), NOT east side', () => {
    const higiri = SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 'higiri_jizoson');
    expect(higiri).toBeDefined();
    expect(higiri.side).toBe('WEST');
    expect(higiri.facing).toBe('EAST');
    expect(higiri.cx).toBeLessThan(-740); // West of 天明町 N-S street center (~-738..-740)
    expect(higiri.yaw).toBeCloseTo(Math.PI * 0.5, 4); // local +Z rotates to +X (EAST)

    const oldWrong = SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 3348);
    expect(oldWrong).toBeDefined();
    expect(oldWrong.cx).toBeGreaterThan(-738); // Confirmed east-side residential house
    expect(oldWrong.levels).toBe(2);
  });

  it('excludes corridorEkimae-owned 1009/3171 and reconstructs スーパーホテル (9001) at 7F height (23.0m)', () => {
    expect(SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 1009)).toBeUndefined();
    expect(SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 3171)).toBeUndefined();

    const hotel = SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 9001);
    expect(hotel).toBeDefined();
    expect(hotel.levels).toBe(7);
    expect(hotel.h).toBeCloseTo(23.0, 1);

    const restored = SOUTH_TAISHO_BUILDING_SPECS.find((s) => s.id === 2900);
    expect(restored).toBeDefined();
    expect(restored.levels).toBe(2);
    expect(restored.h).toBeLessThanOrEqual(8.0);
  });

  it('places 大師庵 at 715, らっかせい at 2397, いもフライ at 535, 小林商店 at 826, ブローニュの森 at 2965, 小暮食堂 at 422, 安西 at 532', () => {
    const byId = new Map(SOUTH_TAISHO_BUILDING_SPECS.map((s) => [s.id, s]));
    expect(byId.get(715)?.name).toContain('大師庵');
    expect(byId.get(815)?.name).not.toContain('大師庵');
    expect(byId.get(2397)?.name).toContain('らっかせい');
    expect(byId.get(535)?.name).toContain('いもフライ');
    expect(byId.get(826)?.name).toContain('小林商店');
    expect(byId.get(826)?.facing).toBe('WEST');
    expect(byId.get(608)?.name).toContain('レトロ和家');
    expect(byId.get(396)?.name).toContain('カトリック佐野教会');
    expect(byId.get(1172)?.hasSanomaru).toBe(true);
    expect(byId.get(422)?.name).toContain('小暮食堂');
    expect(byId.get(532)?.name).toContain('安西食料品店');
    expect(byId.get(2965)?.name).toContain('ブローニュの森');
    expect(SOUTH_TAISHO_BRIDGE_SPECS.map((b) => b.name)).toEqual(['中橋', '天明大橋']);
  });
});

describe('buildCorridorSouthAndTaisho runtime budgets & geometry integrity', () => {
  it('builds cleanly in Node with drawCalls < 25, positive scales, and outward winding', () => {
    withMockDocument(() => {
      const registered = [];
      const mockCityManager = {
        registerCustomHeroIds(ids) {
          for (const id of ids) registered.push(id);
        },
      };
      const scene = new THREE.Scene();
      const result = buildCorridorSouthAndTaisho({
        scene,
        cityManager: mockCityManager,
        getHeightAt: () => -0.8,
      });

      expect(result.group).toBeInstanceOf(THREE.Group);
      expect(result.group.parent).toBe(scene);
      expect(registered.length).toBe(SOUTH_TAISHO_HERO_IDS.size);

      // Strict draw-call budget < 25
      expect(result.stats.drawCalls).toBeGreaterThan(0);
      expect(result.stats.drawCalls).toBeLessThan(25);
      expect(result.drawCalls).toBe(result.stats.drawCalls);
      expect(result.stats.triangleCount).toBeGreaterThan(500);

      let meshCount = 0;
      const negativeScales = [];
      const flippedVolumes = [];
      const zeroNormals = [];

      result.group.traverse((obj) => {
        if (obj.scale.x <= 0 || obj.scale.y <= 0 || obj.scale.z <= 0) {
          negativeScales.push({ name: obj.name, scale: obj.scale.toArray() });
        }
        if (obj.isMesh) {
          meshCount += 1;
          const g = obj.geometry;
          const nAttr = g.attributes.normal;
          if (nAttr) {
            for (let i = 0; i < nAttr.count; i++) {
              const lenSq = nAttr.getX(i) ** 2 + nAttr.getY(i) ** 2 + nAttr.getZ(i) ** 2;
              if (!Number.isFinite(lenSq) || lenSq < 0.01) {
                zeroNormals.push({ name: obj.name, index: i });
                break;
              }
            }
          }
          // Solid closed buckets (opaque & metal) must have positive signed volume (outward CCW)
          if (obj.name.endsWith('_opaque') || obj.name.endsWith('_metal')) {
            const vol = computeMeshSignedVolume(g);
            if (vol <= 0) {
              flippedVolumes.push({ name: obj.name, volume: vol });
            }
          }
        }
      });

      expect(meshCount).toBe(result.stats.drawCalls);
      expect(negativeScales).toEqual([]);
      expect(zeroNormals).toEqual([]);
      expect(flippedVolumes).toEqual([]);

      // Distance culling & tight shadow culling (<= 55m)
      result.update(0.016, 1.0, { x: -756, z: 454 }); // standing in front of Ra in Tenmyo
      const tenmyoGroup = result.group.getObjectByName('SouthTenmyoBridges');
      const taishoGroup = result.group.getObjectByName('SouthTaishoShiroyama');
      expect(tenmyoGroup.visible).toBe(true);
      expect(tenmyoGroup.children.some((c) => c.castShadow)).toBe(true);
      expect(taishoGroup.visible).toBe(false); // > 460m away

      // Move 100m away from Tenmyo (> 55m shadow cull dist, still < 460m visible)
      result.update({ x: -756, z: 250 });
      expect(tenmyoGroup.visible).toBe(true);
      expect(tenmyoGroup.children.some((c) => c.castShadow)).toBe(false);

      // Clean dispose
      result.dispose();
      expect(result.group.parent).toBeNull();
    });
  });
});
