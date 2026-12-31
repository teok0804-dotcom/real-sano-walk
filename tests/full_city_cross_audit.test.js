import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSanoSpatialEngine } from '../scripts/geo/sano_spatial_engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const GHOST_BLDG_IDS = [3305, 3929, 4074, 6131, 6234, 4704, 4213, 4628];

const CORRIDOR_MODULES = [
  {
    key: 'stationPlaza',
    relPath: 'src/world/stationPlaza.js',
    exportName: 'STATION_PLAZA_HERO_IDS',
    owner: 'dir-north',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'corridorEkimae',
    relPath: 'src/world/corridorEkimae.js',
    exportName: 'EKIMAE_CORRIDOR_HERO_IDS',
    owner: 'dir-north',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'corridorHoncho',
    relPath: 'src/world/corridorHoncho.js',
    exportName: 'HONCHO_CORRIDOR_HERO_IDS',
    owner: 'dir-central',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'corridorYorozuTono',
    relPath: 'src/world/corridorYorozuTono.js',
    exportName: 'YOROZU_TONO_CORRIDOR_HERO_IDS',
    owner: 'dir-central',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'corridorReiheishi',
    relPath: 'src/world/corridorReiheishi.js',
    exportName: 'REIHEISHI_CORRIDOR_HERO_IDS',
    owner: 'dir-central',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'corridorSouthAndTaisho',
    relPath: 'src/world/corridorSouthAndTaisho.js',
    exportName: 'SOUTH_TAISHO_CORRIDOR_HERO_IDS',
    owner: 'dir-south-eng',
    drawCallLimit: 25,
    maxShadowDistM: 55,
  },
  {
    key: 'landmarks',
    relPath: 'src/world/landmarks.js',
    exportName: null, // uses registerCustomHeroIds([...])
    owner: 'dir-south-eng',
    drawCallLimit: 75,
    maxShadowDistM: 55,
    daishiShadowDistM: 38,
  },
];

function absPath(relPath) {
  return path.join(ROOT, relPath);
}

function fileExists(relPath) {
  return fs.existsSync(absPath(relPath));
}

function readText(relPath) {
  return fs.readFileSync(absPath(relPath), 'utf8');
}

