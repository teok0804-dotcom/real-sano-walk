import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EKIMAE_CORRIDOR_HERO_IDS, EkimaeCorridorHeroes } from '../src/world/corridorEkimae.js';
import { HONCHO_CORRIDOR_HERO_IDS } from '../src/world/corridorHoncho.js';
import { REIHEISHI_CORRIDOR_HERO_IDS } from '../src/world/corridorReiheishi.js';
import { STATION_PLAZA_HERO_IDS } from '../src/world/stationPlaza.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function extractMethodBody(source, methodName) {
  const re = new RegExp(`(?:^|\\n)\\s*${methodName}\\s*\\([^)]*\\)\\s*\\{`);
  const match = re.exec(source);
  if (!match) return null;
  let depth = 0;
  let i = match.index + match[0].length - 1;
  const start = i;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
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

/**
 * Lightweight recording batcher for inspecting geometry calls of a single hero builder method.
 */
function createRecordingBatcher() {
  const calls = {
    box: [],
    boxCenter: [],
    cyl: [],
    cylCenter: [],
    sign: [],
    windowPane: [],
    sphere: [],
    gableRoof: [],
    extrude: [],
    tube: [],
    noboriFlag: [],
    vendingMachine: [],
    polyPrism: [],
    mansardFrustum: [],
    orientedWindowPane: [],
    push: [],
  };
  const stub = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'calls') return calls;
        if (prop === '_push') {
          return (...args) => calls.push.push(args);
        }
        return (...args) => {
          if (Array.isArray(calls[prop])) calls[prop].push(args);
        };
      },
    },
  );
  return stub;
}

