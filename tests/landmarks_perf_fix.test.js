import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

function getBuildingCentroid(bldg) {
  const pts = bldg.pts || bldg.poly || [];
  let cx = 0;
  let cz = 0;
  for (const [x, z] of pts) {
    cx += x;
    cz += z;
  }
  return pts.length > 0 ? { cx: cx / pts.length, cz: cz / pts.length } : { cx: 0, cz: 0 };
}

function installMinimalDomStubs(capturedTexts) {
  const mkCtx = () => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    lineCap: '',
    lineJoin: '',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    rect() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    clip() {},
    drawImage() {},
    fillText(t) {
      capturedTexts.push(String(t));
    },
    strokeText() {},
    measureText: (t) => ({ width: String(t).length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  });

  const mkEl = (tag) =>
    tag === 'canvas'
      ? { width: 256, height: 256, getContext: () => mkCtx() }
      : {
          style: {},
          width: 4,
          height: 4,
          appendChild() {},
          addEventListener() {},
          removeEventListener() {},
          setAttribute() {},
          set src(_v) {},
        };

  globalThis.document = {
    createElement: mkEl,
    createElementNS: (_ns, tag) => mkEl(tag),
  };
  globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
  globalThis.Image = class {
    constructor() {
      this.width = 4;
      this.height = 4;
    }
    addEventListener() {}
    removeEventListener() {}
    set src(_v) {}
  };
  globalThis.HTMLCanvasElement = class {};
  globalThis.HTMLImageElement = class {};
}

