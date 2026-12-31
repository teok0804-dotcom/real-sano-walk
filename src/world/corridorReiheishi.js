import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Exact mutually-exclusive OSM/GIS building IDs owned/suppressed by this module
 * for Corridor 08 (大町・日光例幣使街道, sano12.html / loc_fix_08_oomachi.json).
 *
 * Includes 22 custom-modeled Oomachi heroes + 5 absorbed/duplicate/sliver IDs
 * (752, 1913, 3865, 5191, 6426). Ghost ID 334 (absent from public/data/*.json)
 * has been removed.
 *
 * 100% disjoint from:
 * - landmarks.js: 1, 10, 27, 53, 90, 99, 223, 466, 484, 503, 1582, 2141, 2511, 3080, 3696, 4274, 4488, 4621
 * - stationPlaza.js: 6, 135, 4432, 5246, 6183, 6381, 6427, 6460
 * - corridorEkimae.js: all 駅前通り / 市役所前 IDs
 * - corridorHoncho.js (loc_fix_07): incl. border 2562, 497, 2492
 * - corridorYorozuTono.js (loc_fix_05 + loc_fix_06): all 30 IDs
 * - corridorSouthAndTaisho.js (loc_fix_09..12): incl. 815, 425, 1835, 3348, 1172
 */
export const REIHEISHI_CORRIDOR_HERO_IDS = [
  // 大町・日光例幣使街道（本町境界〜大橋東詰、22棟）
  58, // Café どんぐり（社会福祉法人 とちのみ会・北棟）
  3028, // Café どんぐり 車庫棟（どんぐり看板）
  219, // 大町南側 2F木造バルコニー店舗（どんぐり西隣）
  2273, // ケーキの店 チェリー
  232, // 日本興亜佐野ビル（損保ジャパン佐野ビル）
  5, // 佐野市立図書館（佐野館）
  311, // 大町南側 古民家・白漆喰倉庫
  1742, // 大町北側 2F石貼住宅（日本興亜西隣）
  1391, // 若菜美容室
  2909, // 若菜美容室 西隣・白漆喰2F町家（旧誤ラベル「日野政酒店」）
  1409, // 萩野石材店
  89, // 妙音寺学園 育成館幼稚園（認定こども園）
  145, // 天満山 妙音寺 本堂（参道・石柱含む）
  923, // 日野政酒店（松乃梅、2F h=7.2m）
  1497, // ms.you cafe（現テナント：紬 tsumugi 同画地）
  824, // 矢島薬品（くすり）
  2324, // シルバー理容室（理容かつら）
  3035, // 金子折箱店（金子結納店・喜久屋）
  674, // 協同組合 栃木情報センター（みちのく研修センター）
  582, // 大橋東詰北側 2F和風店舗（角屋）
  549, // 大橋東詰南側 備長炭焼 鶏屋（やきとり 80円）
  177, // アカサカ釣具（FISHING TACKLE AKASAKA）
  // 抑制対象（重複・吸収キャノピー・屋上スライバー、5 ID）
  752, // 414内重複ポリゴン（抑止）
  1913, // 675内重複ポリゴン（抑止）
  3865, // 育成館幼稚園(89) 南側キャノピー（統合・抑止）
  5191, // 金子折箱店(3035) 北側キャノピー（統合・抑止）
  6426, // アカサカ釣具(177) 北壁スライバー（抑止）
];

export const OOMACHI_OWNED_HERO_IDS = Object.freeze([
  5, 58, 89, 145, 177, 219, 232, 311, 549, 582, 674, 824, 923, 1391, 1409, 1497, 1742, 2273, 2324, 2909, 3028,
  3035,
]);

export const OOMACHI_SUPPRESS_IDS = Object.freeze([752, 1913, 3865, 5191, 6426]);

const SKIRT = -0.45;
const CULL_DIST = 440;
const SHADOW_DIST = 55;
const JP_SANS = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
const JP_SERIF = '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';

function computeWorldBounds(cx, cz, w, d, yaw = 0) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const ex = (w * c + d * s) * 0.5;
  const ez = (w * s + d * c) * 0.5;
  return Object.freeze({
    minX: cx - ex,
    maxX: cx + ex,
    minZ: cz - ez,
    maxZ: cz + ez,
  });
}

/**
 * Verified architectural specs for Corridor 08 (大町・日光例幣使街道)
 * matching loc_fix_08_oomachi.json with pairwise AABB overlap clamped to 0.
 */
const RAW_OOMACHI_SPECS = [
  {
    id: 58,
    subgroup: 'east',
    name: 'Café どんぐり（社会福祉法人 とちのみ会）',
    cx: -528.34,
    cz: 319.0,
    w: 15.6,
    d: 15.0,
    h: 8.0,
    yaw: 3.0721,
    facing: 'NORTH',
  },
  {
    id: 3028,
    subgroup: 'east',
    name: 'Café どんぐり 車庫棟',
    cx: -533.09,
    cz: 302.85,
    w: 6.0,
    d: 14.6,
    h: 3.8,
    yaw: 3.1061,
    facing: 'NORTH/EAST',
  },
  {
    id: 219,
    subgroup: 'east',
    name: '大町南側 2F木造バルコニー店舗',
    cx: -545.25,
    cz: 305.9,
    w: 13.2,
    d: 21.2,
    h: 7.6,
    yaw: 3.1061,
    facing: 'NORTH',
  },
  {
    id: 2273,
    subgroup: 'east',
    name: 'ケーキの店 チェリー',
    cx: -539.91,
    cz: 275.61,
    w: 7.8,
    d: 13.55,
    h: 7.4,
    yaw: -0.0355,
    facing: 'SOUTH',
  },
  {
    id: 232,
    subgroup: 'east',
    name: '日本興亜佐野ビル（損保ジャパン佐野ビル）',
    cx: -576.68,
    cz: 265.96,
    w: 15.0,
    d: 19.9,
    h: 19.5,
    yaw: -0.0557,
    facing: 'SOUTH',
  },
  {
    id: 5,
    subgroup: 'east',
    name: '佐野市立図書館（佐野館）',
    cx: -592.29,
    cz: 198.44,
    w: 51.8,
    d: 40.4,
    h: 9.8,
    yaw: -0.0979,
    facing: 'SOUTH/EAST',
  },
  {
    id: 311,
    subgroup: 'east',
    name: '大町南側 古民家・白漆喰倉庫',
    cx: -586.8,
    cz: 302.0,
    w: 16.0,
    d: 20.0,
    h: 6.8,
    yaw: 3.0859,
    facing: 'NORTH',
  },
  {
    id: 1742,
    subgroup: 'east',
    name: '大町北側 2F石貼住宅',
    cx: -601.2,
    cz: 269.88,
    w: 7.4,
    d: 14.1,
    h: 7.0,
    yaw: -0.0557,
    facing: 'SOUTH',
  },
  {
    id: 1391,
    subgroup: 'east',
    name: '若菜美容室',
    cx: -609.25,
    cz: 268.6,
    w: 6.4,
    d: 20.5,
    h: 7.0,
    yaw: -0.0557,
    facing: 'SOUTH',
  },
  {
    id: 2909,
    subgroup: 'east',
    name: '若菜美容室 西隣・白漆喰2F町家',
    cx: -616.7,
    cz: 271.08,
    w: 6.4,
    d: 14.8,
    h: 7.4,
    yaw: -0.0557,
    facing: 'SOUTH',
  },
  {
    id: 1409,
    subgroup: 'east',
    name: '萩野石材店',
    cx: -614.35,
    cz: 299.13,
    w: 8.7,
    d: 16.7,
    h: 7.2,
    yaw: 3.0859,
    facing: 'NORTH',
  },

  {
    id: 89,
    subgroup: 'west',
    name: '妙音寺学園 育成館幼稚園',
    cx: -639.25,
    cz: 264.23,
    w: 18.8,
    d: 18.5,
    h: 8.6,
    yaw: -0.0557,
    facing: 'SOUTH',
    absorbs: [3865],
  },
  {
    id: 145,
    subgroup: 'west',
    name: '天満山 妙音寺 本堂',
    cx: -655.19,
    cz: 169.76,
    w: 18.9,
    d: 21.8,
    h: 11.2,
    yaw: -0.015,
    facing: 'SOUTH',
  },
  {
    id: 923,
    subgroup: 'west',
    name: '日野政酒店（松乃梅）',
    cx: -664.99,
    cz: 266.15,
    w: 7.8,
    d: 20.0,
    h: 7.2,
    yaw: -0.0696,
    facing: 'SOUTH',
  },
  {
    id: 1497,
    subgroup: 'west',
    name: 'ms.you cafe（紬 tsumugi 同画地）',
    cx: -687.24,
    cz: 264.3,
    w: 11.2,
    d: 11.8,
    h: 7.0,
    yaw: -0.0696,
    facing: 'SOUTH',
  },
  {
    id: 824,
    subgroup: 'west',
    name: '矢島薬品（くすり）',
    cx: -697.89,
    cz: 298.48,
    w: 10.0,
    d: 17.1,
    h: 6.8,
    yaw: 3.072,
    facing: 'NORTH',
  },
  {
    id: 2324,
    subgroup: 'west',
    name: 'シルバー理容室（理容かつら）',
    cx: -707.27,
    cz: 264.55,
    w: 8.9,
    d: 11.6,
    h: 10.6,
    yaw: -0.0703,
    facing: 'SOUTH',
  },
  {
    id: 3035,
    subgroup: 'west',
    name: '金子折箱店（金子結納店・喜久屋）',
    cx: -725.44,
    cz: 265.15,
    w: 7.9,
    d: 11.8,
    h: 7.4,
    yaw: -0.0703,
    facing: 'SOUTH',
    absorbs: [5191],
  },
  {
    id: 674,
    subgroup: 'west',
    name: '栃木情報センター・みちのく研修センター',
    cx: -721.29,
    cz: 295.48,
    w: 17.2,
    d: 10.2,
    h: 15.2,
    yaw: 3.0713,
    facing: 'NORTH',
  },
  {
    id: 582,
    subgroup: 'west',
    name: '大橋東詰北側 2F和風店舗（角屋）',
    cx: -744.98,
    cz: 265.15,
    w: 14.7,
    d: 13.0,
    h: 7.0,
    yaw: -0.1148,
    facing: 'SOUTH',
  },
  {
    id: 549,
    subgroup: 'west',
    name: '大橋東詰南側 備長炭焼 鶏屋',
    cx: -751.96,
    cz: 300.88,
    w: 15.0,
    d: 13.3,
    h: 6.8,
    yaw: 3.0268,
    facing: 'NORTH',
  },
  {
    id: 177,
    subgroup: 'west',
    name: 'アカサカ釣具',
    cx: -770.48,
    cz: 258.69,
    w: 23.2,
    d: 16.5,
    h: 7.8,
    yaw: -0.1148,
    facing: 'SOUTH',
    absorbs: [6426],
  },
];

export const OOMACHI_BUILDING_SPECS = Object.freeze(
  RAW_OOMACHI_SPECS.map((s) =>
    Object.freeze({
      ...s,
      absorbs: s.absorbs ? Object.freeze([...s.absorbs]) : Object.freeze([]),
      bounds: computeWorldBounds(s.cx, s.cz, s.w, s.d, s.yaw),
    }),
  ),
);