function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function extractHeroIds(mod) {
  if (!fileExists(mod.relPath)) return null;
  const cleaned = stripJsComments(readText(mod.relPath));

  if (mod.key === 'landmarks') {
    const m = cleaned.match(/registerCustomHeroIds\?\.\(\s*\[([\s\S]*?)\]/);
    if (!m) return [];
    return [...m[1].matchAll(/\b\d+\b/g)].map((x) => Number(x[0]));
  }

  let match = null;
  if (mod.exportName) {
    const exactRe = new RegExp(
      `export\\s+const\\s+${mod.exportName}\\s*=\\s*(?:Object\\.freeze\\s*\\(\\s*)?(?:new\\s+Set\\s*\\(\\s*)?\\[([\\s\\S]*?)\\]`,
    );
    match = cleaned.match(exactRe);
  }
  if (!match) {
    // Fallback auto-detect if a new module picks a slightly different *_HERO_IDS name
    match = cleaned.match(
      /export\s+const\s+[A-Z0-9_]*HERO_IDS\s*=\s*(?:Object\.freeze\s*\(\s*)?(?:new\s+Set\s*\(\s*)?\[([\s\S]*?)\]/,
    );
  }
  if (!match) return [];
  return [...match[1].matchAll(/\b\d+\b/g)].map((x) => Number(x[0]));
}

function extractShadowCullDistances(mod) {
  if (!fileExists(mod.relPath)) return [];
  const cleaned = stripJsComments(readText(mod.relPath));
  const results = [];

  for (const m of cleaned.matchAll(/const\s+DEFAULT_SHADOW_CULL_DIST\s*=\s*(\d+(?:\.\d+)?)/g)) {
    results.push({ kind: 'DEFAULT_SHADOW_CULL_DIST', value: Number(m[1]) });
  }
  for (const m of cleaned.matchAll(/const\s+nearShadow\s*=\s*d2\s*<=?\s*(\d+(?:\.\d+)?)\s*\*\s*\1/g)) {
    results.push({ kind: 'nearShadow', value: Number(m[1]) });
  }
  for (const m of cleaned.matchAll(/shadowDist\s*:\s*(\d+(?:\.\d+)?)/g)) {
    results.push({ kind: 'shadowDist', value: Number(m[1]) });
  }
  return results;
}

function installDomStubsForHeadlessThree() {
  const dummyCtx = new Proxy(
    {},
    {
      get: (_, prop) => {
        if (prop === 'measureText') return (t) => ({ width: String(t).length * 10 });
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => ({ addColorStop() {} });
        }
        if (prop === 'getImageData') {
          return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
        }
        if (prop === 'createImageData') {
          return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        }
        return () => {};
      },
      set: () => true,
    },
  );
  const makeEl = (tag) => {
    if (tag === 'canvas') {
      return { width: 512, height: 512, getContext: () => dummyCtx };
    }
    return {
      addEventListener() {},
      removeEventListener() {},
      setAttribute() {},
      style: {},
    };
  };
  globalThis.document = {
    createElement: makeEl,
    createElementNS: (_ns, tag) => makeEl(tag),
  };
}

function inspectThreeGroup(group) {
  let meshes = 0;
  let instanced = 0;
  let triangles = 0;
  let castShadows = 0;
  let nanPositions = 0;
  let nanNormals = 0;
  let flippedTris = 0;
  const flippedSamples = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  const nC = new THREE.Vector3();
  const avgN = new THREE.Vector3();

  let meshIndex = 0;
  group.traverse((obj) => {
    if (!obj.isMesh && !obj.isInstancedMesh) return;
    const currentMeshIdx = meshIndex++;
    if (obj.isInstancedMesh) instanced++;
    else meshes++;
    if (obj.castShadow) castShadows++;

    const geo = obj.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
          nanPositions++;
        }
      }
    }
    if (nor) {
      for (let i = 0; i < nor.count; i++) {
        if (!Number.isFinite(nor.getX(i)) || !Number.isFinite(nor.getY(i)) || !Number.isFinite(nor.getZ(i))) {
          nanNormals++;
        }
      }
    }

    const idx = geo.getIndex();
    const triCount = idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
    triangles += Math.round(triCount * (obj.isInstancedMesh ? obj.count : 1));

    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const isSingleSided = Boolean(mat) && mat.side !== THREE.DoubleSide;
    if (isSingleSided && pos && nor) {
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        vA.fromBufferAttribute(pos, i0);
        vB.fromBufferAttribute(pos, i1);
        vC.fromBufferAttribute(pos, i2);
        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        triN.crossVectors(e1, e2);
        if (triN.length() < 1e-8) continue;

        nA.fromBufferAttribute(nor, i0);
        nB.fromBufferAttribute(nor, i1);
        nC.fromBufferAttribute(nor, i2);
        avgN.copy(nA).add(nB).add(nC);
        if (avgN.lengthSq() < 1e-8) continue;

        if (triN.dot(avgN) < -1e-6) {
          flippedTris++;
          if (flippedSamples.length < 6) {
            flippedSamples.push({
              meshIndex: currentMeshIdx,
              meshName: obj.name || '(unnamed)',
              tri: t,
              centroid: [
                Number(((vA.x + vB.x + vC.x) / 3).toFixed(2)),
                Number(((vA.y + vB.y + vC.y) / 3).toFixed(2)),
                Number(((vA.z + vB.z + vC.z) / 3).toFixed(2)),
              ],
              triN: triN
                .clone()
                .normalize()
                .toArray()
                .map((n) => Number(n.toFixed(2))),
              avgN: avgN
                .clone()
                .normalize()
                .toArray()
                .map((n) => Number(n.toFixed(2))),
            });
          }
        }
      }
    }
  });

  return {
    drawCalls: meshes + instanced,
    meshes,
    instanced,
    triangles,
    castShadows,
    nanPositions,
    nanNormals,
    flippedTris,
    flippedSamples,
  };
}

function makeMockCityManager() {
  const registered = [];
  return new Proxy(
    {
      registered,
      registerCustomHeroIds(ids) {
        if (Array.isArray(ids)) registered.push(...ids);
      },
    },
    {
      get(target, prop) {
        return prop in target ? target[prop] : () => null;
      },
    },
  );
}

const meta = readJson('public/data/meta.json');
const chunksCore = readJson('public/data/chunks_core.json');
const chunksRest = readJson('public/data/chunks_rest.json');
const mainSource = readText('src/main.js');
const buildPySource = readText('scripts/build_sano_data.py');

const builtModules = new Map();
const buildErrors = new Map();
let spatialReport = null;

