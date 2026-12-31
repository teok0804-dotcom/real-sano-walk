import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Exact mutually-exclusive OSM/BldA building IDs reconstructed by corridorHoncho.js
 * for Corridor 07 (本町・日光例幣使街道, sano11.html).
 *
 * Includes absorbed canopy & duplicate/sliver polygon IDs so cityManager suppresses
 * generic overlapping boxes cleanly:
 * - 5211: 佐野信用金庫 本店 1F庇 (absorbed into id=60)
 * - 4628: BldA sliver inside 柴田みのる美容室 (id=1879)
 * - 4213: BldA sliver inside おもちゃの京屋 (id=955)
 */
export const HONCHO_CORRIDOR_HERO_IDS = Object.freeze([
  60, // 佐野信用金庫 本店 (本町2910)
  5211, // 佐野信用金庫 本店 1F庇 (absorbed into 60)
  227, // 細川金物店（細川建築板金, 本町2909）
  391, // 渡邊硝子店（Tostem・YKK ap）
  576, // （株）亀田商店（紙専門店・1772年創業）
  389, // セブン-イレブン 佐野本町店 (本町2906-1)
  644, // MEN'S SHOPPE SATOH (本町交差点北東角)
  45, // 足利銀行 佐野支店（本町旧店舗）
  721, // 佐野御菓子司 大坂屋本店 (万町2770)
  114, // 中屋インテリアファッション（Nakaya, 大和町2765, faces EAST +X）
  1342, // 園芸用品・農業資材 やまもと (大和町, faces EAST +X)
  1879, // 柴田みのる美容室 (本町2900)
  4628, // sliver inside id=1879 (suppress)
  955, // おもちゃの京屋 (万町)
  4213, // sliver inside id=955 (suppress)
  1260, // 小沼呉服店（明治21年建築・道路面, 本町2894）
  1841, // 小沼呉服店（奥棟）
  803, // 内藤せんべい (本町2895, faces EAST +X)
  1986, // 太田家住宅（黒漆喰見世蔵・登録有形文化財）
  2616, // 蔵和紙カフェ カクニ (本町2763)
  2562, // ますや化粧品店（ますや・大川, 本町2946）
  497, // 理容タマカワ
  2492, // パッケージ初谷
]);

// Foundation sink depth so buildings never float over subtle terrain slope
const SINK = 0.45;
const DEFAULT_SHADOW_CULL_DIST = 55;
const DEFAULT_GROUP_CULL_DIST = 440;

const JP_SANS = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
const JP_SERIF = '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';

/**
 * Helper to compute an exact axis-aligned world bounding box for a placed rectangular footprint.
 * For right-angle rotations (±PI/2), width and depth swap cleanly.
 */
function computeWorldBounds(cx, cz, w, d, yaw = 0) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const ex = (w * c + d * s) * 0.5;
  const ez = (w * s + d * c) * 0.5;
  return {
    minX: cx - ex,
    maxX: cx + ex,
    minZ: cz - ez,
    maxZ: cz + ez,
  };
}

/**
 * GSI/BldA-clamped architectural specs for every Honcho hero building.
 * Verified against loc_fix_07_honcho.json, public/data/chunks_*.json,
 * townphoto t051101..t051118.jpg, and Sano_Shinkin_Bank_Head_Office.JPG.
 */
const RAW_HONCHO_SPECS = [
  {
    id: 60,
    absorbs: [5211],
    name: '佐野信用金庫 本店',
    subgroup: 'east',
    cx: -412.2,
    cz: 248.96,
    w: 16.8,
    d: 34.0,
    h: 19.0,
    yaw: 0,
    facing: 'SOUTH',
    // Exact outer footprint clamped to x=[-420.70, -403.70] (tower + podium), zero overflow into id=227
    overrideBounds: { minX: -420.7, maxX: -403.7, minZ: 230.46, maxZ: 267.46 },
  },
  {
    id: 227,
    name: '細川金物店（細川建築板金）',
    subgroup: 'east',
    cx: -399.2,
    cz: 270.02,
    w: 8.6,
    d: 30.9,
    h: 7.8,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 391,
    name: '渡邊硝子店（Tostem・YKK ap）',
    subgroup: 'east',
    cx: -390.8,
    cz: 272.34,
    w: 7.9,
    d: 31.2,
    h: 7.2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 576,
    name: '（株）亀田商店（紙専門店・1772年創業）',
    subgroup: 'east',
    cx: -380.44,
    cz: 280.25,
    w: 12.5,
    d: 15.7,
    h: 7.8,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 389,
    name: 'セブン-イレブン 佐野本町店',
    subgroup: 'east',
    cx: -369.35,
    cz: 274.38,
    w: 9.4,
    d: 16.0,
    h: 4.2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 644,
    name: "MEN'S SHOPPE SATOH",
    subgroup: 'east',
    cx: -342.48,
    cz: 279.41,
    w: 9.4,
    d: 21.4,
    h: 7.6,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 45,
    name: '足利銀行 佐野支店（本町旧店舗）',
    subgroup: 'east',
    cx: -325.22,
    cz: 268.74,
    w: 23.2,
    d: 18.0,
    h: 8.8,
    yaw: 0,
    facing: 'SOUTH',
    overrideBounds: { minX: -336.82, maxX: -313.62, minZ: 256.74, maxZ: 280.74 },
  },
  {
    id: 721,
    name: '佐野御菓子司 大坂屋本店',
    subgroup: 'east',
    cx: -318.24,
    cz: 314.3,
    w: 8.6,
    d: 20.5,
    h: 7.6,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 114,
    name: '中屋インテリアファッション（Nakaya）',
    subgroup: 'east',
    cx: -370.21,
    cz: 319.34,
    w: 19.8,
    d: 23.8,
    h: 7.6,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 1342,
    name: '園芸用品・農業資材 やまもと',
    subgroup: 'east',
    cx: -368.04,
    cz: 333.97,
    w: 8.0,
    d: 18.8,
    h: 6.6,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 1879,
    absorbs: [4628],
    name: '柴田みのる美容室',
    subgroup: 'east',
    cx: -293.08,
    cz: 282.76,
    w: 7.7,
    d: 15.7,
    h: 10.6,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 955,
    absorbs: [4213],
    name: 'おもちゃの京屋',
    subgroup: 'east',
    cx: -292.98,
    cz: 314.54,
    w: 8.4,
    d: 19.1,
    h: 6.8,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 1260,
    name: '小沼呉服店（明治21年建築・道路面）',
    subgroup: 'east',
    cx: -284.44,
    cz: 285.7,
    w: 9.3,
    d: 14.4,
    h: 7.4,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1841,
    name: '小沼呉服店（奥棟）',
    subgroup: 'east',
    cx: -283.6,
    cz: 260.4,
    w: 8.4,
    d: 16.5,
    h: 7.1,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 803,
    name: '内藤せんべい',
    subgroup: 'east',
    cx: -258.97,
    cz: 224.54,
    w: 11.4,
    d: 19.2,
    h: 6.8,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 1986,
    name: '太田家住宅（見世蔵及び主屋）',
    subgroup: 'east',
    cx: -389.74,
    cz: 462.25,
    w: 12.0,
    d: 10.6,
    h: 7.2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 2616,
    name: '蔵和紙カフェ カクニ',
    subgroup: 'west',
    cx: -457.44,
    cz: 322.39,
    w: 10.9,
    d: 9.5,
    h: 6.8,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 2562,
    name: 'ますや化粧品店（ますや・大川）',
    subgroup: 'west',
    cx: -491.95,
    cz: 275.82,
    w: 5.8,
    d: 16.4,
    h: 7.2,
    yaw: -0.024,
    facing: 'SOUTH',
  },
  {
    id: 497,
    name: '理容タマカワ',
    subgroup: 'west',
    cx: -514.86,
    cz: 270.0,
    w: 8.5,
    d: 26.0,
    h: 6.8,
    yaw: -0.024,
    facing: 'SOUTH',
  },
  {
    id: 2492,
    name: 'パッケージ初谷',
    subgroup: 'west',
    cx: -486.9,
    cz: 305.8,
    w: 7.2,
    d: 13.3,
    h: 7.2,
    yaw: 3.1176,
    facing: 'NORTH',
  },
];

export const HONCHO_BUILDING_SPECS = Object.freeze(
  RAW_HONCHO_SPECS.map((s) => {
    const bounds = s.overrideBounds || computeWorldBounds(s.cx, s.cz, s.w, s.d, s.yaw);
    return Object.freeze({ ...s, ...bounds });
  }),
);

const SPEC_BY_ID = new Map(HONCHO_BUILDING_SPECS.map((s) => [s.id, s]));

// Sano Shinkin street-edge signage coordinates (verified against t051114.jpg & t051116.jpg)
const SHINKIN_PYLON = Object.freeze({
  x: -420.2,
  z: 285.2,
  minZ: 284.45,
  maxZ: 285.95,
  height: 10.6,
});

const SHINKIN_RATE_BOARD = Object.freeze({
  x: -405.8,
  z: 285.5,
});

// ---------------------------------------------------------------------------
// Headless-safe Canvas helper & Shelf-packed CanvasAtlas
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return { width: w, height: h, getContext: () => null };
}

class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 4, isColor = true) {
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

    const canvas = makeCanvas(atlasW, atlasH);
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

    const matConfig = { ...materialOpts };
    if (typeof document !== 'undefined' && canvas instanceof Object && 'getContext' in canvas && ctx) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = this.isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      this.texture = tex;
      matConfig.map = tex;
      if (matConfig.useEmissiveMap) {
        delete matConfig.useEmissiveMap;
        matConfig.emissiveMap = tex;
      }
    } else {
      delete matConfig.useEmissiveMap;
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
// Crisp Photo-Matched Japanese Signage Canvas Generators
// ---------------------------------------------------------------------------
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
  const titleSize = opts.titleSize || Math.round(h * (subtitle ? 0.36 : 0.5));
  ctx.font = `${opts.weight || 900} ${titleSize}px ${fontFam}`;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.39 : h * 0.52, w - 24);

  if (subtitle) {
    ctx.fillStyle = opts.subColor || fg;
    ctx.font = `700 ${opts.subSize || Math.round(h * 0.21)}px ${fontFam}`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 28);
  }
  return c;
}

function drawVerticalSignCanvas(bg, fg, lines, opts = {}) {
  const w = opts.w || 128;
  const h = opts.h || 512;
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
      ctx.font = `900 ${Math.round(w * 0.44)}px ${JP_SANS}`;
      ctx.fillText(opts.topText, w * 0.5, Math.round(h * (opts.topBandFrac || 0.14) * 0.54), w - 10);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  const startY = opts.topBand ? Math.round(h * (opts.topBandFrac || 0.14)) + 16 : 22;
  const endY = opts.bottomMark ? h - Math.round(h * 0.18) : h - 22;
  const availH = Math.max(40, endY - startY);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;

  const cols = lines.length;
  for (let col = 0; col < cols; col++) {
    const str = lines[col];
    const chars = [...str];
    const cx = w * (1 - (col + 0.5) / cols);
    const step = availH / Math.max(1, chars.length);
    const fontSize = Math.min(Math.round((w / cols) * 0.72), Math.round(step * 0.88));
    ctx.font = `900 ${fontSize}px ${fontFam}`;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cx, startY + step * (i + 0.5));
    }
  }

  if (opts.bottomMark === 'wing') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h - 18);
    ctx.quadraticCurveTo(w * 0.24, h - 68, w * 0.78, h - 86);
    ctx.quadraticCurveTo(w * 0.56, h - 54, w * 0.8, h - 28);
    ctx.quadraticCurveTo(w * 0.44, h - 38, w * 0.22, h - 14);
    ctx.closePath();
    ctx.fill();
  } else if (opts.bottomMark === 'shinkin') {
    // Blue/green stylized S-leaf emblem seen on top/bottom of t051114.jpg pylon
    ctx.fillStyle = '#1458a8';
    ctx.beginPath();
    ctx.arc(w * 0.5, h - 46, w * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#28a472';
    ctx.beginPath();
    ctx.arc(w * 0.56, h - 52, w * 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function drawNorenCanvas(bg, fg, count, label) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  const pw = 512 / count;
  for (let i = 0; i < count; i++) {
    const px = i * pw;
    if (i > 0) {
      ctx.fillStyle = 'rgba(20,18,16,0.68)';
      ctx.fillRect(px - 2, 18, 4, 110);
    }
    if (label && i < label.length) {
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.min(48, Math.round(pw * 0.66))}px ${JP_SERIF}`;
      ctx.fillText(label[i], px + pw * 0.5, 72);
    }
  }
  return c;
}

// --- Sano Shinkin Bank Head Office (t051114.jpg, t051116.jpg, Sano_Shinkin_Bank_Head_Office.JPG)
function drawShinkinPylonCanvas() {
  const c = makeCanvas(160, 640);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // Crisp white chassis with deep blue frame matching t051114.jpg & t051116.jpg
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(0, 0, 160, 640);
  ctx.strokeStyle = '#1458a8';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 150, 630);
  // Top green/blue shinkin S-emblem band
  ctx.fillStyle = '#eef3f8';
  ctx.fillRect(10, 10, 140, 82);
  ctx.fillStyle = '#1458a8';
  ctx.beginPath();
  ctx.arc(80, 50, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#28a472';
  ctx.beginPath();
  ctx.arc(88, 43, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(62, 46, 36, 8);
  // Large bold blue vertical chars: 佐 野 信 用 金 庫
  const chars = ['佐', '野', '信', '用', '金', '庫'];
  ctx.fillStyle = '#114d98';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 58px ${JP_SANS}`;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], 80, 134 + i * 62);
  }
  // Bottom blue P→ panel + ATM 365日 green bar
  ctx.fillStyle = '#1458a8';
  ctx.fillRect(14, 502, 132, 66);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 42px ${JP_SANS}`;
  ctx.fillText('P →', 80, 536);
  ctx.fillStyle = '#1d7a58';
  ctx.fillRect(14, 574, 132, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 22px ${JP_SANS}`;
  ctx.fillText('ATM 365日', 80, 601);
  return c;
}