const SPEC_BY_ID = new Map(OOMACHI_BUILDING_SPECS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Canvas Atlas (shelf-packing pattern)
// ---------------------------------------------------------------------------
class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 6, isColor = true) {
    this.maxWidth = maxWidth;
    this.pad = pad;
    this.isColor = isColor;
    this.entries = [];
    this.texture = null;
    this.material = null;
  }

  add(canvas, fallbackBg = null) {
    const entry = {
      canvas,
      fallbackBg,
      w: canvas.width || 256,
      h: canvas.height || 128,
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
    };
    this.entries.push(entry);
    return entry;
  }

  build(materialOpts = {}) {
    if (this.entries.length === 0) return null;

    const sorted = [...this.entries].sort((a, b) => b.h - a.h);
    const pad = this.pad;
    const atlasW = this.maxWidth;
    let curX = pad;
    let curY = pad;
    let rowH = 0;

    for (const e of sorted) {
      if (e.w + pad * 2 > atlasW) {
        const scale = (atlasW - pad * 2) / e.w;
        e.drawW = Math.floor(e.w * scale);
        e.drawH = Math.max(1, Math.floor(e.h * scale));
      } else {
        e.drawW = e.w;
        e.drawH = e.h;
      }
      if (curX + e.drawW + pad > atlasW) {
        curX = pad;
        curY += rowH + pad;
        rowH = 0;
      }
      e.px = curX;
      e.py = curY;
      curX += e.drawW + pad;
      if (e.drawH > rowH) rowH = e.drawH;
    }

    const neededH = curY + rowH + pad;
    let atlasH = 256;
    while (atlasH < neededH) atlasH *= 2;

    const canvas = document.createElement('canvas');
    canvas.width = atlasW;
    canvas.height = atlasH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#202226';
      ctx.fillRect(0, 0, atlasW, atlasH);
      for (const e of this.entries) {
        if (e.fallbackBg) {
          ctx.fillStyle = e.fallbackBg;
          ctx.fillRect(e.px - pad * 0.5, e.py - pad * 0.5, e.drawW + pad, e.drawH + pad);
        }
        if (typeof ctx.drawImage === 'function') {
          ctx.drawImage(e.canvas, e.px, e.py, e.drawW, e.drawH);
        }
      }
    }

    for (const e of this.entries) {
      e.uMin = (e.px + 0.5) / atlasW;
      e.uMax = (e.px + e.drawW - 0.5) / atlasW;
      e.vMax = 1 - (e.py + 0.5) / atlasH;
      e.vMin = 1 - (e.py + e.drawH - 0.5) / atlasH;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = this.isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    this.texture = tex;
    const matConfig = { ...materialOpts, map: tex };
    if (matConfig.useEmissiveMap) {
      delete matConfig.useEmissiveMap;
      matConfig.emissiveMap = tex;
    }
    this.material = new THREE.MeshStandardMaterial(matConfig);
    return this.material;
  }
}

function remapUvToRect(geom, entry) {
  const uv = geom.attributes.uv;
  if (!uv) return;
  const du = entry.uMax - entry.uMin;
  const dv = entry.vMax - entry.vMin;
  for (let i = 0; i < uv.count; i++) {
    const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
    const v = THREE.MathUtils.clamp(uv.getY(i), 0, 1);
    uv.setXY(i, entry.uMin + u * du, entry.vMin + v * dv);
  }
  uv.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Canvas Sign / Awning / Emblem Generators
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawSignCanvas(bg, fg, title, subtitle = null, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 144;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.gradient) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || Math.max(4, Math.round(h * 0.05));
    ctx.strokeRect(ctx.lineWidth * 0.5, ctx.lineWidth * 0.5, w - ctx.lineWidth, h - ctx.lineWidth);
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;
  const titleSize = opts.titleSize || Math.round(h * (subtitle ? 0.36 : 0.48));
  ctx.font = `900 ${titleSize}px ${fontFam}`;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.38 : h * 0.52, w - 28);

  if (subtitle) {
    ctx.fillStyle = opts.subColor || fg;
    ctx.font = `700 ${opts.subSize || Math.round(h * 0.2)}px ${fontFam}`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 32);
  }
  return c;
}

function drawVerticalSignCanvas(bg, fg, lines, opts = {}) {
  const w = opts.w || 128;
  const h = opts.h || 448;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.topBand) {
    ctx.fillStyle = opts.topBand;
    ctx.fillRect(0, 0, w, Math.round(h * (opts.topBandFrac || 0.14)));
    if (opts.topText) {
      ctx.fillStyle = opts.topFg || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(w * 0.38)}px ${JP_SANS}`;
      ctx.fillText(opts.topText, w * 0.5, Math.round(h * (opts.topBandFrac || 0.14) * 0.54), w - 10);
    }
  }

  if (opts.bottomBand) {
    const bf = opts.bottomBandFrac || 0.14;
    ctx.fillStyle = opts.bottomBand;
    ctx.fillRect(0, Math.round(h * (1 - bf)), w, Math.round(h * bf));
    if (opts.bottomText) {
      ctx.fillStyle = opts.bottomFg || '#1a1a1a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(w * 0.22)}px ${JP_SANS}`;
      ctx.fillText(opts.bottomText, w * 0.5, Math.round(h * (1 - bf * 0.5)), w - 8);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  const startY = opts.topBand ? Math.round(h * (opts.topBandFrac || 0.14)) + 14 : 20;
  const endY = opts.bottomBand ? Math.round(h * (1 - (opts.bottomBandFrac || 0.14))) - 14 : h - 20;
  const availH = Math.max(40, endY - startY);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;

  const cols = lines.length;
  for (let col = 0; col < cols; col++) {
    const chars = [...lines[col]];
    const cx = w * (1 - (col + 0.5) / cols);
    const step = availH / Math.max(1, chars.length);
    const fontSize = Math.min(Math.round((w / cols) * 0.72), Math.round(step * 0.88));
    ctx.font = `900 ${fontSize}px ${fontFam}`;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cx, startY + step * (i + 0.5));
    }
  }
  return c;
}

function drawStripedAwningCanvas(colA, colB, stripes = 10) {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fillRect(i * sw, 0, sw + 0.5, 128);
  }
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  return c;
}

function drawDonguriSignCanvas() {
  const c = makeCanvas(256, 288);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#d9482e';
  ctx.fillRect(0, 0, 256, 112);
  ctx.fillStyle = '#f5f2ea';
  ctx.beginPath();
  ctx.arc(128, 56, 32, 0, Math.PI, false);
  ctx.fill();
  ctx.fillRect(156, 38, 12, 22);
  ctx.fillStyle = '#1e5aa8';
  ctx.fillRect(0, 112, 256, 124);
  ctx.fillStyle = '#f7e49e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 52px ${JP_SANS}`;
  ctx.fillText('どんぐり', 128, 166);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 18px ${JP_SANS}`;
  ctx.fillText('Café & Coffee', 128, 212);
  // Verified yellow bottom band (crop_t051202_donguri.jpg)
  ctx.fillStyle = '#f2cc38';
  ctx.fillRect(0, 236, 256, 52);
  ctx.fillStyle = '#25211c';
  ctx.font = `800 19px ${JP_SANS}`;
  ctx.fillText('社会福祉法人 とちのみ会', 128, 262, 240);
  return c;
}

function drawWakanaClockSignCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#8b4e7d';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#f2d9eb';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 240);
  // Clock circle in top half
  ctx.fillStyle = '#faf7f9';
  ctx.beginPath();
  ctx.arc(128, 98, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4f2847';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 98);
  ctx.lineTo(158, 82);
  ctx.moveTo(128, 98);
  ctx.lineTo(128, 58);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 40px ${JP_SANS}`;
  ctx.fillText('若菜美容室', 128, 204, 224);
  return c;
}

function drawWakanaMosaicCanvas() {
  const c = makeCanvas(96, 320);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const cols = ['#e04f5f', '#f4c542', '#39a37d', '#3e77c9', '#f28d35', '#9c5eb5'];
  for (let y = 0; y < 320; y += 32) {
    for (let x = 0; x < 96; x += 32) {
      ctx.fillStyle = cols[(x / 32 + (y / 32) * 2) % cols.length];
      ctx.fillRect(x, y, 32, 32);
    }
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 92, 316);
  return c;
}

function drawMsYouFasciaCanvas() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f2ede2';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#1fb2b8';
  ctx.fillRect(22, 20, 88, 88);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 28px ${JP_SANS}`;
  ctx.fillText('ms.', 66, 52);
  ctx.fillText('you', 66, 84);
  ctx.fillStyle = '#3b322b';
  ctx.textAlign = 'left';
  ctx.font = `900 60px ${JP_SANS}`;
  ctx.fillText('ms.you cafe', 132, 58, 355);
  ctx.fillStyle = '#6c5c50';
  ctx.font = `700 22px ${JP_SANS}`;
  ctx.fillText('大町バス停前', 136, 102);
  return c;
}

function drawToriyasanFasciaCanvas() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#b93f22';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#2c1e16';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 120);
  ctx.fillStyle = '#f8e6b4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 26px ${JP_SERIF}`;
  ctx.fillText('備長炭焼', 256, 32);
  ctx.font = `900 62px ${JP_SERIF}`;
  ctx.fillText('鶏屋 やきとり', 256, 82, 460);
  return c;
}

// ---------------------------------------------------------------------------
// Geometry Bucket Builder (merges into <= 5 draw calls per district subgroup!)
// ---------------------------------------------------------------------------
class SubgroupBatchBuilder {
  constructor(name, signAtlas) {
    this.name = name;
    this.signAtlas = signAtlas;
    this.opaque = [];
    this.metal = [];
    this.glass = [];
    this.glow = [];
    this.sign = [];
    this.stack = [new THREE.Matrix4()];
    this._tmpMat = new THREE.Matrix4();
    this._tmpPos = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpEuler = new THREE.Euler();
    this._tmpScale = new THREE.Vector3(1, 1, 1);
    this._tmpColor = new THREE.Color();
  }

  currentMatrix() {
    return this.stack[this.stack.length - 1];
  }