async function safeBuild(key, relPath, fn) {
  if (!fileExists(relPath)) return;
  try {
    builtModules.set(key, await fn());
  } catch (err) {
    buildErrors.set(key, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  }
}

beforeAll(async () => {
  installDomStubsForHeadlessThree();
  const terrain = {
    getHeight: () => 0,
    getHeightAt: () => 0,
    getNormal: () => new THREE.Vector3(0, 1, 0),
  };

  await safeBuild('stationPlaza', 'src/world/stationPlaza.js', async () => {
    const { SanoStationPlaza } = await import('../src/world/stationPlaza.js');
    const inst = new SanoStationPlaza(new THREE.Scene(), terrain, makeMockCityManager(), meta);
    return { inst, group: inst.group };
  });
  await safeBuild('corridorEkimae', 'src/world/corridorEkimae.js', async () => {
    const { EkimaeCorridorHeroes } = await import('../src/world/corridorEkimae.js');
    const inst = new EkimaeCorridorHeroes(new THREE.Scene(), terrain, makeMockCityManager(), meta);
    return { inst, group: inst.group };
  });
  await safeBuild('corridorHoncho', 'src/world/corridorHoncho.js', async () => {
    const { createHonchoCorridor } = await import('../src/world/corridorHoncho.js');
    const inst = createHonchoCorridor({
      getTerrainHeight: () => 0,
      cityManager: makeMockCityManager(),
    });
    return { inst, group: inst.group };
  });
  await safeBuild('corridorYorozuTono', 'src/world/corridorYorozuTono.js', async () => {
    const { createYorozuTonoCorridor } = await import('../src/world/corridorYorozuTono.js');
    const inst = createYorozuTonoCorridor({
      getTerrainHeight: () => 0,
      cityManager: makeMockCityManager(),
    });
    return { inst, group: inst.group };
  });
  await safeBuild('corridorReiheishi', 'src/world/corridorReiheishi.js', async () => {
    const { ReiheishiCorridorHeroes } = await import('../src/world/corridorReiheishi.js');
    const inst = new ReiheishiCorridorHeroes(new THREE.Scene(), terrain, makeMockCityManager(), meta);
    return { inst, group: inst.group };
  });
  await safeBuild('corridorSouthAndTaisho', 'src/world/corridorSouthAndTaisho.js', async () => {
    const { buildCorridorSouthAndTaisho } = await import('../src/world/corridorSouthAndTaisho.js');
    const inst = buildCorridorSouthAndTaisho({
      terrain,
      getTerrainHeight: () => 0,
      cityManager: makeMockCityManager(),
      meta,
    });
    return { inst, group: inst.group };
  });
  await safeBuild('landmarks', 'src/world/landmarks.js', async () => {
    const { SanoLandmarks } = await import('../src/world/landmarks.js');
    const inst = new SanoLandmarks(new THREE.Scene(), terrain, makeMockCityManager(), meta);
    return { inst, group: inst.group };
  });

  spatialReport = createSanoSpatialEngine().auditAll();
});

describe('Full-City Cross-Audit: Module Presence, Wiring & Hero ID Exclusivity', () => {
  it('contains all 7 corridor and landmark modules on disk', () => {
    const missing = CORRIDOR_MODULES.filter((m) => !fileExists(m.relPath)).map((m) => ({
      module: m.key,
      path: m.relPath,
      owner: m.owner,
    }));
    expect(missing, `Missing world modules: ${JSON.stringify(missing)}`).toEqual([]);
  });

  it('wires every corridor and landmark module into src/main.js', () => {
    const unwired = CORRIDOR_MODULES.filter((m) => {
      if (!fileExists(m.relPath)) return true;
      const base = path.basename(m.relPath);
      return !mainSource.includes(base);
    }).map((m) => ({ module: m.key, path: m.relPath, owner: m.owner }));
    expect(unwired, `Modules not imported/wired in src/main.js: ${JSON.stringify(unwired)}`).toEqual([]);
  });

  it('exports non-empty hero ID sets with zero intra-module duplicates', () => {
    const empty = [];
    const intraDupes = [];
    for (const mod of CORRIDOR_MODULES) {
      const ids = extractHeroIds(mod);
      if (!ids || ids.length === 0) {
        empty.push({ module: mod.key, path: mod.relPath, owner: mod.owner });
        continue;
      }
      const seen = new Set();
      for (const id of ids) {
        if (seen.has(id)) intraDupes.push({ module: mod.key, id, owner: mod.owner });
        seen.add(id);
      }
    }
    expect(empty, `Modules missing hero ID lists: ${JSON.stringify(empty)}`).toEqual([]);
    expect(intraDupes, `Intra-module duplicate hero IDs: ${JSON.stringify(intraDupes)}`).toEqual([]);
  });

  it('has ZERO duplicate/overlapping hero IDs across all existing corridor & landmark modules', () => {
    const owners = new Map();
    const overlaps = [];
    for (const mod of CORRIDOR_MODULES) {
      const ids = extractHeroIds(mod);
      if (!ids) continue;
      for (const id of ids) {
        if (owners.has(id)) {
          const prev = owners.get(id);
          overlaps.push({
            id,
            firstModule: prev.key,
            firstOwner: prev.owner,
            secondModule: mod.key,
            secondOwner: mod.owner,
          });
        } else {
          owners.set(id, mod);
        }
      }
    }
    expect(overlaps, `Cross-module hero ID overlaps: ${JSON.stringify(overlaps)}`).toEqual([]);
  });
});

describe('Full-City Cross-Audit: Draw-Call & castShadow Distance Budgets', () => {
  for (const mod of CORRIDOR_MODULES) {
    it(`keeps ${mod.key} draw calls < ${mod.drawCallLimit} (owner: ${mod.owner})`, () => {
      const buildErr = buildErrors.get(mod.key);
      expect(buildErr, `${mod.relPath} threw during build: ${buildErr}`).toBeUndefined();
      const built = builtModules.get(mod.key);
      expect(built, `${mod.relPath} is missing on disk`).toBeDefined();
      const metrics = inspectThreeGroup(built.group);
      expect(
        metrics.drawCalls,
        `${mod.key}: drawCalls=${metrics.drawCalls} (meshes=${metrics.meshes}, instanced=${metrics.instanced}, tris=${metrics.triangles}, castShadows=${metrics.castShadows}) exceeds limit < ${mod.drawCallLimit}`,
      ).toBeLessThan(mod.drawCallLimit);
    });
  }

  it('enforces castShadow cull distance <= 55m on corridors and <= 38m on Daishi', () => {
    const violations = [];

    for (const mod of CORRIDOR_MODULES) {
      if (!fileExists(mod.relPath)) continue;

      if (mod.key === 'landmarks') {
        const lm = builtModules.get('landmarks')?.inst;
        if (lm && Array.isArray(lm._cullEntries)) {
          for (const entry of lm._cullEntries) {
            const name = entry.subgroup?.name || '(unnamed)';
            const isDaishi = name === 'SanoYakuyokeDaishiAndBussankan';
            const limit = isDaishi ? mod.daishiShadowDistM : mod.maxShadowDistM;
            if (entry.shadowDist > limit) {
              violations.push({
                module: mod.key,
                subgroup: name,
                shadowDist: entry.shadowDist,
                limit,
                owner: mod.owner,
              });
            }
          }
        }
        continue;
      }

      const inst = builtModules.get(mod.key)?.inst;
      if (inst && Array.isArray(inst._cullEntries) && inst._cullEntries.length > 0) {
        for (const entry of inst._cullEntries) {
          if (entry.shadowDist > mod.maxShadowDistM) {
            violations.push({
              module: mod.key,
              kind: 'runtime _cullEntries.shadowDist',
              shadowDist: entry.shadowDist,
              limit: mod.maxShadowDistM,
              owner: mod.owner,
            });
          }
        }
      } else {
        const dists = extractShadowCullDistances(mod);
        if (dists.length === 0) {
          violations.push({
            module: mod.key,
            kind: 'missing_shadow_cull_dist',
            shadowDist: null,
            limit: mod.maxShadowDistM,
            owner: mod.owner,
          });
        } else {
          for (const d of dists) {
            if (d.value > mod.maxShadowDistM) {
              violations.push({
                module: mod.key,
                kind: d.kind,
                shadowDist: d.value,
                limit: mod.maxShadowDistM,
                owner: mod.owner,
              });
            }
          }
        }
      }
    }

    expect(violations, `castShadow distance budget violations: ${JSON.stringify(violations)}`).toEqual([]);
  });
});

describe('Full-City Cross-Audit: Geometry Health & Outward Winding (flipped: 0)', () => {
  for (const mod of CORRIDOR_MODULES) {
    it(`has 0 flipped winding normals and 0 NaN vertices/normals in ${mod.key} (owner: ${mod.owner})`, () => {
      const buildErr = buildErrors.get(mod.key);
      expect(buildErr, `${mod.relPath} threw during build: ${buildErr}`).toBeUndefined();
      const built = builtModules.get(mod.key);
      expect(built, `${mod.relPath} is missing on disk`).toBeDefined();
      const metrics = inspectThreeGroup(built.group);
      expect(metrics.nanPositions, `${mod.key} has non-finite vertex positions`).toBe(0);
      expect(metrics.nanNormals, `${mod.key} has non-finite normals`).toBe(0);
      expect(
        metrics.flippedTris,
        `${mod.key} has ${metrics.flippedTris} flipped triangles: ${JSON.stringify(metrics.flippedSamples)}`,
      ).toBe(0);
    });
  }
});

describe('Full-City Cross-Audit: Ghost Building Suppression', () => {
  it('suppresses all 8 ghost building IDs in scripts/build_sano_data.py BASE_SUPPRESSED_BLDG_IDS', () => {
    const m = buildPySource.match(/BASE_SUPPRESSED_BLDG_IDS\s*=\s*\{([^}]+)\}/);
    expect(m, 'Could not locate BASE_SUPPRESSED_BLDG_IDS in scripts/build_sano_data.py').not.toBeNull();
    const baseSuppressed = new Set([...m[1].matchAll(/\b\d+\b/g)].map((x) => Number(x[0])));
    const missing = GHOST_BLDG_IDS.filter((id) => !baseSuppressed.has(id));
    expect(
      missing,
      `Ghost IDs missing from BASE_SUPPRESSED_BLDG_IDS in scripts/build_sano_data.py: ${JSON.stringify(missing)}`,
    ).toEqual([]);
  });

  it('removes all 8 ghost building IDs from public/data/chunks_core.json and chunks_rest.json', () => {
    const ghostSet = new Set(GHOST_BLDG_IDS);
    const leaked = [];
    for (const [storeName, store] of [
      ['chunks_core.json', chunksCore],
      ['chunks_rest.json', chunksRest],
    ]) {
      for (const [chunkKey, chunk] of Object.entries(store)) {
        for (const b of chunk.buildings || []) {
          if (ghostSet.has(b.id)) {
            leaked.push({
              id: b.id,
              store: storeName,
              chunk: chunkKey,
              cx: b.cx,
              cz: b.cz,
              h: b.h,
              name: b.name || '',
            });
          }
        }
      }
    }
    expect(leaked, `Ghost building IDs still present in public/data/: ${JSON.stringify(leaked)}`).toEqual([]);
  });
});