function drawShinkinRateBoardCanvas() {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f4f5f6';
  ctx.fillRect(0, 0, 512, 224);
  ctx.strokeStyle = '#384654';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 216);
  ctx.fillStyle = '#164b8c';
  ctx.fillRect(8, 8, 496, 36);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 22px ${JP_SANS}`;
  ctx.fillText('佐野信用金庫 本店　金利のご案内', 256, 26);

  const cols = [
    { title: '住宅ローン', rate: '0.85%', bg: '#e87f24', x: 16 },
    { title: '自動車ローン', rate: '0.80%', bg: '#2d8a4e', x: 178 },
    { title: '教育ローン', rate: '0.60%', bg: '#d44860', x: 340 },
  ];
  for (const col of cols) {
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(col.x, 54, 156, 152);
    ctx.fillStyle = col.bg;
    ctx.fillRect(col.x, 54, 156, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 20px ${JP_SANS}`;
    ctx.fillText(col.title, col.x + 78, 72);
    ctx.fillStyle = '#2d3238';
    ctx.font = `700 18px ${JP_SANS}`;
    ctx.fillText('変動金利 年', col.x + 78, 114);
    ctx.fillStyle = col.bg;
    ctx.fillRect(col.x + 8, 134, 140, 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 40px "Arial", sans-serif`;
    ctx.fillText(col.rate, col.x + 78, 166);
  }
  return c;
}

// --- Hosokawa Kanamono 3-tier weathered wooden board (t051113.jpg)
function drawHosokawaBoardCanvas() {
  const c = makeCanvas(320, 384);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#3c342e';
  ctx.fillRect(0, 0, 320, 384);
  const tiers = [
    { y: 12, text: '折板屋根・雨樋', sub: '住宅・工場改修' },
    { y: 134, text: '屋根・板金', sub: 'ステンレス加工' },
    { y: 256, text: '細川建築板金', sub: 'TEL 0283-22-0438' },
  ];
  for (const t of tiers) {
    ctx.fillStyle = '#d4d0c6';
    ctx.fillRect(14, t.y, 292, 108);
    ctx.strokeStyle = '#605246';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, t.y, 292, 108);
    ctx.fillStyle = '#28221e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 38px ${JP_SERIF}`;
    ctx.fillText(t.text, 160, t.y + 42, 268);
    ctx.font = `700 20px ${JP_SANS}`;
    ctx.fillText(t.sub, 160, t.y + 84, 268);
  }
  return c;
}

// --- Osakaya arched black lacquer & gold signboard + parking stand (t051101.jpg)
function drawOsakayaSignCanvas() {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#18191c';
  ctx.fillRect(0, 0, 512, 224);
  ctx.strokeStyle = '#c8a349';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 204);
  ctx.strokeStyle = '#d4af4f';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(82, 118, 42, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(82 + Math.cos(a) * 16, 118 + Math.sin(a) * 16, 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#d8b454';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 28px ${JP_SERIF}`;
  ctx.fillText('佐野御菓子司', 300, 58);
  ctx.font = `900 84px ${JP_SERIF}`;
  ctx.fillText('大坂屋', 302, 126);
  ctx.font = `700 24px ${JP_SERIF}`;
  ctx.fillText('創業弘化元年', 302, 186);
  return c;
}

function drawOsakayaParkingCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f2eee4';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#3c3a36';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 244);
  ctx.fillStyle = '#1f2836';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 44px ${JP_SANS}`;
  ctx.fillText('大坂屋', 128, 48);
  ctx.font = '900 108px "Arial", sans-serif';
  ctx.fillStyle = '#1b355c';
  ctx.fillText('P', 82, 134);
  ctx.strokeStyle = '#c45224';
  ctx.fillStyle = '#c45224';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(192, 174);
  ctx.lineTo(192, 114);
  ctx.lineTo(148, 114);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(126, 114);
  ctx.lineTo(160, 88);
  ctx.lineTo(160, 140);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1f2836';
  ctx.font = `800 32px ${JP_SANS}`;
  ctx.fillText('この先左折', 128, 214);
  return c;
}

// --- Ashikaga Bank fascia (t051101.jpg & t051102.jpg)
function drawAshikagaFasciaCanvas() {
  const c = makeCanvas(512, 112);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = '#1c6ab8';
  ctx.fillRect(0, 98, 512, 14);
  ctx.fillStyle = '#1c6ab8';
  ctx.fillRect(28, 18, 70, 70);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(36, 80);
  ctx.quadraticCurveTo(48, 42, 90, 28);
  ctx.quadraticCurveTo(68, 54, 88, 74);
  ctx.quadraticCurveTo(58, 66, 42, 82);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#165294';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `900 66px ${JP_SANS}`;
  ctx.fillText('足利銀行', 118, 55, 370);
  return c;
}

// --- MEN'S SHOPPE SATOH vintage hanging sign (t051106.jpg & t051109.jpg)
function drawSatohBladeCanvas() {
  const c = makeCanvas(256, 320);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // Weathered ivory background with dark bronze frame
  ctx.fillStyle = '#ebe4d4';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#3c3228';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 310);
  // Subtle silhouette trio of 3 gentlemen in suits
  ctx.fillStyle = '#2d3138';
  const figs = [72, 128, 184];
  for (let i = 0; i < figs.length; i++) {
    const fx = figs[i];
    const headY = i === 1 ? 74 : 82;
    // Hat & head
    ctx.beginPath();
    ctx.arc(fx, headY, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(fx - 20, headY - 12, 40, 6);
    // Shoulders & overcoat torso
    ctx.beginPath();
    ctx.moveTo(fx - 25, headY + 24);
    ctx.lineTo(fx + 25, headY + 24);
    ctx.lineTo(fx + 20, 198);
    ctx.lineTo(fx - 20, 198);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#282420';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 700 20px "Georgia", serif`;
  ctx.fillText('ESTAB. 1923', 128, 224);
  ctx.font = `700 22px "Georgia", serif`;
  ctx.fillText("MEN'S SHOPPE", 128, 254, 224);
  ctx.font = `900 44px "Georgia", serif`;
  ctx.fillText('SATOH', 128, 288);
  return c;
}

// --- Nakaya Interior Fashion vertical-striped billboard & script fascia (t051110.jpg)
function drawNakayaBillboardCanvas() {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // Red - Cream - Olive-Yellow - Cream - Red iconic vertical stripes
  const stripes = ['#b8323e', '#ede6d0', '#c2be56', '#ede6d0', '#b8323e'];
  const sw = 512 / stripes.length;
  for (let i = 0; i < stripes.length; i++) {
    ctx.fillStyle = stripes[i];
    ctx.fillRect(i * sw, 0, sw + 1, 256);
  }
  // Subtle weathering gradient
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  return c;
}

function drawNakayaFasciaCanvas() {
  const c = makeCanvas(1024, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#1e2022';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#f2efe6';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `400 44px "Arial", sans-serif`;
  ctx.fillText('INTERIOR FASHION', 530, 68);
  ctx.textAlign = 'left';
  ctx.font = `italic 900 84px "Georgia", serif`;
  ctx.fillText('Nakaya', 556, 66);
  return c;
}

// --- Yamamoto Gardening & Agri cobalt-blue boxy awning (t051110.jpg)
function drawYamamotoAwningCanvas() {
  const c = makeCanvas(512, 192);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#1954a6';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 40px ${JP_SANS}`;
  ctx.fillText('園芸用品', 28, 60);
  ctx.font = `800 36px ${JP_SANS}`;
  ctx.fillText('農業機械', 28, 128);
  ctx.textAlign = 'right';
  ctx.font = `900 72px ${JP_SANS}`;
  ctx.fillText('やまもと', 488, 122, 290);
  return c;
}

// --- Kameda gold 紙 emblem (t051112.jpg)
function drawKamedaGoldSignCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#2e241e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let x = 0; x < 256; x += 8) ctx.fillRect(x, 0, 3, 256);
  ctx.fillStyle = '#dfc05c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 156px ${JP_SERIF}`;
  ctx.fillText('紙', 128, 134);
  return c;
}

// --- 7-Eleven fascia & 7&i pole sign
function drawSevenElevenFasciaCanvas() {
  const c = makeCanvas(512, 96);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f6f5f0';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#ea7620';
  ctx.fillRect(0, 10, 512, 22);
  ctx.fillStyle = '#1b7c54';
  ctx.fillRect(0, 37, 512, 22);
  ctx.fillStyle = '#cf292e';
  ctx.fillRect(0, 64, 512, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(156, 0, 200, 96);
  ctx.fillStyle = '#1b7c54';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 28px ${JP_SANS}`;
  ctx.fillText('7-ELEVEN', 256, 36);
  ctx.fillStyle = '#cf292e';
  ctx.font = `800 18px ${JP_SANS}`;
  ctx.fillText('佐野本町店', 256, 68);
  return c;
}

function draw7iPoleCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f6f7f8';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#0c7c52';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 220, 220);
  ctx.fillStyle = '#ea7620';
  ctx.fillRect(58, 48, 112, 28);
  ctx.fillStyle = '#0c7c52';
  ctx.beginPath();
  ctx.moveTo(130, 76);
  ctx.lineTo(170, 76);
  ctx.lineTo(124, 204);
  ctx.lineTo(84, 204);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#cf292e';
  ctx.fillRect(62, 128, 118, 18);
  ctx.beginPath();
  ctx.arc(178, 108, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b5fa4';
  ctx.fillRect(166, 152, 24, 52);
  return c;
}

// --- Masuya Cosmetics navy square boxes & corrugated cream/tan upper fascia (t051117.jpg & t051118.jpg)
function drawMasuyaBoxRowCanvas() {
  const c = makeCanvas(512, 96);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#ede2c8';
  ctx.fillRect(0, 0, 512, 96);
  const chars = ['ま', 'す', 'や', '化', '粧', '品', '店'];
  const bw = 64;
  const gap = 8;
  const startX = (512 - (chars.length * bw + (chars.length - 1) * gap)) * 0.5;
  for (let i = 0; i < chars.length; i++) {
    const x = startX + i * (bw + gap);
    ctx.fillStyle = '#1d345e';
    ctx.fillRect(x, 12, bw, 72);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, 14, bw - 4, 68);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 44px ${JP_SANS}`;
    ctx.fillText(chars[i], x + bw * 0.5, 49);
  }
  return c;
}

function drawMasuyaStripedFasciaCanvas() {
  const c = makeCanvas(256, 192);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = (x / 16) % 2 === 0 ? '#f0ece0' : '#c6a27c';
    ctx.fillRect(x, 0, 16, 192);
  }
  return c;
}