describe('landmarks accuracy, MapSynth reuse & Daishi perf fixes', () => {
  let landmarksSource;
  let chunksAll;
  let bldgById;
  let capturedTexts;
  let lm;
  let registeredHeroIds;
  let customColliders;
  let poolStats;

  beforeAll(async () => {
    landmarksSource = readText('src/world/landmarks.js');
    const core = readJson('public/data/chunks_core.json');
    const rest = readJson('public/data/chunks_rest.json');
    chunksAll = { ...core, ...rest };
    bldgById = new Map();
    for (const chunk of Object.values(chunksAll)) {
      for (const b of chunk.buildings || []) {
        bldgById.set(b.id, b);
      }
    }

    capturedTexts = [];
    registeredHeroIds = [];
    customColliders = [];
    installMinimalDomStubs(capturedTexts);

    const { getMapSynthPoolStats } = await import('../src/world/materials.js');
    const { SanoLandmarks } = await import('../src/world/landmarks.js');

    const scene = new THREE.Scene();
    const terrain = { getHeightAt: () => 0 };
    const cityManager = {
      registerCustomHeroIds(ids) {
        registeredHeroIds.push(...ids);
      },
      addCustomBoxCollider(x, z, hw, hd, yaw = 0) {
        customColliders.push({ x, z, hw, hd, yaw });
      },
    };
    lm = new SanoLandmarks(scene, terrain, cityManager, {});
    poolStats = getMapSynthPoolStats();
  });

  it('centers 佐野教会 (SanoChurchHeritage) on main nave building 466 instead of rear annex 4621', () => {
    const ch = lm.group.children.find((c) => c.name === 'SanoChurchHeritage');
    expect(ch).toBeTruthy();

    const nave = bldgById.get(466);
    const annex = bldgById.get(4621);
    expect(nave).toBeTruthy();
    expect(annex).toBeTruthy();

    const naveC = getBuildingCentroid(nave);
    const annexC = getBuildingCentroid(annex);

    const distToNave = Math.hypot(ch.position.x - naveC.cx, ch.position.z - naveC.cz);
    const distToAnnex = Math.hypot(ch.position.x - annexC.cx, ch.position.z - annexC.cz);

    expect(distToNave).toBeLessThan(1.0);
    expect(distToNave).toBeLessThan(distToAnnex);
    expect(ch.rotation.y).toBeCloseTo(-0.0526, 3);

    const churchCull = lm._cullEntries.find((e) => e.subgroup.name === 'SanoChurchHeritage');
    expect(churchCull).toBeTruthy();
    expect(Math.hypot(churchCull.cx - naveC.cx, churchCull.cz - naveC.cz)).toBeLessThan(1.0);
    expect(churchCull.shadowDist).toBeLessThanOrEqual(38);
  });

  it('sets 新井屋 yaw to -0.024 and pillar signage text to 星宮神社 表参道', () => {
    const yawMatch = landmarksSource.match(/const\s+araiyaYaw\s*=\s*(-?\d+(?:\.\d+)?)\s*;/);
    expect(yawMatch).toBeTruthy();
    expect(Number(yawMatch[1])).toBeCloseTo(-0.024, 3);

    const araiyaCollider = customColliders.find(
      (c) => Math.abs(c.x - -437.26) < 0.5 && Math.abs(c.z - 282.6) < 0.5
    );
    expect(araiyaCollider).toBeTruthy();
    expect(araiyaCollider.yaw).toBeCloseTo(-0.024, 3);

    expect(landmarksSource).toContain('星宮神社 表参道');
    expect(landmarksSource).not.toContain("'星宮神社 参道'");
    const allChars = capturedTexts.join('');
    expect(allChars).toContain('表');
    expect(allChars).toContain('参');
    expect(allChars).toContain('道');
  });

  it('applies all loc_fix_09 Daishi precinct suppression, hall swap, wall, and Bussankan fixes', () => {
    expect(registeredHeroIds).toContain(223);
    expect(registeredHeroIds).toContain(2511);

    // 水子地蔵尊堂 at b.id=484 (-684.14, 555.34) facing East (+X via rotation.y = -PI/2)
    expect(landmarksSource).toMatch(/const\s+mx\s*=\s*-684\.14;/);
    expect(landmarksSource).toMatch(/const\s+mz\s*=\s*555\.34;/);
    expect(landmarksSource).toContain('mizuko.rotation.y = -Math.PI * 0.5;');

    // 佐野東照宮 moved to b.id=2511 (-693.82, 541.48) and 向唐門 flush with street (-691.0, 520.5)
    expect(landmarksSource).toMatch(/const\s+tx\s*=\s*-693\.82;/);
    expect(landmarksSource).toMatch(/const\s+tz\s*=\s*541\.48;/);
    expect(landmarksSource).toMatch(/const\s+kx\s*=\s*-691\.0;/);
    expect(landmarksSource).toMatch(/const\s+kz\s*=\s*520\.5;/);

    // 寺務所・祈祷控え棟 at b.id=503/99
    expect(landmarksSource).toMatch(/const\s+jmx\s*=\s*-678\.0;/);
    expect(landmarksSource).toMatch(/const\s+jmz\s*=\s*615\.6;/);

    // 佐野市観光物産会館 centered on b.id=27, tree at (-612.5, 504.0), postbox at OSM 6818694612 (-625.30, 509.01)
    expect(landmarksSource).toMatch(/const\s+bkx\s*=\s*-608\.62;/);
    expect(landmarksSource).toMatch(/const\s+bkz\s*=\s*483\.02;/);
    expect(landmarksSource).toContain('addMatureShadeTree(tg, -612.5, 504.0,');
    expect(landmarksSource).toContain('const pbX = -625.30;');
    expect(landmarksSource).toContain('const pbZ = 509.01;');

    // 山門 west wing wall shortened to clear b.id=2256
    expect(landmarksSource).toContain('[-6.8, 2.3]');
    expect(landmarksSource).not.toContain('for (const wx of [-12.0, 12.0])');
  });

  it('reuses the shared MapSynth texture pool from materials.js without duplicate TextureLoader calls', () => {
    expect(landmarksSource).toContain("import { getSharedMapSynthTexture } from './materials.js';");
    expect(landmarksSource).not.toContain('new THREE.TextureLoader()');
    expect(poolStats.baseCount).toBe(6);
    expect(poolStats.loadCalls).toBe(6);
    // paver_nor.webp used at both 3x3 and 6x4 must share the exact same THREE.Source
    expect(lm.texPaverNor.source).toBe(lm.texPaverNorFine.source);
    expect(lm.texPaverNor.userData.sharedPool).toBe(true);
  });

  it('batches Daishi precinct to < 75 total draw calls (Mesh + InstancedMesh)', () => {
    const daishi = lm.group.children.find((c) => c.name === 'SanoYakuyokeDaishiAndBussankan');
    expect(daishi).toBeTruthy();

    let drawCalls = 0;
    daishi.traverse((obj) => {
      if (obj.isMesh || obj.isInstancedMesh) {
        drawCalls += 1;
      }
    });

    expect(drawCalls).toBeGreaterThan(0);
    expect(drawCalls).toBeLessThan(75);
  });

  it('tightens castShadow on Daishi & landmarks to <= 38m radius with primary structural hulls only', () => {
    const daishiEntry = lm._cullEntries.find(
      (e) => e.subgroup.name === 'SanoYakuyokeDaishiAndBussankan'
    );
    expect(daishiEntry).toBeTruthy();
    expect(daishiEntry.shadowDist).toBeLessThanOrEqual(38);
    expect(daishiEntry.usePerCasterShadowCull).toBe(true);

    let shadowVerts = 0;
    for (const item of daishiEntry.shadowCasterItems) {
      const radius = Math.hypot(item.maxX - item.minX, item.maxZ - item.minZ) * 0.5;
      expect(radius).toBeLessThanOrEqual(38);
      const verts = item.mesh.geometry?.attributes?.position?.count || 0;
      shadowVerts += verts;
    }
    // Small decorative sub-parts, foliage, lanterns, and rafters must not cast shadows
    expect(shadowVerts).toBeLessThan(15000);

    // Every landmark subgroup keeps shadowDist <= 38
    for (const entry of lm._cullEntries) {
      expect(entry.shadowDist).toBeLessThanOrEqual(38);
    }

    // Runtime culling: standing beside 本堂 (-656, 589.7) disables shadows on 物産会館 (z<=506, >80m away)
    lm.update(0.016, 0.0, new THREE.Vector3(-656, 0, 589.7));
    for (const item of daishiEntry.shadowCasterItems) {
      const dx = -656 < item.minX ? item.minX - -656 : -656 > item.maxX ? -656 - item.maxX : 0;
      const dz = 589.7 < item.minZ ? item.minZ - 589.7 : 589.7 > item.maxZ ? 589.7 - item.maxZ : 0;
      const d = Math.hypot(dx, dz);
      expect(item.mesh.castShadow).toBe(d < 38);
    }
  });

  it('has zero negative scales, negative determinants, or zero-length/non-finite normals across all landmarks', () => {
    lm.group.updateWorldMatrix(true, true);
    let negScaleCount = 0;
    let negDetCount = 0;
    let badNormalCount = 0;

    lm.group.traverse((obj) => {
      if (obj.scale.x < 0 || obj.scale.y < 0 || obj.scale.z < 0) {
        negScaleCount += 1;
      }
      if (obj.matrixWorld.determinant() < 0) {
        negDetCount += 1;
      }
      if (obj.isMesh && obj.geometry?.attributes?.normal) {
        const n = obj.geometry.attributes.normal;
        for (let i = 0; i < n.count; i++) {
          const len = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
          if (!Number.isFinite(len) || len < 0.01) {
            badNormalCount += 1;
          }
        }
      }
    });

    expect(negScaleCount).toBe(0);
    expect(negDetCount).toBe(0);
    expect(badNormalCount).toBe(0);
  });
});
