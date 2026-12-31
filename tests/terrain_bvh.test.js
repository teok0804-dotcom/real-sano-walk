import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildStaticGroupBVH,
  disposeStaticGroupBVH,
  patchThreeMeshBVH,
  raycastWalkSurfaceY,
} from '../src/engine/perfAndBvh.js';
import { TerrainSystem } from '../src/world/terrain.js';

const ROOT = resolve(import.meta.dirname, '..');
const terrainData = JSON.parse(readFileSync(resolve(ROOT, 'public/data/terrain.json'), 'utf8'));
const metaData = JSON.parse(readFileSync(resolve(ROOT, 'public/data/meta.json'), 'utf8'));

const DEST_MAP = new Map(metaData.destinations.map((d) => [d.id, d]));

const LANDMARKS = [
  {
    name: '佐野駅南口広場',
    x: DEST_MAP.get('sano_station')?.x ?? -8.4,
    z: DEST_MAP.get('sano_station')?.z ?? 16.6,
    expectedY: DEST_MAP.get('sano_station')?.y ?? -0.3,
  },
  {
    name: '城山公園（高台）',
    x: DEST_MAP.get('shiroyama_park')?.x ?? -1.5,
    z: DEST_MAP.get('shiroyama_park')?.z ?? -270,
    expectedY: DEST_MAP.get('shiroyama_park')?.y ?? 16.98,
  },
  {
    name: '秋山川（中橋/天明大橋付近）',
    x: -740,
    z: 320,
    expectedY: null,
  },
  {
    name: '佐野厄除け大師',
    x: DEST_MAP.get('yakuyoke_daishi')?.x ?? -599.5,
    z: DEST_MAP.get('yakuyoke_daishi')?.z ?? 523.5,
    expectedY: DEST_MAP.get('yakuyoke_daishi')?.y ?? -2.49,
  },
];

describe('TerrainSystem 標高サンプリング検証', () => {
  const terrain = new TerrainSystem(terrainData);

  it('主要ランドマーク座標で NaN ゼロかつ妥当な標高を返す', () => {
    for (const lm of LANDMARKS) {
      const h = terrain.getHeightAt(lm.x, lm.z);
      expect(Number.isFinite(h), `${lm.name} (${lm.x}, ${lm.z})`).toBe(true);
      if (lm.expectedY !== null) {
        expect(Math.abs(h - lm.expectedY), `${lm.name} 標高差`).toBeLessThan(2.5);
      }
    }
  });

  it('城山公園（高台）は佐野駅南口広場より明確に高い', () => {
    const station = LANDMARKS[0];
    const park = LANDMARKS[1];
    const hStation = terrain.getHeightAt(station.x, station.z);
    const hPark = terrain.getHeightAt(park.x, park.z);
    expect(hPark - hStation).toBeGreaterThan(10);
  });

  it('境界外座標でもクランプされて NaN にならない', () => {
    const extremes = [
      [-10000, -10000],
      [10000, 10000],
      [terrain.xMin - 50, terrain.zMax + 50],
      [terrain.xMax + 50, terrain.zMin - 50],
    ];
    for (const [x, z] of extremes) {
      const h = terrain.getHeightAt(x, z);
      expect(Number.isFinite(h)).toBe(true);
    }
  });

  it('グリッド全域スキャンで NaN / Infinity がゼロかつ高速に動作する', () => {
    const t0 = performance.now();
    let count = 0;
    let invalid = 0;
    for (let xi = 0; xi <= 20; xi++) {
      const x = terrain.xMin + (terrain.spanX * xi) / 20;
      for (let zi = 0; zi <= 20; zi++) {
        const z = terrain.zMin + (terrain.spanZ * zi) / 20;
        const h = terrain.getHeightAt(x, z);
        if (!Number.isFinite(h)) invalid++;
        count++;
      }
    }
    const elapsedMs = performance.now() - t0;
    expect(count).toBe(441);
    expect(invalid).toBe(0);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('buildGroundMesh が NaN のない SanoTerrain メッシュを生成する', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const mesh = terrain.buildGroundMesh(mat);
    expect(mesh.name).toBe('SanoTerrain');
    const pos = mesh.geometry.attributes.position;
    const col = mesh.geometry.attributes.color;
    expect(pos.count).toBe(terrain.cols * terrain.rows);
    expect(col.count).toBe(pos.count);
    for (let i = 0; i < pos.count; i += 17) {
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(col.getX(i))).toBe(true);
    }
    mesh.geometry.dispose();
    mat.dispose();
  });
});