// --- Barber pole red/white/blue spiral (t051117.jpg & t051118.jpg)
function drawBarberPoleCanvas() {
  const c = makeCanvas(128, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f8f8fa';
  ctx.fillRect(0, 0, 128, 256);
  for (let y = -128; y < 384; y += 64) {
    ctx.fillStyle = '#cf2a2a';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y + 48);
    ctx.lineTo(128, y + 66);
    ctx.lineTo(0, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1b59a8';
    ctx.beginPath();
    ctx.moveTo(0, y + 32);
    ctx.lineTo(128, y + 80);
    ctx.lineTo(128, y + 98);
    ctx.lineTo(0, y + 50);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

// ---------------------------------------------------------------------------
// Subgroup Geometry Batcher (outward CCW winding, normal-offset double signs)
// ---------------------------------------------------------------------------
class HonchoBatchBuilder {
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
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Keep strictly consistent attributes across every geometry in a bucket
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') {
        g.deleteAttribute(k);
      }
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

  /** Single-sided UV-mapped sign quad using a CanvasAtlas entry. */
  signQuad(w, h, x, y, z, uvEntry, ry = 0, rx = 0, rz = 0) {
    if (!uvEntry) return;
    this._pushTransformed(this.sign, new THREE.PlaneGeometry(w, h), x, y, z, null, rx, ry, rz, uvEntry);
  }

  /** Double-sided UV-mapped sign panel offset along its TRUE normal (fixes perpendicular blade signs!). */
  signDouble(w, h, x, y, z, uvEntry, ry = 0, halfThick = 0.03) {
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

  /** Wrapped cylinder sign (e.g. barber pole). */
  signCyl(rt, rb, h, segs, x, y, z, uvEntry, ry = 0) {
    if (!uvEntry) return;
    this._pushTransformed(
      this.sign,
      new THREE.CylinderGeometry(rt, rb, h, segs, 1, true),
      x,
      y,
      z,
      null,
      0,
      ry,
      0,
      uvEntry,
    );
  }

  /** Pitched gable roof with explicit CCW triangle winding so zero normals invert. */
  gableRoof(w, d, ridgeH, yBase, x, z, color, overhang = 0.55, ridgeAlongX = true, gableColor = null) {
    const rw = w + overhang * 2;
    const rd = d + overhang * 2;
    const makePrism = (span, depth, h, alongX, col) => {
      const shape = new THREE.Shape();
      // Strict CCW order in XY plane
      shape.moveTo(-span * 0.5, 0);
      shape.lineTo(span * 0.5, 0);
      shape.lineTo(0, h);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      g.translate(0, 0, -depth * 0.5);
      if (alongX) g.rotateY(Math.PI * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, col);
    };

    if (ridgeAlongX) {
      makePrism(rd, rw, ridgeH, true, color);
      if (gableColor) {
        makePrism(d, w, ridgeH * (d / rd), true, gableColor);
      }
      this.box(rw + 0.14, 0.26, 0.34, x, yBase + ridgeH + 0.08, z, '#2c2f34');
    } else {
      makePrism(rw, rd, ridgeH, false, color);
      if (gableColor) {
        makePrism(w, d, ridgeH * (w / rw), false, gableColor);
      }
      this.box(0.34, 0.26, rd + 0.14, x, yBase + ridgeH + 0.08, z, '#2c2f34');
    }
  }

  /** Sloped lower kawara eave (下屋庇) projecting outward from +Z face. */
  geyaEave(w, proj, drop, yTop, zWall, roofHex = '#3a3d42', fasciaHex = '#28201b', addRoundTiles = true) {
    const slopeLen = Math.hypot(proj, drop);
    const angle = Math.atan2(drop, proj);
    this.box(w, 0.16, slopeLen, 0, yTop - drop * 0.5, zWall + proj * 0.5, roofHex, 'opaque', angle);
    this.box(w, 0.22, 0.12, 0, yTop - drop - 0.04, zWall + proj + 0.02, fasciaHex);
    if (addRoundTiles) {
      const count = Math.max(4, Math.floor(w / 0.6));
      const step = w / count;
      for (let i = 0; i < count; i++) {
        const tx = -w * 0.5 + step * (i + 0.5);
        this.cyl(
          0.065,
          0.065,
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

  /** Window row helper on +Z face. */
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

  /** Window row helper on -Z (rear) face. */
  rearWindows(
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
      this.box(winW, winH, depth + 0.02, wx, yCenter, zFace - 0.015, glassCol, 'glass');
    }
  }

  /** Window row helper along +X (facingSign=+1) or -X (facingSign=-1) side wall. */
  sideWindows(
    count,
    winW,
    winH,
    spanZ,
    yCenter,
    xFace,
    facingSign = 1,
    frameCol = '#34363a',
    glassCol = '#3d5266',
    depth = 0.08,
  ) {
    const step = spanZ / count;
    for (let i = 0; i < count; i++) {
      const wz = -spanZ * 0.5 + step * (i + 0.5);
      this.box(depth, winH + 0.14, winW + 0.14, xFace, yCenter, wz, frameCol);
      this.box(depth + 0.02, winH, winW, xFace + facingSign * 0.015, yCenter, wz, glassCol, 'glass');
    }
  }

  /** Rear service door (metal/timber) with optional small rain hood on -Z wall. */
  rearServiceDoor(w, h, x, zFace, doorCol = '#585c62', frameCol = '#323438', hood = true) {
    this.box(w + 0.16, h + 0.08, 0.1, x, h * 0.5, zFace, frameCol);
    this.box(w, h, 0.12, x, h * 0.5, zFace - 0.02, doorCol, 'metal');
    if (hood) {
      this.box(w + 0.36, 0.1, 0.55, x, h + 0.08, zFace - 0.28, frameCol, 'metal');
    }
  }

  /** Horizontal cornice/floor belt band wrapping all 4 walls. */
  beltTrim(w, d, y, col = '#8c8a84', h = 0.16, proj = 0.08) {
    this.box(w + proj * 2, h, d + proj * 2, 0, y, 0, col);
  }

  /** Compact outdoor AC condenser unit. */
  acUnit(x, y, z, rotY = 0) {
    this.push(x, y, z, rotY);
    this.box(0.82, 0.62, 0.32, 0, 0.31, 0, '#d8dad6');
    this.cyl(0.22, 0.22, 0.06, 8, -0.12, 0.34, 0.16, '#3a3e42', 'metal', Math.PI * 0.5);
    this.pop();
  }

  /** Vertical rain downspout along a building corner. */
  downspout(x, z, h, col = '#5a5e62') {
    this.cyl(0.045, 0.045, h, 6, x, h * 0.5, z, col, 'metal');
  }

  finalize(materials, defaultCastShadow = true) {
    const group = new THREE.Group();
    group.name = this.name;
    const shadowCasters = [];
    const meshes = [];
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
      if (cast || tag === 'opaque') shadowCasters.push(mesh);
      group.add(mesh);
      meshes.push(mesh);
      drawCalls++;
    };

    // Only opaque hero massing casts shadows (no blanket shadow casting on trims/metals/signs)
    addBucket(this.opaque, materials.opaque, defaultCastShadow, true, 'opaque');
    addBucket(this.metal, materials.metal, false, true, 'metal');
    addBucket(this.glass, materials.glass, false, false, 'glass');
    addBucket(this.glow, materials.glow, false, false, 'glow');
    addBucket(this.sign, materials.sign, false, false, 'sign');

    return { group, shadowCasters, meshes, drawCalls };
  }
}

// ---------------------------------------------------------------------------
// Factory Export
// ---------------------------------------------------------------------------
export function createHonchoCorridor(options = {}) {
  const terrain = options.terrain || null;
  const getHeightAt =
    typeof options.getHeightAt === 'function'
      ? options.getHeightAt
      : terrain && typeof terrain.getHeightAt === 'function'
        ? (x, z) => terrain.getHeightAt(x, z)
        : () => 0;
  const shadowCullDist = Number.isFinite(options.castShadowDistance)
    ? options.castShadowDistance
    : DEFAULT_SHADOW_CULL_DIST;
  const groupCullDist = Number.isFinite(options.cullDistance)
    ? options.cullDistance
    : DEFAULT_GROUP_CULL_DIST;

  const group = new THREE.Group();
  group.name = 'HonchoCorridorHeroes';

  if (options.scene && typeof options.scene.add === 'function') {
    options.scene.add(group);
  }
  if (options.cityManager && typeof options.cityManager.registerCustomHeroIds === 'function') {
    options.cityManager.registerCustomHeroIds(HONCHO_CORRIDOR_HERO_IDS, {
      keepFootprintCollider: true,
    });
  }

  // Shared shelf-packed signage atlas
  const signAtlas = new CanvasAtlas(2048, 4, true);
  const a = signAtlas;
  const s = {
    // Sano Shinkin Bank Head Office
    shinkinPylon: a.add(drawShinkinPylonCanvas(), '#f4f7fb'),
    shinkinBoard: a.add(drawShinkinRateBoardCanvas(), '#f4f5f6'),
    shinkinFascia: a.add(
      drawSignCanvas('#1458a8', '#ffffff', '佐野信用金庫', 'SANO SHINKIN BANK　本店', { w: 512, h: 112 }),
      '#1458a8',
    ),
    shinkinDoor: a.add(
      drawSignCanvas('#1d2025', '#a8ebe2', '佐野信用金庫 本店', null, { w: 448, h: 84 }),
      '#1d2025',
    ),
    // Hosokawa Kanamono
    hosokawaFascia: a.add(
      drawSignCanvas('#35312f', '#e2be58', '細川金物店', '細川建築板金', { w: 448, h: 128, serif: true }),
      '#35312f',
    ),
    hosokawaBoard: a.add(drawHosokawaBoardCanvas(), '#d4d0c6'),
    toexBlade: a.add(
      drawVerticalSignCanvas('#1d7850', '#ffffff', ['TOEX', '東洋エクステリア'], { w: 128, h: 420 }),
      '#1d7850',
    ),
    // Watanabe Glass
    watanabeFascia: a.add(
      drawSignCanvas('#cdcac0', '#2a2826', '渡邊硝子店', 'ガラス・サッシ・建築建具', {
        w: 448,
        h: 112,
        serif: true,
      }),
      '#cdcac0',
    ),
    tostemBlade: a.add(
      drawVerticalSignCanvas('#1b8852', '#ffffff', ['TOSTEM', 'トステム'], {
        w: 128,
        h: 420,
        topBand: '#e8c424',
        topText: '★',
        topFg: '#1b8852',
        topBandFrac: 0.14,
      }),
      '#1b8852',
    ),
    ykkBlade: a.add(
      drawVerticalSignCanvas('#1862b0', '#ffffff', ['YKKap', 'アルミサッシ'], { w: 128, h: 420 }),
      '#1862b0',
    ),
    rinnaiBlade: a.add(
      drawVerticalSignCanvas('#f2f3f5', '#c82824', ['Rinnai', 'リンナイ'], {
        w: 112,
        h: 360,
        topBand: '#1d7850',
        topText: 'ガス',
        topBandFrac: 0.18,
      }),
      '#f2f3f5',
    ),
    // Kameda Paper Shop
    kamedaGold: a.add(drawKamedaGoldSignCanvas(), '#2e241e'),
    kamedaFascia: a.add(
      drawSignCanvas('#f4f2ec', '#1a1816', '（株）亀田商店', '創業1772年・紙専門店', {
        w: 512,
        h: 112,
        serif: true,
      }),
      '#f4f2ec',
    ),
    kamedaFlag: a.add(
      drawVerticalSignCanvas('#c82a24', '#fff5dc', ['和紙・紙製品'], { w: 96, h: 320, serif: true }),
      '#c82a24',
    ),
    // Seven-Eleven Honcho
    sevenFascia: a.add(drawSevenElevenFasciaCanvas(), '#f6f5f0'),
    sevenPole: a.add(draw7iPoleCanvas(), '#f6f7f8'),
    // MEN'S SHOPPE SATOH
    satohBlade: a.add(drawSatohBladeCanvas(), '#ebe4d4'),
    satohCrest: a.add(
      drawSignCanvas('#c83228', '#ffffff', '日専連', 'CREDIT CARD', { w: 160, h: 160, border: '#f4ece0' }),
      '#c83228',
    ),
    // Ashikaga Bank (historic Honcho branch)
    ashikagaPylon: a.add(
      drawVerticalSignCanvas('#1c69b8', '#ffffff', ['足利銀行'], { w: 128, h: 512, bottomMark: 'wing' }),
      '#1c69b8',
    ),
    ashikagaAtm: a.add(drawAshikagaFasciaCanvas(), '#f4f6f8'),
    ashikagaSlow: a.add(drawSignCanvas('#f2c822', '#1d2432', '最 徐 行', null, { w: 384, h: 72 }), '#f2c822'),
    // Osakaya Honten
    osakayaBoard: a.add(drawOsakayaSignCanvas(), '#18191c'),
    osakayaPoster: a.add(
      drawVerticalSignCanvas('#f3efe4', '#221d18', ['天明最中', '佐野名物'], {
        w: 128,
        h: 320,
        serif: true,
        border: '#8c7a5b',
      }),
      '#f3efe4',
    ),
    osakayaParking: a.add(drawOsakayaParkingCanvas(), '#f2eee4'),
    // Nakaya Interior Fashion & Yamamoto
    nakayaBillboard: a.add(drawNakayaBillboardCanvas(), '#b8323e'),
    nakayaFascia: a.add(drawNakayaFasciaCanvas(), '#1e2022'),
    yamamotoAwning: a.add(drawYamamotoAwningCanvas(), '#1954a6'),
    // Shibata Minoru Beauty & Kyoya Toys
    shibataSign: a.add(
      drawSignCanvas('#eff0ee', '#2b2d30', '柴田みのる美容室', null, { w: 448, h: 96, titleSize: 44 }),
      '#eff0ee',
    ),
    kyoyaSign: a.add(
      drawSignCanvas('#302b2a', '#ffe67a', 'おもちゃの京屋', 'TOYS KYOYA', { w: 384, h: 108 }),
      '#302b2a',
    ),
    kyoyaPoster: a.add(
      drawVerticalSignCanvas('#fff3c4', '#c83428', ['さのまる', '応援中!'], {
        w: 128,
        h: 256,
        border: '#e59a28',
      }),
      '#fff3c4',
    ),
    // Konuma Drapery & Naito Senbei & Kakuni
    norenKonuma: a.add(drawNorenCanvas('#f2efe8', '#24201c', 10, '小沼呉服店小沼'), '#f2efe8'),
    naitoSign: a.add(
      drawSignCanvas('#2d241e', '#f2dcb0', '内藤せんべい', '手焼煎餅・本町2895', {
        w: 448,
        h: 112,
        serif: true,
        border: '#b89448',
      }),
      '#2d241e',
    ),
    naitoNoren: a.add(drawNorenCanvas('#1e324a', '#f2efe8', 5, '内藤せんべ'), '#1e324a'),
    kakuniNoren: a.add(drawNorenCanvas('#2d3e52', '#f2efe8', 5, 'カクニ蔵'), '#2d3e52'),
    // Masuya Cosmetics
    masuyaBoxes: a.add(drawMasuyaBoxRowCanvas(), '#1d345e'),
    masuyaStripes: a.add(drawMasuyaStripedFasciaCanvas(), '#ede2c8'),
    masuyaAwning: a.add(
      drawSignCanvas('#189898', '#ffffff', 'ますや・大川', 'Kanebo / COSMETICS', { w: 448, h: 112 }),
      '#189898',
    ),
    // Barber Tamakawa
    tamakawaAwning: a.add(
      drawSignCanvas('#e8842a', '#ffffff', 'タ マ カ ワ', 'BARBER SHOP', { w: 384, h: 112 }),
      '#e8842a',
    ),
    tamakawaSign: a.add(
      drawSignCanvas('#f2f4f2', '#267856', '理容タマカワ', null, { w: 256, h: 128, border: '#267856' }),
      '#f2f4f2',
    ),
    barberPole: a.add(drawBarberPoleCanvas(), '#f8f8fa'),
    // Package Hatsuya
    hatsuyaBlade: a.add(
      drawVerticalSignCanvas('#e8e8e6', '#c83428', ['パッケージ', '初谷'], {
        w: 128,
        h: 420,
        topBand: '#28527a',
        topText: '包装資材',
        topBandFrac: 0.14,
        border: '#6c7278',
      }),
      '#e8e8e6',
    ),
    dreamHouse: a.add(
      drawVerticalSignCanvas('#e5ca34', '#22201c', ['ドリームハウス'], { w: 96, h: 320, border: '#9c7c18' }),
      '#e5ca34',
    ),
  };

  const signMat = signAtlas.build({
    roughness: 0.54,
    metalness: 0.04,
    emissive: 0xffffff,
    useEmissiveMap: true,
    emissiveIntensity: 0.06,
    side: THREE.FrontSide,
  });

  const materials = {
    opaque: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.04,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.3,
      metalness: 0.72,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.09,
      metalness: 0.38,
      emissive: 0x1e2c3a,
      emissiveIntensity: 0.05,
    }),
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0xfff0cc,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    }),
    sign: signMat,
  };

  const eastB = new HonchoBatchBuilder('HonchoEast', signAtlas);
  const westB = new HonchoBatchBuilder('HonchoWest', signAtlas);
  const otakeB = new HonchoBatchBuilder('HonchoOtake', signAtlas);

  // =========================================================================
  // EAST HONCHO SUBGROUP (id=60, 227, 391, 576, 389, 644, 45, 721, 114, 1342, 1879, 955, 1260, 1841, 803)
  // =========================================================================

  // 1. id=60 (+ 5211) 佐野信用金庫 本店 — EXACT BldA width + south parking lot + street-edge pylon!
  {
    const sp = SPEC_BY_ID.get(60);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 16.8m (zero overflow into id=227!)
    const d = sp.d; // 34.0m
    const h = sp.h; // 19.0m
    b.push(sp.cx, y, sp.cz, sp.yaw);

    // 5F pale pinkish-grey ceramic mosaic tile tower (#c8bbc0), sunk -SINK below grade
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, -1.5, '#c8bbc0');
    // 4 continuous blue-glass ribbon window bands (2F–5F) with crisp white spandrels
    for (const wy of [6.4, 9.8, 13.2, 16.6]) {
      b.box(w + 0.16, 0.26, d + 0.16, 0, wy + 0.92, -1.5, '#f0f2f5');
      b.box(w + 0.16, 0.26, d + 0.16, 0, wy - 0.92, -1.5, '#f0f2f5');
      b.box(w + 0.12, 1.56, d + 0.12, 0, wy, -1.5, '#3b6488', 'glass');
      // Vertical silver mullions along south, north (rear), east & west faces
      for (let i = -3; i <= 3; i++) {
        b.box(0.12, 1.62, 0.18, i * 2.3, wy, d * 0.5 - 1.44, '#e4e8ec', 'metal');
        b.box(0.12, 1.62, 0.18, i * 2.3, wy, -d * 0.5 - 1.56, '#e4e8ec', 'metal');
      }
      for (let i = -6; i <= 6; i++) {
        b.box(0.18, 1.62, 0.12, -w * 0.5 - 0.06, wy, -1.5 + i * 2.3, '#e4e8ec', 'metal');
        b.box(0.18, 1.62, 0.12, w * 0.5 + 0.06, wy, -1.5 + i * 2.3, '#e4e8ec', 'metal');
      }
    }
    // Upper tower fascia signage on south (+Z), east (+X), and west (-X) faces
    b.signQuad(9.6, 1.55, 0, h - 0.9, d * 0.5 - 1.35, s.shinkinFascia);
    b.signQuad(9.6, 1.55, w * 0.5 + 0.15, h - 0.9, 6.0, s.shinkinFascia, Math.PI * 0.5);
    b.signQuad(9.6, 1.55, -w * 0.5 - 0.15, h - 0.9, 6.0, s.shinkinFascia, -Math.PI * 0.5);
    // Rear service entrance & equipment bay on north wall (-Z)
    b.rearServiceDoor(2.2, 2.35, -3.6, -d * 0.5 - 1.54, '#50565e', '#32363c', true);
    b.rearWindows(3, 2.0, 1.3, 10.5, 2.2, -d * 0.5 - 1.54, '#484e54', '#334e66');

    // 1F banking hall podium (w=17.0 stops cleanly at x_max=-403.70, zero collision with id=227!)
    b.box(17.0, 4.2 + SINK, 7.0, 0.0, (4.2 - SINK) * 0.5, 15.0, '#c8bbc0');
    // 2F SE cylindrical rotunda tucked to x_local=+5.0, r=3.0 (x_max=-404.20!)
    b.cyl(3.0, 3.0, 8.2 + SINK, 16, 5.0, (8.2 - SINK) * 0.5, 14.8, '#c8bbc0');
    b.cyl(3.06, 3.06, 1.55, 16, 5.0, 6.2, 14.8, '#3b6488', 'glass');
    b.cyl(3.12, 3.12, 0.28, 16, 5.0, 7.12, 14.8, '#f0f2f5');

    // Left-center dark-charcoal rounded entrance canopy under main tower (matches t051114.jpg!)
    b.box(9.8, 0.82, 2.0, -1.2, 3.65, 18.8, '#2b2e33');
    b.cyl(1.0, 1.0, 0.82, 12, -6.1, 3.65, 18.8, '#2b2e33');
    b.cyl(1.0, 1.0, 0.82, 12, 3.7, 3.65, 18.8, '#2b2e33');
    b.signQuad(7.4, 0.64, -1.2, 3.65, 19.86, s.shinkinDoor);
    // Automatic sliding glass doors & poster display window
    b.box(8.8, 3.05, 0.18, -1.2, 1.52, 18.54, '#2b3e4e', 'glass');
    // West 1F window bays facing 星宮神社 表参道
    b.sideWindows(3, 2.2, 1.8, 12.0, 1.9, -w * 0.5 - 0.04, -1, '#40464e', '#324d64');
    // Rooftop mechanical penthouse
    b.box(7.2, 2.8, 6.8, -1.8, h + 1.4, -4.5, '#b4a8ad');
    b.pop();

    // Paved south customer parking lot (z=268.9..287.5) with lines, wheel stops & low curbs
    const lotY = getHeightAt(-412.2, 278.0);
    b.push(-412.2, lotY, 278.2, 0);
    b.box(17.2, 0.08, 18.6, 0, 0.03, 0, '#5a5f66');
    // Crisp white parking stall lines (left & right bays matching t051114.jpg)
    for (const lx of [-6.0, -3.2, -0.4, 3.6, 6.4]) {
      b.box(0.11, 0.02, 5.2, lx, 0.08, -5.2, '#e6e8ec');
    }
    for (const wx of [-4.6, -1.8, 5.0]) {
      b.box(1.5, 0.14, 0.22, wx, 0.12, -7.2, '#d4d6da');
    }
    // Low stone sidewalk planter curbs framing driveway entrance (SW & SE)
    b.box(5.6, 0.44, 1.2, -5.8, 0.22, 8.2, '#b0b2ae');
    b.box(4.8, 0.44, 1.2, 5.8, 0.22, 8.2, '#b0b2ae');
    for (const sx of [-7.4, -5.8, -4.2, 4.4, 5.9, 7.2]) {
      b.sphere(0.56, 8, 6, sx, 0.62, 8.2, '#3a5d32', 'opaque', 1.25, 0.62, 0.85);
    }
    // Low clipped boxwood/hedge line along east border (x≈-404.05, clear of id=227 at -403.50!)
    for (let hz = -8.2; hz <= 6.2; hz += 1.9) {
      b.box(0.75, 1.15, 1.82, 8.15, 0.62, hz, '#34542d');
    }
    b.pop();

    // Street-edge blue vertical 佐野信用金庫 pylon sign (world x=-420.2, z=285.2) — E/W facing!
    const pyY = getHeightAt(SHINKIN_PYLON.x, SHINKIN_PYLON.z);
    b.push(SHINKIN_PYLON.x, pyY, SHINKIN_PYLON.z, 0);
    b.box(0.46, 0.75, 1.62, 0, 0.37, 0, '#9ea4aa');
    b.cyl(0.14, 0.16, 10.2, 8, 0, 5.1, 0, '#7c8288', 'metal');
    b.box(0.44, 7.2, 1.56, 0, 6.9, 0, '#f4f7fb');
    // Double-sided perpendicular to road so visible looking West from ?x=-415&z=296&yaw=-1.52 & East!
    b.signDouble(1.48, 7.0, 0, 6.9, 0, s.shinkinPylon, Math.PI * 0.5, 0.25);
    b.pop();

    // SE sidewalk-edge loan rate billboard (world x=-405.8, z=285.5, matching t051114.jpg)
    const bdY = getHeightAt(SHINKIN_RATE_BOARD.x, SHINKIN_RATE_BOARD.z);
    b.push(SHINKIN_RATE_BOARD.x, bdY, SHINKIN_RATE_BOARD.z, 0);
    b.cyl(0.08, 0.08, 1.2, 6, -1.6, 0.6, 0, '#6a7076', 'metal');
    b.cyl(0.08, 0.08, 1.2, 6, 1.6, 0.6, 0, '#6a7076', 'metal');
    b.box(4.8, 2.05, 0.18, 0, 1.85, 0, '#404850');
    b.signDouble(4.62, 1.92, 0, 1.85, 0, s.shinkinBoard, 0, 0.11);
    b.pop();
  }

  // 2. id=227 細川金物店（細川建築板金）— clamped w=8.6, flush south streetline z=285.47 (t051113.jpg!)
  {
    const sp = SPEC_BY_ID.get(227);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 8.6
    const d = sp.d; // 30.9
    const h = sp.h; // 7.8
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // Front 16m dark charcoal-bronze 2F showroom (flush south edge at local +15.45 -> world z=285.47!)
    b.box(w, h + SINK, 16.0, 0, (h - SINK) * 0.5, d * 0.5 - 8.0, '#35312f');
    // Rear 14.9m corrugated silver sheet-metal warehouse (seen behind Shinkin in t051114.jpg!)
    b.box(w - 0.12, 6.8 + SINK, 14.9, 0, (6.8 - SINK) * 0.5, -d * 0.5 + 7.45, '#aeb4ba', 'opaque');
    b.box(w, 0.24, 15.2, 0, 6.88, -d * 0.5 + 7.45, '#7e848a', 'metal', 0.04, 0, 0);
    // Side/rear warehouse ribs, clerestory windows, rear shutter & downspout
    for (let rz = -d * 0.5 + 1.5; rz < -0.5; rz += 2.6) {
      b.box(0.08, 6.4, 0.1, -w * 0.5 + 0.04, 3.2, rz, '#8e949a', 'metal');
      b.box(0.08, 6.4, 0.1, w * 0.5 - 0.04, 3.2, rz, '#8e949a', 'metal');
    }
    b.sideWindows(2, 1.5, 0.85, 8.5, 5.2, -w * 0.5 + 0.04, -1, '#585e64', '#384652');
    b.sideWindows(2, 1.5, 1.15, 8.5, 5.2, w * 0.5 + 0.02, 1, '#484038', '#384652');
    b.rearServiceDoor(3.2, 2.8, 0, -d * 0.5 - 0.02, '#686e74', '#404448', true);
    b.downspout(-w * 0.5 + 0.12, -d * 0.5 + 0.12, 6.8, '#5c6066');
    // Full-width dark bronze vertical aluminum louver screen on 2F south facade
    for (let i = -11; i <= 11; i++) {
      b.box(0.1, 3.45, 0.2, i * 0.36, 5.85, d * 0.5 + 0.12, '#483f38', 'metal');
    }
    b.signQuad(6.2, 1.55, 0, 5.85, d * 0.5 + 0.26, s.hosokawaFascia);
    // 1F glazed storefront & concrete forecourt apron
    b.box(w - 1.0, 3.15, 0.14, 0, 1.58, d * 0.5 + 0.06, '#2f3d48', 'glass');
    b.box(w, 0.09, 3.1, 0, 0.04, d * 0.5 + 1.55, '#bcbab4');
    // Iconic 3-tier weathered wooden signboard & green TOEX blade sign at SW forecourt corner!
    b.box(2.7, 3.25, 0.18, -2.15, 1.75, d * 0.5 + 1.85, '#3c342e');
    b.signDouble(2.58, 3.12, -2.15, 1.75, d * 0.5 + 1.85, s.hosokawaBoard, 0, 0.12);
    b.cyl(0.06, 0.06, 4.4, 6, -3.75, 2.2, d * 0.5 + 1.85, '#5a6066', 'metal');
    b.box(0.18, 3.2, 0.92, -3.75, 3.1, d * 0.5 + 1.85, '#1d7850');
    b.signDouble(0.88, 3.1, -3.75, 3.1, d * 0.5 + 1.85, s.toexBlade, Math.PI * 0.5, 0.12);
    b.pop();
  }

  // 3. id=391 渡邊硝子店（Tostem・YKK ap）— NEW! (t051112.jpg, t051113.jpg)
  {
    const sp = SPEC_BY_ID.get(391);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 7.9
    const d = sp.d; // 31.2
    const h = sp.h; // 7.2
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // 2F light warm-grey mortar kanban-kenchiku main block + rear workshop
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#c8c5bc');
    b.box(w + 0.16, 0.42, 0.42, 0, h + 0.08, d * 0.5, '#9c9990');
    b.beltTrim(w, d, 3.45, '#9d9a92', 0.18, 0.07);
    // Side & rear workshop windows, rear service door, AC unit & downspout
    b.sideWindows(3, 1.5, 1.15, 20.0, 5.1, -w * 0.5 - 0.02, -1, '#4c4e50', '#384652');
    b.sideWindows(3, 1.5, 1.15, 20.0, 5.1, w * 0.5 + 0.02, 1, '#4c4e50', '#384652');
    b.rearWindows(2, 1.4, 1.1, 4.8, 5.0, -d * 0.5 - 0.02, '#4c4e50', '#384652');
    b.rearServiceDoor(1.8, 2.3, -1.2, -d * 0.5 - 0.02, '#6c7074', '#404244', true);
    b.acUnit(1.8, 0.05, -d * 0.5 - 0.25, Math.PI);
    b.downspout(w * 0.5 - 0.08, -d * 0.5 - 0.06, h, '#6a6d70');
    // Upper weathered fascia reading 渡邊硝子店
    b.signQuad(w - 0.5, 1.38, 0, 6.25, d * 0.5 + 0.12, s.watanabeFascia);
    // 2F wide sliding sash window with horizontal security louver
    b.windowRow(1, w - 2.2, 1.65, w - 2.0, 4.75, d * 0.5 + 0.06, '#484a4d', '#3a4a56');
    b.box(w - 1.8, 0.12, 0.16, 0, 4.08, d * 0.5 + 0.12, '#6c7074', 'metal');
    // Open 1F workshop bay displaying angled plywood/glass sash sheets (t051112.jpg!)
    b.box(w - 0.8, 3.05, 0.12, 0, 1.52, d * 0.5 + 0.02, '#2d2b28');
    for (let i = 0; i < 6; i++) {
      b.box(
        0.55,
        2.05,
        0.08,
        -2.4 + i * 0.65,
        1.02,
        d * 0.5 + 0.25,
        i % 2 === 0 ? '#d8cba8' : '#b8c4cc',
        'opaque',
        -0.14,
      );
    }
    // Iconic vertical blade signs matching t051112.jpg: YKK ap (SW), TOSTEM (SE), Rinnai (east edge)
    b.box(0.18, 3.4, 0.92, -w * 0.5 + 0.35, 4.85, d * 0.5 + 0.72, '#1862b0');
    b.signDouble(0.88, 3.3, -w * 0.5 + 0.35, 4.85, d * 0.5 + 0.72, s.ykkBlade, Math.PI * 0.5, 0.12);
    b.box(0.18, 3.8, 0.98, w * 0.5 - 0.35, 4.65, d * 0.5 + 0.78, '#1b8852');
    b.signDouble(0.94, 3.7, w * 0.5 - 0.35, 4.65, d * 0.5 + 0.78, s.tostemBlade, Math.PI * 0.5, 0.12);
    b.box(0.16, 2.8, 0.78, w * 0.5 - 0.05, 4.95, d * 0.5 + 1.55, '#f2f3f5');
    b.signDouble(0.74, 2.7, w * 0.5 - 0.05, 4.95, d * 0.5 + 1.55, s.rinnaiBlade, Math.PI * 0.5, 0.1);
    b.pop();
  }

  // 4. id=576 （株）亀田商店（紙専門店・1772年創業）— t051112.jpg!
  {
    const sp = SPEC_BY_ID.get(576);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 12.5
    const d = sp.d; // 15.7
    const h = sp.h; // 7.8
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ece7dc');
    // Dark espresso top parapet band & red-brown vertical brick west pier
    b.box(w + 0.14, 1.18, d + 0.14, 0, h - 0.32, 0, '#3a2c24');
    b.box(0.45, h, 0.42, -w * 0.5 + 0.22, h * 0.5, d * 0.5 + 0.04, '#5c3c30');
    b.beltTrim(w, d, 3.6, '#c8beae', 0.16, 0.06);
    // Side & rear windows + service entry
    b.sideWindows(2, 1.6, 1.2, 9.5, 5.2, -w * 0.5 - 0.02, -1, '#3a2c24', '#384652');
    b.sideWindows(2, 1.6, 1.2, 9.5, 5.2, w * 0.5 + 0.02, 1, '#3a2c24', '#384652');
    b.rearWindows(3, 1.5, 1.15, 8.8, 5.2, -d * 0.5 - 0.02, '#3a2c24', '#384652');
    b.rearServiceDoor(1.6, 2.2, 2.5, -d * 0.5 - 0.02, '#62564c', '#3a2c24', true);
    // Massive dark vertical louvered screen centered with raised gold 紙 emblem!
    b.box(w - 1.4, 2.95, 0.22, 0, 5.45, d * 0.5 + 0.06, '#2e241e');
    b.signQuad(2.65, 2.65, 0, 5.45, d * 0.5 + 0.21, s.kamedaGold);
    // White 1F fascia reading （株）亀田商店 over 3-bay grey roller shutters
    b.signQuad(w - 1.0, 1.08, 0, 3.35, d * 0.5 + 0.14, s.kamedaFascia);
    b.box(w - 2.2, 2.75, 0.14, -0.4, 1.38, d * 0.5 + 0.06, '#7e8286', 'metal');
    // Subtle vertical red paper shop flag at SE corner
    b.cyl(0.03, 0.03, 2.8, 5, w * 0.5 - 0.65, 1.4, d * 0.5 + 0.65, '#d4d6d8', 'metal');
    b.signDouble(0.56, 1.8, w * 0.5 - 0.35, 1.85, d * 0.5 + 0.65, s.kamedaFlag, 0, 0.03);
    b.pop();
  }

  // 5. id=389 セブン-イレブン 佐野本町店 — clamped w=9.4 (zero overlap with id=576!)
  {
    const sp = SPEC_BY_ID.get(389);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 9.4
    const d = sp.d; // 16.0
    const h = sp.h; // 4.2
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#f2f1ec');
    // Subtle dark base plinth & wrap-around accent band on west/rear walls
    b.box(w + 0.08, 0.48, d + 0.08, 0, 0.24, 0, '#7c7e80');
    b.box(w + 0.08, 0.32, d + 0.08, 0, 3.62, 0, '#1b7c54');
    b.rearServiceDoor(1.2, 2.15, -2.0, -d * 0.5 - 0.02, '#a4a8ac', '#585c60', true);
    b.acUnit(1.6, 0.05, -d * 0.5 - 0.24, Math.PI);
    b.acUnit(2.8, 0.05, -d * 0.5 - 0.24, Math.PI);
    b.signQuad(w + 0.06, 1.12, 0, 3.62, d * 0.5 + 0.1, s.sevenFascia);
    b.signQuad(d * 0.65, 1.12, w * 0.5 + 0.1, 3.62, 0, s.sevenFascia, Math.PI * 0.5);
    b.box(w - 1.4, 2.75, 0.14, 0, 1.38, d * 0.5 + 0.06, '#486070', 'glass');
    // Freestanding 7&i pole sign near SE corner of apron
    b.cyl(0.11, 0.13, 6.2, 8, w * 0.5 - 0.6, 3.1, d * 0.5 + 2.4, '#8c9298', 'metal');
    b.box(1.5, 1.5, 0.28, w * 0.5 - 0.6, 6.3, d * 0.5 + 2.4, '#f6f7f8');
    b.signDouble(1.42, 1.42, w * 0.5 - 0.6, 6.3, d * 0.5 + 2.4, s.sevenPole, 0, 0.16);
    b.pop();
  }

  // 6. id=644 MEN'S SHOPPE SATOH — NEW! (t051101, t051104, t051105, t051106, t051109.jpg!)
  {
    const sp = SPEC_BY_ID.get(644);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 9.4
    const d = sp.d; // 21.4
    const h = sp.h; // 7.6
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // 1F pale cream plaster base sunk below grade
    b.box(w, 3.6 + SINK, d, 0, (3.6 - SINK) * 0.5, 0, '#e8e2d6');
    // 2F weathered dark horizontal wooden clapboard upper story
    b.box(w + 0.08, 4.0, d + 0.08, 0, 5.6, 0, '#4e4135');
    for (let cy = 3.9; cy <= 7.4; cy += 0.35) {
      b.box(w + 0.14, 0.06, 0.08, 0, cy, d * 0.5 + 0.05, '#3b3026');
      b.box(0.08, 0.06, d + 0.14, -w * 0.5 - 0.05, cy, 0, '#3b3026');
      b.box(0.08, 0.06, d + 0.14, w * 0.5 + 0.05, cy, 0, '#3b3026');
      b.box(w + 0.14, 0.06, 0.08, 0, cy, -d * 0.5 - 0.05, '#3b3026');
    }
    // Side & rear windows + rear service door facing back alley
    b.box(0.14, 1.05, 1.05, -w * 0.5 - 0.05, 1.85, d * 0.5 - 4.8, '#3a322c');
    b.box(0.18, 0.85, 0.85, -w * 0.5 - 0.06, 1.85, d * 0.5 - 4.8, '#28323a', 'glass');
    b.sideWindows(3, 1.35, 1.25, 15.0, 5.45, -w * 0.5 - 0.05, -1, '#322922', '#2b3842');
    b.sideWindows(3, 1.35, 1.25, 15.0, 5.45, w * 0.5 + 0.05, 1, '#322922', '#2b3842');
    b.rearWindows(2, 1.4, 1.2, 5.6, 5.45, -d * 0.5 - 0.05, '#322922', '#2b3842');
    b.rearServiceDoor(1.1, 2.05, 1.8, -d * 0.5 - 0.03, '#4e4238', '#2e261f', true);
    b.downspout(-w * 0.5 - 0.06, -d * 0.5 + 0.15, h, '#464a4e');
    // Iconic arched green-framed brick-base display window on SW corner (t051109.jpg!)
    b.box(1.55, 0.78, 0.24, -w * 0.5 + 1.35, 0.42, d * 0.5 + 0.08, '#965642');
    b.box(1.38, 1.55, 0.22, -w * 0.5 + 1.35, 1.52, d * 0.5 + 0.08, '#2f6a48');
    b.cyl(
      0.69,
      0.69,
      0.22,
      12,
      -w * 0.5 + 1.35,
      2.3,
      d * 0.5 + 0.08,
      '#2f6a48',
      'opaque',
      Math.PI * 0.5,
      0,
      0,
      0,
      Math.PI,
    );
    b.box(1.12, 1.42, 0.25, -w * 0.5 + 1.35, 1.52, d * 0.5 + 0.1, '#2a3942', 'glass');
    // Rolled corrugated metal shutter on south face (+Z)
    b.box(4.6, 2.65, 0.14, 1.5, 1.32, d * 0.5 + 0.06, '#a8a298', 'metal');
    // Red 日専連 credit card plate near SW corner
    b.signQuad(0.75, 0.75, -w * 0.5 + 1.35, 3.15, d * 0.5 + 0.16, s.satohCrest);
    // Iconic hanging cream blade sign 'ESTAB. 1923 MEN'S SHOPPE SATOH' above SW corner!
    b.box(0.2, 2.15, 1.72, -w * 0.5 - 0.55, 5.25, d * 0.5 - 0.9, '#ebe4d4');
    b.signDouble(1.66, 2.06, -w * 0.5 - 0.55, 5.25, d * 0.5 - 0.9, s.satohBlade, Math.PI * 0.5, 0.13);
    b.pop();
  }

  // 7. id=45 足利銀行 佐野支店（本町旧店舗）— t051101 & t051102.jpg, bike shelter tucked inside!
  {
    const sp = SPEC_BY_ID.get(45);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 23.2
    const d = sp.d; // 18.0
    const h = sp.h; // 8.8
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, -3.0, '#eceef0');
    b.box(w + 0.22, 0.35, d + 0.22, 0, h + 0.16, -3.0, '#b5b8bc');
    const numWins = 12;
    const winSpan = w - 2.0;
    const winStep = winSpan / numWins;
    for (let i = 0; i <= numWins; i++) {
      b.box(0.32, 3.35, 0.5, -winSpan * 0.5 + i * winStep, 6.25, d * 0.5 - 2.95, '#f2f4f6');
    }
    b.windowRow(numWins, winStep - 0.38, 2.9, winSpan, 6.25, d * 0.5 - 3.05, '#3c3a35', '#524e45', 0.14);
    b.box(w + 0.32, 0.72, 0.52, 0, 8.25, d * 0.5 - 2.9, '#f0f2f5');
    b.box(w + 0.32, 0.85, 0.52, 0, 4.35, d * 0.5 - 2.9, '#e7eaee');
    // Side & rear windows + horizontal stone cornice wraps so non-street walls are detailed
    b.box(w + 0.28, 0.55, d + 0.28, 0, 4.35, -3.0, '#dfe3e8');
    b.sideWindows(4, 2.1, 2.35, 13.5, 6.25, -w * 0.5 - 0.02, -1, '#3c3a35', '#4c545c');
    b.sideWindows(4, 2.1, 2.35, 13.5, 6.25, w * 0.5 + 0.02, 1, '#3c3a35', '#4c545c');
    b.rearWindows(5, 2.4, 2.2, 18.0, 6.25, -d * 0.5 - 3.02, '#3c3a35', '#4c545c');
    b.rearServiceDoor(2.0, 2.3, -4.5, -d * 0.5 - 3.02, '#626870', '#383c42', true);
    b.box(w - 6.5, 3.45, 0.16, -0.5, 1.72, d * 0.5 - 3.25, '#3b4a56', 'glass');
    b.box(6.4, 0.42, 2.35, -0.8, 3.45, d * 0.5 - 1.9, '#9ba2a8', 'metal');
    for (const sx of [-5.2, -3.8, 3.2, 4.6, 6.0]) {
      b.sphere(0.55, 8, 6, sx, 0.52, d * 0.5 - 1.4, '#365830', 'opaque', 1.1, 0.75, 1.0);
    }
    // West 1F ATM annex + crisp white 足利銀行 fascia
    b.box(6.2, 4.1 + SINK, 6.0, -w * 0.5 + 3.1, (4.1 - SINK) * 0.5, d * 0.5 + 0.4, '#eceef0');
    b.signQuad(5.2, 1.04, -w * 0.5 + 3.1, 3.42, d * 0.5 + 3.48, s.ashikagaAtm);
    b.box(4.6, 2.45, 0.14, -w * 0.5 + 3.1, 1.24, d * 0.5 + 3.43, '#3c5264', 'glass');
    // Arched bike shelter shifted +1.1m inside x=-337.2 (ZERO overlap with id=644!)
    b.cyl(
      1.15,
      1.15,
      4.0,
      10,
      -w * 0.5 + 0.9,
      2.25,
      d * 0.5 + 2.6,
      '#b8c8d4',
      'glass',
      0,
      0,
      Math.PI * 0.5,
      0,
      Math.PI,
    );
    for (const pz of [d * 0.5 + 1.1, d * 0.5 + 4.1]) {
      b.cyl(0.04, 0.04, 2.25, 6, -w * 0.5 + 0.9, 1.12, pz, '#9aa2aa', 'metal');
    }
    // East drive-through portal with bright yellow 最徐行 bar
    b.box(4.6, 3.2, 1.2, w * 0.5 - 2.6, 1.6, d * 0.5 - 3.0, '#1f2326');
    b.box(4.7, 0.48, 0.22, w * 0.5 - 2.6, 3.28, d * 0.5 - 2.35, '#f2c822');
    b.signQuad(4.3, 0.46, w * 0.5 - 2.6, 3.28, d * 0.5 - 2.22, s.ashikagaSlow);
    // Tall royal-blue vertical 足利銀行 pylon sign oriented E/W perpendicular to road
    const px = -w * 0.5 + 1.2;
    const pz = d * 0.5 + 7.2;
    b.cyl(0.14, 0.16, 9.4, 8, px, 4.6, pz, '#626870', 'metal');
    b.box(0.42, 6.2, 1.55, px, 6.8, pz, '#1c69b8');
    b.signDouble(1.48, 6.0, px, 6.8, pz, s.ashikagaPylon, Math.PI * 0.5, 0.24);
    b.pop();
  }

  // 8. id=721 佐野御菓子司 大坂屋本店 — clamped w=8.6, d=20.5 (zero overlap with 601 or 1541!)
  {
    const sp = SPEC_BY_ID.get(721);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 8.6
    const d = sp.d; // 20.5
    const h = sp.h; // 7.6
    b.push(sp.cx, y, sp.cz, sp.yaw); // Faces NORTH (-Z) onto 例幣使街道!
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#3a332d');
    for (let i = -11; i <= 11; i++) {
      b.box(0.08, 2.85, 0.09, i * 0.34, 5.65, d * 0.5 + 0.06, '#4d433b');
    }
    b.gableRoof(w, d, 2.25, h, 0, 0, '#44484e', 0.45, true, '#3a332d');
    b.geyaEave(w, 1.25, 0.78, 4.15, d * 0.5, '#46494f', '#2b2520', true);
    b.beltTrim(w, d, 3.25, '#e6e4dc', 0.26, 0.04);
    // Side & rear windows + rear service door
    b.sideWindows(2, 1.6, 1.25, 11.5, 5.3, -w * 0.5 - 0.02, -1, '#28201a', '#35444e');
    b.sideWindows(2, 1.6, 1.25, 11.5, 5.3, w * 0.5 + 0.02, 1, '#28201a', '#35444e');
    b.rearWindows(2, 1.6, 1.25, 5.4, 5.3, -d * 0.5 - 0.02, '#28201a', '#35444e');
    b.rearServiceDoor(1.4, 2.1, -1.6, -d * 0.5 - 0.02, '#4c3e32', '#28201a', true);
    b.box(w, 0.62, 0.14, 0, 3.25, d * 0.5 + 0.04, '#e6e4dc');
    for (let i = -2; i <= 2; i++) {
      b.cyl(0.09, 0.09, 0.05, 8, i * 1.4, 3.12, d * 0.5 + 0.52, '#fff0c8', 'glow');
    }
    // Arched black lacquer & gold signboard
    b.box(5.4, 2.02, 0.24, 0, 4.95, d * 0.5 + 0.56, '#1e2024', 'opaque', -0.14);
    b.cyl(
      2.7,
      2.7,
      0.24,
      16,
      0,
      5.82,
      d * 0.5 + 0.44,
      '#1e2024',
      'opaque',
      Math.PI * 0.5 - 0.14,
      0,
      0,
      0,
      Math.PI,
    );
    b.signQuad(5.0, 1.92, 0, 5.0, d * 0.5 + 0.7, s.osakayaBoard, 0, -0.14);
    // Stone threshold & lattice glass storefront
    b.box(w - 0.2, 0.14, 1.1, 0, 0.07, d * 0.5 + 0.55, '#a8a49c');
    b.box(w - 1.2, 2.75, 0.1, 0, 1.38, d * 0.5 + 0.04, '#3e5964', 'glass');
    for (const lx of [-1.9, -1.25, -0.6, 0, 0.6, 1.25, 1.9]) {
      b.box(0.09, 2.72, 0.15, lx, 1.38, d * 0.5 + 0.09, '#5c402c');
    }
    b.signQuad(0.76, 1.82, -2.85, 1.52, d * 0.5 + 0.14, s.osakayaPoster);
    b.signQuad(0.76, 1.82, 2.85, 1.52, d * 0.5 + 0.14, s.osakayaPoster);
    b.box(0.78, 1.06, 0.16, w * 0.5 - 0.95, 0.54, d * 0.5 + 0.92, '#dcd8cf');
    b.signQuad(0.74, 0.98, w * 0.5 - 0.95, 0.56, d * 0.5 + 1.02, s.osakayaParking);
    b.pop();
  }

  // 9. id=114 中屋インテリアファッション（Nakaya）— NEW! FACES EAST (+X) onto 江戸街道! (t051110.jpg!)
  {
    const sp = SPEC_BY_ID.get(114);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 19.8 (local N-S storefront width)
    const d = sp.d; // 23.8 (local E-W depth)
    const h = sp.h; // 7.6
    b.push(sp.cx, y, sp.cz, sp.yaw); // yaw=+PI/2 -> local +Z faces EAST (+X)
    // Deep boxy charcoal/black main facade with dark textured parapet
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#232528');
    // Slight concrete coping cap along top parapet edge
    b.box(w + 0.2, 0.28, d + 0.2, 0, h + 0.12, 0, '#444648');
    // Wrap brick plinth & side/rear architectural details (loading shutter, windows, seams)
    b.box(w + 0.1, 0.58, d + 0.1, 0, 0.29, 0, '#6a382e');
    b.beltTrim(w, d, 3.65, '#3b3e42', 0.16, 0.06);
    b.sideWindows(3, 1.8, 1.15, 16.0, 5.4, -w * 0.5 - 0.02, -1, '#3a3d42', '#34424e');
    b.sideWindows(3, 1.8, 1.15, 16.0, 5.4, w * 0.5 + 0.02, 1, '#3a3d42', '#34424e');
    b.rearServiceDoor(3.6, 2.8, -3.5, -d * 0.5 - 0.02, '#6c7074', '#383a3e', true);
    b.rearWindows(2, 2.0, 1.2, 8.0, 5.3, -d * 0.5 - 0.02, '#3a3d42', '#34424e');
    b.downspout(w * 0.5 - 0.12, -d * 0.5 - 0.05, h, '#484c50');
    // Iconic protruding red-cream-yellow-cream-red striped 3D billboard!
    b.box(7.8, 3.35, 0.85, 0, 5.45, d * 0.5 + 0.42, '#b8323e');
    b.signQuad(7.72, 3.28, 0, 5.45, d * 0.5 + 0.88, s.nakayaBillboard);
    // Crisp white lettering fascia: 'INTERIOR FASHION Nakaya'
    b.signQuad(13.8, 1.38, 0, 3.45, d * 0.5 + 0.14, s.nakayaFascia);
    // Recessed open 1F display arcade supported by red-brown brick piers!
    b.box(w - 0.6, 2.75, 0.16, 0, 1.38, d * 0.5 - 1.25, '#3b4a56', 'glass');
    b.box(w - 0.8, 2.75, 0.12, 0, 1.38, d * 0.5 - 1.45, '#d4cfc4');
    // Red-brown brick arcade piers along streetfront
    for (const px of [-w * 0.5 + 0.45, -3.4, 3.4, w * 0.5 - 0.45]) {
      b.box(0.68, 2.95, 0.68, px, 1.48, d * 0.5 - 0.12, '#7c4134');
    }
    // Brick plinth under side display windows
    b.box(6.0, 0.62, 0.35, -6.5, 0.31, d * 0.5 - 0.12, '#7c4134');
    b.box(6.0, 0.62, 0.35, 6.5, 0.31, d * 0.5 - 0.12, '#7c4134');
    b.box(w - 0.4, 0.18, 1.5, 0, 2.86, d * 0.5 - 0.6, '#d8dad8');
    b.pop();
  }

  // 10. id=1342 園芸用品・農業資材 やまもと — NEW! FACES EAST (+X) onto 江戸街道! (t051110.jpg!)
  {
    const sp = SPEC_BY_ID.get(1342);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 8.0 (N-S width)
    const d = sp.d; // 18.8 (E-W depth)
    const h = sp.h; // 6.6
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#5a5048');
    b.gableRoof(w, d, 1.85, h, 0, 0, '#3e4246', 0.42, true, '#4e453e');
    // Side/rear timber belt, windows & rear service door
    b.beltTrim(w, d, 3.2, '#423932', 0.16, 0.06);
    b.sideWindows(3, 1.5, 1.15, 13.0, 4.9, -w * 0.5 - 0.02, -1, '#362e28', '#34424c');
    b.sideWindows(3, 1.5, 1.15, 13.0, 4.9, w * 0.5 + 0.02, 1, '#362e28', '#34424c');
    b.rearWindows(2, 1.4, 1.05, 4.8, 4.9, -d * 0.5 - 0.02, '#362e28', '#34424c');
    b.rearServiceDoor(1.4, 2.05, 0, -d * 0.5 - 0.02, '#5c5e62', '#362e28', true);
    // Prominent cobalt-blue boxy awning reading '園芸用品 農業機械 やまもと'
    b.box(w - 0.2, 1.85, 1.35, 0, 3.65, d * 0.5 + 0.65, '#1954a6');
    b.signQuad(w - 0.35, 1.76, 0, 3.65, d * 0.5 + 1.36, s.yamamotoAwning);
    // Grey corrugated shutters underneath
    b.box(w - 0.6, 2.7, 0.14, 0, 1.35, d * 0.5 + 0.06, '#7a7e82', 'metal');
    b.pop();
  }

  // 11. id=1879 柴田みのる美容室 — suppresses sliver id=4628! (t051104.jpg!)
  {
    const sp = SPEC_BY_ID.get(1879);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 7.7
    const d = sp.d; // 15.7
    const h = sp.h; // 10.6
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#eff0ee');
    // Wrap horizontal floor slab reveals & side/rear windows + rear door
    b.beltTrim(w, d, 3.8, '#d4d6d2', 0.18, 0.06);
    b.beltTrim(w, d, 7.0, '#d4d6d2', 0.18, 0.06);
    b.sideWindows(2, 1.4, 1.2, 9.5, 5.4, -w * 0.5 - 0.02, -1, '#484a4c', '#3c4a56');
    b.sideWindows(2, 1.4, 1.2, 9.5, 8.4, -w * 0.5 - 0.02, -1, '#484a4c', '#3c4a56');
    b.sideWindows(2, 1.4, 1.2, 9.5, 5.4, w * 0.5 + 0.02, 1, '#484a4c', '#3c4a56');
    b.sideWindows(2, 1.4, 1.2, 9.5, 8.4, w * 0.5 + 0.02, 1, '#484a4c', '#3c4a56');
    b.rearWindows(2, 1.3, 1.15, 4.6, 5.4, -d * 0.5 - 0.02, '#484a4c', '#3c4a56');
    b.rearWindows(2, 1.3, 1.15, 4.6, 8.4, -d * 0.5 - 0.02, '#484a4c', '#3c4a56');
    b.rearServiceDoor(1.1, 2.05, 1.6, -d * 0.5 - 0.02, '#6c7074', '#3c3e42', true);
    // Orange-terracotta recessed balcony soffits on 2F & 3F
    for (const by of [5.4, 8.4]) {
      b.box(5.6, 0.28, 1.15, 0, by + 1.05, d * 0.5 - 0.1, '#c95f2e');
      b.box(5.6, 1.85, 0.15, 0, by, d * 0.5 + 0.02, '#3c4a56', 'glass');
      b.box(5.6, 0.92, 0.12, 0, by - 0.52, d * 0.5 + 0.35, '#e8e9e6');
    }
    b.signQuad(6.0, 0.95, 0, 3.9, d * 0.5 + 0.12, s.shibataSign);
    b.box(3.4, 2.55, 0.14, -1.5, 1.3, d * 0.5 + 0.06, '#d8dad8');
    b.box(2.6, 2.55, 0.14, 2.0, 1.3, d * 0.5 + 0.06, '#384652', 'glass');
    b.box(w - 0.4, 0.1, 0.1, 0, h + 0.95, d * 0.5 - 0.2, '#f0f2f4', 'metal');
    b.pop();
  }

  // 12. id=955 おもちゃの京屋 — suppresses sliver id=4213! (t051103.jpg & t051104.jpg!)
  {
    const sp = SPEC_BY_ID.get(955);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 8.4
    const d = sp.d; // 19.1
    const h = sp.h; // 6.8
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#b7b4ad');
    b.box(w + 0.18, 0.28, d + 0.18, 0, h + 0.08, 0, '#96938c');
    b.beltTrim(w, d, 3.5, '#9d9a93', 0.16, 0.06);
    b.sideWindows(3, 1.5, 1.2, 12.5, 5.05, -w * 0.5 - 0.02, -1, '#383a3c', '#3e4e5c');
    b.sideWindows(3, 1.5, 1.2, 12.5, 5.05, w * 0.5 + 0.02, 1, '#383a3c', '#3e4e5c');
    b.rearWindows(2, 1.5, 1.2, 5.0, 5.05, -d * 0.5 - 0.02, '#383a3c', '#3e4e5c');
    b.rearServiceDoor(1.2, 2.05, -1.5, -d * 0.5 - 0.02, '#626466', '#383a3c', true);
    b.windowRow(3, 1.85, 1.38, 6.6, 5.05, d * 0.5 + 0.08, '#383a3c', '#3e4e5c');
    b.signQuad(5.8, 1.05, 0, 3.55, d * 0.5 + 0.14, s.kyoyaSign);
    b.box(w - 0.3, 0.58, 1.35, 0, 2.82, d * 0.5 + 0.65, '#302b2a', 'opaque', 0.28);
    b.box(w - 1.2, 2.35, 0.12, 0, 1.2, d * 0.5 + 0.06, '#384652', 'glass');
    // Toy display plinths & colorful さのまる poster in entrance bay (t051103.jpg)
    b.box(2.2, 0.72, 0.65, -1.6, 0.36, d * 0.5 + 0.45, '#e8e6e2');
    b.signQuad(0.88, 1.65, 2.85, 1.32, d * 0.5 + 0.15, s.kyoyaPoster);
    b.pop();
  }

  // 13. id=1260 (+ 1841) 小沼呉服店 明治21年建築
  {
    const sp = SPEC_BY_ID.get(1260);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(sp.w, sp.h + SINK, sp.d, 0, (sp.h - SINK) * 0.5, 0, '#302822');
    b.beltTrim(sp.w, sp.d, 3.7, '#221c17', 0.18, 0.06);
    b.sideWindows(2, 1.5, 1.2, 9.5, 5.2, -sp.w * 0.5 - 0.02, -1, '#241e18', '#35444e');
    b.sideWindows(2, 1.5, 1.2, 9.5, 5.2, sp.w * 0.5 + 0.02, 1, '#241e18', '#35444e');
    b.rearWindows(2, 1.6, 1.2, 5.6, 5.2, -sp.d * 0.5 - 0.02, '#241e18', '#35444e');
    b.rearServiceDoor(1.3, 2.0, 0, -sp.d * 0.5 - 0.02, '#42362d', '#241e18', true);
    b.gableRoof(sp.w, sp.d, 2.2, sp.h, 0, 0, '#45474a', 0.58, true, '#2d2621');
    b.box(1.15, 1.55, 0.72, 0, sp.h + 0.2, sp.d * 0.5 - 0.15, '#2b241e');
    b.gableRoof(1.55, 1.1, 0.52, sp.h + 0.95, 0, sp.d * 0.5 - 0.15, '#42454a', 0.18, false);
    b.geyaEave(sp.w, 1.25, 0.72, 3.95, sp.d * 0.5, '#45474a', '#241e19', true);
    b.signDouble(sp.w - 0.4, 0.92, 0, 2.86, sp.d * 0.5 + 1.05, s.norenKonuma, 0);
    b.windowRow(4, 1.85, 2.35, sp.w - 1.2, 1.22, sp.d * 0.5 + 0.05, '#28201a', '#242e34');
    b.windowRow(3, 2.3, 1.45, sp.w - 1.4, 5.2, sp.d * 0.5 + 0.06, '#28201a', '#35444e');
    b.pop();

    const spR = SPEC_BY_ID.get(1841);
    const ry = getHeightAt(spR.cx, spR.cz);
    b.push(spR.cx, ry, spR.cz, spR.yaw);
    b.box(spR.w, spR.h + SINK, spR.d, 0, (spR.h - SINK) * 0.5, 0, '#3a332d');
    b.beltTrim(spR.w, spR.d, 3.4, '#2a241f', 0.16, 0.06);
    b.sideWindows(2, 1.4, 1.15, 10.5, 5.1, -spR.w * 0.5 - 0.02, -1, '#eceae2', '#262b30');
    b.sideWindows(2, 1.4, 1.15, 10.5, 5.1, spR.w * 0.5 + 0.02, 1, '#eceae2', '#262b30');
    b.rearWindows(2, 1.3, 1.1, 4.8, 5.1, -spR.d * 0.5 - 0.02, '#eceae2', '#262b30');
    b.gableRoof(spR.w, spR.d, 2.1, spR.h, 0, 0, '#46484b', 0.52, false, '#38302a');
    b.pop();
  }

  // 14. id=803 内藤せんべい (本町2895, faces EAST +X toward 殿町通り!)
  {
    const sp = SPEC_BY_ID.get(803);
    const b = eastB;
    const y = getHeightAt(sp.cx, sp.cz);
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(sp.w, sp.h + SINK, sp.d, 0, (sp.h - SINK) * 0.5, 0, '#dfd8c8');
    b.box(sp.w + 0.1, 1.8, sp.d + 0.1, 0, 0.9, 0, '#4a3d32');
    b.sideWindows(3, 1.5, 1.2, 13.0, 4.9, -sp.w * 0.5 - 0.02, -1, '#362a20', '#38464e');
    b.sideWindows(3, 1.5, 1.2, 13.0, 4.9, sp.w * 0.5 + 0.02, 1, '#362a20', '#38464e');
    b.rearWindows(2, 1.5, 1.2, 6.2, 4.9, -sp.d * 0.5 - 0.02, '#362a20', '#38464e');
    b.rearServiceDoor(1.3, 2.0, -1.8, -sp.d * 0.5 - 0.02, '#5a4636', '#362a20', true);
    b.gableRoof(sp.w, sp.d, 2.0, sp.h, 0, 0, '#3f4348', 0.55, true, '#dfd8c8');
    b.geyaEave(sp.w, 1.15, 0.65, 3.85, sp.d * 0.5, '#3f4348', '#26201a', true);
    b.signQuad(5.6, 1.08, 0, 4.45, sp.d * 0.5 + 0.16, s.naitoSign);
    b.signDouble(4.6, 0.88, 0, 2.75, sp.d * 0.5 + 0.95, s.naitoNoren, 0);
    b.windowRow(2, 2.4, 2.2, 6.2, 1.15, sp.d * 0.5 + 0.06, '#362a20', '#38464e');
    b.pop();
  }

  // =========================================================================
  // OTAKE RESIDENCE SUBGROUP (id=1986 — isolated ~130m south for tight <=55m shadow culling)
  // =========================================================================

  // 15. id=1986 太田家住宅（黒漆喰見世蔵・登録有形文化財）
  {
    const sp = SPEC_BY_ID.get(1986);
    const b = otakeB;
    const y = getHeightAt(sp.cx, sp.cz);
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(sp.w, sp.h + SINK, sp.d, 0, (sp.h - SINK) * 0.5, 0, '#252629');
    b.gableRoof(sp.w, sp.d, 2.4, sp.h, 0, 0, '#35393e', 0.68, true, '#252629');
    b.geyaEave(sp.w + 0.3, 1.15, 0.68, 3.85, sp.d * 0.5, '#35393e', '#1e1f22', true);
    // Traditional white-framed kura windows (土蔵窓) on front, sides & rear
    for (const wx of [-3.2, 0, 3.2]) {
      b.box(1.18, 1.32, 0.24, wx, 5.25, sp.d * 0.5 + 0.08, '#eceae2');
      b.box(0.84, 0.98, 0.3, wx, 5.25, sp.d * 0.5 + 0.1, '#1d1e20');
      b.box(1.18, 1.32, 0.24, wx, 5.25, -sp.d * 0.5 - 0.08, '#eceae2');
      b.box(0.84, 0.98, 0.3, wx, 5.25, -sp.d * 0.5 - 0.1, '#1d1e20');
    }
    b.sideWindows(2, 1.15, 1.25, 6.2, 5.25, -sp.w * 0.5 - 0.06, -1, '#eceae2', '#1d1e20');
    b.sideWindows(2, 1.15, 1.25, 6.2, 5.25, sp.w * 0.5 + 0.06, 1, '#eceae2', '#1d1e20');
    b.rearServiceDoor(1.4, 2.1, -2.0, -sp.d * 0.5 - 0.02, '#3a342e', '#1d1e20', true);
    b.windowRow(3, 2.2, 2.4, 8.8, 1.22, sp.d * 0.5 + 0.06, '#2a221c', '#2e3840');
    b.pop();
  }

  // =========================================================================
  // WEST HONCHO SUBGROUP (id=2616, 2562, 497, 2492)
  // =========================================================================

  // 16. id=2616 蔵和紙カフェ カクニ
  {
    const sp = SPEC_BY_ID.get(2616);
    const b = westB;
    const y = getHeightAt(sp.cx, sp.cz);
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(sp.w, sp.h + SINK, sp.d, 0, (sp.h - SINK) * 0.5, 0, '#e6e1d5');
    b.box(sp.w + 0.12, 1.65, sp.d + 0.12, 0, 0.82, 0, '#36322f');
    b.gableRoof(sp.w, sp.d, 2.15, sp.h, 0, 0, '#3b4046', 0.62, true, '#e6e1d5');
    b.geyaEave(sp.w + 0.2, 1.05, 0.62, 3.65, sp.d * 0.5, '#3b4046', '#282420', true);
    b.sideWindows(2, 1.15, 1.1, 5.4, 5.05, -sp.w * 0.5 - 0.02, -1, '#38302a', '#354048');
    b.sideWindows(2, 1.15, 1.1, 5.4, 5.05, sp.w * 0.5 + 0.02, 1, '#38302a', '#354048');
    b.rearWindows(2, 1.2, 1.1, 5.0, 5.05, -sp.d * 0.5 - 0.02, '#38302a', '#354048');
    b.rearServiceDoor(1.2, 2.0, 0, -sp.d * 0.5 - 0.02, '#4a3e34', '#2e261f', true);
    b.signDouble(3.8, 0.86, 0, 2.65, sp.d * 0.5 + 0.88, s.kakuniNoren, 0);
    b.windowRow(2, 1.25, 1.15, 5.2, 5.05, sp.d * 0.5 + 0.08, '#38302a', '#354048');
    b.pop();
  }

  // 17. id=2562 ますや化粧品店（ますや・大川）— NEW! (t051117.jpg & t051118.jpg!)
  {
    const sp = SPEC_BY_ID.get(2562);
    const b = westB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 5.8
    const d = sp.d; // 16.4
    const h = sp.h; // 7.2
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ede2c8');
    b.box(w + 0.14, 0.28, d + 0.14, 0, h + 0.06, 0, '#c6b698');
    b.beltTrim(w, d, 3.45, '#b8a88c', 0.16, 0.05);
    b.sideWindows(2, 1.4, 1.15, 9.5, 5.2, -w * 0.5 - 0.02, -1, '#4c463e', '#36444e');
    b.rearWindows(1, 1.6, 1.15, 3.0, 5.2, -d * 0.5 - 0.02, '#4c463e', '#36444e');
    b.rearServiceDoor(1.1, 2.0, 0.8, -d * 0.5 - 0.02, '#5a5248', '#3a342c', true);
    b.downspout(-w * 0.5 - 0.04, -d * 0.5 + 0.12, h, '#6a6660');
    // Vertical corrugated cream-and-tan striped upper fascia
    b.signQuad(w, 3.4, 0, 5.4, d * 0.5 + 0.06, s.masuyaStripes);
    b.signQuad(6.4, 3.4, w * 0.5 + 0.06, 5.4, d * 0.5 - 3.2, s.masuyaStripes, Math.PI * 0.5);
    // Dark navy square letter boxes 'ますや化粧品店'
    b.signQuad(w - 0.3, 1.02, 0, 4.15, d * 0.5 + 0.16, s.masuyaBoxes);
    // Bright turquoise-teal sloped awning reading 'ますや・大川'
    b.box(w - 0.1, 0.72, 1.25, 0, 2.95, d * 0.5 + 0.62, '#189898', 'opaque', 0.28);
    b.signQuad(w - 0.2, 0.78, 0, 2.98, d * 0.5 + 1.28, s.masuyaAwning);
    // Brick-base Kanebo display window & dark-framed entry
    b.box(w - 0.4, 0.68, 0.24, 0, 0.34, d * 0.5 + 0.08, '#5a3a2c');
    b.box(w - 0.8, 1.85, 0.16, 0, 1.6, d * 0.5 + 0.06, '#2f3d48', 'glass');
    b.pop();
  }

  // 18. id=497 理容タマカワ — NEW! (t051117.jpg & t051118.jpg!)
  {
    const sp = SPEC_BY_ID.get(497);
    const b = westB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 8.5
    const d = sp.d; // 26.0
    const h = sp.h; // 6.8
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // White boxy concrete 2F building
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e6e8e6');
    b.beltTrim(w, d, 3.55, '#c6c9c5', 0.18, 0.06);
    b.sideWindows(3, 1.6, 1.2, 18.0, 5.1, -w * 0.5 - 0.02, -1, '#4c4e50', '#36444e');
    b.sideWindows(3, 1.6, 1.2, 18.0, 5.1, w * 0.5 + 0.02, 1, '#4c4e50', '#36444e');
    b.rearWindows(2, 1.5, 1.15, 5.0, 5.1, -d * 0.5 - 0.02, '#4c4e50', '#36444e');
    b.rearServiceDoor(1.2, 2.05, -1.6, -d * 0.5 - 0.02, '#7c8084', '#484a4e', true);
    b.acUnit(1.8, 0.05, -d * 0.5 - 0.24, Math.PI);
    // East front white concrete wing with dark square cutout window (t051117.jpg!)
    b.box(3.8, 3.6 + SINK, 1.2, w * 0.5 - 1.9, (3.6 - SINK) * 0.5, d * 0.5 + 0.25, '#dcded8');
    b.box(1.9, 1.15, 0.18, w * 0.5 - 1.9, 2.15, d * 0.5 + 0.88, '#2b2d30');
    // Iconic curved bright-orange canvas awning reading 'タマカワ' on west bay
    b.box(4.2, 1.18, 1.55, -2.0, 2.85, d * 0.5 + 0.72, '#e8842a', 'opaque', 0.34);
    b.signQuad(3.9, 0.96, -2.0, 2.88, d * 0.5 + 1.48, s.tamakawaAwning);
    // Square green/white hanging sign '理容タマカワ'
    b.box(0.16, 0.95, 1.28, -0.35, 3.65, d * 0.5 + 0.95, '#f2f4f2');
    b.signDouble(1.22, 0.88, -0.35, 3.65, d * 0.5 + 0.95, s.tamakawaSign, Math.PI * 0.5, 0.11);
    // Classic red-white-blue barber pole at SW streetfront corner!
    b.box(0.42, 0.36, 0.42, -w * 0.5 + 0.95, 0.18, d * 0.5 + 1.15, '#e6e8ec');
    b.signCyl(0.14, 0.14, 1.45, 12, -w * 0.5 + 0.95, 1.08, d * 0.5 + 1.15, s.barberPole);
    b.sphere(0.16, 10, 8, -w * 0.5 + 0.95, 1.92, d * 0.5 + 1.15, '#e8edf2', 'metal');
    b.box(3.4, 2.1, 0.14, -2.0, 1.05, d * 0.5 + 0.06, '#36444e', 'glass');
    b.pop();
  }

  // 19. id=2492 パッケージ初谷 — NEW! (t051117.jpg & t051118.jpg!)
  {
    const sp = SPEC_BY_ID.get(2492);
    const b = westB;
    const y = getHeightAt(sp.cx, sp.cz);
    const w = sp.w; // 7.2
    const d = sp.d; // 13.3
    const h = sp.h; // 7.2
    b.push(sp.cx, y, sp.cz, sp.yaw); // Faces NORTH (-Z) onto 例幣使街道!
    // 2F white gabled stucco building
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e8e5dd');
    b.beltTrim(w, d, 3.6, '#c8c4bc', 0.16, 0.06);
    b.sideWindows(2, 1.4, 1.15, 8.2, 5.15, -w * 0.5 - 0.02, -1, '#36322e', '#323e48');
    b.sideWindows(2, 1.4, 1.15, 8.2, 5.15, w * 0.5 + 0.02, 1, '#36322e', '#323e48');
    b.rearWindows(2, 1.4, 1.15, 4.4, 5.15, -d * 0.5 - 0.02, '#36322e', '#323e48');
    b.rearServiceDoor(1.1, 2.0, 1.4, -d * 0.5 - 0.02, '#626466', '#36322e', true);
    b.gableRoof(w, d, 1.95, h, 0, 0, '#3c4044', 0.45, false, '#e8e5dd');
    b.geyaEave(w + 0.2, 0.95, 0.55, 3.65, d * 0.5, '#3b424c', '#24262a', false);
    b.windowRow(2, 1.5, 1.25, 4.6, 5.15, d * 0.5 + 0.06, '#36322e', '#323e48');
    b.box(w - 1.2, 2.4, 0.14, 0, 1.2, d * 0.5 + 0.06, '#3a4650', 'glass');
    // Prominent tall vertical blade sign 'パッケージ初谷' + yellow 'ドリームハウス' sign!
    b.box(0.2, 4.2, 0.96, -w * 0.5 + 0.5, 4.85, d * 0.5 + 1.05, '#e8e8e6');
    b.signDouble(0.92, 4.1, -w * 0.5 + 0.5, 4.85, d * 0.5 + 1.05, s.hatsuyaBlade, Math.PI * 0.5, 0.13);
    b.box(0.16, 2.4, 0.68, w * 0.5 - 0.5, 1.9, d * 0.5 + 0.95, '#e5ca34');
    b.signDouble(0.64, 2.3, w * 0.5 - 0.5, 1.9, d * 0.5 + 0.95, s.dreamHouse, Math.PI * 0.5, 0.1);
    b.pop();
  }

  // Finalize into 3 compact merged district subgroups (<= 12 total draw calls!)
  const eastRes = eastB.finalize(materials, true);
  const westRes = westB.finalize(materials, true);
  const otakeRes = otakeB.finalize(materials, false);
  group.add(eastRes.group);
  group.add(westRes.group);
  group.add(otakeRes.group);

  const shadowCasters = [...eastRes.shadowCasters, ...westRes.shadowCasters, ...otakeRes.shadowCasters];
  const drawCalls = eastRes.drawCalls + westRes.drawCalls + otakeRes.drawCalls;

  const cullEntries = [
    {
      subgroup: eastRes.group,
      shadowCasters: eastRes.shadowCasters,
      minX: -425,
      maxX: -245,
      minZ: 215,
      maxZ: 342,
      shadowsOn: true,
    },
    {
      subgroup: westRes.group,
      shadowCasters: westRes.shadowCasters,
      minX: -522,
      maxX: -450,
      minZ: 254,
      maxZ: 332,
      shadowsOn: true,
    },
    {
      subgroup: otakeRes.group,
      shadowCasters: otakeRes.shadowCasters,
      minX: -396,
      maxX: -383,
      minZ: 455,
      maxZ: 470,
      shadowsOn: false,
    },
  ];

  /**
   * Distance-culls subgroups at 440m and shadow casters strictly at <= 55m (SwiftShader budget).
   * Accepts EITHER:
   *   update(playerPos)
   * OR:
   *   update(dt, nightMix, playerPos)
   */
  function update(dtOrPlayerPos, nightMix = 0, maybePlayerPos = null) {
    let playerPos = maybePlayerPos;
    let n = nightMix;
    if (dtOrPlayerPos && typeof dtOrPlayerPos === 'object' && 'x' in dtOrPlayerPos && 'z' in dtOrPlayerPos) {
      playerPos = dtOrPlayerPos;
      n = 0;
    }

    const mix = THREE.MathUtils.clamp(Number.isFinite(n) ? n : 0, 0, 1);
    if (materials.sign) {
      materials.sign.emissiveIntensity = THREE.MathUtils.lerp(0.06, 0.72, mix);
    }
    if (materials.glass) {
      materials.glass.emissiveIntensity = THREE.MathUtils.lerp(0.05, 0.38, mix);
    }
    if (materials.glow) {
      materials.glow.emissiveIntensity = THREE.MathUtils.lerp(0.25, 1.85, mix);
    }

    if (playerPos) {
      const px = playerPos.x;
      const pz = playerPos.z;
      for (const entry of cullEntries) {
        const dx = px < entry.minX ? entry.minX - px : px > entry.maxX ? px - entry.maxX : 0;
        const dz = pz < entry.minZ ? entry.minZ - pz : pz > entry.maxZ ? pz - entry.maxZ : 0;
        const dist = Math.hypot(dx, dz);
        const visible = dist < groupCullDist;
        entry.subgroup.visible = visible;
        const wantShadows = visible && dist <= shadowCullDist;
        if (wantShadows !== entry.shadowsOn) {
          entry.shadowsOn = wantShadows;
          for (const m of entry.shadowCasters) {
            m.castShadow = wantShadows;
          }
        }
      }
    }
  }

  function dispose() {
    for (const m of [...eastRes.meshes, ...westRes.meshes, ...otakeRes.meshes]) {
      m.geometry?.dispose?.();
    }
    signAtlas.texture?.dispose?.();
    for (const mat of Object.values(materials)) {
      mat?.dispose?.();
    }
    if (group.parent) {
      group.parent.remove(group);
    }
  }

  return {
    group,
    heroIds: HONCHO_CORRIDOR_HERO_IDS,
    buildings: HONCHO_BUILDING_SPECS,
    shinkinPylon: SHINKIN_PYLON,
    shinkinRateBoard: SHINKIN_RATE_BOARD,
    drawCalls,
    shadowCasters,
    update,
    dispose,
  };
}

/**
 * Class wrapper matching ReiheishiCorridorHeroes / EkimaeCorridorHeroes convention:
 *   new HonchoCorridorHeroes(scene, terrain, cityManager, meta)
 */
export class HonchoCorridorHeroes {
  constructor(scene, terrain, cityManager, meta = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    const api = createHonchoCorridor({
      scene,
      terrain,
      cityManager,
      meta,
    });

    this.group = api.group;
    this.heroIds = api.heroIds;
    this.buildings = api.buildings;
    this.shinkinPylon = api.shinkinPylon;
    this.shinkinRateBoard = api.shinkinRateBoard;
    this.drawCalls = api.drawCalls;
    this.totalDrawCalls = api.drawCalls;
    this.shadowCasters = api.shadowCasters;
    this._update = api.update;
    this._dispose = api.dispose;
  }

  update(dtOrPlayerPos, nightMix = 0, playerPos = null) {
    return this._update(dtOrPlayerPos, nightMix, playerPos);
  }

  dispose() {
    return this._dispose();
  }
}