describe('EkimaeCorridorHeroes integrity & loc_fix_01..04 fixes', () => {
  const source = readText('src/world/corridorEkimae.js');
  const cleanedSource = stripJsComments(source);
  const capturedTexts = [];
  let restoreCanvas;
  let scene;
  let corridor;
  let cityManager;
  let audit;

  beforeAll(() => {
    restoreCanvas = installCanvasMock(capturedTexts);
    scene = new THREE.Scene();
    cityManager = makeStubCityManager();
    corridor = new EkimaeCorridorHeroes(scene, makeStubTerrain(), cityManager, {});
    audit = auditGroupGeometry(corridor.group);
  });

  afterAll(() => {
    restoreCanvas?.();
  });

  it('stays under the draw-call budget (< 25) for EkimaeCorridorHeroes', () => {
    expect(corridor.group.name).toBe('EkimaeCorridorHeroes');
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

  it('culls castShadow to false past 55m from corridor bounds', () => {
    corridor.update(0.016, 0, new THREE.Vector3(0, 0, 150));
    const castInside = [];
    corridor.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castInside.push(obj);
    });
    expect(castInside.length).toBeGreaterThan(0);

    // 56m east of xMax=74 -> x=130
    corridor.update(0.016, 0, new THREE.Vector3(130, 0, 150));
    const castOutside = [];
    corridor.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castOutside.push(obj);
    });
    expect(castOutside.length).toBe(0);

    // Restore when walking back inside
    corridor.update(0.016, 0, new THREE.Vector3(0, 0, 150));
    const castRestored = [];
    corridor.group.traverse((obj) => {
      if (obj.isMesh && obj.castShadow) castRestored.push(obj);
    });
    expect(castRestored.length).toBe(castInside.length);
  });

  it('keeps EKIMAE_CORRIDOR_HERO_IDS unique and disjoint vs STATION_PLAZA, HONCHO, and REIHEISHI', () => {
    expect(EKIMAE_CORRIDOR_HERO_IDS.length).toBeGreaterThan(0);

    const seen = new Set();
    const dupes = [];
    for (const id of EKIMAE_CORRIDOR_HERO_IDS) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);

    const others = {
      stationPlaza: new Set(STATION_PLAZA_HERO_IDS),
      honcho: new Set(HONCHO_CORRIDOR_HERO_IDS),
      reiheishi: new Set(REIHEISHI_CORRIDOR_HERO_IDS),
    };
    const overlaps = [];
    for (const id of EKIMAE_CORRIDOR_HERO_IDS) {
      for (const [mod, set] of Object.entries(others)) {
        if (set.has(id)) overlaps.push({ id, other: mod });
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('includes critical loc_fix_01..04 landmark IDs and additions in EKIMAE_CORRIDOR_HERO_IDS', () => {
    const idSet = new Set(EKIMAE_CORRIDOR_HERO_IDS);
    const criticalIds = [
      // Core audited heroes
      555, 1492, 1009, 3171, 160, 1228, 2153, 1291, 174, 4292, 336,
      // loc_fix_02 missing heroes & suppressions
      427, 3574, 3634, 4058, 1469, 3042, 3259, 4315, 4191, 3305,
      // loc_fix_03 & loc_fix_04 additions
      4069, 166,
    ];
    const missing = criticalIds.filter((id) => !idSet.has(id));
    expect(missing, `Missing hero IDs in EKIMAE_CORRIDOR_HERO_IDS: ${JSON.stringify(missing)}`).toEqual([]);
  });

  it('fixes 555 セブン-イレブン to face NORTH (-Z) onto rotary/Shoei-dori', () => {
    const b = createRecordingBatcher();
    corridor._buildSevenEleven(b);

    // Must not retain the old "NO stripe on east/north/south" bug comment
    expect(source).not.toMatch(/NO stripe on east\/north\/south/i);

    // At least one 7-ELEVEN fascia sign must sit on the NORTH (-Z) frontage (z <= 35.6) facing north (rotY ≈ ±PI)
    const northSigns = b.calls.sign.filter((args) => {
      const cz = args[5];
      const rotY = args[8] ?? 0;
      const isNorthFacing = Math.abs(Math.abs(rotY) - Math.PI) < 0.35;
      return cz <= 35.6 && isNorthFacing;
    });
    expect(
      northSigns.length,
      'Expected north-facing (-Z) 7-ELEVEN fascia sign at z <= 35.6',
    ).toBeGreaterThanOrEqual(1);
  });

  it('gives 1492 佐野駅前交番 authentic dual signage (佐野駅前交番 + 佐野警察署)', () => {
    const startIdx = capturedTexts.length;
    const b = createRecordingBatcher();
    corridor._buildEkimaeKoban(b);
    const kobanTexts = capturedTexts.slice(startIdx);

    const joined = kobanTexts.join('|');
    expect(joined).toContain('佐野駅前交番');
    expect(joined).toContain('佐野警察署');
  });

  it('models 1009 KAIRIN予備校 at 4F height (>= 14.0m) with rooftop billboard', () => {
    const methodBody = extractMethodBody(cleanedSource, '_buildKairinYobiko');
    expect(methodBody, 'Expected _buildKairinYobiko builder in corridorEkimae.js').not.toBeNull();
    expect(typeof corridor._buildKairinYobiko).toBe('function');

    const startIdx = capturedTexts.length;
    const b = createRecordingBatcher();
    corridor._buildKairinYobiko(b);
    const kairinTexts = capturedTexts.slice(startIdx);

    const maxBoxH = Math.max(0, ...b.calls.box.map((args) => args[5]));
    const maxPrismH = Math.max(0, ...b.calls.polyPrism.map((args) => args[3] - args[2]));
    const maxBodyH = Math.max(maxBoxH, maxPrismH);
    expect(maxBodyH, 'KAIRIN main volume must be 4F (>= 14.0m)').toBeGreaterThanOrEqual(14.0);

    // Rooftop billboard must sit atop the 4F parapet (y0 = -0.9 -> y >= 13.0)
    const groundY = -0.9;
    const billboardBoxes = b.calls.box.filter((args) => args[2] >= groundY + 14.0 && args[5] >= 2.0);
    expect(
      billboardBoxes.length,
      'Expected KAIRIN rooftop billboard above 4F parapet',
    ).toBeGreaterThanOrEqual(1);
    expect(kairinTexts.some((t) => t.includes('KAIRIN') || t.includes('開倫'))).toBe(true);
  });

  it('keeps 336 as 鈴木〇〇店 and 1605 as くすり 小菅薬局 per loc_fix_04 photo proof', () => {
    expect(EKIMAE_CORRIDOR_HERO_IDS).toContain(336);
    expect(EKIMAE_CORRIDOR_HERO_IDS).toContain(1605);
    expect(typeof corridor._buildSuzukiShop).toBe('function');
    expect(typeof corridor._buildKosugeYakkyoku).toBe('function');

    const startSuzuki = capturedTexts.length;
    const bSuzuki = createRecordingBatcher();
    corridor._buildSuzukiShop(bSuzuki);
    const suzukiTexts = capturedTexts.slice(startSuzuki).join('|');
    expect(suzukiTexts).toContain('鈴木');

    const startKosuge = capturedTexts.length;
    const bKosuge = createRecordingBatcher();
    corridor._buildKosugeYakkyoku(bKosuge);
    const kosugeTexts = capturedTexts.slice(startKosuge).join('|');
    expect(kosugeTexts).toMatch(/小菅|くすり/);
  });

  it('models 3171 てら岡不動産 with a custom hero builder', () => {
    expect(typeof corridor._buildTeraokaRealEstate).toBe('function');
    const b = createRecordingBatcher();
    corridor._buildTeraokaRealEstate(b);
    expect(b.calls.box.length + b.calls.extrude.length + b.calls.gableRoof.length).toBeGreaterThan(0);
    expect(b.calls.sign.length).toBeGreaterThanOrEqual(1);
  });

  it('swaps 160 W早稲田ゼミ so the 3F tower is on the NORTH wing and does not overlap 4292', () => {
    const b = createRecordingBatcher();
    corridor._buildWasedaZemi(b);

    // Inspect main structural boxes (wX >= 6 && dZ >= 6)
    const wingBoxes = b.calls.box.filter((args) => args[4] >= 6 && args[6] >= 6 && args[5] >= 5);
    const northWing = wingBoxes.find((args) => args[3] < 82.0);
    const southWing = wingBoxes.find((args) => args[3] >= 82.0);

    expect(northWing, 'Expected W早稲田ゼミ north wing box').toBeDefined();
    // North wing must be the taller 3F tower (>= 10.0m)
    expect(northWing[5], 'North wing must be 3F (>= 10.0m)').toBeGreaterThanOrEqual(10.0);

    // Check zero XZ overlap with 4292 (B.c ベリーカフェ: x=[2.2, 8.7], z=[85.6, 92.7])
    const cafe = { xMin: 2.2, xMax: 8.7, zMin: 85.6, zMax: 92.7 };
    if (southWing) {
      const sXMin = southWing[1] - southWing[4] * 0.5;
      const sXMax = southWing[1] + southWing[4] * 0.5;
      const sZMin = southWing[3] - southWing[6] * 0.5;
      const sZMax = southWing[3] + southWing[6] * 0.5;
      const overlapX = Math.min(sXMax, cafe.xMax) - Math.max(sXMin, cafe.xMin);
      const overlapZ = Math.min(sZMax, cafe.zMax) - Math.max(sZMin, cafe.zMin);
      expect(
        overlapX > 0.1 && overlapZ > 0.1,
        `South wing [${sXMin.toFixed(2)}..${sXMax.toFixed(2)}, ${sZMin.toFixed(2)}..${sZMax.toFixed(2)}] overlaps 4292`,
      ).toBe(false);
    }
  });

  it('rotates 1228 岩上酒店 vertical sign & gable to face SOUTH (+Z)', () => {
    const b = createRecordingBatcher();
    corridor._buildIwakamiSaketen(b);

    // Tall vertical sign ('酒 果実 乾物', height >= 3.0m) must sit on SOUTH wall (z >= 157.5, rotY ≈ 0)
    const verticalSigns = b.calls.sign.filter((args) => args[7] >= 3.0);
    expect(verticalSigns.length).toBeGreaterThanOrEqual(1);
    const southVertical = verticalSigns.find((args) => args[5] >= 157.5 && Math.abs(args[8] ?? 0) < 0.25);
    expect(
      southVertical,
      `Expected '酒 果実 乾物' vertical sign on south wall (z>=157.5, rotY≈0), got: ${JSON.stringify(verticalSigns.map((s) => ({ x: s[3], y: s[4], z: s[5], w: s[6], h: s[7], rotY: s[8] })))}`,
    ).toBeDefined();
  });

  it('places 174 MARUMIYA Build west porthole, plaque, and Axis sign at SW corner (z >= 295)', () => {
    const b = createRecordingBatcher();
    corridor._buildMarumiyaAxis(b);

    // West-facing signs (rotY ≈ -PI/2) must be near SW corner (z >= 295), NOT old z=286.2
    const westSigns = b.calls.sign.filter((args) => Math.abs((args[8] ?? 0) + Math.PI * 0.5) < 0.25);
    expect(westSigns.length).toBeGreaterThanOrEqual(1);
    for (const s of westSigns) {
      expect(s[5], `Expected SW corner west sign z >= 295, got z=${s[5]}`).toBeGreaterThanOrEqual(295);
    }
  });

  it('validates colored traffic signal lenses (if present) and 駅前一番街 gateway wire continuity', () => {
    const hasSignalCode = /\b(trafficSignal|signalHead|signalLens|signalBox|shingo)\b/i.test(cleanedSource);
    if (hasSignalCode) {
      const hasColoredLens =
        /(#(?:[c-f][0-9a-f][0-4][0-9a-f][0-4][0-9a-f]|0[0-9a-f][89a-f][0-9a-f][6-f][0-9a-f]|[d-f][0-9a-f][a-f][0-9a-f][0-3][0-9a-f])|0x(?:ff[0-4][0-9a-f]{3}|00[89a-f][0-9a-f]{3}|e[0-9a-f]b[0-9a-f]00))/i.test(
          cleanedSource,
        );
      expect(hasColoredLens, 'Traffic signal lenses must use colored red/yellow/green optics').toBe(true);
    }

    // Check 駅前一番街 gateway arch tension wire spans continuously across the apex gap
    const b = createRecordingBatcher();
    corridor._buildEkimaeIchibangaiArch(b);

    // North/South arch tubes must exist (2 wings × 2 ribs × upper/lower/brace)
    expect(b.calls.tube.length).toBeGreaterThanOrEqual(8);
    for (const t of b.calls.tube) {
      const pts = t[1];
      expect(pts.length).toBeGreaterThanOrEqual(2);
      for (const p of pts) {
        expect(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])).toBe(true);
      }
    }

    // Horizontal apex tension wire cylinder spanning between wing tips (~0.85m gap -> len >= 0.80m)
    const apexWire = b.calls.cylCenter.find(
      (args) => Math.abs((args[9] ?? 0) - Math.PI * 0.5) < 0.15 && args[6] >= 0.75,
    );
    expect(apexWire, 'Expected continuous horizontal apex tension wire spanning gateway gap').toBeDefined();
    expect(Number.isFinite(apexWire[1]) && Number.isFinite(apexWire[2]) && Number.isFinite(apexWire[3])).toBe(
      true,
    );
  });
});