describe('BVH 構築・接地レイキャスト検証', () => {
  it('patchThreeMeshBVH は冪等に動作する', () => {
    patchThreeMeshBVH();
    expect(patchThreeMeshBVH()).toBe(false);
    expect(typeof THREE.BufferGeometry.prototype.computeBoundsTree).toBe('function');
    expect(typeof THREE.BufferGeometry.prototype.disposeBoundsTree).toBe('function');
  });

  it('地形メッシュの BVH レイキャストが getHeightAt - 0.06 と一致し NaN ゼロかつ高速', () => {
    const terrain = new TerrainSystem(terrainData);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const groundMesh = terrain.buildGroundMesh(mat);

    const group = new THREE.Group();
    group.add(groundMesh);

    const stats = buildStaticGroupBVH(group);
    expect(stats.meshesBuilt).toBe(1);
    expect(stats.trianglesIndexed).toBeGreaterThan(0);

    const outHit = { y: 0, normalY: 0, distance: 0, object: null };
    const t0 = performance.now();
    for (const lm of LANDMARKS) {
      const expected = terrain.getHeightAt(lm.x, lm.z) - 0.06;
      const y = raycastWalkSurfaceY(stats.walkMeshes, lm.x, lm.z, 80, -30, outHit);
      expect(y, `${lm.name} hit`).not.toBeNull();
      expect(Number.isFinite(y)).toBe(true);
      expect(Math.abs(y - expected), `${lm.name} BVH vs getHeightAt`).toBeLessThan(0.25);
      expect(outHit.normalY).toBeGreaterThan(0.5);
      expect(outHit.object).toBe(groundMesh);
    }

    // 100回の追加レイキャストで性能確認
    for (let i = 0; i < 100; i++) {
      const t = i / 99;
      const x = terrain.xMin + 50 + (terrain.spanX - 100) * t;
      const z = terrain.zMin + 50 + (terrain.spanZ - 100) * t;
      const y = raycastWalkSurfaceY(stats.walkMeshes, x, z, 80, -30);
      expect(y).not.toBeNull();
      expect(Number.isFinite(y)).toBe(true);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(500);

    const disposed = disposeStaticGroupBVH(group);
    expect(disposed).toBe(1);
    groundMesh.geometry.dispose();
    mat.dispose();
  });

  it('橋や建物の上で地面抜けせず最上面の Y を返す（filterWalkable・InstancedMesh スキップ含む）', () => {
    const group = new THREE.Group();

    // 地形相当の下層プレーン (y = 0)
    const groundGeo = new THREE.PlaneGeometry(40, 40);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshBasicMaterial());
    groundMesh.position.set(0, 0, 0);
    groundMesh.name = 'MockGround';
    group.add(groundMesh);

    // 橋のデッキ / 建物の上面 (y = 4.2)
    const bridgeGeo = new THREE.BoxGeometry(10, 0.4, 20);
    const bridgeMesh = new THREE.Mesh(bridgeGeo, new THREE.MeshBasicMaterial());
    bridgeMesh.position.set(0, 4.0, 0); // 上面 y = 4.2
    bridgeMesh.name = 'MockBridgeDeck';
    group.add(bridgeMesh);

    // 非歩行メッシュ（filterWalkable: true で除外される）
    const decorGeo = new THREE.BoxGeometry(4, 10, 4);
    const decorMesh = new THREE.Mesh(decorGeo, new THREE.MeshBasicMaterial());
    decorMesh.position.set(0, 5, 0);
    decorMesh.userData.walkable = false;
    group.add(decorMesh);

    // InstancedMesh は BVH 構築対象からスキップされる
    const instGeo = new THREE.BoxGeometry(1, 1, 1);
    const instMesh = new THREE.InstancedMesh(instGeo, new THREE.MeshBasicMaterial(), 2);
    group.add(instMesh);

    const stats = buildStaticGroupBVH(group, { filterWalkable: true });
    expect(stats.meshesBuilt).toBe(2); // ground + bridge のみ
    expect(stats.meshesSkipped).toBeGreaterThanOrEqual(1); // decor が除外

    // 橋の上では最上面 y = 4.2 を返し、地面 y = 0 に抜けない
    const bridgeY = raycastWalkSurfaceY(stats.walkMeshes, 0, 0, 30, -10);
    expect(bridgeY).not.toBeNull();
    expect(Number.isFinite(bridgeY)).toBe(true);
    expect(bridgeY).toBeCloseTo(4.2, 2);

    // 橋の外では地面 y = 0 を返す
    const groundY = raycastWalkSurfaceY(stats.walkMeshes, 12, 12, 30, -10);
    expect(groundY).not.toBeNull();
    expect(groundY).toBeCloseTo(0, 2);

    // 不正な上下限は null を返す
    expect(raycastWalkSurfaceY(stats.walkMeshes, 0, 0, -5, 5)).toBeNull();
    expect(raycastWalkSurfaceY([], 0, 0)).toBeNull();

    disposeStaticGroupBVH(group);
    groundGeo.dispose();
    bridgeGeo.dispose();
    decorGeo.dispose();
    instGeo.dispose();
  });
});