describe('Full-City Cross-Audit: Geospatial Engine (sano_spatial_engine.mjs --audit)', () => {
  it('reports 0 schema errors and sub-meter tangent-plane projection drift', () => {
    expect(spatialReport.summary.invalidPtsCount).toBe(0);
    expect(spatialReport.summary.invalidFrontEdgeCount).toBe(0);
    expect(spatialReport.projection.maxTangentDriftM).toBeLessThan(1.0);
  });

  it('reports 0 severity=error POI geospatial findings', () => {
    const poiErrors = [];
    for (const item of spatialReport.poiFlags || []) {
      for (const issue of item.issues || []) {
        if (issue.severity === 'error') {
          poiErrors.push({
            id: item.id,
            name: item.name,
            bldgId: item.bldgId,
            code: issue.code,
            detail: issue.detail,
          });
        }
      }
    }
    expect(poiErrors, `POI geospatial errors (${poiErrors.length}): ${JSON.stringify(poiErrors)}`).toEqual(
      [],
    );
  });

  it('reports 0 severity=error corridor hero geospatial findings', () => {
    const heroErrors = [];
    for (const item of spatialReport.heroFlags || []) {
      for (const issue of item.issues || []) {
        if (issue.severity === 'error') {
          heroErrors.push({
            module: item.module || item.file,
            id: item.id,
            name: item.name,
            code: issue.code,
            detail: issue.detail,
          });
        }
      }
    }
    expect(
      heroErrors,
      `Corridor hero geospatial errors (${heroErrors.length}): ${JSON.stringify(heroErrors)}`,
    ).toEqual([]);
  });

  it('reports 0 duplicate hero/POI footprint overlaps', () => {
    const overlaps = (spatialReport.heroOrPoiOverlaps || []).map((o) => ({
      idA: o.idA,
      idB: o.idB,
      nameA: o.nameA,
      nameB: o.nameB,
      overlapAreaM2: o.overlapAreaM2,
      kind: o.kind,
      chunkA: o.chunkA,
    }));
    expect(
      overlaps,
      `Hero/POI overlapping duplicate footprints (${overlaps.length}): ${JSON.stringify(overlaps)}`,
    ).toEqual([]);
  });
});