  push(x = 0, y = 0, z = 0, rotY = 0, rotX = 0, rotZ = 0) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rotX, rotY, rotZ, 'YXZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(1, 1, 1);
    this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    const next = new THREE.Matrix4().multiplyMatrices(this.currentMatrix(), this._tmpMat);
    this.stack.push(next);
  }

  pop() {
    if (this.stack.length > 1) this.stack.pop();
  }

  _normalize(geom, colorHex = null, uvEntry = null) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    if (g !== geom) geom.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    const norm = g.attributes.normal;
    if (norm) {
      let needsFix = false;
      for (let i = 0; i < norm.count; i++) {
        const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
        if (!Number.isFinite(len) || len < 1e-5) {
          norm.setXYZ(i, 0, 1, 0);
          needsFix = true;
        }
      }
      if (needsFix) norm.needsUpdate = true;
    }
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (colorHex != null) {
      this._tmpColor.set(colorHex);
      const count = g.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = this._tmpColor.r;
        colors[i * 3 + 1] = this._tmpColor.g;
        colors[i * 3 + 2] = this._tmpColor.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    } else if (g.attributes.color) {
      g.deleteAttribute('color');
    }
    if (uvEntry) {
      remapUvToRect(g, uvEntry);
    }
    return g;
  }

  _pushTransformed(bucket, rawGeom, x, y, z, colorHex, rx = 0, ry = 0, rz = 0, uvEntry = null) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'YXZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(1, 1, 1);
    this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._tmpMat.premultiply(this.currentMatrix());
    rawGeom.applyMatrix4(this._tmpMat);
    bucket.push(this._normalize(rawGeom, colorHex, uvEntry));
  }

  box(w, h, d, x, y, z, color, bucketName = 'opaque', rx = 0, ry = 0, rz = 0) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, new THREE.BoxGeometry(w, h, d), x, y, z, color, rx, ry, rz);
  }

  cyl(
    rt,
    rb,
    h,
    segs,
    x,
    y,
    z,
    color,
    bucketName = 'opaque',
    rx = 0,
    ry = 0,
    rz = 0,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
  ) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(
      b,
      new THREE.CylinderGeometry(rt, rb, h, segs, 1, false, thetaStart, thetaLength),
      x,
      y,
      z,
      color,
      rx,
      ry,
      rz,
    );
  }

  sphere(r, ws, hs, x, y, z, color, bucketName = 'opaque', sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, ws, hs);
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, g, x, y, z, color);
  }

  /** Creates a single-sided UV-mapped sign quad using a CanvasAtlas entry. */
  signQuad(w, h, x, y, z, uvEntry, ry = 0, rx = 0, rz = 0) {
    if (!uvEntry) return;
    this._pushTransformed(this.sign, new THREE.PlaneGeometry(w, h), x, y, z, null, rx, ry, rz, uvEntry);
  }

  /** Creates a thin double-sided sign panel offset along the rotated face normal. */
  signDouble(w, h, x, y, z, uvEntry, ry = 0, halfThick = 0.025) {
    if (!uvEntry) return;
    const ox = Math.sin(ry) * halfThick;
    const oz = Math.cos(ry) * halfThick;
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(w, h),
      x + ox,
      y,
      z + oz,
      null,
      0,
      ry,
      0,
      uvEntry,
    );
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(w, h),
      x - ox,
      y,
      z - oz,
      null,
      0,
      ry + Math.PI,
      0,
      uvEntry,
    );
  }

  /** Pitched gable roof with eave overhang; ridge runs along X (hirairi) or Z (tsumairi). */
  gableRoof(w, d, ridgeH, yBase, x, z, color, overhang = 0.5, ridgeAlongX = true, gableColor = null) {
    const rw = w + overhang * 2;
    const rd = d + overhang * 2;
    const shape = new THREE.Shape();
    if (ridgeAlongX) {
      shape.moveTo(-rd * 0.5, 0);
      shape.lineTo(0, ridgeH);
      shape.lineTo(rd * 0.5, 0);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: rw, bevelEnabled: false });
      g.translate(0, 0, -rw * 0.5);
      g.rotateY(Math.PI * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, color);
      if (gableColor) {
        const gs = new THREE.Shape();
        const gh = ridgeH * (d / rd);
        gs.moveTo(-d * 0.5, 0);
        gs.lineTo(0, gh);
        gs.lineTo(d * 0.5, 0);
        gs.closePath();
        const gg = new THREE.ExtrudeGeometry(gs, { depth: w, bevelEnabled: false });
        gg.translate(0, 0, -w * 0.5);
        gg.rotateY(Math.PI * 0.5);
        this._pushTransformed(this.opaque, gg, x, yBase, z, gableColor);
      }
      this.box(rw + 0.14, 0.26, 0.32, x, yBase + ridgeH + 0.08, z, '#2c2f34');
    } else {
      shape.moveTo(-rw * 0.5, 0);
      shape.lineTo(0, ridgeH);
      shape.lineTo(rw * 0.5, 0);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: rd, bevelEnabled: false });
      g.translate(0, 0, -rd * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, color);
      if (gableColor) {
        const gs = new THREE.Shape();
        const gh = ridgeH * (w / rw);
        gs.moveTo(-w * 0.5, 0);
        gs.lineTo(0, gh);
        gs.lineTo(w * 0.5, 0);
        gs.closePath();
        const gg = new THREE.ExtrudeGeometry(gs, { depth: d, bevelEnabled: false });
        gg.translate(0, 0, -d * 0.5);
        this._pushTransformed(this.opaque, gg, x, yBase, z, gableColor);
      }
      this.box(0.32, 0.26, rd + 0.14, x, yBase + ridgeH + 0.08, z, '#2c2f34');
    }
  }

  /** Sloped lower kawara eave (下屋庇) projecting outward from +Z face of a building. */
  geyaEave(w, proj, drop, yTop, zWall, roofHex = '#3a3d42', fasciaHex = '#28201b', addRoundTiles = true) {
    const slopeLen = Math.hypot(proj, drop);
    const angle = Math.atan2(drop, proj);
    this.box(w, 0.16, slopeLen, 0, yTop - drop * 0.5, zWall + proj * 0.5, roofHex, 'opaque', angle);
    this.box(w, 0.22, 0.12, 0, yTop - drop - 0.04, zWall + proj + 0.02, fasciaHex);
    if (addRoundTiles) {
      const count = Math.max(4, Math.floor(w / 0.65));
      const step = w / count;
      for (let i = 0; i < count; i++) {
        const tx = -w * 0.5 + step * (i + 0.5);
        this.cyl(
          0.06,
          0.06,
          0.12,
          6,
          tx,
          yTop - drop + 0.03,
          zWall + proj + 0.04,
          '#54585e',
          'opaque',
          Math.PI * 0.5,
        );
      }
    }
  }

  /** Window grid helper on +Z face (caller pushes/rotates to face any cardinal direction). */
  windowRow(
    count,
    winW,
    winH,
    spanW,
    yCenter,
    zFace,
    frameCol = '#34363a',
    glassCol = '#3d5266',
    depth = 0.08,
  ) {
    const step = spanW / count;
    for (let i = 0; i < count; i++) {
      const wx = -spanW * 0.5 + step * (i + 0.5);
      this.box(winW + 0.14, winH + 0.14, depth, wx, yCenter, zFace, frameCol);
      this.box(winW, winH, depth + 0.02, wx, yCenter, zFace + 0.015, glassCol, 'glass');
    }
  }

  /** Non-blank side & rear facade detailing (windows, rear service door, downspouts, AC unit, vent). */
  addSideRearDetails(w, d, h, opts = {}) {
    const frameCol = opts.frameCol || '#3d3935';
    const glassCol = opts.glassCol || '#3a4c5c';
    const pipeCol = opts.pipeCol || '#707478';
    const doorCol = opts.doorCol || '#52565b';
    const upperY = h >= 8.2 ? 5.8 : Math.min(5.2, h - 1.8);
    const sideWins = Math.max(1, Math.min(4, Math.floor(d / 5.5)));
    const rearWins = Math.max(1, Math.min(4, Math.floor(w / 4.2)));

    // Rear (-Z) service door + hood + upper window row
    this.push(0, 0, -d * 0.5 - 0.04, Math.PI);
    this.box(1.18, 2.1, 0.1, -w * 0.22, 1.05, 0.04, doorCol, 'metal');
    this.box(1.42, 0.1, 0.45, -w * 0.22, 2.18, 0.22, '#62666b', 'metal');
    if (h >= 5.2) {
      this.windowRow(rearWins, 1.3, 1.15, Math.max(2.2, w - 2.6), upperY, 0.02, frameCol, glassCol);
    }
    this.box(0.86, 0.62, 0.34, w * 0.25, 0.42, 0.2, '#c8cac6', 'metal');
    this.pop();

    // West (-X) and East (+X) wall windows + downspouts + exhaust vent
    if (!opts.skipWest && h >= 5.2) {
      this.push(-w * 0.5 - 0.04, 0, 0, -Math.PI * 0.5);
      this.windowRow(sideWins, 1.25, 1.1, Math.max(2.2, d - 3.6), upperY, 0.02, frameCol, glassCol);
      this.cyl(0.055, 0.055, h - 0.3, 6, d * 0.5 - 0.45, h * 0.5, 0.08, pipeCol, 'metal');
      this.box(0.32, 0.32, 0.14, -d * 0.28, 3.0, 0.08, '#969a9e', 'metal');
      this.pop();
    }
    if (!opts.skipEast && h >= 5.2) {
      this.push(w * 0.5 + 0.04, 0, 0, Math.PI * 0.5);
      this.windowRow(sideWins, 1.25, 1.1, Math.max(2.2, d - 3.6), upperY, 0.02, frameCol, glassCol);
      this.cyl(0.055, 0.055, h - 0.3, 6, -d * 0.5 + 0.45, h * 0.5, 0.08, pipeCol, 'metal');
      this.box(0.32, 0.32, 0.14, d * 0.28, 3.0, 0.08, '#969a9e', 'metal');
      this.pop();
    }
  }

  finalize(materials) {
    const group = new THREE.Group();
    group.name = this.name;
    const shadowCasters = [];
    let drawCalls = 0;

    const addBucket = (arr, mat, cast = false, receive = true, tag = '') => {
      if (arr.length === 0 || !mat) return;
      const merged = mergeGeometries(arr, false);
      for (const g of arr) g.dispose();
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${this.name}_${tag}`;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (cast) shadowCasters.push(mesh);
      group.add(mesh);
      drawCalls++;
    };

    // Only compact opaque hero massing casts shadows; metal/glass/glow/sign never cast.
    addBucket(this.opaque, materials.opaque, true, true, 'opaque');
    addBucket(this.metal, materials.metal, false, true, 'metal');
    addBucket(this.glass, materials.glass, false, false, 'glass');
    addBucket(this.glow, materials.glow, false, false, 'glow');
    addBucket(this.sign, materials.sign, false, false, 'sign');

    return { group, shadowCasters, drawCalls };
  }
}

// ---------------------------------------------------------------------------
// Main Exported Class (Corridor 08: 大町・日光例幣使街道)
// ---------------------------------------------------------------------------
export class ReiheishiCorridorHeroes {
  constructor(scene, terrain, cityManager, meta = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'ReiheishiCorridorHeroes';
    this.scene?.add?.(this.group);

    this.totalDrawCalls = 0;
    this._cullEntries = [];

    // Register owned heroes (keep footprint colliders) and absorbed/dup IDs (drop colliders)
    this.cityManager?.registerCustomHeroIds?.(OOMACHI_OWNED_HERO_IDS, {
      keepFootprintCollider: true,
    });
    this.cityManager?.registerCustomHeroIds?.(OOMACHI_SUPPRESS_IDS, {
      keepFootprintCollider: false,
    });

    // Shared CanvasAtlas for all Oomachi signage, awnings, plaques, poles
    this.signAtlas = new CanvasAtlas(2048, 4, true);
    this.signs = this._registerAllSigns();

    const signMat = this.signAtlas.build({
      roughness: 0.52,
      metalness: 0.04,
      emissive: 0xffffff,
      useEmissiveMap: true,
      emissiveIntensity: 0.06,
      side: THREE.FrontSide,
    });

    this.materials = {
      opaque: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.8,
        metalness: 0.04,
        side: THREE.FrontSide,
      }),
      metal: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.3,
        metalness: 0.72,
        side: THREE.FrontSide,
      }),
      glass: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.09,
        metalness: 0.38,
        emissive: 0x1e2c3a,
        emissiveIntensity: 0.05,
        side: THREE.FrontSide,
      }),
      glow: new THREE.MeshStandardMaterial({
        vertexColors: true,
        emissive: 0xfff0cc,
        emissiveIntensity: 0.25,
        roughness: 0.4,
        side: THREE.FrontSide,
      }),
      sign: signMat,
    };

    // Build 2 tight Oomachi district subgroups (total 10 draw calls < 25 budget!)
    this.oomachiEastGroup = this._buildOomachiEast();
    this.oomachiWestGroup = this._buildOomachiWest();
  }

  _groundY(x, z) {
    if (this.terrain) {
      if (typeof this.terrain.getHeightAt === 'function') return this.terrain.getHeightAt(x, z);
      if (typeof this.terrain.getElevation === 'function') return this.terrain.getElevation(x, z);
    }
    return 0;
  }

  _registerAllSigns() {
    const a = this.signAtlas;
    return {
      // 東大町（どんぐり〜萩野石材店）
      donguriSign: a.add(drawDonguriSignCanvas(), '#1e5aa8'),
      donguriFascia: a.add(
        drawSignCanvas('#3f3d3b', '#f7f2e8', 'Café どんぐり', 'とちのみ会', { w: 384, h: 96, serif: true }),
        '#3f3d3b',
      ),
      donguriOpen: a.add(
        drawSignCanvas('#f6f4ee', '#2b2926', 'OPEN', 'Café どんぐり', { w: 160, h: 200, border: '#d9482e' }),
        '#f6f4ee',
      ),
      cherryAwning: a.add(drawStripedAwningCanvas('#1a6e4c', '#0e4830', 10), '#1a6e4c'),
      cherryBlade: a.add(
        drawVerticalSignCanvas('#f3efe4', '#8e3824', ['チェリー', 'ケーキの店'], {
          w: 128,
          h: 448,
          border: '#1a6e4c',
          bottomBand: '#1a6e4c',
          bottomText: '24-1804',
          bottomFg: '#ffffff',
        }),
        '#f3efe4',
      ),
      libGuideArch: a.add(
        drawSignCanvas('#e8eff6', '#1f5c9e', '図書館入口 →', '佐野市立図書館', {
          w: 384,
          h: 96,
          border: '#1f5c9e',
        }),
        '#e8eff6',
      ),
      okuraPylon: a.add(
        drawVerticalSignCanvas('#dfd8cc', '#b35a2b', ['シティホテルオークラ'], {
          w: 112,
          h: 420,
          border: '#b35a2b',
          bottomBand: '#b35a2b',
          bottomText: '→',
          bottomFg: '#ffffff',
        }),
        '#dfd8cc',
      ),
      librarySign: a.add(
        drawSignCanvas('#c9a28d', '#35281f', '佐野市立図書館', 'SANO CITY LIBRARY', { w: 448, h: 112 }),
        '#c9a28d',
      ),
      wakanaClock: a.add(drawWakanaClockSignCanvas(), '#8b4e7d'),
      wakanaMosaic: a.add(drawWakanaMosaicCanvas(), '#e04f5f'),
      wakanaPark: a.add(
        drawSignCanvas('#f4f6f2', '#1d6b43', '若菜 P', '駐車場', { w: 192, h: 192, border: '#1d6b43' }),
        '#f4f6f2',
      ),
      haginoSign: a.add(
        drawVerticalSignCanvas('#eceae4', '#2a2826', ['萩野石材店'], {
          w: 112,
          h: 384,
          serif: true,
          border: '#5e5c58',
        }),
        '#eceae4',
      ),

      // 西大町（育成館〜大橋東詰・アカサカ釣具）
      ikuseikanSign: a.add(
        drawSignCanvas('#eef0f2', '#5b372c', '育成館幼稚園', '妙音寺学園・認定こども園', { w: 384, h: 96 }),
        '#eef0f2',
      ),
      myoonjiSteleL: a.add(
        drawVerticalSignCanvas('#b8bab4', '#2c2e2a', ['南無妙法蓮華経'], { w: 96, h: 384, serif: true }),
        '#b8bab4',
      ),
      myoonjiSteleR: a.add(
        drawVerticalSignCanvas('#b8bab4', '#2c2e2a', ['天満山'], { w: 96, h: 320, serif: true }),
        '#b8bab4',
      ),
      hinomasaPylon: a.add(
        drawVerticalSignCanvas('#f4f3ee', '#24201c', ['松乃梅', '日野政酒店'], {
          w: 128,
          h: 420,
          serif: true,
          border: '#4e3c2f',
        }),
        '#f4f3ee',
      ),
      msYouFascia: a.add(drawMsYouFasciaCanvas(), '#f2ede2'),
      tsumugiPlaque: a.add(
        drawSignCanvas('#2d2824', '#f2e8d4', '紬 tsumugi', null, {
          w: 224,
          h: 64,
          border: '#a88c5c',
          serif: true,
        }),
        '#2d2824',
      ),
      arayaPylon: a.add(
        drawVerticalSignCanvas('#593b78', '#ffffff', ['手打蕎麦', 'あらや P→'], {
          w: 128,
          h: 420,
          bottomBand: '#efe7f5',
          bottomText: '火曜定休',
          bottomFg: '#42285c',
        }),
        '#593b78',
      ),
      oomachiBus: a.add(
        drawVerticalSignCanvas('#1c5d99', '#ffffff', ['大町バス停'], { w: 96, h: 256 }),
        '#1c5d99',
      ),
      yajimaBlade: a.add(
        drawVerticalSignCanvas('#1e5c42', '#ffffff', ['くすり', '矢島薬品'], {
          w: 128,
          h: 420,
          border: '#d8e8de',
        }),
        '#1e5c42',
      ),
      yajimaPlaque: a.add(
        drawSignCanvas('#2d241e', '#e8d8b0', '矢島薬品', null, {
          w: 320,
          h: 88,
          serif: true,
          border: '#b09254',
        }),
        '#2d241e',
      ),
      yajimaPark: a.add(
        drawSignCanvas('#f2f4f0', '#1e5c42', 'P 矢島薬品', '← 駐車場', { w: 256, h: 128, border: '#1e5c42' }),
        '#f2f4f0',
      ),
      silverFascia: a.add(
        drawSignCanvas('#f4f2ee', '#5b3628', 'シルバー理容室', 'FASHION HAIR SALON かつら', {
          w: 448,
          h: 108,
          border: '#a63e2e',
        }),
        '#f4f2ee',
      ),
      silverMarquee: a.add(
        drawSignCanvas('#f5df66', '#221e1a', 'シルバー理容室', 'TEL 0283-22-3875', {
          w: 384,
          h: 96,
          border: '#b83c26',
        }),
        '#f5df66',
      ),
      silverBlade: a.add(
        drawVerticalSignCanvas('#1f5d9c', '#ffffff', ['男性かつら', 'スキンブリー'], { w: 112, h: 384 }),
        '#1f5d9c',
      ),
      kanekoBlade: a.add(
        drawVerticalSignCanvas('#1c4678', '#f2cf58', ['金子折箱店'], {
          w: 112,
          h: 384,
          border: '#f2cf58',
          serif: true,
        }),
        '#1c4678',
      ),
      kanekoYuinou: a.add(
        drawVerticalSignCanvas('#5a3d2b', '#f6f0e4', ['結納'], { w: 96, h: 240, serif: true }),
        '#5a3d2b',
      ),
      kikuyaSign: a.add(
        drawSignCanvas('#f4f1ea', '#2a2824', '喜久屋', '上棟品', {
          w: 224,
          h: 128,
          serif: true,
          border: '#5e564e',
        }),
        '#f4f1ea',
      ),
      tochigiSign: a.add(
        drawVerticalSignCanvas('#2462a8', '#ffffff', ['栃木情報センター'], { w: 112, h: 448 }),
        '#2462a8',
      ),
      michinokuSign: a.add(
        drawVerticalSignCanvas('#6c7178', '#f4f6f8', ['みちのく研修センター'], { w: 112, h: 420 }),
        '#6c7178',
      ),
      araiyaBill: a.add(
        drawVerticalSignCanvas('#1c1816', '#f7f2e4', ['味噌まんじゅう', '↑直進300M左 新井屋'], {
          w: 128,
          h: 448,
          border: '#c8a24a',
          serif: true,
        }),
        '#1c1816',
      ),
      toriyasanFascia: a.add(drawToriyasanFasciaCanvas(), '#b93f22'),
      toriyasanPylon: a.add(
        drawVerticalSignCanvas('#f5d028', '#b9261e', ['やきとり', '80円 ←P'], {
          w: 128,
          h: 400,
          border: '#1c1c1c',
        }),
        '#f5d028',
      ),
      akasakaFascia: a.add(
        drawSignCanvas('#1f6c53', '#f7f4eb', 'アカサカ釣具', 'FISHING TACKLE AKASAKA', { w: 512, h: 112 }),
        '#1f6c53',
      ),
      akasakaEastSign: a.add(
        drawSignCanvas('#1c3c6e', '#ffffff', 'FISHING TACKLE', 'AKASAKA', {
          w: 256,
          h: 224,
          border: '#8ec2e8',
        }),
        '#1c3c6e',
      ),
      daiwaPole: a.add(
        drawVerticalSignCanvas('#f2c822', '#1c1c1c', ['DAIWA', 'ダイワ釣用品'], { w: 108, h: 360 }),
        '#f2c822',
      ),
      shimanoPole: a.add(
        drawVerticalSignCanvas('#1b5fb8', '#ffffff', ['SHIMANO'], { w: 96, h: 320, border: '#ffffff' }),
        '#1b5fb8',
      ),
    };
  }

  _registerSubgroup(result, minX, maxX, minZ, maxZ) {
    this.group.add(result.group);
    this.totalDrawCalls += result.drawCalls;
    this._cullEntries.push({
      subgroup: result.group,
      shadowCasters: result.shadowCasters,
      minX,
      maxX,
      minZ,
      maxZ,
      cullDist: CULL_DIST,
      shadowDist: SHADOW_DIST,
      shadowsOn: true,
    });
    return result.group;
  }

  // -------------------------------------------------------------------------
  // Subgroup 1: 東大町（どんぐり 〜 日本興亜ビル 〜 佐野市立図書館 〜 萩野石材店）
  // -------------------------------------------------------------------------
  _buildOomachiEast() {
    const b = new SubgroupBatchBuilder('OomachiEastHeroes', this.signAtlas);
    const s = this.signs;

    // 1. id=58 Café どんぐり（社会福祉法人 とちのみ会・北棟, t051201.jpg / t051202.jpg）
    {
      const sp = SPEC_BY_ID.get(58);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      // Pale dusty-pink 2F main café block facing NORTH (-Z)
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#d7c3be');
      // Taller pink vertical stair tower on WEST corner (local +X under yaw≈PI) abutting carport 3028
      b.box(
        3.8,
        sp.h + 1.4 - SKIRT,
        5.2,
        sp.w * 0.5 - 1.9,
        (sp.h + 1.4 + SKIRT) * 0.5,
        sp.d * 0.5 - 2.6,
        '#ceb7b1',
      );
      b.box(3.9, 0.25, 5.3, sp.w * 0.5 - 1.9, sp.h + 1.48, sp.d * 0.5 - 2.6, '#8f8480');
      // Dark charcoal fascia reading Café どんぐり above 1F glazing
      b.box(sp.w - 3.6, 1.05, 0.24, -1.7, 3.62, sp.d * 0.5 + 0.08, '#3f3d3b');
      b.signQuad(6.8, 0.92, -1.7, 3.62, sp.d * 0.5 + 0.22, s.donguriFascia);
      b.windowRow(3, 2.4, 1.65, 9.2, 5.55, sp.d * 0.5 + 0.06, '#3e3838', '#3c4d5b');
      b.box(9.2, 2.85, 0.16, -1.7, 1.42, sp.d * 0.5 + 0.06, '#2f3d48', 'glass');
      // Rear south institutional cream/grey wing (とちのみ会)
      b.box(sp.w + 1.8, 7.0 - SKIRT, 20.5, 0.6, (7.0 + SKIRT) * 0.5, -sp.d * 0.5 - 10.6, '#e2dfd7');
      b.windowRow(4, 2.1, 1.35, sp.w - 1.5, 5.1, -sp.d * 0.5 - 20.9, '#4c4e50', '#3d5060');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#4a4340' });
      b.pop();
    }

    // 2. id=3028 Café どんぐり 車庫棟（東開き車庫＋西白壁＋どんぐり看板, t051201.jpg / t051202.jpg）
    {
      const sp = SPEC_BY_ID.get(3028);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      // Flat pinkish-taupe aluminum parapet roof slab
      b.box(sp.w, 0.72, sp.d, 0, sp.h - 0.36, 0, '#c8beb8');
      b.box(sp.w + 0.16, 0.22, sp.d + 0.16, 0, sp.h + 0.08, 0, '#a69c96');
      // SOLID white wall on WEST (local +X under yaw≈PI)
      b.box(
        0.38,
        sp.h - 0.4 - SKIRT,
        sp.d - 0.2,
        sp.w * 0.5 - 0.19,
        (sp.h - 0.4 + SKIRT) * 0.5,
        0,
        '#eeece6',
      );
      // OPEN garage bay on EAST (local -X) supported by slender columns
      for (const pz of [-sp.d * 0.5 + 0.5, -2.0, 2.4, sp.d * 0.5 - 0.5]) {
        b.box(0.28, sp.h - 0.4, 0.28, -sp.w * 0.5 + 0.28, (sp.h - 0.4) * 0.5, pz, '#8a827d', 'metal');
      }
      // Subtle rear wall bracing so north-west angle reads enclosed
      b.box(
        sp.w - 0.4,
        sp.h - 0.4 - SKIRT,
        0.32,
        0,
        (sp.h - 0.4 + SKIRT) * 0.5,
        -sp.d * 0.5 + 0.2,
        '#e2dfd8',
      );
      // Red-blue-yellow どんぐり / 社会福祉法人 とちのみ会 pole sign at NW corner (local +X, +Z)
      b.cyl(0.09, 0.11, 5.2, 8, sp.w * 0.5 - 0.15, 2.6, sp.d * 0.5 - 0.15, '#7c8084', 'metal');
      b.box(1.9, 2.15, 0.24, sp.w * 0.5 - 0.15, 4.45, sp.d * 0.5 - 0.15, '#1e5aa8');
      b.signDouble(1.86, 2.1, sp.w * 0.5 - 0.15, 4.45, sp.d * 0.5 - 0.15, s.donguriSign, 0, 0.14);
      // Small white OPEN easel sign at base
      b.box(0.62, 0.85, 0.14, sp.w * 0.5 - 0.4, 0.45, sp.d * 0.5 + 0.55, '#f6f4ee');
      b.signDouble(0.58, 0.78, sp.w * 0.5 - 0.4, 0.48, sp.d * 0.5 + 0.55, s.donguriOpen, 0, 0.09);
      b.pop();
    }

    // 3. id=219 大町南側 2F木造バルコニー店舗（どんぐり西隣, repurposed & clamped from 2470）
    {
      const sp = SPEC_BY_ID.get(219);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#5a4a3f');
      b.gableRoof(sp.w, sp.d, 2.2, sp.h, 0, 0, '#3e4246', 0.52, true, '#4e3f35');
      // 1F pale-grey/white concrete piers + blue-grey fascia band
      for (const px of [-sp.w * 0.5 + 0.45, -2.0, 2.0, sp.w * 0.5 - 0.45]) {
        b.box(0.68, 3.2, 0.36, px, 1.6, sp.d * 0.5 + 0.12, '#dad9d2');
      }
      b.box(sp.w + 0.2, 0.55, 0.38, 0, 3.35, sp.d * 0.5 + 0.14, '#6b7c8a');
      b.box(sp.w - 1.6, 2.8, 0.14, 0, 1.4, sp.d * 0.5 + 0.05, '#2f3a42', 'glass');
      // 2F dark slatted timber balcony rail + sliding windows
      b.box(sp.w - 1.2, 0.2, 0.95, 0, 3.85, sp.d * 0.5 + 0.45, '#46382f');
      for (let bx = -sp.w * 0.5 + 1.0; bx <= sp.w * 0.5 - 1.0; bx += 0.48) {
        b.box(0.08, 1.05, 0.08, bx, 4.45, sp.d * 0.5 + 0.88, '#382c24');
      }
      b.windowRow(3, 2.5, 1.65, sp.w - 2.4, 5.45, sp.d * 0.5 + 0.06, '#382c24', '#3b4c58');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#382c24' });
      b.pop();
    }

    // 4. id=2273 ケーキの店 チェリー (t051202.jpg)
    {
      const sp = SPEC_BY_ID.get(2273);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#8b4436');
      b.box(sp.w - 1.1, 2.85, 0.18, 0, 5.35, sp.d * 0.5 + 0.04, '#f0ece4');
      // 3 tall pointed-arch brown louvered windows
      for (const wx of [-2.1, 0, 2.1]) {
        b.box(1.32, 1.85, 0.24, wx, 5.2, sp.d * 0.5 + 0.08, '#5a3a28');
        b.cyl(
          0.66,
          0.66,
          0.24,
          10,
          wx,
          6.1,
          sp.d * 0.5 + 0.08,
          '#5a3a28',
          'opaque',
          Math.PI * 0.5,
          0,
          0,
          0,
          Math.PI,
        );
        b.box(1.06, 1.65, 0.28, wx, 5.15, sp.d * 0.5 + 0.09, '#3e2c22');
      }
      // Curved striped green canvas awning
      b.signQuad(sp.w - 0.6, 1.35, 0, 3.05, sp.d * 0.5 + 0.72, s.cherryAwning, 0, -0.55);
      // West-edge vertical cream blade sign (verified t051202.jpg)
      b.box(0.16, 3.6, 1.02, -sp.w * 0.5 - 0.62, 5.15, sp.d * 0.5 + 0.25, '#1a6e4c');
      b.signDouble(1.0, 3.5, -sp.w * 0.5 - 0.62, 5.15, sp.d * 0.5 + 0.25, s.cherryBlade, 0, 0.1);
      // Dark-framed 1F pastry shopfront
      b.box(sp.w - 1.4, 2.55, 0.16, 0, 1.3, sp.d * 0.5 + 0.06, '#2d3942', 'glass');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#5a3a28' });
      b.pop();
    }

    // 5. id=232 日本興亜佐野ビル / 損保ジャパン佐野ビル (t051203.jpg / t051206.jpg)
    {
      const sp = SPEC_BY_ID.get(232);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#7d3c36');
      b.box(sp.w + 0.3, 0.48, sp.d + 0.3, 0, sp.h + 0.16, 0, '#5f5b58');
      for (const wy of [6.4, 9.8, 13.2, 16.6]) {
        // South & North window bands
        b.box(sp.w - 1.6, 1.62, 0.25, 0, wy, sp.d * 0.5 + 0.04, '#2d3a46', 'glass');
        b.box(sp.w - 1.6, 1.62, 0.25, 0, wy, -sp.d * 0.5 - 0.04, '#2d3a46', 'glass');
        b.box(sp.w - 1.3, 0.22, 0.38, 0, wy - 0.88, sp.d * 0.5 + 0.08, '#9a9490');
        // East & West: recessed window band ONLY in center bay + tiny square stairwell windows (t051203.jpg)
        b.box(0.26, 1.62, 8.2, sp.w * 0.5 + 0.04, wy, 0, '#2d3a46', 'glass');
        b.box(0.26, 1.62, 8.2, -sp.w * 0.5 - 0.04, wy, 0, '#2d3a46', 'glass');
        b.box(0.24, 0.9, 0.9, sp.w * 0.5 + 0.05, wy, sp.d * 0.5 - 2.6, '#2d3a46', 'glass');
        b.box(0.24, 0.9, 0.9, -sp.w * 0.5 - 0.05, wy, sp.d * 0.5 - 2.6, '#2d3a46', 'glass');
      }
      // 1F entrance canopy & glass lobby
      b.box(sp.w - 3.0, 3.2, 0.18, 0, 1.6, sp.d * 0.5 + 0.05, '#2b3946', 'glass');
      b.box(6.4, 0.35, 1.65, 0, 3.45, sp.d * 0.5 + 0.8, '#5f5b58');
      // Tall white vertical backlit blade sign on SE corner (t051203.jpg)
      b.box(0.45, 7.2, 1.35, 5.2, 13.8, 10.6, '#f2f3f5');
      b.box(0.48, 7.0, 1.2, 5.2, 13.8, 10.6, '#fff8e8', 'glow');
      // Rooftop mechanical unit + safety rails
      b.box(6.2, 2.5, 5.4, 0, sp.h + 1.25, -2.5, '#686462');
      b.box(sp.w - 0.5, 0.08, 0.08, 0, sp.h + 1.0, sp.d * 0.5 - 0.25, '#c0c4c8', 'metal');
      b.pop();

      // Overhead blue-white 図書館入口 → L-arch pole sign on SE sidewalk corner
      const ay = this._groundY(-567.8, 281.5);
      b.push(-567.8, ay, 281.5, -0.0557);
      b.cyl(0.11, 0.13, 5.4, 8, 0, 2.7, 0, '#6a7078', 'metal');
      b.box(3.4, 0.18, 0.18, 1.7, 5.1, 0, '#6a7078', 'metal');
      b.signDouble(3.1, 0.78, 1.8, 5.1, 0, s.libGuideArch, 0, 0.11);
      b.pop();

      // Vertical brown-orange シティホテルオークラ → pylon sign
      const py = this._groundY(-569.2, 279.8);
      b.push(-569.2, py, 279.8, -0.0557);
      b.cyl(0.09, 0.11, 5.6, 8, 0, 2.8, 0, '#78726c', 'metal');
      b.box(0.95, 3.6, 0.22, 0, 4.1, 0, '#dfd8cc');
      b.signDouble(0.92, 3.5, 0, 4.1, 0, s.okuraPylon, 0, 0.13);
      b.pop();
    }

    // 6. id=5 佐野市立図書館（佐野館, t051204.jpg）
    {
      const sp = SPEC_BY_ID.get(5);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#c9a28d');
      b.box(sp.w + 0.35, 0.42, sp.d + 0.35, 0, sp.h + 0.16, 0, '#8c8682');
      // Stepped west reading wing
      b.box(14.5, 12.2 - SKIRT, 18.0, -sp.w * 0.5 + 7.2, (12.2 + SKIRT) * 0.5, -5.0, '#c9a28d');
      // Deeply recessed square 2F windows along south facade
      b.windowRow(7, 2.6, 2.2, 34.0, 6.8, sp.d * 0.5 + 0.08, '#5c4b42', '#2f3d48', 0.28);
      // Signature row of slanted triangular slit windows along east wall!
      for (let i = -5; i <= 5; i++) {
        b.box(0.24, 2.35, 0.95, sp.w * 0.5 + 0.06, 6.8, i * 2.8, '#2d3740', 'glass', 0.28, 0, 0);
      }
      // Entrance portico & sign
      b.box(12.0, 4.2, 4.5, -6.0, 2.1, sp.d * 0.5 + 2.2, '#c09882');
      b.signQuad(6.4, 1.15, -6.0, 3.65, sp.d * 0.5 + 4.52, s.librarySign);
      // Teal-green bicycle shelter tucked cleanly clear of canopy id=337 (-583.91, 230.79)
      b.box(20.0, 0.26, 3.6, -9.0, 2.55, sp.d * 0.5 + 5.8, '#2d8b7d', 'metal');
      for (let px = -17; px <= -1; px += 4.0) {
        b.cyl(0.08, 0.08, 2.6, 6, px, 1.3, sp.d * 0.5 + 5.8, '#2b6c62', 'metal');
      }
      // Recessed-panel grey concrete block perimeter wall + SE globe post lamp + evergreen tree
      b.box(sp.w + 2.0, 1.35, 0.42, 0, 0.68, sp.d * 0.5 + 9.2, '#8b8d8a');
      for (let rx = -sp.w * 0.45; rx <= sp.w * 0.45; rx += 4.2) {
        b.box(0.32, 1.48, 0.52, rx, 0.72, sp.d * 0.5 + 9.2, '#787a77');
      }
      b.cyl(0.08, 0.09, 2.2, 8, sp.w * 0.44, 1.1, sp.d * 0.5 + 9.6, '#505458', 'metal');
      b.sphere(0.32, 10, 8, sp.w * 0.44, 2.38, sp.d * 0.5 + 9.6, '#dce0e4', 'glow');
      // Tall dense evergreen tree at SE corner
      b.cyl(0.28, 0.36, 4.2, 8, sp.w * 0.5 + 1.8, 2.1, sp.d * 0.5 - 1.2, '#4d3a2c');
      b.sphere(2.8, 10, 8, sp.w * 0.5 + 1.8, 5.8, sp.d * 0.5 - 1.2, '#2d4e2a', 'opaque', 1.0, 1.25, 1.0);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { skipEast: true, frameCol: '#5c4b42' });
      b.pop();
    }

    // 7. id=311 大町南側 古民家・白漆喰倉庫 (t051203.jpg)
    {
      const sp = SPEC_BY_ID.get(311);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#e5e0d4');
      b.gableRoof(sp.w, sp.d, 2.35, sp.h, 0, 0, '#41454a', 0.65, true, '#dad4c6');
      // Corrugated galvanized-iron east gable side wall (local -X under yaw≈PI)
      b.box(0.18, sp.h, sp.d - 0.8, -sp.w * 0.5 - 0.06, sp.h * 0.5, 0, '#8d8c88', 'metal');
      b.box(0.2, 0.9, sp.d - 2.0, -sp.w * 0.5 - 0.08, 1.6, 0, '#8b5c42', 'metal');
      // Lower tiled 下屋 eave + dark wood lattice sliding storefront
      b.geyaEave(sp.w + 0.4, 1.15, 0.65, 3.85, sp.d * 0.5, '#3e4246', '#28221e', true);
      b.windowRow(4, 2.2, 2.45, sp.w - 3.2, 1.28, sp.d * 0.5 + 0.06, '#382c24', '#2e3840');
      b.windowRow(3, 1.85, 1.3, sp.w - 5.2, 5.15, sp.d * 0.5 + 0.06, '#3a3028', '#3c4c58');
      // Low concrete block wall & trimmed hedge at east driveway
      b.box(3.8, 1.15, 0.34, -sp.w * 0.5 - 1.9, 0.58, sp.d * 0.5 - 0.6, '#90928f');
      b.sphere(0.65, 8, 6, -sp.w * 0.5 - 1.2, 0.72, sp.d * 0.5 + 0.1, '#365830', 'opaque', 1.6, 0.75, 0.85);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { skipEast: true, frameCol: '#382c24' });
      b.pop();
    }

    // 8. id=1742 大町北側 2F石貼住宅 (t051206.jpg / t051210.jpg)
    {
      const sp = SPEC_BY_ID.get(1742);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#dcd4c4');
      b.box(sp.w + 0.18, 0.32, sp.d + 0.18, 0, sp.h + 0.12, 0, '#a69f92');
      // Recessed 2F balcony opening with white metal rail
      b.box(sp.w - 1.4, 2.2, 0.25, 0, 5.15, sp.d * 0.5 + 0.04, '#364450', 'glass');
      b.box(sp.w - 1.1, 0.95, 0.08, 0, 4.45, sp.d * 0.5 + 0.42, '#f0f2f4', 'metal');
      b.windowRow(2, 1.8, 1.6, sp.w - 1.8, 1.75, sp.d * 0.5 + 0.06, '#484440', '#384856');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#484440' });
      b.pop();
    }

    // 9. id=1391 若菜美容室 (t051205.jpg / t051206.jpg / t051210.jpg)
    {
      const sp = SPEC_BY_ID.get(1391);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#4a3b30');
      b.gableRoof(sp.w, sp.d, 2.15, sp.h, 0, 0, '#3e4246', 0.55, true, '#3e3228');
      b.geyaEave(sp.w + 0.4, 1.15, 0.65, 3.8, sp.d * 0.5, '#3e4246', '#28201b', true);
      b.box(sp.w - 1.2, 2.6, 0.14, 0, 1.35, sp.d * 0.5 + 0.06, '#384854', 'glass');
      b.windowRow(2, 2.0, 1.35, sp.w - 1.6, 5.25, sp.d * 0.5 + 0.06, '#2d241e', '#3c4d5b');
      // Colorful mosaic-checkered vertical salon sign box
      b.box(0.45, 2.15, 0.45, sp.w * 0.5 - 0.35, 1.1, sp.d * 0.5 + 1.15, '#d4d4d0');
      b.signQuad(0.46, 2.1, sp.w * 0.5 - 0.35, 1.1, sp.d * 0.5 + 1.39, s.wakanaMosaic);
      // Purple-pink hanging square clock sign 若菜美容室
      b.box(1.15, 1.15, 0.24, -sp.w * 0.5 + 0.9, 4.15, sp.d * 0.5 + 0.9, '#8b4e7d');
      b.signDouble(1.12, 1.12, -sp.w * 0.5 + 0.9, 4.15, sp.d * 0.5 + 0.9, s.wakanaClock, 0, 0.14);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#2d241e' });
      b.pop();
    }

    // 10. id=2909 若菜美容室 西隣・白漆喰2F町家 (t051205.jpg / t051210.jpg — NOT 日野政酒店!)
    {
      const sp = SPEC_BY_ID.get(2909);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      // Dark horizontal wood clapboard lower half + white plaster upper band
      b.box(sp.w, 3.8 - SKIRT, sp.d, 0, (3.8 + SKIRT) * 0.5, 0, '#4d3b2f');
      b.box(sp.w, sp.h - 3.8, sp.d, 0, 3.8 + (sp.h - 3.8) * 0.5, 0, '#ebe7de');
      b.gableRoof(sp.w, sp.d, 2.2, sp.h, 0, 0, '#3e4246', 0.5, true, '#ebe7de');
      b.windowRow(2, 1.85, 1.35, sp.w - 1.6, 5.4, sp.d * 0.5 + 0.06, '#38302a', '#3b4b58');
      b.box(sp.w - 1.4, 2.45, 0.14, 0, 1.25, sp.d * 0.5 + 0.05, '#34424e', 'glass');
      // White-green 若菜 P parking sign at SW corner overlooking gravel lot
      b.cyl(0.05, 0.06, 2.2, 6, -sp.w * 0.5 - 0.55, 1.1, sp.d * 0.5 + 0.8, '#8a8e92', 'metal');
      b.signDouble(0.88, 0.88, -sp.w * 0.5 - 0.55, 2.1, sp.d * 0.5 + 0.8, s.wakanaPark, 0, 0.04);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#38302a' });
      b.pop();
    }

    // 11. id=1409 萩野石材店 (t051205.jpg)
    {
      const sp = SPEC_BY_ID.get(1409);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#5a4335');
      b.gableRoof(sp.w, sp.d, 2.2, sp.h, 0, 0, '#3e4246', 0.55, true, '#4e3a2d');
      b.geyaEave(sp.w + 0.3, 1.1, 0.62, 3.65, sp.d * 0.5, '#3e4246', '#28201b', true);
      // Metal roller shutter storefront
      b.box(sp.w - 1.6, 2.75, 0.14, 0, 1.38, sp.d * 0.5 + 0.06, '#84888c', 'metal');
      b.windowRow(2, 2.0, 1.3, sp.w - 2.2, 5.2, sp.d * 0.5 + 0.06, '#342c26', '#3d4c58');
      // Vertical white/grey signboard 萩野石材店
      b.box(0.2, 3.2, 0.88, sp.w * 0.5 - 0.3, 5.1, sp.d * 0.5 + 0.55, '#eceae4');
      b.signDouble(0.84, 3.1, sp.w * 0.5 - 0.3, 5.1, sp.d * 0.5 + 0.55, s.haginoSign, 0, 0.12);
      // Corrugated silver 1F side fence + stone lantern display out front
      b.box(0.14, 2.0, sp.d * 0.6, sp.w * 0.5 + 0.4, 1.0, sp.d * 0.2, '#a4a8ac', 'metal');
      b.cyl(0.22, 0.3, 0.4, 6, -2.2, 0.2, sp.d * 0.5 + 1.1, '#a6a8a2');
      b.cyl(0.11, 0.13, 0.95, 6, -2.2, 0.85, sp.d * 0.5 + 1.1, '#b6b8b2');
      b.box(0.42, 0.34, 0.42, -2.2, 1.48, sp.d * 0.5 + 1.1, '#a2a49e');
      b.cyl(0.08, 0.38, 0.28, 6, -2.2, 1.78, sp.d * 0.5 + 1.1, '#90928c');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#342c26' });
      b.pop();
    }

    return this._registerSubgroup(b.finalize(this.materials), -625, -515, 175, 355);
  }

  // -------------------------------------------------------------------------
  // Subgroup 2: 西大町（育成館幼稚園 〜 妙音寺 〜 日野政酒店 〜 大橋東詰・アカサカ釣具）
  // -------------------------------------------------------------------------
  _buildOomachiWest() {
    const b = new SubgroupBatchBuilder('OomachiWestHeroes', this.signAtlas);
    const s = this.signs;

    // 1. id=89 (+ absorbs 3865) 妙音寺学園 育成館幼稚園 (t051209.jpg / t051210.jpg)
    {
      const sp = SPEC_BY_ID.get(89);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      // Main south block shifted flush to BldA south edge (z≈273.5)
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#eef0f2');
      // NE rear L-wing matching BldA footprint
      b.box(7.0, 8.2 - SKIRT, 14.0, 5.9, (8.2 + SKIRT) * 0.5, -16.0, '#eaedf0');
      // Barrel skylight roof crest
      b.cyl(1.4, 1.4, 5.4, 10, 0, sp.h + 0.1, 0, '#5a686e', 'opaque', 0, 0, Math.PI * 0.5, 0, Math.PI);
      // White cylindrical glass-block stairwell tower on SW corner (t051209.jpg)
      b.cyl(2.6, 2.6, sp.h + 1.1, 14, -8.2, (sp.h + 1.1) * 0.5, 7.6, '#f4f6f8');
      b.cyl(2.66, 2.66, 2.4, 14, -8.2, 4.8, 7.6, '#4a6274', 'glass');
      // Wavy reddish-brown vertical louver screen with 2 circular portholes
      for (let i = -12; i <= 12; i++) {
        const lx = 1.6 + i * 0.42;
        const lh = 4.6 + Math.sin(i * 0.25) * 0.65;
        b.box(0.14, lh, 0.24, lx, 3.6 + lh * 0.5, sp.d * 0.5 + 0.22, '#5b372c');
      }
      for (const px of [-0.4, 3.4]) {
        b.cyl(0.62, 0.62, 0.34, 12, px, 6.2, sp.d * 0.5 + 0.24, '#e6ebef', 'opaque', Math.PI * 0.5);
        b.cyl(0.46, 0.46, 0.38, 12, px, 6.2, sp.d * 0.5 + 0.24, '#3a556a', 'glass', Math.PI * 0.5);
      }
      // South cantilevered white canopy absorbing id=3865 flush to z=276.6 sidewalk line
      b.box(17.6, 0.36, 3.7, 0.0, 3.35, 11.2, '#f2f4f6');
      b.cyl(0.24, 0.26, 3.35, 10, -7.8, 1.68, 12.2, '#c8ced4', 'metal');
      b.signQuad(5.6, 0.96, 1.8, 3.86, 13.08, s.ikuseikanSign);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#5b372c' });
      b.pop();
    }

    // 2. id=145 天満山 妙音寺 本堂 + 95m straight stone 参道 + twin pillars at z=278.2 (t051207/t051209)
    {
      const sp = SPEC_BY_ID.get(145);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, 1.15, sp.d, 0, 0.55, 0, '#9c9e9a');
      b.box(sp.w - 1.4, 6.2, sp.d - 1.4, 0, 1.1 + 3.1, 0, '#d9d0c1');
      for (let ix = -3; ix <= 3; ix++) {
        b.cyl(0.24, 0.28, 6.2, 8, ix * 2.4, 4.2, sp.d * 0.5 - 0.55, '#4b382c');
      }
      b.gableRoof(sp.w + 1.6, sp.d + 1.6, 5.4, 7.2, 0, 0, '#4a3c35', 1.35, true, '#dfd6c8');
      b.box(1.1, 0.58, 0.6, -sp.w * 0.5 - 1.3, 12.7, 0, '#c8a64c', 'metal');
      b.box(1.1, 0.58, 0.6, sp.w * 0.5 + 1.3, 12.7, 0, '#c8a64c', 'metal');
      b.addSideRearDetails(sp.w - 1.4, sp.d - 1.4, 6.2, { frameCol: '#4b382c' });
      b.pop();

      // Straight 95m stone-paved 参道 from z=181.0 down to 例幣使街道 sidewalk z=280.0
      const sandoY = this._groundY(-655.5, 230.5);
      b.push(-655.5, sandoY, 230.5, 0);
      b.box(3.4, 0.14, 99.0, 0, 0.05, 0, '#b8bab4');
      b.pop();

      // Twin granite pillars RIGHT AT 例幣使街道 sidewalk (z=278.2) + steel accordion gate (z=274.5)
      const gY = this._groundY(-655.3, 278.2);
      b.push(-659.2, gY, 278.2, 0);
      b.box(0.58, 3.4, 0.58, 0, 1.7, 0, '#b8bab4');
      b.signQuad(0.52, 2.9, 0, 1.75, 0.31, s.myoonjiSteleL);
      b.pop();

      b.push(-651.4, gY, 278.2, 0);
      b.box(0.54, 2.9, 0.54, 0, 1.45, 0, '#b8bab4');
      b.signQuad(0.48, 2.5, 0, 1.5, 0.29, s.myoonjiSteleR);
      b.pop();

      // Collapsible steel accordion gate at z=274.5
      b.push(-655.3, this._groundY(-655.3, 274.5), 274.5, 0);
      for (let gx = -3.2; gx <= 3.2; gx += 0.65) {
        b.box(0.06, 1.25, 0.08, gx, 0.65, 0, '#8d9298', 'metal');
      }
      b.box(6.6, 0.08, 0.08, 0, 1.28, 0, '#8d9298', 'metal');
      b.pop();
    }

    // 3. id=923 日野政酒店（松乃梅, TRUE 2F h=7.2m location west of 妙音寺 gate, t051207/t051209）
    {
      const sp = SPEC_BY_ID.get(923);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#dcdad2');
      b.box(sp.w + 0.16, 0.32, sp.d + 0.16, 0, sp.h + 0.12, 0, '#7c7872');
      // Full-width dark-brown vertical timber-slat screen across 2F south facade
      for (let sx = -sp.w * 0.44; sx <= sp.w * 0.44; sx += 0.36) {
        b.box(0.11, 2.75, 0.18, sx, 5.2, sp.d * 0.5 + 0.12, '#4f382b');
      }
      // Cantilevered dark-brown flat 1F canopy over roller shutter
      b.box(sp.w + 0.4, 0.48, 1.45, 0, 3.45, sp.d * 0.5 + 0.68, '#463226');
      b.box(sp.w - 1.2, 2.85, 0.14, 0, 1.42, sp.d * 0.5 + 0.06, '#82868a', 'metal');
      // Low white plaster perimeter wall east side flanking 南無妙法蓮華経 stele
      b.box(0.32, 1.25, 4.2, sp.w * 0.5 + 0.55, 0.62, sp.d * 0.5 + 1.4, '#eceae2');
      // Tall white vertical pylon sign 松乃梅 日野政酒店 at SW sidewalk corner
      b.cyl(0.09, 0.11, 6.2, 8, -sp.w * 0.5 + 0.4, 3.1, sp.d * 0.5 + 1.4, '#7c8084', 'metal');
      b.box(0.92, 3.6, 0.2, -sp.w * 0.5 + 0.4, 4.5, sp.d * 0.5 + 1.4, '#f4f3ee');
      b.signDouble(0.88, 3.5, -sp.w * 0.5 + 0.4, 4.5, sp.d * 0.5 + 1.4, s.hinomasaPylon, 0, 0.12);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#4f382b' });
      b.pop();
    }

    // 4. id=1497 ms.you cafe（現テナント：紬 tsumugi 同画地, t051211.jpg）
    {
      const sp = SPEC_BY_ID.get(1497);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#e8e0cf');
      b.gableRoof(sp.w, sp.d, 2.25, sp.h, 0, 0, '#46494e', 0.48, false, '#b88c6c');
      b.windowRow(3, 2.1, 1.35, sp.w - 2.0, 5.25, sp.d * 0.5 + 0.06, '#3e3832', '#3c4e5c');
      b.signQuad(sp.w - 1.4, 1.35, 0, 3.65, sp.d * 0.5 + 0.12, s.msYouFascia);
      b.signQuad(1.85, 0.52, sp.w * 0.5 - 1.4, 2.55, sp.d * 0.5 + 0.14, s.tsumugiPlaque);
      b.box(sp.w - 2.2, 2.65, 0.14, 0, 1.35, sp.d * 0.5 + 0.06, '#32424e', 'glass');
      // Purple vertical pylon 手打蕎麦 あらや P→ at SE sidewalk edge
      b.cyl(0.09, 0.11, 5.8, 8, sp.w * 0.5 + 0.5, 2.9, sp.d * 0.5 + 4.8, '#7a7e82', 'metal');
      b.box(0.95, 3.4, 0.22, sp.w * 0.5 + 0.5, 4.1, sp.d * 0.5 + 4.8, '#593b78');
      b.signDouble(0.92, 3.3, sp.w * 0.5 + 0.5, 4.1, sp.d * 0.5 + 4.8, s.arayaPylon, 0, 0.13);
      // 大町 bus stop pole in front
      b.cyl(0.04, 0.04, 2.1, 6, -2.4, 1.05, sp.d * 0.5 + 5.8, '#c8ccd0', 'metal');
      b.signDouble(0.42, 0.95, -2.4, 1.85, sp.d * 0.5 + 5.8, s.oomachiBus, 0, 0.03);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#3e3832' });
      b.pop();
    }

    // 5. id=824 矢島薬品（くすり, t051207 / t051211 / t051212）
    {
      const sp = SPEC_BY_ID.get(824);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      // East traditional dark-kawara gable-fronted shop wing (local -X under yaw≈PI)
      b.box(sp.w * 0.54, sp.h - SKIRT, sp.d, -sp.w * 0.23, (sp.h + SKIRT) * 0.5, 0, '#5a4638');
      b.gableRoof(sp.w * 0.54, sp.d, 2.1, sp.h, -sp.w * 0.23, 0, '#3a3e42', 0.42, false, '#dfd8cc');
      b.signQuad(3.2, 0.88, -sp.w * 0.23, 3.5, sp.d * 0.5 + 0.14, s.yajimaPlaque);
      // West silver corrugated vertical-ribbed warehouse wing (local +X)
      b.box(
        sp.w * 0.46,
        sp.h - 0.3 - SKIRT,
        sp.d - 0.4,
        sp.w * 0.27,
        (sp.h - 0.3 + SKIRT) * 0.5,
        -0.2,
        '#b4b8bc',
        'metal',
      );
      // Tall dark-green vertical signboard くすり 矢島薬品
      b.box(0.2, 3.8, 1.05, sp.w * 0.5 + 0.15, 4.4, sp.d * 0.5 - 1.2, '#1e5c42');
      b.signDouble(1.02, 3.7, sp.w * 0.5 + 0.15, 4.4, sp.d * 0.5 - 1.2, s.yajimaBlade, 0, 0.12);
      // NW curb parking sign P 矢島薬品 ←駐車場
      b.cyl(0.05, 0.06, 2.2, 6, sp.w * 0.5 + 0.8, 1.1, sp.d * 0.5 + 0.5, '#7c8084', 'metal');
      b.signDouble(1.35, 0.68, sp.w * 0.5 + 0.8, 2.0, sp.d * 0.5 + 0.5, s.yajimaPark, 0, 0.04);
      b.box(sp.w * 0.42, 2.55, 0.14, -sp.w * 0.23, 1.28, sp.d * 0.5 + 0.06, '#36444e', 'glass');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#38302a' });
      b.pop();
    }

    // 6. id=2324 シルバー理容室（理容かつら, t051211 / t051212 / t051214）
    {
      const sp = SPEC_BY_ID.get(2324);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#f2f2ef');
      b.box(sp.w + 0.18, 0.34, sp.d + 0.18, 0, sp.h + 0.14, 0, '#b4b6b8');
      // Distinctive terracotta/rust-red arched-top 5-bay facade panel
      b.box(sp.w - 0.8, 5.2, 0.22, 0, 7.2, sp.d * 0.5 + 0.08, '#9f4634');
      for (const bx of [-2.8, -1.4, 0, 1.4, 2.8]) {
        b.box(0.92, 1.65, 0.26, bx, 6.2, sp.d * 0.5 + 0.12, '#344656', 'glass');
        b.cyl(
          0.46,
          0.46,
          0.26,
          8,
          bx,
          7.05,
          sp.d * 0.5 + 0.12,
          '#344656',
          'glass',
          Math.PI * 0.5,
          0,
          0,
          0,
          Math.PI,
        );
      }
      b.signQuad(sp.w - 0.6, 1.25, 0, 3.65, sp.d * 0.5 + 0.16, s.silverFascia);
      // Glowing-bulb yellow-framed marquee シルバー理容室 TEL 0283-22-3875
      b.box(5.6, 1.2, 0.24, 0, 2.55, sp.d * 0.5 + 0.28, '#f5df66');
      b.signQuad(5.4, 1.05, 0, 2.55, sp.d * 0.5 + 0.42, s.silverMarquee);
      // Spinning barber pole + blue vertical curb sign
      b.cyl(0.14, 0.14, 1.4, 8, -sp.w * 0.5 + 0.45, 1.65, sp.d * 0.5 + 0.45, '#d63e38');
      b.cyl(0.145, 0.145, 0.45, 8, -sp.w * 0.5 + 0.45, 1.65, sp.d * 0.5 + 0.45, '#2b6cb0');
      b.box(0.18, 3.2, 0.92, sp.w * 0.5 + 0.55, 5.2, sp.d * 0.5 + 0.35, '#1f5d9c');
      b.signDouble(0.88, 3.1, sp.w * 0.5 + 0.55, 5.2, sp.d * 0.5 + 0.35, s.silverBlade, 0, 0.11);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#6c382c' });
      b.pop();
    }

    // 7. id=3035 (+ absorbs 5191) 金子折箱店（金子結納店・喜久屋, t051212 / t051214）
    {
      const sp = SPEC_BY_ID.get(3035);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#e6e1d3');
      // Dark-brown rough mosaic-tile SW corner pilaster
      b.box(1.35, sp.h - SKIRT, 0.45, -sp.w * 0.5 + 0.68, (sp.h + SKIRT) * 0.5, sp.d * 0.5 + 0.08, '#5a3f2f');
      // Yellow curved 1F canvas awning
      b.cyl(
        0.62,
        0.62,
        sp.w - 0.8,
        8,
        0.2,
        2.85,
        sp.d * 0.5 + 0.35,
        '#e8c448',
        'opaque',
        0,
        0,
        Math.PI * 0.5,
        0,
        Math.PI * 0.5,
      );
      b.box(sp.w - 1.4, 2.55, 0.14, 0.2, 1.28, sp.d * 0.5 + 0.05, '#344450', 'glass');
      b.windowRow(2, 1.9, 1.35, sp.w - 2.4, 5.25, sp.d * 0.5 + 0.06, '#3e3830', '#3d4f5e');
      // Gold/blue vertical blade sign 金子折箱店 + brown 結納
      b.box(0.18, 3.3, 0.92, -sp.w * 0.5 - 0.55, 5.1, sp.d * 0.5 + 0.25, '#1c4678');
      b.signDouble(0.88, 3.2, -sp.w * 0.5 - 0.55, 5.1, sp.d * 0.5 + 0.25, s.kanekoBlade, 0, 0.11);
      b.signDouble(0.75, 1.95, sp.w * 0.5 + 0.48, 4.9, sp.d * 0.5 + 0.2, s.kanekoYuinou, 0, 0.06);
      // East-side hanging sign 喜久屋 上棟品
      b.signQuad(1.65, 0.95, sp.w * 0.5 + 0.14, 4.2, 1.5, s.kikuyaSign, Math.PI * 0.5);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#4a3d34' });
      b.pop();
    }

    // 8. id=674 協同組合 栃木情報センター（みちのく研修センター, t051214.jpg — NW corner sign fix!）
    {
      const sp = SPEC_BY_ID.get(674);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#e8e8e6');
      // Pale sky-blue 1F fascia band
      b.box(sp.w + 0.25, 1.15, sp.d + 0.25, 0, 3.65, 0, '#8ec2d9');
      for (const wy of [6.8, 10.0, 13.2]) {
        b.windowRow(5, 1.45, 1.85, sp.w - 3.0, wy, sp.d * 0.5 + 0.08, '#555b62', '#3c4f5e');
      }
      // CRITICAL FIX: under yaw=3.0713 (≈PI), local +X maps to WORLD -X (NW corner facing 大橋手前交差点!)
      b.box(1.08, 4.6, 0.24, 7.7, 11.4, 5.85, '#2462a8');
      b.signDouble(1.05, 4.5, 7.7, 11.4, 5.85, s.tochigiSign, 0, 0.14);
      b.box(1.08, 3.6, 0.24, 7.7, 7.2, 5.85, '#6c7178');
      b.signDouble(1.05, 3.5, 7.7, 7.2, 5.85, s.michinokuSign, 0, 0.14);
      // Black-and-white vertical 新井屋 billboard facing WEST toward approaching Ohashi traffic
      b.signQuad(2.4, 7.6, 8.74, 6.4, 2.0, s.araiyaBill, Math.PI * 0.5);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#555b62' });
      b.pop();
    }

    // 9. id=582 大橋東詰北側 2F和風店舗（角屋, t051213.jpg）
    {
      const sp = SPEC_BY_ID.get(582);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#e3ddd0');
      b.box(sp.w + 0.14, 2.8 - SKIRT, sp.d + 0.14, 0, (2.8 + SKIRT) * 0.5, 0, '#5a4638');
      b.gableRoof(sp.w, sp.d, 2.25, sp.h, 0, 0, '#3e4246', 0.58, true, '#dad2c4');
      b.geyaEave(sp.w + 0.4, 1.1, 0.62, 3.55, sp.d * 0.5, '#3e4246', '#28201b', true);
      b.windowRow(3, 2.2, 1.4, sp.w - 3.0, 5.2, sp.d * 0.5 + 0.06, '#383028', '#3c4d5b');
      b.box(sp.w - 3.6, 2.45, 0.14, 0, 1.25, sp.d * 0.5 + 0.08, '#364450', 'glass');
      // Low stone/block privacy wall west side next to アカサカ釣具 parking lot
      b.box(0.32, 1.2, sp.d, -sp.w * 0.5 - 0.8, 0.6, 0, '#969894');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#383028' });
      b.pop();
    }

    // 10. id=549 大橋東詰南側 備長炭焼 鶏屋（やきとり 80円, t051213.jpg）
    {
      const sp = SPEC_BY_ID.get(549);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#4c3a2e');
      b.gableRoof(sp.w, sp.d, 2.2, sp.h, 0, 0, '#3c4044', 0.62, true, '#423228');
      b.geyaEave(sp.w + 0.5, 1.25, 0.68, 3.75, sp.d * 0.5, '#3c4044', '#221c18', true);
      // Long rustic orange-red wooden fascia 備長炭焼 鶏屋 やきとり
      b.signQuad(sp.w - 2.0, 1.38, 0, 4.45, sp.d * 0.5 + 0.16, s.toriyasanFascia);
      b.windowRow(3, 2.1, 2.25, sp.w - 4.0, 1.2, sp.d * 0.5 + 0.06, '#2a221c', '#3c4b58');
      // Hanging red paper chochin lantern
      b.cyl(0.28, 0.28, 0.68, 10, -2.5, 2.55, sp.d * 0.5 + 0.9, '#c82b24', 'glow');
      // White vending machines on east corner (local -X under yaw≈PI)
      b.box(1.05, 1.85, 0.72, -sp.w * 0.5 + 1.2, 0.92, sp.d * 0.5 + 1.1, '#eceee9');
      b.box(1.05, 1.85, 0.72, -sp.w * 0.5 + 2.4, 0.92, sp.d * 0.5 + 1.1, '#e6ecee');
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#2a221c' });
      b.pop();

      // Bright yellow roadside pylon やきとり 80円 ←P at NW corner of parking lot (-762.5, 285.5)
      const py = this._groundY(-762.5, 285.5);
      b.push(-762.5, py, 285.5, 3.0268);
      b.cyl(0.09, 0.11, 5.4, 8, 0, 2.7, 0, '#72767a', 'metal');
      b.box(1.05, 3.2, 0.22, 0, 4.0, 0, '#f5d028');
      b.signDouble(1.02, 3.1, 0, 4.0, 0, s.toriyasanPylon, 0, 0.13);
      b.pop();
    }

    // 11. id=177 (+ absorbs 6426) アカサカ釣具 (t051213 / t051215 / t051218)
    {
      const sp = SPEC_BY_ID.get(177);
      const y = this._groundY(sp.cx, sp.cz);
      b.push(sp.cx, y, sp.cz, sp.yaw);
      b.box(sp.w, sp.h - SKIRT, sp.d, 0, (sp.h + SKIRT) * 0.5, 0, '#f2f0ea');
      b.gableRoof(sp.w, sp.d, 2.25, sp.h, 0, 0, '#21614c', 0.52, true, '#f2f0ea');
      b.signQuad(sp.w - 2.0, 1.05, 0, 3.72, sp.d * 0.5 + 0.14, s.akasakaFascia);
      // Curved forest-green awning over cobalt-blue 1F storefront glass
      b.box(sp.w - 2.8, 0.24, 1.35, 0, 2.95, sp.d * 0.5 + 0.65, '#1f6c53', 'opaque', 0.25);
      b.box(sp.w - 3.6, 2.55, 0.16, 0, 1.28, sp.d * 0.5 + 0.06, '#235ea8', 'glass');
      // 2F balcony deck & white railing
      b.box(sp.w - 3.0, 0.22, 1.15, 0, 4.35, sp.d * 0.5 + 0.58, '#e8e8e4');
      b.box(sp.w - 3.0, 0.92, 0.08, 0, 4.9, sp.d * 0.5 + 1.1, '#f0f2f4', 'metal');
      b.windowRow(4, 2.8, 1.65, sp.w - 5.0, 5.8, sp.d * 0.5 + 0.08, '#4c5258', '#3e5262');
      // CRITICAL FIX: BOTH Daiwa (yellow) AND Shimano (blue/white) side-by-side at SW corner near 大橋!
      b.cyl(0.08, 0.1, 6.2, 8, -10.8, 3.1, 10.6, '#707478', 'metal');
      b.box(0.92, 3.3, 0.2, -10.8, 5.6, 10.6, '#f2c822');
      b.signDouble(0.88, 3.2, -10.8, 5.6, 10.6, s.daiwaPole, 0, 0.12);
      b.cyl(0.08, 0.1, 6.2, 8, -8.6, 3.1, 10.6, '#707478', 'metal');
      b.box(0.92, 3.3, 0.2, -8.6, 5.6, 10.6, '#1b5fb8');
      b.signDouble(0.88, 3.2, -8.6, 5.6, 10.6, s.shimanoPole, 0, 0.12);
      // Dark-blue square hanging sign FISHING TACKLE AKASAKA on SE/EAST corner facing 大橋手前交差点
      b.box(0.22, 1.95, 2.25, 11.4, 6.4, 7.6, '#1c3c6e');
      b.signDouble(2.2, 1.9, 11.4, 6.4, 7.6, s.akasakaEastSign, Math.PI * 0.5, 0.13);
      b.addSideRearDetails(sp.w, sp.d, sp.h, { frameCol: '#4c5258' });
      b.pop();
    }

    return this._registerSubgroup(b.finalize(this.materials), -790, -625, 155, 315);
  }

  update(_dt, nightMix = 0, playerPos = null) {
    const n = THREE.MathUtils.clamp(nightMix, 0, 1);
    if (this.materials.sign) {
      this.materials.sign.emissiveIntensity = THREE.MathUtils.lerp(0.06, 0.72, n);
    }
    if (this.materials.glass) {
      this.materials.glass.emissiveIntensity = THREE.MathUtils.lerp(0.05, 0.38, n);
    }
    if (this.materials.glow) {
      this.materials.glow.emissiveIntensity = THREE.MathUtils.lerp(0.25, 1.85, n);
    }

    // Distance-cull each Oomachi subgroup at 440m & toggle shadows strictly within 55m
    if (playerPos) {
      const px = playerPos.x;
      const pz = playerPos.z;
      for (const entry of this._cullEntries) {
        const dx = px < entry.minX ? entry.minX - px : px > entry.maxX ? px - entry.maxX : 0;
        const dz = pz < entry.minZ ? entry.minZ - pz : pz > entry.maxZ ? pz - entry.maxZ : 0;
        const dist = Math.hypot(dx, dz);
        const visible = dist < entry.cullDist;
        entry.subgroup.visible = visible;
        const wantShadows = visible && dist < entry.shadowDist;
        if (wantShadows !== entry.shadowsOn) {
          entry.shadowsOn = wantShadows;
          for (const m of entry.shadowCasters) m.castShadow = wantShadows;
        }
      }
    }
  }

  dispose() {
    this.group.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    for (const mat of Object.values(this.materials)) {
      mat?.dispose?.();
    }
    this.signAtlas?.texture?.dispose?.();
    this.scene?.remove?.(this.group);
  }
}

export function createReiheishiCorridor(options = {}) {
  return new ReiheishiCorridorHeroes(
    options.scene,
    options.terrain ?? null,
    options.cityManager ?? null,
    options.meta ?? null,
  );
}
